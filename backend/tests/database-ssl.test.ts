import { afterEach, describe, expect, it, vi } from "vitest";

import { pgConnectionConfig } from "../src/config/database-ssl.js";

const BASE = "postgres://avnadmin:p%40ss@db.example.test:12345/defaultdb";
const CA = "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----";
const REMOVED = ["sslmode", "uselibpqcompat", "sslrootcert", "sslcert", "sslkey", "sslaccept"];

describe("pgConnectionConfig", () => {
  it.each([
    ["disable", false, "off"],
    ["verify-full", { rejectUnauthorized: true }, "verify"],
    ["require", { rejectUnauthorized: false }, "encrypt-no-verify"],
    ["prefer", { rejectUnauthorized: false }, "encrypt-no-verify"],
    ["no-verify", { rejectUnauthorized: false }, "encrypt-no-verify"],
    ["verify-ca", { rejectUnauthorized: false }, "encrypt-no-verify"],
    // Not a known mode: verified rather than silently weakened.
    ["requrie", { rejectUnauthorized: true }, "verify"],
  ])("sslmode=%s", (mode, ssl, sslLabel) => {
    expect(pgConnectionConfig(`${BASE}?sslmode=${mode}`)).toEqual({ connectionString: BASE, ssl, sslLabel });
  });

  it("leaves pg's default alone without an sslmode", () => {
    expect(pgConnectionConfig(BASE)).toEqual({ connectionString: BASE, ssl: undefined, sslLabel: "default" });
  });

  it.each(["", "?sslmode=require", "?sslmode=disable", "?sslmode=verify-ca"])(
    "verifies against the CA certificate when there is one (%s)",
    (query) => {
      expect(pgConnectionConfig(BASE + query, CA)).toEqual({
        connectionString: BASE,
        ssl: { ca: CA, rejectUnauthorized: true },
        sslLabel: "verify",
      });
    },
  );

  it.each([" ", "\n", '"', ' "'])("ignores %j after uselibpqcompat=true", (junk) => {
    for (const query of [`sslmode=require&uselibpqcompat=true${junk}`, `uselibpqcompat=true${junk}&sslmode=require`]) {
      expect(pgConnectionConfig(`${BASE}?${query}`)).toEqual({
        connectionString: BASE,
        ssl: { rejectUnauthorized: false },
        sslLabel: "encrypt-no-verify",
      });
    }
  });

  it.each(["REQUIRE", "require ", 'require"', "'require'"])("reads a messy sslmode: %j", (mode) => {
    expect(pgConnectionConfig(`${BASE}?sslmode=${mode}`).sslLabel).toBe("encrypt-no-verify");
  });

  it("removes only the SSL parameters", () => {
    const query = REMOVED.map((name) => `${name}=x`).join("&");
    const url = new URL(pgConnectionConfig(`${BASE}?${query}&application_name=api`).connectionString);

    expect(url.username).toBe("avnadmin");
    expect(decodeURIComponent(url.password)).toBe("p@ss");
    expect(url.host).toBe("db.example.test:12345");
    expect(url.pathname).toBe("/defaultdb");
    expect([...url.searchParams.keys()]).toEqual(["application_name"]);
  });

  it("doesn't let pg's own ssl parameter override the choice", () => {
    expect(pgConnectionConfig(`${BASE}?ssl=no-verify`, CA).connectionString).toBe(BASE);
  });

  it("keeps the password out of the error for an invalid URL", () => {
    let error: unknown;
    try {
      pgConnectionConfig(`"${BASE}"`);
    } catch (caught) {
      error = caught;
    }
    expect(error).toEqual(new Error("DATABASE_URL is not a valid URL"));
    expect(error).not.toHaveProperty("input");
  });
});

describe("DATABASE_CA_CERT", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("reads a literal \\n as a newline", async () => {
    vi.stubEnv("DATABASE_CA_CERT", CA.replaceAll("\n", "\\n"));
    vi.resetModules();
    const { env } = await import("../src/config/env.js");
    expect(env.databaseCaCert).toBe(CA);
  });
});
