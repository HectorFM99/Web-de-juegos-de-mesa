/**
 * Multijugador: cliente de la API de partidas y sincronización en tiempo real.
 *
 * - El backend (NestJS) es la única fuente de verdad: crea partidas, valida
 *   jugadas y guarda el chat.
 * - Supabase Realtime solo se usa como canal de avisos (Broadcast): cuando un
 *   jugador mueve o escribe, avisa por el canal `game:<uuid>` y el otro vuelve
 *   a pedir el estado al backend. No se lee ninguna tabla desde el navegador.
 * - Si Supabase no está disponible, se consulta al backend cada pocos segundos.
 */

const SUPABASE_URL = 'https://xxeeoephfrtdzuxckbto.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_K5m5VrCCvvG3o0DsYn1sIQ_cjIfpTn7';
const POLL_INTERVAL_MS = 3000;
const BROADCAST_EVENT = 'update';

let supabaseClient = null;

function apiBase() {
  return window.SOBREMESA_API_URL || 'http://localhost:3000';
}

/** Cliente de Supabase (creado una vez) o null si la librería no se cargó. */
function getSupabase() {
  if (!supabaseClient && window.supabase?.createClient) {
    supabaseClient = window.supabase.createClient(
      window.SOBREMESA_SUPABASE_URL || SUPABASE_URL,
      window.SOBREMESA_SUPABASE_PUBLISHABLE_KEY || SUPABASE_PUBLISHABLE_KEY,
    );
  }
  return supabaseClient;
}

/** Convierte el `message` de un error de NestJS (texto o lista) en texto. */
function errorMessage(data, fallback) {
  const message = data?.message;
  if (Array.isArray(message)) return message.join('. ');
  return message || fallback;
}

/** Llamada autenticada a la API. Lanza Error con el mensaje del servidor si falla. */
async function apiRequest(path, { method = 'GET', body } = {}) {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) {
    throw new Error('Debes iniciar sesión para jugar online');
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
    throw new Error(errorMessage(data, `Error ${response.status} del servidor`));
  }
  return data;
}

const createGame = (gameType) => apiRequest('/games', { method: 'POST', body: { gameType } });
const joinGame = (gameId) => apiRequest(`/games/${encodeURIComponent(gameId)}/join`, { method: 'POST' });
const getGame = (gameId) => apiRequest(`/games/${encodeURIComponent(gameId)}`);
const getActiveGames = () => apiRequest('/games');
const submitMove = (gameId, position) =>
  apiRequest('/games/move', { method: 'POST', body: { gameId, position } });
const resignGame = (gameId) => apiRequest(`/games/${encodeURIComponent(gameId)}/resign`, { method: 'PATCH' });
const sendMessage = (gameId, message) =>
  apiRequest(`/games/${encodeURIComponent(gameId)}/messages`, { method: 'POST', body: { message } });
const getMessages = (gameId) => apiRequest(`/games/${encodeURIComponent(gameId)}/messages`);

/**
 * Consulta periódica al backend: llama a onChange('game' | 'chat') cuando
 * cambia la partida (updatedAt) o llega un mensaje nuevo (último id).
 */
function startPolling(gameId, onChange, intervalMs = POLL_INTERVAL_MS) {
  let stopped = false;
  let lastUpdate = null;
  let lastMessageId = null;
  let timer = null;

  const poll = async () => {
    try {
      const [game, messages] = await Promise.all([getGame(gameId), getMessages(gameId)]);
      if (stopped) return;
      if (lastUpdate !== null && game.updatedAt !== lastUpdate) onChange('game');
      lastUpdate = game.updatedAt;
      const latestId = messages.at(-1)?.id ?? 0;
      if (lastMessageId !== null && latestId !== lastMessageId) onChange('chat');
      lastMessageId = latestId;
    } catch (e) {
      console.error('Error consultando la partida:', e);
    }
    if (!stopped) timer = setTimeout(poll, intervalMs);
  };

  void poll();

  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/**
 * Se suscribe a los avisos de una partida. Devuelve:
 *  - notify(kind): avisa al rival de que algo cambió ('game' o 'chat').
 *  - stop(): cancela la suscripción.
 * onChange(kind) se llama cuando el rival avisa (o el polling detecta cambios).
 */
function subscribe(gameId, onChange, { intervalMs = POLL_INTERVAL_MS } = {}) {
  let stopPolling = null;
  const fallbackToPolling = () => {
    stopPolling ??= startPolling(gameId, onChange, intervalMs);
  };

  const supabase = getSupabase();
  let channel = null;

  if (supabase) {
    try {
      channel = supabase
        .channel(`game:${gameId}`, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: BROADCAST_EVENT }, (message) => onChange(message.payload?.kind || 'game'))
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            console.warn(`Realtime no disponible (${status}); se consulta al servidor periódicamente.`);
            fallbackToPolling();
          }
        });
    } catch (e) {
      console.error('Error conectando a Supabase Realtime:', e);
      channel = null;
    }
  }
  if (!channel) fallbackToPolling();

  return {
    get realtime() {
      return Boolean(channel) && !stopPolling;
    },
    notify(kind) {
      if (!channel) return;
      Promise.resolve(channel.send({ type: 'broadcast', event: BROADCAST_EVENT, payload: { kind } })).catch((e) =>
        console.error('Error enviando aviso por Realtime:', e),
      );
    },
    stop() {
      stopPolling?.();
      if (channel) supabase.removeChannel(channel);
      channel = null;
    },
  };
}

const multiplayer = {
  apiRequest,
  createGame,
  joinGame,
  getGame,
  getActiveGames,
  submitMove,
  resignGame,
  sendMessage,
  getMessages,
  subscribe,
  startPolling,
};

if (typeof window !== 'undefined') {
  window.multiplayer = multiplayer;
}

/* global module */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = multiplayer;
}
