export const BOARD_SIZE = 15;

export type Stone = 0 | 1 | 2;
export type PlayerColor = 1 | 2;

export type GameStatus = "waiting" | "playing" | "finished";

export interface GameMove {
  row: number;
  col: number;
  player: PlayerColor;
  coord: string;
  traceId?: string;
  at: string;
}

export interface InternalGameState {
  id: string;
  code: string;
  status: GameStatus;
  board: Stone[][];
  currentTurn: PlayerColor;
  winner: PlayerColor | null;
  blackPlayerId: string;
  whitePlayerId: string | null;
  moves: GameMove[];
  rematchRequests: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicGameState {
  id: string;
  code: string;
  status: GameStatus;
  board: Stone[][];
  currentTurn: PlayerColor;
  winner: PlayerColor | null;
  blackPlayerId: string;
  whitePlayerId: string | null;
  moves: GameMove[];
  rematchRequests: string[];
}

export interface MoveCommand {
  game_id: string;
  coord: string;
  action: "place_move";
  trace_id?: string;
}
