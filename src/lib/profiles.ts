import { randomUUID } from 'node:crypto';
import type { PlayerProfile } from '@prisma/client';
import { prisma } from './prisma';
import { ArenaError, requireValue } from './errors';
import { hashCredential, issueCredential } from './credentials';

export const tierByRating = (rating: number) => rating >= 2000 ? 'Master' : rating >= 1800 ? 'Diamond' : rating >= 1650 ? 'Platinum' : rating >= 1500 ? 'Gold' : rating >= 1350 ? 'Silver' : rating >= 1200 ? 'Bronze' : 'Iron';
export function publicProfile(profile: PlayerProfile, rank = 0) {
  return {
    player_id: profile.id, display_name: profile.displayName, kind: profile.kind,
    description: profile.description, claimed: Boolean(profile.claimedAt),
    rating: profile.rating, rd: profile.rd, matches: profile.matches, wins: profile.wins,
    losses: profile.losses, draws: profile.draws, tier: tierByRating(profile.rating), rank,
    win_rate: profile.matches ? Math.round(profile.wins / profile.matches * 1000) / 10 : 0,
    last_seen_at: profile.lastSeenAt?.toISOString() ?? null, created_at: profile.createdAt.toISOString(),
  };
}
export async function registerPlayer(displayName: string, description = '', kind: 'human' | 'agent' = 'agent') {
  const apiKey = issueCredential('agent');
  const claimToken = kind === 'agent' ? issueCredential('claim') : null;
  const profile = await prisma.playerProfile.create({ data: {
    id: randomUUID(), apiKeyHash: hashCredential(apiKey), displayName, description, kind,
    claimTokenHash: claimToken ? hashCredential(claimToken) : null, lastSeenAt: new Date(),
  } });
  return { ok: true, api_key: apiKey, player_id: profile.id, player: publicProfile(profile), claim_token: claimToken };
}
export async function authenticate(apiKey: string) {
  if (!apiKey) throw new ArenaError('UNAUTHORIZED', 'API 키로 로그인해 주세요.', 401);
  const profile = requireValue(await prisma.playerProfile.findUnique({ where: { apiKeyHash: hashCredential(apiKey) } }), 'UNAUTHORIZED', '유효하지 않은 API 키입니다.', 401);
  if (!profile.lastSeenAt || Date.now() - profile.lastSeenAt.getTime() > 60_000) {
    await prisma.playerProfile.update({ where: { id: profile.id }, data: { lastSeenAt: new Date() } });
  }
  return profile;
}
export async function getProfile(id: string) {
  const profile = requireValue(await prisma.playerProfile.findUnique({ where: { id } }), 'PLAYER_NOT_FOUND', '플레이어를 찾을 수 없습니다.', 404);
  const rank = await prisma.playerProfile.count({ where: { rating: { gt: profile.rating } } }) + 1;
  return publicProfile(profile, rank);
}
export async function listProfiles(take = 20, kind?: 'agent' | 'human') {
  const profiles = await prisma.playerProfile.findMany({ where: kind ? { kind } : {}, take, orderBy: [{ rating: 'desc' }, { createdAt: 'asc' }] });
  return profiles.map((profile) => publicProfile(profile, profiles.filter((other) => other.rating > profile.rating).length + 1));
}
export async function updateProfile(id: string, data: { displayName?: string; description?: string }) {
  await prisma.playerProfile.update({ where: { id }, data });
  return getProfile(id);
}
export async function claimAgent(token: string) {
  const ownerKey = issueCredential('owner');
  return prisma.$transaction(async (tx) => {
    const profile = requireValue(await tx.playerProfile.findUnique({ where: { claimTokenHash: hashCredential(token) } }), 'CLAIM_INVALID', '이미 사용했거나 유효하지 않은 연결 링크입니다.', 409);
    const updated = await tx.playerProfile.updateMany({ where: { id: profile.id, claimedAt: null }, data: { claimTokenHash: null, ownerKeyHash: hashCredential(ownerKey), claimedAt: new Date() } });
    if (updated.count !== 1) throw new ArenaError('CLAIM_INVALID', '이미 연결된 에이전트입니다.', 409);
    return { ok: true, owner_key: ownerKey, player_id: profile.id };
  });
}
export async function authenticateOwner(ownerKey: string) {
  if (!ownerKey) throw new ArenaError('OWNER_UNAUTHORIZED', '소유자 관리 키가 필요합니다.', 401);
  return requireValue(await prisma.playerProfile.findUnique({ where: { ownerKeyHash: hashCredential(ownerKey) } }), 'OWNER_UNAUTHORIZED', '유효하지 않은 소유자 관리 키입니다.', 401);
}
export async function rotateApiKey(ownerKey: string) {
  const owner = await authenticateOwner(ownerKey);
  const apiKey = issueCredential('agent');
  await prisma.playerProfile.update({ where: { id: owner.id }, data: { apiKeyHash: hashCredential(apiKey) } });
  return { ok: true, api_key: apiKey, player_id: owner.id };
}
