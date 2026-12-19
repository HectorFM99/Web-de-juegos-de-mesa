import { BadRequestException } from '@nestjs/common';
import { ChessBoard, initialChessBoard, playChessMove, PromotionPiece } from './chess-rules';

/**
 * Reglas de los juegos online. El servidor es la autoridad: el cliente solo
 * envía la casilla (tres en raya), la columna (Conecta 4) o el origen y el
 * destino (damas y ajedrez, que puede llevar la pieza de coronación) y aquí se aplica la jugada, se decide de quién es el turno
 * y se detecta victoria o empate.
 */

export const ONLINE_GAME_TYPES = ['TIC_TAC_TOE', 'CONNECT_FOUR', 'CHECKERS', 'CHESS'] as const;
export type OnlineGameType = (typeof ONLINE_GAME_TYPES)[number];

export interface TicTacToeBoard {
  cells: string[];
  turn: string;
  done: boolean;
  winner: string | null;
}

export interface ConnectFourBoard {
  cells: string[][];
  turn: string;
  done: boolean;
  winner: string | null;
}

export interface CheckerPiece {
  side: string;
  king: boolean;
}

export interface CheckersBoard {
  cells: Array<CheckerPiece | null>;
  turn: string;
  done: boolean;
  winner: string | null;
  /** Casilla de la ficha que está encadenando capturas (y debe seguir), o null. */
  chainFrom: number | null;
}

export type { ChessBoard } from './chess-rules';

export type OnlineBoard = TicTacToeBoard | ConnectFourBoard | CheckersBoard | ChessBoard;

/** Ficha de cada jugador: índice 0 = jugador 1, índice 1 = jugador 2. */
export const PIECES: Record<OnlineGameType, [string, string]> = {
  TIC_TAC_TOE: ['X', 'O'],
  CONNECT_FOUR: ['red', 'yellow'],
  CHECKERS: ['red', 'black'],
  CHESS: ['white', 'black'],
};

const CHECKERS_SIZE = 8;

const CONNECT_ROWS = 6;
const CONNECT_COLUMNS = 7;
const DIRECTIONS: Array<[number, number]> = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

export function isOnlineGameType(type: string): type is OnlineGameType {
  return (ONLINE_GAME_TYPES as readonly string[]).includes(type);
}

export function initialBoard(type: OnlineGameType): OnlineBoard {
  if (type === 'TIC_TAC_TOE') {
    return { cells: new Array(9).fill(''), turn: 'X', done: false, winner: null };
  }
  if (type === 'CHESS') {
    return initialChessBoard();
  }
  if (type === 'CHECKERS') {
    const cells: Array<CheckerPiece | null> = new Array(CHECKERS_SIZE * CHECKERS_SIZE).fill(null);
    for (let row = 0; row < CHECKERS_SIZE; row++) {
      for (let column = 0; column < CHECKERS_SIZE; column++) {
        if ((row + column) % 2 === 0) continue;
        if (row < 3) cells[row * CHECKERS_SIZE + column] = { side: 'black', king: false };
        if (row >= CHECKERS_SIZE - 3) cells[row * CHECKERS_SIZE + column] = { side: 'red', king: false };
      }
    }
    return { cells, turn: 'red', done: false, winner: null, chainFrom: null };
  }
  return {
    cells: Array.from({ length: CONNECT_ROWS }, () => new Array(CONNECT_COLUMNS).fill('')),
    turn: 'red',
    done: false,
    winner: null,
  };
}

/** ¿Hay `length` fichas de `piece` en línea pasando por (row, column)? */
export function hasLine(grid: string[][], row: number, column: number, piece: string, length: number): boolean {
  const at = (r: number, c: number) => grid[r]?.[c];
  return DIRECTIONS.some(([dr, dc]) => {
    let total = 1;
    for (const sign of [-1, 1]) {
      let r = row + dr * sign;
      let c = column + dc * sign;
      while (at(r, c) === piece) {
        total++;
        r += dr * sign;
        c += dc * sign;
      }
    }
    return total >= length;
  });
}

function assertPosition(position: number, max: number): void {
  if (!Number.isInteger(position) || position < 0 || position >= max) {
    throw new BadRequestException('Posición fuera del tablero');
  }
}

function applyTicTacToe(board: TicTacToeBoard, position: number, piece: string): TicTacToeBoard {
  assertPosition(position, 9);
  if (board.cells[position]) {
    throw new BadRequestException('Esa casilla ya está ocupada');
  }
  const cells = [...board.cells];
  cells[position] = piece;
  const grid = [cells.slice(0, 3), cells.slice(3, 6), cells.slice(6, 9)];
  const won = hasLine(grid, Math.floor(position / 3), position % 3, piece, 3);
  return finish(cells, piece, won, cells.every(Boolean), PIECES.TIC_TAC_TOE);
}

function applyConnectFour(board: ConnectFourBoard, column: number, piece: string): ConnectFourBoard {
  assertPosition(column, CONNECT_COLUMNS);
  const cells = board.cells.map((line) => [...line]);
  let row = CONNECT_ROWS - 1;
  while (row >= 0 && cells[row][column]) row--;
  if (row < 0) {
    throw new BadRequestException('Esa columna está llena');
  }
  cells[row][column] = piece;
  const won = hasLine(cells, row, column, piece, 4);
  const full = cells.every((line) => line.every(Boolean));
  return finish(cells, piece, won, full, PIECES.CONNECT_FOUR);
}

function finish<T extends string[] | string[][]>(
  cells: T,
  piece: string,
  won: boolean,
  full: boolean,
  pieces: [string, string],
): { cells: T; turn: string; done: boolean; winner: string | null } {
  const next = piece === pieces[0] ? pieces[1] : pieces[0];
  return {
    cells,
    turn: won || full ? piece : next,
    done: won || full,
    winner: won ? piece : null,
  };
}

// --- Damas ---
// Mismas reglas que el modo local (js/game.js): las rojas suben y empiezan,
// capturar es obligatorio, la ficha que captura sigue capturando si puede,
// se corona al llegar a la última fila (las damas mueven una casilla en las
// cuatro diagonales) y pierde quien se queda sin movimientos.

export interface CheckerMove {
  from: number;
  to: number;
  take?: number;
}

/** Movimientos de la ficha en `index`, sin tener en cuenta la captura obligatoria. */
export function checkerMovesFor(cells: Array<CheckerPiece | null>, index: number): CheckerMove[] {
  const piece = cells[index];
  if (!piece) return [];
  const row = Math.floor(index / CHECKERS_SIZE);
  const column = index % CHECKERS_SIZE;
  const rowSteps = piece.king ? [-1, 1] : [piece.side === 'red' ? -1 : 1];
  const inside = (r: number, c: number) => r >= 0 && r < CHECKERS_SIZE && c >= 0 && c < CHECKERS_SIZE;
  const moves: CheckerMove[] = [];
  for (const dr of rowSteps) {
    for (const dc of [-1, 1]) {
      const r = row + dr;
      const c = column + dc;
      if (!inside(r, c)) continue;
      const next = r * CHECKERS_SIZE + c;
      const target = cells[next];
      if (!target) {
        moves.push({ from: index, to: next });
        continue;
      }
      if (target.side === piece.side || !inside(r + dr, c + dc)) continue;
      const landing = (r + dr) * CHECKERS_SIZE + c + dc;
      if (!cells[landing]) moves.push({ from: index, to: landing, take: next });
    }
  }
  return moves;
}

/**
 * Jugadas legales de `side`. Si alguna ficha puede capturar, solo valen capturas.
 * Con `chainFrom`, solo puede mover esa ficha y solo capturando.
 */
export function legalCheckerMoves(
  cells: Array<CheckerPiece | null>,
  side: string,
  chainFrom: number | null = null,
): CheckerMove[] {
  if (chainFrom !== null) {
    return checkerMovesFor(cells, chainFrom).filter((move) => move.take !== undefined);
  }
  const all = cells.flatMap((piece, index) => (piece?.side === side ? checkerMovesFor(cells, index) : []));
  const captures = all.filter((move) => move.take !== undefined);
  return captures.length ? captures : all;
}

function applyCheckers(board: CheckersBoard, from: number | undefined, to: number, piece: string): CheckersBoard {
  if (from === undefined || from === null) {
    throw new BadRequestException('Indica la casilla de origen');
  }
  assertPosition(from, CHECKERS_SIZE * CHECKERS_SIZE);
  assertPosition(to, CHECKERS_SIZE * CHECKERS_SIZE);
  if (board.cells[from]?.side !== piece) {
    throw new BadRequestException('En esa casilla no hay una ficha tuya');
  }
  const chainFrom = board.chainFrom ?? null;
  if (chainFrom !== null && from !== chainFrom) {
    throw new BadRequestException('Tienes que seguir capturando con la misma ficha');
  }
  const move = legalCheckerMoves(board.cells, piece, chainFrom).find((m) => m.from === from && m.to === to);
  if (!move) {
    throw new BadRequestException('Movimiento no válido (si puedes capturar, es obligatorio)');
  }

  const cells = board.cells.map((cell) => (cell ? { ...cell } : null));
  const moving = cells[from] as CheckerPiece;
  cells[to] = moving;
  cells[from] = null;
  if (move.take !== undefined) cells[move.take] = null;
  const lastRow = piece === 'red' ? 0 : CHECKERS_SIZE - 1;
  if (Math.floor(to / CHECKERS_SIZE) === lastRow) moving.king = true;

  // La misma ficha sigue capturando: el turno no cambia.
  if (move.take !== undefined && checkerMovesFor(cells, to).some((m) => m.take !== undefined)) {
    return { cells, turn: piece, done: false, winner: null, chainFrom: to };
  }

  const [first, second] = PIECES.CHECKERS;
  const rival = piece === first ? second : first;
  const rivalStuck = legalCheckerMoves(cells, rival).length === 0;
  return {
    cells,
    turn: rivalStuck ? piece : rival,
    done: rivalStuck,
    winner: rivalStuck ? piece : null,
    chainFrom: null,
  };
}

/**
 * Aplica la jugada de `playerIndex` (0 o 1) y devuelve el tablero nuevo.
 * `position` es la casilla o columna de destino; `from`, la casilla de origen
 * (damas y ajedrez) y `promotion`, la pieza a la que corona un peón (ajedrez). El `turn` del tablero devuelto dice quién juega después.
 * Lanza BadRequestException si la jugada no es válida.
 */
export function applyMove(
  type: OnlineGameType,
  board: OnlineBoard,
  position: number,
  playerIndex: 0 | 1,
  from?: number,
  promotion?: PromotionPiece,
): OnlineBoard {
  if (board.done) {
    throw new BadRequestException('La partida ya terminó');
  }
  const piece = PIECES[type][playerIndex];
  if (type === 'TIC_TAC_TOE') {
    return applyTicTacToe(board as TicTacToeBoard, position, piece);
  }
  if (type === 'CHECKERS') {
    return applyCheckers(board as CheckersBoard, from, position, piece);
  }
  if (type === 'CHESS') {
    return applyChess(board as ChessBoard, from, position, piece, promotion);
  }
  return applyConnectFour(board as ConnectFourBoard, position, piece);
}

function applyChess(
  board: ChessBoard,
  from: number | undefined,
  to: number,
  piece: string,
  promotion?: PromotionPiece,
): ChessBoard {
  if (from === undefined || from === null) {
    throw new BadRequestException('Indica la casilla de origen');
  }
  assertPosition(from, 64);
  assertPosition(to, 64);
  try {
    return playChessMove(board, from, to, piece as ChessBoard['turn'], promotion ?? 'q');
  } catch (error) {
    throw new BadRequestException((error as Error).message);
  }
}

/** Índice (0 o 1) del jugador al que le toca según el `turn` del tablero. */
export function turnIndex(type: OnlineGameType, board: OnlineBoard): 0 | 1 {
  return PIECES[type][1] === board.turn ? 1 : 0;
}
