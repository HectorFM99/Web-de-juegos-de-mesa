/**
 * Multijugador - Sistema de juego online usando Supabase Realtime
 * 
 * Este módulo maneja:
 * - Creación de partidas
 * - Unión a partidas
 * - Sincronización de estado en tiempo real vía WebSocket (Supabase Realtime)
 * - Turnos entre jugadores
 * - Chat de texto dentro de las partidas
 */

// Configuración de Supabase - Proyecto La_Sobremesa
const SUPABASE_URL = window.SOBREMESA_SUPABASE_URL || 'https://xxeeoephfrtdzuxckbto.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = window.SOBREMESA_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_K5m5VrCCvvG3o0DsYn1sIQ_cjIfpTn7';

// Dirección de la API (auto-resuelta: localhost:3000 en local, Render en producción)
const LOCAL_API_URL = 'http://localhost:3000';
const PRODUCTION_API_URL = 'https://web-de-juegos-de-mesa.onrender.com';
const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', ''];

function resolveApiBase(hostname) {
  return LOCAL_HOSTNAMES.includes(hostname) ? LOCAL_API_URL : PRODUCTION_API_URL;
}

// getApiBase() disponible globalmente para este módulo (multiplayer.js es autónomo).
if (typeof window.getApiBase !== 'function') {
  window.getApiBase = function () {
    return window.SOBREMESA_API_URL || resolveApiBase(window.location?.hostname || '');
  };
}

let supabase = null;
let realtimeChannel = null;
let messagesChannel = null;
let currentGameId = null;

/**
 * Inicializar conexión a Supabase con Realtime
 */
function initSupabase() {
  if (typeof window.supabase === 'undefined' || !window.supabase) {
    console.warn('Supabase JS client no está cargado. Usando polling como fallback.');
    return false;
  }

  supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
  return true;
}

/**
 * Crear una nueva partida
 */
async function createGame(gameType, boardState) {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) {
    alert('Debes iniciar sesión para crear una partida');
    return null;
  }

  const apiBase = window.getApiBase();
  const response = await fetch(`${apiBase}/games`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      gameType,
      boardState: typeof boardState === 'string' ? boardState : JSON.stringify(boardState)
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Error creando la partida');
  }

  currentGameId = data.gameId;
  return data;
}

/**
 * Unirse a una partida existente
 */
async function joinGame(gameId) {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) {
    alert('Debes iniciar sesión para unirte a una partida');
    return null;
  }

  const apiBase = window.getApiBase();
  const response = await fetch(`${apiBase}/games/${gameId}/join`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    }
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Error uniéndose a la partida');
  }

  currentGameId = gameId;
  return data;
}

/**
 * Obtener estado de la partida
 */
async function getGame(gameId) {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) return null;

  const apiBase = window.getApiBase();
  const response = await fetch(`${apiBase}/games/${gameId}`, {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });

  const data = await response.json();
  return response.ok ? data : null;
}

/**
 * Obtener partidas activas del usuario
 */
async function getActiveGames() {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) return [];

  const apiBase = window.getApiBase();
  const response = await fetch(`${apiBase}/games`, {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });

  const data = await response.json();
  return response.ok ? data : [];
}

/**
 * Enviar una jugada
 */
async function submitMove(gameId, playerId, moveData) {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) {
    console.error('No hay token de autenticación');
    return null;
  }

  const apiBase = window.getApiBase();
  const response = await fetch(`${apiBase}/games/move`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      gameId,
      playerId,
      moveData: typeof moveData === 'string' ? moveData : JSON.stringify(moveData)
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Error enviando jugada');
  }

  return data;
}

/**
 * Enviar mensaje de chat
 */
async function sendMessage(gameId, message) {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) {
    console.error('No hay token de autenticación');
    return null;
  }

  const apiBase = window.getApiBase();
  const response = await fetch(`${apiBase}/games/${gameId}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      gameId,
      message
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || 'Error enviando mensaje');
  }

  return data;
}

/**
 * Obtener mensajes de chat de una partida
 */
async function getMessages(gameId) {
  const token = localStorage.getItem('sobremesa_token');
  if (!token) return [];

  const apiBase = window.getApiBase();
  const response = await fetch(`${apiBase}/games/${gameId}/messages`, {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });

  const data = await response.json();
  return response.ok ? data : [];
}

/**
 * Suscribirse a cambios en tiempo real de la partida (tablero + turno)
 */
async function subscribeToGameUpdates(gameId, callback) {
  if (!supabase) {
    console.warn('Supabase no inicializado, usando polling como fallback');
    return subscribePolling(gameId, callback);
  }

  try {
    realtimeChannel = supabase
      .channel(`game-${gameId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'games',
          filter: `id=eq.${gameId}`,
        },
        (payload) => {
          console.log('Realtime update:', payload);
          callback(payload.new || payload.record);
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log(`Suscrito a cambios de la partida ${gameId}`);
        } else if (status === 'CHANNEL_ERROR') {
          console.error('Error de canal, usando polling');
          subscribePolling(gameId, callback);
        }
      });

    return () => {
      if (realtimeChannel) {
        supabase.removeChannel(realtimeChannel);
        realtimeChannel = null;
      }
    };
  } catch (e) {
    console.error('Error conectando a Supabase Realtime:', e);
    return subscribePolling(gameId, callback);
  }
}

/**
 * Suscribirse a nuevos mensajes de chat en tiempo real
 */
async function subscribeToMessages(gameId, callback) {
  if (!supabase) {
    return subscribeMessagesPolling(gameId, callback);
  }

  try {
    messagesChannel = supabase
      .channel(`messages-${gameId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `gameId=eq.${gameId}`,
        },
        (payload) => {
          console.log('Nuevo mensaje:', payload);
          callback(payload.new || payload.record);
        }
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR') {
          console.error('Error de canal de mensajes, usando polling');
          subscribeMessagesPolling(gameId, callback);
        }
      });

    return () => {
      if (messagesChannel) {
        supabase.removeChannel(messagesChannel);
        messagesChannel = null;
      }
    };
  } catch (e) {
    console.error('Error conectando a Supabase Realtime para mensajes:', e);
    return subscribeMessagesPolling(gameId, callback);
  }
}

/**
 * Fallback: suscribirse a cambios de partida usando polling
 */
async function subscribePolling(gameId, callback) {
  let lastUpdate = 0;

  const poll = async () => {
    try {
      const game = await getGame(gameId);
      if (game && game.updatedAt > lastUpdate) {
        lastUpdate = game.updatedAt;
        callback(game);
      }
    } catch (e) {
      console.error('Error en polling:', e);
    }

    if (currentGameId === gameId) {
      setTimeout(poll, 2000);
    }
  };

  poll();

  return () => {
    currentGameId = null;
  };
}

/**
 * Fallback: suscribirse a nuevos mensajes usando polling
 */
async function subscribeMessagesPolling(gameId, callback) {
  let lastMessageId = 0;

  const poll = async () => {
    try {
      const messages = await getMessages(gameId);
      if (messages.length > 0) {
        const latest = messages[messages.length - 1];
        if (latest.id > lastMessageId) {
          lastMessageId = latest.id;
          callback(latest);
        }
      }
    } catch (e) {
      console.error('Error en polling de mensajes:', e);
    }

    if (currentGameId === gameId) {
      setTimeout(poll, 3000);
    }
  };

  poll();

  return () => {
    currentGameId = null;
  };
}

/**
 * Abandonar partida y limpiar estado
 */
async function leaveGame() {
  currentGameId = null;
  if (realtimeChannel && supabase) {
    supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
  if (messagesChannel && supabase) {
    supabase.removeChannel(messagesChannel);
    messagesChannel = null;
  }
}

// Exportar funciones para uso global
window.multiplayer = {
  initSupabase,
  createGame,
  joinGame,
  getGame,
  getActiveGames,
  submitMove,
  sendMessage,
  getMessages,
  subscribeToGameUpdates,
  subscribeToMessages,
  leaveGame,
  get currentGameId() { return currentGameId; },
  set currentGameId(id) { currentGameId = id; }
};