/**
 * Página de perfil: datos de la cuenta, foto y estadísticas de los juegos online.
 *
 * La foto se recorta en cuadrado y se reduce a 128×128 en el navegador antes de
 * enviarla, así ocupa ~10-20 KB y se guarda directamente en la base de datos.
 */

const AVATAR_SIZE = 128;

// Solo se aceptan fotos con el mismo formato que exige el backend: así nunca
// acaba en img.src (ni en localStorage) algo que no sea una imagen en base64.
const AVATAR_PATTERN = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Devuelve la foto si es un data URL de imagen válido; si no, null. */
function safeAvatar(value) {
  return typeof value === 'string' && AVATAR_PATTERN.test(value) ? value : null;
}
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** Juegos con modo online: son los únicos con estadísticas. */
const STAT_GAMES = [
  { type: 'TIC_TAC_TOE', label: 'Tres en raya' },
  { type: 'CONNECT_FOUR', label: 'Conecta 4' },
  { type: 'CHECKERS', label: 'Damas' },
  { type: 'CHESS', label: 'Ajedrez' },
];

function api() {
  return window.sobremesaApi.request;
}

/** Recorte cuadrado centrado de una imagen de `width`×`height`. */
function centerSquare(width, height) {
  const size = Math.min(width, height);
  return { sx: (width - size) / 2, sy: (height - size) / 2, size };
}

/** Pinta la imagen recortada en un canvas de 128×128 y la devuelve como data URL (webp o jpeg). */
function imageToAvatar(image, doc = document) {
  const canvas = doc.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const { sx, sy, size } = centerSquare(image.width, image.height);
  canvas.getContext('2d').drawImage(image, sx, sy, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  const webp = canvas.toDataURL('image/webp', 0.85);
  // Los navegadores sin webp devuelven PNG: en ese caso JPEG ocupa mucho menos.
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85);
}

/** Comprueba el archivo elegido. Devuelve el texto del error o null si vale. */
function validateFile(file) {
  if (!file) return 'Elige una imagen.';
  if (!ACCEPTED_TYPES.includes(file.type)) return 'La imagen debe ser PNG, JPEG, WebP o GIF.';
  if (file.size > MAX_UPLOAD_BYTES) return 'La imagen no puede pasar de 10 MB.';
  return null;
}

/** Resumen de una fila de estadísticas: total de partidas y porcentaje de victorias. */
function statSummary({ wins = 0, losses = 0, draws = 0 } = {}) {
  const total = wins + losses + draws;
  return { wins, losses, draws, total, winRate: total ? Math.round((wins / total) * 100) : 0 };
}

function formatDate(value) {
  return new Date(value).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
}

function initProfile({ loadImage = (file) => createImageBitmap(file) } = {}) {
  const byId = (id) => document.getElementById(id);
  const el = {
    avatar: byId('profile-avatar'),
    name: byId('profile-name'),
    email: byId('profile-email'),
    since: byId('profile-since'),
    file: byId('profile-avatar-input'),
    remove: byId('profile-avatar-remove'),
    message: byId('profile-message'),
    tabs: byId('stats-tabs'),
    panel: byId('stats-panel'),
  };
  if (!el.avatar || !el.tabs || !el.panel) return null;

  const state = { profile: null, stats: null, selected: STAT_GAMES[0].type };

  function showMessage(text = '', isError = false) {
    if (!el.message) return;
    el.message.textContent = text;
    el.message.hidden = !text;
    el.message.classList.toggle('is-error', isError);
  }

  function renderAvatar() {
    const { username } = state.profile;
    const avatar = safeAvatar(state.profile.avatar);
    if (avatar) {
      const img = document.createElement('img');
      img.src = avatar;
      img.alt = `Foto de ${username}`;
      el.avatar.replaceChildren(img);
    } else {
      el.avatar.replaceChildren();
      el.avatar.textContent = username.charAt(0).toUpperCase();
    }
    if (el.remove) el.remove.hidden = !avatar;
  }

  function renderProfile() {
    const { username, email, createdAt } = state.profile;
    el.name.textContent = username;
    el.email.textContent = email;
    el.since.textContent = `Jugando desde el ${formatDate(createdAt)}`;
    renderAvatar();
  }

  function statItem(label, value, className) {
    const item = document.createElement('div');
    item.className = `stat ${className}`;
    const number = document.createElement('strong');
    number.textContent = String(value);
    const text = document.createElement('span');
    text.textContent = label;
    item.append(number, text);
    return item;
  }

  function renderStats() {
    // Pestañas (patrón ARIA tabs): una por juego online.
    const buttons = STAT_GAMES.map(({ type, label }) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.id = `stats-tab-${type}`;
      tab.className = 'stats-tab';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', 'stats-panel');
      const selected = type === state.selected;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      tab.textContent = label;
      tab.addEventListener('click', () => selectTab(type));
      return tab;
    });
    el.tabs.replaceChildren(...buttons);

    const s = statSummary(state.stats?.[state.selected]);
    el.panel.setAttribute('aria-labelledby', `stats-tab-${state.selected}`);
    const grid = document.createElement('div');
    grid.className = 'stats-grid';
    grid.append(
      statItem('Victorias', s.wins, 'is-win'),
      statItem('Derrotas', s.losses, 'is-loss'),
      statItem('Empates', s.draws, 'is-draw'),
    );
    const summary = document.createElement('p');
    summary.className = 'stats-summary';
    summary.textContent = s.total
      ? `${s.total} ${s.total === 1 ? 'partida' : 'partidas'} online · ${s.winRate}% de victorias`
      : 'Aún no has jugado partidas online. ¡Busca rival desde el juego!';
    el.panel.replaceChildren(grid, summary);
  }

  function selectTab(type, focus = false) {
    state.selected = type;
    renderStats();
    if (focus) document.getElementById(`stats-tab-${type}`)?.focus();
  }

  el.tabs.addEventListener('keydown', (event) => {
    const index = STAT_GAMES.findIndex((g) => g.type === state.selected);
    const moves = { ArrowRight: 1, ArrowLeft: -1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = STAT_GAMES[(index + moves[event.key] + STAT_GAMES.length) % STAT_GAMES.length];
    selectTab(next.type, true);
  });

  function announceAvatar(avatar) {
    window.dispatchEvent(new CustomEvent('sobremesa:avatar', { detail: { avatar } }));
  }

  async function uploadAvatar(file) {
    const problem = validateFile(file);
    if (problem) {
      showMessage(problem, true);
      return;
    }
    showMessage('Subiendo foto…');
    try {
      const image = await loadImage(file);
      const avatar = imageToAvatar(image);
      state.profile = await api()('/users/me/avatar', { method: 'PUT', body: { avatar } });
      renderAvatar();
      announceAvatar(state.profile.avatar);
      showMessage('Foto actualizada.');
    } catch (e) {
      showMessage(e.message || 'No se pudo leer la imagen.', true);
    }
  }

  async function removeAvatar() {
    try {
      state.profile = await api()('/users/me/avatar', { method: 'DELETE' });
      renderAvatar();
      announceAvatar(null);
      showMessage('Foto eliminada.');
    } catch (e) {
      showMessage(e.message, true);
    }
  }

  el.file?.addEventListener('change', () => {
    const file = el.file.files?.[0];
    el.file.value = '';
    void uploadAvatar(file);
  });
  el.remove?.addEventListener('click', () => void removeAvatar());

  async function load() {
    try {
      const [profile, stats] = await Promise.all([api()('/users/me'), api()('/games/stats')]);
      state.profile = profile;
      state.stats = stats;
      renderProfile();
      renderStats();
    } catch (e) {
      showMessage(e.message, true);
    }
  }

  const ready = load();
  return { state, ready, uploadAvatar, removeAvatar, selectTab };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      window.profilePage = initProfile();
    });
  } else {
    window.profilePage = initProfile();
  }
}

/* global module */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    initProfile,
    centerSquare,
    imageToAvatar,
    validateFile,
    statSummary,
    STAT_GAMES,
    AVATAR_SIZE,
  };
}
