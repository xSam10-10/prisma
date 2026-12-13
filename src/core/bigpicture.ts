// Big Picture (1.0.14, pedido do Samuel): modo "sofá" da versão de Windows, no estilo do
// Big Picture da Steam. Tela cheia, interface de TV (a mesma navegação por setas da LG),
// controle de videogame (src/ui/gamepad.ts), barra de botões no rodapé e menu lateral (☰).
// Entrar: botão 🎮 no topo, Ajustes › Tela ou o botão ☰ (Start) do controle. Sair: menu ☰.

import { useEffect, useState } from 'react';
import { IS_ANDROID, IS_WEBOS } from './platform';

interface DesktopWin {
  setFullScreen?: (on: boolean) => Promise<boolean>;
  onFullScreen?: (cb: (on: boolean) => void) => () => void;
  quit?: () => Promise<void>;
}
const desk = (): DesktopWin | undefined => (window as unknown as { prismaDesktop?: DesktopWin }).prismaDesktop;

/** Só na versão de Windows (e no navegador do computador, para testar). */
export const CAN_BIG_PICTURE = typeof window !== 'undefined' && !IS_WEBOS && !IS_ANDROID && (!!desk() || !!import.meta.env.DEV);

const START_KEY = 'prisma.bigPicture.start';
let on = false;
const subs = new Set<(v: boolean) => void>();

export function bigPicture(): boolean {
  return on;
}

function fullScreen(v: boolean): void {
  const d = desk();
  if (d?.setFullScreen) {
    void d.setFullScreen(v).catch(() => {});
    return;
  }
  // Navegador (testes): tela cheia do HTML. Só funciona depois de um clique ou tecla.
  try {
    if (v && !document.fullscreenElement) void document.documentElement.requestFullscreen?.().catch(() => {});
    else if (!v && document.fullscreenElement) void document.exitFullscreen?.().catch(() => {});
  } catch {
    /* ignora */
  }
}

export function setBigPicture(v: boolean): void {
  if (!CAN_BIG_PICTURE || v === on) return;
  on = v;
  const html = document.documentElement;
  html.classList.toggle('bigpic', v);
  // Entra já com o foco visível (navegação por controle/teclado).
  if (v) html.classList.add('kbd');
  fullScreen(v);
  subs.forEach((f) => f(v));
}

export function onBigPicture(f: (v: boolean) => void): () => void {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}

export function useBigPicture(): boolean {
  const [v, setV] = useState(on);
  useEffect(() => onBigPicture(setV), []);
  return v;
}

/** Abrir o PRISMA já em Big Picture (vale para este computador, não vai para os outros aparelhos). */
export function startInBigPicture(): boolean {
  try {
    return localStorage.getItem(START_KEY) === '1';
  } catch {
    return false;
  }
}
export function setStartInBigPicture(v: boolean): void {
  try {
    localStorage.setItem(START_KEY, v ? '1' : '0');
  } catch {
    /* ignora */
  }
}

/** Fechar o PRISMA (menu do Big Picture). */
export function quitApp(): void {
  const d = desk();
  if (d?.quit) void d.quit();
  else window.close();
}

let installed = false;
/** Liga uma vez, na abertura: sair da tela cheia (F11, Shift+Esc) também sai do Big Picture. */
export function installBigPicture(): void {
  if (installed || !CAN_BIG_PICTURE) return;
  installed = true;
  desk()?.onFullScreen?.((full) => {
    if (!full && on) setBigPicture(false);
  });
  if (!desk())
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && on) setBigPicture(false);
    });
  if (startInBigPicture()) setBigPicture(true);
}
