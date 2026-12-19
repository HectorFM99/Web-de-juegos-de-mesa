const game = document.body?.dataset?.game;
const board = document.querySelector("#board");
const statusEl = document.querySelector("#status");
const resetButton = document.querySelector("#reset");

const MEMORY_SYMBOLS = ["✿", "✳", "❋", "❀", "☼", "♧", "❈", "✾"];
const BOARD_SIZE = 8;
const CHECKERS_DIRECTIONS = [-1, 1];
const LINE_DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];
const CHESS_GLYPHS = {
  K: "♔",
  Q: "♕",
  R: "♖",
  B: "♗",
  N: "♘",
  P: "♙",
  k: "♚",
  q: "♛",
  r: "♜",
  b: "♝",
  n: "♞",
  p: "♟",
};
let state;

function setStatus(message) {
  if (!statusEl) return;
  statusEl.replaceChildren?.(); // quita el selector de coronación si estaba abierto
  statusEl.textContent = message;
}

function reset() {
  if (!board) return;
  const starters = {
    "tic-tac-toe": startTicTacToe,
    "connect-four": startConnectFour,
    memory: startMemory,
    checkers: startCheckers,
    chess: startChess,
    solitaire: startSolitaire,
  };
  starters[game]?.();
}

if (resetButton) {
  resetButton.addEventListener("click", reset);
}

// --- Game feeling (js/game-feel.js): sonidos y ventana de resultado ---------

// No puede llamarse gameFeel: en el navegador una función global de este script
// se convierte en window.gameFeel y taparía la API de js/game-feel.js.
function feelApi() {
  return typeof window === "undefined" ? undefined : window.gameFeel;
}

function playSound(name) {
  feelApi()?.play?.(name);
}

/** Ventana de fin de partida local: "Revancha" empieza otra. */
function celebrate(outcome, title, subtitle = "") {
  feelApi()?.showResult?.({ outcome, title, subtitle, primaryLabel: "Revancha", onPrimary: reset });
}

/** Marca con `.winning` las casillas de la línea ganadora. */
function markWinning(cellsToMark) {
  cellsToMark.forEach((cell) => cell?.classList.add("winning"));
}

/** Reinicia una animación CSS: quita la clase y la vuelve a poner en el siguiente render. */
function animate(element, className) {
  element.classList.remove(className);
  // Leer offsetWidth fuerza al navegador a "olvidar" la animación anterior.
  void element.offsetWidth;
  element.classList.add(className);
}

function winnerLine(cells, size, length, row, column, player, directions) {
  return directions.some(([dr, dc]) => {
    let total = 1;
    for (const sign of [-1, 1]) {
      let r = row + dr * sign;
      let c = column + dc * sign;
      const maxColumns = size === 6 ? 7 : size;
      while (
        r >= 0 &&
        r < size &&
        c >= 0 &&
        c < maxColumns &&
        cells[r][c] === player
      ) {
        total++;
        r += dr * sign;
        c += dc * sign;
      }
    }
    return total >= length;
  });
}

/**
 * Casillas [fila, columna] de la línea de `length` fichas de `player` que pasa
 * por (row, column), o [] si no hay. Misma búsqueda que `winnerLine`.
 */
function winningCells(cells, rows, columns, length, row, column, player) {
  for (const [dr, dc] of LINE_DIRECTIONS) {
    const line = [[row, column]];
    for (const sign of [-1, 1]) {
      let r = row + dr * sign;
      let c = column + dc * sign;
      while (r >= 0 && r < rows && c >= 0 && c < columns && cells[r][c] === player) {
        line.push([r, c]);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= length) return line;
  }
  return [];
}

/** Primera línea ganadora de `player` en todo el tablero (para los tableros online). */
function findWinningLine(cells, rows, columns, length, player) {
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if (cells[r][c] !== player) continue;
      const line = winningCells(cells, rows, columns, length, r, c, player);
      if (line.length) return line;
    }
  }
  return [];
}

function startTicTacToe() {
  state = { cells: new Array(9).fill(""), turn: "X", done: false };
  board.replaceChildren();
  state.cells.forEach((_, index) => {
    const cell = document.createElement("button");
    cell.className = "tic-cell";
    cell.setAttribute("aria-label", `Casilla ${index + 1}`);
    cell.addEventListener("click", () => {
      if (state.done || state.cells[index]) return;
      state.cells[index] = state.turn;
      cell.textContent = state.turn;
      animate(cell, "placed");
      playSound("move");
      const row = Math.floor(index / 3);
      const column = index % 3;
      const directions = LINE_DIRECTIONS;
      const grid = [
        state.cells.slice(0, 3),
        state.cells.slice(3, 6),
        state.cells.slice(6, 9),
      ];
      if (
        winnerLine(grid, 3, 3, row, column, state.turn, directions)
      ) {
        state.done = true;
        setStatus(`¡${state.turn} gana la partida!`);
        markWinning(winningCells(grid, 3, 3, 3, row, column, state.turn).map(([r, c]) => board.children[r * 3 + c]));
        celebrate("win", `¡Gana ${state.turn}!`, "Tres en raya");
      } else if (state.cells.every(Boolean)) {
        state.done = true;
        setStatus("Empate. ¡Una revancha!");
        celebrate("draw", "Empate", "Nadie ha hecho tres en raya");
      } else {
        state.turn = state.turn === "X" ? "O" : "X";
        setStatus(`Turno de ${state.turn}`);
      }
    });
    board.append(cell);
  });
  setStatus("Turno de X");
}

function startConnectFour() {
  state = {
    cells: Array.from({ length: 6 }, () => new Array(7).fill("")),
    turn: "red",
    done: false,
  };
  board.replaceChildren();
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 7; c++) {
      const cell = document.createElement("button");
      cell.className = "connect-cell";
      cell.setAttribute("aria-label", `Columna ${c + 1}, fila ${r + 1}`);
      cell.addEventListener("click", () => {
        if (state.done) return;
        let row = 5;
        while (row >= 0 && state.cells[row][c]) row--;
        if (row < 0) return;
        state.cells[row][c] = state.turn;
        cellAt(row, c).classList.add(state.turn);
        dropPiece(cellAt(row, c), row);
        playSound("move");
        if (
          winnerLine(state.cells, 6, 4, row, c, state.turn, LINE_DIRECTIONS)
        ) {
          state.done = true;
          const winners = state.turn === "red" ? "rojas" : "amarillas";
          setStatus(`¡Ganan ${winners}!`);
          markWinning(winningCells(state.cells, 6, 7, 4, row, c, state.turn).map(([r, col]) => cellAt(r, col)));
          celebrate("win", `¡Ganan ${winners}!`, "Cuatro en línea");
        } else if (state.cells.every((line) => line.every(Boolean))) {
          state.done = true;
          setStatus("Empate. ¡A por la revancha!");
          celebrate("draw", "Empate", "El tablero se ha llenado");
        } else {
          state.turn = state.turn === "red" ? "yellow" : "red";
          setStatus(`Turno de ${state.turn === "red" ? "rojas" : "amarillas"}`);
        }
      });
      board.append(cell);
    }
  function cellAt(row, column) {
    return board.children[row * 7 + column];
  }
  setStatus("Turno de rojas");
}

/** La ficha de Conecta 4 cae desde arriba: la distancia depende de la fila. */
function dropPiece(cell, row) {
  cell.style?.setProperty?.("--drop-rows", String(row + 1));
  animate(cell, "dropping");
}

function startMemory() {
  state = { open: [], matched: new Set(), locked: false, moves: 0 };
  const deck = [...MEMORY_SYMBOLS, ...MEMORY_SYMBOLS].sort(
    () => Math.random() - 0.5,
  );
  board.replaceChildren();
  deck.forEach((symbol, index) => {
    const card = document.createElement("button");
    card.className = "memory-card";
    card.setAttribute("aria-label", `Carta ${index + 1}, oculta`);
    card.addEventListener("click", () => handleMemoryClick(card, symbol, index, deck));
    board.append(card);
  });
  setStatus("Parejas encontradas: 0 de 8");
}

function handleMemoryClick(card, symbol, index, deck) {
  if (
    state.locked ||
    state.matched.has(index) ||
    state.open.includes(index)
  )
    return;
  card.textContent = symbol;
  card.classList.add("revealed");
  card.setAttribute("aria-label", `Carta ${index + 1}: ${symbol}`);
  state.open.push(index);
  if (state.open.length < 2) return;
  processMemoryPair(deck);
}

function processMemoryPair(deck) {
  state.moves++;
  const [first, second] = state.open;
  if (deck[first] === deck[second]) {
    handleMemoryMatch(first, second, deck.length);
  } else {
    handleMemoryMismatch(first, second);
  }
}

function handleMemoryMatch(first, second, totalLength) {
  state.matched.add(first);
  state.matched.add(second);
  board.children[first].classList.add("matched");
  board.children[second].classList.add("matched");
  state.open = [];
  playSound("move");
  if (state.matched.size === totalLength) {
    setStatus(
      `¡Todas las parejas! Lo lograste en ${state.moves} intentos.`,
    );
    celebrate("win", "¡Lo lograste!", `Todas las parejas en ${state.moves} intentos`);
  } else {
    setStatus(
      `Parejas encontradas: ${state.matched.size / 2} de 8 · ` +
        `Intentos: ${state.moves}`,
    );
  }
}

function handleMemoryMismatch(first, second) {
  state.locked = true;
  setStatus(
    `Parejas encontradas: ${state.matched.size / 2} de 8 · ` +
      `Intentos: ${state.moves}`,
  );
  window.setTimeout(() => {
    [first, second].forEach((i) => {
      const hidden = board.children[i];
      hidden.textContent = "";
      hidden.classList.remove("revealed");
      hidden.setAttribute("aria-label", `Carta ${i + 1}, oculta`);
    });
    state.open = [];
    state.locked = false;
  }, 750);
}

function startCheckers() {
  state = {
    cells: new Array(64).fill(null),
    turn: "red",
    selected: null,
    done: false,
  };
  populateCheckersRows(0, 3, "black");
  populateCheckersRows(5, 8, "red");
  renderCheckers();
  setStatus("Turno de rojas");
}

function populateCheckersRows(startRow, endRow, side) {
  for (let row = startRow; row < endRow; row++) {
    for (let column = 0; column < BOARD_SIZE; column++) {
      if ((row + column) % 2) {
        state.cells[boardIndex(row, column)] = { side, king: false };
      }
    }
  }
}

function checkerDirections(piece) {
  if (piece.king) return CHECKERS_DIRECTIONS;
  return [piece.side === "red" ? -1 : 1];
}

function checkerMovesFor(index) {
  const piece = state.cells[index];
  if (!piece) return [];
  const row = Math.floor(index / BOARD_SIZE);
  const col = index % BOARD_SIZE;
  const moves = [];
  for (const dr of checkerDirections(piece)) {
    for (const dc of [-1, 1]) {
      addCheckerMove(moves, piece, row + dr, col + dc, dr, dc);
    }
  }
  return moves;
}

function isOnBoard(row, column) {
  return row >= 0 && row < BOARD_SIZE && column >= 0 && column < BOARD_SIZE;
}

function boardIndex(row, column) {
  return row * BOARD_SIZE + column;
}

function addCheckerMove(moves, piece, row, col, dr, dc) {
  if (!isOnBoard(row, col)) return;
  const next = boardIndex(row, col);
  const target = state.cells[next];
  if (!target) {
    moves.push({ to: next });
    return;
  }
  if (target.side === piece.side) return;
  const landingRow = row + dr;
  const landingCol = col + dc;
  if (!isOnBoard(landingRow, landingCol)) return;
  const landing = boardIndex(landingRow, landingCol);
  if (!state.cells[landing]) {
    moves.push({ to: landing, take: next });
  }
}

function checkMoves(index) {
  const piece = state.cells[index];
  if (!piece) return [];
  const options = checkerMovesFor(index);
  const anyCapture = state.cells.some(
    (candidate, candidateIndex) =>
      candidate?.side === state.turn &&
      checkerMovesFor(candidateIndex).some((move) => move.take !== undefined),
  );
  if (!anyCapture) return options;
  return options.filter((move) => move.take !== undefined);
}

function renderCheckers() {
  board.replaceChildren();
  state.cells.forEach((piece, index) => {
    const cell = document.createElement("button");
    const r = Math.floor(index / BOARD_SIZE);
    const c = index % BOARD_SIZE;
    const color = (r + c) % 2 ? "dark" : "light";
    const selected = state.selected === index ? " selected" : "";
    cell.className = `square ${color}${selected}`;
    if (piece) {
      const token = document.createElement("span");
      const side = piece.side === "black" ? "black" : "";
      const king = piece.king ? " king" : "";
      const arrived = state.arrived === index ? " arrived" : "";
      token.className = `checker-piece ${side}${king}${arrived}`;
      cell.append(token);
    }
    cell.addEventListener("click", () => clickCheckers(index));
    board.append(cell);
  });
  state.arrived = null; // solo se anima una vez
}

function finishCheckerTurn(moving) {
  state.turn = state.turn === "red" ? "black" : "red";
  const opponentCanMove = state.cells.some(
    (piece, index) =>
      piece?.side === state.turn && checkMoves(index).length > 0,
  );
  if (!opponentCanMove) {
    state.done = true;
    const winners = moving.side === "red" ? "rojas" : "negras";
    setStatus(`¡Ganan ${winners}!`);
    celebrate("win", `¡Ganan ${winners}!`, "El rival se ha quedado sin movimientos");
  } else {
    setStatus(`Turno de ${state.turn === "red" ? "rojas" : "negras"}`);
  }
  state.selected = null;
}

function applyCheckerMove(index, move) {
  const moving = state.cells[state.selected];
  state.cells[index] = moving;
  state.cells[state.selected] = null;
  state.arrived = index;
  playSound("move");
  if (move.take !== undefined) state.cells[move.take] = null;
  const reachesEnd =
    (moving.side === "red" && index < BOARD_SIZE) ||
    (moving.side === "black" && index >= BOARD_SIZE * (BOARD_SIZE - 1));
  if (reachesEnd) moving.king = true;
  if (
    move.take !== undefined &&
    checkMoves(index).some((option) => option.take !== undefined)
  ) {
    state.selected = index;
    setStatus("¡Sigue capturando con esa ficha!");
    return;
  }
  finishCheckerTurn(moving);
}

// A capture chain is in progress when the selected piece must keep capturing.
function isCaptureChainInProgress() {
  return (
    state.selected !== null &&
    checkMoves(state.selected).some((move) => move.take !== undefined)
  );
}

function clickCheckers(index) {
  if (state.done) return;
  const piece = state.cells[index];
  if (state.selected === null) {
    state.selected =
      piece?.side === state.turn && checkMoves(index).length ? index : null;
  } else {
    const move = checkMoves(state.selected).find(
      (option) => option.to === index,
    );
    if (move) {
      applyCheckerMove(index, move);
    } else if (!isCaptureChainInProgress()) {
      state.selected = piece?.side === state.turn ? index : null;
    }
  }
  renderCheckers();
}

// --- Ajedrez ---------------------------------------------------------------
// Reglas completas: jaque, jaque mate, ahogado, enroque, captura al paso,
// coronación a elección, material insuficiente y regla de los 50 movimientos.
// Son las mismas que aplica el servidor (backend/src/games/chess-rules.ts).
// Casillas 0-63: fila 0 = octava fila (negras), fila 7 = primera (blancas).

const CHESS_PROMOTIONS = ["q", "r", "b", "n"];
const CHESS_PROMOTION_NAMES = { q: "dama", r: "torre", b: "alfil", n: "caballo" };
const CHESS_SIDE_LABELS = { white: "blancas", black: "negras" };
const CHESS_END_TEXT = {
  checkmate: "jaque mate",
  stalemate: "rey ahogado",
  insufficient: "material insuficiente",
  fifty: "regla de los 50 movimientos",
};
const CHESS_KNIGHT_STEPS = [
  [-2, -1],
  [-2, 1],
  [-1, -2],
  [-1, 2],
  [1, -2],
  [1, 2],
  [2, -1],
  [2, 1],
];
/** Rey, destino del rey, torre, destino de la torre, casillas vacías y casillas sin atacar. */
const CHESS_CASTLES = [
  { right: "K", king: 60, to: 62, rook: 63, rookTo: 61, empty: [61, 62], safe: [60, 61, 62] },
  { right: "Q", king: 60, to: 58, rook: 56, rookTo: 59, empty: [57, 58, 59], safe: [60, 59, 58] },
  { right: "k", king: 4, to: 6, rook: 7, rookTo: 5, empty: [5, 6], safe: [4, 5, 6] },
  { right: "q", king: 4, to: 2, rook: 0, rookTo: 3, empty: [1, 2, 3], safe: [4, 3, 2] },
];

function startChess() {
  const row = ["r", "n", "b", "q", "k", "b", "n", "r"];
  state = {
    cells: new Array(64).fill(""),
    turn: "white",
    selected: null,
    done: false,
    castling: { K: true, Q: true, k: true, q: true },
    enPassant: null,
    halfmove: 0,
    lastMove: null,
    check: false,
    pendingPromotion: null,
  };
  row.forEach((piece, column) => {
    state.cells[column] = piece;
    state.cells[BOARD_SIZE + column] = "p";
    state.cells[BOARD_SIZE * 6 + column] = "P";
    state.cells[BOARD_SIZE * 7 + column] = piece.toUpperCase();
  });
  renderChess();
  setStatus("Turno de blancas");
}

function chessSide(piece) {
  return piece === piece.toUpperCase() ? "white" : "black";
}

function chessOpponent(side) {
  return side === "white" ? "black" : "white";
}

function chessDirections(type) {
  const diagonal = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  const straight = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  if (type === "b") return diagonal;
  if (type === "r") return straight;
  if (type === "q" || type === "k") return [...diagonal, ...straight];
  return [];
}

/** ¿Ataca `bySide` la casilla `square`? */
function chessSquareAttacked(cells, square, bySide) {
  const row = Math.floor(square / BOARD_SIZE);
  const col = square % BOARD_SIZE;
  const is = (r, c, type) => {
    if (!isOnBoard(r, c)) return false;
    const piece = cells[boardIndex(r, c)];
    return Boolean(piece) && chessSide(piece) === bySide && piece.toLowerCase() === type;
  };
  // Un peón blanco ataca hacia arriba, así que se le busca una fila por debajo.
  const pawnRow = bySide === "white" ? row + 1 : row - 1;
  if (is(pawnRow, col - 1, "p") || is(pawnRow, col + 1, "p")) return true;
  if (CHESS_KNIGHT_STEPS.some(([dr, dc]) => is(row + dr, col + dc, "n"))) return true;
  if (chessDirections("k").some(([dr, dc]) => is(row + dr, col + dc, "k"))) return true;
  const slides = (type, attackers) =>
    chessDirections(type).some(([dr, dc]) => {
      let r = row + dr;
      let c = col + dc;
      while (isOnBoard(r, c)) {
        const piece = cells[boardIndex(r, c)];
        if (piece) return chessSide(piece) === bySide && attackers.includes(piece.toLowerCase());
        r += dr;
        c += dc;
      }
      return false;
    });
  return slides("b", ["b", "q"]) || slides("r", ["r", "q"]);
}

function chessInCheck(cells, side) {
  const king = cells.indexOf(side === "white" ? "K" : "k");
  return king !== -1 && chessSquareAttacked(cells, king, chessOpponent(side));
}

/** Añade la casilla si está vacía o tiene una pieza rival; devuelve si se puede seguir deslizando. */
function addChessDestination(moves, cells, row, col, side) {
  if (!isOnBoard(row, col)) return false;
  const destination = boardIndex(row, col);
  const target = cells[destination];
  if (target && chessSide(target) === side) return false;
  moves.push(destination);
  return !target;
}

function addPawnMoves(moves, position, row, col, side) {
  const { cells } = position;
  const direction = side === "white" ? -1 : 1;
  const startingRow = side === "white" ? 6 : 1;
  const nextRow = row + direction;
  if (isOnBoard(nextRow, col) && !cells[boardIndex(nextRow, col)]) {
    moves.push(boardIndex(nextRow, col));
    const doubleIdx = boardIndex(row + direction * 2, col);
    if (row === startingRow && !cells[doubleIdx]) moves.push(doubleIdx);
  }
  for (const offset of [-1, 1]) {
    if (!isOnBoard(nextRow, col + offset)) continue;
    const targetIdx = boardIndex(nextRow, col + offset);
    const target = cells[targetIdx];
    if ((target && chessSide(target) !== side) || targetIdx === position.enPassant) {
      moves.push(targetIdx);
    }
  }
}

function addLeaperMoves(moves, cells, row, col, side) {
  CHESS_KNIGHT_STEPS.forEach(([dr, dc]) => addChessDestination(moves, cells, row + dr, col + dc, side));
}

function addSlidingMoves(moves, cells, row, col, side, type) {
  const maxSteps = type === "k" ? 1 : BOARD_SIZE - 1;
  for (const [dr, dc] of chessDirections(type)) {
    let targetRow = row + dr;
    let targetCol = col + dc;
    for (let step = 0; step < maxSteps; step++) {
      if (!addChessDestination(moves, cells, targetRow, targetCol, side)) break;
      targetRow += dr;
      targetCol += dc;
    }
  }
}

function addCastlingMoves(moves, position, from, side) {
  const { cells, castling } = position;
  for (const castle of CHESS_CASTLES) {
    if (castle.king !== from || !castling?.[castle.right]) continue;
    if (chessSide(castle.right) !== side) continue;
    if (cells[castle.rook] !== (side === "white" ? "R" : "r")) continue;
    if (castle.empty.some((square) => cells[square])) continue;
    if (castle.safe.some((square) => chessSquareAttacked(cells, square, chessOpponent(side)))) continue;
    moves.push(castle.to);
  }
}

/** Destinos de la pieza en `from` sin comprobar si dejan al propio rey en jaque. */
function chessPseudoMoves(position, from) {
  const piece = position.cells[from];
  if (!piece) return [];
  const side = chessSide(piece);
  const row = Math.floor(from / BOARD_SIZE);
  const col = from % BOARD_SIZE;
  const type = piece.toLowerCase();
  const moves = [];
  if (type === "p") addPawnMoves(moves, position, row, col, side);
  else if (type === "n") addLeaperMoves(moves, position.cells, row, col, side);
  else addSlidingMoves(moves, position.cells, row, col, side, type);
  if (type === "k") addCastlingMoves(moves, position, from, side);
  return moves;
}

/** Aplica una jugada (pseudo-legal) y devuelve la posición nueva sin tocar la original. */
function chessMakeMove(position, from, to, promotion = "q") {
  const cells = [...position.cells];
  const castling = { ...(position.castling || {}) };
  const piece = cells[from];
  const side = chessSide(piece);
  const type = piece.toLowerCase();
  let capture = Boolean(cells[to]);
  cells[to] = piece;
  cells[from] = "";
  if (type === "p") {
    if (to === position.enPassant) {
      cells[to + (side === "white" ? BOARD_SIZE : -BOARD_SIZE)] = "";
      capture = true;
    }
    if (chessIsPromotion(position.cells, from, to)) {
      cells[to] = side === "white" ? promotion.toUpperCase() : promotion;
    }
  }
  if (type === "k") {
    const castle = CHESS_CASTLES.find((c) => c.king === from && c.to === to);
    if (castle) {
      cells[castle.rookTo] = cells[castle.rook];
      cells[castle.rook] = "";
    }
    if (side === "white") castling.K = castling.Q = false;
    else castling.k = castling.q = false;
  }
  for (const castle of CHESS_CASTLES) {
    if (from === castle.rook || to === castle.rook) castling[castle.right] = false;
  }
  const doubleStep = type === "p" && Math.abs(to - from) === 2 * BOARD_SIZE;
  return {
    cells,
    castling,
    enPassant: doubleStep ? (from + to) / 2 : null,
    halfmove: type === "p" || capture ? 0 : (position.halfmove || 0) + 1,
  };
}

/** Jugadas legales de `side`: las que no dejan a su rey en jaque. */
function chessLegalMoves(position, side) {
  const moves = [];
  position.cells.forEach((piece, from) => {
    if (!piece || chessSide(piece) !== side) return;
    for (const to of chessPseudoMoves(position, from)) {
      if (!chessInCheck(chessMakeMove(position, from, to).cells, side)) moves.push({ from, to });
    }
  });
  return moves;
}

function chessIsPromotion(cells, from, to) {
  const piece = cells[from];
  if (piece?.toLowerCase() !== "p") return false;
  return Math.floor(to / BOARD_SIZE) === (chessSide(piece) === "white" ? 0 : BOARD_SIZE - 1);
}

/** Solo reyes, o reyes y un único alfil o caballo: nadie puede dar mate. */
function chessInsufficientMaterial(cells) {
  const others = cells.filter((piece) => piece && piece.toLowerCase() !== "k");
  return others.length === 0 || (others.length === 1 && ["b", "n"].includes(others[0].toLowerCase()));
}

/** Destinos legales de la pieza en `from` en la partida local. */
function chessMoves(from) {
  const piece = state.cells[from];
  if (!piece) return [];
  return chessLegalMoves(state, chessSide(piece))
    .filter((move) => move.from === from)
    .map((move) => move.to);
}

/**
 * Muestra en la barra de estado los botones para elegir la pieza de coronación.
 * Lo usan la partida local y la online.
 */
function showPromotionPicker(side, onPick) {
  if (!statusEl) {
    onPick("q");
    return;
  }
  const label = document.createElement("span");
  label.textContent = "Corona en: ";
  const buttons = CHESS_PROMOTIONS.map((type) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "promotion-choice";
    button.textContent = CHESS_GLYPHS[side === "white" ? type.toUpperCase() : type];
    button.setAttribute("aria-label", `Coronar en ${CHESS_PROMOTION_NAMES[type]}`);
    button.addEventListener("click", () => onPick(type));
    return button;
  });
  statusEl.replaceChildren(label, ...buttons);
}

/** Clases de una casilla de ajedrez: color, selección, destinos, última jugada y rey en jaque. */
function chessSquareClass(index, { selected, targets, lastMove, checkedKing }) {
  const r = Math.floor(index / BOARD_SIZE);
  const c = index % BOARD_SIZE;
  let className = `square ${(r + c) % 2 ? "dark" : "light"}`;
  if (selected === index) className += " selected";
  if (targets.includes(index)) className += " possible";
  if (lastMove && (lastMove.from === index || lastMove.to === index)) className += " last-move";
  if (checkedKing === index) className += " in-check";
  return className;
}

function chessPieceElement(piece, arrived = false) {
  const token = document.createElement("span");
  token.className = `chess-piece${piece === piece.toLowerCase() ? " black" : ""}${arrived ? " arrived" : ""}`;
  token.textContent = CHESS_GLYPHS[piece];
  return token;
}

function chessCheckedKing(position, side) {
  return position.check ? position.cells.indexOf(side === "white" ? "K" : "k") : -1;
}

function renderChess() {
  board.replaceChildren();
  const marks = {
    selected: state.selected,
    targets: state.selected === null ? [] : chessMoves(state.selected),
    lastMove: state.lastMove,
    checkedKing: chessCheckedKing(state, state.done ? chessOpponent(state.turn) : state.turn),
  };
  state.cells.forEach((piece, index) => {
    const cell = document.createElement("button");
    cell.className = chessSquareClass(index, marks);
    if (piece) cell.append(chessPieceElement(piece, state.arrived === index));
    cell.addEventListener("click", () => clickChess(index));
    board.append(cell);
  });
  state.arrived = null; // solo se anima una vez
}

function chessTurnText() {
  return `Turno de ${CHESS_SIDE_LABELS[state.turn]}${state.check ? " · ¡Jaque!" : ""}`;
}

function selectChessPiece(index) {
  const piece = state.cells[index];
  state.selected = piece && chessSide(piece) === state.turn ? index : null;
}

/** Pasa el turno y comprueba jaque, mate, ahogado, material insuficiente y 50 movimientos. */
function finishChessTurn(moving) {
  const side = chessSide(moving);
  const rival = chessOpponent(side);
  state.selected = null;
  state.check = chessInCheck(state.cells, rival);
  let reason = null;
  if (chessLegalMoves(state, rival).length === 0) reason = state.check ? "checkmate" : "stalemate";
  else if (chessInsufficientMaterial(state.cells)) reason = "insufficient";
  else if (state.halfmove >= 100) reason = "fifty";

  if (reason === "checkmate") {
    state.done = true;
    setStatus(`¡Jaque mate! Ganan ${CHESS_SIDE_LABELS[side]}`);
    celebrate("win", "¡Jaque mate!", `Ganan ${CHESS_SIDE_LABELS[side]}`);
  } else if (reason) {
    state.done = true;
    setStatus(`Tablas: ${CHESS_END_TEXT[reason]}`);
    celebrate("draw", "Tablas", capitalize(CHESS_END_TEXT[reason]));
  } else {
    state.turn = rival;
    setStatus(chessTurnText());
  }
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function applyChessMove(index, promotion = "q") {
  const from = state.selected;
  const moving = state.cells[from];
  Object.assign(state, chessMakeMove(state, from, index, promotion));
  state.lastMove = { from, to: index };
  state.arrived = index;
  playSound("move");
  finishChessTurn(moving);
}

function clickChess(index) {
  if (state.done) return;
  if (state.pendingPromotion) {
    // Pulsar el tablero mientras se elige pieza cancela la jugada.
    state.pendingPromotion = null;
    state.selected = null;
    setStatus(chessTurnText());
  } else if (state.selected === null) {
    selectChessPiece(index);
  } else if (chessMoves(state.selected).includes(index)) {
    if (chessIsPromotion(state.cells, state.selected, index)) {
      state.pendingPromotion = { from: state.selected, to: index };
      showPromotionPicker(state.turn, (piece) => {
        if (!state.pendingPromotion) return;
        state.pendingPromotion = null;
        applyChessMove(index, piece);
        renderChess();
      });
    } else {
      applyChessMove(index);
    }
  } else {
    selectChessPiece(index);
  }
  renderChess();
}

const suits = ["♠", "♥", "♣", "♦"];
const ranks = [
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];
function startSolitaire() {
  const deck = suits.flatMap((suit, suitIndex) =>
    ranks.map((rank, value) => ({
      suit,
      suitIndex,
      rank,
      value,
      red: suit === "♥" || suit === "♦",
    })),
  );
  deck.sort(() => Math.random() - 0.5);
  state = {
    stock: deck,
    waste: [],
    foundations: [[], [], [], []],
    columns: Array.from({ length: 7 }, () => []),
    selected: null,
  };
  for (let column = 0; column < 7; column++) {
    for (let row = 0; row <= column; row++) {
      state.columns[column].push({
        ...state.stock.pop(),
        faceUp: row === column,
      });
    }
  }
  renderSolitaire();
  setStatus("Robá una carta para empezar.");
}

function renderSolitaire() {
  board.replaceChildren();
  const makePile = (name, type, index, cards = []) => {
    const pile = document.createElement("div");
    pile.className = `solitaire-pile ${type}`;
    pile.setAttribute("aria-label", name);
    if (!cards.length) {
      const title = document.createElement("span");
      title.className = "pile-title";
      let placeholder = "·";
      if (type === "stock") placeholder = "↻";
      if (type === "foundation") placeholder = "A";
      title.textContent = placeholder;
      pile.append(title);
    }
    if (type === "tableau") {
      cards.forEach((card, cardIndex) => {
        const cardId = `column:${index}:${cardIndex}`;
        pile.append(makeCard(card, cardId, cardIndex));
      });
      // La columna crece con las cartas apiladas (cada una asoma --stack-offset).
      const stacked = Math.max(cards.length - 1, 0);
      pile.style.minHeight = `calc(var(--card-h) + ${stacked} * var(--stack-offset))`;
    } else if (cards.length) {
      const card = cards.at(-1);
      pile.append(makeCard(card, `${type}:${index}:${cards.length - 1}`, 0));
    }
    pile.addEventListener("click", (event) => {
      const clickedEmptySpace =
        event.target === pile || event.target.classList.contains("pile-title");
      if (clickedEmptySpace) clickPile(type, index);
    });
    return pile;
  };
  board.append(makePile("Mazo", "stock", 0, state.stock));
  board.append(makePile("Descarte", "waste", 0, state.waste));
  const spacer = document.createElement("div");
  spacer.className = "solitaire-spacer";
  board.append(spacer);
  state.foundations.forEach((cards, i) =>
    board.append(makePile("Base", "foundation", i, cards)),
  );
  state.columns.forEach((cards, i) => {
    board.append(makePile(`Columna ${i + 1}`, "tableau", i, cards));
  });
}

function makeCard(card, id, offset) {
  const button = document.createElement("button");
  const colorClass = card.red ? " red-suit" : "";
  const faceClass = card.faceUp ? "" : " face-down";
  const selectedClass = state.selected?.id === id ? " selected" : "";
  button.className = `playing-card${colorClass}${faceClass}${selectedClass}`;
  button.style.top = `calc(${offset} * var(--stack-offset))`;
  button.textContent = card.faceUp ? `${card.rank}${card.suit}` : "✳";
  button.setAttribute(
    "aria-label",
    card.faceUp ? `${card.rank} ${card.suit}` : "Carta boca abajo",
  );
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    clickCard(id);
  });
  return button;
}

function clickPile(type, index) {
  if (type === "stock") {
    if (state.stock.length) {
      const card = state.stock.pop();
      card.faceUp = true;
      state.waste.push(card);
    } else if (state.waste.length) {
      state.stock = state.waste
        .reverse()
        .map((card) => ({ ...card, faceUp: false }));
      state.waste = [];
    }
    state.selected = null;
  } else if (type === "foundation" && state.selected) moveToFoundation(index);
  else if (type === "tableau" && state.selected) moveToColumn(index);
  renderSolitaire();
}

function selectedCards() {
  if (!state.selected) return [];
  const { id } = state.selected;
  if (id.startsWith("waste:")) return [state.waste.at(-1)];
  if (id.startsWith("column:")) {
    const [, col, row] = id.split(":").map(Number);
    return state.columns[col].slice(row);
  }
  return [];
}

function removeSelected() {
  const id = state.selected.id;
  if (id.startsWith("waste:")) return state.waste.pop();
  if (id.startsWith("column:")) {
    const [, col, row] = id.split(":").map(Number);
    const removed = state.columns[col].splice(row);
    const top = state.columns[col].at(-1);
    if (top) top.faceUp = true;
    return removed;
  }
  return [];
}

function clickCard(id) {
  if (id.startsWith("stock:")) {
    clickPile("stock", 0);
    return;
  }
  // Volver a pulsar la carta seleccionada la deselecciona.
  if (state.selected?.id === id) {
    state.selected = null;
    renderSolitaire();
    return;
  }
  if (id.startsWith("column:")) clickColumnCard(id);
  else if (id.startsWith("waste:")) state.selected = { id };
  else if (id.startsWith("foundation:")) clickFoundationCard(id);
  renderSolitaire();
}

function clickColumnCard(id) {
  const [, col, row] = id.split(":").map(Number);
  const column = state.columns[col];
  const card = column[row];
  if (!card.faceUp) {
    // Una carta boca abajo solo se puede girar cuando no tiene cartas encima.
    if (row === column.length - 1) {
      card.faceUp = true;
      state.selected = null;
    }
    return;
  }
  if (!state.selected) {
    state.selected = { id };
    return;
  }
  const previous = state.selected;
  moveToColumn(col);
  // Movimiento inválido: la selección pasa a la carta pulsada.
  if (state.selected === previous) state.selected = { id };
}

function clickFoundationCard(id) {
  if (!state.selected) return;
  const [, index] = id.split(":").map(Number);
  moveToFoundation(index);
  // Si no encajaba en la base, se deselecciona.
  state.selected = null;
}

function moveToColumn(index) {
  const cards = selectedCards();
  if (!cards.length) return;
  const target = state.columns[index].at(-1);
  const first = cards[0];
  const canPlaceOnEmpty = !target && first.rank === "K";
  const canPlaceOnCard =
    Boolean(target?.faceUp) &&
    target.red !== first.red &&
    target.value === first.value + 1;
  if (canPlaceOnEmpty || canPlaceOnCard) {
    const moved = removeSelected();
    state.columns[index].push(...(Array.isArray(moved) ? moved : [moved]));
    state.selected = null;
  }
}

function moveToFoundation(index) {
  const cards = selectedCards();
  const card = cards[0];
  if (!card || cards.length > 1) return;
  const foundation = state.foundations[index];
  const top = foundation.at(-1);
  const canStartFoundation = !top && card.rank === "A";
  const canAddToFoundation =
    Boolean(top) && top.suit === card.suit && card.value === top.value + 1;
  if (canStartFoundation || canAddToFoundation) {
    const moved = removeSelected();
    foundation.push(Array.isArray(moved) ? moved[0] : moved);
    state.selected = null;
    playSound("move");
    if (state.foundations.every((pile) => pile.length === 13)) {
      setStatus("¡Solitario completado!");
      celebrate("win", "¡Solitario completado!", "Todas las cartas en sus bases");
    }
  }
}

reset();

/**
 * Render de partidas online (Tres en raya, Conecta 4, Damas y Ajedrez).
 * Solo pintan el tablero que envía el servidor: no cambian el estado. El clic
 * llama a `onMove(casilla | columna)` y el servidor decide si la jugada vale.
 */

/**
 * Celdas del último tablero online pintado, por juego. Sirven para animar solo
 * la pieza nueva y no todo el tablero cada vez que se refresca.
 */
const previousOnlineCells = {};

/** ¿La casilla `index` acaba de cambiar respecto al tablero anterior de `key`? */
function isNewPiece(key, index, content) {
  const previous = previousOnlineCells[key];
  return Boolean(previous && content && JSON.stringify(previous[index]) !== JSON.stringify(content));
}

function rememberOnlineCells(key, cells) {
  previousOnlineCells[key] = JSON.parse(JSON.stringify(cells));
}

function renderTicTacToe(boardState, { canPlay = false, onMove, statusText } = {}) {
  if (!board || !boardState) return;
  board.replaceChildren();
  const grid = [boardState.cells.slice(0, 3), boardState.cells.slice(3, 6), boardState.cells.slice(6, 9)];
  const line = boardState.winner ? findWinningLine(grid, 3, 3, 3, boardState.winner) : [];
  const winning = new Set(line.map(([r, c]) => r * 3 + c));
  boardState.cells.forEach((cell, index) => {
    const btn = document.createElement("button");
    btn.className = "tic-cell";
    if (isNewPiece("tic", index, cell)) btn.classList.add("placed");
    if (winning.has(index)) btn.classList.add("winning");
    btn.setAttribute("aria-label", `Casilla ${index + 1}`);
    btn.textContent = cell;
    btn.disabled = !canPlay || Boolean(cell);
    btn.addEventListener("click", () => {
      if (canPlay && !cell) onMove?.(index);
    });
    board.append(btn);
  });
  rememberOnlineCells("tic", boardState.cells);
  if (statusText) setStatus(statusText);
}

function renderConnectFour(boardState, { canPlay = false, onMove, statusText } = {}) {
  if (!board || !boardState) return;
  board.replaceChildren();
  const flat = boardState.cells.flat();
  const winningLine = boardState.winner ? findWinningLine(boardState.cells, 6, 7, 4, boardState.winner) : [];
  const winning = new Set(winningLine.map(([r, c]) => r * 7 + c));
  boardState.cells.forEach((line, r) =>
    line.forEach((content, c) => {
      const cell = document.createElement("button");
      cell.className = "connect-cell";
      cell.setAttribute("aria-label", `Columna ${c + 1}, fila ${r + 1}`);
      if (content) cell.classList.add(content);
      if (isNewPiece("connect", r * 7 + c, content)) dropPiece(cell, r);
      if (winning.has(r * 7 + c)) cell.classList.add("winning");
      cell.disabled = !canPlay || Boolean(boardState.cells[0][c]);
      cell.addEventListener("click", () => {
        if (canPlay && !boardState.cells[0][c]) onMove?.(c);
      });
      board.append(cell);
    }),
  );
  rememberOnlineCells("connect", flat);
  if (statusText) setStatus(statusText);
}

/**
 * Jugadas legales de damas sobre un tablero del servidor. Es la misma regla que
 * aplica el backend (captura obligatoria y cadena con `chainFrom`); aquí solo
 * sirve para marcar las casillas posibles: quien decide es el servidor.
 */
function onlineCheckerMoves(cells, side, chainFrom = null) {
  const movesFor = (index) => {
    const piece = cells[index];
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    const rowSteps = piece.king ? CHECKERS_DIRECTIONS : [piece.side === "red" ? -1 : 1];
    const moves = [];
    for (const dr of rowSteps) {
      for (const dc of [-1, 1]) {
        const r = row + dr;
        const c = col + dc;
        if (!isOnBoard(r, c)) continue;
        const target = cells[boardIndex(r, c)];
        if (!target) {
          moves.push({ from: index, to: boardIndex(r, c) });
        } else if (target.side !== piece.side && isOnBoard(r + dr, c + dc) && !cells[boardIndex(r + dr, c + dc)]) {
          moves.push({ from: index, to: boardIndex(r + dr, c + dc), take: boardIndex(r, c) });
        }
      }
    }
    return moves;
  };
  if (chainFrom !== null && chainFrom !== undefined) {
    return cells[chainFrom] ? movesFor(chainFrom).filter((move) => move.take !== undefined) : [];
  }
  const all = cells.flatMap((piece, index) => (piece?.side === side ? movesFor(index) : []));
  const captures = all.filter((move) => move.take !== undefined);
  return captures.length ? captures : all;
}

/** Ficha seleccionada en la partida online de damas (solo vive en el navegador). */
let onlineCheckersSelected = null;

function renderCheckersOnline(boardState, { canPlay = false, onMove, statusText, myPiece = "red" } = {}) {
  if (!board || !boardState) return;
  const chainFrom = boardState.chainFrom ?? null;
  const legal = canPlay ? onlineCheckerMoves(boardState.cells, myPiece, chainFrom) : [];
  if (chainFrom !== null && canPlay) onlineCheckersSelected = chainFrom;
  if (!legal.some((move) => move.from === onlineCheckersSelected)) onlineCheckersSelected = null;
  const targets = legal.filter((move) => move.from === onlineCheckersSelected).map((move) => move.to);

  board.replaceChildren();
  // Cada jugador ve sus fichas abajo: las negras ven el tablero girado.
  const order = boardState.cells.map((_, index) => index);
  if (myPiece === "black") order.reverse();
  order.forEach((index) => {
    const piece = boardState.cells[index];
    const cell = document.createElement("button");
    const r = Math.floor(index / BOARD_SIZE);
    const c = index % BOARD_SIZE;
    const color = (r + c) % 2 ? "dark" : "light";
    const selected = onlineCheckersSelected === index ? " selected" : "";
    const possible = targets.includes(index) ? " possible" : "";
    cell.className = `square ${color}${selected}${possible}`;
    cell.setAttribute("aria-label", `Fila ${r + 1}, columna ${c + 1}`);
    cell.disabled = !canPlay;
    if (piece) {
      const token = document.createElement("span");
      const side = piece.side === "black" ? "black" : "";
      const king = piece.king ? " king" : "";
      const arrived = isNewPiece("checkers", index, piece) ? " arrived" : "";
      token.className = `checker-piece ${side}${king}${arrived}`;
      cell.append(token);
    }
    cell.addEventListener("click", () => {
      if (!canPlay) return;
      if (onlineCheckersSelected !== null && targets.includes(index)) {
        const from = onlineCheckersSelected;
        onlineCheckersSelected = null;
        onMove?.(index, from);
        return;
      }
      // En plena cadena no se puede cambiar de ficha.
      if (chainFrom === null) {
        onlineCheckersSelected = legal.some((move) => move.from === index) ? index : null;
      }
      renderCheckersOnline(boardState, { canPlay, onMove, statusText, myPiece });
    });
    board.append(cell);
  });
  rememberOnlineCells("checkers", boardState.cells);
  if (statusText) {
    const chaining = canPlay && chainFrom !== null;
    setStatus(chaining ? "¡Sigue capturando con esa ficha!" : statusText);
  }
}

/** Pieza seleccionada en la partida online de ajedrez (solo vive en el navegador). */
let onlineChessSelected = null;

/** Texto de estado de ajedrez online: añade el jaque o el motivo del final. */
function chessOnlineStatus(boardState, statusText, canPlay) {
  if (boardState.done && boardState.reason) return `${statusText} (${CHESS_END_TEXT[boardState.reason]})`;
  if (boardState.check && canPlay) return `${statusText} · ¡Jaque!`;
  return statusText;
}

/**
 * Tablero online de ajedrez. Las jugadas posibles llegan del servidor
 * (`boardState.legalMoves`); el clic envía `onMove(destino, origen, coronación)`.
 */
function renderChessOnline(boardState, { canPlay = false, onMove, statusText, myPiece = "white" } = {}) {
  if (!board || !boardState) return;
  const legal = canPlay ? boardState.legalMoves || [] : [];
  if (!legal.some((move) => move.from === onlineChessSelected)) onlineChessSelected = null;
  const marks = {
    selected: onlineChessSelected,
    targets: legal.filter((move) => move.from === onlineChessSelected).map((move) => move.to),
    lastMove: boardState.lastMove,
    checkedKing: chessCheckedKing(boardState, boardState.done ? chessOpponent(boardState.turn) : boardState.turn),
  };

  board.replaceChildren();
  // Cada jugador ve sus piezas abajo: las negras ven el tablero girado.
  const order = boardState.cells.map((_, index) => index);
  if (myPiece === "black") order.reverse();
  order.forEach((index) => {
    const piece = boardState.cells[index];
    const cell = document.createElement("button");
    const r = Math.floor(index / BOARD_SIZE);
    const c = index % BOARD_SIZE;
    cell.className = chessSquareClass(index, marks);
    cell.setAttribute("aria-label", `${"abcdefgh"[c]}${BOARD_SIZE - r}`);
    cell.disabled = !canPlay;
    if (piece) cell.append(chessPieceElement(piece, isNewPiece("chess", index, piece)));
    cell.addEventListener("click", () => {
      if (!canPlay) return;
      if (onlineChessSelected !== null && marks.targets.includes(index)) {
        const from = onlineChessSelected;
        if (chessIsPromotion(boardState.cells, from, index)) {
          showPromotionPicker(myPiece, (promotion) => {
            onlineChessSelected = null;
            onMove?.(index, from, promotion);
          });
          return;
        }
        onlineChessSelected = null;
        onMove?.(index, from);
        return;
      }
      onlineChessSelected = legal.some((move) => move.from === index) ? index : null;
      renderChessOnline(boardState, { canPlay, onMove, statusText, myPiece });
    });
    board.append(cell);
  });
  rememberOnlineCells("chess", boardState.cells);
  if (statusText) setStatus(chessOnlineStatus(boardState, statusText, canPlay));
}

// API para el modo online (js/game-online.js) en el navegador.
if (typeof window !== "undefined") {
  window.sobremesaBoard = {
    renderTicTacToe,
    renderConnectFour,
    renderCheckersOnline,
    renderChessOnline,
    reset,
    setStatus,
  };
}

/* global module */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    winnerLine,
    startTicTacToe,
    startConnectFour,
    startMemory,
    startCheckers,
    checkerDirections,
    checkerMovesFor,
    isOnBoard,
    boardIndex,
    addCheckerMove,
    checkMoves,
    finishCheckerTurn,
    applyCheckerMove,
    clickCheckers,
    startChess,
    chessSide,
    addChessDestination,
    addPawnMoves,
    chessDirections,
    addLeaperMoves,
    addSlidingMoves,
    chessMoves,
    chessOpponent,
    chessSquareAttacked,
    chessInCheck,
    chessPseudoMoves,
    chessMakeMove,
    chessLegalMoves,
    chessIsPromotion,
    chessInsufficientMaterial,
    addCastlingMoves,
    showPromotionPicker,
    selectChessPiece,
    finishChessTurn,
    applyChessMove,
    clickChess,
    startSolitaire,
    renderSolitaire,
    clickPile,
    clickCard,
    selectedCards,
    removeSelected,
    moveToColumn,
    moveToFoundation,
    reset,
    getState: () => state,
    renderTicTacToe,
    renderConnectFour,
    renderCheckersOnline,
    onlineCheckerMoves,
    renderChessOnline,
    winningCells,
    findWinningLine,
    celebrate,
    playSound,
  };
}
