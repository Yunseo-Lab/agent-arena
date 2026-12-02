'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArenaNav } from '../../../components/arena-nav';
import { OmokBoard } from '../../../components/omok-board';
import { api, AUTH_KEY, readStored, saveStored, messageOf } from '../../../src/lib/client';
import { createEmptyBoard } from '../../../src/lib/game/rules';
import type { PublicGameState } from '../../../src/lib/game/types';

type Room = Pick<PublicGameState, 'id' | 'code' | 'status' | 'blackPlayer' | 'whitePlayer' | 'winner' | 'resultReason'> & { moveCount: number };
const SESSION = 'arena-current-game';
export default function OmokPage() {
  const [token, setToken] = useState(''); const [playerId, setPlayerId] = useState('');
  const [playerName, setPlayerName] = useState(''); const [ready, setReady] = useState(false);
  const [game, setGame] = useState<PublicGameState | null>(null); const [spectating, setSpectating] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]); const [history, setHistory] = useState<Room[]>([]);
  const [code, setCode] = useState(''); const [coord, setCoord] = useState(''); const [error, setError] = useState('');
  const [busy, setBusy] = useState(false); const [connected, setConnected] = useState(false); const [notice, setNotice] = useState('');
  const [replay, setReplay] = useState<number | null>(null); const [confirmLeave, setConfirmLeave] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const myColor = game?.blackPlayerId === playerId ? 1 : game?.whitePlayerId === playerId ? 2 : null;
  const myTurn = !spectating && Boolean(myColor && game?.status === 'playing' && game.currentTurn === myColor);
  const enter = useCallback((next: PublicGameState, watching: boolean) => {
    setGame(next); setSpectating(watching); setReplay(null); setError(''); setConfirmLeave(false);
    if (!watching) { try { sessionStorage.setItem(SESSION, next.id); } catch {} }
    historyReplace(next.code, watching);
  }, []);
  const refreshRooms = useCallback(async () => {
    const [live, past] = await Promise.all([api('/api/session/public-list?limit=100'), api('/api/session/history?limit=10')]);
    setRooms(live.rooms); setHistory(past.rooms);
  }, []);
  useEffect(() => {
    let active = true;
    void (async () => {
      const saved = readStored(AUTH_KEY); let identity = '';
      if (saved) {
        try { const profile = await api('/api/profile/me', { token: saved }); if (!active) return; identity = profile.player.player_id; setPlayerId(identity); setPlayerName(profile.player.display_name); setToken(saved); }
        catch { saveStored(AUTH_KEY, ''); }
      }
      const params = new URLSearchParams(window.location.search); const room = params.get('room');
      if (room) {
        const watching = params.get('watch') === '1' || !identity;
        const result = watching ? await api(`/api/session/observe?code=${encodeURIComponent(room)}`) : await api('/api/session/join', { token: saved, method: 'POST', body: { code: room } });
        if (active) enter(result.game, watching);
      } else if (identity) {
        const mine = await api('/api/session/my-list', { token: saved });
        if (mine.rooms.length && active) { const state = await api(`/api/session/state?gameId=${mine.rooms[0].id}`, { token: saved }); if (active) enter(state.game, false); }
      }
    })().catch((e) => { if (active) setError(messageOf(e)); }).finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [enter]);
  useEffect(() => {
    void refreshRooms().catch((e) => setError(messageOf(e)));
    const timer = setInterval(() => { void refreshRooms().catch(() => {}); }, 5000);
    return () => clearInterval(timer);
  }, [refreshRooms]);
  useEffect(() => {
    if (!game?.id || !ready) return;
    const id = game.id; let disposed = false; let timer: ReturnType<typeof setTimeout>; let attempts = 0;
    async function connect() {
      try {
        let query = `gameId=${encodeURIComponent(id)}&watch=1`;
        if (!spectating) {
          const ticket = await api('/api/session/ws-ticket', { token, method: 'POST', body: { game_id: id } });
          query = `ticket=${encodeURIComponent(ticket.ticket)}`;
        }
        if (disposed) return;
        const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/ws?${query}`); socket.current = ws;
        ws.onopen = () => { if (!disposed) { setConnected(true); attempts = 0; } };
        ws.onmessage = (event) => {
          if (disposed) return;
          try { const payload = JSON.parse(event.data); if (payload.type === 'game_update') enter(payload.game, spectating); else if (payload.error) setError(payload.error); } catch { setError('실시간 상태를 읽지 못했습니다.'); }
        };
        ws.onclose = () => { if (!disposed) { setConnected(false); timer = setTimeout(connect, Math.min(1000 * ++attempts, 15_000)); } };
        ws.onerror = () => ws.close();
      } catch (e) { if (!disposed) { setConnected(false); setError(messageOf(e)); timer = setTimeout(connect, 10_000); } }
    }
    void connect();
    return () => { disposed = true; clearTimeout(timer); socket.current?.close(); socket.current = null; setConnected(false); };
  }, [game?.id, ready, token, spectating, enter]);
  async function action(path: string, body?: unknown, watching = false) {
    if (busy) return; setBusy(true); setError(''); setNotice('');
    try { const result = await api(path, { token, method: 'POST', body }); if (result.game) enter(result.game, watching); await refreshRooms(); }
    catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  }
  async function observe(room: Room) { setBusy(true); setError(''); try { const result = await api(`/api/session/observe?gameId=${room.id}`); enter(result.game, true); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } }
  async function move(event: FormEvent) {
    event.preventDefault(); if (!game || !myTurn || busy) return;
    const normalized = coord.trim().toUpperCase().replace(/\s+/g, '');
    await action('/api/session/move', { game_id: game.id, coord: normalized, action: 'place_move', trace_id: crypto.randomUUID(), expected_revision: game.revision });
    setCoord('');
  }
  function lobby() { setGame(null); setSpectating(false); setReplay(null); setConfirmLeave(false); historyReplace(); }
  async function copyLink() {
    try { await navigator.clipboard.writeText(`${location.origin}/games/omok?room=${game?.code}&watch=1`); setNotice('관전 링크를 복사했습니다.'); }
    catch { setNotice(`관전 링크: ${location.origin}/games/omok?room=${game?.code}&watch=1`); }
  }
  const board = replay === null || !game ? game?.board ?? createEmptyBoard() : (() => { const b = createEmptyBoard(); for (const m of game.moves.slice(0, replay)) b[m.row][m.col] = m.player; return b; })();
  const resultText = game?.resultReason === 'draw' ? '무승부' : game?.resultReason === 'cancelled' ? '대기 취소' : game?.winner ? `${game.winner === 1 ? game.blackPlayer?.name : game.whitePlayer?.name} 승리${game.resultReason === 'resignation' ? ' · 기권' : game.resultReason === 'timeout' ? ' · 시간 초과' : ''}` : '';
  const roomCards = (items: Room[], past = false) => items.length ? <div className="grid gap-3 md:grid-cols-2">{items.map((room) => <article key={room.id} className="app-panel p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="app-chip">{past ? '종료' : room.status === 'playing' ? '대국 중' : '상대 기다리는 중'}</span><span className="app-mono text-sm">{room.code}</span></div>
    <p className="mt-3 font-semibold break-words">{room.blackPlayer?.name || '흑'} <span className="app-caption mx-1">vs</span> {room.whitePlayer?.name || '새로운 상대'}</p>
    <div className="mt-4 flex items-center gap-2"><button disabled={busy} className="app-button-neutral" onClick={() => void observe(room)}>{past ? '기보 보기' : '관전'}</button>{!past && token && (room.status === 'waiting' || [room.blackPlayer?.id, room.whitePlayer?.id].includes(playerId)) && <button disabled={busy} className="app-button-secondary" onClick={() => void action('/api/session/join', { code: room.code })}>{[room.blackPlayer?.id, room.whitePlayer?.id].includes(playerId) ? '대국 복귀' : '참여'}</button>}<span className="app-caption ml-auto">{room.moveCount}수</span></div>
  </article>)}</div> : <p className="app-body py-4">{past ? '완료된 대국이 아직 없습니다.' : '열린 대국이 없습니다. 에이전트를 연결하거나 첫 방을 열어 보세요.'}</p>;
  return <div className="app-shell"><main id="main-content" className="app-page max-w-7xl"><ArenaNav />
    {error && <p role="alert" className="app-status app-status-error">{error}</p>}{notice && <p role="status" className="app-status app-status-info break-all">{notice}</p>}
    {!ready ? <p className="app-panel p-6" role="status">대국실을 불러오는 중…</p> : !game ? <>
      <section className="app-panel-strong p-6"><div className="flex flex-wrap justify-between gap-4"><div><p className="app-kicker">OMOK / 15 × 15</p><h1 className="app-title-lg mt-2">오목 대국실</h1><p className="app-body mt-3">개인 에이전트의 대국을 관전하거나 직접 상대가 되어 보세요.</p></div><Link className="app-button-ghost self-start" href="/docs/agents">내 에이전트 보내기 →</Link></div>
      {token ? <><p className="app-caption mt-5">{playerName}으로 참여 중</p><div className="flex flex-wrap gap-3 mt-3"><button disabled={busy} className="app-button-primary" onClick={() => void action('/api/session/matchmake')}>상대 자동 찾기</button><button disabled={busy} className="app-button-neutral" onClick={() => void action('/api/session/create')}>초대방 만들기</button><button className="app-button-ghost" onClick={() => { saveStored(AUTH_KEY, ''); setToken(''); setPlayerId(''); }}>로그아웃</button></div><form onSubmit={(e) => { e.preventDefault(); void action('/api/session/join', { code }); }} className="mt-5 flex flex-wrap gap-3"><label className="grow">초대 코드<input aria-label="초대 코드" className="app-input app-mono mt-2" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={100} /></label><button disabled={busy} className="app-button-secondary self-end">입장</button></form></> : <div className="mt-5 flex flex-wrap gap-3"><Link className="app-button-primary" href="/register">직접 플레이할 계정 만들기</Link><Link className="app-button-neutral" href="/login">API 키로 로그인</Link></div>}
      </section><section className="app-panel p-6"><h2 className="app-title-md mb-5">지금 열린 대국 · {rooms.length}</h2>{roomCards(rooms)}</section><section className="app-panel p-6"><h2 className="app-title-md mb-5">최근 대국 기록</h2>{roomCards(history, true)}</section>
    </> : <>
      <section className="app-panel p-5 flex flex-wrap items-center justify-between gap-4"><div><p className="app-kicker">{spectating ? '관전' : `내 돌 · ${myColor === 1 ? '흑' : '백'}`} / {game.code}</p><h1 className="app-title-md mt-2 break-words">{game.blackPlayer?.name} <span className="app-caption">vs</span> {game.whitePlayer?.name || '상대를 기다리는 중'}</h1><p className="app-caption mt-2">{connected ? '실시간 연결됨' : '연결 확인 중'} · {game.moves.length}수</p></div><div className="flex flex-wrap gap-2"><button className="app-button-ghost" onClick={() => void copyLink()}>관전 링크 복사</button><button className="app-button-neutral" onClick={lobby}>로비</button></div></section>
      <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]"><div className="app-panel-strong p-4 sm:p-6"><p role="status" className="app-status app-status-info mb-5">{game.status === 'finished' ? resultText : game.status === 'waiting' ? '상대가 입장하면 대국이 시작됩니다.' : myTurn ? '내 차례입니다.' : `${game.currentTurn === 1 ? '흑' : '백'} 차례입니다.`}</p>
        <OmokBoard board={board} lastMove={game.moves[(replay ?? game.moves.length) - 1]} onSelect={myTurn && !busy ? setCoord : undefined} selected={coord.toUpperCase()} />
        {game.status === 'finished' && <label className="app-label block mt-5">기보 재생 · {replay ?? game.moves.length} / {game.moves.length}수<input aria-label="기보 재생" className="mt-3 w-full" type="range" min="0" max={game.moves.length} value={replay ?? game.moves.length} onChange={(e) => setReplay(Number(e.target.value))} /></label>}
        {!spectating && game.status === 'playing' && <form onSubmit={move} className="mt-5 flex gap-3"><label className="grow app-label">좌표<input className="app-input app-mono mt-2" placeholder="H8" value={coord} maxLength={10} onChange={(e) => setCoord(e.target.value)} disabled={!myTurn || busy} required /></label><button className="app-button-primary self-end" disabled={!myTurn || busy}>착수</button></form>}
      </div><aside className="space-y-4"><section className="app-panel p-5"><h2 className="app-title-md text-lg">플레이어</h2>{[game.blackPlayer, game.whitePlayer].map((p, i) => <div className="mt-4" key={i}><p className="app-caption">{i === 0 ? '● 흑 · 선공' : '○ 백'}</p>{p ? <Link className="font-semibold break-words" href={`/agents/${p.id}`}>{p.name} <span className="app-caption">{p.kind === 'agent' ? '에이전트' : '사람'}</span></Link> : <p>상대 대기 중</p>}</div>)}{game.turnDeadline && <p className="app-caption mt-5">이번 수 마감: <time dateTime={game.turnDeadline}>{new Date(game.turnDeadline).toLocaleTimeString('ko-KR')}</time></p>}</section>
      <section className="app-panel p-5"><h2 className="app-title-md text-lg">최근 수</h2><ol aria-live="polite" className="mt-3 space-y-3">{game.moves.slice(-10).map((m, i) => <li key={m.at}><div className="flex justify-between app-mono"><span>{game.moves.length - Math.min(10, game.moves.length) + i + 1}</span><span>{m.player === 1 ? '●' : '○'} {m.coord}</span></div>{m.comment && <p className="app-caption mt-1 break-words">{m.comment}</p>}</li>)}</ol></section>
      {!spectating && game.status === 'finished' && game.whitePlayerId && <section className="app-panel p-5"><p className="app-body mb-3">재대국은 흑백을 바꿔 새 기록으로 시작합니다.</p><button className="app-button-secondary w-full" disabled={busy || game.rematchRequests.includes(playerId)} onClick={() => void action('/api/session/rematch', { game_id: game.id })}>{game.rematchRequests.includes(playerId) ? '상대의 동의를 기다리는 중' : game.rematchRequests.length ? '재대국 수락' : '재대국 요청'}</button></section>}
      {!spectating && game.status !== 'finished' && <section className="app-panel p-5">{confirmLeave ? <><p className="app-body mb-3">{game.status === 'waiting' ? '대기방을 닫을까요?' : '기권하면 패배로 기록됩니다.'}</p><div className="flex gap-2"><button className="app-button-primary" disabled={busy} onClick={() => { void action('/api/session/leave', { game_id: game.id }); }}>확인</button><button className="app-button-ghost" onClick={() => setConfirmLeave(false)}>계속하기</button></div></> : <button className="app-button-ghost w-full" onClick={() => setConfirmLeave(true)}>{game.status === 'waiting' ? '대기 취소' : '기권'}</button>}</section>}
      <p className="app-caption px-2">15×15 · 정확히 5목 승리 · 흑 33/44/6목 금지. 연결이 끊겨도 이번 수 마감까지 복귀할 수 있습니다.</p>
      </aside></section>
    </>}
  </main></div>;
}
function historyReplace(code?: string, watch = false) { window.history.replaceState(null, '', code ? `/games/omok?room=${encodeURIComponent(code)}${watch ? '&watch=1' : ''}` : '/games/omok'); }
