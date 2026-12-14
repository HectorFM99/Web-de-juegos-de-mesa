const test = require("node:test");
const assert = require("node:assert");

const MODULE_PATH = "../js/multiplayer.js";

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function jsonResponse(data, ok = true) {
  return { ok, json: async () => data };
}

function makeChannel(store) {
  const channel = {
    on(event, filter, handler) {
      store.on = { event, filter, handler };
      return channel;
    },
    subscribe(statusHandler) {
      store.statusHandler = statusHandler;
      return channel;
    },
  };
  return channel;
}

function makeSupabase() {
  const store = { channels: {}, removed: [] };
  const client = {
    channel(name) {
      store.channels[name] = {};
      return makeChannel(store.channels[name]);
    },
    removeChannel(channel) {
      store.removed.push(channel);
    },
  };
  return { store, factory: { createClient: () => client } };
}

/**
 * Carga multiplayer.js con dobles de window, localStorage, fetch y alert.
 * `responses` es una lista de respuestas que fetch devuelve en orden.
 */
function load({ token = "tok", windowExtras = {}, responses = [] } = {}) {
  const calls = { fetch: [], alerts: [] };
  const queue = [...responses];
  global.window = { location: { hostname: "localhost" }, ...windowExtras };
  global.localStorage = {
    getItem: (key) => (key === "sobremesa_token" ? token : null),
  };
  global.fetch = async (url, options) => {
    calls.fetch.push({ url, options });
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (next instanceof Error) throw next;
    return next ?? jsonResponse({});
  };
  global.alert = (msg) => calls.alerts.push(msg);
  delete require.cache[require.resolve(MODULE_PATH)];
  require(MODULE_PATH);
  return { mp: global.window.multiplayer, calls };
}

test.beforeEach(() => {
  test.mock.method(console, "log", () => {});
  test.mock.method(console, "warn", () => {});
  test.mock.method(console, "error", () => {});
});

test.afterEach(() => {
  test.mock.restoreAll();
});

test("getApiBase resuelve local, producción y override", () => {
  load();
  assert.strictEqual(global.window.getApiBase(), "http://localhost:3000");

  load({ windowExtras: { location: { hostname: "sobremesa.app" } } });
  assert.strictEqual(global.window.getApiBase(), "https://web-de-juegos-de-mesa.onrender.com");

  load({ windowExtras: { location: undefined } });
  assert.strictEqual(global.window.getApiBase(), "http://localhost:3000");

  load({ windowExtras: { SOBREMESA_API_URL: "https://api.test" } });
  assert.strictEqual(global.window.getApiBase(), "https://api.test");

  const custom = () => "https://custom";
  load({ windowExtras: { getApiBase: custom } });
  assert.strictEqual(global.window.getApiBase, custom);
});

test("initSupabase devuelve false sin cliente y true con cliente", () => {
  const { mp } = load();
  assert.strictEqual(mp.initSupabase(), false);

  const { factory } = makeSupabase();
  const loaded = load({ windowExtras: { supabase: factory } });
  assert.strictEqual(loaded.mp.initSupabase(), true);
});

test("createGame exige sesión", async () => {
  const { mp, calls } = load({ token: null });
  assert.strictEqual(await mp.createGame("TIC_TAC_TOE", {}), null);
  assert.strictEqual(calls.alerts.length, 1);
  assert.strictEqual(calls.fetch.length, 0);
});

test("createGame envía el tablero y guarda el id", async () => {
  const { mp, calls } = load({ responses: [jsonResponse({ gameId: "g1" })] });
  const data = await mp.createGame("TIC_TAC_TOE", { cells: [] });
  assert.deepStrictEqual(data, { gameId: "g1" });
  assert.strictEqual(mp.currentGameId, "g1");
  assert.strictEqual(calls.fetch[0].url, "http://localhost:3000/games");
  assert.strictEqual(calls.fetch[0].options.headers.Authorization, "Bearer tok");
  assert.deepStrictEqual(JSON.parse(calls.fetch[0].options.body), {
    gameType: "TIC_TAC_TOE",
    boardState: '{"cells":[]}',
  });

  await mp.createGame("TIC_TAC_TOE", '{"a":1}');
  assert.strictEqual(JSON.parse(calls.fetch[1].options.body).boardState, '{"a":1}');
});

test("createGame lanza el error del servidor o uno por defecto", async () => {
  let loaded = load({ responses: [jsonResponse({ message: "malo" }, false)] });
  await assert.rejects(loaded.mp.createGame("X", "{}"), /malo/);
  loaded = load({ responses: [jsonResponse({}, false)] });
  await assert.rejects(loaded.mp.createGame("X", "{}"), /Error creando la partida/);
});

test("joinGame exige sesión, une y propaga errores", async () => {
  let loaded = load({ token: null });
  assert.strictEqual(await loaded.mp.joinGame("g1"), null);
  assert.strictEqual(loaded.calls.alerts.length, 1);

  loaded = load({ responses: [jsonResponse({ status: "PLAYING" })] });
  assert.deepStrictEqual(await loaded.mp.joinGame("g2"), { status: "PLAYING" });
  assert.strictEqual(loaded.mp.currentGameId, "g2");
  assert.strictEqual(loaded.calls.fetch[0].url, "http://localhost:3000/games/g2/join");

  loaded = load({ responses: [jsonResponse({ message: "llena" }, false)] });
  await assert.rejects(loaded.mp.joinGame("g3"), /llena/);
  loaded = load({ responses: [jsonResponse({}, false)] });
  await assert.rejects(loaded.mp.joinGame("g3"), /Error uniéndose/);
});

test("getGame y getActiveGames devuelven datos o valores vacíos", async () => {
  let loaded = load({ token: null });
  assert.strictEqual(await loaded.mp.getGame("g1"), null);
  assert.deepStrictEqual(await loaded.mp.getActiveGames(), []);

  loaded = load({ responses: [jsonResponse({ gameId: "g1" })] });
  assert.deepStrictEqual(await loaded.mp.getGame("g1"), { gameId: "g1" });
  assert.deepStrictEqual(await loaded.mp.getActiveGames(), { gameId: "g1" });

  loaded = load({ responses: [jsonResponse({}, false)] });
  assert.strictEqual(await loaded.mp.getGame("g1"), null);
  assert.deepStrictEqual(await loaded.mp.getActiveGames(), []);
});

test("submitMove exige sesión, envía la jugada y propaga errores", async () => {
  let loaded = load({ token: null });
  assert.strictEqual(await loaded.mp.submitMove("g1", 1, {}), null);

  loaded = load({ responses: [jsonResponse({ ok: 1 })] });
  assert.deepStrictEqual(await loaded.mp.submitMove("g1", 1, { boardState: 1 }), { ok: 1 });
  assert.deepStrictEqual(JSON.parse(loaded.calls.fetch[0].options.body), {
    gameId: "g1",
    playerId: 1,
    moveData: '{"boardState":1}',
  });
  await loaded.mp.submitMove("g1", 1, "raw");
  assert.strictEqual(JSON.parse(loaded.calls.fetch[1].options.body).moveData, "raw");

  loaded = load({ responses: [jsonResponse({ message: "turno" }, false)] });
  await assert.rejects(loaded.mp.submitMove("g1", 1, "x"), /turno/);
  loaded = load({ responses: [jsonResponse({}, false)] });
  await assert.rejects(loaded.mp.submitMove("g1", 1, "x"), /Error enviando jugada/);
});

test("sendMessage y getMessages", async () => {
  let loaded = load({ token: null });
  assert.strictEqual(await loaded.mp.sendMessage("g1", "hola"), null);
  assert.deepStrictEqual(await loaded.mp.getMessages("g1"), []);

  loaded = load({ responses: [jsonResponse({ id: 1 })] });
  assert.deepStrictEqual(await loaded.mp.sendMessage("g1", "hola"), { id: 1 });
  assert.strictEqual(loaded.calls.fetch[0].url, "http://localhost:3000/games/g1/messages");
  assert.deepStrictEqual(await loaded.mp.getMessages("g1"), { id: 1 });

  loaded = load({ responses: [jsonResponse({ message: "no" }, false)] });
  await assert.rejects(loaded.mp.sendMessage("g1", "x"), /no/);
  assert.deepStrictEqual(await loaded.mp.getMessages("g1"), []);
  loaded = load({ responses: [jsonResponse({}, false)] });
  await assert.rejects(loaded.mp.sendMessage("g1", "x"), /Error enviando mensaje/);
});

test("subscribeToGameUpdates usa Realtime y limpia el canal", () => {
  const { store, factory } = makeSupabase();
  const { mp } = load({ windowExtras: { supabase: factory } });
  mp.initSupabase();

  const received = [];
  const unsubscribe = mp.subscribeToGameUpdates("g1", (game) => received.push(game));
  const channel = store.channels["game-g1"];
  assert.strictEqual(channel.on.filter.filter, "id=eq.g1");

  channel.on.handler({ new: { id: "g1" } });
  channel.on.handler({ record: { id: "g1", r: true } });
  assert.deepStrictEqual(received, [{ id: "g1" }, { id: "g1", r: true }]);

  channel.statusHandler("SUBSCRIBED");
  assert.strictEqual(typeof unsubscribe, "function");
  unsubscribe();
  unsubscribe();
  assert.strictEqual(store.removed.length, 1);
});

test("subscribeToMessages usa Realtime y limpia el canal", () => {
  const { store, factory } = makeSupabase();
  const { mp } = load({ windowExtras: { supabase: factory } });
  mp.initSupabase();

  const received = [];
  const unsubscribe = mp.subscribeToMessages("g1", (msg) => received.push(msg));
  const channel = store.channels["messages-g1"];
  assert.strictEqual(channel.on.filter.filter, "gameId=eq.g1");
  channel.on.handler({ new: { id: 1 } });
  channel.on.handler({ record: { id: 2 } });
  assert.deepStrictEqual(received, [{ id: 1 }, { id: 2 }]);

  channel.statusHandler("SUBSCRIBED");
  unsubscribe();
  unsubscribe();
  assert.strictEqual(store.removed.length, 1);
});

test("los errores de canal caen a polling", async () => {
  const { store, factory } = makeSupabase();
  const { mp, calls } = load({
    windowExtras: { supabase: factory },
    responses: [jsonResponse([])],
  });
  mp.initSupabase();
  mp.subscribeToGameUpdates("g1", () => {});
  mp.subscribeToMessages("g1", () => {});
  store.channels["game-g1"].statusHandler("CHANNEL_ERROR");
  store.channels["messages-g1"].statusHandler("CHANNEL_ERROR");
  await flush();
  assert.strictEqual(calls.fetch.length, 2);
});

test("si Realtime lanza al conectar, se usa polling", async () => {
  const broken = { createClient: () => ({ channel: () => { throw new Error("ws"); } }) };
  const { mp, calls } = load({ windowExtras: { supabase: broken }, responses: [jsonResponse([])] });
  mp.initSupabase();
  assert.strictEqual(typeof mp.subscribeToGameUpdates("g1", () => {}), "function");
  assert.strictEqual(typeof mp.subscribeToMessages("g1", () => {}), "function");
  await flush();
  assert.strictEqual(calls.fetch.length, 2);
});

test("polling de partida: notifica cambios nuevos y se reprograma", async () => {
  const timers = [];
  test.mock.method(global, "setTimeout", (fn, ms) => timers.push({ fn, ms }));
  const { mp } = load({
    responses: [
      jsonResponse({ updatedAt: 5 }),
      jsonResponse({ updatedAt: 5 }),
      new Error("red"),
    ],
  });
  mp.currentGameId = "g1";
  const received = [];
  const unsubscribe = mp.subscribeToGameUpdates("g1", (g) => received.push(g));
  await flush();
  assert.deepStrictEqual(received, [{ updatedAt: 5 }]);
  assert.strictEqual(timers[0].ms, 2000);

  await timers[0].fn(); // mismo updatedAt: no notifica
  await timers[1].fn(); // error de red: se registra y sigue
  assert.strictEqual(received.length, 1);
  assert.strictEqual(timers.length, 3);

  unsubscribe();
  assert.strictEqual(mp.currentGameId, null);
});

test("polling de mensajes: notifica solo mensajes nuevos", async () => {
  const timers = [];
  test.mock.method(global, "setTimeout", (fn, ms) => timers.push({ fn, ms }));
  const { mp } = load({
    responses: [
      jsonResponse([{ id: 1 }, { id: 2 }]),
      jsonResponse([{ id: 1 }, { id: 2 }]),
      jsonResponse([]),
      new Error("red"),
    ],
  });
  mp.currentGameId = "g1";
  const received = [];
  const unsubscribe = mp.subscribeToMessages("g1", (m) => received.push(m));
  await flush();
  assert.deepStrictEqual(received, [{ id: 2 }]);
  assert.strictEqual(timers[0].ms, 3000);

  await timers[0].fn();
  await timers[1].fn();
  await timers[2].fn();
  assert.strictEqual(received.length, 1);

  unsubscribe();
  assert.strictEqual(mp.currentGameId, null);
});

test("leaveGame elimina los canales activos", () => {
  const { store, factory } = makeSupabase();
  const { mp } = load({ windowExtras: { supabase: factory } });
  mp.leaveGame(); // sin canales: no hace nada
  mp.initSupabase();
  mp.currentGameId = "g1";
  mp.subscribeToGameUpdates("g1", () => {});
  mp.subscribeToMessages("g1", () => {});
  mp.leaveGame();
  assert.strictEqual(store.removed.length, 2);
  assert.strictEqual(mp.currentGameId, null);
});
