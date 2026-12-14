const test = require("node:test");
const assert = require("node:assert");

const MODULE_PATH = "../js/game-online.js";

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function makeElement() {
  return {
    hidden: undefined,
    style: {},
    textContent: "",
    children: [],
    scrollTop: 0,
    scrollHeight: 120,
    appendChild(child) {
      this.children.push(child);
    },
    replaceChildren() {
      this.children = [];
    },
  };
}

// Elemento creado con createElement: innerHTML refleja textContent escapado,
// como haría el navegador.
function createElement() {
  const el = { className: "", style: {}, _text: "", _html: null };
  Object.defineProperty(el, "textContent", {
    get() {
      return this._text;
    },
    set(value) {
      this._text = String(value);
    },
  });
  Object.defineProperty(el, "innerHTML", {
    get() {
      return this._html ?? this._text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    },
    set(value) {
      this._html = value;
    },
  });
  return el;
}

function makeMultiplayer(overrides = {}) {
  const calls = {};
  const record = (name, value) => (...args) => {
    calls[name] ??= [];
    calls[name].push(args);
    return typeof value === "function" ? value(...args) : value;
  };
  const mp = {
    currentGameId: null,
    initSupabase: record("initSupabase", true),
    createGame: record("createGame", Promise.resolve({ gameId: "g1" })),
    joinGame: record("joinGame", Promise.resolve({ gameType: "tic-tac-toe" })),
    getGame: record("getGame", Promise.resolve({ boardState: { cells: [] } })),
    getMessages: record("getMessages", Promise.resolve([{ message: "hola", createdAt: 0, user: { username: "ana" } }])),
    sendMessage: record("sendMessage", Promise.resolve({})),
    submitMove: record("submitMove", Promise.resolve({})),
    subscribeToGameUpdates: record("subscribeToGameUpdates", () => record("unsubscribe")),
    subscribeToMessages: record("subscribeToMessages", () => record("unsubscribeChat")),
    ...overrides,
  };
  return { mp, calls };
}

/**
 * Carga game-online.js con un DOM mínimo. `ids` decide qué elementos existen.
 */
function load({
  multiplayer,
  ids = ["online-panel", "online-lobby", "online-game", "online-game-code", "online-messages"],
  readyState = "complete",
  user = { id: 7 },
  windowExtras = {},
} = {}) {
  const elements = Object.fromEntries(ids.map((id) => [id, makeElement()]));
  const listeners = {};
  const alerts = [];
  global.document = {
    readyState,
    getElementById: (id) => elements[id] ?? null,
    createElement,
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
  };
  global.localStorage = { getItem: () => (user ? JSON.stringify(user) : null) };
  global.alert = (msg) => alerts.push(msg);
  global.window = { multiplayer, ...windowExtras };
  delete require.cache[require.resolve(MODULE_PATH)];
  require(MODULE_PATH);
  return { win: global.window, elements, listeners, alerts };
}

test.beforeEach(() => {
  test.mock.method(console, "warn", () => {});
  test.mock.method(console, "error", () => {});
});

test.afterEach(() => {
  test.mock.restoreAll();
});

test("initOnlineMode falla sin multiplayer.js", () => {
  const { win } = load({ ids: [] });
  assert.strictEqual(win.initOnlineMode(), false);
});

test("initOnlineMode avisa si Supabase no está disponible", () => {
  const { mp } = makeMultiplayer({ initSupabase: () => false });
  const { win } = load({ multiplayer: mp, ids: [], user: null });
  assert.strictEqual(win.initOnlineMode(), true);
});

test("se autoinicializa al cargar si hay panel online", () => {
  const { mp, calls } = makeMultiplayer();
  load({ multiplayer: mp });
  assert.strictEqual(calls.initSupabase.length, 1);
});

test("espera a DOMContentLoaded si el documento está cargando", () => {
  const { mp, calls } = makeMultiplayer();
  const { listeners } = load({ multiplayer: mp, readyState: "loading" });
  assert.strictEqual(calls.initSupabase, undefined);
  listeners.DOMContentLoaded();
  assert.strictEqual(calls.initSupabase.length, 1);

  const other = makeMultiplayer();
  const loaded = load({ multiplayer: other.mp, readyState: "loading", ids: [] });
  loaded.listeners.DOMContentLoaded();
  assert.strictEqual(other.calls.initSupabase, undefined);
});

test("createOnlineGame crea la partida, muestra la UI y se suscribe", async () => {
  const { mp, calls } = makeMultiplayer();
  const { win, elements } = load({ multiplayer: mp, windowExtras: { getState: () => ({ cells: [] }) } });
  const result = await win.createOnlineGame("tic-tac-toe");
  await flush();

  assert.deepStrictEqual(result, { gameId: "g1" });
  assert.deepStrictEqual(calls.createGame[0], ["TIC_TAC_TOE", '{"cells":[]}']);
  assert.strictEqual(elements["online-panel"].hidden, false);
  assert.strictEqual(elements["online-lobby"].style.display, "none");
  assert.strictEqual(elements["online-game"].style.display, "flex");
  assert.strictEqual(elements["online-game-code"].textContent, "g1");
  assert.strictEqual(elements["online-messages"].children.length, 1);
  assert.match(elements["online-messages"].children[0].innerHTML, /ana/);
  assert.strictEqual(calls.subscribeToGameUpdates[0][0], "g1");
});

test("createOnlineGame sin estado inicial no crea nada", async () => {
  const { mp, calls } = makeMultiplayer();
  mp.currentGameId = "existing";
  const { win } = load({ multiplayer: mp });
  assert.strictEqual(await win.createOnlineGame("tic-tac-toe"), null);
  assert.strictEqual(calls.createGame, undefined);
});

test("createOnlineGame devuelve null si el servidor no responde partida", async () => {
  const { mp } = makeMultiplayer({ createGame: async () => null });
  const { win } = load({ multiplayer: mp, windowExtras: { getState: () => ({}) } });
  assert.strictEqual(await win.createOnlineGame("connect-four"), null);
});

test("createOnlineGame avisa del error", async () => {
  const { mp } = makeMultiplayer({ createGame: async () => { throw new Error("sin sesión"); } });
  const { win, alerts } = load({ multiplayer: mp, windowExtras: { getState: () => ({}) } });
  assert.strictEqual(await win.createOnlineGame("tic-tac-toe"), null);
  assert.deepStrictEqual(alerts, ["sin sesión"]);
});

test("joinOnlineGame se une, pinta el estado y recibe actualizaciones", async () => {
  const rendered = [];
  const { mp, calls } = makeMultiplayer();
  const { win } = load({
    multiplayer: mp,
    windowExtras: { renderTicTacToe: (state) => rendered.push(state) },
  });
  const result = await win.joinOnlineGame("g9");
  assert.deepStrictEqual(result, { gameType: "tic-tac-toe" });
  assert.deepStrictEqual(rendered, [{ cells: [] }]);

  const onUpdate = calls.subscribeToGameUpdates[0][1];
  onUpdate({ boardState: { cells: ["X"] } });
  onUpdate({});
  assert.strictEqual(rendered.length, 2);
});

test("joinOnlineGame sin estado inicial no pinta", async () => {
  const rendered = [];
  const { mp } = makeMultiplayer({ getGame: async () => null });
  const { win } = load({ multiplayer: mp, windowExtras: { renderTicTacToe: (s) => rendered.push(s) } });
  await win.joinOnlineGame("g9");
  assert.strictEqual(rendered.length, 0);
});

test("joinOnlineGame devuelve null si no se pudo unir o hay error", async () => {
  let { mp } = makeMultiplayer({ joinGame: async () => null });
  let loaded = load({ multiplayer: mp });
  assert.strictEqual(await loaded.win.joinOnlineGame("g9"), null);

  ({ mp } = makeMultiplayer({ joinGame: async () => { throw new Error("llena"); } }));
  loaded = load({ multiplayer: mp });
  assert.strictEqual(await loaded.win.joinOnlineGame("g9"), null);
  assert.deepStrictEqual(loaded.alerts, ["llena"]);
});

test("los mensajes nuevos se añaden al chat y se escapan", async () => {
  const { mp, calls } = makeMultiplayer();
  const { win, elements } = load({ multiplayer: mp, windowExtras: { getState: () => ({}) } });
  await win.createOnlineGame("tic-tac-toe");
  await flush();

  const onMessage = calls.subscribeToMessages[0][1];
  onMessage({ message: "<b>x</b>", createdAt: 0 });
  onMessage(null);
  const messages = elements["online-messages"];
  assert.strictEqual(messages.children.length, 2);
  assert.match(messages.children[1].innerHTML, /Usuario/);
  assert.match(messages.children[1].innerHTML, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.strictEqual(messages.scrollTop, 120);
});

test("loadChatHistory no hace nada sin partida y registra errores", async () => {
  const { mp } = makeMultiplayer({ getMessages: async () => { throw new Error("red"); } });
  const { win } = load({ multiplayer: mp, windowExtras: { getState: () => ({}) } });
  await win.loadChatHistory();
  await win.createOnlineGame("tic-tac-toe");
  await flush();
  assert.strictEqual(console.error.mock.calls.length, 1);
});

test("sin contenedor de mensajes el chat se ignora", async () => {
  const { mp, calls } = makeMultiplayer();
  const { win } = load({ multiplayer: mp, ids: [], windowExtras: { getState: () => ({}) } });
  await win.createOnlineGame("tic-tac-toe");
  calls.subscribeToMessages[0][1]({ message: "hola", createdAt: 0 });
  assert.strictEqual(calls.getMessages, undefined);
});

test("sendChatMessage envía solo texto con partida activa", async () => {
  const { mp, calls } = makeMultiplayer();
  const { win } = load({ multiplayer: mp, windowExtras: { getState: () => ({}) } });
  await win.sendChatMessage("hola");
  assert.strictEqual(calls.sendMessage, undefined);

  await win.createOnlineGame("tic-tac-toe");
  await win.sendChatMessage("   ");
  await win.sendChatMessage("hola");
  assert.deepStrictEqual(calls.sendMessage, [["g1", "hola"]]);
});

test("sendChatMessage registra errores", async () => {
  const { mp } = makeMultiplayer({ sendMessage: async () => { throw new Error("x"); } });
  const { win } = load({ multiplayer: mp, windowExtras: { getState: () => ({}) } });
  await win.createOnlineGame("tic-tac-toe");
  await win.sendChatMessage("hola");
  assert.ok(console.error.mock.calls.length >= 1);
});

test("submitOnlineMove envía el estado actual", async () => {
  const { mp, calls } = makeMultiplayer();
  const state = { cells: ["X"] };
  const { win } = load({ multiplayer: mp, windowExtras: { getState: () => state } });
  await win.submitOnlineMove();
  assert.strictEqual(calls.submitMove, undefined);

  await win.createOnlineGame("tic-tac-toe");
  await win.submitOnlineMove();
  assert.deepStrictEqual(calls.submitMove[0], ["g1", 7, { boardState: state }]);
});

test("submitOnlineMove sin estado o con error no rompe", async () => {
  let currentState = {};
  const { mp } = makeMultiplayer({ submitMove: async () => { throw new Error("no es tu turno"); } });
  const { win, alerts } = load({ multiplayer: mp, windowExtras: { getState: () => currentState } });
  await win.createOnlineGame("tic-tac-toe");
  await win.submitOnlineMove();
  assert.deepStrictEqual(alerts, ["no es tu turno"]);

  currentState = null;
  await win.submitOnlineMove();
  assert.strictEqual(alerts.length, 1);
});

test("leaveOnlineGame cancela suscripciones y reinicia el estado", async () => {
  const { mp, calls } = makeMultiplayer();
  const { win } = load({ multiplayer: mp, windowExtras: { getState: () => ({}) } });
  win.leaveOnlineGame(); // sin partida: no hace nada

  await win.createOnlineGame("tic-tac-toe");
  win.leaveOnlineGame();
  assert.strictEqual(calls.unsubscribe.length, 1);
  assert.strictEqual(calls.unsubscribeChat.length, 1);

  await win.sendChatMessage("hola");
  assert.strictEqual(calls.sendMessage, undefined);
});

test("leaveOnlineGame tolera suscripciones no cancelables", async () => {
  const { mp } = makeMultiplayer({
    subscribeToGameUpdates: () => null,
    subscribeToMessages: () => null,
  });
  const { win } = load({ multiplayer: mp, windowExtras: { getState: () => ({}) } });
  await win.createOnlineGame("tic-tac-toe");
  assert.doesNotThrow(() => win.leaveOnlineGame());
});

test("renderGameFromState usa el render del juego activo", async () => {
  const rendered = [];
  const { mp } = makeMultiplayer({ joinGame: async () => ({ gameType: "connect-four" }) });
  const { win } = load({
    multiplayer: mp,
    windowExtras: { renderConnectFour: (s) => rendered.push(s) },
  });
  win.renderGameFromState({ a: 1 }); // sin tipo de juego todavía
  await win.joinOnlineGame("g1");
  win.renderGameFromState({ b: 2 });
  assert.deepStrictEqual(rendered, [{ cells: [] }, { b: 2 }]);
});

test("showOnlineGameUI tolera páginas sin panel", () => {
  const { mp } = makeMultiplayer();
  const { win } = load({ multiplayer: mp, ids: [] });
  assert.doesNotThrow(() => win.showOnlineGameUI());

  const loaded = load({ multiplayer: mp, ids: ["online-game-code"] });
  loaded.win.showOnlineGameUI();
  assert.strictEqual(loaded.elements["online-game-code"].textContent, "-");
});
