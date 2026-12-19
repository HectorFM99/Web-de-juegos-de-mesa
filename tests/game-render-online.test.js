const test = require("node:test");
const assert = require("node:assert");
const { installFakeDom } = require("./helpers/fake-dom");

const dom = installFakeDom("tic-tac-toe");
const game = require("../js/game.js");
const { renderTicTacToe, renderConnectFour } = game;

function emptyConnectFour() {
  return Array.from({ length: 6 }, () => new Array(7).fill(""));
}

test("game.js expone la API de tablero para el modo online", () => {
  assert.strictEqual(global.window.sobremesaBoard.renderTicTacToe, renderTicTacToe);
  assert.strictEqual(global.window.sobremesaBoard.renderConnectFour, renderConnectFour);
  assert.strictEqual(global.window.sobremesaBoard.reset, game.reset);
  global.window.sobremesaBoard.setStatus("hola");
  assert.strictEqual(dom.status.textContent, "hola");
});

test("los render ignoran un estado vacío", () => {
  dom.board.replaceChildren("sentinel");
  renderTicTacToe(null);
  renderConnectFour(undefined);
  assert.deepStrictEqual(dom.board.children, ["sentinel"]);
});

test("renderTicTacToe pinta el tablero remoto sin modificarlo", () => {
  const moves = [];
  const state = { cells: ["X", "", "", "", "", "", "", "", ""] };
  renderTicTacToe(state, { canPlay: true, onMove: (i) => moves.push(i), statusText: "Tu turno" });

  assert.strictEqual(dom.board.children.length, 9);
  assert.strictEqual(dom.board.children[0].textContent, "X");
  assert.strictEqual(dom.board.children[0].disabled, true);
  assert.strictEqual(dom.board.children[4].disabled, false);
  assert.strictEqual(dom.status.textContent, "Tu turno");

  dom.board.children[0].click(); // ocupada
  dom.board.children[4].click();
  assert.deepStrictEqual(moves, [4]);
  assert.strictEqual(state.cells[4], "", "el estado lo cambia el servidor, no el render");
});

test("renderTicTacToe bloquea el tablero cuando no es tu turno", () => {
  const moves = [];
  dom.status.textContent = "previo";
  renderTicTacToe({ cells: new Array(9).fill("") }, { canPlay: false, onMove: (i) => moves.push(i) });
  dom.board.children[0].click();
  assert.deepStrictEqual(moves, []);
  assert.ok(dom.board.children.every((cell) => cell.disabled));
  assert.strictEqual(dom.status.textContent, "previo", "sin statusText no se toca el estado");

  renderTicTacToe({ cells: new Array(9).fill("") }); // sin opciones
  dom.board.children[0].click();
  assert.deepStrictEqual(moves, []);
});

test("renderConnectFour pinta fichas y envía la columna", () => {
  const moves = [];
  const cells = emptyConnectFour();
  cells[5][2] = "red";
  cells[4][2] = "yellow";
  renderConnectFour({ cells }, { canPlay: true, onMove: (c) => moves.push(c), statusText: "Turno del rival" });

  assert.strictEqual(dom.board.children.length, 42);
  assert.ok(dom.board.children[5 * 7 + 2].classList.contains("red"));
  assert.ok(dom.board.children[4 * 7 + 2].classList.contains("yellow"));
  assert.strictEqual(dom.status.textContent, "Turno del rival");

  dom.board.children[0 * 7 + 2].click(); // cualquier fila de la columna 2
  dom.board.children[3 * 7 + 6].click();
  assert.deepStrictEqual(moves, [2, 6]);
});

test("renderConnectFour bloquea columnas llenas y turnos ajenos", () => {
  const moves = [];
  const cells = emptyConnectFour();
  for (let r = 0; r < 6; r++) cells[r][0] = r % 2 ? "red" : "yellow";
  renderConnectFour({ cells }, { canPlay: true, onMove: (c) => moves.push(c) });
  assert.strictEqual(dom.board.children[5 * 7].disabled, true);
  dom.board.children[5 * 7].click();
  assert.deepStrictEqual(moves, []);

  renderConnectFour({ cells: emptyConnectFour() }, { onMove: (c) => moves.push(c) });
  dom.board.children[3].click();
  assert.deepStrictEqual(moves, []);
});

// --- Damas online ---

const { renderCheckersOnline, onlineCheckerMoves } = game;
const red = (king = false) => ({ side: "red", king });
const black = (king = false) => ({ side: "black", king });

function checkersState(pieces, extra = {}) {
  const cells = new Array(64).fill(null);
  for (const [index, piece] of Object.entries(pieces)) cells[Number(index)] = piece;
  return { cells, turn: "red", done: false, winner: null, chainFrom: null, ...extra };
}

test("onlineCheckerMoves aplica la captura obligatoria y la cadena", () => {
  const cells = checkersState({ 45: red(), 36: black(), 47: red() }).cells;
  assert.deepStrictEqual(onlineCheckerMoves(cells, "red"), [{ from: 45, to: 27, take: 36 }]);
  const quiet = checkersState({ 47: red(), 10: red(true) }).cells;
  assert.deepStrictEqual(
    onlineCheckerMoves(quiet, "red").map((m) => `${m.from}>${m.to}`).sort(),
    ["10>1", "10>17", "10>19", "10>3", "47>38"].sort(),
  );
  assert.deepStrictEqual(onlineCheckerMoves(cells, "red", 47), []);
  assert.deepStrictEqual(onlineCheckerMoves(cells, "red", 12), [], "casilla vacía en cadena");
});

test("window.sobremesaBoard expone renderCheckersOnline", () => {
  assert.strictEqual(global.window.sobremesaBoard.renderCheckersOnline, renderCheckersOnline);
});

test("renderCheckersOnline selecciona una ficha propia y envía origen y destino", () => {
  const moves = [];
  const state = checkersState({ 40: red(), 17: black(true) });
  const opts = { canPlay: true, onMove: (to, from) => moves.push([to, from]), statusText: "Tu turno", myPiece: "red" };
  renderCheckersOnline(state, opts);
  assert.strictEqual(dom.board.children.length, 64);
  assert.ok(dom.board.children[17].children[0].className.includes("black king"));
  assert.strictEqual(dom.status.textContent, "Tu turno");

  dom.board.children[17].click(); // ficha rival: no se selecciona
  assert.ok(!dom.board.children[17].className.includes("selected"));
  dom.board.children[40].click();
  assert.ok(dom.board.children[40].className.includes("selected"));
  assert.ok(dom.board.children[33].className.includes("possible"));
  dom.board.children[32].click(); // no es destino: deselecciona
  assert.ok(!dom.board.children[40].className.includes("selected"));
  dom.board.children[40].click();
  dom.board.children[33].click();
  assert.deepStrictEqual(moves, [[33, 40]]);
  assert.deepStrictEqual(state.cells[40], red(), "el estado lo cambia el servidor");
});

test("renderCheckersOnline en cadena fija la ficha y avisa", () => {
  const moves = [];
  const state = checkersState({ 27: red(), 20: black(), 47: red() }, { chainFrom: 27 });
  const opts = { canPlay: true, onMove: (to, from) => moves.push([to, from]), statusText: "Tu turno", myPiece: "red" };
  renderCheckersOnline(state, opts);
  assert.match(dom.status.textContent, /Sigue capturando/);
  assert.ok(dom.board.children[27].className.includes("selected"));
  dom.board.children[47].click(); // no se puede cambiar de ficha
  assert.ok(dom.board.children[27].className.includes("selected"));
  dom.board.children[13].click();
  assert.deepStrictEqual(moves, [[13, 27]]);
});

test("renderCheckersOnline gira el tablero para negras y bloquea turnos ajenos", () => {
  const moves = [];
  renderCheckersOnline(checkersState({ 1: black() }), { canPlay: false, onMove: () => moves.push(1), myPiece: "black" });
  assert.strictEqual(dom.board.children[0].getAttribute("aria-label"), "Fila 8, columna 8");
  assert.ok(dom.board.children[62].children[0].className.includes("black"), "la casilla 1 queda abajo");
  assert.ok(dom.board.children.every((cell) => cell.disabled));
  dom.board.children[62].click();
  assert.deepStrictEqual(moves, []);
  renderCheckersOnline(null);
});
