const test = require("node:test");
const assert = require("node:assert");
const { installMiniDom, find } = require("./helpers/mini-dom");

const MODULE_PATH = "../js/user-menu.js";
const ANA = { id: 7, username: "ana", role: "USER" };

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function load({ user = ANA, storage = {}, pathname, api, readyState, ids = ["user-menu"] } = {}) {
  const dom = installMiniDom({
    ids,
    pathname,
    readyState,
    storage: user ? { sobremesa_user: JSON.stringify(user), ...storage } : storage,
  });
  const logouts = [];
  global.window.logout = () => logouts.push(true);
  if (api) global.window.sobremesaApi = { request: api };
  delete require.cache[require.resolve(MODULE_PATH)];
  const mod = require(MODULE_PATH);
  return { ...dom, mod, logouts, menu: global.window.userMenu };
}

const links = (menu) => menu.list.children.filter((c) => c.tagName === "A").map((a) => [a.textContent, a.href]);

test("no se monta sin contenedor o sin sesión", () => {
  assert.strictEqual(load({ ids: [] }).menu, null);
  assert.strictEqual(load({ user: null }).menu, null);
  assert.strictEqual(load({ storage: { sobremesa_user: "{roto" }, user: null }).menu, null);
});

test("espera a DOMContentLoaded si el documento aún carga", () => {
  const { fireDocument } = load({ readyState: "loading" });
  assert.strictEqual(global.window.userMenu, undefined);
  fireDocument("DOMContentLoaded");
  assert.ok(global.window.userMenu);
});

test("muestra la inicial y los enlaces según la página", () => {
  const { menu } = load();
  assert.strictEqual(menu.button.textContent, "A");
  assert.strictEqual(menu.button.getAttribute("aria-label"), "Menú de ana");
  assert.strictEqual(menu.list.hidden, true);
  assert.strictEqual(menu.list.children[0].textContent, "ana");
  assert.deepStrictEqual(links(menu), [["Mi perfil", "html/perfil.html"]]);

  const inHtml = load({ pathname: "/html/ajedrez.html", user: { ...ANA, role: "ADMIN" } });
  assert.deepStrictEqual(links(inHtml.menu), [
    ["Mi perfil", "perfil.html"],
    ["Panel admin", "admin.html"],
  ]);
});

test("pinta la foto guardada en caché", () => {
  const { menu } = load({ storage: { sobremesa_avatar: "data:image/webp;base64,AA" } });
  assert.strictEqual(menu.button.children[0].tagName, "IMG");
  assert.strictEqual(menu.button.children[0].src, "data:image/webp;base64,AA");
});

test("descarta fotos que no son un data URL de imagen", () => {
  const { mod } = load();
  assert.strictEqual(mod.safeAvatar("data:image/png;base64,iVBOR="), "data:image/png;base64,iVBOR=");
  for (const bad of ["javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4=", "data:text/html;base64,AA", "https://x.es/a.png", "data:image/png;base64,AA\"><x", 42, null]) {
    assert.strictEqual(mod.safeAvatar(bad), null, String(bad));
  }
  const { menu, store } = load({ storage: { sobremesa_avatar: "javascript:alert(1)" } });
  assert.strictEqual(menu.button.textContent, "A");
  global.window.dispatchEvent(new CustomEvent("sobremesa:avatar", { detail: { avatar: "data:text/html;base64,AA" } }));
  assert.strictEqual(store.sobremesa_avatar, undefined);
  assert.strictEqual(menu.button.textContent, "A");
});

test("se abre y se cierra con el botón, con Esc y al pulsar fuera", () => {
  const { menu, fireDocument } = load();
  menu.button.click();
  assert.strictEqual(menu.list.hidden, false);
  assert.strictEqual(menu.button.getAttribute("aria-expanded"), "true");

  fireDocument("click", { target: menu.list.children[1] }); // dentro del menú
  assert.strictEqual(menu.list.hidden, false);
  fireDocument("click", { target: {} }); // fuera
  assert.strictEqual(menu.list.hidden, true);
  fireDocument("click", { target: {} }); // cerrado: nada que hacer
  assert.strictEqual(menu.list.hidden, true);

  menu.button.click();
  fireDocument("keydown", { key: "Enter" });
  assert.strictEqual(menu.list.hidden, false);
  fireDocument("keydown", { key: "Escape" });
  assert.strictEqual(menu.list.hidden, true);
  assert.strictEqual(menu.button.focused, true);
  fireDocument("keydown", { key: "Escape" }); // ya cerrado
  assert.strictEqual(menu.button.getAttribute("aria-expanded"), "false");
});

test("cerrar sesión borra la foto en caché y llama a logout", () => {
  const { menu, store, logouts } = load({ storage: { sobremesa_avatar: "data:x" } });
  find(menu.list, (el) => el.tagName === "BUTTON").click();
  assert.strictEqual(store.sobremesa_avatar, undefined);
  assert.strictEqual(logouts.length, 1);
});

test("actualiza la foto con la API y con el aviso del perfil", async () => {
  const NEW = "data:image/webp;base64,TkVX";
  const { menu, store } = load({ api: async (path) => (path === "/users/me" ? { avatar: NEW } : null) });
  await menu.ready;
  assert.strictEqual(store.sobremesa_avatar, NEW);
  assert.strictEqual(menu.button.children[0].src, NEW);

  global.window.dispatchEvent(new CustomEvent("sobremesa:avatar", { detail: { avatar: null } }));
  assert.strictEqual(store.sobremesa_avatar, undefined);
  assert.strictEqual(menu.button.textContent, "A");
  global.window.dispatchEvent(new CustomEvent("sobremesa:avatar", {}));
  assert.strictEqual(store.sobremesa_avatar, undefined);
});

test("si la API falla o no hay foto, se queda la inicial", async () => {
  const failing = load({ api: async () => Promise.reject(new Error("401")) });
  await failing.menu.ready;
  assert.strictEqual(failing.menu.button.textContent, "A");

  const noAvatar = load({ api: async () => ({}), storage: { sobremesa_avatar: "data:old" } });
  await noAvatar.menu.ready;
  await flush();
  assert.strictEqual(noAvatar.store.sobremesa_avatar, undefined);
});

test("renderAvatar usa '?' si no hay nombre", () => {
  const { mod } = load();
  const target = { textContent: "", replaceChildren() {} };
  mod.renderAvatar(target, null, null);
  assert.strictEqual(target.textContent, "?");
});
