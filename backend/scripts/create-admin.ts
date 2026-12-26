/**
 * Creates or repairs an admin account, and is the only way to make one a super
 * admin.
 *
 * A super admin invites and deactivates other admins from the admin website.
 * Everyone else becomes an admin by accepting such an invite, or through this
 * script. No request can grant either: `registerSchema` accepts COACH and
 * CLIENT only, and no route reads `isSuperAdmin`. Run it by hand, with
 * DATABASE_URL pointing at the database you mean; it prints the host it wrote to.
 *
 *   pnpm admin:create -- --email admin@example.com --password "..." --name "Ada"
 *
 * or, to keep the password out of your shell history:
 *
 *   ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='...' ADMIN_NAME='Ada' pnpm admin:create
 *
 * Add --super (or ADMIN_SUPER=true) to make the account a super admin, or
 * --no-super to take that away. With neither, a new account is a normal admin
 * and an existing one keeps what it has. Taking it away is refused when no
 * other active super admin would be left.
 *
 * Re-running it for an address that already exists promotes that account to
 * ADMIN, resets its password and clears any deactivation, rather than failing:
 * this is the way back in when an admin is locked out.
 */
import { env } from "../src/config/env.js";
import { prisma } from "../src/config/prisma.config.js";
import { normalizeEmail } from "../src/utils/email.js";
import { hashPassword } from "../src/utils/password.js";

const MIN_PASSWORD_LENGTH = 8;

/** Reads `--flag value` from argv, falling back to an environment variable. */
function arg(flag: string, envVar: string): string | undefined {
  const index = process.argv.indexOf(`--${flag}`);
  if (index !== -1 && process.argv[index + 1]) return process.argv[index + 1];
  return process.env[envVar];
}

/** true for --super, false for --no-super, undefined to leave the account as it is. */
function superFlag(): boolean | undefined {
  const grant = process.argv.includes("--super");
  const remove = process.argv.includes("--no-super");
  if (grant && remove) throw new Error("Use --super or --no-super, not both.");
  if (remove) return false;
  return grant || process.env.ADMIN_SUPER?.trim().toLowerCase() === "true" ? true : undefined;
}

/** Which database this wrote to, without the credentials in the URL. */
function report(admin: { isSuperAdmin: boolean }) {
  console.log(`Super admin: ${admin.isSuperAdmin ? "yes" : "no"}`);
  console.log(`Database host: ${new URL(env.databaseUrl).hostname}`);
}

async function main() {
  const isSuperAdmin = superFlag();
  const email = arg("email", "ADMIN_EMAIL");
  const password = arg("password", "ADMIN_PASSWORD");
  const name = arg("name", "ADMIN_NAME");

  const missing = [
    !email && "--email (or ADMIN_EMAIL)",
    !password && "--password (or ADMIN_PASSWORD)",
    !name && "--name (or ADMIN_NAME)",
  ].filter(Boolean);

  if (missing.length > 0) {
    console.error(`Missing required argument(s): ${missing.join(", ")}`);
    console.error('\nUsage: pnpm admin:create -- --email admin@example.com --password "..." --name "Ada" [--super | --no-super]');
    process.exitCode = 1;
    return;
  }

  if (password!.length < MIN_PASSWORD_LENGTH) {
    console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    process.exitCode = 1;
    return;
  }

  const normalizedEmail = normalizeEmail(email!);
  const hashed = await hashPassword(password!);

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    if (isSuperAdmin === false && existing.isSuperAdmin) {
      const others = await prisma.user.count({
        where: { role: "ADMIN", isSuperAdmin: true, deactivatedAt: null, id: { not: existing.id } },
      });
      if (others === 0) {
        console.error("Refused: this is the only active super admin. Give someone else --super first. Nothing was changed.");
        process.exitCode = 1;
        return;
      }
    }

    const admin = await prisma.user.update({
      where: { email: normalizedEmail },
      data: {
        role: "ADMIN",
        password: hashed,
        name: name!.trim(),
        // Approval is a coach concept; an admin carries no status.
        coachApprovalStatus: null,
        deactivatedAt: null,
        ...(isSuperAdmin === undefined ? {} : { isSuperAdmin }),
      },
    });
    console.log(`Updated existing account to ADMIN: ${admin.email} (${admin.id})`);
    report(admin);
    return;
  }

  const admin = await prisma.user.create({
    data: { email: normalizedEmail, password: hashed, name: name!.trim(), role: "ADMIN", isSuperAdmin: isSuperAdmin ?? false },
  });
  console.log(`Created admin: ${admin.email} (${admin.id})`);
  report(admin);
}

main()
  .catch((error) => {
    console.error("Failed to create admin:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
