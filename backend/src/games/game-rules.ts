import { BadRequestException } from '@nestjs/common';

/**
 * Reglas de los juegos online. El servidor es la autoridad: el cliente solo
 * envía la casilla (tres en raya) o la columna (Conecta 4) y aquí se aplica
 * la jugada, se alterna el turno y se detecta victoria o empate.
 */

export const ONLINE_GAME_TYPES = ['TIC_TAC_TOE', 'CONNECT_FOUR'] as const;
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

export type OnlineBoard = TicTacToeBoard | ConnectFourBoard;

/** Ficha de cada jugador: índice 0 = jugador 1, índice 1 = jugador 2. */
export const PIECES: Record<OnlineGameType, [string, string]> = {
  TIC_TAC_TOE: ['X', 'O'],
  CONNECT_FOUR: ['red', 'yellow'],
};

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

/**
 * Aplica la jugada de `playerIndex` (0 o 1) y devuelve el tablero nuevo.
 * Lanza BadRequestException si la jugada no es válida.
 */
export function applyMove(
  type: OnlineGameType,
  board: OnlineBoard,
  position: number,
  playerIndex: 0 | 1,
): OnlineBoard {
  if (board.done) {
    throw new BadRequestException('La partida ya terminó');
  }
  const piece = PIECES[type][playerIndex];
  if (type === 'TIC_TAC_TOE') {
    return applyTicTacToe(board as TicTacToeBoard, position, piece);
  }
  return applyConnectFour(board as ConnectFourBoard, position, piece);
}
