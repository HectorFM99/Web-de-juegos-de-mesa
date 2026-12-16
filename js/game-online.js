/**
 * Modo online de Tres en raya y Conecta 4.
 *
 * Usa window.multiplayer (js/multiplayer.js) para hablar con el backend y
 * window.sobremesaBoard (js/game.js) para pintar el tablero que devuelve el
 * servidor. El servidor valida cada jugada; aquí solo se muestra el estado.
 */

const ONLINE_GAMES = {
  'tic-tac-toe': {
    type: 'TIC_TAC_TOE',
    render: 'renderTicTacToe',
    pieces: ['X', 'O'],
    labels: { X: 'X', O: 'O' },
  },
  'connect-four': {
    type: 'CONNECT_FOUR',
    render: 'renderConnectFour',
    pieces: ['red', 'yellow'],
    labels: { red: 'rojas', yellow: 'amarillas' },
  },
};

const ELEMENT_IDS = {
  toggle: 'online-toggle',
  panel: 'online-panel',
  lobby: 'online-lobby',
  create: 'online-create',
  joinForm: 'online-join-form',
  joinInput: 'online-game-id',
  error: 'online-error',
  game: 'online-game',
  code: 'online-game-code',
  copy: 'online-copy',
  leave: 'online-leave',
  players: 'online-players',
  messages: 'online-messages',
  chatForm: 'online-chat-form',
  chatInput: 'online-message-input',
};

/** Texto de estado para la partida tal como la devuelve GET /games/:id. */
function statusText(game, config) {
  const board = game.boardState || {};
  const myPiece = config.pieces[game.myIndex];
  const label = (piece) => config.labels[piece];

  if (game.status === 'WAITING') return 'Esperando rival… comparte el código de la partida.';
  if (game.status === 'PLAYING') {
    return game.isMyTurn ? `Tu turno (juegas con ${label(myPiece)})` : 'Turno del rival…';
  }
  if (board.winner) return board.winner === myPiece ? '¡Has ganado!' : 'Has perdido. ¡A por la revancha!';
  if (board.done) return 'Empate. ¡Una revancha!';
  return 'Partida terminada por abandono.';
}

function playersText(game) {
  const p1 = game.players?.player1?.username || '—';
  const p2 = game.players?.player2?.username || 'esperando…';
  return `${p1} contra ${p2}`;
}

function currentUserId() {
  try {
    return JSON.parse(localStorage.getItem('sobremesa_user') || '{}').id ?? null;
  } catch {
    return null;
  }
}

/** Elemento <li> de un mensaje de chat. Todo el texto va por textContent (sin HTML). */
function chatMessageElement(msg, myUserId) {
  const item = document.createElement('li');
  item.className = msg.user?.id === myUserId ? 'chat-message is-mine' : 'chat-message';

  const author = document.createElement('strong');
  author.textContent = msg.user?.username || 'Jugador';
  const time = document.createElement('time');
  time.textContent = new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const text = document.createElement('p');
  text.textContent = msg.message;

  item.append(author, time, text);
  return item;
}

/**
 * Conecta el panel online de la página. Devuelve el controlador (útil en tests)
 * o null si la página no tiene modo online.
 */
function initOnline() {
  const config = ONLINE_GAMES[document.body?.dataset?.game];
  const mp = window.multiplayer;
  const boardApi = window.sobremesaBoard;
  const el = Object.fromEntries(
    Object.entries(ELEMENT_IDS).map(([key, id]) => [key, document.getElementById(id)]),
  );
  if (!config || !mp || !boardApi || !el.panel) return null;

  const resetButton = document.getElementById('reset');
  const session = { gameId: null, game: null, subscription: null, busy: false };

  function showError(message = '') {
    if (el.error) {
      el.error.textContent = message;
      el.error.hidden = !message;
    }
  }

  function setView(inGame) {
    el.lobby.hidden = inGame;
    el.game.hidden = !inGame;
    if (resetButton) resetButton.disabled = inGame;
  }

  function render() {
    const game = session.game;
    boardApi[config.render](game.boardState, {
      canPlay: game.isMyTurn && !session.busy,
      onMove: (position) => void play(position),
      statusText: statusText(game, config),
    });
    el.players.textContent = playersText(game);
  }

  async function refresh() {
    if (!session.gameId) return;
    try {
      session.game = await mp.getGame(session.gameId);
      render();
    } catch (e) {
      showError(e.message);
    }
  }

  async function loadChat() {
    if (!session.gameId) return;
    try {
      const messages = await mp.getMessages(session.gameId);
      const myUserId = currentUserId();
      el.messages.replaceChildren(...messages.map((msg) => chatMessageElement(msg, myUserId)));
      el.messages.scrollTop = el.messages.scrollHeight;
    } catch (e) {
      showError(e.message);
    }
  }

  async function play(position) {
    if (session.busy || !session.game?.isMyTurn) return;
    session.busy = true;
    showError();
    try {
      await mp.submitMove(session.gameId, position);
      session.subscription?.notify('game');
    } catch (e) {
      showError(e.message);
    } finally {
      session.busy = false;
    }
    await refresh();
  }

  async function start(gameId, { announce = false } = {}) {
    session.gameId = gameId;
    session.subscription = mp.subscribe(gameId, (kind) => void (kind === 'chat' ? loadChat() : refresh()));
    if (announce) session.subscription.notify('game');
    el.code.textContent = gameId;
    setView(true);
    showError();
    await Promise.all([refresh(), loadChat()]);
  }

  async function create() {
    showError();
    try {
      const result = await mp.createGame(config.type);
      await start(result.gameId);
    } catch (e) {
      showError(e.message);
    }
  }

  /** Se une a la partida o, si ya juegas en ella, la retoma. */
  async function join(rawId) {
    const gameId = rawId.trim();
    showError();
    if (!gameId) {
      showError('Escribe el código de la partida.');
      return;
    }
    try {
      const alreadyPlaying = await mp.getGame(gameId).then(
        () => true,
        () => false,
      );
      if (!alreadyPlaying) await mp.joinGame(gameId);
      await start(gameId, { announce: !alreadyPlaying });
    } catch (e) {
      showError(e.message);
    }
  }

  async function leave() {
    const { gameId, game, subscription } = session;
    if (!gameId) return;
    if (game && game.status !== 'FINISHED') {
      try {
        await mp.resignGame(gameId);
        subscription?.notify('game');
      } catch (e) {
        console.error('Error abandonando la partida:', e);
      }
    }
    subscription?.stop();
    Object.assign(session, { gameId: null, game: null, subscription: null, busy: false });
    el.messages.replaceChildren();
    el.code.textContent = '';
    setView(false);
    boardApi.reset();
  }

  async function sendChat() {
    const text = el.chatInput.value.trim();
    if (!text || !session.gameId) return;
    try {
      await mp.sendMessage(session.gameId, text);
      el.chatInput.value = '';
      session.subscription?.notify('chat');
      await loadChat();
    } catch (e) {
      showError(e.message);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(session.gameId);
      el.copy.textContent = '¡Copiado!';
    } catch {
      el.copy.textContent = 'Cópialo a mano';
    }
  }

  el.toggle?.addEventListener('click', () => {
    el.panel.hidden = !el.panel.hidden;
    el.toggle.setAttribute('aria-expanded', String(!el.panel.hidden));
  });
  el.create?.addEventListener('click', () => void create());
  el.joinForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    void join(el.joinInput.value);
  });
  el.leave?.addEventListener('click', () => void leave());
  el.copy?.addEventListener('click', () => void copyCode());
  el.chatForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    void sendChat();
  });

  return { session, create, join, leave, play, refresh, loadChat, sendChat, copyCode };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      window.onlineGame = initOnline();
    });
  } else {
    window.onlineGame = initOnline();
  }
}

/* global module */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { initOnline, statusText, playersText, chatMessageElement, ONLINE_GAMES };
}
