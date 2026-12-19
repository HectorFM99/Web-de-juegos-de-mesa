/**
 * Reglas completas de ajedrez para el modo online: jaque, jaque mate, ahogado,
 * enroque, captura al paso, coronación a elección, material insuficiente y
 * regla de los 50 movimientos (no se comprueba la triple repetición).
 *
 * Tablero: 64 casillas, fila 0 = octava fila (negras), fila 7 = primera (blancas).
 * Piezas en notación FEN: mayúsculas blancas (KQRBNP), minúsculas negras; '' vacía.
 * El modo local (js/game.js) usa las mismas reglas portadas a JavaScript.
 */

export type ChessSide = 'white' | 'black';
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';
export type ChessEndReason = 'checkmate' | 'stalemate' | 'insufficient' | 'fifty';

export const PROMOTION_PIECES: readonly PromotionPiece[] = ['q', 'r', 'b', 'n'];

export interface CastlingRights {
  K: boolean;
  Q: boolean;
  k: boolean;
  q: boolean;
}

/** Lo mínimo para generar jugadas: piezas, derechos de enroque y casilla de captura al paso. */
export interface ChessPosition {
  cells: string[];
  castling: CastlingRights;
  /** Casilla a la que puede saltar un peón para capturar al paso, o null. */
  enPassant: number | null;
  /** Medias jugadas desde la última captura o movimiento de peón (regla de los 50). */
  halfmove: number;
}

export interface ChessMove {
  from: number;
  to: number;
}

export interface ChessBoard extends ChessPosition {
  turn: ChessSide;
  done: boolean;
  winner: ChessSide | null;
  /** El bando al que le toca está en jaque. */
  check: boolean;
  reason: ChessEndReason | null;
  lastMove: ChessMove | null;
  /** Jugadas legales del bando al que le toca (las usa el cliente para marcar casillas). */
  legalMoves: ChessMove[];
}

const SIZE = 8;
const KNIGHT_STEPS: Array<[number, number]> = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];
const KING_STEPS: Array<[number, number]> = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];
const DIAGONALS: Array<[number, number]> = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const STRAIGHTS: Array<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/** Casillas de enroque: rey, torre, casillas que deben estar vacías y casillas que no pueden estar atacadas. */
const CASTLES = [
  { right: 'K', king: 60, to: 62, rook: 63, rookTo: 61, empty: [61, 62], safe: [60, 61, 62] },
  { right: 'Q', king: 60, to: 58, rook: 56, rookTo: 59, empty: [57, 58, 59], safe: [60, 59, 58] },
  { right: 'k', king: 4, to: 6, rook: 7, rookTo: 5, empty: [5, 6], safe: [4, 5, 6] },
  { right: 'q', king: 4, to: 2, rook: 0, rookTo: 3, empty: [1, 2, 3], safe: [4, 3, 2] },
] as const;

const inside = (row: number, col: number) => row >= 0 && row < SIZE && col >= 0 && col < SIZE;
const at = (row: number, col: number) => row * SIZE + col;

export function sideOf(piece: string): ChessSide {
  return piece === piece.toUpperCase() ? 'white' : 'black';
}

export function opponent(side: ChessSide): ChessSide {
  return side === 'white' ? 'black' : 'white';
}

export function initialChessBoard(): ChessBoard {
  const back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  const cells: string[] = new Array(SIZE * SIZE).fill('');
  back.forEach((piece, col) => {
    cells[col] = piece;
    cells[SIZE + col] = 'p';
    cells[SIZE * 6 + col] = 'P';
    cells[SIZE * 7 + col] = piece.toUpperCase();
  });
  const position: ChessPosition = {
    cells,
    castling: { K: true, Q: true, k: true, q: true },
    enPassant: null,
    halfmove: 0,
  };
  return {
    ...position,
    turn: 'white',
    done: false,
    winner: null,
    check: false,
    reason: null,
    lastMove: null,
    legalMoves: legalChessMoves(position, 'white'),
  };
}

/** ¿Ataca `bySide` la casilla `square`? (No depende de quién mueve ni de enroques.) */
export function isSquareAttacked(cells: string[], square: number, bySide: ChessSide): boolean {
  const row = Math.floor(square / SIZE);
  const col = square % SIZE;
  const own = (piece: string) => piece !== '' && sideOf(piece) === bySide;
  const is = (r: number, c: number, type: string) => {
    if (!inside(r, c)) return false;
    const piece = cells[at(r, c)];
    return own(piece) && piece.toLowerCase() === type;
  };

  // Un peón blanco ataca hacia arriba (fila menor), así que se le busca una fila por debajo.
  const pawnRow = bySide === 'white' ? row + 1 : row - 1;
  if (is(pawnRow, col - 1, 'p') || is(pawnRow, col + 1, 'p')) return true;
  if (KNIGHT_STEPS.some(([dr, dc]) => is(row + dr, col + dc, 'n'))) return true;
  if (KING_STEPS.some(([dr, dc]) => is(row + dr, col + dc, 'k'))) return true;

  const slides = (directions: Array<[number, number]>, types: string[]) =>
    directions.some(([dr, dc]) => {
      let r = row + dr;
      let c = col + dc;
      while (inside(r, c)) {
        const piece = cells[at(r, c)];
        if (piece) return own(piece) && types.includes(piece.toLowerCase());
        r += dr;
        c += dc;
      }
      return false;
    });
  return slides(DIAGONALS, ['b', 'q']) || slides(STRAIGHTS, ['r', 'q']);
}

export function isInCheck(cells: string[], side: ChessSide): boolean {
  const king = cells.indexOf(side === 'white' ? 'K' : 'k');
  return king !== -1 && isSquareAttacked(cells, king, opponent(side));
}

/** Destinos de la pieza en `from` sin comprobar si dejan al propio rey en jaque. */
export function chessPseudoMoves(position: ChessPosition, from: number): number[] {
  const { cells } = position;
  const piece = cells[from];
  if (!piece) return [];
  const side = sideOf(piece);
  const row = Math.floor(from / SIZE);
  const col = from % SIZE;
  const type = piece.toLowerCase();
  const moves: number[] = [];
  /** Añade la casilla si está vacía o es rival; devuelve si se puede seguir deslizando. */
  const add = (r: number, c: number) => {
    if (!inside(r, c)) return false;
    const target = cells[at(r, c)];
    if (target && sideOf(target) === side) return false;
    moves.push(at(r, c));
    return !target;
  };

  if (type === 'p') {
    const dir = side === 'white' ? -1 : 1;
    const startRow = side === 'white' ? 6 : 1;
    if (inside(row + dir, col) && !cells[at(row + dir, col)]) {
      moves.push(at(row + dir, col));
      if (row === startRow && !cells[at(row + 2 * dir, col)]) moves.push(at(row + 2 * dir, col));
    }
    for (const dc of [-1, 1]) {
      if (!inside(row + dir, col + dc)) continue;
      const target = at(row + dir, col + dc);
      const victim = cells[target];
      if ((victim && sideOf(victim) !== side) || target === position.enPassant) moves.push(target);
    }
  } else if (type === 'n') {
    KNIGHT_STEPS.forEach(([dr, dc]) => add(row + dr, col + dc));
  } else if (type === 'k') {
    KING_STEPS.forEach(([dr, dc]) => add(row + dr, col + dc));
    for (const castle of CASTLES) {
      if (castle.king !== from || !position.castling[castle.right]) continue;
      if (sideOf(castle.right) !== side || cells[castle.rook] !== (side === 'white' ? 'R' : 'r')) continue;
      if (castle.empty.some((square) => cells[square])) continue;
      if (castle.safe.some((square) => isSquareAttacked(cells, square, opponent(side)))) continue;
      moves.push(castle.to);
    }
  } else {
    const directions = type === 'b' ? DIAGONALS : type === 'r' ? STRAIGHTS : [...DIAGONALS, ...STRAIGHTS];
    for (const [dr, dc] of directions) {
      let r = row + dr;
      let c = col + dc;
      while (add(r, c)) {
        r += dr;
        c += dc;
      }
    }
  }
  return moves;
}

/** Aplica una jugada (que se supone pseudo-legal) y devuelve la posición nueva. */
export function makeChessMove(
  position: ChessPosition,
  from: number,
  to: number,
  promotion: PromotionPiece = 'q',
): ChessPosition {
  const cells = [...position.cells];
  const castling = { ...position.castling };
  const piece = cells[from];
  const side = sideOf(piece);
  const type = piece.toLowerCase();
  let capture = Boolean(cells[to]);

  cells[to] = piece;
  cells[from] = '';

  if (type === 'p') {
    if (to === position.enPassant) {
      cells[to + (side === 'white' ? SIZE : -SIZE)] = '';
      capture = true;
    }
    const lastRow = side === 'white' ? 0 : SIZE - 1;
    if (Math.floor(to / SIZE) === lastRow) cells[to] = side === 'white' ? promotion.toUpperCase() : promotion;
  }

  if (type === 'k') {
    const castle = CASTLES.find((c) => c.king === from && c.to === to);
    if (castle) {
      cells[castle.rookTo] = cells[castle.rook];
      cells[castle.rook] = '';
    }
    if (side === 'white') castling.K = castling.Q = false;
    else castling.k = castling.q = false;
  }
  // Mover una torre o capturarla en su casilla inicial quita ese enroque.
  for (const castle of CASTLES) {
    if (from === castle.rook || to === castle.rook) castling[castle.right] = false;
  }

  const doubleStep = type === 'p' && Math.abs(to - from) === 2 * SIZE;
  return {
    cells,
    castling,
    enPassant: doubleStep ? (from + to) / 2 : null,
    halfmove: type === 'p' || capture ? 0 : position.halfmove + 1,
  };
}

/** Jugadas legales de `side`: las pseudo-legales que no dejan a su rey en jaque. */
export function legalChessMoves(position: ChessPosition, side: ChessSide): ChessMove[] {
  const moves: ChessMove[] = [];
  position.cells.forEach((piece, from) => {
    if (!piece || sideOf(piece) !== side) return;
    for (const to of chessPseudoMoves(position, from)) {
      if (!isInCheck(makeChessMove(position, from, to).cells, side)) moves.push({ from, to });
    }
  });
  return moves;
}

/** Solo reyes, o reyes y un único alfil o caballo: nadie puede dar mate. */
export function isInsufficientMaterial(cells: string[]): boolean {
  const others = cells.filter((piece) => piece && piece.toLowerCase() !== 'k');
  return others.length === 0 || (others.length === 1 && ['b', 'n'].includes(others[0].toLowerCase()));
}

/** ¿El peón de `from` llega a la última fila al ir a `to`? (Entonces hay que elegir pieza.) */
export function isPromotion(cells: string[], from: number, to: number): boolean {
  const piece = cells[from];
  if (piece?.toLowerCase() !== 'p') return false;
  return Math.floor(to / SIZE) === (sideOf(piece) === 'white' ? 0 : SIZE - 1);
}

/**
 * Juega `from` → `to` para `side` y devuelve el tablero completo: turno, jaque,
 * final de partida y jugadas legales del rival. Lanza `Error` con un mensaje
 * para el jugador si la jugada no es legal.
 */
export function playChessMove(
  board: ChessBoard,
  from: number,
  to: number,
  side: ChessSide,
  promotion: PromotionPiece = 'q',
): ChessBoard {
  if (!board.cells[from] || sideOf(board.cells[from]) !== side) {
    throw new Error('En esa casilla no hay una pieza tuya');
  }
  if (!PROMOTION_PIECES.includes(promotion)) {
    throw new Error('Pieza de coronación no válida');
  }
  if (!legalChessMoves(board, side).some((move) => move.from === from && move.to === to)) {
    throw new Error(
      isInCheck(board.cells, side) ? 'Movimiento no válido: tu rey está en jaque' : 'Movimiento no válido',
    );
  }

  const position = makeChessMove(board, from, to, promotion);
  const rival = opponent(side);
  const rivalMoves = legalChessMoves(position, rival);
  const check = isInCheck(position.cells, rival);
  let reason: ChessEndReason | null = null;
  if (rivalMoves.length === 0) reason = check ? 'checkmate' : 'stalemate';
  else if (isInsufficientMaterial(position.cells)) reason = 'insufficient';
  else if (position.halfmove >= 100) reason = 'fifty';

  const done = reason !== null;
  return {
    ...position,
    turn: done ? side : rival,
    done,
    winner: reason === 'checkmate' ? side : null,
    check,
    reason,
    lastMove: { from, to },
    legalMoves: done ? [] : rivalMoves,
  };
}
