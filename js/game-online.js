/**
 * Integración de multijugador en los juegos.
 * Se carga en html/tres-en-raya.html y html/conecta-4.html cuando en modo online.
 * 
 * Maneja:
 * - Crear/unirse a partidas
 * - Sincronizar estado del tablero con Supabase Realtime
 * - Chat integrado
 * - Turnos validados en el servidor
 */

let onlineGame = {
  gameId: null,
  gameType: null,
  userId: null,
  isPlayer1: false,
  unsubscribe: null,
  unsubscribeChat: null,
  chatContainer: null,
  messagesDiv: null,
  inputDiv: null,
};

/**
 * Inicializar Supabase Realtime en la página de juego.
 */
function initOnlineMode() {
  if (typeof window.multiplayer === 'undefined') {
    console.error('multiplayer.js no está cargado');
    return false;
  }

  const success = window.multiplayer.initSupabase();
  if (!success) {
    console.warn('Supabase no disponible, usando polling');
  }

  const user = JSON.parse(localStorage.getItem('sobremesa_user') || '{}');
  onlineGame.userId = user.id;

  return true;
}

/**
 * Crear una nueva partida online.
 */
async function createOnlineGame(gameType) {
  try {
    // Inicializar Supabase si no está listo
    if (!window.multiplayer?.currentGameId) {
      initOnlineMode();
    }

    const getState = window.getState || (() => null);
    const initialState = getState?.();

    if (!initialState) {
      console.error('No se pudo obtener el estado inicial del juego');
      return null;
    }

    const result = await window.multiplayer.createGame(
      gameType.toUpperCase().replace(/-/g, '_'),
      JSON.stringify(initialState)
    );

    if (result) {
      onlineGame.gameId = result.gameId;
      onlineGame.gameType = gameType;
      onlineGame.isPlayer1 = true;
      
      // Actualizar UI
      showOnlineGameUI();
      
      subscribeToGameUpdates();
      subscribeToChat();
      return result;
    }
  } catch (e) {
    console.error('Error creando partida online:', e);
    alert(e.message);
  }

  return null;
}

/**
 * Unirse a una partida existente.
 */
async function joinOnlineGame(gameId) {
  try {
    // Inicializar Supabase si no está listo
    if (!window.multiplayer?.currentGameId) {
      initOnlineMode();
    }

    const result = await window.multiplayer.joinGame(gameId);

    if (result) {
      onlineGame.gameId = gameId;
      onlineGame.gameType = result.gameType;
      onlineGame.isPlayer1 = false;
      
      // Cargar el estado inicial de la partida
      const gameState = await window.multiplayer.getGame(gameId);
      if (gameState && gameState.boardState) {
        renderGameFromState(gameState.boardState);
      }

      // Actualizar UI
      showOnlineGameUI();

      subscribeToGameUpdates();
      subscribeToChat();
      return result;
    }
  } catch (e) {
    console.error('Error uniéndose a partida:', e);
    alert(e.message);
  }

  return null;
}

/**
 * Suscribirse a cambios del tablero en tiempo real.
 */
function subscribeToGameUpdates() {
  if (!onlineGame.gameId) return;

  onlineGame.unsubscribe = window.multiplayer.subscribeToGameUpdates(
    onlineGame.gameId,
    (updatedGame) => {
      if (updatedGame.boardState) {
        renderGameFromState(updatedGame.boardState);
      }
    }
  );
}

/**
 * Suscribirse a nuevos mensajes de chat.
 */
function subscribeToChat() {
  if (!onlineGame.gameId) return;

  // Cargar mensajes históricos
  loadChatHistory();

  // Suscribirse a nuevos mensajes
  onlineGame.unsubscribeChat = window.multiplayer.subscribeToMessages(
    onlineGame.gameId,
    (newMessage) => {
      if (newMessage && onlineGame.messagesDiv) {
        const msgEl = createChatMessageElement(newMessage);
        onlineGame.messagesDiv.appendChild(msgEl);
        onlineGame.messagesDiv.scrollTop = onlineGame.messagesDiv.scrollHeight;
      }
    }
  );
}

/**
 * Cargar mensajes históricos.
 */
async function loadChatHistory() {
  if (!onlineGame.gameId || !onlineGame.messagesDiv) return;

  try {
    const messages = await window.multiplayer.getMessages(onlineGame.gameId);
    onlineGame.messagesDiv.replaceChildren();
    messages.forEach((msg) => {
      const msgEl = createChatMessageElement(msg);
      onlineGame.messagesDiv.appendChild(msgEl);
    });
    onlineGame.messagesDiv.scrollTop = onlineGame.messagesDiv.scrollHeight;
  } catch (e) {
    console.error('Error cargando mensajes:', e);
  }
}

/**
 * Crear elemento DOM para un mensaje de chat.
 */
function createChatMessageElement(msg) {
  const div = document.createElement('div');
  div.className = 'chat-message';
  div.style.marginBottom = '8px';
  div.style.paddingBottom = '8px';
  div.style.borderBottom = '1px solid #ddd';

  const user = msg.user?.username || 'Usuario';
  const time = new Date(msg.createdAt).toLocaleTimeString();

  div.innerHTML = `
    <strong>${user}</strong> <small style="color: #666;">${time}</small><br>
    <span style="color: #333;">${escapeHtml(msg.message)}</span>
  `;

  return div;
}

/**
 * Escapar HTML para prevenir XSS.
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Enviar un mensaje de chat.
 */
async function sendChatMessage(text) {
  if (!onlineGame.gameId || !text.trim()) return;

  try {
    await window.multiplayer.sendMessage(onlineGame.gameId, text);
  } catch (e) {
    console.error('Error enviando mensaje:', e);
  }
}

/**
 * Mostrar UI de partida online (ocultar lobby, mostrar chat).
 */
function showOnlineGameUI() {
  const panel = document.getElementById('online-panel');
  const lobby = document.getElementById('online-lobby');
  const game = document.getElementById('online-game');
  const gameCode = document.getElementById('online-game-code');
  const msgDiv = document.getElementById('online-messages');

  if (panel) {
    panel.hidden = false;
    panel.style.display = 'block';
  }
  if (lobby) {
    lobby.hidden = true;
    lobby.style.display = 'none';
  }
  if (game) {
    game.hidden = false;
    game.style.display = 'flex';
  }
  if (gameCode) {
    gameCode.textContent = onlineGame.gameId || '-';
  }
  if (msgDiv) {
    onlineGame.messagesDiv = msgDiv;
  }
}

/**
 * Renderizar el juego desde un estado remoto.
 */
function renderGameFromState(boardState) {
  const gameType = onlineGame.gameType;
  if (!gameType) return;

  // Mapear tipo de juego a función render
  const renderFuncs = {
    'tic-tac-toe': window.renderTicTacToe,
    'connect-four': window.renderConnectFour,
  };

  const renderFunc = renderFuncs[gameType];
  if (typeof renderFunc === 'function') {
    renderFunc(boardState);
  }
}

/**
 * Enviar una jugada al servidor.
 */
async function submitOnlineMove() {
  if (!onlineGame.gameId) return;

  try {
    const getState = window.getState || (() => null);
    const currentState = getState?.();

    if (!currentState) {
      console.error('No se pudo obtener el estado actual del juego');
      return;
    }

    await window.multiplayer.submitMove(
      onlineGame.gameId,
      onlineGame.userId,
      { boardState: currentState }
    );
  } catch (e) {
    console.error('Error enviando jugada:', e);
    alert(e.message);
  }
}

/**
 * Abandonar la partida.
 */
async function leaveOnlineGame() {
  if (!onlineGame.gameId) return;

  try {
    // Avisar al servidor del abandono (opcional)
    // await window.multiplayer.resignGame(onlineGame.gameId);
  } catch (e) {
    console.error('Error abandonando partida:', e);
  }

  // Limpiar suscripciones
  if (typeof onlineGame.unsubscribe === 'function') {
    onlineGame.unsubscribe();
  }
  if (typeof onlineGame.unsubscribeChat === 'function') {
    onlineGame.unsubscribeChat();
  }

  onlineGame = {
    gameId: null,
    gameType: null,
    userId: null,
    isPlayer1: false,
    unsubscribe: null,
    unsubscribeChat: null,
    chatContainer: null,
    messagesDiv: null,
    inputDiv: null,
  };
}

// Exportar funciones globales
window.initOnlineMode = initOnlineMode;
window.createOnlineGame = createOnlineGame;
window.joinOnlineGame = joinOnlineGame;
window.submitOnlineMove = submitOnlineMove;
window.sendChatMessage = sendChatMessage;
window.leaveOnlineGame = leaveOnlineGame;
window.loadChatHistory = loadChatHistory;
window.showOnlineGameUI = showOnlineGameUI;
window.renderGameFromState = renderGameFromState;

// Auto-inicializar cuando se carga
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      // Buscar si hay un panel online en la página
      if (document.getElementById('online-panel')) {
        initOnlineMode();
      }
    });
  } else {
    if (document.getElementById('online-panel')) {
      initOnlineMode();
    }
  }
}
