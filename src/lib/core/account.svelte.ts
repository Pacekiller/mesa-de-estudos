import type PocketBase from 'pocketbase';
import { Coll } from './coll.svelte';
import { localStore } from './localstore';
import { uid } from './util';

/**
 * Listas da conta que não pertencem a uma mesa: as ideias da Gaveta (aparecem em qualquer
 * Gaveta, de qualquer mesa), as tags e o mapa mental global. Sincronizadas como as mesas.
 */
export interface IdeaRec {
  id: string;
  /** Texto simples, com menções em código (@[w:chave]). */
  text: string;
  tags: string[];
  /** Mesa onde a ideia nasceu (tag fixa) e o nome dela na época, se a mesa sumir. */
  desk: string;
  deskName: string;
  createdAt: number;
  updatedAt: number;
}

export interface TagRec {
  id: string;
  name: string;
  scope: 'gaveta' | 'mapa';
  /** Tags do mapa podem ser agrupadas. */
  groupName: string;
  color: string;
  fixed: boolean;
  updatedAt: number;
}

export interface MapItem {
  id: string;
  /** Chave do widget para o qual o item aponta. */
  widget: string;
  x: number;
  y: number;
  tags: string[];
  updatedAt: number;
}

export interface MapLink {
  id: string;
  a: string;
  b: string;
  updatedAt: number;
}

const keys = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : []);
const num = (v: unknown) => (Number.isFinite(+(v as number)) ? +(v as number) : 0);

export const ideas = new Coll<IdeaRec>(
  'ideas',
  (r) => ({
    id: String(r.id),
    text: String(r.text ?? '').slice(0, 4000),
    tags: keys(r.tags),
    desk: String(r.desk ?? ''),
    deskName: String(r.deskName ?? '').slice(0, 60),
    createdAt: num(r.createdAt) || num(r.updatedAt),
    updatedAt: num(r.updatedAt)
  }),
  {
    toBody: (r) => ({ text: r.text, tags: r.tags, desk: r.desk, deskName: r.deskName, createdAt: r.createdAt }),
    fromRow: (r) => ({ id: r.key, text: r.text, tags: r.tags, desk: r.desk, deskName: r.deskName, createdAt: r.createdAt, updatedAt: r.clientUpdated || 0 })
  }
);

export const tags = new Coll<TagRec>(
  'tags',
  (r) => ({
    id: String(r.id),
    name: String(r.name || 'tag').slice(0, 40),
    scope: r.scope === 'mapa' ? 'mapa' : 'gaveta',
    groupName: String(r.groupName ?? '').slice(0, 40),
    color: /^#[0-9a-f]{3,8}$/i.test(r.color ?? '') ? r.color : '',
    fixed: !!r.fixed,
    updatedAt: num(r.updatedAt)
  }),
  {
    toBody: (r) => ({ name: r.name, scope: r.scope, groupName: r.groupName, color: r.color, fixed: r.fixed }),
    fromRow: (r) => ({ id: r.key, name: r.name, scope: r.scope, groupName: r.groupName, color: r.color, fixed: r.fixed, updatedAt: r.clientUpdated || 0 })
  }
);

export const mapItems = new Coll<MapItem>(
  'map_items',
  (r) => ({ id: String(r.id), widget: String(r.widget ?? ''), x: num(r.x), y: num(r.y), tags: keys(r.tags), updatedAt: num(r.updatedAt) }),
  {
    toBody: (r) => ({ widget: r.widget, x: Math.round(r.x), y: Math.round(r.y), tags: r.tags }),
    fromRow: (r) => ({ id: r.key, widget: r.widget, x: r.x, y: r.y, tags: r.tags, updatedAt: r.clientUpdated || 0 })
  }
);

export const mapLinks = new Coll<MapLink>(
  'map_links',
  (r) => ({ id: String(r.id), a: String(r.a ?? ''), b: String(r.b ?? ''), updatedAt: num(r.updatedAt) }),
  {
    toBody: (r) => ({ a: r.a, b: r.b }),
    fromRow: (r) => ({ id: r.key, a: r.a, b: r.b, updatedAt: r.clientUpdated || 0 })
  }
);

const ALL = [ideas, tags, mapItems, mapLinks] as const;

/** Abre as listas da conta (ou do dispositivo, sem conta). */
export async function openAccount(pb: PocketBase | null, owner: string | null) {
  await Promise.all(ALL.map((c) => (pb && owner ? c.openServer(pb, owner) : c.openLocal())));
}

/** Conta nova: leva as listas deste dispositivo para a conta (as chaves continuam). */
export async function adoptLocalAccount() {
  const store = await localStore();
  for (const c of ALL) {
    const rows = (await store.widgets(`local#${c.name}`)) as unknown as { id: string }[];
    for (const r of rows) (c as Coll<any>).put({ ...r, updatedAt: Date.now() });
  }
}

export function flushAccount() {
  ALL.forEach((c) => c.flushNow());
}

/** Para o backup. */
export function exportAccount() {
  return { ideas: ideas.snapshot(), tags: tags.snapshot(), mapItems: mapItems.snapshot(), mapLinks: mapLinks.snapshot() };
}

/** Importação de backup: só troca as listas que o arquivo traz (backups antigos não as têm). */
export function importAccount(b: Record<string, unknown>) {
  const ok = /^[a-z0-9]{6,40}$/;
  const rows = (v: unknown) => (Array.isArray(v) ? v.filter((r) => r && typeof r === 'object' && ok.test((r as { id: string }).id)) : null);
  const pairs: [Coll<any>, unknown][] = [[ideas, b.ideas], [tags, b.tags], [mapItems, b.mapItems], [mapLinks, b.mapLinks]];
  for (const [c, v] of pairs) {
    const list = rows(v);
    if (list) c.replaceAll(list.map((r) => ({ ...(r as object), updatedAt: Date.now() })));
  }
}

/** Tag pelo nome (sem diferenciar maiúsculas); cria se não existir. */
export function tagByName(name: string, scope: TagRec['scope'], groupName = ''): TagRec | null {
  const n = name.trim().slice(0, 40);
  if (!n) return null;
  const found = tags.list.find((t) => t.scope === scope && t.name.toLowerCase() === n.toLowerCase());
  if (found) return found;
  const t: TagRec = { id: uid(), name: n, scope, groupName, color: '', fixed: false, updatedAt: Date.now() };
  tags.put(t);
  return tags.items[t.id];
}
