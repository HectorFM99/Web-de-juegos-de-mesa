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
