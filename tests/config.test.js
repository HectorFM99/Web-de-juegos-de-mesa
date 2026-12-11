const test = require("node:test");
const assert = require("node:assert");

const CONFIG_PATH = "../js/config.js";

function requireConfig() {
  delete require.cache[require.resolve(CONFIG_PATH)];
  return require(CONFIG_PATH);
}

test("config.js resolveApiBase devuelve LOCAL_API_URL para localhost, 127.0.0.1 y vacío", () => {
  const { resolveApiBase, LOCAL_API_URL } = requireConfig();
  assert.strictEqual(resolveApiBase("localhost"), LOCAL_API_URL);
  assert.strictEqual(resolveApiBase("127.0.0.1"), LOCAL_API_URL);
  assert.strictEqual(resolveApiBase(""), LOCAL_API_URL);
});

test("config.js resolveApiBase devuelve PRODUCTION_API_URL para GitHub Pages y otros hosts", () => {
  const { resolveApiBase, PRODUCTION_API_URL } = requireConfig();
  assert.strictEqual(resolveApiBase("hectorfm99.github.io"), PRODUCTION_API_URL);
  assert.strictEqual(resolveApiBase("otro-dominio.com"), PRODUCTION_API_URL);
});

test("config.js inicializa window.SOBREMESA_API_URL cuando window existe", () => {
  global.window = {
    location: { hostname: "hectorfm99.github.io" }
  };
  const { PRODUCTION_API_URL } = requireConfig();
  assert.strictEqual(global.window.SOBREMESA_API_URL, PRODUCTION_API_URL);
  delete global.window;
});

test("config.js inicializa window.SOBREMESA_API_URL con valor por defecto cuando window.location no tiene hostname", () => {
  global.window = {};
  const { LOCAL_API_URL } = requireConfig();
  assert.strictEqual(global.window.SOBREMESA_API_URL, LOCAL_API_URL);
  delete global.window;
});
