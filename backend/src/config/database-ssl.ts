export type DatabaseSslLabel = "verify" | "encrypt-no-verify" | "off" | "default";

export interface PgConnectionConfig {
  connectionString: string;
  ssl: false | { rejectUnauthorized: boolean; ca?: string } | undefined;
  sslLabel: DatabaseSslLabel;
}

/** Everything pg or Prisma would read TLS settings from. */
const SSL_PARAMS = ["sslmode", "uselibpqcompat", "sslrootcert", "sslcert", "sslkey", "sslaccept"];

/**
 * Decides the database's TLS settings here instead of leaving them to pg, which
 * treats `sslmode=require` as full verification unless the URL also has exactly
 * `uselibpqcompat=true`: one stray pasted character there and Aiven's
 * certificate, signed by its own CA, is rejected.
 *
 * The SSL parameters are removed from the URL because pg lets whatever it parses
 * from the URL override the `ssl` option.
 */
export function pgConnectionConfig(rawUrl: string, caCert?: string): PgConnectionConfig {
  const url = parseUrl(rawUrl);
  const sslMode = (url.searchParams.get("sslmode") ?? "").replace(/["'\s]/g, "").toLowerCase();
  for (const param of SSL_PARAMS) url.searchParams.delete(param);

  const { ssl, sslLabel } = chooseSsl(sslMode, caCert);
  // pg's own `ssl` parameter would override the choice too, e.g. turn
  // verification back off with `ssl=no-verify`.
  if (ssl !== undefined) url.searchParams.delete("ssl");

  return { connectionString: url.toString(), ssl, sslLabel };
}

function chooseSsl(sslMode: string, caCert: string | undefined): Pick<PgConnectionConfig, "ssl" | "sslLabel"> {
  if (caCert) return { ssl: { ca: caCert, rejectUnauthorized: true }, sslLabel: "verify" };
  switch (sslMode) {
    case "":
      return { ssl: undefined, sslLabel: "default" };
    case "disable":
      return { ssl: false, sslLabel: "off" };
    case "require":
    case "prefer":
    case "no-verify":
    case "verify-ca":
      return { ssl: { rejectUnauthorized: false }, sslLabel: "encrypt-no-verify" };
    default:
      // verify-full, and anything unrecognised: a typo must not weaken the check.
      return { ssl: { rejectUnauthorized: true }, sslLabel: "verify" };
  }
}

/** Node's "Invalid URL" error carries the whole input, password included, so it is never rethrown. */
function parseUrl(rawUrl: string): URL {
  try {
    return new URL(rawUrl.trim());
  } catch {
    throw new Error("DATABASE_URL is not a valid URL");
  }
}
