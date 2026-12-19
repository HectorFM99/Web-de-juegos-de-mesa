const test = require("node:test");
const assert = require("node:assert");

const MODULE_PATH = "../js/game-online.js";
const GAME_ID = "11111111-1111-4111-8111-111111111111";
const IDS = [
  "online-toggle",
  "online-panel",
  "online-lobby",
  "online-search",
  "online-searching",
  "online-cancel-search",
  "online-create",
  "online-join-form",
  "online-game-id",
  "online-error",
  "online-game",
  "online-game-code",
  "online-copy",
  "online-leave",
  "online-players",
  "online-messages",
  "online-chat-form",
  "online-message-input",
  "reset",
];

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

/** Espera (hasta 2 s) a que se cumpla una condición que depende de temporizadores. */
async function waitFor(condition) {
  for (let i = 0; i < 400 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.ok(condition(), "la condición no se cumplió a tiempo");
}

function makeElement(tag = "div") {
  const listeners = {};
  const attributes = {};
  return {
    tagName: tag.toUpperCase(),
    hidden: false,
    disabled: false,
    className: "",
    textContent: "",
    value: "",
    children: [],
    scrollTop: 0,
    scrollHeight: 120,
    addEventListener(type, handler) {
      listeners[type] = handler;
    },
    fire(type, event = {}) {
      let prevented = false;
      listeners[type]?.({ preventDefault: () => (prevented = true), ...event });
      return prevented;
    },
    setAttribute(name, value) {
      attributes[name] = String(value);
    },
    getAttribute(name) {
      return attributes[name] ?? null;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
    },
  };
}

function playingGame(overrides = {}) {
  return {
    gameId: GAME_ID,
    status: "PLAYING",
    myIndex: 0,
    isMyTurn: true,
    boardState: { cells: new Array(9).fill(""), done: false, winner: null },
    players: { player1: { id: 7, username: "ana" }, player2: { id: 8, username: "bob" } },
    ...overrides,
  };
}

function makeMultiplayer(overrides = {}) {
  const calls = {};
  const subscription = {
    notified: [],
    stopped: 0,
    notify(kind) {
      this.notified.push(kind);
    },
    stop() {
      this.stopped++;
    },
  };
  const record = (name, impl) => (...args) => {
    calls[name] ??= [];
    calls[name].push(args);
    return impl(...args);
  };
  const mp = {
    createGame: record("createGame", async () => ({ gameId: GAME_ID })),
    joinGame: record("joinGame", async () => ({ gameId: GAME_ID })),
    getGame: record("getGame", async () => playingGame()),
    getMessages: record("getMessages", async () => [
      { id: 1, message: "hola", createdAt: 0, user: { id: 7, username: "ana" } },
      { id: 2, message: "<b>ey</b>", createdAt: 0, user: { id: 8, username: "bob" } },
    ]),
    sendMessage: record("sendMessage", async () => ({})),
    submitMove: record("submitMove", async () => ({})),
    resignGame: record("resignGame", async () => ({})),
    findMatch: record("findMatch", async () => ({ gameId: GAME_ID, matched: false, status: "WAITING" })),
    subscribe: record("subscribe", (gameId, onChange) => {
      subscription.onChange = onChange;
      return subscription;
    }),
    ...overrides,
  };
  return { mp, calls, subscription };
}

function makeBoardApi() {
  const renders = [];
  let resets = 0;
  const api = {
    renderTicTacToe: (board, options) => renders.push({ type: "tic", board, options }),
    renderConnectFour: (board, options) => renders.push({ type: "c4", board, options }),
    renderCheckersOnline: (board, options) => renders.push({ type: "checkers", board, options }),
    renderChessOnline: (board, options) => renders.push({ type: "chess", board, options }),
    reset: () => resets++,
  };
  return { api, renders, resets: () => resets };
}

/** Carga game-online.js con un DOM falso. */
function load({ mp, game = "tic-tac-toe", ids = IDS, readyState = "complete", user = { id: 7 }, boardApi, options } = {}) {
  const elements = Object.fromEntries(ids.map((id) => [id, makeElement()]));
  const domListeners = {};
  const board = boardApi ?? makeBoardApi();
  global.document = {
    readyState,
    body: { dataset: { game } },
    getElementById: (id) => elements[id] ?? null,
    createElement: makeElement,
    addEventListener: (type, fn) => {
      domListeners[type] = fn;
    },
  };
  global.localStorage = { getItem: () => (user === undefined ? "{no json" : JSON.stringify(user)) };
  global.window = { multiplayer: mp, sobremesaBoard: board.api };
  delete require.cache[require.resolve(MODULE_PATH)];
  const mod = require(MODULE_PATH);
  const controller = options ? mod.initOnline(options) : global.window.onlineGame;
  return { mod, elements, domListeners, board, controller };
}

test.beforeEach(() => {
  test.mock.method(console, "error", () => {});
});

test.afterEach(() => {
  test.mock.restoreAll();
  delete global.navigator;
});

test("statusText describe cada estado de la partida", () => {
  const { mod } = load({ mp: makeMultiplayer().mp });
  const tic = mod.ONLINE_GAMES["tic-tac-toe"];
  const c4 = mod.ONLINE_GAMES["connect-four"];
  assert.match(mod.statusText(playingGame({ status: "WAITING" }), tic), /comparte el código/);
  assert.strictEqual(mod.statusText(playingGame({ status: "WAITING", isPublic: true }), tic), "Buscando rival…");
  assert.strictEqual(mod.statusText(playingGame(), tic), "Tu turno (juegas con X)");
  assert.strictEqual(mod.statusText(playingGame({ myIndex: 1 }), c4), "Tu turno (juegas con amarillas)");
  assert.strictEqual(mod.statusText(playingGame({ isMyTurn: false }), tic), "Turno del rival…");
  const finished = (board, myIndex = 0) => playingGame({ status: "FINISHED", myIndex, boardState: board });
  assert.strictEqual(mod.statusText(finished({ done: true, winner: "X" }), tic), "¡Has ganado!");
  assert.match(mod.statusText(finished({ done: true, winner: "X" }, 1), tic), /Has perdido/);
  assert.match(mod.statusText(finished({ done: true, winner: null }), tic), /Empate/);
  assert.strictEqual(mod.statusText(finished({ done: false, winner: null }), tic), "Partida cancelada.");
  assert.strictEqual(mod.statusText(playingGame({ status: "FINISHED", boardState: undefined }), tic), "Partida cancelada.");
  const resigned = (winnerId, myIndex) =>
    playingGame({ status: "FINISHED", myIndex, winnerId, boardState: { done: false, winner: null } });
  assert.match(mod.statusText(resigned(7, 0), tic), /Has ganado! Tu rival abandonó/);
  assert.strictEqual(mod.statusText(resigned(7, 1), tic), "Has abandonado la partida.");
  assert.strictEqual(mod.statusText({ ...resigned(7, 1), players: undefined }, tic), "Has abandonado la partida.");
});

test("playersText muestra los nombres o el hueco libre", () => {
  const { mod } = load({ mp: makeMultiplayer().mp });
  assert.strictEqual(mod.playersText(playingGame()), "ana contra bob");
  assert.strictEqual(mod.playersText({ players: { player1: { username: "ana" }, player2: null } }), "ana contra esperando…");
  assert.strictEqual(mod.playersText({}), "— contra esperando…");
});

test("chatMessageElement usa textContent y marca los mensajes propios", () => {
  const { mod } = load({ mp: makeMultiplayer().mp });
  const mine = mod.chatMessageElement({ message: "<img onerror=x>", createdAt: 0, user: { id: 7, username: "<ana>" } }, 7);
  assert.strictEqual(mine.className, "chat-message is-mine");
  assert.deepStrictEqual(mine.children.map((c) => c.textContent).filter((_, i) => i !== 1), ["<ana>", "<img onerror=x>"]);
  const other = mod.chatMessageElement({ message: "hola", createdAt: 0 }, 7);
  assert.strictEqual(other.className, "chat-message");
  assert.strictEqual(other.children[0].textContent, "Jugador");
});

test("initOnline no hace nada sin panel, sin juego online o sin dependencias", () => {
  const { mp } = makeMultiplayer();
  assert.strictEqual(load({ mp, ids: [] }).controller, null);
  assert.strictEqual(load({ mp, game: "memory" }).controller, null);
  assert.strictEqual(load({ mp: undefined }).controller, null);
});

test("espera a DOMContentLoaded si el documento aún carga", () => {
  const { mp } = makeMultiplayer();
  const { domListeners } = load({ mp, readyState: "loading" });
  assert.strictEqual(global.window.onlineGame, undefined);
  domListeners.DOMContentLoaded();
  assert.ok(global.window.onlineGame);
});

test("el botón Jugar online abre y cierra el panel", () => {
  const { elements } = load({ mp: makeMultiplayer().mp });
  elements["online-panel"].hidden = true;
  elements["online-toggle"].fire("click");
  assert.strictEqual(elements["online-panel"].hidden, false);
  assert.strictEqual(elements["online-toggle"].getAttribute("aria-expanded"), "true");
  elements["online-toggle"].fire("click");
  assert.strictEqual(elements["online-panel"].hidden, true);
});

test("crear partida muestra el código, pinta el tablero y carga el chat", async () => {
  const { mp, calls } = makeMultiplayer();
  const { elements, board, controller } = load({ mp });
  elements["online-create"].fire("click");
  await flush();
  await flush();

  assert.deepStrictEqual(calls.createGame, [["TIC_TAC_TOE"]]);
  assert.strictEqual(calls.subscribe[0][0], GAME_ID);
  assert.strictEqual(controller.session.gameId, GAME_ID);
  assert.strictEqual(elements["online-game-code"].textContent, GAME_ID);
  assert.strictEqual(elements["online-lobby"].hidden, true);
  assert.strictEqual(elements["online-game"].hidden, false);
  assert.strictEqual(elements.reset.disabled, true);
  assert.strictEqual(elements["online-players"].textContent, "ana contra bob");

  const last = board.renders.at(-1);
  assert.strictEqual(last.type, "tic");
  assert.strictEqual(last.options.canPlay, true);
  assert.strictEqual(last.options.statusText, "Tu turno (juegas con X)");

  const messages = elements["online-messages"].children;
  assert.strictEqual(messages.length, 2);
  assert.strictEqual(messages[0].className, "chat-message is-mine");
  assert.strictEqual(messages[1].children[2].textContent, "<b>ey</b>");
  assert.strictEqual(elements["online-messages"].scrollTop, 120);
});

test("Conecta 4 crea partidas CONNECT_FOUR y usa su render", async () => {
  const { mp, calls } = makeMultiplayer();
  const { board, controller } = load({ mp, game: "connect-four" });
  await controller.create();
  assert.deepStrictEqual(calls.createGame, [["CONNECT_FOUR"]]);
  assert.strictEqual(board.renders.at(-1).type, "c4");
});

test("Damas crea partidas CHECKERS, usa su render y envía origen y destino", async () => {
  const { mp, calls } = makeMultiplayer();
  const { board, controller } = load({ mp, game: "checkers" });
  await controller.create();
  assert.deepStrictEqual(calls.createGame, [["CHECKERS"]]);
  const render = board.renders.at(-1);
  assert.strictEqual(render.type, "checkers");
  assert.strictEqual(render.options.myPiece, "red");
  render.options.onMove(33, 40);
  await flush();
  await flush();
  assert.deepStrictEqual(calls.submitMove, [[GAME_ID, 33, 40]]);
  const checkers = load({ mp: makeMultiplayer().mp, game: "checkers" }).mod.ONLINE_GAMES.checkers;
  assert.strictEqual(
    load({ mp: makeMultiplayer().mp }).mod.statusText({ status: "PLAYING", isMyTurn: true, myIndex: 1, boardState: {} }, checkers),
    "Tu turno (juegas con negras)",
  );
});

test("Damas busca rival con matchmaking como los demás juegos", async () => {
  const { mp, calls } = makeMultiplayer({
    findMatch: async (...args) => {
      (calls.findMatch ??= []).push(args);
      return { gameId: GAME_ID, matched: true, status: "PLAYING" };
    },
  });
  const { controller } = load({ mp, game: "checkers" });
  await controller.startSearch();
  assert.deepStrictEqual(calls.findMatch[0], ["CHECKERS", null]);
  assert.strictEqual(controller.session.gameId, GAME_ID);
});

test("Ajedrez crea partidas CHESS y envía origen, destino y coronación", async () => {
  const { mp, calls } = makeMultiplayer();
  const { board, controller, mod } = load({ mp, game: "chess" });
  await controller.create();
  assert.deepStrictEqual(calls.createGame, [["CHESS"]]);
  const render = board.renders.at(-1);
  assert.strictEqual(render.type, "chess");
  assert.strictEqual(render.options.myPiece, "white");
  render.options.onMove(0, 8, "n");
  await flush();
  await flush();
  assert.deepStrictEqual(calls.submitMove, [[GAME_ID, 0, 8, "n"]]);
  assert.strictEqual(
    mod.statusText({ status: "PLAYING", isMyTurn: true, myIndex: 1, boardState: {} }, mod.ONLINE_GAMES.chess),
    "Tu turno (juegas con negras)",
  );
});

test("Ajedrez busca rival con matchmaking como los demás juegos", async () => {
  const { mp, calls } = makeMultiplayer({
    findMatch: async (...args) => {
      (calls.findMatch ??= []).push(args);
      return { gameId: GAME_ID, matched: true, status: "PLAYING" };
    },
  });
  const { controller } = load({ mp, game: "chess" });
  await controller.startSearch();
  assert.deepStrictEqual(calls.findMatch[0], ["CHESS", null]);
  assert.strictEqual(controller.session.gameId, GAME_ID);
});

test("los errores se muestran en el panel", async () => {
  const { mp } = makeMultiplayer({ createGame: async () => Promise.reject(new Error("Debes iniciar sesión")) });
  const { elements, controller } = load({ mp });
  await controller.create();
  assert.strictEqual(elements["online-error"].textContent, "Debes iniciar sesión");
  assert.strictEqual(elements["online-error"].hidden, false);
  assert.strictEqual(controller.session.gameId, null);
});

test("unirse con código vacío pide el código", async () => {
  const { mp, calls } = makeMultiplayer();
  const { elements } = load({ mp });
  elements["online-game-id"].value = "   ";
  assert.strictEqual(elements["online-join-form"].fire("submit"), true);
  await flush();
  assert.match(elements["online-error"].textContent, /Escribe el código/);
  assert.strictEqual(calls.joinGame, undefined);
});

test("unirse a una partida ajena llama a join y avisa al rival", async () => {
  let first = true;
  const { mp, calls, subscription } = makeMultiplayer({
    getGame: async () => {
      if (first) {
        first = false;
        throw Object.assign(new Error("No tienes permiso"), { status: 403 });
      }
      return playingGame({ myIndex: 1, isMyTurn: false });
    },
  });
  const { controller, board } = load({ mp });
  await controller.join(`  ${GAME_ID}  `);
  assert.deepStrictEqual(calls.joinGame, [[GAME_ID]]);
  assert.deepStrictEqual(subscription.notified, ["game"]);
  assert.strictEqual(board.renders.at(-1).options.canPlay, false);
});

test("unirse a una partida propia la retoma sin volver a unirse", async () => {
  const { mp, calls, subscription } = makeMultiplayer();
  const { controller } = load({ mp });
  await controller.join(GAME_ID);
  assert.strictEqual(calls.joinGame, undefined);
  assert.deepStrictEqual(subscription.notified, []);
  assert.strictEqual(controller.session.gameId, GAME_ID);
});

test("si join falla se muestra el error", async () => {
  const { mp } = makeMultiplayer({
    getGame: async () => Promise.reject(Object.assign(new Error("No tienes permiso"), { status: 403 })),
    joinGame: async () => Promise.reject(new Error("La partida ya tiene jugador 2")),
  });
  const { controller, elements } = load({ mp });
  await controller.join(GAME_ID);
  assert.strictEqual(elements["online-error"].textContent, "La partida ya tiene jugador 2");
});

test("jugar envía la posición al servidor, refresca y avisa", async () => {
  const { mp, calls, subscription } = makeMultiplayer();
  const { controller, board } = load({ mp });
  await controller.create();
  board.renders.at(-1).options.onMove(4);
  await flush();
  await flush();
  assert.deepStrictEqual(calls.submitMove, [[GAME_ID, 4]]);
  assert.deepStrictEqual(subscription.notified, ["game"]);
  assert.strictEqual(calls.getGame.length, 2);
  assert.strictEqual(controller.session.busy, false);
});

test("no se juega fuera de turno ni con una jugada en curso", async () => {
  const { mp, calls } = makeMultiplayer({ getGame: async () => playingGame({ isMyTurn: false }) });
  const { controller } = load({ mp });
  await controller.play(0); // sin partida
  await controller.create();
  await controller.play(0);
  controller.session.game.isMyTurn = true;
  controller.session.busy = true;
  await controller.play(0);
  assert.strictEqual(calls.submitMove, undefined);
});

test("una jugada rechazada muestra el motivo", async () => {
  const { mp, subscription } = makeMultiplayer({
    submitMove: async () => Promise.reject(new Error("Esa casilla ya está ocupada")),
  });
  const { controller, elements } = load({ mp });
  await controller.create();
  await controller.play(0);
  assert.strictEqual(elements["online-error"].textContent, "Esa casilla ya está ocupada");
  assert.deepStrictEqual(subscription.notified, []);
});

test("los avisos del rival recargan el tablero o el chat", async () => {
  const { mp, calls, subscription } = makeMultiplayer();
  const { controller } = load({ mp });
  await controller.create();
  subscription.onChange("game");
  subscription.onChange("chat");
  await flush();
  assert.strictEqual(calls.getGame.length, 2);
  assert.strictEqual(calls.getMessages.length, 2);
});

test("refresh y loadChat no hacen nada sin partida y muestran errores", async () => {
  const { mp, calls } = makeMultiplayer({
    getGame: async () => Promise.reject(new Error("sin red")),
    getMessages: async () => Promise.reject(new Error("chat caído")),
  });
  const { controller, elements } = load({ mp });
  await controller.refresh();
  await controller.loadChat();
  assert.strictEqual(calls.getGame, undefined);
  controller.session.gameId = GAME_ID;
  await controller.refresh();
  assert.strictEqual(elements["online-error"].textContent, "sin red");
  await controller.loadChat();
  assert.strictEqual(elements["online-error"].textContent, "chat caído");
});

test("el chat envía el texto recortado, limpia el input y avisa", async () => {
  const { mp, calls, subscription } = makeMultiplayer();
  const { controller, elements } = load({ mp });
  elements["online-message-input"].value = "  hola  ";
  await controller.sendChat(); // sin partida: no envía
  assert.strictEqual(calls.sendMessage, undefined);

  await controller.create();
  assert.strictEqual(elements["online-chat-form"].fire("submit"), true);
  await flush();
  await flush();
  assert.deepStrictEqual(calls.sendMessage, [[GAME_ID, "hola"]]);
  assert.strictEqual(elements["online-message-input"].value, "");
  assert.deepStrictEqual(subscription.notified, ["chat"]);

  elements["online-message-input"].value = "   ";
  await controller.sendChat();
  assert.strictEqual(calls.sendMessage.length, 1);
});

test("si el mensaje falla se conserva el texto y se avisa del error", async () => {
  const { mp } = makeMultiplayer({ sendMessage: async () => Promise.reject(new Error("Mensaje demasiado largo")) });
  const { controller, elements } = load({ mp });
  await controller.create();
  elements["online-message-input"].value = "hola";
  await controller.sendChat();
  assert.strictEqual(elements["online-message-input"].value, "hola");
  assert.strictEqual(elements["online-error"].textContent, "Mensaje demasiado largo");
});

test("copiar el código usa el portapapeles", async () => {
  const copied = [];
  global.navigator = { clipboard: { writeText: async (text) => copied.push(text) } };
  const { mp } = makeMultiplayer();
  const { controller, elements } = load({ mp });
  await controller.create();
  elements["online-copy"].fire("click");
  await flush();
  assert.deepStrictEqual(copied, [GAME_ID]);
  assert.strictEqual(elements["online-copy"].textContent, "¡Copiado!");

  global.navigator = {};
  await controller.copyCode();
  assert.strictEqual(elements["online-copy"].textContent, "Cópialo a mano");
});

test("salir abandona la partida en curso y vuelve al juego local", async () => {
  const { mp, calls, subscription } = makeMultiplayer();
  const { controller, elements, board } = load({ mp });
  await controller.leave(); // sin partida: no hace nada
  assert.strictEqual(calls.resignGame, undefined);

  await controller.create();
  elements["online-leave"].fire("click");
  await flush();
  await flush();
  assert.deepStrictEqual(calls.resignGame, [[GAME_ID]]);
  assert.deepStrictEqual(subscription.notified, ["game"]);
  assert.strictEqual(subscription.stopped, 1);
  assert.strictEqual(controller.session.gameId, null);
  assert.strictEqual(elements["online-lobby"].hidden, false);
  assert.strictEqual(elements["online-game"].hidden, true);
  assert.strictEqual(elements.reset.disabled, false);
  assert.deepStrictEqual(elements["online-messages"].children, []);
  assert.strictEqual(board.resets(), 1);
});

test("salir de una partida terminada no la abandona; un fallo al abandonar no bloquea", async () => {
  const finished = makeMultiplayer({ getGame: async () => playingGame({ status: "FINISHED" }) });
  const loadedA = load({ mp: finished.mp });
  await loadedA.controller.create();
  await loadedA.controller.leave();
  assert.strictEqual(finished.calls.resignGame, undefined);

  const failing = makeMultiplayer({ resignGame: async () => Promise.reject(new Error("caído")) });
  const loadedB = load({ mp: failing.mp });
  await loadedB.controller.create();
  await loadedB.controller.leave();
  assert.strictEqual(loadedB.controller.session.gameId, null);
  assert.strictEqual(failing.subscription.stopped, 1);
});

test("funciona sin usuario guardado ni elementos opcionales", async () => {
  const { mp } = makeMultiplayer();
  const optional = new Set(["online-toggle", "online-error", "reset"]);
  const { controller } = load({ mp, user: undefined, ids: IDS.filter((id) => !optional.has(id)) });
  await controller.create();
  await controller.leave();
  assert.strictEqual(controller.session.gameId, null);
});

test("una partida terminada no se puede abrir por código", async () => {
  const { mp, calls } = makeMultiplayer({
    getGame: async () => Promise.reject(Object.assign(new Error("La partida ya terminó"), { status: 410 })),
  });
  const { controller, elements } = load({ mp });
  await controller.join(GAME_ID);
  assert.strictEqual(elements["online-error"].textContent, "La partida ya terminó");
  assert.strictEqual(calls.joinGame, undefined);
  assert.strictEqual(controller.session.gameId, null);
});

test("durante la partida se pide el estado final y al terminar solo queda volver al lobby", async () => {
  const getGameArgs = [];
  const { mp } = makeMultiplayer({
    getGame: async (...args) => {
      getGameArgs.push(args);
      return playingGame({ status: "FINISHED", boardState: { done: true, winner: "X" } });
    },
  });
  const { controller, elements, board } = load({ mp });
  await controller.create();
  assert.deepStrictEqual(getGameArgs[0], [GAME_ID, { final: true }]);
  assert.strictEqual(board.renders.at(-1).options.statusText, "¡Has ganado!");
  assert.strictEqual(elements["online-leave"].textContent, "Volver al lobby");
  assert.strictEqual(elements["online-copy"].hidden, true);
});

test("buscar rival espera, mantiene viva la búsqueda y entra al emparejar", async () => {
  const results = [
    { gameId: GAME_ID, matched: false, status: "WAITING" },
    { gameId: GAME_ID, matched: true, status: "PLAYING" },
  ];
  const { mp, calls, subscription } = makeMultiplayer({
    findMatch: async (...args) => {
      calls.findMatch ??= [];
      calls.findMatch.push(args);
      return results.shift();
    },
  });
  const { controller, elements } = load({ mp, options: { searchIntervalMs: 60000 } });

  elements["online-search"].fire("click");
  await waitFor(() => controller.search.gameId === GAME_ID);
  assert.strictEqual(elements["online-searching"].hidden, false);
  assert.strictEqual(elements["online-lobby"].hidden, true);
  assert.deepStrictEqual(calls.findMatch[0], ["TIC_TAC_TOE", null]);
  assert.strictEqual(controller.search.gameId, GAME_ID);
  assert.strictEqual(calls.subscribe[0][0], GAME_ID, "escucha su partida de espera");

  await controller.startSearch(); // ya está buscando: no hace nada
  assert.strictEqual(calls.findMatch.length, 1);

  await controller.searchTick(); // la siguiente comprobación periódica
  assert.deepStrictEqual(calls.findMatch[1], ["TIC_TAC_TOE", GAME_ID]);
  assert.strictEqual(controller.search.active, false);
  assert.strictEqual(controller.session.gameId, GAME_ID);
  assert.strictEqual(elements["online-game"].hidden, false);
  assert.strictEqual(elements["online-searching"].hidden, true);
  assert.ok(subscription.stopped >= 1, "deja de escuchar la partida de espera");
  assert.deepStrictEqual(subscription.notified, [], "quien esperaba no avisa: ya le avisaron");
});

test("al emparejar con la partida de otro se le avisa; un aviso en el canal comprueba al momento", async () => {
  const results = [
    { gameId: "espera", matched: false, status: "WAITING" },
    { gameId: GAME_ID, matched: true, status: "PLAYING" },
  ];
  const { mp, subscription } = makeMultiplayer({ findMatch: async () => results.shift() });
  const { controller } = load({ mp, options: { searchIntervalMs: 60000 } });
  await controller.startSearch();
  subscription.onChange("game"); // alguien avisa por el canal de la partida de espera
  await flush();
  await flush();
  assert.strictEqual(controller.session.gameId, GAME_ID);
  assert.deepStrictEqual(subscription.notified, ["game"]);
});

test("un error al buscar se muestra y se sigue intentando", async () => {
  let attempts = 0;
  const { mp } = makeMultiplayer({
    findMatch: async () => {
      attempts++;
      throw new Error("sin red");
    },
  });
  const { controller, elements } = load({ mp, options: { searchIntervalMs: 5 } });
  await controller.startSearch();
  assert.strictEqual(elements["online-error"].textContent, "sin red");
  await waitFor(() => attempts >= 2);
  await controller.cancelSearch();
});

test("cancelar la búsqueda cancela la partida de espera y vuelve al lobby", async () => {
  const { mp, calls } = makeMultiplayer({ getGame: async () => playingGame({ status: "WAITING", isPublic: true }) });
  const { controller, elements } = load({ mp, options: { searchIntervalMs: 60000 } });
  await controller.cancelSearch(); // sin búsqueda: no hace nada
  assert.strictEqual(calls.resignGame, undefined);

  await controller.startSearch();
  elements["online-cancel-search"].fire("click");
  await flush();
  await flush();
  assert.deepStrictEqual(calls.resignGame, [[GAME_ID]]);
  assert.strictEqual(controller.search.active, false);
  assert.strictEqual(elements["online-lobby"].hidden, false);
  assert.strictEqual(elements["online-searching"].hidden, true);
  await controller.searchTick(); // tras cancelar no vuelve a buscar
  assert.strictEqual(calls.findMatch.length, 1);
});

test("si alguien se unió justo al cancelar, se entra en la partida en vez de abandonarla", async () => {
  const { mp, calls } = makeMultiplayer();
  const { controller } = load({ mp, options: { searchIntervalMs: 60000 } });
  await controller.startSearch();
  await controller.cancelSearch();
  assert.strictEqual(calls.resignGame, undefined);
  assert.strictEqual(controller.session.gameId, GAME_ID);
});

test("un fallo al cancelar la búsqueda no bloquea el lobby", async () => {
  const { mp } = makeMultiplayer({ getGame: async () => Promise.reject(new Error("caído")) });
  const { controller, elements } = load({ mp, options: { searchIntervalMs: 60000 } });
  await controller.startSearch();
  await controller.cancelSearch();
  assert.strictEqual(elements["online-lobby"].hidden, false);
  assert.ok(console.error.mock.calls.length > 0);
});

test("si la respuesta de búsqueda llega tras cancelar, se ignora", async () => {
  let release;
  const { mp } = makeMultiplayer({
    findMatch: () => new Promise((resolve) => (release = resolve)),
    getGame: async () => playingGame({ status: "WAITING" }),
  });
  const { controller } = load({ mp, options: { searchIntervalMs: 60000 } });
  const searching = controller.startSearch();
  await controller.cancelSearch();
  release({ gameId: GAME_ID, matched: true });
  await searching;
  assert.strictEqual(controller.session.gameId, null);
});

// --- Game feeling: ventana de resultado y sonidos ---

function spyFeel() {
  const feel = { results: [], sounds: [] };
  global.window.gameFeel = {
    showResult: (options) => feel.results.push(options),
    play: (name) => feel.sounds.push(name),
  };
  return feel;
}

test("resultFor traduce el final de la partida para la ventana", () => {
  const { mod } = load({ mp: makeMultiplayer().mp });
  const tic = mod.ONLINE_GAMES["tic-tac-toe"];
  const chess = mod.ONLINE_GAMES.chess;
  const finished = (boardState, extra = {}) => playingGame({ status: "FINISHED", boardState, ...extra });
  assert.deepStrictEqual(mod.resultFor(finished({ done: true, winner: "X" }), tic), {
    outcome: "win",
    title: "¡Has ganado!",
    subtitle: "¡Enhorabuena!",
  });
  assert.deepStrictEqual(mod.resultFor(finished({ done: true, winner: "O" }), tic).outcome, "lose");
  assert.deepStrictEqual(mod.resultFor(finished({ done: true, winner: null }), tic).outcome, "draw");
  assert.deepStrictEqual(mod.resultFor(finished({ done: true, winner: "white", reason: "checkmate" }), chess).subtitle, "Jaque mate");
  assert.match(mod.resultFor(finished({ done: true, winner: "black", reason: "checkmate" }), chess).subtitle, /Jaque mate\. ¡A por/);
  assert.strictEqual(mod.resultFor(finished({ done: true, winner: null, reason: "stalemate" }), chess).subtitle, "Tablas por rey ahogado");
  assert.strictEqual(mod.resultFor(finished({ done: false }, { winnerId: 7 }), tic).subtitle, "Tu rival abandonó la partida");
  assert.strictEqual(mod.resultFor(finished({ done: false }, { winnerId: 8 }), tic), null, "si abandonas tú no hay ventana");
  assert.strictEqual(mod.resultFor(finished(undefined), tic), null, "cancelada");
});

test("al terminar se abre la ventana una sola vez y 'Buscar otra partida' busca rival", async () => {
  let game = playingGame();
  const { mp, calls } = makeMultiplayer({ getGame: async () => game });
  const { controller } = load({ mp });
  const feel = spyFeel();
  await controller.create();
  assert.deepStrictEqual(feel.results, []);

  game = playingGame({ status: "FINISHED", isMyTurn: false, boardState: { cells: ["X", "X", "X", "O", "O", "", "", "", ""], done: true, winner: "X" } });
  await controller.refresh();
  await controller.refresh();
  assert.strictEqual(feel.results.length, 1);
  const [result] = feel.results;
  assert.strictEqual(result.outcome, "win");
  assert.strictEqual(result.primaryLabel, "Buscar otra partida");
  assert.deepStrictEqual(feel.sounds, [], "el final no suena como jugada: suena la ventana");

  result.onPrimary();
  await flush();
  await flush();
  await flush();
  assert.strictEqual(controller.search.active, true);
  assert.deepStrictEqual(calls.findMatch[0], ["TIC_TAC_TOE", null]);
  await controller.cancelSearch();
});

test("perder también abre la ventana y cada jugada nueva suena", async () => {
  let game = playingGame();
  const { mp } = makeMultiplayer({ getGame: async () => game });
  const { controller } = load({ mp });
  const feel = spyFeel();
  await controller.create();
  await controller.refresh();
  assert.deepStrictEqual(feel.sounds, [], "sin cambios en el tablero no suena");

  game = playingGame({ boardState: { cells: ["O", "", "", "", "", "", "", "", ""], done: false, winner: null } });
  await controller.refresh();
  assert.deepStrictEqual(feel.sounds, ["move"]);

  game = playingGame({ status: "FINISHED", boardState: { cells: ["O", "O", "O", "X", "X", "", "", "", ""], done: true, winner: "O" } });
  await controller.refresh();
  assert.deepStrictEqual(feel.results.map((r) => r.outcome), ["lose"]);
});

test("sin window.gameFeel el modo online funciona igual", async () => {
  const finished = playingGame({ status: "FINISHED", boardState: { cells: new Array(9).fill("X"), done: true, winner: "X" } });
  const { mp } = makeMultiplayer({ getGame: async () => finished });
  const { controller, board } = load({ mp });
  await controller.create();
  assert.strictEqual(board.renders.at(-1).options.statusText, "¡Has ganado!");
});
