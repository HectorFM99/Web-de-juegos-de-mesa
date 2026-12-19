import { test } from 'node:test';
import * as assert from 'node:assert';
import { BadRequestException } from '@nestjs/common';
import {
  ChessBoard,
  initialChessBoard,
  isInsufficientMaterial,
  isPromotion,
  isSquareAttacked,
  legalChessMoves,
  playChessMove,
  PromotionPiece,
} from './chess-rules';
import { applyMove, initialBoard, isOnlineGameType, turnIndex } from './game-rules';

/** Casilla en notación algebraica ('e2') → índice 0-63 (fila 0 = octava fila). */
const sq = (name: string) => (8 - Number(name[1])) * 8 + (name.charCodeAt(0) - 97);

/** Juega una lista de jugadas 'e2e4' (o 'e7e8n' con coronación) alternando bandos. */
function play(moves: string[], board: ChessBoard = initialChessBoard()): ChessBoard {
  return moves.reduce((current, move) => {
    const promotion = (move[4] as PromotionPiece | undefined) ?? 'q';
    return playChessMove(current, sq(move.slice(0, 2)), sq(move.slice(2, 4)), current.turn, promotion);
  }, board);
}

/** Tablero vacío con las piezas indicadas ({ e1: 'K', e8: 'k' }), sin enroques. */
function position(pieces: Record<string, string>, extra: Partial<ChessBoard> = {}): ChessBoard {
  const cells: string[] = new Array(64).fill('');
  for (const [square, piece] of Object.entries(pieces)) cells[sq(square)] = piece;
  return {
    cells,
    castling: { K: false, Q: false, k: false, q: false },
    enPassant: null,
    halfmove: 0,
    turn: 'white',
    done: false,
    winner: null,
    check: false,
    reason: null,
    lastMove: null,
    legalMoves: [],
    ...extra,
  };
}

const destinations = (board: ChessBoard, from: string) =>
  legalChessMoves(board, board.turn)
    .filter((move) => move.from === sq(from))
    .map((move) => move.to)
    .sort((a, b) => a - b);

test('ajedrez: es un juego online y empiezan blancas con 20 jugadas', () => {
  assert.strictEqual(isOnlineGameType('CHESS'), true);
  const board = initialBoard('CHESS') as ChessBoard;
  assert.strictEqual(board.turn, 'white');
  assert.strictEqual(board.cells[sq('e1')], 'K');
  assert.strictEqual(board.cells[sq('d8')], 'q');
  assert.strictEqual(board.legalMoves.length, 20);
  assert.deepStrictEqual(board.castling, { K: true, Q: true, k: true, q: true });
});

test('ajedrez: una jugada pasa el turno y calcula las jugadas del rival', () => {
  const start = initialChessBoard();
  const board = play(['e2e4']);
  assert.strictEqual(board.cells[sq('e4')], 'P');
  assert.strictEqual(board.cells[sq('e2')], '');
  assert.strictEqual(board.turn, 'black');
  assert.strictEqual(board.enPassant, sq('e3'));
  assert.deepStrictEqual(board.lastMove, { from: sq('e2'), to: sq('e4') });
  assert.strictEqual(board.legalMoves.length, 20);
  assert.strictEqual(start.cells[sq('e2')], 'P', 'no modifica el tablero original');
  assert.strictEqual(turnIndex('CHESS', board), 1);
});

test('ajedrez: rechaza jugadas ilegales y las que dejan al rey en jaque', () => {
  const start = initialChessBoard();
  assert.throws(() => playChessMove(start, sq('e7'), sq('e5'), 'white'), /no hay una pieza tuya/);
  assert.throws(() => playChessMove(start, sq('e2'), sq('e5'), 'white'), /^Error: Movimiento no válido$/);
  assert.throws(() => playChessMove(start, sq('e2'), sq('e4'), 'white', 'k' as PromotionPiece), /coronación/);

  // Alfil clavado: e2 tapa el jaque de la torre de e8.
  const pinned = position({ e1: 'K', e2: 'B', e8: 'r', a8: 'k' });
  assert.deepStrictEqual(destinations(pinned, 'e2'), []);
  // El rey no puede meterse en jaque.
  assert.ok(!destinations(pinned, 'e1').includes(sq('e2')));

  const inCheck = position({ e1: 'K', a2: 'P', e8: 'r', a8: 'k' });
  assert.throws(() => playChessMove(inCheck, sq('a2'), sq('a3'), 'white'), /tu rey está en jaque/);
});

test('ajedrez: applyMove exige origen y valida el rango', () => {
  const start = initialBoard('CHESS');
  assert.throws(() => applyMove('CHESS', start, sq('e4'), 0), /casilla de origen/);
  assert.throws(() => applyMove('CHESS', start, 64, 0, sq('e2')), /fuera del tablero/);
  assert.throws(() => applyMove('CHESS', start, sq('e5'), 0, sq('e2')), BadRequestException);
  const next = applyMove('CHESS', start, sq('e4'), 0, sq('e2')) as ChessBoard;
  assert.strictEqual(next.turn, 'black');
});

test('ajedrez: enroque corto y largo mueven también la torre', () => {
  const rights = { K: true, Q: true, k: true, q: true };
  const board = position({ e1: 'K', h1: 'R', a1: 'R', e8: 'k', h8: 'r', a8: 'r' }, { castling: rights });
  assert.ok(destinations(board, 'e1').includes(sq('g1')));
  assert.ok(destinations(board, 'e1').includes(sq('c1')));

  const short = playChessMove(board, sq('e1'), sq('g1'), 'white');
  assert.strictEqual(short.cells[sq('g1')], 'K');
  assert.strictEqual(short.cells[sq('f1')], 'R');
  assert.strictEqual(short.cells[sq('h1')], '');
  assert.deepStrictEqual(short.castling, { K: false, Q: false, k: true, q: true });

  const long = playChessMove(short, sq('e8'), sq('c8'), 'black');
  assert.strictEqual(long.cells[sq('c8')], 'k');
  assert.strictEqual(long.cells[sq('d8')], 'r');
  assert.strictEqual(long.cells[sq('a8')], '');
});

test('ajedrez: no se enroca en jaque, cruzando una casilla atacada ni tras mover rey o torre', () => {
  const rights = { K: true, Q: true, k: false, q: false };
  const inCheck = position({ e1: 'K', h1: 'R', e8: 'r', a8: 'k' }, { castling: rights });
  assert.ok(!destinations(inCheck, 'e1').includes(sq('g1')));

  const crossing = position({ e1: 'K', h1: 'R', f8: 'r', a8: 'k' }, { castling: rights });
  assert.ok(!destinations(crossing, 'e1').includes(sq('g1')));

  const blocked = position({ e1: 'K', h1: 'R', g1: 'N', a8: 'k' }, { castling: rights });
  assert.ok(!destinations(blocked, 'e1').includes(sq('g1')));

  const free = position({ e1: 'K', h1: 'R', a1: 'R', b8: 'k' }, { castling: rights });
  const rookMoved = play(['h1h2', 'b8c8', 'h2h1', 'c8b8'], free);
  assert.strictEqual(rookMoved.castling.K, false);
  assert.strictEqual(rookMoved.castling.Q, true);
  const kingMoved = play(['e1e2', 'b8c8', 'e2e1', 'c8b8'], free);
  assert.deepStrictEqual(kingMoved.castling, { K: false, Q: false, k: false, q: false });
});

test('ajedrez: capturar la torre en su casilla quita ese enroque al rival', () => {
  const board = position(
    { e1: 'K', h1: 'R', e8: 'k', h8: 'r', b2: 'B' },
    { castling: { K: true, Q: false, k: true, q: false } },
  );
  const after = playChessMove(board, sq('b2'), sq('h8'), 'white');
  assert.strictEqual(after.castling.k, false);
});

test('ajedrez: captura al paso solo justo después del avance doble', () => {
  const board = play(['e2e4', 'a7a6', 'e4e5', 'd7d5']);
  assert.ok(destinations(board, 'e5').includes(sq('d6')));
  const taken = play(['e5d6'], board);
  assert.strictEqual(taken.cells[sq('d6')], 'P');
  assert.strictEqual(taken.cells[sq('d5')], '', 'el peón capturado desaparece');
  assert.strictEqual(taken.halfmove, 0);

  const late = play(['h2h3', 'h7h6'], board);
  assert.ok(!destinations(late, 'e5').includes(sq('d6')));
});

test('ajedrez: el peón corona en la pieza elegida (dama por defecto)', () => {
  const board = position({ a7: 'P', e1: 'K', h8: 'k' });
  assert.strictEqual(isPromotion(board.cells, sq('a7'), sq('a8')), true);
  assert.strictEqual(isPromotion(board.cells, sq('e1'), sq('e2')), false);
  assert.strictEqual(play(['a7a8n'], board).cells[sq('a8')], 'N');
  assert.strictEqual(play(['a7a8'], board).cells[sq('a8')], 'Q');
  const black = position({ h2: 'p', e1: 'K', a8: 'k' }, { turn: 'black' });
  assert.strictEqual(play(['h2h1r'], black).cells[sq('h1')], 'r');
});

test('ajedrez: el jaque se marca y el jaque mate termina la partida', () => {
  const check = play(['e2e4', 'f7f6', 'd1h5']);
  assert.strictEqual(check.check, true);
  assert.strictEqual(check.done, false);

  const mate = play(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  assert.strictEqual(mate.done, true);
  assert.strictEqual(mate.winner, 'black');
  assert.strictEqual(mate.reason, 'checkmate');
  assert.strictEqual(mate.turn, 'black', 'el turno queda en quien ganó');
  assert.deepStrictEqual(mate.legalMoves, []);
  assert.throws(() => applyMove('CHESS', mate, sq('a3'), 0, sq('a2')), /ya terminó/);
});

test('ajedrez: ahogado, material insuficiente y 50 movimientos son tablas', () => {
  const stalemate = play(['g5g6'], position({ h8: 'k', f7: 'K', g5: 'Q' }));
  assert.strictEqual(stalemate.done, true);
  assert.strictEqual(stalemate.winner, null);
  assert.strictEqual(stalemate.reason, 'stalemate');

  // El rey blanco captura el último caballo: solo quedan los reyes.
  const insufficient = play(['e1d2'], position({ e1: 'K', d2: 'n', e8: 'k' }));
  assert.strictEqual(insufficient.reason, 'insufficient');
  assert.strictEqual(insufficient.winner, null);

  const fifty = play(['a1a2'], position({ a1: 'R', e1: 'K', e8: 'k', h8: 'r' }, { halfmove: 99 }));
  assert.strictEqual(fifty.reason, 'fifty');
  assert.strictEqual(fifty.done, true);
});

test('ajedrez: utilidades de ataque y material', () => {
  const board = position({ e4: 'P', d5: 'n', a1: 'R', h8: 'k' });
  assert.strictEqual(isSquareAttacked(board.cells, sq('d5'), 'white'), true, 'el peón ataca en diagonal');
  assert.strictEqual(isSquareAttacked(board.cells, sq('e5'), 'white'), false, 'pero no hacia delante');
  assert.strictEqual(isSquareAttacked(board.cells, sq('a8'), 'white'), true, 'la torre ataca la columna');
  assert.strictEqual(isSquareAttacked(board.cells, sq('e3'), 'black'), true, 'caballo negro');
  assert.strictEqual(isInsufficientMaterial(['K', 'k', 'B', '']), true);
  assert.strictEqual(isInsufficientMaterial(['K', 'k', 'P']), false);
  assert.strictEqual(isInsufficientMaterial(['K', 'k', 'N', 'n']), false);
});
