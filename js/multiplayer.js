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

/** Llamada autenticada a la API (js/api.js). */
function apiRequest(path, options) {
  return window.sobremesaApi.request(path, options);
}

const id = (gameId) => encodeURIComponent(gameId);

const createGame = (gameType) => apiRequest('/games', { method: 'POST', body: { gameType } });
const joinGame = (gameId) => apiRequest(`/games/${id(gameId)}/join`, { method: 'POST' });
/** Con `final` se puede ver una partida terminada (solo quien estaba dentro al terminar). */
const getGame = (gameId, { final = false } = {}) =>
  apiRequest(`/games/${id(gameId)}${final ? '?final=1' : ''}`);
const getActiveGames = () => apiRequest('/games');
const getStats = () => apiRequest('/games/stats');
/** Busca rival. Mientras se espera, se vuelve a llamar con la partida de espera para mantenerla viva. */
const findMatch = (gameType, waitingGameId) =>
  apiRequest('/games/matchmaking', {
    method: 'POST',
    body: waitingGameId ? { gameType, waitingGameId } : { gameType },
  });
/**
 * `from` (casilla de origen) solo se envía en los juegos que mueven fichas (damas y
 * ajedrez) y `promotion` (q, r, b o n) cuando un peón corona en ajedrez.
 */
const submitMove = (gameId, position, from, promotion) => {
  const body = { gameId, position };
  if (from !== undefined) body.from = from;
  if (promotion !== undefined) body.promotion = promotion;
  return apiRequest('/games/move', { method: 'POST', body });
};
const resignGame = (gameId) => apiRequest(`/games/${id(gameId)}/resign`, { method: 'PATCH' });
const sendMessage = (gameId, message) =>
  apiRequest(`/games/${id(gameId)}/messages`, { method: 'POST', body: { message } });
const getMessages = (gameId) => apiRequest(`/games/${id(gameId)}/messages`);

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
      const [game, messages] = await Promise.all([getGame(gameId, { final: true }), getMessages(gameId)]);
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
  getStats,
  findMatch,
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
