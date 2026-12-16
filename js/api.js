/**
 * Cliente de la API de La Sobremesa: añade el token de sesión, envía JSON y
 * convierte las respuestas de error en Error con el mensaje del servidor y su
 * código HTTP (`error.status`). Lo usan multiplayer.js, user-menu.js y profile.js.
 */

function apiBase() {
  return window.SOBREMESA_API_URL || 'http://localhost:3000';
}

/** Convierte el `message` de un error de NestJS (texto o lista) en texto. */
function errorMessage(data, fallback) {
  const message = data?.message;
  if (Array.isArray(message)) return message.join('. ');
  return message || fallback;
}

async function apiRequest(path, { method = 'GET', body } = {}) {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) {
    const error = new Error('Debes iniciar sesión');
    error.status = 401;
    throw error;
  }

  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${apiBase()}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const error = new Error(errorMessage(data, `Error ${response.status} del servidor`));
    error.status = response.status;
    throw error;
  }
  return data;
}

if (typeof window !== 'undefined') {
  window.sobremesaApi = { request: apiRequest };
}

/* global module */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { apiRequest, errorMessage };
}
