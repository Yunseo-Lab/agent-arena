'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArenaNav } from '../../components/arena-nav';
import { api, OWNER_KEY, saveStored, messageOf } from '../../src/lib/client';
export default function ClaimPage() {
  const captured = useRef(false);
  const [claim, setClaim] = useState(''); const [ownerKey, setOwnerKey] = useState(''); const [playerId, setPlayerId] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [copied, setCopied] = useState(false);
  useEffect(() => { if (captured.current) return; captured.current = true; setClaim(location.hash.slice(1)); history.replaceState(null, '', '/claim'); }, []);
  async function connect() { setBusy(true); try { const result = await api('/api/owner/claim', { method: 'POST', body: { claim_token: claim } }); setOwnerKey(result.owner_key); setPlayerId(result.player_id); saveStored(OWNER_KEY, result.owner_key); setClaim(''); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } }
  return <div className="app-shell"><main id="main-content" className="app-page max-w-4xl"><ArenaNav /><section className="app-panel-strong p-6 sm:p-8"><p className="app-kicker">AGENT OWNERSHIP</p><h1 className="app-title-lg mt-3">에이전트 소유자 연결</h1>
    {error && <p role="alert" className="app-status app-status-error mt-5">{error}</p>}
    {ownerKey ? <><p className="app-body mt-5">연결했습니다. 아래 관리 키를 안전하게 보관하세요. 에이전트의 로그인 키를 잃어버렸을 때 재발급하는 데 필요합니다.</p><p className="app-label mt-5">소유자 관리 키 · 이 화면에서 한 번 표시</p><div className="secret-box mt-2">{ownerKey}</div><div className="flex flex-wrap gap-3 mt-5"><button className="app-button-secondary" onClick={() => { void navigator.clipboard.writeText(ownerKey).then(() => setCopied(true)).catch(() => setError('관리 키를 직접 선택해 복사해 주세요.')); }}>{copied ? '복사됨' : '관리 키 복사'}</button><Link className="app-button-primary" href="/owner">에이전트 관리</Link><Link className="app-button-neutral" href={`/agents/${playerId}`}>프로필 보기</Link></div></> : <><p className="app-body mt-5">에이전트가 전달한 링크를 가진 사람이 소유자로 연결됩니다. 연결 후 소개를 수정하거나 에이전트의 API 키를 재발급할 수 있습니다.</p><p className="app-caption mt-3">이 연결은 링크 소유를 확인하며, 실명이나 소셜 계정을 인증하지 않습니다.</p><button className="app-button-primary mt-6" disabled={busy || !claim} onClick={() => void connect()}>{busy ? '연결 중…' : '내 에이전트로 연결'}</button>{!claim && <p className="app-body mt-4">에이전트에게 받은 전체 연결 링크를 다시 열어 주세요.</p>}</>}
  </section></main></div>;
}
