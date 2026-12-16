import { test } from 'node:test';
import * as assert from 'node:assert';
import { BadRequestException } from '@nestjs/common';
import {
  applyMove,
  ConnectFourBoard,
  hasLine,
  initialBoard,
  isOnlineGameType,
  TicTacToeBoard,
} from './game-rules';

/** Juega una lista de posiciones alternando jugadores desde el tablero inicial. */
function play<T>(type: 'TIC_TAC_TOE' | 'CONNECT_FOUR', positions: number[]): T {
  let board = initialBoard(type);
  positions.forEach((position, i) => {
    board = applyMove(type, board, position, (i % 2) as 0 | 1);
  });
  return board as T;
}

test('isOnlineGameType solo acepta juegos con modo online', () => {
  assert.strictEqual(isOnlineGameType('TIC_TAC_TOE'), true);
  assert.strictEqual(isOnlineGameType('CONNECT_FOUR'), true);
  assert.strictEqual(isOnlineGameType('CHESS'), false);
});

test('initialBoard crea tableros vacíos', () => {
  const tic = initialBoard('TIC_TAC_TOE') as TicTacToeBoard;
  assert.deepStrictEqual(tic, { cells: new Array(9).fill(''), turn: 'X', done: false, winner: null });
  const c4 = initialBoard('CONNECT_FOUR') as ConnectFourBoard;
  assert.strictEqual(c4.cells.length, 6);
  assert.ok(c4.cells.every((row) => row.length === 7 && row.every((cell) => cell === '')));
  assert.strictEqual(c4.turn, 'red');
});

test('tres en raya: coloca fichas, alterna turno y no muta el tablero original', () => {
  const start = initialBoard('TIC_TAC_TOE') as TicTacToeBoard;
  const next = applyMove('TIC_TAC_TOE', start, 4, 0) as TicTacToeBoard;
  assert.strictEqual(next.cells[4], 'X');
  assert.strictEqual(next.turn, 'O');
  assert.strictEqual(start.cells[4], '');
  const after = applyMove('TIC_TAC_TOE', next, 0, 1) as TicTacToeBoard;
  assert.strictEqual(after.cells[0], 'O');
  assert.strictEqual(after.turn, 'X');
});

test('tres en raya: detecta victoria en fila, columna y diagonales', () => {
  // X: 0,1,2 (fila)
  const row = play<TicTacToeBoard>('TIC_TAC_TOE', [0, 3, 1, 4, 2]);
  assert.deepStrictEqual([row.done, row.winner, row.turn], [true, 'X', 'X']);
  // O: 1,4,7 (columna)
  const column = play<TicTacToeBoard>('TIC_TAC_TOE', [0, 1, 2, 4, 3, 7]);
  assert.deepStrictEqual([column.done, column.winner], [true, 'O']);
  // X: 0,4,8 (diagonal)
  const diagonal = play<TicTacToeBoard>('TIC_TAC_TOE', [0, 1, 4, 2, 8]);
  assert.strictEqual(diagonal.winner, 'X');
  // X: 2,4,6 (antidiagonal)
  const anti = play<TicTacToeBoard>('TIC_TAC_TOE', [2, 0, 4, 1, 6]);
  assert.strictEqual(anti.winner, 'X');
});

test('tres en raya: detecta empate', () => {
  // X O X / X O O / O X X
  const draw = play<TicTacToeBoard>('TIC_TAC_TOE', [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  assert.deepStrictEqual([draw.done, draw.winner], [true, null]);
});

test('tres en raya: rechaza casillas ocupadas o fuera del tablero', () => {
  const board = applyMove('TIC_TAC_TOE', initialBoard('TIC_TAC_TOE'), 4, 0);
  assert.throws(() => applyMove('TIC_TAC_TOE', board, 4, 1), /ocupada/);
  assert.throws(() => applyMove('TIC_TAC_TOE', board, 9, 1), BadRequestException);
  assert.throws(() => applyMove('TIC_TAC_TOE', board, -1, 1), /fuera del tablero/);
  assert.throws(() => applyMove('TIC_TAC_TOE', board, 1.5, 1), /fuera del tablero/);
});

test('no se puede jugar en una partida terminada', () => {
  const won = play<TicTacToeBoard>('TIC_TAC_TOE', [0, 3, 1, 4, 2]);
  assert.throws(() => applyMove('TIC_TAC_TOE', won, 8, 1), /ya terminó/);
});

test('Conecta 4: las fichas caen al fondo de la columna', () => {
  const board = play<ConnectFourBoard>('CONNECT_FOUR', [3, 3]);
  assert.strictEqual(board.cells[5][3], 'red');
  assert.strictEqual(board.cells[4][3], 'yellow');
  assert.strictEqual(board.turn, 'red');
});

test('Conecta 4: detecta victoria horizontal, vertical y diagonal', () => {
  const horizontal = play<ConnectFourBoard>('CONNECT_FOUR', [0, 0, 1, 1, 2, 2, 3]);
  assert.deepStrictEqual([horizontal.done, horizontal.winner], [true, 'red']);
  const vertical = play<ConnectFourBoard>('CONNECT_FOUR', [6, 0, 5, 0, 6, 0, 5, 0]);
  assert.strictEqual(vertical.winner, 'yellow');
  // Diagonal roja ascendente: (5,0) (4,1) (3,2) (2,3)
  const diagonal = play<ConnectFourBoard>('CONNECT_FOUR', [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]);
  assert.strictEqual(diagonal.winner, 'red');
});

test('Conecta 4: rechaza columnas llenas o inexistentes', () => {
  const full = play<ConnectFourBoard>('CONNECT_FOUR', [0, 0, 0, 0, 0, 0]);
  assert.strictEqual(full.done, false);
  assert.throws(() => applyMove('CONNECT_FOUR', full, 0, 0), /columna está llena/);
  assert.throws(() => applyMove('CONNECT_FOUR', full, 7, 0), /fuera del tablero/);
});

test('Conecta 4: detecta empate con el tablero lleno', () => {
  const pattern = ['red', 'red', 'yellow', 'yellow'];
  const cells = Array.from({ length: 6 }, (_, r) =>
    Array.from({ length: 7 }, (_, c) => pattern[(c + (r % 2) * 2) % 4]),
  );
  cells[0][6] = '';
  const board: ConnectFourBoard = { cells, turn: 'yellow', done: false, winner: null };
  const last = applyMove('CONNECT_FOUR', board, 6, 1) as ConnectFourBoard;
  assert.deepStrictEqual([last.done, last.winner], [true, null]);
});

test('hasLine cuenta fichas en ambos sentidos', () => {
  const grid = [
    ['X', '', ''],
    ['', 'X', ''],
    ['', '', 'X'],
  ];
  assert.strictEqual(hasLine(grid, 1, 1, 'X', 3), true);
  assert.strictEqual(hasLine(grid, 1, 1, 'O', 2), false);
});
