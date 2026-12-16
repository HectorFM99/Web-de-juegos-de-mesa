// DOM mínimo para probar user-menu.js y profile.js: elementos con atributos,
// hijos, eventos, `contains` y `classList`.

function createClassList() {
  const classes = new Set();
  return {
    add: (name) => classes.add(name),
    remove: (name) => classes.delete(name),
    contains: (name) => classes.has(name),
    toggle: (name, force) => {
      const on = force ?? !classes.has(name);
      if (on) classes.add(name);
      else classes.delete(name);
      return on;
    },
  };
}

function createElement(tag = "div") {
  const listeners = {};
  const attributes = {};
  const el = {
    tagName: tag.toUpperCase(),
    id: "",
    className: "",
    textContent: "",
    hidden: false,
    value: "",
    files: null,
    children: [],
    parent: null,
    focused: false,
    classList: createClassList(),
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
      let prevented = false;
      const full = { target: el, preventDefault: () => (prevented = true), stopPropagation() {}, ...event };
      (listeners[type] ?? []).forEach((handler) => handler(full));
      return prevented;
    },
    click() {
      return el.fire("click");
    },
    focus() {
      el.focused = true;
    },
    append(...nodes) {
      nodes.forEach((node) => {
        if (node && typeof node === "object") node.parent = el;
      });
      el.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      el.children = [];
      el.append(...nodes);
    },
    contains(node) {
      for (let current = node; current; current = current.parent) {
        if (current === el) return true;
      }
      return false;
    },
  };
  return el;
}

/** Busca en profundidad el primer descendiente que cumpla `predicate`. */
function find(root, predicate) {
  for (const child of root.children) {
    if (typeof child !== "object") continue;
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
}

/**
 * Instala document, window y localStorage globales. `ids` son los elementos
 * que devuelve getElementById. Devuelve los elementos y los manejadores.
 */
function installMiniDom({ ids = [], storage = {}, pathname = "/index.html", readyState = "complete" } = {}) {
  const elements = Object.fromEntries(ids.map((id) => [id, createElement()]));
  const docListeners = {};
  const winListeners = {};
  const store = { ...storage };
  const docEl = createElement("document");

  global.localStorage = {
    getItem: (key) => (key in store ? store[key] : null),
    setItem: (key, value) => {
      store[key] = String(value);
    },
    removeItem: (key) => {
      delete store[key];
    },
  };
  global.document = {
    readyState,
    getElementById: (id) => elements[id] ?? find(docEl, (el) => el.id === id),
    createElement,
    addEventListener: (type, handler) => (docListeners[type] ??= []).push(handler),
  };
  // Los elementos generados por id también cuelgan del documento (para getElementById).
  Object.values(elements).forEach((el) => docEl.append(el));
  global.window = {
    location: { pathname },
    addEventListener: (type, handler) => (winListeners[type] ??= []).push(handler),
    dispatchEvent: (event) => (winListeners[event.type] ?? []).forEach((handler) => handler(event)),
  };
  global.CustomEvent = class {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };

  const fireDocument = (type, event) => (docListeners[type] ?? []).forEach((handler) => handler(event));
  return { elements, store, fireDocument, docListeners };
}

module.exports = { installMiniDom, createElement, find };
