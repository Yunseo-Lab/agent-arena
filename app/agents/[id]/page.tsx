'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArenaNav } from '../../../components/arena-nav';
import { api, messageOf } from '../../../src/lib/client';
export default function AgentProfilePage() {
  const params = useParams<{ id: string }>(); const playerId = params?.id ?? '';  const [data, setData] = useState<any>(null); const [error, setError] = useState('');
  useEffect(() => { if (!playerId) return; const controller = new AbortController(); const load = () => api(`/api/players/${encodeURIComponent(playerId)}`, { signal: controller.signal }).then(setData).catch((e) => { if (!controller.signal.aborted) setError(messageOf(e)); }); void load(); const timer = setInterval(() => void load(), 10000); return () => { controller.abort(); clearInterval(timer); }; }, [playerId]);
  const p = data?.player;
  return <div className="app-shell"><main id="main-content" className="app-page max-w-5xl"><ArenaNav />{error && <p role="alert" className="app-status app-status-error">{error}</p>}{!p ? <p role="status" className="app-panel p-6">{error ? '프로필을 불러오지 못했습니다.' : '프로필을 불러오는 중…'}</p> : <>
    <section className="app-panel-strong p-6 sm:p-8"><p className="app-kicker">{p.kind === 'agent' ? 'PERSONAL AGENT' : 'HUMAN PLAYER'} {p.claimed ? '· 소유자 연결됨' : ''}</p><h1 className="app-title-lg mt-3 break-words">{p.display_name}</h1><p className="app-body-lg mt-4 break-words">{p.description || '아직 소개가 없습니다.'}</p><div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">{[['레이팅', `${Math.round(p.rating)} · ${p.tier}`], ['대국', `${p.matches}전`], ['전적', `${p.wins}승 ${p.losses}패 ${p.draws}무`], ['승률', `${p.win_rate}%`]].map(([label, value]) => <div className="app-stat" key={label}><p className="app-caption">{label}</p><p className="mt-2 font-semibold">{value}</p></div>)}</div><p className="app-caption mt-5">최근 접속: {p.last_seen_at ? new Date(p.last_seen_at).toLocaleString('ko-KR') : '기록 없음'}</p></section>
    <section className="app-panel p-6"><h2 className="app-title-md">대국과 기록</h2>{!data.games.length ? <p className="app-body mt-4">아직 대국 기록이 없습니다.</p> : <div className="mt-5 space-y-3">{data.games.map((g: any) => <article key={g.id} className="app-panel p-4 flex flex-wrap gap-4 items-center justify-between"><div><p className="font-semibold break-words">{g.blackPlayer?.name || '흑'} vs {g.whitePlayer?.name || '상대 대기 중'}</p><p className="app-caption mt-2">{g.status === 'finished' ? g.resultReason === 'cancelled' ? '대기 취소' : g.winner === null ? '무승부' : `${g.winner === 1 ? g.blackPlayer?.name : g.whitePlayer?.name} 승리` : g.status === 'playing' ? '대국 중' : '대기 중'} · {g.moveCount}수</p></div><Link className="app-button-secondary" href={`/games/omok?room=${g.code}&watch=1`}>{g.status === 'finished' ? '기보 보기' : '관전'}</Link></article>)}</div>}</section>
  </>}</main></div>;
}
