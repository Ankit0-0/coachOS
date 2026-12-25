import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

import { pgConnectionConfig, type DatabaseSslLabel } from "./database-ssl.js";
import { env } from "./env.js";
import { logger } from "./logger.js";

export class PrismaService {
  private static instance: PrismaService | undefined;
  public readonly client: PrismaClient;
  /** How the connection is secured, for the boot log and the production warning. */
  public readonly sslLabel: DatabaseSslLabel;
  private readonly dbHost: string;

  private constructor() {
    const { connectionString, ssl, sslLabel } = pgConnectionConfig(env.databaseUrl, env.databaseCaCert);
    this.sslLabel = sslLabel;
    this.dbHost = new URL(connectionString).hostname;
    const adapter = new PrismaPg({
      connectionString,
      ...(ssl !== undefined ? { ssl } : {}),
      max: env.dbPoolMax,
    });
    this.client = new PrismaClient({ adapter });
  }

  public static getInstance(): PrismaService {
    PrismaService.instance ??= new PrismaService();
    return PrismaService.instance;
  }

  /**
   * Runs a real query rather than trusting `$connect()`: with the pg driver
   * adapter, `$connect()` opens no connection, so a wrong DATABASE_URL or a
   * rejected TLS certificate would otherwise boot "successfully", pass the
   * health check, and fail every request. Failing here fails the deploy instead.
   */
  public async connect(): Promise<void> {
    // The hostname only: the URL carries the user and password.
    logger.info({ dbHost: this.dbHost, dbSsl: this.sslLabel }, "database: connecting");
    await this.client.$connect();
    await this.client.$queryRaw`SELECT 1`;
  }

  public async disconnect(): Promise<void> {
    await this.client.$disconnect();
  }
}

export const prisma = PrismaService.getInstance().client;