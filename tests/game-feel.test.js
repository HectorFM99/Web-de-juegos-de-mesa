const test = require("node:test");
const assert = require("node:assert");

const { createGameFeel, MUTE_KEY, SOUNDS } = require("../js/game-feel.js");

/** Elemento falso con lo que usa game-feel.js. */
function makeElement(tag) {
  const listeners = {};
  const attributes = {};
  const element = {
    tagName: tag.toUpperCase(),
    className: "",
    textContent: "",
    id: "",
    type: "",
    title: "",
    children: [],
    parent: null,
    focused: false,
    removed: false,
    setAttribute(name, value) {
      attributes[name] = String(value);
    },
    getAttribute(name) {
      return attributes[name] ?? null;
    },
    addEventListener(type, handler) {
      (listeners[type] ??= []).push(handler);
    },
    fire(type, event = {}) {
      (listeners[type] ?? []).forEach((handler) => handler({ target: element, ...event }));
    },
    click() {
      element.fire("click");
    },
    append(...nodes) {
      nodes.forEach((node) => {
        node.parent = element;
        element.children.push(node);
      });
    },
    remove() {
      element.removed = true;
      if (element.parent) element.parent.children = element.parent.children.filter((c) => c !== element);
    },
    focus() {
      element.focused = true;
    },
  };
  return element;
}

/** Contexto 2D falso que solo cuenta los dibujos. */
function makeCanvasContext() {
  const ctx = { draws: 0 };
  for (const name of ["clearRect", "save", "restore", "translate", "rotate"]) ctx[name] = () => {};
  ctx.fillRect = () => ctx.draws++;
  return ctx;
}

/** AudioContext falso: registra los osciladores que se arrancan. */
function makeAudio(log, { state = "running" } = {}) {
  return class FakeAudioContext {
    constructor() {
      this.state = state;
      this.currentTime = 0;
      this.destination = {};
      log.contexts++;
    }
    resume() {
      log.resumed++;
    }
    createOscillator() {
      return {
        frequency: {},
        connect: () => {},
        start: () => log.notes++,
        stop: () => {},
      };
    }
    createGain() {
      const ramp = () => {};
      return { gain: { setValueAtTime: ramp, exponentialRampToValueAtTime: ramp }, connect: () => {} };
    }
  };
}

function setup({ reduced = false, canvas = true, audio = true, audioState, stored = null, toolbar = "actions" } = {}) {
  const docListeners = {};
  const body = makeElement("body");
  const toolbarEl = makeElement("div");
  const opener = makeElement("button");
  const doc = {
    body,
    activeElement: opener,
    createElement(tag) {
      const element = makeElement(tag);
      if (tag === "canvas" && canvas) element.getContext = () => makeCanvasContext();
      return element;
    },
    querySelector(selector) {
      if (toolbar === "actions" && selector === ".toolbar-actions") return toolbarEl;
      if (toolbar === "toolbar" && selector === ".game-toolbar") return toolbarEl;
      return null;
    },
    addEventListener(type, handler) {
      docListeners[type] = handler;
    },
    removeEventListener(type) {
      delete docListeners[type];
    },
  };
  const frames = [];
  const audioLog = { contexts: 0, notes: 0, resumed: 0 };
  const saved = {};
  const storage = {
    getItem: (key) => (key === MUTE_KEY ? stored : null),
    setItem: (key, value) => {
      saved[key] = value;
    },
  };
  const win = {
    innerWidth: 300,
    innerHeight: 200,
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame: (callback) => frames.push(callback),
    AudioContext: audio ? makeAudio(audioLog, { state: audioState }) : undefined,
  };
  const feel = createGameFeel({ doc, win, storage });
  const runFrames = (time) => {
    const pending = frames.splice(0);
    pending.forEach((callback) => callback(time));
  };
  return { feel, doc, body, toolbarEl, opener, docListeners, audioLog, saved, runFrames, frames };
}

const overlayOf = (body) => body.children.find((child) => child.className === "result-overlay");
const canvasOf = (body) => body.children.find((child) => child.className === "confetti-canvas");

test("showResult de victoria: ventana accesible, foco, fanfarria y confeti", () => {
  const { feel, body, audioLog } = setup();
  let rematches = 0;
  feel.showResult({ outcome: "win", title: "¡Has ganado!", subtitle: "Jaque mate", onPrimary: () => rematches++ });

  const overlay = overlayOf(body);
  const card = overlay.children[0];
  assert.strictEqual(card.className, "result-card result-win");
  assert.strictEqual(card.getAttribute("role"), "dialog");
  assert.strictEqual(card.getAttribute("aria-modal"), "true");
  const [icon, title, subtitle, actions] = card.children;
  assert.strictEqual(icon.textContent, "🏆");
  assert.strictEqual(title.textContent, "¡Has ganado!");
  assert.strictEqual(title.id, "result-title");
  assert.strictEqual(subtitle.textContent, "Jaque mate");
  const [primary, close] = actions.children;
  assert.strictEqual(primary.textContent, "Revancha");
  assert.strictEqual(close.textContent, "Cerrar");
  assert.strictEqual(primary.focused, true);
  assert.strictEqual(audioLog.notes, SOUNDS.win.length);
  assert.ok(canvasOf(body), "lanza el confeti");
  assert.strictEqual(feel.isOpen(), true);

  primary.click();
  assert.strictEqual(rematches, 1);
  assert.strictEqual(overlayOf(body), undefined);
  assert.strictEqual(feel.isOpen(), false);
});

test("derrota y empate: sin confeti y con su icono", () => {
  const { feel, body } = setup();
  feel.showResult({ outcome: "lose", title: "Has perdido" });
  assert.strictEqual(overlayOf(body).children[0].className, "result-card result-lose");
  assert.strictEqual(overlayOf(body).children[0].children[0].textContent, "😢");
  assert.strictEqual(canvasOf(body), undefined);

  feel.showResult({ outcome: "draw", title: "Empate", primaryLabel: "Buscar otra partida" });
  const overlays = body.children.filter((child) => child.className === "result-overlay");
  assert.strictEqual(overlays.length, 1, "una ventana nueva sustituye a la anterior");
  assert.strictEqual(overlays[0].children[0].children[0].textContent, "🤝");
  assert.strictEqual(overlays[0].children[0].children[3].children[0].textContent, "Buscar otra partida");
});

test("la ventana se cierra con Esc, con Cerrar o pulsando fuera, y devuelve el foco", () => {
  const { feel, body, docListeners, opener } = setup();
  feel.showResult({ outcome: "draw", title: "Empate" });
  docListeners.keydown({ key: "Enter" });
  assert.ok(overlayOf(body), "otras teclas no cierran");
  docListeners.keydown({ key: "Escape" });
  assert.strictEqual(overlayOf(body), undefined);
  assert.strictEqual(opener.focused, true);
  assert.strictEqual(docListeners.keydown, undefined, "quita el listener de teclado");

  feel.showResult({ outcome: "draw", title: "Empate" });
  const overlay = overlayOf(body);
  overlay.children[0].fire("click"); // clic dentro de la tarjeta: no cierra
  overlay.fire("click", { target: overlay.children[0] });
  assert.ok(overlayOf(body));
  overlay.fire("click", { target: overlay });
  assert.strictEqual(overlayOf(body), undefined);

  feel.showResult({ outcome: "lose", title: "Has perdido" });
  overlayOf(body).children[0].children[3].children[1].click();
  assert.strictEqual(overlayOf(body), undefined);
  feel.closeResult(); // cerrar sin ventana no falla
});

test("el confeti se anima, se desvanece y desaparece al terminar", () => {
  const { feel, body, runFrames, frames } = setup();
  assert.strictEqual(feel.confetti({ pieces: 10, duration: 1000 }), true);
  const canvas = canvasOf(body);
  assert.strictEqual(canvas.width, 300);
  assert.strictEqual(canvas.getAttribute("aria-hidden"), "true");
  runFrames(0);
  runFrames(500);
  assert.strictEqual(frames.length, 1, "sigue pidiendo frames");
  runFrames(1200);
  assert.strictEqual(canvasOf(body), undefined, "el canvas se elimina");
  assert.strictEqual(frames.length, 0);
});

test("sin confeti con movimiento reducido, sin canvas o sin body", () => {
  assert.strictEqual(setup({ reduced: true }).feel.confetti(), false);
  assert.strictEqual(setup({ canvas: false }).feel.confetti(), false);
  const { feel, doc } = setup();
  doc.body = null;
  assert.strictEqual(feel.confetti(), false);
  assert.strictEqual(feel.showResult({ outcome: "win", title: "x" }), null);
});

test("el confeti usa setTimeout si no hay requestAnimationFrame", async () => {
  const body = makeElement("body");
  const doc = {
    body,
    createElement: (tag) => Object.assign(makeElement(tag), { getContext: () => makeCanvasContext() }),
  };
  const feel = createGameFeel({ doc, win: {}, storage: null });
  assert.strictEqual(feel.confetti({ pieces: 3, duration: 20 }), true);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.strictEqual(canvasOf(body), undefined);
});

test("los sonidos se sintetizan y respetan el silencio guardado", () => {
  const { feel, audioLog, saved } = setup();
  assert.strictEqual(feel.play("move"), true);
  assert.strictEqual(feel.play("nope"), false);
  assert.strictEqual(audioLog.contexts, 1, "un solo AudioContext");
  feel.play("lose");
  assert.strictEqual(audioLog.contexts, 1);
  assert.strictEqual(audioLog.notes, SOUNDS.move.length + SOUNDS.lose.length);

  feel.setMuted(true);
  assert.strictEqual(saved[MUTE_KEY], "1");
  assert.strictEqual(feel.isMuted(), true);
  assert.strictEqual(feel.play("win"), false);

  const restored = setup({ stored: "1" });
  assert.strictEqual(restored.feel.isMuted(), true);
});

test("el audio suspendido se reanuda y la falta de AudioContext no rompe nada", () => {
  const suspended = setup({ audioState: "suspended" });
  suspended.feel.play("draw");
  assert.strictEqual(suspended.audioLog.resumed, 1);

  assert.strictEqual(setup({ audio: false }).feel.play("move"), false);

  const broken = createGameFeel({
    doc: {},
    win: {
      AudioContext: class {
        constructor() {
          throw new Error("no audio");
        }
      },
    },
  });
  assert.strictEqual(broken.play("move"), false);

  const failing = createGameFeel({
    doc: {},
    win: {
      AudioContext: class {
        get currentTime() {
          throw new Error("cerrado");
        }
      },
    },
  });
  assert.strictEqual(failing.play("move"), false);
});

test("el botón de silencio se monta en la barra y alterna su estado", () => {
  const { feel, toolbarEl, saved } = setup();
  const button = feel.addMuteButton();
  assert.strictEqual(toolbarEl.children[0], button);
  assert.strictEqual(button.className, "mute-toggle");
  assert.strictEqual(button.textContent, "🔊");
  assert.strictEqual(button.getAttribute("aria-pressed"), "false");
  button.click();
  assert.strictEqual(button.textContent, "🔇");
  assert.strictEqual(button.getAttribute("aria-label"), "Activar sonidos");
  assert.strictEqual(saved[MUTE_KEY], "1");

  assert.ok(setup({ toolbar: "toolbar" }).feel.addMuteButton(), "usa .game-toolbar si no hay acciones");
  assert.strictEqual(setup({ toolbar: "none" }).feel.addMuteButton(), null);
});

test("si guardar la preferencia falla se recuerda solo en la página", () => {
  const feel = createGameFeel({
    doc: {},
    win: {},
    storage: {
      getItem: () => null,
      setItem: () => {
        throw new Error("lleno");
      },
    },
  });
  feel.setMuted(true);
  assert.strictEqual(feel.isMuted(), true);
  const noStorage = createGameFeel({
    doc: {},
    win: {
      get localStorage() {
        throw new Error("bloqueado");
      },
    },
  });
  assert.strictEqual(noStorage.isMuted(), false);
});

test("en el navegador se instala en window.gameFeel y monta el botón", () => {
  const listeners = {};
  const toolbarEl = makeElement("div");
  global.document = {
    readyState: "loading",
    querySelector: (selector) => (selector === ".toolbar-actions" ? toolbarEl : null),
    createElement: makeElement,
    addEventListener: (type, handler) => {
      listeners[type] = handler;
    },
  };
  global.window = { localStorage: { getItem: () => null } };
  delete require.cache[require.resolve("../js/game-feel.js")];
  require("../js/game-feel.js");
  assert.ok(global.window.gameFeel);
  assert.strictEqual(toolbarEl.children.length, 0);
  listeners.DOMContentLoaded();
  assert.strictEqual(toolbarEl.children.length, 1);

  global.document.readyState = "complete";
  delete require.cache[require.resolve("../js/game-feel.js")];
  require("../js/game-feel.js");
  assert.strictEqual(toolbarEl.children.length, 2, "con el DOM listo se monta al momento");
  delete global.document;
  delete global.window;
});
