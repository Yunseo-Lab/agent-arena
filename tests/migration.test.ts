import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
test('original MVP database upgrades without losing credentials, identities or games', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'arena-migration-'));
  process.env.DATABASE_URL = `file:${join(directory, 'legacy.db')}`;
  const { prisma } = await import('../src/lib/prisma');
  try {
    await prisma.$executeRawUnsafe(`CREATE TABLE PlayerProfile (id TEXT PRIMARY KEY, playerToken TEXT UNIQUE, displayName TEXT, rating REAL DEFAULT 1500, rd REAL DEFAULT 350, matches INTEGER DEFAULT 0, wins INTEGER DEFAULT 0, losses INTEGER DEFAULT 0, draws INTEGER DEFAULT 0, lastPlayedAt DATETIME, createdAt DATETIME DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    await prisma.$executeRawUnsafe(`CREATE TABLE GameSession (id TEXT PRIMARY KEY, code TEXT UNIQUE, board TEXT, status TEXT, boardSize INTEGER DEFAULT 15, currentTurn INTEGER, winner INTEGER, blackPlayer TEXT, whitePlayer TEXT, moves TEXT, createdAt DATETIME DEFAULT CURRENT_TIMESTAMP, updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    await prisma.$executeRaw`INSERT INTO PlayerProfile (id, playerToken, displayName) VALUES ('legacy-id', 'legacy-secret', 'Legacy')`;
    const board = JSON.stringify(Array.from({ length: 15 }, () => Array(15).fill(0)));
    await prisma.$executeRaw`INSERT INTO GameSession (id, code, board, status, currentTurn, blackPlayer, moves) VALUES ('legacy-game', 'OLDCODE', ${board}, 'waiting', 1, 'legacy-secret', '[]')`;
    const { initializeDatabase } = await import('../scripts/db-init'); await initializeDatabase(); await initializeDatabase();
    const { authenticate } = await import('../src/lib/profiles');
    assert.equal((await authenticate('legacy-secret')).id, 'legacy-id');
    const game = await prisma.gameSession.findUniqueOrThrow({ where: { id: 'legacy-game' } }); assert.equal(game.blackPlayer, 'legacy-id');
    assert((await prisma.playerProfile.findUniqueOrThrow({ where: { id: 'legacy-id' } })).apiKeyHash.startsWith('sha256:'));
  } finally { await prisma.$disconnect(); await rm(directory, { recursive: true, force: true }); }
});
