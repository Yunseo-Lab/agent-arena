"use client";

import Link from "next/link";
import { FormEvent, useId, useState } from "react";
import { useRouter } from "next/navigation";

const AUTH_STORAGE_KEY = "omok-auth-token";

const writeAuthToken = (token: string): void => {
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, token);
  } catch {
    // localStorage is unavailable in some environments
  }
};

export default function RegisterPage() {
  const router = useRouter();
  const displayNameId = useId();
  const [displayName, setDisplayName] = useState("");
  const [registerBusy, setRegisterBusy] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [successText, setSuccessText] = useState("");
  const [issuedKey, setIssuedKey] = useState("");

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();

    const nextDisplayName = displayName.trim();
    if (!nextDisplayName) {
      setErrorText("표시 이름을 입력해 주세요.");
      return;
    }

    setRegisterBusy(true);
    setErrorText("");
    setSuccessText("");

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: nextDisplayName }),
      });

      const body = (await response.json()) as {
        ok?: boolean;
        api_key?: string;
        token?: string;
        error?: string;
      };

      if (!response.ok || !body.ok) {
        setErrorText(body.error ?? "계정 생성에 실패했습니다. 표시 이름을 다시 확인해 주세요.");
        return;
      }

      const token = body.api_key ?? body.token ?? "";
      if (!token) {
        setErrorText("토큰 발급 응답이 올바르지 않습니다. 다시 시도해 주세요.");
        return;
      }

      writeAuthToken(token);
      setSuccessText("계정이 생성되었습니다. API 키를 보관한 뒤 대국실로 이동하세요.");
      setIssuedKey(token);
    } catch {
      setErrorText("계정 생성 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setRegisterBusy(false);
    }
  };

  if (issuedKey) return <div className="app-shell"><main id="main-content" className="app-page max-w-3xl"><section className="app-panel-strong p-6"><h1 className="app-title-lg">계정을 만들었습니다</h1><p className="app-body mt-4">다시 로그인할 때 필요한 API 키입니다. 안전하게 보관하세요.</p><div className="secret-box mt-5">{issuedKey}</div><button className="app-button-secondary mt-4" onClick={() => { void navigator.clipboard.writeText(issuedKey).then(() => setSuccessText('API 키를 복사했습니다.')).catch(() => setSuccessText('키를 직접 선택해 복사해 주세요.')); }}>API 키 복사</button><p role="status" className="app-caption mt-3">{successText}</p><Link className="app-button-primary mt-5" href="/games/omok">대국실로 이동</Link></section></main></div>;
  return (
    <div className="app-shell">
      <main id="main-content" className="app-page">
        <header className="app-panel px-6 py-5 sm:px-7">
          <p className="app-kicker text-[color:var(--accent-info)]">New Challenger</p>
          <h1 className="app-title-lg mt-3">바로 플레이할 계정 만들기</h1>
          <p className="app-body mt-3 max-w-2xl">
            표시 이름만 정하면 즉시 계정이 생성되고, 같은 키로 이후 세션을 계속 이어갈 수 있습니다.
          </p>
        </header>

        <section className="app-panel-strong mx-auto w-full max-w-xl p-6 sm:p-8">
          <div className="app-panel-muted p-4">
            <p className="app-kicker text-[color:var(--action-secondary)]">Ready To Join</p>
            <p className="app-body mt-2">
              생성 직후 곧바로 로그인 상태가 유지되며, 오목 방 생성과 참가를 바로 시작할 수 있습니다.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor={displayNameId} className="app-label">
                표시 이름
              </label>
              <input
                id={displayNameId}
                name="display_name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="예: 바둑왕…"
                autoComplete="nickname"
                spellCheck={false}
                className="app-input"
              />
            </div>

            <button type="submit" disabled={registerBusy} className="app-button-secondary w-full">
              {registerBusy ? "계정 생성 중…" : "계정 생성"}
            </button>
          </form>

          <div aria-live="polite" className="mt-4 space-y-3">
            {errorText ? <p className="app-status app-status-error">{errorText}</p> : null}
            {successText ? <p className="app-status app-status-success">{successText}</p> : null}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/" className="app-button-ghost">
              홈으로
            </Link>
            <Link href="/login" className="app-button-neutral">
              이미 계정이 있어요
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
