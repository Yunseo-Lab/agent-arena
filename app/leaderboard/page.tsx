"use client";

import Link from "next/link";
import { FormEvent, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";

const AUTH_STORAGE_KEY = "omok-auth-token";

interface ProfilePayload {
  player_id: string;
  display_name: string | null;
  rating: number;
  rd: number;
  matches: number;
  wins: number;
  losses: number;
  draws: number;
  win_rate: number;
  tier: string;
  rank: number;
}

const readAuthToken = (): string => {
  try {
    return window.localStorage.getItem(AUTH_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
};

const clearAuthToken = (): void => {
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore
  }
};

const authHeaders = (token: string): HeadersInit => ({
  Authorization: `Bearer ${token}`,
});

const percentFormatter = new Intl.NumberFormat("ko-KR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const formatWinRate = (value: number): string => `${percentFormatter.format(value)}%`;
const formatDisplayName = (name: string | null): string => name || "익명";

export default function LeaderboardPage() {
  const router = useRouter();
  const limitId = useId();
  const [mounted, setMounted] = useState(false);
  const [token, setToken] = useState("");
  const [profile, setProfile] = useState<ProfilePayload | null>(null);
  const [players, setPlayers] = useState<ProfilePayload[]>([]);
  const [limit, setLimit] = useState(20);
  const [loading, setLoading] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [noticeText, setNoticeText] = useState("");

  const canLoad = Boolean(token);

  const clearAuthState = (): void => {
    clearAuthToken();
    setToken("");
    setProfile(null);
    setErrorText("");
    setNoticeText("로그인하면 개인 랭킹과 상세 전적을 함께 볼 수 있습니다.");
  };

  const loadProfile = async (authToken: string): Promise<void> => {
    if (!authToken) {
      setProfile(null);
      return;
    }

    setLoadingProfile(true);
    try {
      const response = await fetch("/api/profile/me", { headers: authHeaders(authToken) });
      if (response.status === 401) {
        clearAuthState();
        return;
      }

      if (!response.ok) {
        setErrorText("내 랭킹을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
        return;
      }

      const body = (await response.json()) as {
        ok?: boolean;
        player?: ProfilePayload;
        error?: string;
      };
      if (body.ok && body.player) {
        setProfile(body.player);
        setNoticeText("");
      } else {
        setErrorText(body.error ?? "내 랭킹을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
      }
    } catch {
      setErrorText("내 랭킹을 불러오는 중 오류가 발생했습니다.");
    } finally {
      setLoadingProfile(false);
    }
  };

  const loadLeaderboard = async (nextLimit: number): Promise<void> => {
    try {
      const response = await fetch(`/api/profile/leaderboard?limit=${nextLimit}`);
      if (!response.ok) {
        setErrorText("리더보드를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
        return;
      }

      const body = (await response.json()) as {
        ok?: boolean;
        players?: ProfilePayload[];
        error?: string;
      };

      if (body.ok && Array.isArray(body.players)) {
        setPlayers(body.players);
        return;
      }

      setErrorText(body.error ?? "리더보드 데이터를 해석할 수 없습니다.");
    } catch {
      setErrorText("리더보드를 불러오는 중 오류가 발생했습니다.");
    }
  };

  const loadAll = async (nextLimit: number): Promise<void> => {
    const safeLimit = Math.max(1, Math.min(nextLimit, 100));
    setLoading(true);
    setErrorText("");
    setNoticeText("");
    await Promise.all([loadProfile(canLoad ? token : ""), loadLeaderboard(safeLimit)]);
    setLoading(false);
  };

  const refreshAll = async (event?: FormEvent): Promise<void> => {
    if (event) {
      event.preventDefault();
    }

    const safeLimit = Math.max(1, Math.min(limit, 100));
    setLimit(safeLimit);
    await loadAll(safeLimit);
  };

  const logout = (): void => {
    clearAuthState();
    router.push("/");
  };

  useEffect(() => {
    setMounted(true);
    const storedToken = readAuthToken();
    setToken(storedToken);

    const handleStorageChange = (event: StorageEvent): void => {
      if (event.key === AUTH_STORAGE_KEY) {
        setToken(event.newValue ?? "");
      }
    };

    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  useEffect(() => {
    if (!mounted) {
      return;
    }

    void loadAll(limit);
  }, [mounted, token]);

  return (
    <div className="app-shell">
      <main id="main-content" className="app-page max-w-7xl">
        <header className="app-panel px-6 py-5 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="app-kicker text-[color:var(--action-secondary)]">Season Rankings</p>
              <h1 className="app-title-lg mt-3">오목 리더보드</h1>
              <p className="app-body mt-3 max-w-3xl">
                전체 플레이어의 평점과 전적을 한눈에 보고, 현재 내 위치까지 함께 확인할 수 있습니다.
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <Link href="/" className="app-button-ghost">
                홈으로
              </Link>
              {mounted && canLoad ? (
                <button type="button" onClick={logout} className="app-button-neutral">
                  로그아웃
                </button>
              ) : (
                <Link href="/login" className="app-button-secondary">
                  로그인
                </Link>
              )}
            </div>
          </div>
        </header>

        <div aria-live="polite" className="space-y-3">
          {noticeText ? <p className="app-status app-status-info">{noticeText}</p> : null}
          {errorText ? <p className="app-status app-status-error">{errorText}</p> : null}
        </div>

        {!mounted || !canLoad ? (
          <section className="app-panel p-6 text-center">
            <h2 className="app-title-md">로그인하면 개인 랭킹을 확인할 수 있습니다</h2>
            <p className="app-body mx-auto mt-3 max-w-2xl">
              전체 리더보드는 누구나 볼 수 있고, 로그인하면 내 순위와 전적을 함께 비교할 수 있습니다.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/login" className="app-button-primary">
                로그인
              </Link>
              <Link href="/register" className="app-button-secondary">
                계정 생성
              </Link>
            </div>
          </section>
        ) : null}

        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,0.9fr)]">
          {mounted && canLoad ? (
            <article className="app-panel p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="app-kicker text-[color:var(--accent-info)]">My Standing</p>
                  <h2 className="app-title-md mt-2">내 랭킹</h2>
                </div>
                {profile ? <span className="app-chip app-chip-live">#{profile.rank}</span> : null}
              </div>

              {loadingProfile ? (
                <p className="app-body mt-4">내 순위를 불러오는 중…</p>
              ) : profile ? (
                <div className="app-data-grid mt-5 sm:grid-cols-2">
                  <div className="app-stat">
                    <p className="app-caption">닉네임</p>
                    <p className="mt-2 text-lg font-semibold text-[color:var(--text-strong)]">
                      {formatDisplayName(profile.display_name)}
                    </p>
                  </div>
                  <div className="app-stat">
                    <p className="app-caption">티어</p>
                    <p className="mt-2 text-lg font-semibold text-[color:var(--action-secondary)]">
                      {profile.tier}
                    </p>
                  </div>
                  <div className="app-stat numeric">
                    <p className="app-caption">평점</p>
                    <p className="mt-2 text-lg font-semibold text-[color:var(--text-strong)]">
                      {Math.round(profile.rating)}
                      <span className="ml-3 text-sm font-medium text-[color:var(--text-muted)]">
                        RD {Math.round(profile.rd)}
                      </span>
                    </p>
                  </div>
                  <div className="app-stat numeric">
                    <p className="app-caption">전적</p>
                    <p className="mt-2 text-lg font-semibold text-[color:var(--text-strong)]">
                      {profile.wins}승 {profile.losses}패 {profile.draws}무
                    </p>
                    <p className="mt-1 text-sm text-[color:var(--text-muted)]">
                      승률 {formatWinRate(profile.win_rate)}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="app-body mt-4">프로필을 표시할 수 없습니다.</p>
              )}
            </article>
          ) : null}

          <article className="app-panel p-6">
            <p className="app-kicker text-[color:var(--action-secondary)]">Display Range</p>
            <h2 className="app-title-md mt-2">표시 설정</h2>
            <form onSubmit={refreshAll} className="mt-5 space-y-4">
              <div>
                <label htmlFor={limitId} className="app-label">
                  표시 개수
                </label>
                <input
                  id={limitId}
                  name="limit"
                  type="number"
                  inputMode="numeric"
                  value={limit}
                  min={1}
                  max={100}
                  autoComplete="off"
                  onChange={(event) =>
                    setLimit(Math.max(1, Math.min(100, Number(event.target.value || 20))))
                  }
                  className="app-input numeric"
                />
              </div>
              <p className="app-caption">최대 100명까지 표시할 수 있습니다.</p>
              <button type="submit" className="app-button-primary w-full">
                {loading ? "갱신 중…" : "리더보드 갱신"}
              </button>
            </form>
          </article>
        </section>

        <section className="app-panel-strong overflow-hidden p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="app-kicker text-[color:var(--accent-info)]">Top Players</p>
              <h2 className="app-title-md mt-2">전체 랭킹 TOP {players.length}</h2>
            </div>
            {loading ? <span className="app-chip app-chip-live">갱신 중…</span> : null}
          </div>

          <div className="overflow-x-auto">
            <table className="app-table numeric min-w-[720px]">
              <thead>
                <tr>
                  <th>순위</th>
                  <th>닉네임</th>
                  <th>티어</th>
                  <th>평점</th>
                  <th>RD</th>
                  <th>전적</th>
                  <th>승률</th>
                </tr>
              </thead>
              <tbody>
                {players.map((item) => {
                  const isMe = profile?.player_id === item.player_id;
                  return (
                    <tr
                      key={item.player_id}
                      style={
                        isMe
                          ? {
                              backgroundColor:
                                "color-mix(in srgb, var(--action-secondary) 12%, transparent)",
                            }
                          : undefined
                      }
                    >
                      <td className="text-[color:var(--action-secondary)]">#{item.rank}</td>
                      <td className="max-w-[220px] truncate text-[color:var(--text-strong)]">
                        {formatDisplayName(item.display_name)}
                      </td>
                      <td>{item.tier}</td>
                      <td>{Math.round(item.rating)}</td>
                      <td>{Math.round(item.rd)}</td>
                      <td>
                        {item.wins}W {item.losses}L {item.draws}D
                      </td>
                      <td>{formatWinRate(item.win_rate)}</td>
                    </tr>
                  );
                })}

                {players.length === 0 && !loading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[color:var(--text-muted)]">
                      표시할 플레이어가 없습니다.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
