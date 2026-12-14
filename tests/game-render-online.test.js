const test = require("node:test");
const assert = require("node:assert");
const { installFakeDom } = require("./helpers/fake-dom");

const dom = installFakeDom("tic-tac-toe");
const { renderTicTacToe, renderConnectFour } = require("../js/game.js");

function emptyConnectFour() {
  return Array.from({ length: 6 }, () => Array(7).fill(""));
}

test("renderTicTacToe ignora un estado vacío", () => {
  dom.board.replaceChildren("sentinel");
  renderTicTacToe(null);
  assert.deepStrictEqual(dom.board.children, ["sentinel"]);
});

test("renderTicTacToe pinta el tablero remoto y alterna turnos", () => {
  const state = { cells: ["X", "", "", "", "", "", "", "", ""], turn: "O", done: false };
  renderTicTacToe(state);
  assert.strictEqual(dom.board.children.length, 9);
  assert.strictEqual(dom.board.children[0].textContent, "X");
  assert.strictEqual(dom.status.textContent, "Turno de O");

  dom.board.children[0].click(); // casilla ocupada: no hace nada
  assert.strictEqual(state.turn, "O");

  dom.board.children[4].click();
  assert.strictEqual(state.cells[4], "O");
  assert.strictEqual(state.turn, "X");
  assert.strictEqual(dom.status.textContent, "Turno de X");
});

test("renderTicTacToe detecta victoria y bloquea el tablero", () => {
  const state = { cells: ["X", "X", "", "O", "O", "", "", "", ""], turn: "X", done: false };
  renderTicTacToe(state);
  dom.board.children[2].click();
  assert.strictEqual(state.done, true);
  assert.strictEqual(dom.status.textContent, "¡X gana la partida!");

  dom.board.children[8].click();
  assert.strictEqual(state.cells[8], "");
});

test("renderTicTacToe detecta empate", () => {
  const state = { cells: ["X", "O", "X", "X", "O", "O", "O", "X", ""], turn: "X", done: false };
  renderTicTacToe(state);
  dom.board.children[8].click();
  assert.strictEqual(state.done, true);
  assert.strictEqual(dom.status.textContent, "Empate. ¡Una revancha!");
});

test("renderConnectFour ignora un estado vacío", () => {
  dom.board.replaceChildren("sentinel");
  renderConnectFour(undefined);
  assert.deepStrictEqual(dom.board.children, ["sentinel"]);
});

test("renderConnectFour pinta fichas y deja caer la nueva ficha", () => {
  const cells = emptyConnectFour();
  cells[5][0] = "red";
  const state = { cells, turn: "yellow", done: false };
  renderConnectFour(state);
  assert.strictEqual(dom.board.children.length, 42);
  assert.ok(dom.board.children[35].classList.contains("red"));
  assert.strictEqual(dom.status.textContent, "Turno de amarillas");

  dom.board.children[0].click(); // columna 0: cae en la fila 4
  assert.strictEqual(cells[4][0], "yellow");
  assert.ok(dom.board.children[28].classList.contains("yellow"));
  assert.strictEqual(state.turn, "red");
  assert.strictEqual(dom.status.textContent, "Turno de rojas");
});

test("renderConnectFour no permite jugar en una columna llena", () => {
  const cells = emptyConnectFour();
  for (let r = 0; r < 6; r++) cells[r][3] = r % 2 ? "red" : "yellow";
  const state = { cells, turn: "red", done: false };
  renderConnectFour(state);
  dom.board.children[3].click();
  assert.strictEqual(state.turn, "red");
});

test("renderConnectFour detecta victoria y bloquea el tablero", () => {
  const cells = emptyConnectFour();
  cells[5][0] = "red";
  cells[5][1] = "red";
  cells[5][2] = "red";
  const state = { cells, turn: "red", done: false };
  renderConnectFour(state);
  dom.board.children[3].click();
  assert.strictEqual(state.done, true);
  assert.strictEqual(dom.status.textContent, "¡Ganan rojas!");

  dom.board.children[6].click();
  assert.strictEqual(cells[5][6], "");
});

test("renderConnectFour detecta empate", () => {
  // Tablero lleno sin cuatro en línea salvo la casilla superior derecha.
  const pattern = ["red", "red", "yellow", "yellow"];
  const cells = Array.from({ length: 6 }, (_, r) =>
    Array.from({ length: 7 }, (_, c) => pattern[(c + (r % 2) * 2) % 4]),
  );
  cells[0][6] = "";
  const state = { cells, turn: "yellow", done: false };
  renderConnectFour(state);
  dom.board.children[6].click();
  assert.strictEqual(state.done, true);
  assert.strictEqual(dom.status.textContent, "Empate. ¡A por la revancha!");
});
