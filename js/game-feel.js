/**
 * "Game feeling" de La Sobremesa: ventana de resultado al terminar una partida,
 * lluvia de confeti para quien gana y sonidos cortos.
 *
 * Sin librerías ni archivos externos (la CSP solo permite recursos propios):
 * el confeti se dibuja en un <canvas> y los sonidos se sintetizan con Web Audio.
 * Con "reducir movimiento" activado no hay confeti y la ventana sale sin animación.
 *
 * Se usa desde js/game.js y js/game-online.js como `window.gameFeel?.…`, así que
 * si este script no está cargado los juegos siguen funcionando igual.
 */

const MUTE_KEY = 'sobremesa_muted';
const RESULT_ICONS = { win: '🏆', lose: '😢', draw: '🤝' };
const CONFETTI_COLORS = ['#bb6549', '#d6b86e', '#718064', '#5b8def', '#e88fb4', '#f2c14e'];

/** Notas de cada sonido: [frecuencia Hz, inicio s, duración s, forma de onda, volumen]. */
const SOUNDS = {
  move: [[620, 0, 0.07, 'triangle', 0.07]],
  win: [
    [523.25, 0, 0.14, 'triangle', 0.12],
    [659.25, 0.12, 0.14, 'triangle', 0.12],
    [783.99, 0.24, 0.14, 'triangle', 0.12],
    [1046.5, 0.36, 0.4, 'triangle', 0.14],
  ],
  lose: [
    [392, 0, 0.24, 'sine', 0.12],
    [329.63, 0.22, 0.24, 'sine', 0.12],
    [261.63, 0.44, 0.45, 'sine', 0.12],
  ],
  draw: [
    [440, 0, 0.18, 'sine', 0.1],
    [440, 0.22, 0.28, 'sine', 0.1],
  ],
};

function safeStorage(win) {
  try {
    return win?.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Crea la API de game feeling sobre un documento y una ventana concretos
 * (inyectables para los tests).
 */
function createGameFeel({ doc, win, storage = safeStorage(win) } = {}) {
  let muted = storage?.getItem?.(MUTE_KEY) === '1';
  let audio = null;
  let overlay = null;
  let previousFocus = null;
  const muteButtons = [];

  const reducedMotion = () => Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // --- Sonido ---

  function audioContext() {
    if (audio) return audio;
    const Context = win?.AudioContext || win?.webkitAudioContext;
    if (!Context) return null;
    try {
      audio = new Context();
    } catch {
      return null;
    }
    return audio;
  }

  /** Reproduce un sonido ('move', 'win', 'lose' o 'draw'). Devuelve si ha sonado. */
  function play(name) {
    const notes = SOUNDS[name];
    if (muted || !notes) return false;
    const ctx = audioContext();
    if (!ctx) return false;
    try {
      if (ctx.state === 'suspended') ctx.resume?.();
      const now = ctx.currentTime;
      for (const [frequency, start, duration, type, volume] of notes) {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = type;
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, now + start);
        gain.gain.exponentialRampToValueAtTime(volume, now + start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(now + start);
        oscillator.stop(now + start + duration + 0.05);
      }
      return true;
    } catch {
      return false;
    }
  }

  function updateMuteButtons() {
    for (const button of muteButtons) {
      button.textContent = muted ? '🔇' : '🔊';
      button.setAttribute('aria-pressed', String(muted));
      button.setAttribute('aria-label', muted ? 'Activar sonidos' : 'Silenciar sonidos');
      button.title = muted ? 'Activar sonidos' : 'Silenciar sonidos';
    }
  }

  function setMuted(value) {
    muted = Boolean(value);
    try {
      storage?.setItem?.(MUTE_KEY, muted ? '1' : '0');
    } catch {
      // Sin almacenamiento (modo privado estricto): se recuerda solo en esta página.
    }
    updateMuteButtons();
  }

  /** Añade el botón de silenciar a la barra del juego. */
  function addMuteButton() {
    const host = doc.querySelector?.('.toolbar-actions') || doc.querySelector?.('.game-toolbar');
    if (!host) return null;
    const button = element('button', 'mute-toggle');
    button.type = 'button';
    button.addEventListener('click', () => setMuted(!muted));
    muteButtons.push(button);
    updateMuteButtons();
    host.append(button);
    return button;
  }

  // --- Confeti ---

  /** Lluvia de confeti sobre toda la página. Devuelve si se ha lanzado. */
  function confetti({ pieces = 150, duration = 3000 } = {}) {
    if (reducedMotion() || !doc.body) return false;
    const canvas = element('canvas', 'confetti-canvas');
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return false;
    canvas.setAttribute('aria-hidden', 'true');
    const width = (canvas.width = win?.innerWidth || 800);
    const height = (canvas.height = win?.innerHeight || 600);
    doc.body.append(canvas);

    const random = (min, max) => min + Math.random() * (max - min);
    const parts = Array.from({ length: pieces }, (_, i) => ({
      x: random(0, width),
      y: random(-height * 0.6, -10),
      w: random(6, 11),
      h: random(9, 16),
      vx: random(-2, 2),
      vy: random(2, 5),
      rotation: random(0, Math.PI),
      spin: random(-0.2, 0.2),
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    }));
    const nextFrame = win?.requestAnimationFrame
      ? (callback) => win.requestAnimationFrame(callback)
      : (callback) => setTimeout(() => callback(Date.now()), 16);

    let startedAt = null;
    function frame(time) {
      startedAt ??= time;
      const elapsed = time - startedAt;
      // Los últimos 30 % del tiempo el confeti se desvanece.
      const fade = Math.min(1, Math.max(0, (duration - elapsed) / (duration * 0.3)));
      ctx.clearRect(0, 0, width, height);
      for (const part of parts) {
        part.x += part.vx;
        part.y += part.vy;
        part.vy += 0.04;
        part.rotation += part.spin;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(part.x, part.y);
        ctx.rotate(part.rotation);
        ctx.fillStyle = part.color;
        ctx.fillRect(-part.w / 2, -part.h / 2, part.w, part.h);
        ctx.restore();
      }
      if (elapsed < duration) nextFrame(frame);
      else canvas.remove();
    }
    nextFrame(frame);
    return true;
  }

  // --- Ventana de resultado ---

  function onKeydown(event) {
    if (event.key === 'Escape') closeResult();
  }

  function closeResult() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    doc.removeEventListener?.('keydown', onKeydown);
    previousFocus?.focus?.();
    previousFocus = null;
  }

  /**
   * Muestra la ventana de resultado. `outcome`: 'win', 'lose' o 'draw'.
   * El botón principal cierra la ventana y llama a `onPrimary`.
   */
  function showResult({ outcome = 'win', title, subtitle = '', primaryLabel = 'Revancha', onPrimary } = {}) {
    if (!doc.body) return null;
    closeResult();
    previousFocus = doc.activeElement ?? null;

    overlay = element('div', 'result-overlay');
    const card = element('div', `result-card result-${outcome}`);
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'result-title');
    card.setAttribute('aria-describedby', 'result-subtitle');

    const icon = element('div', 'result-icon', RESULT_ICONS[outcome] ?? RESULT_ICONS.draw);
    icon.setAttribute('aria-hidden', 'true');
    const heading = element('h2', 'result-title', title);
    heading.id = 'result-title';
    const text = element('p', 'result-subtitle', subtitle);
    text.id = 'result-subtitle';

    const primary = element('button', 'result-button', primaryLabel);
    primary.type = 'button';
    primary.addEventListener('click', () => {
      closeResult();
      onPrimary?.();
    });
    const close = element('button', 'result-button result-button-secondary', 'Cerrar');
    close.type = 'button';
    close.addEventListener('click', () => closeResult());
    const actions = element('div', 'result-actions');
    actions.append(primary, close);

    card.append(icon, heading, text, actions);
    overlay.append(card);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) closeResult();
    });
    doc.addEventListener?.('keydown', onKeydown);
    doc.body.append(overlay);
    primary.focus?.();

    play(outcome);
    if (outcome === 'win') confetti();
    return overlay;
  }

  return {
    showResult,
    closeResult,
    confetti,
    play,
    setMuted,
    addMuteButton,
    isMuted: () => muted,
    isOpen: () => overlay !== null,
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.gameFeel = createGameFeel({ doc: document, win: window });
  const mountMuteButton = () => window.gameFeel.addMuteButton();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountMuteButton);
  else mountMuteButton();
}

/* global module */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createGameFeel, SOUNDS, MUTE_KEY, RESULT_ICONS };
}
