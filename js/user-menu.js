/**
 * Menú de usuario de la cabecera: un botón redondo con la foto (o la inicial)
 * que despliega «Mi perfil», «Panel admin» (solo ADMIN) y «Cerrar sesión».
 * Se monta en cualquier página que tenga <div id="user-menu"></div>.
 *
 * La foto se guarda en caché en localStorage (sobremesa_avatar) para pintarla
 * al instante y se actualiza con GET /users/me si la API está disponible.
 * El perfil avisa de un cambio de foto con el evento `sobremesa:avatar`.
 */

const AVATAR_CACHE_KEY = 'sobremesa_avatar';

function readUser() {
  try {
    return JSON.parse(localStorage.getItem('sobremesa_user') || 'null');
  } catch {
    return null;
  }
}

/** Ruta a otra página según estemos en la raíz o dentro de /html/. */
function pagePath(page) {
  const inHtmlDir = window.location?.pathname?.includes('/html/');
  return inHtmlDir ? page : `html/${page}`;
}

/** Pinta la foto o, si no hay, la inicial del usuario dentro de `target`. */
function renderAvatar(target, user, avatar) {
  if (avatar) {
    const img = document.createElement('img');
    img.src = avatar;
    img.alt = '';
    target.replaceChildren(img);
  } else {
    target.textContent = (user?.username || '?').charAt(0).toUpperCase();
  }
}

function initUserMenu() {
  const root = document.getElementById('user-menu');
  const user = readUser();
  if (!root || !user) return null;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'user-menu-button';
  button.setAttribute('aria-haspopup', 'true');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'user-menu-list');
  button.setAttribute('aria-label', `Menú de ${user.username}`);
  renderAvatar(button, user, localStorage.getItem(AVATAR_CACHE_KEY));

  const list = document.createElement('div');
  list.id = 'user-menu-list';
  list.className = 'user-menu-list';
  list.hidden = true;

  const name = document.createElement('p');
  name.className = 'user-menu-name';
  name.textContent = user.username;

  const profile = document.createElement('a');
  profile.href = pagePath('perfil.html');
  profile.textContent = 'Mi perfil';
  list.append(name, profile);

  if (user.role === 'ADMIN') {
    const admin = document.createElement('a');
    admin.href = pagePath('admin.html');
    admin.textContent = 'Panel admin';
    list.append(admin);
  }

  const logout = document.createElement('button');
  logout.type = 'button';
  logout.textContent = 'Cerrar sesión';
  logout.addEventListener('click', () => {
    localStorage.removeItem(AVATAR_CACHE_KEY);
    window.logout?.();
  });
  list.append(logout);

  root.replaceChildren(button, list);

  function setOpen(open) {
    list.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  }

  button.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(list.hidden);
  });
  document.addEventListener('click', (event) => {
    if (!list.hidden && !root.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !list.hidden) {
      setOpen(false);
      button.focus();
    }
  });

  function updateAvatar(avatar) {
    if (avatar) localStorage.setItem(AVATAR_CACHE_KEY, avatar);
    else localStorage.removeItem(AVATAR_CACHE_KEY);
    renderAvatar(button, user, avatar);
  }

  window.addEventListener('sobremesa:avatar', (event) => updateAvatar(event.detail?.avatar ?? null));

  const ready = window.sobremesaApi
    ? window.sobremesaApi
        .request('/users/me')
        .then((profileData) => updateAvatar(profileData.avatar ?? null))
        .catch(() => {})
    : Promise.resolve();

  return { root, button, list, setOpen, updateAvatar, ready };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      window.userMenu = initUserMenu();
    });
  } else {
    window.userMenu = initUserMenu();
  }
}

/* global module */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { initUserMenu, renderAvatar, pagePath, AVATAR_CACHE_KEY };
}
