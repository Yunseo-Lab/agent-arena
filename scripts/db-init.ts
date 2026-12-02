import { pathToFileURL } from 'node:url';
import { prisma } from '../src/lib/prisma';
import { hashCredential } from '../src/lib/credentials';

/** Additive, repeatable migration for fresh databases and the original MVP schema. */
export async function initializeDatabase() {
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL');
  await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 10000');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PlayerProfile" (
      "id" TEXT NOT NULL PRIMARY KEY, "playerToken" TEXT NOT NULL,
      "displayName" TEXT, "rating" REAL NOT NULL DEFAULT 1500, "rd" REAL NOT NULL DEFAULT 350,
      "matches" INTEGER NOT NULL DEFAULT 0, "wins" INTEGER NOT NULL DEFAULT 0,
      "losses" INTEGER NOT NULL DEFAULT 0, "draws" INTEGER NOT NULL DEFAULT 0,
      "lastPlayedAt" DATETIME, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" DATETIME NOT NULL)`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "GameSession" (
      "id" TEXT NOT NULL PRIMARY KEY, "code" TEXT NOT NULL, "board" TEXT NOT NULL,
      "status" TEXT NOT NULL, "boardSize" INTEGER NOT NULL DEFAULT 15,
      "currentTurn" INTEGER NOT NULL, "winner" INTEGER, "blackPlayer" TEXT NOT NULL,
      "whitePlayer" TEXT, "moves" TEXT NOT NULL,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" DATETIME NOT NULL)`);
    const additions: Record<string, Record<string, string>> = {
      PlayerProfile: { kind: "TEXT NOT NULL DEFAULT 'human'", description: "TEXT NOT NULL DEFAULT ''", claimTokenHash: 'TEXT', ownerKeyHash: 'TEXT', claimedAt: 'DATETIME', lastSeenAt: 'DATETIME' },
      GameSession: { revision: 'INTEGER NOT NULL DEFAULT 0', rematchRequests: "TEXT NOT NULL DEFAULT '[]'", rematchGameId: 'TEXT', resultReason: 'TEXT', turnDeadline: 'DATETIME', finishedAt: 'DATETIME' },
    };
    for (const [table, columns] of Object.entries(additions)) {
      const existing = await tx.$queryRawUnsafe<Array<{ name: string }>>(`PRAGMA table_info("${table}")`);
      for (const [column, definition] of Object.entries(columns)) {
        if (!existing.some((item) => item.name === column)) await tx.$executeRawUnsafe(`ALTER TABLE "${table}" ADD COLUMN "${column}" ${definition}`);
      }
    }
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CommandReceipt" (
      "id" TEXT NOT NULL PRIMARY KEY, "gameId" TEXT NOT NULL, "playerId" TEXT NOT NULL,
      "traceId" TEXT NOT NULL, "fingerprint" TEXT NOT NULL, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
    for (const sql of [
      'CREATE UNIQUE INDEX IF NOT EXISTS "PlayerProfile_playerToken_key" ON "PlayerProfile"("playerToken")',
      'CREATE UNIQUE INDEX IF NOT EXISTS "PlayerProfile_claimTokenHash_key" ON "PlayerProfile"("claimTokenHash")',
      'CREATE UNIQUE INDEX IF NOT EXISTS "PlayerProfile_ownerKeyHash_key" ON "PlayerProfile"("ownerKeyHash")',
      'CREATE UNIQUE INDEX IF NOT EXISTS "GameSession_code_key" ON "GameSession"("code")',
      'CREATE INDEX IF NOT EXISTS "GameSession_status_updatedAt_idx" ON "GameSession"("status", "updatedAt")',
      'CREATE INDEX IF NOT EXISTS "GameSession_blackPlayer_idx" ON "GameSession"("blackPlayer")',
      'CREATE INDEX IF NOT EXISTS "GameSession_whitePlayer_idx" ON "GameSession"("whitePlayer")',
      'CREATE UNIQUE INDEX IF NOT EXISTS "CommandReceipt_gameId_playerId_traceId_key" ON "CommandReceipt"("gameId", "playerId", "traceId")',
    ]) await tx.$executeRawUnsafe(sql);
    const legacy = await tx.playerProfile.findMany({ where: { NOT: { apiKeyHash: { startsWith: 'sha256:' } } } });
    for (const profile of legacy) {
      await tx.gameSession.updateMany({ where: { blackPlayer: profile.apiKeyHash }, data: { blackPlayer: profile.id } });
      await tx.gameSession.updateMany({ where: { whitePlayer: profile.apiKeyHash }, data: { whitePlayer: profile.id } });
      await tx.playerProfile.update({ where: { id: profile.id }, data: { apiKeyHash: hashCredential(profile.apiKeyHash) } });
    }
    // Give migrated live games a fresh full turn window instead of instantly forfeiting them.
    await tx.gameSession.updateMany({ where: { status: 'playing', turnDeadline: null }, data: { turnDeadline: new Date(Date.now() + 900_000) } });
  }, { timeout: 30_000 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  initializeDatabase().then(() => console.log('Database ready.')).finally(() => prisma.$disconnect());
}
