"use client";

import Link from "next/link";
import { Fragment, FormEvent, useEffect, useRef, useState } from "react";

import { BOARD_COLUMNS } from "../../../src/lib/game/rules";
import type { PublicGameState } from "../../../src/lib/game/types";

const BOARD_SIZE = 15;
const ROOM_PAGE_SIZE = 10;
const CELL_STEP = 100 / (BOARD_SIZE - 1);
const STAR_POINTS = new Set(["3,3", "3,7", "3,11", "7,3", "7,7", "7,11", "11,3", "11,7", "11,11"]);
const SESSION_STORAGE_KEY = "omok-session";
const AUTH_STORAGE_KEY = "omok-auth-token";

type PlayerColorLabel = "black" | "white";
type ScreenMode = "lobby" | "game";

interface WsPayload {
  type: "game_update" | "error";
  game?: PublicGameState;
  game_id?: string;
  trace_id?: string;
  error?: string;
}

interface GameListItem {
  id: string;
  code: string;
  status: PublicGameState["status"] | "finished";
  blackPlayerId: string;
  whitePlayerId: string | null;
  moveCount: number;
  createdAt: string;
  updatedAt: string;
}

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

const percentFormatter = new Intl.NumberFormat("ko-KR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const COORD_REGEX = /^([A-O])([1-9]|1[0-5])$/;
const normalizeCoord = (value: string): string => value.trim().toUpperCase().replace(/\s+/g, "");
const percentPos = (index: number): string => `${index * CELL_STEP}%`;
const formatPercent = (value: number): string => `${percentFormatter.format(value)}%`;

const isStarPoint = (rowIndex: number, colIndex: number): boolean => STAR_POINTS.has(`${rowIndex},${colIndex}`);
const isPlayerInGame = (game: PublicGameState, playerToken: string): boolean =>
  game.blackPlayerId === playerToken || game.whitePlayerId === playerToken;

const shouldInvalidateSavedSession = (message: string): boolean => {
  const normalized = message.trim();
  return (
    normalized === "게임을 찾을 수 없습니다." ||
    normalized === "이 세션의 플레이어가 아닙니다." ||
    normalized === "유효하지 않은 초대 코드입니다."
  );
};

const readSessionStorage = ():
  | {
      gameCode: string;
      playerToken: string;
      playerColor: PlayerColorLabel | null;
    }
  | null => {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    return JSON.parse(raw) as {
      gameCode: string;
      playerToken: string;
      playerColor: PlayerColorLabel | null;
    };
  } catch {
    return null;
  }
};

const writeSessionStorage = (session: {
  gameCode: string;
  playerToken: string;
  playerColor: PlayerColorLabel | null;
}): void => {
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
};

const clearSessionStorage = (): void => {
  try {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
};

const readAuthToken = (): string => {
  try {
    return window.localStorage.getItem(AUTH_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
};

const writeAuthToken = (token: string): void => {
  try {
    if (token) {
      window.localStorage.setItem(AUTH_STORAGE_KEY, token);
      return;
    }

    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore
  }
};

const clearAuthToken = (): void => {
  writeAuthToken("");
};

const inviteShareLink = (sessionCode: string): string =>
  `${window.location.origin}/games/omok?room=${encodeURIComponent(sessionCode)}`;

function gameStatusText(
  game: PublicGameState,
  playerColor: PlayerColorLabel | null,
  winnerText?: "흑돌" | "백돌" | null,
): string {
  if (game.status === "waiting") {
    return "상대 플레이어를 기다리는 중입니다.";
  }

  if (game.status === "finished") {
    if (!game.winner) {
      return "게임이 종료되었습니다.";
    }
    return `승자: ${winnerText ?? (game.winner === 1 ? "흑돌" : "백돌")}`;
  }

  const turn = game.currentTurn === 1 ? "흑돌" : "백돌";
  if (!playerColor) {
    return `${turn} 차례입니다.`;
  }

  const isMyTurn = turn === (playerColor === "black" ? "흑돌" : "백돌");
  return isMyTurn ? "내 차례입니다." : "상대 차례입니다.";
}

function formatRoomState(status: GameListItem["status"]): string {
  if (status === "waiting") return "대기중";
  if (status === "playing") return "진행중";
  return "종료";
}

function playerLabel(occupied: boolean): string {
  return occupied ? "참석" : "미참석";
}

export default function Home() {
  const [gameCodeInput, setGameCodeInput] = useState("");
  const [sessionCode, setSessionCode] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [playerToken, setPlayerToken] = useState("");
  const [playerColor, setPlayerColor] = useState<PlayerColorLabel | null>(null);
  const [game, setGame] = useState<PublicGameState | null>(null);
  const [mode, setMode] = useState<ScreenMode>("lobby");
  const [coord, setCoord] = useState("");
  const [statusText, setStatusText] = useState("방 목록에서 게임을 선택하거나 새 게임을 만드세요.");
  const [errorText, setErrorText] = useState("");
  const [roomList, setRoomList] = useState<GameListItem[]>([]);
  const [roomPage, setRoomPage] = useState(1);
  const [isRoomLoading, setRoomLoading] = useState(false);
  const [myProfile, setMyProfile] = useState<ProfilePayload | null>(null);
  const [leaderboard, setLeaderboard] = useState<ProfilePayload[]>([]);
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [isProfileSaving, setProfileSaving] = useState(false);
  const [spectatorId, setSpectatorId] = useState("");
  const [isSpectating, setIsSpectating] = useState(false);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<number | null>(null);
  const reconnectAttempt = useRef(0);
  const autoJoinByUrlHandledRef = useRef(false);
  const isLeavingRef = useRef(false);

  const hasAuthToken = Boolean(authToken);
  const authHeaders = (withBody = false, token = authToken): HeadersInit => {
    const headers: Record<string, string> = {};
    if (withBody) {
      headers["Content-Type"] = "application/json";
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  };

  const clearAuthState = (): void => {
    setAuthToken("");
    clearAuthToken();
    setMyProfile(null);
    setLeaderboard([]);
    setDisplayNameInput("");
    setIsSpectating(false);
    setSpectatorId("");
  };

  const makeSpectatorId = (): string => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `spectator-${crypto.randomUUID()}`;
    }

    return `spectator-${Date.now()}-${Math.floor(Math.random() * 1e8).toString(16)}`;
  };

  const isGuestMode = !hasAuthToken;

  const shortToken = (value: string): string => `${value.slice(0, 8)}…`;

  const loadMyProfile = async (tokenOverride = authToken): Promise<void> => {
    if (!tokenOverride) {
      setMyProfile(null);
      return;
    }

    const response = await fetch("/api/profile/me", {
      headers: authHeaders(false, tokenOverride),
    });
    if (!response.ok) {
      if (response.status === 401) {
        clearAuthState();
      }
      return;
    }

    const body = (await response.json()) as { ok?: boolean; player?: ProfilePayload };
    if (body.ok && body.player) {
      setMyProfile(body.player);
      setDisplayNameInput(body.player.display_name ?? "");
    }
  };

  const loadLeaderboard = async (): Promise<void> => {
    const response = await fetch("/api/profile/leaderboard?limit=20");
    if (!response.ok) {
      setLeaderboard([]);
      return;
    }

    const body = (await response.json()) as { ok?: boolean; players?: ProfilePayload[] };
    if (body.ok && Array.isArray(body.players)) {
      setLeaderboard(body.players);
    }
  };

  const updateDisplayName = async (): Promise<void> => {
    if (!hasAuthToken) {
      setErrorText("로그인 후 이용 가능합니다.");
      return;
    }

    const nextDisplayName = displayNameInput.trim();
    if (!nextDisplayName) {
      setErrorText("표시 이름을 입력하세요.");
      return;
    }

    setProfileSaving(true);
    setErrorText("");
    try {
      const response = await fetch("/api/profile/me", {
        method: "PATCH",
        headers: authHeaders(true),
        body: JSON.stringify({ display_name: nextDisplayName }),
      });

      if (!response.ok) {
        if (response.status === 401) {
          clearAuthState();
          setErrorText("인증이 만료되었습니다.");
          return;
        }

        const body = (await response.json()) as { error?: string };
        setErrorText(body.error ?? "닉네임 변경 실패");
        return;
      }

      const body = (await response.json()) as { ok?: boolean; player?: ProfilePayload };
      if (body.ok && body.player) {
        setMyProfile(body.player);
        setDisplayNameInput(body.player.display_name ?? "");
        setStatusText("표시 이름이 변경되었습니다.");
      }
    } catch {
      setErrorText("닉네임 변경 중 오류가 발생했습니다.");
    } finally {
      setProfileSaving(false);
    }
  };

  useEffect(() => {
    const token = readAuthToken();
    if (token) {
      setAuthToken(token);
    }
  }, []);

  useEffect(() => {
    if (!hasAuthToken) {
      setMyProfile(null);
      void loadLeaderboard();
      setDisplayNameInput("");
      return;
    }

    void loadMyProfile(authToken);
    void loadLeaderboard();
  }, [hasAuthToken, authToken]);

  const lastMove = game?.moves?.[game.moves.length - 1];
  const myTurn =
    game && playerColor
      ? game.status === "playing" && game.currentTurn === (playerColor === "black" ? 1 : 2)
      : false;
  const playerCount = [game?.blackPlayerId, game?.whitePlayerId].filter(Boolean).length;
  const isPlayerInGameCurrent = game && playerToken ? isPlayerInGame(game, playerToken) : false;
  const rematchRequests = game?.rematchRequests ?? [];
  const rematchRequestedByMe = Boolean(playerToken && rematchRequests.includes(playerToken));
  const rematchRequestedByOpponent =
    game?.status === "finished" &&
    rematchRequests.length === 1 &&
    !rematchRequestedByMe;
  const isRoomReady = game?.status === "playing";
  const isRoomFinished = game?.status === "finished";
  const boardHasMove = Boolean(game?.moves?.length);

  const recentMoves = (game?.moves ?? []).slice(-8).reverse();

  const refreshLocalState = (
    newGame: PublicGameState | null,
    nextPlayerToken?: string,
    nextPlayerColor?: PlayerColorLabel | null,
  ) => {
    if (!newGame) {
      return;
    }

    const activePlayerToken = nextPlayerToken ?? playerToken;
    if (activePlayerToken && !isPlayerInGame(newGame, activePlayerToken)) {
      setGame(null);
      setPlayerToken("");
      setPlayerColor(null);
      setSessionCode("");
      clearSessionAndRoute();
      setMode("lobby");
      setStatusText("현재 방에서 제외되었습니다.");
      setErrorText("");
      isLeavingRef.current = false;
      return;
    }

    isLeavingRef.current = false;
    setGame(newGame);
    setSessionCode(newGame.code);
    const resolvedColor = nextPlayerColor ?? playerColor;
    setStatusText(gameStatusText(newGame, resolvedColor));
    setErrorText("");
    setMode("game");
  };

  const logout = (): void => {
    clearAuthState();
    setGame(null);
    setPlayerToken("");
    setPlayerColor(null);
    setSessionCode("");
    clearSessionAndRoute();
    setStatusText("로그아웃되었습니다.");
    setMode("lobby");
    socketRef.current?.close();
    socketRef.current = null;
    setIsSpectating(false);
    setSpectatorId("");
    setCoord("");
    if (reconnectTimer.current !== null) {
      window.clearTimeout(reconnectTimer.current);
      reconnectTimer.current = null;
    }
    isLeavingRef.current = true;
  };

  const loadRoomList = async () => {
    setRoomLoading(true);
    const endpoint = hasAuthToken ? "/api/session/list" : "/api/session/public-list";
    const response = await fetch(endpoint, hasAuthToken ? { headers: authHeaders() } : {});
    setRoomLoading(false);

    if (!response.ok) {
      if (response.status === 401) {
        clearAuthState();
        setErrorText("인증이 만료되었습니다. 다시 로그인해 주세요.");
      }
      return;
    }

    const body = (await response.json()) as { ok: boolean; rooms?: GameListItem[] };
    if (body.ok && Array.isArray(body.rooms)) {
      setRoomList(body.rooms);
    }
  };

  const joinWithSavedSession = async (gameId: string) => {
    if (!gameId || !hasAuthToken) {
      return;
    }

    const response = await fetch("/api/session/join", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({ code: gameId }),
    });

    if (!response.ok) {
      if (response.status === 401) {
        clearAuthState();
        setErrorText("인증이 만료되어 세션을 복원하지 못했습니다.");
        return;
      }

      let errorMessage = "입장 실패";
      try {
        const body = await response.json();
        if (typeof body?.error === "string" && body.error) {
          errorMessage = body.error;
        }
      } catch {
        errorMessage = "입장 실패";
      }

      setErrorText(errorMessage);
      if (shouldInvalidateSavedSession(errorMessage)) {
        setGame(null);
        setPlayerToken("");
        setPlayerColor(null);
        setSessionCode("");
        clearSessionAndRoute();
      }
      return;
    }

    const body = await response.json();
    const joinedGame = body.game as PublicGameState;
    const joinedPlayerToken = body.player_id;
    const joinedPlayerColor = body.player_color;
    setPlayerColor(body.player_color);
    setPlayerToken(joinedPlayerToken);
    setIsSpectating(false);
    setSpectatorId("");
    refreshLocalState(joinedGame, joinedPlayerToken, joinedPlayerColor);
  };

  const saveSession = () => {
    if (!sessionCode || !playerToken || !playerColor || playerToken !== authToken) {
      return;
    }

    writeSessionStorage({
      gameCode: sessionCode,
      playerToken,
      playerColor,
    });
  };

  const enterGameByCode = async (code: string) => {
    if (!hasAuthToken) {
      setErrorText("게임 참여는 로그인 후 이용 가능합니다.");
      return;
    }

    const normalizedCode = code.trim().toUpperCase();
    if (!normalizedCode) {
      setErrorText("초대 코드를 입력하세요.");
      return;
    }

    const response = await fetch("/api/session/join", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({ code: normalizedCode }),
    });

    if (!response.ok) {
      if (response.status === 401) {
        clearAuthState();
        setErrorText("인증이 만료되었습니다.");
      }
      const body = await response.json();
      setErrorText(body?.error ?? "참여 실패");
      return;
    }

    const body = await response.json();
    const joinedGame = body.game as PublicGameState;
    const joinedPlayerToken = body.player_id;
    const joinedPlayerColor = body.player_color;
    setPlayerColor(body.player_color);
    setPlayerToken(joinedPlayerToken);
    setIsSpectating(false);
    setSpectatorId("");
    setSessionCode(body.code);
    refreshLocalState(joinedGame, joinedPlayerToken, joinedPlayerColor);
    setGameCodeInput("");
    await loadRoomList();
    autoJoinByUrlHandledRef.current = true;
  };

  const enterGameAsSpectator = async (code: string) => {
    const normalizedCode = code.trim().toUpperCase();
    if (!normalizedCode) {
      setErrorText("초대 코드를 입력하세요.");
      return;
    }

    const response = await fetch(
      `/api/session/observe?gameId=${encodeURIComponent(normalizedCode)}`,
    );
    if (!response.ok) {
      let message = "관전 실패";
      try {
        const body = await response.json();
        if (typeof body?.error === "string") {
          message = body.error;
        }
      } catch {
        message = "관전 실패";
      }
      setErrorText(message);
      return;
    }

    const body = await response.json();
    if (!body.ok) {
      setErrorText(body.error ?? "관전 게임 정보를 가져오지 못했습니다.");
      return;
    }

    const observedGame = body.game as PublicGameState;
    setIsSpectating(true);
    setSpectatorId(makeSpectatorId());
    setPlayerColor(null);
    setPlayerToken("");
    setSessionCode(observedGame.code);
    refreshLocalState(observedGame);
    setGameCodeInput("");
    await loadRoomList();
    autoJoinByUrlHandledRef.current = true;
  };

  const copyCode = async () => {
    if (!sessionCode) {
      return;
    }

    if (!navigator?.clipboard?.writeText) {
      setErrorText("클립보드 API를 사용할 수 없습니다.");
      return;
    }

    try {
      await navigator.clipboard.writeText(sessionCode);
      setStatusText("초대 코드를 클립보드에 복사했습니다.");
    } catch {
      setErrorText("코드 복사에 실패했습니다.");
    }
  };

  const copyInviteLink = async () => {
    if (!sessionCode) {
      return;
    }

    if (!navigator?.clipboard?.writeText) {
      setErrorText("클립보드 API를 사용할 수 없습니다.");
      return;
    }

    try {
      await navigator.clipboard.writeText(inviteShareLink(sessionCode));
      setStatusText("초대 링크를 클립보드에 복사했습니다.");
    } catch {
      setErrorText("링크 복사에 실패했습니다.");
    }
  };

  function clearRoomQuery() {
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function clearSessionAndRoute() {
    clearSessionStorage();
    clearRoomQuery();
  }

  const createSession = async () => {
    if (!hasAuthToken) {
      setErrorText("게임 생성은 로그인 후 이용 가능합니다.");
      return;
    }

    const response = await fetch("/api/session/create", {
      method: "POST",
      headers: authHeaders(),
    });

    if (!response.ok) {
      if (response.status === 401) {
        clearAuthState();
        setErrorText("인증이 만료되었습니다.");
        return;
      }
      setErrorText("방 생성 실패");
      return;
    }

    const body = await response.json();
    const newGame = body.game as PublicGameState;
    const newPlayerToken = body.player_id;
    const newPlayerColor = body.player_color;
    setPlayerColor(body.player_color);
    setPlayerToken(newPlayerToken);
    setIsSpectating(false);
    setSpectatorId("");
    setSessionCode(body.code);
    refreshLocalState(newGame, newPlayerToken, newPlayerColor);
    await loadRoomList();
  };

  const fetchState = async (gameIdOrCode: string) => {
    const endpoint = isSpectating
      ? `/api/session/observe?gameId=${encodeURIComponent(gameIdOrCode)}`
      : `/api/session/state?gameId=${encodeURIComponent(gameIdOrCode)}`;
    const response = await fetch(
      endpoint,
      isSpectating ? {} : { headers: authHeaders() },
    );
    if (!response.ok) {
      if (!isSpectating && response.status === 401) {
        clearAuthState();
        setErrorText("인증이 만료되었습니다.");
      }
      setErrorText("게임 상태를 가져오지 못했습니다.");
      return;
    }

    const body = await response.json();
    if (!body.ok) {
      setErrorText(body.error ?? "게임 정보를 읽을 수 없습니다.");
      return;
    }

    refreshLocalState(body.game as PublicGameState, playerToken);
  };

  const submitMove = async (event: FormEvent) => {
    event.preventDefault();

    if (isSpectating) {
      setErrorText("관전 모드에서는 수를 둘 수 없습니다.");
      return;
    }

    if (!game || !playerToken || !playerColor) {
      setErrorText("게임에 참가해야 합니다.");
      return;
    }

    if (!myTurn) {
      setErrorText("지금은 상대 차례입니다.");
      return;
    }

    const coordText = normalizeCoord(coord);
    if (!COORD_REGEX.test(coordText)) {
      setErrorText("좌표를 입력하세요. 예: H8");
      return;
    }

    const payload = {
      action: "place_move",
      game_id: game.id,
      coord: coordText,
      trace_id: crypto.randomUUID(),
    };

    const message = JSON.stringify(payload);
    setCoord("");

    if (socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(message);
      return;
    }

    const response = await fetch("/api/session/move", {
      method: "POST",
      headers: authHeaders(true),
      body: message,
    });

    if (!response.ok) {
      if (response.status === 401) {
        clearAuthState();
        setErrorText("인증이 만료되어 수를 반영할 수 없습니다.");
      }
      const body = await response.json();
      setErrorText(body.error ?? "수 처리 실패");
      return;
    }

    const body = await response.json();
    refreshLocalState(body.game as PublicGameState, playerToken);
  };

  const requestRematch = async () => {
    if (isSpectating) {
      setErrorText("관전 모드에서는 리매치를 할 수 없습니다.");
      return;
    }

    if (!game || !playerToken) {
      setErrorText("게임에 참가해야 합니다.");
      return;
    }

    if (!isPlayerInGameCurrent) {
      setErrorText("현재 게임 참가자만 요청할 수 있습니다.");
      return;
    }

    if (!game.blackPlayerId || !game.whitePlayerId) {
      setErrorText("상대 플레이어가 다시 입장할 때까지 기다려주세요.");
      return;
    }

    const response = await fetch("/api/session/rematch", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({
        game_id: game.id,
      }),
    });

    if (!response.ok) {
      if (response.status === 401) {
        clearAuthState();
        setErrorText("인증이 만료되어 리매치를 할 수 없습니다.");
      }
      const body = await response.json();
      setErrorText(body?.error ?? "리매치 요청에 실패했습니다.");
      return;
    }

    const body = await response.json();
    refreshLocalState(body.game as PublicGameState, playerToken, playerColor);
    setErrorText("");
  };

  const leaveRoom = async () => {
    const leavingGameId = game?.id;
    const leavingPlayerToken = playerToken;
    const ws = socketRef.current;

    isLeavingRef.current = true;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(
          JSON.stringify({
            action: "leave_room",
            game_id: leavingGameId,
          }),
        );
      } catch {
        // ignore
      }
    }

    if (leavingGameId && leavingPlayerToken) {
      try {
        await fetch("/api/session/leave", {
          method: "POST",
          headers: authHeaders(true),
          body: JSON.stringify({
            game_id: leavingGameId,
          }),
        });
      } catch {
        setErrorText("방 나가기를 완료하지 못했지만 로비로 이동합니다.");
      }
    }

    socketRef.current?.close();
    socketRef.current = null;
    setGame(null);
    setPlayerToken("");
    setPlayerColor(null);
    setIsSpectating(false);
    setSpectatorId("");
    setSessionCode("");
    setStatusText("방 목록으로 나갔습니다.");
    setCoord("");
    setMode("lobby");
    clearSessionAndRoute();
    autoJoinByUrlHandledRef.current = true;
    void loadRoomList();
  };

  const onJoinRoomSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (hasAuthToken) {
      void enterGameByCode(gameCodeInput);
      return;
    }

    void enterGameAsSpectator(gameCodeInput);
  };

  useEffect(() => {
    void loadRoomList();
    if (mode !== "lobby") {
      return;
    }

    const timer = window.setInterval(() => {
      void loadRoomList();
    }, 5000);

    return () => {
      window.clearInterval(timer);
    };
  }, [mode, hasAuthToken]);

  useEffect(() => {
    const activeCount = roomList.filter((room) => room.status !== "finished").length;
    const totalPages = Math.max(1, Math.ceil(activeCount / ROOM_PAGE_SIZE));
    if (roomPage > totalPages) {
      setRoomPage(totalPages);
    } else if (roomPage < 1) {
      setRoomPage(1);
    }
  }, [roomList, roomPage]);

  useEffect(() => {
    if (mode !== "lobby") {
      return;
    }

    if (isLeavingRef.current) {
      return;
    }

    const persisted = readSessionStorage();
    if (!persisted) {
      return;
    }

    if (!hasAuthToken || persisted.playerToken !== authToken) {
      clearSessionStorage();
      return;
    }

    if (persisted.gameCode && persisted.playerToken) {
      void joinWithSavedSession(persisted.gameCode);
    }
  }, [mode, hasAuthToken, authToken]);

  useEffect(() => {
    const roomCode = new URLSearchParams(window.location.search).get("room");
    if (isLeavingRef.current) {
      return;
    }

    if (roomCode && mode === "lobby" && !game && !autoJoinByUrlHandledRef.current) {
      const normalizedRoomCode = roomCode.toUpperCase();
      setGameCodeInput(normalizedRoomCode);
      autoJoinByUrlHandledRef.current = true;
      if (!readSessionStorage()) {
        clearRoomQuery();
        if (hasAuthToken) {
          void enterGameByCode(normalizedRoomCode);
          return;
        }

        void enterGameAsSpectator(normalizedRoomCode);
      }
    }
  }, [mode, game, hasAuthToken]);

  useEffect(() => {
    if (!game || (!playerToken && !isSpectating)) {
      return;
    }

    const connectWebSocket = () => {
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const target = isSpectating
        ? `/api/ws?gameId=${game.id}&watch=1&spectatorId=${encodeURIComponent(spectatorId)}`
        : `/api/ws?gameId=${game.id}&playerToken=${playerToken}`;
      const ws = new WebSocket(`${protocol}://${window.location.host}${target}`);

      if (!isSpectating && !playerToken) {
        ws.close(1008, "잘못된 관전/플레이어 설정");
      }

      ws.onopen = () => {
        setStatusText("실시간 연결됨.");
        reconnectAttempt.current = 0;
        if (reconnectTimer.current !== null) {
          window.clearTimeout(reconnectTimer.current);
          reconnectTimer.current = null;
        }
      };

      ws.onmessage = (event) => {
        if (isLeavingRef.current) {
          return;
        }

        let data: WsPayload;
        try {
          const parsed = typeof event.data === "string" ? event.data : JSON.stringify(event.data);
          data = JSON.parse(parsed) as WsPayload;
        } catch {
          setErrorText("서버 메시지를 해석하지 못했습니다.");
          return;
        }
        if (data.type === "game_update" && data.game) {
          refreshLocalState(data.game, isSpectating ? "" : playerToken);
          return;
        }

        if (data.type === "error") {
          setErrorText(data.error ?? "알 수 없는 오류");
          return;
        }
      };

      ws.onclose = () => {
        setStatusText("웹소켓 연결이 종료되었습니다.");
        if (isLeavingRef.current) {
          isLeavingRef.current = false;
          return;
        }

        if (game) {
          if (reconnectTimer.current !== null) {
            return;
          }

          const waitMs = Math.min(1200 + reconnectAttempt.current * 1200, 10000);
          reconnectAttempt.current += 1;
          reconnectTimer.current = window.setTimeout(() => {
            reconnectTimer.current = null;
            connectWebSocket();
          }, waitMs);
        }
      };

      ws.onerror = () => {
        setErrorText("웹소켓 오류가 발생했습니다.");
      };

      socketRef.current = ws;
    };

    if (isSpectating && !spectatorId) {
      return;
    }
    connectWebSocket();

    return () => {
      socketRef.current?.close();
      socketRef.current = null;
      if (reconnectTimer.current !== null) {
        window.clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }
    };
  }, [game?.id, playerToken, isSpectating, spectatorId]);

  useEffect(() => {
    saveSession();
  }, [sessionCode, playerToken, playerColor]);

  const boardToRender =
    game?.board ??
    Array.from({ length: BOARD_SIZE }, () => Array.from({ length: BOARD_SIZE }, () => 0));
  const activeRooms = roomList.filter((room) => room.status !== "finished");
  const roomTotalPages = Math.max(1, Math.ceil(activeRooms.length / ROOM_PAGE_SIZE));
  const roomPageIndex = Math.min(roomPage, roomTotalPages);
  const paginatedRooms = activeRooms.slice(
    (roomPageIndex - 1) * ROOM_PAGE_SIZE,
    roomPageIndex * ROOM_PAGE_SIZE,
  );
  const canGoPrevRoomPage = roomPageIndex > 1;
  const canGoNextRoomPage = roomPageIndex < roomTotalPages;

  return (
    <div className="app-shell">
      <main id="main-content" className="app-page max-w-7xl">
        <header className="app-panel px-6 py-5 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="app-kicker text-[color:var(--accent-info)]">Real-Time Gomoku</p>
              <h1 className="app-title-lg mt-3">텍스트 기반 오목 게임룸</h1>
              <p className="app-body mt-3">좌표 텍스트(A1~O15)로 수를 두고 실시간으로 대국을 이어갑니다.</p>
            </div>

            {isGuestMode ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="app-chip app-chip-warn">게스트 모드</span>
                <nav className="flex flex-wrap gap-3">
                  <Link href="/" className="app-button-ghost">
                    홈
                  </Link>
                  <Link href="/login" className="app-button-neutral">
                    로그인
                  </Link>
                  <Link href="/register" className="app-button-secondary">
                    계정 생성
                  </Link>
                  <Link href="/leaderboard" className="app-button-ghost">
                    랭킹 보기
                  </Link>
                </nav>
              </div>
            ) : (
              <div className="app-panel-muted flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="app-chip app-chip-live">활성 계정</span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[color:var(--text-strong)]">
                    {myProfile?.display_name ? myProfile.display_name : `계정 ${shortToken(authToken)}`}
                  </p>
                  {myProfile ? (
                    <p className="app-caption numeric">
                      {myProfile.tier} / {Math.round(myProfile.rating)}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-3">
                  <Link href="/" className="app-button-ghost">
                    홈
                  </Link>
                  <Link href="/leaderboard" className="app-button-neutral">
                    랭킹 보기
                  </Link>
                  <button type="button" onClick={logout} className="app-button-primary">
                    로그아웃
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        {mode === "lobby" && (
          <section className="grid gap-5 lg:grid-cols-[340px,minmax(0,1fr)]">
            <aside className="space-y-5">
              {hasAuthToken ? (
                <section className="app-panel p-5">
                  <p className="app-kicker text-[color:var(--action-secondary)]">My Profile</p>
                  <h2 className="app-title-md mt-3 text-lg">내 프로필</h2>
                  {myProfile ? (
                    <div className="app-data-grid numeric mt-4">
                      <div className="app-stat">
                        <p className="app-caption">티어</p>
                        <p className="mt-2 text-lg font-semibold text-[color:var(--text-strong)]">
                          {myProfile.tier}
                        </p>
                      </div>
                      <div className="app-stat">
                        <p className="app-caption">점수</p>
                        <p className="mt-2 text-lg font-semibold text-[color:var(--text-strong)]">
                          {Math.round(myProfile.rating)}
                          <span className="ml-2 text-sm font-medium text-[color:var(--text-muted)]">
                            RD {Math.round(myProfile.rd)}
                          </span>
                        </p>
                      </div>
                      <div className="app-stat">
                        <p className="app-caption">전적</p>
                        <p className="mt-2 text-sm font-semibold text-[color:var(--text-strong)]">
                          {myProfile.matches}전 {myProfile.wins}승 {myProfile.losses}패 {myProfile.draws}무
                        </p>
                        <p className="app-caption mt-1">승률 {formatPercent(myProfile.win_rate)}</p>
                      </div>
                      <div className="app-stat">
                        <p className="app-caption">현재 순위</p>
                        <p className="mt-2 text-lg font-semibold text-[color:var(--action-secondary)]">
                          {myProfile.rank}위
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="app-body mt-4">프로필을 불러오는 중…</p>
                  )}

                  <form
                    className="mt-5 space-y-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void updateDisplayName();
                    }}
                  >
                    <div>
                      <label htmlFor="display-name-field" className="app-label">
                        표시 이름
                      </label>
                      <input
                        id="display-name-field"
                        name="display_name"
                        value={displayNameInput}
                        onChange={(event) => setDisplayNameInput(event.target.value)}
                        placeholder="닉네임 수정…"
                        autoComplete="nickname"
                        spellCheck={false}
                        className="app-input"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isProfileSaving}
                      className="app-button-secondary w-full"
                    >
                      {isProfileSaving ? "저장 중…" : "닉네임 변경"}
                    </button>
                  </form>
                </section>
              ) : (
                <section className="app-panel p-5">
                  <p className="app-kicker text-[color:var(--accent-info)]">Before You Play</p>
                  <h2 className="app-title-md mt-3 text-lg">먼저 로그인해 주세요</h2>
                  <p className="app-body mt-3">
                    게임 생성과 참가를 하려면 로그인 또는 계정 생성이 필요합니다. 게스트 모드에서는 관전만 가능합니다.
                  </p>
                  <div className="mt-5 flex flex-col gap-3">
                    <Link href="/login" className="app-button-primary w-full">
                      로그인
                    </Link>
                    <Link href="/register" className="app-button-secondary w-full">
                      계정 생성
                    </Link>
                  </div>
                  <p className="app-caption mt-4">토큰을 분실했다면 로그인 화면에서 다시 입력해 주세요.</p>
                </section>
              )}

              <section className="app-panel p-5">
                <p className="app-kicker text-[color:var(--action-secondary)]">Quick Start</p>
                <h2 className="app-title-md mt-3 text-lg">빠른 시작</h2>

                {hasAuthToken ? (
                  <button
                    className="app-button-primary mt-5 w-full"
                    onClick={() => void createSession()}
                    type="button"
                  >
                    새 게임 생성
                  </button>
                ) : null}

                <form onSubmit={onJoinRoomSubmit} className="mt-5 space-y-3">
                  <div>
                    <label htmlFor="room-code-field" className="app-label">
                      {hasAuthToken ? "초대 코드로 참가" : "초대 코드로 관전"}
                    </label>
                    <input
                      id="room-code-field"
                      name="room_code"
                      value={gameCodeInput}
                      onChange={(event) => setGameCodeInput(event.target.value.toUpperCase())}
                      placeholder="예: ABC123…"
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      className="app-input app-mono"
                    />
                  </div>
                  <button type="submit" className="app-button-secondary w-full">
                    {hasAuthToken ? "방 참가" : "방 관전"}
                  </button>
                </form>

                {!hasAuthToken ? (
                  <p className="app-caption mt-4">로그인하면 새 게임 생성과 정식 참가가 가능합니다.</p>
                ) : null}
              </section>

              <section className="app-panel p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="app-kicker text-[color:var(--accent-info)]">Leaderboard</p>
                    <h2 className="app-title-md mt-2 text-lg">현재 랭킹</h2>
                  </div>
                  {hasAuthToken ? (
                    <button
                      type="button"
                      className="app-button-ghost min-h-0 px-3 py-2 text-sm"
                      onClick={() => void loadLeaderboard()}
                    >
                      새로고침
                    </button>
                  ) : null}
                </div>

                {hasAuthToken ? (
                  <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pr-1">
                    {leaderboard.slice(0, 10).map((item) => (
                      <div
                        key={item.player_id}
                        className="flex items-center justify-between gap-3 rounded-[1.1rem] border border-[color:var(--border-subtle)] bg-[color:var(--bg-surface-muted)] px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[color:var(--text-strong)]">
                            {item.player_id === myProfile?.player_id ? "나" : `#${item.rank}`} ·{" "}
                            {item.display_name ?? "익명"}
                          </p>
                          <p className="app-caption mt-1 truncate">{item.tier}</p>
                        </div>
                        <span className="app-mono numeric text-sm text-[color:var(--accent-info)]">
                          {Math.round(item.rating)}
                        </span>
                      </div>
                    ))}
                    {leaderboard.length === 0 ? (
                      <p className="app-body">랭킹 데이터가 없습니다.</p>
                    ) : null}
                  </div>
                ) : (
                  <p className="app-body mt-4">로그인 후 개인 랭킹과 시즌 점수를 볼 수 있습니다.</p>
                )}
              </section>
            </aside>

            <section className="space-y-5">
              <section className="app-panel-strong p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="app-kicker text-[color:var(--action-secondary)]">Live Rooms</p>
                    <h2 className="app-title-lg mt-3">방 목록</h2>
                    <p className="app-body mt-3">실시간으로 생성되거나 진행 중인 방만 표시됩니다.</p>
                  </div>
                  <button
                    className="app-button-ghost"
                    onClick={() => void loadRoomList()}
                    type="button"
                  >
                    새로고침
                  </button>
                </div>

                <div className="mt-6 max-h-[680px] space-y-4 overflow-y-auto pr-1">
                  {isRoomLoading ? <p className="app-body">목록을 불러오는 중…</p> : null}
                  {!isRoomLoading && activeRooms.length === 0 ? (
                    <p className="app-body">현재 공개 방이 없습니다.</p>
                  ) : null}

                  {!isRoomLoading && activeRooms.length > 0 ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {paginatedRooms.map((room) => (
                        <article key={room.id} className="app-panel-muted p-4">
                          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                            <span className="app-mono text-lg font-semibold text-[color:var(--text-strong)]">
                              {room.code}
                            </span>
                            <span
                              className={
                                room.status === "playing"
                                  ? "app-chip app-chip-live"
                                  : room.status === "waiting"
                                    ? "app-chip app-chip-warn"
                                    : "app-chip"
                              }
                            >
                              {formatRoomState(room.status)}
                            </span>
                          </div>
                          <div className="grid gap-2 text-sm text-[color:var(--text-muted)] sm:grid-cols-2">
                            <p>흑돌: {playerLabel(Boolean(room.blackPlayerId))}</p>
                            <p>백돌: {playerLabel(Boolean(room.whitePlayerId))}</p>
                            <p className="numeric">착수 수: {room.moveCount}</p>
                          </div>
                          <button
                            className="app-button-primary mt-4 w-full"
                            onClick={() =>
                              void (hasAuthToken ? enterGameByCode(room.code) : enterGameAsSpectator(room.code))
                            }
                            type="button"
                          >
                            {hasAuthToken ? "참가" : "관전"}
                          </button>
                        </article>
                      ))}
                    </div>
                  ) : null}

                  {!isRoomLoading && roomTotalPages > 1 ? (
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        className="app-button-ghost min-h-0 px-4 py-2 text-sm disabled:opacity-40"
                        disabled={!canGoPrevRoomPage}
                        onClick={() => setRoomPage((prev) => Math.max(1, prev - 1))}
                      >
                        이전
                      </button>

                      <span className="app-caption numeric">
                        {roomPageIndex} / {roomTotalPages}
                      </span>

                      <button
                        type="button"
                        className="app-button-ghost min-h-0 px-4 py-2 text-sm disabled:opacity-40"
                        disabled={!canGoNextRoomPage}
                        onClick={() => setRoomPage((prev) => Math.min(roomTotalPages, prev + 1))}
                      >
                        다음
                      </button>
                    </div>
                  ) : null}
                </div>
              </section>

              <div aria-live="polite">
                <p className={`app-status ${errorText ? "app-status-error" : "app-status-info"}`}>
                  {errorText || "문제가 생기면 이 영역에 상태 메시지가 표시됩니다."}
                </p>
              </div>
            </section>
          </section>
        )}

        {mode === "game" && game && (
          <section className="grid gap-5 lg:grid-cols-[340px,minmax(0,1fr)]">
            <aside className="space-y-5">
              <section className="app-panel p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="app-kicker text-[color:var(--accent-info)]">Match Info</p>
                    <h2 className="app-title-md mt-2 text-lg">게임 정보</h2>
                  </div>
                  <span
                    className={
                      isRoomReady
                        ? "app-chip app-chip-live"
                        : isRoomFinished
                          ? "app-chip"
                          : "app-chip app-chip-warn"
                    }
                  >
                    {isRoomReady ? "진행 중" : isRoomFinished ? "종료" : "대기 중"}
                  </span>
                </div>

                <div className="app-data-grid numeric mt-4">
                  <div className="app-stat">
                    <p className="app-caption">참가자</p>
                    <p className="mt-2 text-lg font-semibold text-[color:var(--text-strong)]">
                      {playerCount}/2
                    </p>
                  </div>
                  <div className="app-stat">
                    <p className="app-caption">초대 코드</p>
                    <p className="app-mono mt-2 text-lg font-semibold text-[color:var(--text-strong)]">
                      {sessionCode || "(미생성)"}
                    </p>
                  </div>
                </div>

                <p className="app-caption mt-4">게임 ID: {game.id}</p>
                <p className="mt-2 text-sm text-[color:var(--text-default)]">
                  내 역할: {isSpectating ? "관전" : playerColor ?? "미지정"}
                </p>

                <div className="mt-5 flex flex-wrap gap-3">
                  <button className="app-button-neutral" onClick={() => void copyCode()} type="button">
                    코드 복사
                  </button>
                  <button
                    className="app-button-secondary"
                    onClick={() => void copyInviteLink()}
                    type="button"
                  >
                    링크 복사
                  </button>
                </div>

                <button className="app-button-ghost mt-5 w-full" onClick={leaveRoom} type="button">
                  로비로 나가기
                </button>
              </section>

              <section className="app-panel p-5">
                <p className="app-kicker text-[color:var(--action-secondary)]">Players</p>
                <h3 className="app-title-md mt-2 text-lg">플레이어</h3>
                <div className="mt-4 space-y-3">
                  <div
                    className="rounded-[1.1rem] border px-4 py-3"
                    style={
                      playerColor === "black"
                        ? {
                            borderColor: "var(--action-primary)",
                            backgroundColor:
                              "color-mix(in srgb, var(--action-primary) 8%, transparent)",
                          }
                        : {
                            borderColor: "var(--border-subtle)",
                            backgroundColor: "var(--bg-surface-muted)",
                          }
                    }
                  >
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-semibold text-[color:var(--text-strong)]">흑돌(선공)</span>
                      <span className="text-[color:var(--text-muted)]">
                        {game.blackPlayerId ? "참가" : "대기"}
                      </span>
                    </div>
                  </div>
                  <div
                    className="rounded-[1.1rem] border px-4 py-3"
                    style={
                      playerColor === "white"
                        ? {
                            borderColor: "var(--action-secondary)",
                            backgroundColor:
                              "color-mix(in srgb, var(--action-secondary) 8%, transparent)",
                          }
                        : {
                            borderColor: "var(--border-subtle)",
                            backgroundColor: "var(--bg-surface-muted)",
                          }
                    }
                  >
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-semibold text-[color:var(--text-strong)]">백돌(후공)</span>
                      <span className="text-[color:var(--text-muted)]">
                        {game.whitePlayerId ? "참가" : "대기"}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              <section className="app-panel p-5">
                <p className="app-kicker text-[color:var(--accent-info)]">Recent Moves</p>
                <h3 className="app-title-md mt-2 text-lg">최근 수</h3>
                <div className="mt-4 max-h-48 overflow-y-auto rounded-[1.1rem] border border-[color:var(--border-subtle)] bg-[color:var(--bg-surface-muted)] p-3">
                  {recentMoves.length === 0 ? (
                    <p className="app-body">아직 기록이 없습니다.</p>
                  ) : (
                    <ul className="space-y-2">
                      {recentMoves.map((move, index) => (
                        <li
                          key={`${move.coord}-${index}`}
                          className="numeric flex items-center justify-between gap-3 text-sm"
                        >
                          <span className="app-mono text-[color:var(--text-muted)]">
                            {game.moves.length - index}
                          </span>
                          <span className="font-semibold text-[color:var(--text-strong)]">
                            {move.coord}
                          </span>
                          <span className={move.player === 1 ? "text-[color:var(--action-primary)]" : "text-[color:var(--action-secondary)]"}>
                            {move.player === 1 ? "흑" : "백"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>

              <button
                className="app-button-neutral w-full"
                onClick={() => void fetchState(game.id)}
                type="button"
              >
                상태 다시 읽기
              </button>

              {isRoomFinished && !isSpectating ? (
                <button
                  className="app-button-primary w-full"
                  type="button"
                  onClick={() => void requestRematch()}
                  disabled={!isPlayerInGameCurrent || rematchRequests.length >= 2 || rematchRequestedByMe}
                >
                  {rematchRequestedByMe ? "재시작 대기 중" : "한 판 더"}
                </button>
              ) : null}
            </aside>

            <section className="app-panel-strong space-y-5 p-5 sm:p-6">
              <div aria-live="polite" className="space-y-3">
                <div className="app-status app-status-info">
                  <p className="font-semibold text-[color:var(--text-strong)]">{statusText}</p>
                  {boardHasMove ? (
                    <p className="app-caption numeric mt-2">착수 수: {game.moves.length}</p>
                  ) : null}
                  {isRoomFinished && rematchRequestedByMe ? (
                    <p className="app-caption mt-2 text-[color:var(--state-warning)]">
                      내가 재시작을 요청했습니다.
                    </p>
                  ) : null}
                  {rematchRequestedByOpponent ? (
                    <p className="app-caption mt-2 text-[color:var(--state-warning)]">
                      상대가 재시작을 요청했습니다.
                    </p>
                  ) : null}
                  {isRoomFinished && rematchRequests.length >= 2 ? (
                    <p className="app-caption mt-2 text-[color:var(--state-success)]">
                      두 명 모두 재시작 요청. 새 게임을 준비합니다.
                    </p>
                  ) : null}
                </div>
                {errorText ? <p className="app-status app-status-error">{errorText}</p> : null}
              </div>

              <form onSubmit={submitMove} className="flex flex-wrap gap-3">
                <div className="min-w-0 flex-1">
                  <label htmlFor="coord-field" className="app-label">
                    좌표 입력
                  </label>
                  <input
                    id="coord-field"
                    name="coord"
                    value={coord}
                    onChange={(event) => setCoord(event.target.value)}
                    placeholder="예: H8…"
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="app-input app-mono"
                    disabled={!myTurn || isSpectating}
                  />
                </div>
                <button
                  type="submit"
                  className="app-button-primary self-end"
                  disabled={!myTurn || isSpectating}
                >
                  수 입력
                </button>
              </form>

              <div className="board-shell relative mx-auto aspect-square w-full max-w-[620px] p-5">
                <div className="absolute inset-5 rounded-[1rem] bg-transparent">
                  <div className="absolute inset-0">
                    {Array.from({ length: BOARD_SIZE }).map((_, colIndex) => (
                      <div
                        key={`col-line-${colIndex}`}
                        className="absolute top-0 h-full w-px"
                        style={{
                          left: percentPos(colIndex),
                          transform: "translateX(-50%)",
                          backgroundColor: "var(--board-line)",
                        }}
                      />
                    ))}
                    {Array.from({ length: BOARD_SIZE }).map((_, rowIndex) => (
                      <div
                        key={`row-line-${rowIndex}`}
                        className="absolute left-0 h-px w-full"
                        style={{
                          top: percentPos(rowIndex),
                          transform: "translateY(-50%)",
                          backgroundColor: "var(--board-line)",
                        }}
                      />
                    ))}

                    {Array.from({ length: BOARD_SIZE }).map((_, colIndex) => (
                      <div
                        key={`col-label-${colIndex}`}
                        className="absolute -top-5 text-[10px] font-semibold"
                        style={{
                          left: percentPos(colIndex),
                          transform: "translateX(-50%)",
                          color: "var(--board-point)",
                        }}
                      >
                        {BOARD_COLUMNS[colIndex]}
                      </div>
                    ))}

                    {Array.from({ length: BOARD_SIZE }).map((_, rowIndex) => (
                      <div
                        key={`row-label-${rowIndex}`}
                        className="absolute -left-5 text-[10px] font-semibold"
                        style={{
                          top: percentPos(rowIndex),
                          transform: "translateY(-50%)",
                          color: "var(--board-point)",
                        }}
                      >
                        {rowIndex + 1}
                      </div>
                    ))}

                    {Array.from({ length: BOARD_SIZE }).map((_, rowIndex) =>
                      Array.from({ length: BOARD_SIZE }).map((_, colIndex) => {
                        const value = boardToRender[rowIndex][colIndex];
                        const isStar = isStarPoint(rowIndex, colIndex);

                        if (value === 0 && isStar) {
                          return (
                            <div
                              key={`point-${rowIndex}-${colIndex}`}
                              className="absolute h-[6px] w-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                              style={{
                                left: percentPos(colIndex),
                                top: percentPos(rowIndex),
                                backgroundColor: "var(--board-point)",
                                opacity: 0.75,
                              }}
                            />
                          );
                        }

                        if (value === 0) {
                          return null;
                        }

                        const isLast = lastMove?.row === rowIndex && lastMove?.col === colIndex;
                        return (
                          <Fragment key={`stone-${rowIndex}-${colIndex}`}>
                            <div
                              className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full sm:h-6 sm:w-6"
                              style={{
                                left: percentPos(colIndex),
                                top: percentPos(rowIndex),
                                backgroundColor: value === 1 ? "var(--stone-black)" : "var(--stone-white)",
                                boxShadow:
                                  value === 1
                                    ? "0 0 12px rgba(0, 0, 0, 0.2)"
                                    : "0 0 12px rgba(255, 255, 255, 0.28)",
                                border: value === 1 ? "none" : "1px solid rgba(31, 41, 55, 0.45)",
                              }}
                            />
                            {isLast ? (
                              <div
                                className="absolute h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 sm:h-9 sm:w-9"
                                style={{
                                  left: percentPos(colIndex),
                                  top: percentPos(rowIndex),
                                  borderColor: "var(--accent-info)",
                                }}
                              />
                            ) : null}
                          </Fragment>
                        );
                      }),
                    )}
                  </div>
                </div>
              </div>

              <p className="app-caption text-center">좌표는 바둑판 교차점 기준입니다.</p>
            </section>
          </section>
        )}
      </main>
    </div>
  );
}
