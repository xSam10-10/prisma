import { detectXtreamFromUrl, parseM3U } from './m3u';
import { cleanLabel } from './logos';
import { isBackupOf, parseEpisodeName, sameChannelKey, simplifyGroups, simplifyName } from './names';
import { fetchText } from './net';
import { idbDel, idbGet, idbRebuild, idbTrySet, storageRoom } from './storage';
import { LITE } from './platform';
import { isPacked, packPlaylist, unpackPlaylist, type PackedPlaylist } from './packlist';
import { SourceError, type Category, type Channel, type ItemKind, type Playlist, type SourceConfig } from './types';
import * as xtream from './xtream';
import { VERSION } from '../version';

const PLAYLIST_KEY = 'playlist';

export type Progress = (msg: string) => void;

/**
 * Arruma a lista para exibir:
 *  · tira emojis e símbolos decorativos (ex.: "♦ CANAIS | FHD ⭐");
 *  · categoria sem termos de codificação ("CANAIS | FHD H265" → "CANAIS | FHD"), se não repetir nome;
 *  · nome curto do canal, até a qualidade ("GLOBO RJ HD [ALT]" → "GLOBO RJ HD");
 *  · fontes reserva do mesmo canal ([ALT], BACKUP, H265… ou o mesmo nome em outro servidor) viram um só,
 *    e as outras versões passam a ser "fonte 2, 3…" (o player troca sozinho se uma cair);
 *  · canais diferentes com o mesmo nome no mesmo servidor ficam separados e numerados: "XXX 4K 1" … "XXX 4K 10".
 */
export function tidyPlaylist(p: Playlist): Playlist {
  const seen = new Map<string, Channel>();
  const twins = new Map<string, Channel[]>();
  const out: Channel[] = [];
  for (const it of p.items) it.group = cleanLabel(it.group);
  const groupName = simplifyGroups(p.items.map((i) => i.group));
  for (const it of p.items) {
    it.group = groupName.get(it.group) ?? it.group;
    const full = cleanLabel(it.fullName ?? it.name);
    it.fullName = full;
    it.name = simplifyName(full);
    if (it.kind === 'live') {
      // Junta só fontes do mesmo canal ([ALT], BACKUP, H265…); canais numerados ou de nome parecido ficam separados.
      const key = it.group + '|' + sameChannelKey(full);
      const first = seen.get(key);
      const sameName = !!first && (first.fullName ?? '').toLowerCase() === full.toLowerCase();
      if (first && sameName && !isBackupOf(first.url, it.url)) {
        // Mesmo nome, mesmo servidor: outro canal. Fica separado e ganha número no fim.
        const list = twins.get(key) ?? [first];
        list.push(it);
        twins.set(key, list);
      } else if (first) {
        const extra = [it.url, ...(it.altUrls ?? [])].filter((u) => u && u !== first.url && !(first.altUrls ?? []).includes(u));
        first.altUrls = [...(first.altUrls ?? []), ...extra];
        if (!first.logo && it.logo) first.logo = it.logo;
        continue;
      } else {
        seen.set(key, it);
      }
    }
    out.push(it);
  }
  for (const list of twins.values()) list.forEach((c, i) => (c.name = `${c.name} ${i + 1}`));
  p.items = groupM3uSeries(out);
  p.tidied = VERSION;
  return p;
}

/** Listas M3U mandam cada episódio solto: junta em séries com temporadas. */
function groupM3uSeries(items: Channel[]): Channel[] {
  const shows = new Map<string, Channel>();
  const out: Channel[] = [];
  for (const it of items) {
    const ep = it.kind === 'series' && it.url ? parseEpisodeName(it.fullName ?? it.name) : null;
    if (!ep) {
      out.push(it);
      continue;
    }
    const key = it.group + '|' + ep.show.toLowerCase();
    let show = shows.get(key);
    if (!show) {
      show = { id: 'ms' + key.length.toString(36) + '_' + hashKey(key), kind: 'series', name: ep.show, fullName: ep.show, group: it.group, logo: it.logo, url: '', episodes: [] };
      shows.set(key, show);
      out.push(show);
    }
    show.episodes!.push({ id: it.id, season: ep.season, number: ep.number, title: ep.title || `Episódio ${ep.number}`, url: it.url, cover: it.logo });
  }
  for (const s of shows.values()) s.episodes!.sort((a, b) => a.season - b.season || a.number - b.number);
  return out;
}

function hashKey(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Carrega a lista de qualquer origem e devolve no modelo único. */
export async function loadSource(src: SourceConfig, onProgress: Progress = () => {}): Promise<Playlist> {
  return tidyPlaylist(await loadSourceRaw(src, onProgress));
}

async function loadSourceRaw(src: SourceConfig, onProgress: Progress = () => {}): Promise<Playlist> {
  if (src.type === 'xtream') {
    onProgress('Entrando na conta…');
    const account = await xtream.login(src);
    onProgress('Baixando canais, filmes e séries…');
    const items = await xtream.loadAll(src);
    if (!items.length) throw new SourceError('empty', 'A lista está vazia.');
    return { source: src, loadedAt: Date.now(), items, account };
  }

  let text: string;
  if (src.type === 'm3u') {
    // Link get.php do Xtream: usa a API, que traz guia e categorias melhores.
    const x = detectXtreamFromUrl(src.url);
    if (x) {
      try {
        return await loadSourceRaw({ type: 'xtream', name: src.name, ...x }, onProgress);
      } catch (e) {
        if (e instanceof SourceError && (e.code === 'auth' || e.code === 'expired')) throw e;
        // Se a API falhar por outro motivo, cai para a leitura M3U normal.
      }
    }
    onProgress('Baixando a lista…');
    text = await fetchText(src.url, 120000);
  } else {
    text = src.content;
  }

  onProgress('Lendo os canais…');
  if (!/#EXTINF/i.test(text)) {
    if (/<html|<!doctype/i.test(text)) throw new SourceError('auth', 'O link não devolveu uma lista. Confira o endereço ou se a lista está ativa.');
    throw new SourceError('format', 'O arquivo não parece ser uma lista M3U.');
  }
  const parsed = parseM3U(text, src.type === 'm3u' ? src.url : undefined);
  if (!parsed.items.length) throw new SourceError('empty', 'A lista está vazia.');
  return { source: src, loadedAt: Date.now(), items: parsed.items, epgUrl: parsed.epgUrl };
}

export async function savePlaylist(p: Playlist): Promise<void> {
  // TV LG: pouco espaço (~24 MB) — guarda compacta. Se não couber por cima da
  // antiga (o banco precisa das duas por um instante), apaga a antiga e tenta de novo.
  const t0 = Date.now();
  let value: Playlist | PackedPlaylist = p;
  if (LITE) {
    try {
      value = packPlaylist(p);
    } catch (e) {
      console.warn('[PRISMA] compactar a lista falhou:', (e as Error)?.message);
    }
  }
  if (await idbTrySet(PLAYLIST_KEY, value)) {
    console.info('[PRISMA] lista gravada em', Date.now() - t0, 'ms', isPacked(value) ? '(compacta)' : '');
    return;
  }
  console.warn('[PRISMA] lista não coube; recriando o banco');
  // Sem espaço: recria o banco com a lista primeiro e o resto pequeno depois
  // (guia, capas e atualização baixada saem; voltam sozinhos se couberem).
  const ok = await idbRebuild([PLAYLIST_KEY, value], ['tops', 'sports', 'tmdb']);
  console.info('[PRISMA] banco recriado; lista', ok ? 'gravada' : 'NÃO gravada', 'em', Date.now() - t0, 'ms');
}

/**
 * TV LG: a lista guardada ocupa ~14 MB dos ~22 MB do app e o espaço do que é
 * apagado só volta quando o app fecha. Regravar a mesma lista (depois de uma
 * atualização do app) não cabe junto com a antiga e, na 1.0.2, recriar o banco
 * fazia a lista sumir. Só regrava se couber; senão fica arrumada só na memória
 * e a cópia guardada continua valendo.
 */
const RESAVE_ROOM = 16 * 1024 * 1024;
async function resaveIfRoom(p: Playlist): Promise<void> {
  const room = await storageRoom();
  if (room < RESAVE_ROOM) {
    console.info('[PRISMA] lista arrumada só na memória (pouco espaço:', Math.round(room / 1048576), 'MB livres)');
    return;
  }
  await savePlaylist(p).catch(() => {});
}

export async function loadSavedPlaylist(): Promise<Playlist | undefined> {
  const raw = await idbGet<Playlist | PackedPlaylist>(PLAYLIST_KEY);
  if (!raw) return undefined;
  const p = isPacked(raw) ? unpackPlaylist(raw) : raw;
  // 1.0.2: a lista já é guardada arrumada. Só arruma de novo depois de uma
  // atualização do app (regras novas); na TV LG isso tirava ~18% da abertura.
  if (p.tidied === VERSION) {
    // TV LG com a lista ainda no formato antigo (grande): regrava compacta.
    if (LITE && !isPacked(raw)) void resaveIfRoom(p);
    return p;
  }
  const t = tidyPlaylist(p);
  if (LITE) void resaveIfRoom(t);
  else void savePlaylist(t).catch(() => {});
  return t;
}

export async function clearPlaylist(): Promise<void> {
  await idbDel(PLAYLIST_KEY);
}

/** Categorias na ordem em que aparecem na lista. */
export function categoriesOf(items: Channel[], kind: ItemKind): Category[] {
  const map = new Map<string, Category>();
  for (const it of items) {
    if (it.kind !== kind) continue;
    const c = map.get(it.group);
    if (c) c.count++;
    else map.set(it.group, { id: it.group, name: it.group, kind, count: 1 });
  }
  return [...map.values()];
}
