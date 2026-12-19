// En el navegador los scripts clásicos de una página comparten el ámbito global:
// una función o variable global de un archivo puede tapar la de otro (así se
// perdió window.gameFeel cuando game.js tenía una función llamada gameFeel).
// Los tests normales cargan cada archivo como módulo de Node, con su propio
// ámbito, y no lo detectan; este los carga juntos en un mismo contexto.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { installFakeDom } = require("./helpers/fake-dom");

const PAGE_SCRIPTS = ["js/game-feel.js", "js/game.js", "js/game-online.js"];

function loadPage(gameName) {
  const dom = installFakeDom(gameName);
  const body = { dataset: { game: gameName }, children: [], append(...nodes) { this.children.push(...nodes); } };
  const document = Object.assign(global.document, {
    body,
    readyState: "complete",
    getElementById: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  const context = vm.createContext({ document, console, setTimeout, clearTimeout, JSON, Math, Date });
  context.window = context; // como en el navegador: window es el objeto global
  context.localStorage = { getItem: () => null, setItem: () => {} };
  for (const file of PAGE_SCRIPTS) {
    const code = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    vm.runInContext(code, context, { filename: file });
  }
  return { dom, context, body };
}

test("los scripts de una página de juego no se tapan entre sí", () => {
  const { context } = loadPage("tic-tac-toe");
  assert.strictEqual(typeof context.window.gameFeel, "object");
  assert.strictEqual(typeof context.window.gameFeel.showResult, "function");
  assert.strictEqual(typeof context.window.sobremesaBoard.renderTicTacToe, "function");
});

test("una victoria local abre la ventana de resultado de game-feel.js", () => {
  const { dom, context, body } = loadPage("tic-tac-toe");
  const opened = [];
  context.window.gameFeel.showResult = (options) => opened.push(options);
  [0, 3, 1, 4, 2].forEach((i) => dom.board.children[i].click());
  assert.deepStrictEqual(opened.map((o) => [o.outcome, o.title]), [["win", "¡Gana X!"]]);
  assert.strictEqual(body.children.length, 0, "el espía sustituye a la ventana real");
});
