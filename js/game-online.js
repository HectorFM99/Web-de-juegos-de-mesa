/**
 * Modo online de Tres en raya, Conecta 4, Damas y Ajedrez.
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
  checkers: {
    type: 'CHECKERS',
    render: 'renderCheckersOnline',
    pieces: ['red', 'black'],
    labels: { red: 'rojas', black: 'negras' },
  },
  chess: {
    type: 'CHESS',
    render: 'renderChessOnline',
    pieces: ['white', 'black'],
    labels: { white: 'blancas', black: 'negras' },
  },
};

/** Cada cuánto se vuelve a llamar a matchmaking mientras se espera rival (mantiene viva la espera). */
const SEARCH_INTERVAL_MS = 10000;

const ELEMENT_IDS = {
  toggle: 'online-toggle',
  panel: 'online-panel',
  lobby: 'online-lobby',
  search: 'online-search',
  searching: 'online-searching',
  cancelSearch: 'online-cancel-search',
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

  if (game.status === 'WAITING') {
    return game.isPublic ? 'Buscando rival…' : 'Esperando rival… comparte el código de la partida.';
  }
  if (game.status === 'PLAYING') {
    return game.isMyTurn ? `Tu turno (juegas con ${label(myPiece)})` : 'Turno del rival…';
  }
  if (board.winner) return board.winner === myPiece ? '¡Has ganado!' : 'Has perdido. ¡A por la revancha!';
  if (board.done) return 'Empate. ¡Una revancha!';
  if (game.winnerId) {
    const myId = game.players?.[game.myIndex === 0 ? 'player1' : 'player2']?.id;
    return game.winnerId === myId ? '¡Has ganado! Tu rival abandonó la partida.' : 'Has abandonado la partida.';
  }
  return 'Partida cancelada.';
}

/** Motivo del final en ajedrez, para el subtítulo de la ventana de resultado. */
const END_REASONS = {
  checkmate: 'Jaque mate',
  stalemate: 'Tablas por rey ahogado',
  insufficient: 'Tablas por material insuficiente',
  fifty: 'Tablas por la regla de los 50 movimientos',
};

/**
 * Resultado de una partida terminada para la ventana de fin: { outcome, title, subtitle }.
 * Devuelve null si no hay nada que celebrar (cancelada, o el abandono fue tuyo).
 */
function resultFor(game, config) {
  const board = game.boardState || {};
  const myPiece = config.pieces[game.myIndex];
  const reason = END_REASONS[board.reason];
  if (board.winner) {
    return board.winner === myPiece
      ? { outcome: 'win', title: '¡Has ganado!', subtitle: reason ?? '¡Enhorabuena!' }
      : { outcome: 'lose', title: 'Has perdido', subtitle: reason ? `${reason}. ¡A por la revancha!` : '¡A por la revancha!' };
  }
  if (board.done) return { outcome: 'draw', title: 'Empate', subtitle: reason ?? 'Nadie gana esta vez' };
  if (game.winnerId) {
    const myId = game.players?.[game.myIndex === 0 ? 'player1' : 'player2']?.id;
    if (game.winnerId === myId) return { outcome: 'win', title: '¡Has ganado!', subtitle: 'Tu rival abandonó la partida' };
  }
  return null;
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
function initOnline({ searchIntervalMs = SEARCH_INTERVAL_MS } = {}) {
  const config = ONLINE_GAMES[document.body?.dataset?.game];
  const mp = window.multiplayer;
  const boardApi = window.sobremesaBoard;
  const el = Object.fromEntries(
    Object.entries(ELEMENT_IDS).map(([key, id]) => [key, document.getElementById(id)]),
  );
  if (!config || !mp || !boardApi || !el.panel) return null;

  const resetButton = document.getElementById('reset');
  const session = { gameId: null, game: null, subscription: null, busy: false, boardKey: null, resultShown: null };
  const feel = () => window.gameFeel;
  const search = { gameId: null, subscription: null, timer: null, active: false };

  function showError(message = '') {
    if (el.error) {
      el.error.textContent = message;
      el.error.hidden = !message;
    }
  }

  /** Muestra una de las vistas del panel: 'lobby', 'searching' o 'game'. */
  function setView(view) {
    el.lobby.hidden = view !== 'lobby';
    if (el.searching) el.searching.hidden = view !== 'searching';
    el.game.hidden = view !== 'game';
    if (resetButton) resetButton.disabled = view !== 'lobby';
  }

  function render() {
    const game = session.game;
    boardApi[config.render](game.boardState, {
      canPlay: game.isMyTurn && !session.busy,
      onMove: (position, from, promotion) => void play(position, from, promotion),
      statusText: statusText(game, config),
      myPiece: config.pieces[game.myIndex],
    });
    el.players.textContent = playersText(game);
    // Terminada: el código ya no sirve y solo queda volver al lobby.
    const finished = game.status === 'FINISHED';
    el.leave.textContent = finished ? 'Volver al lobby' : 'Salir de la partida';
    if (el.copy) el.copy.hidden = finished;
    giveFeedback(game, finished);
  }

  /** Sonido cuando cambia el tablero y ventana de resultado al terminar (una vez por partida). */
  function giveFeedback(game, finished) {
    const boardKey = JSON.stringify(game.boardState?.cells ?? null);
    if (session.boardKey !== null && boardKey !== session.boardKey && !finished) feel()?.play?.('move');
    session.boardKey = boardKey;
    if (!finished || session.resultShown === session.gameId) return;
    session.resultShown = session.gameId;
    const result = resultFor(game, config);
    if (!result) return;
    feel()?.showResult?.({
      ...result,
      primaryLabel: 'Buscar otra partida',
      onPrimary: () => void playAgain(),
    });
  }

  /** Vuelve al lobby y busca rival en el mismo juego. */
  async function playAgain() {
    await leave();
    await startSearch();
  }

  async function refresh() {
    if (!session.gameId) return;
    try {
      session.game = await mp.getGame(session.gameId, { final: true });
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

  /** `from` solo llega en los juegos que mueven fichas (damas, ajedrez); `promotion`, al coronar un peón. */
  async function play(position, from, promotion) {
    if (session.busy || !session.game?.isMyTurn) return;
    session.busy = true;
    showError();
    try {
      if (from === undefined) await mp.submitMove(session.gameId, position);
      else if (promotion === undefined) await mp.submitMove(session.gameId, position, from);
      else await mp.submitMove(session.gameId, position, from, promotion);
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
    session.boardKey = null;
    session.subscription = mp.subscribe(gameId, (kind) => void (kind === 'chat' ? loadChat() : refresh()));
    if (announce) session.subscription.notify('game');
    el.code.textContent = gameId;
    setView('game');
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

  /** Se une a la partida o, si ya juegas en ella, la retoma. Las terminadas no se pueden abrir. */
  async function join(rawId) {
    const gameId = rawId.trim();
    showError();
    if (!gameId) {
      showError('Escribe el código de la partida.');
      return;
    }
    try {
      let alreadyPlaying = true;
      try {
        await mp.getGame(gameId);
      } catch (e) {
        if (e.status !== 403) throw e; // 410: terminada; 404: no existe
        alreadyPlaying = false;
      }
      if (!alreadyPlaying) await mp.joinGame(gameId);
      await start(gameId, { announce: !alreadyPlaying });
    } catch (e) {
      showError(e.message);
    }
  }

  // --- Matchmaking ---

  function stopSearch() {
    clearTimeout(search.timer);
    search.subscription?.stop();
    Object.assign(search, { gameId: null, subscription: null, timer: null, active: false });
  }

  /** Suscribe al canal de la partida de espera: cuando alguien se une, avisa y se comprueba al momento. */
  function watchWaitingGame(gameId) {
    if (search.gameId === gameId) return;
    search.subscription?.stop();
    search.gameId = gameId;
    search.subscription = mp.subscribe(gameId, () => void searchTick());
  }

  async function searchTick() {
    if (!search.active) return;
    clearTimeout(search.timer);
    try {
      const result = await mp.findMatch(config.type, search.gameId);
      if (!search.active) return;
      if (result.matched) {
        const waitedHere = result.gameId === search.gameId;
        stopSearch();
        // Quien se une avisa a quien esperaba; quien esperaba ya está avisado.
        await start(result.gameId, { announce: !waitedHere });
        return;
      }
      watchWaitingGame(result.gameId);
    } catch (e) {
      showError(e.message);
    }
    if (search.active) search.timer = setTimeout(() => void searchTick(), searchIntervalMs);
  }

  async function startSearch() {
    if (search.active) return;
    showError();
    search.active = true;
    setView('searching');
    await searchTick();
  }

  /** Cancela la búsqueda. La partida de espera se cancela sin contar en las estadísticas. */
  async function cancelSearch() {
    const waitingId = search.gameId;
    stopSearch();
    setView('lobby');
    if (!waitingId) return;
    try {
      // Si alguien se acaba de unir, cancelar contaría como abandono: se entra en la partida.
      const game = await mp.getGame(waitingId);
      if (game.status === 'PLAYING') {
        await start(waitingId);
        return;
      }
      await mp.resignGame(waitingId);
    } catch (e) {
      console.error('Error cancelando la búsqueda:', e);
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
    Object.assign(session, { gameId: null, game: null, subscription: null, busy: false, boardKey: null });
    el.messages.replaceChildren();
    el.code.textContent = '';
    setView('lobby');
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
  el.search?.addEventListener('click', () => void startSearch());
  el.cancelSearch?.addEventListener('click', () => void cancelSearch());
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

  return {
    session,
    search,
    create,
    join,
    leave,
    play,
    refresh,
    loadChat,
    sendChat,
    copyCode,
    startSearch,
    cancelSearch,
    searchTick,
  };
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
  module.exports = { initOnline, statusText, resultFor, playersText, chatMessageElement, ONLINE_GAMES, SEARCH_INTERVAL_MS };
}
