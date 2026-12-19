const test = require("node:test");
const assert = require("node:assert");

const MODULE_PATH = "../js/multiplayer.js";
const GAME_ID = "11111111-1111-4111-8111-111111111111";

function sleep(ms = 5) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function response(data, { ok = true, status = 200, invalidJson = false } = {}) {
  return {
    ok,
    status,
    json: async () => {
      if (invalidJson) throw new SyntaxError("Unexpected token");
      return data;
    },
  };
}

/** Supabase falso: guarda los canales creados, los avisos enviados y los eliminados. */
function makeSupabase({ throwOnChannel = false, sendRejects = false } = {}) {
  const store = { channels: [], sent: [], removed: [], options: [] };
  const client = {
    channel(name, options) {
      if (throwOnChannel) throw new Error("sin realtime");
      const channel = {
        name,
        on(type, filter, handler) {
          Object.assign(channel, { type, filter, handler });
          return channel;
        },
        subscribe(statusHandler) {
          channel.statusHandler = statusHandler;
          return channel;
        },
        send(message) {
          store.sent.push(message);
          return sendRejects ? Promise.reject(new Error("caído")) : Promise.resolve("ok");
        },
      };
      store.channels.push(channel);
      store.options.push(options);
      return channel;
    },
    removeChannel(channel) {
      store.removed.push(channel);
    },
  };
  const createdWith = [];
  return {
    store,
    createdWith,
    factory: {
      createClient: (...args) => {
        createdWith.push(args);
        return client;
      },
    },
  };
}

/**
 * Carga multiplayer.js con un entorno nuevo. `routes` responde a cada
 * "MÉTODO /ruta" (valor o función que devuelve la respuesta).
 */
function load({ token = "tok", apiUrl = "https://api.test", supabase, routes = {}, windowExtras = {} } = {}) {
  const fetchCalls = [];
  global.localStorage = { getItem: (key) => (key === "sobremesa_token" ? token : null) };
  global.window = { SOBREMESA_API_URL: apiUrl, supabase, ...windowExtras };
  global.fetch = async (url, init) => {
    fetchCalls.push({ url, ...init });
    const path = url.replace(apiUrl || "http://localhost:3000", "");
    const route = routes[`${init.method} ${path}`];
    const value = typeof route === "function" ? route() : route;
    return value ?? response({});
  };
  // multiplayer.js usa el cliente compartido de js/api.js (window.sobremesaApi).
  delete require.cache[require.resolve("../js/api.js")];
  require("../js/api.js");
  delete require.cache[require.resolve(MODULE_PATH)];
  const mp = require(MODULE_PATH);
  return { mp, fetchCalls };
}

test.beforeEach(() => {
  test.mock.method(console, "warn", () => {});
  test.mock.method(console, "error", () => {});
});

test.afterEach(() => {
  test.mock.restoreAll();
  delete global.fetch;
});

test("se expone en window.multiplayer", () => {
  const { mp } = load();
  assert.strictEqual(global.window.multiplayer, mp);
});

test("apiRequest exige sesión iniciada", async () => {
  const { mp, fetchCalls } = load({ token: null });
  await assert.rejects(mp.getGame(GAME_ID), { message: "Debes iniciar sesión", status: 401 });
  assert.strictEqual(fetchCalls.length, 0);
});

test("apiRequest envía el token y solo pone JSON cuando hay cuerpo", async () => {
  const { mp, fetchCalls } = load({ routes: { [`GET /games/${GAME_ID}`]: response({ gameId: GAME_ID }) } });
  assert.deepStrictEqual(await mp.getGame(GAME_ID), { gameId: GAME_ID });
  assert.deepStrictEqual(fetchCalls[0], {
    url: `https://api.test/games/${GAME_ID}`,
    method: "GET",
    headers: { Authorization: "Bearer tok" },
    body: undefined,
  });

  await mp.createGame("TIC_TAC_TOE");
  assert.deepStrictEqual(fetchCalls[1], {
    url: "https://api.test/games",
    method: "POST",
    headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
    body: JSON.stringify({ gameType: "TIC_TAC_TOE" }),
  });
});

test("apiRequest usa localhost:3000 si config.js no definió la API", async () => {
  const { mp, fetchCalls } = load({ apiUrl: null });
  await mp.getActiveGames();
  assert.strictEqual(fetchCalls[0].url, "http://localhost:3000/games");
});

test("apiRequest convierte los errores del servidor en Error legible", async () => {
  const { mp } = load({
    routes: {
      "POST /games": response({ message: ["gameType inválido", "otro"] }, { ok: false, status: 400 }),
      "POST /games/move": response({ message: "No es tu turno" }, { ok: false, status: 400 }),
      "GET /games": response(null, { ok: false, status: 502, invalidJson: true }),
    },
  });
  await assert.rejects(mp.createGame("X"), { message: "gameType inválido. otro", status: 400 });
  await assert.rejects(mp.submitMove(GAME_ID, 1), { message: "No es tu turno" });
  await assert.rejects(mp.getActiveGames(), { message: "Error 502 del servidor", status: 502 });
});

test("cada operación llama a su endpoint", async () => {
  const { mp, fetchCalls } = load();
  await mp.joinGame(GAME_ID);
  await mp.submitMove(GAME_ID, 4);
  await mp.submitMove(GAME_ID, 33, 40);
  await mp.submitMove(GAME_ID, 0, 8, "n");
  await mp.resignGame(GAME_ID);
  await mp.sendMessage(GAME_ID, "hola");
  await mp.getMessages(GAME_ID);
  await mp.getGame(GAME_ID, { final: true });
  await mp.getStats();
  await mp.findMatch("CONNECT_FOUR");
  await mp.findMatch("CONNECT_FOUR", GAME_ID);
  assert.deepStrictEqual(
    fetchCalls.map((c) => [c.method, c.url.replace("https://api.test", ""), c.body]),
    [
      ["POST", `/games/${GAME_ID}/join`, undefined],
      ["POST", "/games/move", JSON.stringify({ gameId: GAME_ID, position: 4 })],
      ["POST", "/games/move", JSON.stringify({ gameId: GAME_ID, position: 33, from: 40 })],
      ["POST", "/games/move", JSON.stringify({ gameId: GAME_ID, position: 0, from: 8, promotion: "n" })],
      ["PATCH", `/games/${GAME_ID}/resign`, undefined],
      ["POST", `/games/${GAME_ID}/messages`, JSON.stringify({ message: "hola" })],
      ["GET", `/games/${GAME_ID}/messages`, undefined],
      ["GET", `/games/${GAME_ID}?final=1`, undefined],
      ["GET", "/games/stats", undefined],
      ["POST", "/games/matchmaking", JSON.stringify({ gameType: "CONNECT_FOUR" })],
      ["POST", "/games/matchmaking", JSON.stringify({ gameType: "CONNECT_FOUR", waitingGameId: GAME_ID })],
    ],
  );
});

test("startPolling avisa solo cuando cambian la partida o el chat", async () => {
  let updatedAt = "t1";
  let messages = [];
  const { mp } = load({
    routes: {
      [`GET /games/${GAME_ID}?final=1`]: () => response({ updatedAt }),
      [`GET /games/${GAME_ID}/messages`]: () => response(messages),
    },
  });
  const changes = [];
  const stop = mp.startPolling(GAME_ID, (kind) => changes.push(kind), 1);
  await sleep(10);
  assert.deepStrictEqual(changes, [], "la primera lectura solo fija la referencia");

  updatedAt = "t2";
  await sleep(10);
  assert.deepStrictEqual(changes, ["game"]);

  messages = [{ id: 3 }];
  await sleep(10);
  assert.deepStrictEqual(changes, ["game", "chat"]);

  stop();
  updatedAt = "t3";
  await sleep(10);
  assert.deepStrictEqual(changes, ["game", "chat"]);
});

test("startPolling sigue intentándolo si el servidor falla", async () => {
  let fail = true;
  const { mp, fetchCalls } = load({
    routes: {
      [`GET /games/${GAME_ID}?final=1`]: () => (fail ? response({ message: "caído" }, { ok: false, status: 500 }) : response({ updatedAt: "a" })),
      [`GET /games/${GAME_ID}/messages`]: () => response([]),
    },
  });
  const stop = mp.startPolling(GAME_ID, () => {}, 1);
  await sleep(10);
  assert.ok(console.error.mock.calls.length > 0);
  fail = false;
  const before = fetchCalls.length;
  await sleep(10);
  stop();
  assert.ok(fetchCalls.length > before);
});

test("startPolling no avisa si se paró mientras esperaba la respuesta", async () => {
  let release;
  const { mp } = load({
    routes: {
      [`GET /games/${GAME_ID}?final=1`]: () => new Promise((resolve) => (release = () => resolve(response({ updatedAt: "x" })))),
      [`GET /games/${GAME_ID}/messages`]: () => response([]),
    },
  });
  const changes = [];
  const stop = mp.startPolling(GAME_ID, (kind) => changes.push(kind), 1);
  await sleep(1);
  stop();
  release();
  await sleep(5);
  assert.deepStrictEqual(changes, []);
});

test("subscribe sin Supabase usa polling", async () => {
  const { mp, fetchCalls } = load();
  const sub = mp.subscribe(GAME_ID, () => {}, { intervalMs: 1 });
  assert.strictEqual(sub.realtime, false);
  sub.notify("game"); // sin canal: no hace nada
  await sleep(5);
  sub.stop();
  assert.ok(fetchCalls.length >= 2);
});

test("subscribe usa un canal Broadcast por partida", async () => {
  const supa = makeSupabase();
  const { mp, fetchCalls } = load({ supabase: supa.factory });
  const changes = [];
  const sub = mp.subscribe(GAME_ID, (kind) => changes.push(kind));

  assert.strictEqual(sub.realtime, true);
  const [channel] = supa.store.channels;
  assert.strictEqual(channel.name, `game:${GAME_ID}`);
  assert.deepStrictEqual(supa.store.options[0], { config: { broadcast: { self: false } } });
  assert.deepStrictEqual([channel.type, channel.filter], ["broadcast", { event: "update" }]);
  assert.strictEqual(supa.createdWith[0][0], "https://xxeeoephfrtdzuxckbto.supabase.co");

  channel.handler({ payload: { kind: "chat" } });
  channel.handler({});
  assert.deepStrictEqual(changes, ["chat", "game"]);

  sub.notify("game");
  assert.deepStrictEqual(supa.store.sent, [{ type: "broadcast", event: "update", payload: { kind: "game" } }]);

  channel.statusHandler("SUBSCRIBED");
  assert.strictEqual(fetchCalls.length, 0, "con Realtime no se consulta al servidor");

  sub.stop();
  assert.deepStrictEqual(supa.store.removed, [channel]);
  sub.notify("game");
  assert.strictEqual(supa.store.sent.length, 1);

  // El cliente de Supabase se crea una sola vez.
  mp.subscribe(GAME_ID, () => {}).stop();
  assert.strictEqual(supa.createdWith.length, 1);
});

test("subscribe permite configurar Supabase desde window", () => {
  const supa = makeSupabase();
  const { mp } = load({
    supabase: supa.factory,
    windowExtras: { SOBREMESA_SUPABASE_URL: "https://otro.supabase.co", SOBREMESA_SUPABASE_PUBLISHABLE_KEY: "k" },
  });
  mp.subscribe(GAME_ID, () => {}).stop();
  assert.deepStrictEqual(supa.createdWith[0], ["https://otro.supabase.co", "k"]);
});

test("subscribe pasa a polling si el canal falla", async () => {
  const supa = makeSupabase();
  const { mp, fetchCalls } = load({ supabase: supa.factory });
  const sub = mp.subscribe(GAME_ID, () => {}, { intervalMs: 1 });
  const [channel] = supa.store.channels;
  channel.statusHandler("CHANNEL_ERROR");
  channel.statusHandler("TIMED_OUT"); // no arranca un segundo polling
  assert.strictEqual(sub.realtime, false);
  await sleep(5);
  sub.stop();
  const afterStop = fetchCalls.length;
  assert.ok(afterStop >= 2);
  await sleep(5);
  assert.strictEqual(fetchCalls.length, afterStop);
});

test("subscribe pasa a polling si no se puede crear el canal", async () => {
  const supa = makeSupabase({ throwOnChannel: true });
  const { mp, fetchCalls } = load({ supabase: supa.factory });
  const sub = mp.subscribe(GAME_ID, () => {}, { intervalMs: 1 });
  await sleep(5);
  sub.stop();
  assert.ok(fetchCalls.length >= 2);
  assert.deepStrictEqual(supa.store.removed, []);
});

test("notify registra el error si el aviso no se puede enviar", async () => {
  const supa = makeSupabase({ sendRejects: true });
  const { mp } = load({ supabase: supa.factory });
  const sub = mp.subscribe(GAME_ID, () => {});
  sub.notify("chat");
  await sleep(1);
  assert.match(console.error.mock.calls.at(-1).arguments[0], /aviso por Realtime/);
  sub.stop();
});
