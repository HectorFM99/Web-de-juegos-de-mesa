// Comprueba que los juegos locales y los tableros online usan js/game-feel.js:
// ventana de resultado, sonidos, línea ganadora y animaciones de pieza nueva.
const test = require("node:test");
const assert = require("node:assert");
const { installFakeDom } = require("./helpers/fake-dom");

const GAME_PATH = "../js/game.js";

function loadGame(gameName) {
  const dom = installFakeDom(gameName);
  const calls = { results: [], sounds: [] };
  global.window.gameFeel = {
    showResult: (options) => calls.results.push(options),
    play: (name) => calls.sounds.push(name),
  };
  delete require.cache[require.resolve(GAME_PATH)];
  const game = require(GAME_PATH);
  return { dom, game, calls, state: () => game.getState() };
}

const click = (dom, index) => dom.board.children[index].click();
const sq = (name) => (8 - Number(name[1])) * 8 + (name.charCodeAt(0) - 97);

test("tres en raya: sonido, pop, línea ganadora y ventana con revancha", () => {
  const { dom, calls, state } = loadGame("tic-tac-toe");
  [0, 3, 1, 4, 2].forEach((i) => click(dom, i));
  assert.strictEqual(calls.sounds.filter((s) => s === "move").length, 5);
  assert.ok(dom.board.children[4].classList.contains("placed"));
  assert.deepStrictEqual(
    [0, 1, 2].map((i) => dom.board.children[i].classList.contains("winning")),
    [true, true, true],
  );
  assert.strictEqual(dom.board.children[3].classList.contains("winning"), false);
  const [result] = calls.results;
  assert.strictEqual(result.outcome, "win");
  assert.strictEqual(result.title, "¡Gana X!");
  assert.strictEqual(result.primaryLabel, "Revancha");
  result.onPrimary();
  assert.deepStrictEqual(state().cells, new Array(9).fill(""), "la revancha reinicia");
});

test("tres en raya: el empate abre la ventana de empate", () => {
  const { dom, calls } = loadGame("tic-tac-toe");
  [0, 1, 2, 4, 3, 5, 7, 6, 8].forEach((i) => click(dom, i));
  assert.deepStrictEqual(calls.results.map((r) => [r.outcome, r.title]), [["draw", "Empate"]]);
});

test("conecta 4: la ficha cae, se marca la línea y se celebra", () => {
  const { dom, calls } = loadGame("connect-four");
  const column = (c) => click(dom, c);
  [0, 1, 0, 1, 0, 1, 0].forEach(column);
  const bottom = dom.board.children[5 * 7];
  assert.ok(bottom.classList.contains("dropping"));
  assert.ok([2, 3, 4, 5].every((r) => dom.board.children[r * 7].classList.contains("winning")));
  assert.deepStrictEqual(calls.results.map((r) => [r.outcome, r.title]), [["win", "¡Ganan rojas!"]]);
});

test("conecta 4: tablero lleno sin ganador es empate", () => {
  const { dom, calls, state, game } = loadGame("connect-four");
  // Se rellena todo menos una casilla sin líneas de cuatro y se juega la última.
  const s = state();
  // Filas alternas RRYYRRY / YYRRYYR: el tablero lleno no tiene ninguna línea de cuatro.
  const rows = ["RRYYRRY", "YYRRYYR"];
  s.cells = s.cells.map((_, r) => [...rows[r % 2]].map((ch) => (ch === "R" ? "red" : "yellow")));
  for (const player of ["red", "yellow"]) {
    assert.strictEqual(game.findWinningLine(s.cells, 6, 7, 4, player).length, 0, "el patrón no tiene líneas");
  }
  s.cells[0][6] = ""; // falta la última ficha amarilla
  s.turn = "yellow";
  click(dom, 6);
  assert.strictEqual(calls.results.at(-1).outcome, "draw");
});

test("damas: la pieza que llega se anima una vez y la victoria se celebra", () => {
  const { dom, game, calls, state } = loadGame("checkers");
  click(dom, 42);
  click(dom, 33);
  assert.ok(dom.board.children[33].children[0].className.includes("arrived"));
  assert.ok(calls.sounds.includes("move"));
  click(dom, 17); // selecciona una negra: se vuelve a pintar sin animación
  assert.ok(!dom.board.children[33].children[0].className.includes("arrived"));

  const s = state();
  s.cells = new Array(64).fill(null);
  s.cells[17] = { side: "black", king: false };
  s.cells[26] = { side: "red", king: false };
  s.turn = "black";
  s.selected = 17;
  game.applyCheckerMove(35, { to: 35, take: 26 });
  assert.deepStrictEqual(calls.results.map((r) => [r.outcome, r.title]), [["win", "¡Ganan negras!"]]);
});

test("ajedrez: jaque mate y tablas abren su ventana; la pieza movida se anima", () => {
  const { dom, calls } = loadGame("chess");
  const move = (from, to) => {
    click(dom, sq(from));
    click(dom, sq(to));
  };
  move("f2", "f3");
  assert.ok(dom.board.children[sq("f3")].children[0].className.includes("arrived"));
  move("e7", "e5");
  move("g2", "g4");
  move("d8", "h4");
  assert.deepStrictEqual(calls.results.map((r) => [r.outcome, r.title, r.subtitle]), [
    ["win", "¡Jaque mate!", "Ganan negras"],
  ]);

  const draw = loadGame("chess");
  const s = draw.state();
  s.cells = new Array(64).fill("");
  s.cells[sq("h8")] = "k";
  s.cells[sq("f7")] = "K";
  s.cells[sq("g5")] = "Q";
  Object.assign(s, { castling: { K: false, Q: false, k: false, q: false }, enPassant: null });
  click(draw.dom, sq("g5"));
  click(draw.dom, sq("g6"));
  assert.deepStrictEqual(draw.calls.results.map((r) => [r.outcome, r.title, r.subtitle]), [
    ["draw", "Tablas", "Rey ahogado"],
  ]);
});

test("memoria y solitario celebran la victoria", () => {
  const memory = loadGame("memory");
  const original = Math.random;
  Math.random = () => 0.5;
  try {
    memory.game.startMemory();
  } finally {
    Math.random = original;
  }
  for (let i = 0; i < 8; i++) {
    click(memory.dom, i);
    click(memory.dom, i + 8);
  }
  assert.deepStrictEqual(memory.calls.results.map((r) => [r.outcome, r.title, r.subtitle]), [
    ["win", "¡Lo lograste!", "Todas las parejas en 8 intentos"],
  ]);

  const solitaire = loadGame("solitaire");
  const s = solitaire.state();
  const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const card = (rank, value, suit) => ({ rank, value, suit, red: suit === "♥" || suit === "♦", faceUp: true });
  ["♠", "♥", "♣", "♦"].forEach((suit, i) => {
    s.foundations[i] = ranks.slice(0, i === 3 ? 12 : 13).map((r, v) => card(r, v, suit));
  });
  s.waste = [card("K", 12, "♦")];
  s.selected = { id: "waste:0:0" };
  solitaire.game.moveToFoundation(3);
  assert.deepStrictEqual(solitaire.calls.results.map((r) => r.title), ["¡Solitario completado!"]);
});

test("sin window.gameFeel los juegos funcionan igual", () => {
  const dom = installFakeDom("tic-tac-toe");
  delete require.cache[require.resolve(GAME_PATH)];
  require(GAME_PATH);
  [0, 3, 1, 4, 2].forEach((i) => click(dom, i));
  assert.strictEqual(dom.status.textContent, "¡X gana la partida!");
});

test("tableros online: solo se anima la pieza nueva y se marca la línea ganadora", () => {
  const { dom, game } = loadGame("tic-tac-toe");
  const empty = new Array(9).fill("");
  game.renderTicTacToe({ cells: empty });
  game.renderTicTacToe({ cells: ["X", "", "", "", "", "", "", "", ""] });
  assert.ok(dom.board.children[0].classList.contains("placed"));
  game.renderTicTacToe({ cells: ["X", "", "", "", "O", "", "", "", ""] });
  assert.ok(!dom.board.children[0].classList.contains("placed"), "la X ya estaba");
  assert.ok(dom.board.children[4].classList.contains("placed"));
  game.renderTicTacToe({ cells: ["X", "X", "X", "", "O", "O", "", "", ""], winner: "X" });
  assert.ok([0, 1, 2].every((i) => dom.board.children[i].classList.contains("winning")));

  const grid = Array.from({ length: 6 }, () => new Array(7).fill(""));
  game.renderConnectFour({ cells: grid });
  const next = grid.map((line) => [...line]);
  next[5][3] = "red";
  game.renderConnectFour({ cells: next });
  assert.ok(dom.board.children[5 * 7 + 3].classList.contains("dropping"));
  const won = next.map((line) => [...line]);
  for (let r = 2; r < 5; r++) won[r][3] = "red";
  game.renderConnectFour({ cells: won, winner: "red" });
  assert.ok([2, 3, 4, 5].every((r) => dom.board.children[r * 7 + 3].classList.contains("winning")));
  assert.ok(!dom.board.children[5 * 7 + 3].classList.contains("dropping"));

  const checkers = new Array(64).fill(null);
  checkers[40] = { side: "red", king: false };
  game.renderCheckersOnline({ cells: checkers, chainFrom: null });
  const moved = [...checkers];
  moved[40] = null;
  moved[33] = { side: "red", king: false };
  game.renderCheckersOnline({ cells: moved, chainFrom: null });
  assert.ok(dom.board.children[33].children[0].className.includes("arrived"));

  const chess = new Array(64).fill("");
  chess[sq("e2")] = "P";
  game.renderChessOnline({ cells: chess, legalMoves: [] });
  const after = [...chess];
  after[sq("e2")] = "";
  after[sq("e4")] = "P";
  game.renderChessOnline({ cells: after, legalMoves: [] });
  assert.ok(dom.board.children[sq("e4")].children[0].className.includes("arrived"));
  assert.ok(!dom.board.children[sq("e2")].children.length);
});

test("winningCells devuelve la línea o una lista vacía", () => {
  const { game } = loadGame("tic-tac-toe");
  const grid = [
    ["X", "O", ""],
    ["O", "X", ""],
    ["", "", "X"],
  ];
  assert.deepStrictEqual(game.winningCells(grid, 3, 3, 3, 1, 1, "X").sort(), [
    [0, 0],
    [1, 1],
    [2, 2],
  ]);
  assert.deepStrictEqual(game.winningCells(grid, 3, 3, 3, 0, 1, "O"), []);
  assert.deepStrictEqual(game.findWinningLine(grid, 3, 3, 3, "O"), []);
});
