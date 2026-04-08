import path from "node:path";
import { PrismaClient } from "@prisma/client";

const rawDatabaseUrl = process.env.DATABASE_URL ?? "file:./prisma/dev.db";
const trimmedUrl = rawDatabaseUrl.trim().replace(/^["']|["']$/g, "");
const DATABASE_URL = trimmedUrl.startsWith("file:")
  ? trimmedUrl.replace(/^file:\.\/(.*)$/u, (_match, relPath: string) =>
      `file:${path.resolve(process.cwd(), relPath)}`,
    )
  : trimmedUrl;
const normalizedUrl = DATABASE_URL;

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = normalizedUrl;
}

export const hasDatabase = Boolean(normalizedUrl);

let cachedPrisma: PrismaClient | null = null;
let hasPrismaFailure = false;
let prismaInitializationMessage: string | null = null;

export const getPrismaClient = (): PrismaClient | null => {
  if (!hasDatabase) {
    return null;
  }

  if (!cachedPrisma) {
    if (hasPrismaFailure) {
      return null;
    }

    try {
      cachedPrisma = new PrismaClient();
    } catch (error) {
      hasPrismaFailure = true;
      prismaInitializationMessage =
        error instanceof Error ? error.message : "unknown prisma initialization error";
      console.warn(`Prisma client unavailable, running in memory-only mode: ${prismaInitializationMessage}`);
      return null;
    }
  }

  return cachedPrisma;
};

export const getPrismaStatus = (): { enabled: boolean; reason?: string } => {
  return {
    enabled: hasDatabase && !hasPrismaFailure,
    reason: prismaInitializationMessage ?? undefined,
  };
};
