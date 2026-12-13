import { useEffect, useRef, useState } from 'react';
import { quitApp, setBigPicture } from '../core/bigpicture';
import { Brand } from './bits';
import { onPads, padsConnected, sendKey } from './gamepad';
import { focusEl, KEY, pushBack } from './nav';
import type { Layout } from './layout';

// Big Picture (1.0.14): casca no estilo do Big Picture da Steam por cima das telas normais —
// faixa de rodapé com os botões do controle e o relógio, e o menu lateral (☰).

export interface BpItem {
  id: string;
  label: string;
  icon: string;
}

/** Símbolo de botão do controle (círculo claro com a letra, como no rodapé da Steam). */
function Glyph({ k }: { k: string }) {
  const wide = k.length > 1;
  return <span className={'bp-glyph' + (wide ? ' wide' : '')} aria-hidden="true">{k}</span>;
}

function useClock(): string {
  const fmt = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const [t, setT] = useState(fmt);
  useEffect(() => {
    const i = window.setInterval(() => setT(fmt()), 10000);
    return () => clearInterval(i);
  }, []);
  return t;
}

export function BigPictureFooter({ L, onMenu, onSearch }: { L: Layout; onMenu: () => void; onSearch: () => void }) {
  const clock = useClock();
  const [pads, setPads] = useState(padsConnected());
  useEffect(() => onPads(setPads), []);
  const back = () => sendKey(KEY.ESC, 'Escape');
  // Sem controle: mostra as teclas do teclado.
  const hints: [string, string, (() => void) | undefined][] = pads
    ? [['A', 'Selecionar', undefined], ['B', 'Voltar', back], ['Y', 'Buscar', onSearch], ['LB RB', 'Abas', undefined], ['☰', 'Menu', onMenu]]
    : [['Enter', 'Selecionar', undefined], ['Esc', 'Voltar', back], ['☰', 'Menu', onMenu]];
  return (
    <div className="bp-foot" style={{ paddingLeft: L.px, paddingRight: L.px, paddingBottom: L.safeY }}>
      <span className="bp-clock">{clock}</span>
      <span className="bp-pad">{pads ? `🎮 ${pads > 1 ? `${pads} controles` : 'Controle conectado'}` : 'Sem controle · use o teclado'}</span>
      <div style={{ flexGrow: 1 }} />
      {hints.map(([k, label, fn]) =>
        fn ? (
          <button key={label} className="bp-hint" onClick={fn} tabIndex={-1}>
            {k.split(' ').map((x) => <Glyph key={x} k={x} />)}
            <span>{label}</span>
          </button>
        ) : (
          <span key={label} className="bp-hint">
            {k.split(' ').map((x) => <Glyph key={x} k={x} />)}
            <span>{label}</span>
          </span>
        ),
      )}
    </div>
  );
}

/** Menu lateral do Big Picture (☰), como o menu da Steam. */
export function BigPictureMenu({ items, current, onPick, onClose }: { items: BpItem[]; current: string; onPick: (id: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current?.querySelector<HTMLElement>('[data-current]') ?? ref.current?.querySelector<HTMLElement>('[data-nav]');
    focusEl(el);
    const off = pushBack(() => {
      onClose();
      return true;
    });
    return () => {
      off();
      if (prev && document.contains(prev)) focusEl(prev);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="bp-menu-wrap" data-nav-scope="">
      <div className="bp-menu" ref={ref} role="menu" aria-label="Menu do Big Picture">
        <div className="bp-menu-brand"><Brand size={40} /></div>
        {items.map((it) => (
          <button key={it.id} role="menuitem" data-nav="" data-current={it.id === current ? '' : undefined} className={'bp-item' + (it.id === current ? ' on' : '')} onClick={() => onPick(it.id)}>
            <span className="bp-ic" aria-hidden="true">{it.icon}</span>
            <span>{it.label}</span>
          </button>
        ))}
        <div style={{ flexGrow: 1 }} />
        <div className="bp-sep" />
        <button role="menuitem" data-nav="" className="bp-item" onClick={() => { onClose(); setBigPicture(false); }}>
          <span className="bp-ic" aria-hidden="true">⤢</span>
          <span>Sair do Big Picture</span>
        </button>
        <button role="menuitem" data-nav="" className="bp-item" onClick={quitApp}>
          <span className="bp-ic" aria-hidden="true">✕</span>
          <span>Fechar o PRISMA</span>
        </button>
      </div>
      <div className="bp-menu-dim" onClick={onClose} />
    </div>
  );
}
