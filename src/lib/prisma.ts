import path from "node:path";
import { PrismaClient } from "@prisma/client";

// Resolve SQLite paths once, relative to the application root, in every entrypoint.
if (!process.env.DATABASE_URL) {
  try { process.loadEnvFile(path.resolve(".env")); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
const raw = (process.env.DATABASE_URL || "file:./prisma/dev.db").trim();
export const databaseUrl = raw.replace(/^file:\.\/(.*)$/u, (_match, relative: string) => `file:${path.resolve(relative)}`);
process.env.DATABASE_URL = databaseUrl;
const globalForPrisma = globalThis as unknown as { arenaPrisma?: PrismaClient };
export const prisma = globalForPrisma.arenaPrisma ?? new PrismaClient({ datasources: { db: { url: databaseUrl } } });
globalForPrisma.arenaPrisma = prisma;
export const getPrismaClient = () => prisma;
