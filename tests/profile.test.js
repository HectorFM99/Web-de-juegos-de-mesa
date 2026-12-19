const test = require("node:test");
const assert = require("node:assert");
const { installMiniDom } = require("./helpers/mini-dom");

const MODULE_PATH = "../js/profile.js";
const IDS = [
  "profile-avatar",
  "profile-name",
  "profile-email",
  "profile-since",
  "profile-avatar-input",
  "profile-avatar-remove",
  "profile-message",
  "stats-tabs",
  "stats-panel",
];
const PROFILE = { id: 7, username: "ana", email: "ana@x.es", createdAt: "2026-01-15T10:00:00Z", avatar: null };
const STATS = {
  TIC_TAC_TOE: { wins: 3, losses: 1, draws: 1 },
  CONNECT_FOUR: { wins: 0, losses: 0, draws: 0 },
};

/** Canvas falso: registra el recorte y devuelve el formato pedido (o PNG si no soporta webp). */
function fakeCanvasFactory({ webp = true } = {}) {
  const draws = [];
  const create = (tag) => {
    if (tag !== "canvas") return null;
    return {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage: (...args) => draws.push(args) }),
      toDataURL: (type) =>
        type === "image/webp" && !webp ? "data:image/png;base64,PNG" : `data:${type};base64,DATA`,
    };
  };
  return { create, draws };
}

function load({ api, ids = IDS, readyState = "complete", options, canvas = fakeCanvasFactory() } = {}) {
  const dom = installMiniDom({ ids, readyState });
  const baseCreate = global.document.createElement;
  global.document.createElement = (tag) => canvas.create(tag) ?? baseCreate(tag);
  const calls = [];
  const events = [];
  global.window.sobremesaApi = {
    request: async (path, opts = {}) => {
      calls.push([opts.method || "GET", path, opts.body]);
      return api(path, opts);
    },
  };
  global.window.addEventListener("sobremesa:avatar", (event) => events.push(event.detail));
  delete require.cache[require.resolve(MODULE_PATH)];
  const mod = require(MODULE_PATH);
  const page = options ? mod.initProfile(options) : global.window.profilePage;
  return { ...dom, mod, page, calls, events, canvas };
}

function defaultApi(overrides = {}) {
  return async (path, opts) => {
    const key = `${opts.method || "GET"} ${path}`;
    if (key in overrides) return overrides[key](opts);
    if (key === "GET /users/me") return PROFILE;
    if (key === "GET /games/stats") return STATS;
    if (key === "PUT /users/me/avatar") return { ...PROFILE, avatar: opts.body.avatar };
    if (key === "DELETE /users/me/avatar") return { ...PROFILE, avatar: null };
    throw new Error(`ruta inesperada ${key}`);
  };
}

const tabLabels = (el) => el.children.map((t) => [t.textContent, t.getAttribute("aria-selected")]);
const statValues = (panel) => panel.children[0].children.map((s) => [s.children[1].textContent, s.children[0].textContent]);

test("funciones puras: recorte, validación y resumen", () => {
  const { mod } = load({ api: defaultApi() });
  assert.deepStrictEqual(mod.centerSquare(400, 300), { sx: 50, sy: 0, size: 300 });
  assert.deepStrictEqual(mod.centerSquare(200, 500), { sx: 0, sy: 150, size: 200 });

  assert.strictEqual(mod.validateFile(null), "Elige una imagen.");
  assert.match(mod.validateFile({ type: "image/svg+xml", size: 10 }), /PNG, JPEG, WebP o GIF/);
  assert.match(mod.validateFile({ type: "image/png", size: 11 * 1024 * 1024 }), /10 MB/);
  assert.strictEqual(mod.validateFile({ type: "image/jpeg", size: 1000 }), null);

  assert.deepStrictEqual(mod.statSummary({ wins: 2, losses: 1, draws: 1 }), {
    wins: 2,
    losses: 1,
    draws: 1,
    total: 4,
    winRate: 50,
  });
  assert.deepStrictEqual(mod.statSummary(), { wins: 0, losses: 0, draws: 0, total: 0, winRate: 0 });
  assert.deepStrictEqual(mod.STAT_GAMES.map((g) => g.type), ["TIC_TAC_TOE", "CONNECT_FOUR", "CHECKERS", "CHESS"]);
});

test("imageToAvatar recorta, reduce a 128×128 y prefiere webp", () => {
  const { mod, canvas } = load({ api: defaultApi() });
  assert.strictEqual(mod.imageToAvatar({ width: 400, height: 300 }), "data:image/webp;base64,DATA");
  assert.deepStrictEqual(canvas.draws[0].slice(1), [50, 0, 300, 300, 0, 0, 128, 128]);

  const noWebp = load({ api: defaultApi(), canvas: fakeCanvasFactory({ webp: false }) });
  assert.strictEqual(noWebp.mod.imageToAvatar({ width: 10, height: 10 }), "data:image/jpeg;base64,DATA");
});

test("no se monta sin los elementos del perfil", () => {
  assert.strictEqual(load({ api: defaultApi(), ids: [] }).page, null);
});

test("espera a DOMContentLoaded si el documento aún carga", () => {
  const { fireDocument } = load({ api: defaultApi(), readyState: "loading" });
  assert.strictEqual(global.window.profilePage, undefined);
  fireDocument("DOMContentLoaded");
  assert.ok(global.window.profilePage);
});

test("carga el perfil y las estadísticas por juego", async () => {
  const { page, elements } = load({ api: defaultApi() });
  await page.ready;
  assert.strictEqual(elements["profile-name"].textContent, "ana");
  assert.strictEqual(elements["profile-email"].textContent, "ana@x.es");
  assert.match(elements["profile-since"].textContent, /^Jugando desde el 15 de enero de 2026$/);
  assert.strictEqual(elements["profile-avatar"].textContent, "A");
  assert.strictEqual(elements["profile-avatar-remove"].hidden, true);

  assert.deepStrictEqual(tabLabels(elements["stats-tabs"]), [
    ["Tres en raya", "true"],
    ["Conecta 4", "false"],
    ["Damas", "false"],
    ["Ajedrez", "false"],
  ]);
  assert.deepStrictEqual(statValues(elements["stats-panel"]), [
    ["Victorias", "3"],
    ["Derrotas", "1"],
    ["Empates", "1"],
  ]);
  assert.strictEqual(elements["stats-panel"].children[1].textContent, "5 partidas online · 60% de victorias");
  assert.strictEqual(elements["stats-panel"].getAttribute("aria-labelledby"), "stats-tab-TIC_TAC_TOE");

  elements["stats-tabs"].children[1].click();
  assert.deepStrictEqual(tabLabels(elements["stats-tabs"])[1], ["Conecta 4", "true"]);
  assert.match(elements["stats-panel"].children[1].textContent, /Aún no has jugado/);
});

test("las flechas cambian de pestaña y otras teclas no", async () => {
  const { page, elements } = load({ api: defaultApi() });
  await page.ready;
  const tabs = elements["stats-tabs"];
  assert.strictEqual(tabs.fire("keydown", { key: "ArrowRight" }), true);
  assert.strictEqual(page.state.selected, "CONNECT_FOUR");
  assert.strictEqual(tabs.children[1].focused, true);
  tabs.fire("keydown", { key: "ArrowRight" });
  assert.strictEqual(page.state.selected, "CHECKERS");
  tabs.fire("keydown", { key: "ArrowRight" });
  assert.strictEqual(page.state.selected, "CHESS");
  tabs.fire("keydown", { key: "ArrowRight" });
  assert.strictEqual(page.state.selected, "TIC_TAC_TOE");
  tabs.fire("keydown", { key: "ArrowLeft" });
  assert.strictEqual(page.state.selected, "CHESS");
  assert.strictEqual(tabs.fire("keydown", { key: "Tab" }), false);
  assert.strictEqual(page.state.selected, "CHESS");
});

test("una partida en singular y estadísticas que faltan", async () => {
  const { page, elements } = load({
    api: defaultApi({ "GET /games/stats": () => ({ TIC_TAC_TOE: { wins: 1, losses: 0, draws: 0 } }) }),
  });
  await page.ready;
  assert.strictEqual(elements["stats-panel"].children[1].textContent, "1 partida online · 100% de victorias");
  page.selectTab("CONNECT_FOUR");
  assert.deepStrictEqual(statValues(elements["stats-panel"])[0], ["Victorias", "0"]);
});

test("si falla la carga se muestra el error", async () => {
  const { page, elements } = load({ api: defaultApi({ "GET /users/me": () => Promise.reject(new Error("Debes iniciar sesión")) }) });
  await page.ready;
  assert.strictEqual(elements["profile-message"].textContent, "Debes iniciar sesión");
  assert.strictEqual(elements["profile-message"].classList.contains("is-error"), true);
});

test("subir una foto la recorta, la envía y avisa al menú", async () => {
  const loaded = [];
  const { page, elements, calls, events } = load({
    api: defaultApi(),
    options: { loadImage: async (file) => (loaded.push(file), { width: 300, height: 200 }) },
  });
  await page.ready;
  const file = { type: "image/png", size: 2000 };
  elements["profile-avatar-input"].files = [file];
  elements["profile-avatar-input"].value = "C:\\foto.png";
  elements["profile-avatar-input"].fire("change");
  assert.strictEqual(elements["profile-avatar-input"].value, "", "se puede volver a elegir el mismo archivo");
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepStrictEqual(loaded, [file]);
  assert.deepStrictEqual(calls.at(-1), ["PUT", "/users/me/avatar", { avatar: "data:image/webp;base64,DATA" }]);
  assert.strictEqual(elements["profile-avatar"].children[0].src, "data:image/webp;base64,DATA");
  assert.strictEqual(elements["profile-avatar"].children[0].alt, "Foto de ana");
  assert.strictEqual(elements["profile-avatar-remove"].hidden, false);
  assert.deepStrictEqual(events, [{ avatar: "data:image/webp;base64,DATA" }]);
  assert.strictEqual(elements["profile-message"].textContent, "Foto actualizada.");
});

test("una foto no válida o que falla al subir muestra el motivo", async () => {
  const { page, elements, calls } = load({
    api: defaultApi({ "PUT /users/me/avatar": () => Promise.reject(new Error("La imagen es demasiado grande")) }),
    options: { loadImage: async () => ({ width: 10, height: 10 }) },
  });
  await page.ready;
  await page.uploadAvatar({ type: "text/plain", size: 10 });
  assert.match(elements["profile-message"].textContent, /PNG, JPEG/);
  assert.strictEqual(calls.filter((c) => c[0] === "PUT").length, 0);

  await page.uploadAvatar({ type: "image/jpeg", size: 10 });
  assert.strictEqual(elements["profile-message"].textContent, "La imagen es demasiado grande");

  const broken = load({ api: defaultApi(), options: { loadImage: async () => Promise.reject(new Error("")) } });
  await broken.page.ready;
  await broken.page.uploadAvatar({ type: "image/gif", size: 10 });
  assert.strictEqual(broken.elements["profile-message"].textContent, "No se pudo leer la imagen.");
});

test("quitar la foto vuelve a la inicial y avisa al menú", async () => {
  const { page, elements, events } = load({
    api: defaultApi({ "GET /users/me": () => ({ ...PROFILE, avatar: "data:image/webp;base64,OLD" }) }),
  });
  await page.ready;
  assert.strictEqual(elements["profile-avatar"].children[0].src, "data:image/webp;base64,OLD");
  elements["profile-avatar-remove"].click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.strictEqual(elements["profile-avatar"].textContent, "A");
  assert.deepStrictEqual(events, [{ avatar: null }]);
  assert.strictEqual(elements["profile-message"].textContent, "Foto eliminada.");
});

test("una foto guardada con formato no válido no se pinta", async () => {
  const { page, elements } = load({
    api: defaultApi({ "GET /users/me": () => ({ ...PROFILE, avatar: "javascript:alert(1)" }) }),
  });
  await page.ready;
  assert.strictEqual(elements["profile-avatar"].textContent, "A");
  assert.strictEqual(elements["profile-avatar"].children.length, 0);
  assert.strictEqual(elements["profile-avatar-remove"].hidden, true);
});

test("si falla quitar la foto se muestra el error", async () => {
  const { page, elements } = load({
    api: defaultApi({ "DELETE /users/me/avatar": () => Promise.reject(new Error("sin red")) }),
  });
  await page.ready;
  await page.removeAvatar();
  assert.strictEqual(elements["profile-message"].textContent, "sin red");
});

test("funciona sin los elementos opcionales", async () => {
  const optional = new Set(["profile-avatar-input", "profile-avatar-remove", "profile-message"]);
  const { page } = load({ api: defaultApi(), ids: IDS.filter((id) => !optional.has(id)) });
  await page.ready;
  await page.removeAvatar();
  assert.strictEqual(page.state.profile.avatar, null);
});
