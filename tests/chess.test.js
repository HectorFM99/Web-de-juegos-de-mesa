const test = require("node:test");
const assert = require("node:assert");
const { installFakeDom } = require("./helpers/fake-dom");

const dom = installFakeDom("chess");
const game = require("../js/game.js");

// Squares are indexed 0-63: row 0 is black's back rank (0-7), row 7 is white's (56-63).
// Named squares used below: a1 = 56, b1 = 57, c1 = 58, d1 = 59, e2 = 52, d2 = 51,
// e4 = 36, d4 = 35, a7 = 8, d7 = 11, f7 = 13, e8 = 4, a6 = 16, f5 = 29, h5 = 31, d5 = 27.

function click(square) {
  dom.board.children[square].click();
}

function glyphAt(square) {
  return dom.board.children[square].children[0]?.textContent ?? "";
}

function sorted(moves) {
  return [...moves].sort((a, b) => a - b);
}

test("chess: a knight on b1 can jump to a3 and c3 at the start", () => {
  game.startChess();

  assert.deepStrictEqual(sorted(game.chessMoves(57)), [40, 42]);
});

test("chess: a rook on a1 has no moves at the start, blocked by its pawn and knight", () => {
  game.startChess();

  assert.deepStrictEqual(game.chessMoves(56), []);
});

test("chess: a pawn on its starting row can advance one or two squares", () => {
  game.startChess();

  assert.deepStrictEqual(sorted(game.chessMoves(52)), [36, 44]);
});

test("chess: a pawn that has left its starting row cannot advance two squares", () => {
  game.startChess();
  click(52); // e2 -> e4
  click(36);
  click(11); // d7 -> d5
  click(27);

  // Only e5 (28) is ahead, and d5 (27) holds a black pawn to capture.
  // f5 (29) is empty, so it is not a capture target.
  assert.deepStrictEqual(sorted(game.chessMoves(36)), [27, 28]);
});

test("chess: a king moves only one square even when the path is open", () => {
  game.startChess();
  click(52); click(36); // e2 -> e4 opens the e-file for the king
  click(12); click(28); // e7 -> e5

  // Open e-file: e2 (52) and e3 (44) are free, but a king steps only once. e4 is own pawn.
  assert.deepStrictEqual(sorted(game.chessMoves(60)), [52]);
});

test("chess: a bishop on c1 slides along an open diagonal and stops at its own pawn", () => {
  game.startChess();
  click(51); // d2 -> d4 opens the c1-h6 diagonal

  click(35);

  // b2 (49) is still blocked by a friendly pawn, so only the open side is listed.
  assert.deepStrictEqual(sorted(game.chessMoves(58)), [23, 30, 37, 44, 51]);
});

test("chess: a pawn cannot capture a friendly piece on its diagonal", () => {
  game.startChess();
  click(62); // g1 -> f3 puts a white knight on the e2 pawn's diagonal
  click(45);

  // e2 pawn: e3 (44) and e4 (36) are free. f3 (45) holds its own knight and is not a target.
  assert.deepStrictEqual(sorted(game.chessMoves(52)), [36, 44]);
});

test("chess: a pawn captures an enemy piece diagonally and vacates its origin", () => {
  game.startChess();
  click(52); // e2 -> e4
  click(36);
  click(11); // d7 -> d5
  click(27);

  click(36); // exd5
  click(27);

  assert.strictEqual(glyphAt(27), "♙");
  assert.strictEqual(glyphAt(36), "");
});

/** Casilla en notación algebraica ('e2') → índice 0-63. */
const sq = (name) => (8 - Number(name[1])) * 8 + (name.charCodeAt(0) - 97);

/** Juega 'e2e4' (origen y destino) con dos clics. */
function move(coords) {
  click(sq(coords.slice(0, 2)));
  click(sq(coords.slice(2, 4)));
}

/** Coloca solo las piezas indicadas ({ e1: "K" }) y deja el turno a `turn`. */
function setPosition(pieces, turn = "white", castling = { K: false, Q: false, k: false, q: false }) {
  game.startChess();
  const s = game.getState();
  s.cells = new Array(64).fill("");
  for (const [square, piece] of Object.entries(pieces)) s.cells[sq(square)] = piece;
  Object.assign(s, { turn, castling, enPassant: null, halfmove: 0, lastMove: null, check: false });
  return s;
}

test("chess: the fool's mate ends the game with checkmate for black", () => {
  game.startChess();
  move("f2f3");
  move("e7e5");
  move("g2g4");
  move("d8h4");

  assert.strictEqual(dom.status.textContent, "¡Jaque mate! Ganan negras");
  assert.strictEqual(game.getState().done, true);
  assert.ok(dom.board.children[sq("e1")].className.includes("in-check"));
});

test("chess: no moves are accepted once the game has ended", () => {
  game.startChess();
  move("f2f3");
  move("e7e5");
  move("g2g4");
  move("d8h4");

  move("a2a3");

  assert.strictEqual(glyphAt(sq("a2")), "♙", "a2 pawn did not move");
  assert.strictEqual(dom.status.textContent, "¡Jaque mate! Ganan negras");
});

test("chess: a check is announced and only moves that escape it are allowed", () => {
  game.startChess();
  move("e2e4");
  move("f7f6");
  move("d1h5");

  assert.strictEqual(dom.status.textContent, "Turno de negras · ¡Jaque!");
  assert.deepStrictEqual(sorted(game.chessMoves(sq("a7"))), [], "a pawn move does not stop the check");
  assert.deepStrictEqual(sorted(game.chessMoves(sq("g7"))), [sq("g6")], "only g6 blocks it");
});

test("chess: a pinned piece cannot move", () => {
  setPosition({ e1: "K", e2: "B", e8: "r", a8: "k" });
  assert.deepStrictEqual(game.chessMoves(sq("e2")), []);
});

test("chess: castling moves the rook too and is lost after moving the king", () => {
  setPosition({ e1: "K", h1: "R", a1: "R", e8: "k" }, "white", { K: true, Q: true, k: false, q: false });
  assert.ok(game.chessMoves(sq("e1")).includes(sq("g1")));
  assert.ok(game.chessMoves(sq("e1")).includes(sq("c1")));
  move("e1g1");
  assert.strictEqual(glyphAt(sq("g1")), "♔");
  assert.strictEqual(glyphAt(sq("f1")), "♖");
  assert.strictEqual(glyphAt(sq("h1")), "");

  setPosition({ e1: "K", h1: "R", e8: "k", f8: "r" }, "white", { K: true, Q: false, k: false, q: false });
  assert.ok(!game.chessMoves(sq("e1")).includes(sq("g1")), "f1 is attacked");
});

test("chess: en passant is only possible right after the double step", () => {
  game.startChess();
  move("e2e4");
  move("a7a6");
  move("e4e5");
  move("d7d5");
  assert.ok(game.chessMoves(sq("e5")).includes(sq("d6")));
  move("e5d6");
  assert.strictEqual(glyphAt(sq("d6")), "♙");
  assert.strictEqual(glyphAt(sq("d5")), "", "the captured pawn disappears");
});

test("chess: promotion asks for the piece and a board click cancels it", () => {
  setPosition({ a7: "P", e1: "K", h8: "k", h7: "p" });
  move("a7a8");
  const buttons = dom.status.children.filter((child) => child.className === "promotion-choice");
  assert.deepStrictEqual(buttons.map((b) => b.textContent), ["♕", "♖", "♗", "♘"]);
  assert.strictEqual(glyphAt(sq("a7")), "♙", "nothing moves until a piece is chosen");
  buttons[3].click();
  assert.strictEqual(glyphAt(sq("a8")), "♘");
  assert.strictEqual(dom.status.textContent, "Turno de negras");

  setPosition({ a7: "P", e1: "K", h8: "k", h7: "p" });
  move("a7a8");
  click(sq("e4")); // cancela
  assert.strictEqual(game.getState().pendingPromotion, null);
  assert.strictEqual(glyphAt(sq("a7")), "♙");
  assert.strictEqual(dom.status.textContent, "Turno de blancas");
  const stale = dom.status.children.find((child) => child.className === "promotion-choice");
  assert.strictEqual(stale, undefined, "the picker is gone");
});

test("chess: stalemate, insufficient material and the fifty-move rule are draws", () => {
  setPosition({ h8: "k", f7: "K", g5: "Q" });
  move("g5g6");
  assert.strictEqual(dom.status.textContent, "Tablas: rey ahogado");

  setPosition({ e1: "K", d2: "n", e8: "k" });
  move("e1d2");
  assert.strictEqual(dom.status.textContent, "Tablas: material insuficiente");

  const s = setPosition({ a1: "R", e1: "K", e8: "k", h8: "r" });
  s.halfmove = 99;
  move("a1a2");
  assert.strictEqual(dom.status.textContent, "Tablas: regla de los 50 movimientos");
});

test("chess: clicking an enemy piece on your turn does not change the turn", () => {
  game.startChess();
  click(8); // black pawn during white's turn

  assert.strictEqual(dom.status.textContent, "Turno de blancas");
});

test("chess: the reset button restores the starting position", () => {
  game.startChess();
  click(52);
  click(36);
  dom.reset.click();

  assert.strictEqual(dom.status.textContent, "Turno de blancas");
  assert.strictEqual(glyphAt(52), "♙", "white pawn is back on e2");
  assert.strictEqual(glyphAt(36), "", "e4 is empty again");
});
