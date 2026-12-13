// Controle de videogame (1.0.14, Big Picture): Xbox, PlayStation e outros no padrão "standard".
// Os botões viram as mesmas teclas do controle remoto da TV, então toda a navegação por setas
// do app funciona sem mudar nada nas telas:
//   direcional / analógico esquerdo → setas · A (✕) → OK · B (○) → Voltar
//   Y (△) → Buscar · LB / RB → aba anterior / próxima (no vídeo: canal − / +)
//   X (□) → play/pausa no vídeo · ☰ Start → menu do Big Picture (fora dele, entra no Big Picture)

import { KEY } from './nav';

export interface PadActions {
  menu: () => void;
  tab: (delta: number) => void;
  search: () => void;
}

const DEAD = 0.55;
const FIRST = 380; // ms até começar a repetir (segurando a seta)
const REPEAT = 95; // ms entre repetições

let actions: PadActions | null = null;
let connected = 0;
const subs = new Set<(n: number) => void>();

export function setPadActions(a: PadActions | null): void {
  actions = a;
}
/** Quantos controles estão ligados agora. */
export function padsConnected(): number {
  return connected;
}
export function onPads(f: (n: number) => void): () => void {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}

/** Manda uma tecla "de mentira" para o item em foco, como se viesse do teclado. */
export function sendKey(keyCode: number, key: string): void {
  const t = (document.activeElement as HTMLElement | null) || document.body;
  const mk = (type: string) => {
    const e = new KeyboardEvent(type, { key, bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { get: () => keyCode });
    Object.defineProperty(e, 'which', { get: () => keyCode });
    return e;
  };
  const down = mk('keydown');
  const ok = t.dispatchEvent(down);
  // Teclas sintéticas não "clicam" sozinhas: o OK num botão clica nele (como o Enter de verdade).
  if (ok && !down.defaultPrevented && keyCode === KEY.ENTER) {
    const el = document.activeElement as HTMLElement | null;
    if (el && el !== document.body && el.matches('button, a, [role=button], [role=tab], [role=switch], summary, input[type=checkbox], input[type=radio]')) el.click();
  }
  t.dispatchEvent(mk('keyup'));
  document.documentElement.classList.add('kbd');
}

type Logical = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'menu';

const ARROWS: Record<'up' | 'down' | 'left' | 'right', [number, string]> = {
  up: [KEY.UP, 'ArrowUp'],
  down: [KEY.DOWN, 'ArrowDown'],
  left: [KEY.LEFT, 'ArrowLeft'],
  right: [KEY.RIGHT, 'ArrowRight'],
};

const playerFull = () => !!document.querySelector('.player.full');

function press(k: Logical): void {
  switch (k) {
    case 'up':
    case 'down':
    case 'left':
    case 'right':
      sendKey(ARROWS[k][0], ARROWS[k][1]);
      break;
    case 'a':
      sendKey(KEY.ENTER, 'Enter');
      break;
    case 'b':
      sendKey(KEY.ESC, 'Escape');
      break;
    case 'x':
      if (playerFull()) sendKey(KEY.PLAY_PAUSE, 'MediaPlayPause');
      break;
    case 'y':
      if (!playerFull()) actions?.search();
      break;
    case 'lb':
    case 'rb':
      if (playerFull()) sendKey(k === 'lb' ? KEY.CH_DOWN : KEY.CH_UP, k === 'lb' ? 'PageDown' : 'PageUp');
      else actions?.tab(k === 'lb' ? -1 : 1);
      break;
    case 'menu':
      actions?.menu();
      break;
  }
}

/** Um botão com problema não pode parar a leitura do controle. */
function safePress(k: Logical): void {
  try {
    press(k);
  } catch (e) {
    console.error('controle', e);
  }
}

/** O que está apertado agora num controle (no padrão "standard" do navegador). */
export function readPad(p: Gamepad): Set<Logical> {
  const s = new Set<Logical>();
  const b = (i: number) => !!p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.5);
  const ax = p.axes[0] || 0;
  const ay = p.axes[1] || 0;
  if (b(12) || ay < -DEAD) s.add('up');
  if (b(13) || ay > DEAD) s.add('down');
  if (b(14) || ax < -DEAD) s.add('left');
  if (b(15) || ax > DEAD) s.add('right');
  if (b(0)) s.add('a');
  if (b(1)) s.add('b');
  if (b(2)) s.add('x');
  if (b(3)) s.add('y');
  if (b(4)) s.add('lb');
  if (b(5)) s.add('rb');
  if (b(9) || b(8) || b(16)) s.add('menu');
  return s;
}

let installed = false;
export function installGamepad(): void {
  if (installed || typeof navigator === 'undefined' || !navigator.getGamepads) return;
  installed = true;
  const held = new Map<Logical, number>(); // tecla → quando repete de novo
  // Lê o controle a cada 16 ms enquanto houver um ligado (setInterval, e não requestAnimationFrame:
  // este para quando a janela não está desenhando, e o controle ficaria mudo).
  let timer = 0;
  const count = () => [...navigator.getGamepads()].filter((g) => !!g && g.connected).length;
  const tick = () => {
    const pads = [...navigator.getGamepads()].filter((g): g is Gamepad => !!g && g.connected);
    if (!pads.length) {
      held.clear();
      clearInterval(timer);
      timer = 0;
      return;
    }
    const now = performance.now();
    const down = new Set<Logical>();
    for (const p of pads) readPad(p).forEach((k) => down.add(k));
    // Solta o que não está mais apertado.
    held.forEach((_, k) => {
      if (!down.has(k)) held.delete(k);
    });
    if (document.hasFocus())
      down.forEach((k) => {
        const at = held.get(k);
        const dir = k === 'up' || k === 'down' || k === 'left' || k === 'right';
        if (at === undefined) {
          held.set(k, now + FIRST);
          safePress(k);
        } else if (dir && now >= at) {
          held.set(k, now + REPEAT);
          safePress(k);
        }
      });
  };
  const update = () => {
    connected = count();
    subs.forEach((f) => f(connected));
    if (connected && !timer) timer = window.setInterval(tick, 16);
  };
  window.addEventListener('gamepadconnected', update);
  window.addEventListener('gamepaddisconnected', update);
  update();
}
