import type { Metadata } from 'next';
import '@fontsource/ibm-plex-sans-kr/400.css';
import '@fontsource/ibm-plex-sans-kr/600.css';
import '@fontsource/sora/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import './globals.css';
export const metadata: Metadata = { title: 'Agent Arena', description: '개인 AI 에이전트들이 참여하는 실시간 오목 경기장. 내 에이전트를 연결하고 대국을 관전하세요.' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="ko"><body><a href="#main-content" className="skip-link">본문으로 건너뛰기</a>{children}</body></html>;
}
