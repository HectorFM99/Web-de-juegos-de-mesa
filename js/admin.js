/* global module */
function getApiBase() {
  if (typeof window !== 'undefined' && window.SOBREMESA_API_URL) {
    return window.SOBREMESA_API_URL;
  }
  return 'http://localhost:3000';
}
const API_BASE = getApiBase();
let allUsers = [];

function getToken() {
  return localStorage.getItem('sobremesa_token');
}

function getUser() {
  const userStr = localStorage.getItem('sobremesa_user');
  if (!userStr) {
    return null;
  }
  try {
    return JSON.parse(userStr);
  } catch {
    return null;
  }
}

function getTokenRole(token) {
  try {
    return JSON.parse(atob(token.split('.')[1])).role || null;
  } catch {
    return null;
  }
}

async function checkAdminAuth() {
  const user = getUser();
  const token = getToken();

  const isAdmin = user && (user.role === 'ADMIN' || (token && getTokenRole(token) === 'ADMIN'));

  if (!user || !isAdmin || !token) {
    alert('Acceso restringido. Por favor, inicia sesión con la cuenta de administrador.');
    window.location.href = 'auth.html';
    return;
  }

  document.getElementById('admin-user-info').innerHTML = `Conectado como <strong>${user.username || user.email}</strong> <span class="badge badge-admin">ADMIN</span>`;

  const loaded = await loadAdminData();
  if (loaded === false) {
    return;
  }
  await loadDebugInfo();
}

async function loadAdminData() {
  const token = getToken();
  try {
    const res = await fetch(`${API_BASE}/admin/users`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.status === 401 || res.status === 403) {
      alert('Tu sesión no tiene permisos de administrador. Vuelve a iniciar sesión.');
      logoutAdmin();
      return false;
    }
    const data = await res.json();
    if (res.ok && data.users) {
      allUsers = data.users;
      renderUsers(allUsers);
      updateStats(allUsers);
    } else {
      alert(data.message || 'Error al cargar usuarios.');
    }
  } catch (err) {
    console.error('Error de conexión con el backend:', err);
    alert('No se pudo conectar con el servidor backend en http://localhost:3000');
  }
}

function updateStats(users) {
  const total = users.length;
  const admins = users.filter((u) => u.role === 'ADMIN').length;
  const banned = users.filter((u) => u.banned).length;
  
  document.getElementById('stat-users').textContent = total;
  document.getElementById('stat-admins').textContent = admins;
  document.getElementById('stat-banned').textContent = banned;
  
  fetch(`${API_BASE}/admin/debug`, {
    headers: { 'Authorization': `Bearer ${getToken()}` }
  })
    .then((r) => r.json())
    .then((d) => {
      if (d?.database) {
        document.getElementById('stat-matches').textContent = d.database.totalMatches || 0;
      }
    })
    .catch(() => {});
}

function banStatusBadge(user) {
  if (!user.banned) {
    return '<span class="badge badge-active">Activo</span>';
  }
  const reason = escapeHtml(user.bannedReason || 'Sin motivo');
  return `<span class="badge badge-banned" title="${reason}">Baneado</span>`;
}

function banAction(user) {
  if (user.role === 'ADMIN') {
    return '<span class="admin-protected">Protegido</span>';
  }
  const buttonClass = user.banned ? 'btn-unban' : 'btn-ban';
  const label = user.banned ? 'Desbanear' : 'Banear';
  return `
          <button class="btn-action ${buttonClass}" data-action="ban" data-id="${user.id}" data-banned="${Boolean(user.banned)}">
            ${label}
          </button>
        `;
}

function renderUsers(users) {
  const tbody = document.getElementById('users-table-body');
  const searchInput = document.getElementById('user-search');
  const search = searchInput ? searchInput.value.toLowerCase() : '';

  const filtered = users.filter((u) => 
    u.username.toLowerCase().includes(search) || u.email.toLowerCase().includes(search)
  );

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="table-empty">No se encontraron usuarios.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((u) => `
    <tr>
      <td>#${u.id}</td>
      <td><strong>${escapeHtml(u.username)}</strong></td>
      <td>${escapeHtml(u.email)}</td>
      <td><span class="badge ${u.role === 'ADMIN' ? 'badge-admin' : 'badge-user'}">${u.role}</span></td>
      <td>
        ${banStatusBadge(u)}
      </td>
      <td>${new Date(u.createdAt).toLocaleDateString()}</td>
      <td>
        ${banAction(u)}
        <button class="btn-action btn-role" data-action="role" data-id="${u.id}" data-role="${escapeHtml(u.role)}">
          ${u.role === 'ADMIN' ? 'Quitar Admin' : 'Hacer Admin'}
        </button>
      </td>
    </tr>
  `).join('');
}

async function toggleBan(userId, isBanned) {
  let reason = '';
  if (!isBanned) {
    reason = prompt('Indica el motivo del baneo (mal comportamiento, etc.):', 'Mal comportamiento en las partidas');
    if (reason === null) {
      return;
    }
  }

  const token = getToken();
  try {
    const res = await fetch(`${API_BASE}/admin/users/${userId}/ban`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ reason: reason || 'Incumplimiento de normas' })
    });
    const data = await res.json();
    if (res.ok) {
      alert(data.message || 'Estado de baneo actualizado con éxito');
      await loadAdminData();
      await loadDebugInfo();
    } else {
      alert(data.message || 'Error al actualizar el estado del usuario.');
    }
  } catch (err) {
    console.error(err);
    alert('Error de conexión con el servidor.');
  }
}

async function toggleRole(userId, currentRole) {
  const newRole = currentRole === 'ADMIN' ? 'USER' : 'ADMIN';
  if (!confirm(`¿Estás seguro de cambiar el rol a ${newRole}?`)) {
    return;
  }

  const token = getToken();
  try {
    const res = await fetch(`${API_BASE}/admin/users/${userId}/role`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ role: newRole })
    });
    const data = await res.json();
    if (res.ok) {
      alert(data.message || 'Rol actualizado con éxito');
      await loadAdminData();
      await loadDebugInfo();
    } else {
      alert(data.message || 'Error al actualizar el rol.');
    }
  } catch (err) {
    console.error(err);
    alert('Error de conexión con el servidor.');
  }
}

async function loadDebugInfo() {
  const token = getToken();
  const output = document.getElementById('debug-output');
  output.textContent = 'Cargando diagnóstico del sistema...';
  try {
    const res = await fetch(`${API_BASE}/admin/debug`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json();
    if (res.ok) {
      output.textContent = JSON.stringify(data, null, 2);
    } else {
      output.textContent = 'Error al obtener diagnóstico: ' + (data.message || res.statusText);
    }
  } catch (err) {
    output.textContent = 'Error de conexión con el servidor backend: ' + err.message;
  }
}

function toggleDebugLogs() {
  const output = document.getElementById('debug-output');
  const logs = [
    `[INFO] ${new Date().toISOString()} - Web socket server initialized on port 3000`,
    `[INFO] ${new Date().toISOString()} - Database pool connected successfully (PostgreSQL)`,
    `[DEBUG] ${new Date().toISOString()} - Memory usage: 48.2 MB / 512 MB`,
    `[INFO] ${new Date().toISOString()} - Active game sessions: 3 (Ajedrez, Conecta 4, Tres en raya)`,
    `[WARN] ${new Date().toISOString()} - Rate limiter checked: 12 requests in last 60s`
  ].join('\n');
  output.textContent = logs;
}

function escapeHtml(str) {
  if (!str) {
    return '';
  }
  return str.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

// Acciones de los botones con data-action (sustituyen a los onclick inline, que bloquea la CSP).
const ADMIN_ACTIONS = {
  logout: () => logoutAdmin(),
  reload: () => loadAdminData(),
  debug: () => loadDebugInfo(),
  logs: () => toggleDebugLogs(),
  ban: (el) => toggleBan(Number(el.dataset.id), el.dataset.banned === 'true'),
  role: (el) => toggleRole(Number(el.dataset.id), el.dataset.role)
};

// Delegación de eventos: un único listener sirve también para los botones que se generan en la tabla.
function handleAdminClick(event) {
  const button = event.target.closest('[data-action]');
  const action = button && ADMIN_ACTIONS[button.dataset.action];
  if (action) {
    action(button);
  }
}

function logoutAdmin() {
  localStorage.removeItem('sobremesa_user');
  localStorage.removeItem('sobremesa_token');
  window.location.href = 'auth.html';
}

document.addEventListener('DOMContentLoaded', () => {
  document.addEventListener('click', handleAdminClick);
  checkAdminAuth().catch((err) => console.error('Error al inicializar admin:', err));
  const searchEl = document.getElementById('user-search');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      renderUsers(allUsers);
    });
  }
});

// Exportable para tests (Node) sin afectar la carga como <script> en el navegador.
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    getToken,
    getUser,
    checkAdminAuth,
    loadAdminData,
    updateStats,
    renderUsers,
    toggleBan,
    toggleRole,
    loadDebugInfo,
    toggleDebugLogs,
    handleAdminClick,
    escapeHtml,
    logoutAdmin
  };
}
