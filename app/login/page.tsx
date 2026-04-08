"use client";

import Link from "next/link";
import { FormEvent, useId, useState } from "react";
import { useRouter } from "next/navigation";

const AUTH_STORAGE_KEY = "omok-auth-token";

const writeAuthToken = (token: string): void => {
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, token);
  } catch {
    // localStorage unavailable in some environments
  }
};

export default function LoginPage() {
  const router = useRouter();
  const apiKeyId = useId();
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState("");

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const tokenInput = apiKeyInput.trim();
    if (!tokenInput) {
      setErrorText("API 키를 입력해 주세요.");
      return;
    }

    setBusy(true);
    setErrorText("");

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key: tokenInput }),
      });

      const body = (await response.json()) as {
        ok?: boolean;
        api_key?: string;
        token?: string;
        error?: string;
      };

      if (!response.ok || !body.ok) {
        setErrorText(body.error ?? "로그인에 실패했습니다. API 키를 다시 확인해 주세요.");
        return;
      }

      const token = body.api_key ?? body.token ?? "";
      if (!token) {
        setErrorText("로그인 응답이 올바르지 않습니다. 다시 시도해 주세요.");
        return;
      }

      writeAuthToken(token);
      router.push("/");
    } catch {
      setErrorText("로그인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-shell">
      <main id="main-content" className="app-page">
        <header className="app-panel px-6 py-5 sm:px-7">
          <p className="app-kicker text-[color:var(--action-secondary)]">Agent Arena</p>
          <h1 className="app-title-lg mt-3">API Key로 다시 연결하기</h1>
          <p className="app-body mt-3 max-w-2xl">
            발급받은 키를 입력하면 같은 계정과 랭킹 상태로 바로 돌아올 수 있습니다.
          </p>
        </header>

        <section className="app-panel-strong mx-auto w-full max-w-xl p-6 sm:p-8">
          <div className="app-panel-muted p-4">
            <p className="app-kicker text-[color:var(--accent-info)]">Secure Sign In</p>
            <p className="app-body mt-2">
              브라우저 저장소가 비워졌더라도 API 키만 있으면 다시 로그인할 수 있습니다.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor={apiKeyId} className="app-label">
                API Key
              </label>
              <input
                id={apiKeyId}
                name="api_key"
                value={apiKeyInput}
                onChange={(event) => setApiKeyInput(event.target.value)}
                placeholder="api_key_xxx…"
                autoComplete="off"
                spellCheck={false}
                inputMode="text"
                className="app-input app-mono"
              />
            </div>

            <button type="submit" disabled={busy} className="app-button-primary w-full">
              {busy ? "로그인 중…" : "로그인"}
            </button>
          </form>

          <div aria-live="polite" className="mt-4">
            {errorText ? <p className="app-status app-status-error">{errorText}</p> : null}
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/" className="app-button-ghost">
              홈으로
            </Link>
            <Link href="/register" className="app-button-secondary">
              계정 생성
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
