import { beforeEach, describe, expect, it } from 'vitest';

const store: Record<string, string> = {};
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => (k in store ? store[k] : null),
  setItem: (k: string, v: string) => void (store[k] = String(v)),
  removeItem: (k: string) => void delete store[k],
  clear: () => Object.keys(store).forEach((k) => delete store[k]),
  key: (i: number) => Object.keys(store)[i] ?? null,
  get length() {
    return Object.keys(store).length;
  },
};

const { adultOn, applyParental, setAdultOn } = await import('../src/core/parental');
const { orderedSections } = await import('../src/core/sections');
import type { Channel, Playlist } from '../src/core/types';

const ch = (id: string, kind: Channel['kind'], group: string): Channel => ({ id, kind, name: id, group, url: 'http://x/' + id });
const pl = {
  items: [
    ch('globo', 'live', 'ABERTOS'),
    ch('xxx1', 'live', 'ADULTOS +18'),
    ch('filme', 'movie', 'AÇÃO'),
    ch('hot', 'movie', 'FILMES XXX'),
    ch('serie', 'series', 'DRAMA'),
    ch('s18', 'series', 'SÉRIES +18'),
  ],
} as unknown as Playlist;

describe('conteúdo adulto (1.0.13)', () => {
  beforeEach(() => localStorage.clear());

  it('vem oculto: some de Ao vivo, Filmes e Séries', () => {
    expect(adultOn()).toBe(false);
    expect(applyParental(pl).items.map((i) => i.id)).toEqual(['globo', 'filme', 'serie']);
  });

  it('ligado na chave, volta tudo', () => {
    setAdultOn(true);
    expect(applyParental(pl).items.map((i) => i.id)).toEqual(['globo', 'xxx1', 'filme', 'hot', 'serie', 's18']);
    setAdultOn(false);
    expect(applyParental(pl).items).toHaveLength(3);
  });

  it('seção criada com nome de adulto some junto', () => {
    const data = { custom: [{ id: 'c1', name: 'Meus +18' }, { id: 'c2', name: 'Esportes' }], members: {}, order: [], sort: 'priority' } as never;
    expect(orderedSections([], data, []).map((s) => s.name)).toEqual(['Esportes']);
    setAdultOn(true);
    expect(orderedSections([], data, []).map((s) => s.name)).toEqual(['Meus +18', 'Esportes']);
  });
});
