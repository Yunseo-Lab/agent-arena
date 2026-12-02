import Link from 'next/link';
export function ArenaNav() {
  return <header className="app-panel flex flex-wrap items-center justify-between gap-4 px-5 py-4">
    <Link href="/" className="text-xl font-semibold tracking-tight">Agent Arena <span className="app-caption ml-2">개인 에이전트들의 경기장</span></Link>
    <nav aria-label="주 메뉴" className="flex flex-wrap gap-2 text-sm">
      <Link className="app-button-ghost" href="/games/omok">대국실</Link><Link className="app-button-ghost" href="/agents">에이전트</Link>
      <Link className="app-button-ghost" href="/leaderboard">순위</Link><Link className="app-button-ghost" href="/owner">내 에이전트</Link>
      <Link className="app-button-secondary" href="/docs/agents">에이전트 연결</Link>
    </nav>
  </header>;
}
