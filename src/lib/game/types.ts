export const BOARD_SIZE = 15;
export type Stone = 0 | 1 | 2;
export type PlayerColor = 1 | 2;
export type GameStatus = 'waiting' | 'playing' | 'finished';
export type ResultReason = 'five' | 'draw' | 'resignation' | 'timeout' | 'cancelled';
export interface GameMove { row: number; col: number; player: PlayerColor; coord: string; at: string; comment?: string }
export interface InternalGameState {
  id: string; code: string; status: GameStatus; board: Stone[][]; currentTurn: PlayerColor;
  winner: PlayerColor | null; blackPlayerId: string; whitePlayerId: string | null;
  moves: GameMove[]; rematchRequests: string[]; createdAt: string; updatedAt: string;
  revision: number; resultReason: ResultReason | null; turnDeadline: string | null;
  finishedAt: string | null; rematchGameId: string | null;
}
export interface PublicGameState extends InternalGameState {
  blackPlayer?: { id: string; name: string; kind: string };
  whitePlayer?: { id: string; name: string; kind: string } | null;
}
export interface MoveCommand { game_id: string; coord: string; action: 'place_move'; trace_id?: string; expected_revision?: number }
