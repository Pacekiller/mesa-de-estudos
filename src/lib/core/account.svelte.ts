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
  /** gaveta: Gaveta de ideias · mapa: mapa global · bib: grupos da bibliografia */
  scope: 'gaveta' | 'mapa' | 'bib';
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

/** Referência da bibliografia (etapa 5, fase 4). */
export interface RefRec {
  id: string;
  citekey: string;
  /** Tipo BibTeX: article, book, inproceedings… */
  type: string;
  /** Campos BibTeX em texto Unicode (author, title, year, journal, doi…). */
  fields: Record<string, string>;
  /** Chave do PDF na coleção de arquivos ('' = sem arquivo). */
  file: string;
  /** O PDF sumiu do Drive e a pessoa manteve a referência sem arquivo. */
  lost: boolean;
  /** Grupos (tags com scope "bib"). */
  tags: string[];
  comment: string;
  addedAt: number;
  /** Progresso de leitura (fase 5): página atual, total e quando mudou. */
  progress: { page: number; total: number; at: number };
  updatedAt: number;
}

/** Anotação de um PDF (fase 5), guardada à parte do arquivo. Geometria em frações da página. */
export interface AnnotRec {
  id: string;
  /** Chave da referência (PDF de uma referência) ou do arquivo (PDF solto). */
  doc: string;
  page: number;
  /** skip (0.7.0): correção da voz numa página: itens que a leitura em voz alta não pula. */
  kind: 'highlight' | 'ink' | 'note' | 'skip';
  color: string;
  data: { rects?: number[][]; strokes?: number[][][]; size?: number; pen?: 'pencil' | 'pen'; x?: number; y?: number; read?: number[] };
  text: string;
  createdAt: number;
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
    scope: r.scope === 'mapa' || r.scope === 'bib' ? r.scope : 'gaveta',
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

const fieldsOf = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object' && !Array.isArray(v))
    for (const [k, x] of Object.entries(v)) if (typeof x === 'string' || typeof x === 'number') out[k.toLowerCase().slice(0, 40)] = String(x).slice(0, 20000);
  return out;
};

export const refs = new Coll<RefRec>(
  'refs',
  (r) => ({
    id: String(r.id),
    citekey: String(r.citekey ?? '').slice(0, 120),
    type: String(r.type || 'misc').toLowerCase().slice(0, 30),
    fields: fieldsOf(r.fields),
    file: typeof r.file === 'string' && /^[a-z0-9]{6,40}$/.test(r.file) ? r.file : '',
    lost: !!r.lost,
    tags: keys(r.tags),
    comment: String(r.comment ?? '').slice(0, 8000),
    addedAt: num(r.addedAt) || num(r.updatedAt),
    progress: {
      page: Math.max(0, Math.round(num(r.progress?.page))),
      total: Math.max(0, Math.round(num(r.progress?.total))),
      at: num(r.progress?.at)
    },
    updatedAt: num(r.updatedAt)
  }),
  {
    toBody: (r) => ({ citekey: r.citekey, type: r.type, fields: r.fields, file: r.file, lost: r.lost, tags: r.tags, comment: r.comment, addedAt: r.addedAt, progress: r.progress }),
    fromRow: (r) => ({
      id: r.key, citekey: r.citekey, type: r.type, fields: r.fields, file: r.file, lost: r.lost, tags: r.tags,
      comment: r.comment, addedAt: r.addedAt, progress: r.progress, updatedAt: r.clientUpdated || 0
    })
  }
);

const finite = (v: unknown) => Math.min(1, Math.max(0, Number(v) || 0));
const pts = (v: unknown): number[][] => (Array.isArray(v) ? v.filter(Array.isArray).map((p) => p.slice(0, 4).map(Number)) : []);

export const annots = new Coll<AnnotRec>(
  'annots',
  (r) => {
    const d = r.data && typeof r.data === 'object' ? r.data : {};
    const kind = r.kind === 'ink' || r.kind === 'note' || r.kind === 'skip' ? r.kind : 'highlight';
    return {
      id: String(r.id),
      doc: String(r.doc ?? ''),
      page: Math.max(1, Math.round(num(r.page)) || 1),
      kind,
      color: /^#[0-9a-f]{3,8}$/i.test(r.color ?? '') ? r.color : '#F2C94C',
      data:
        kind === 'highlight'
          ? { rects: pts(d.rects) }
          : kind === 'ink'
            ? { strokes: Array.isArray(d.strokes) ? d.strokes.map(pts) : [], size: num(d.size) || 2, pen: d.pen === 'pen' ? 'pen' : 'pencil' }
            : kind === 'skip'
              ? { read: Array.isArray(d.read) ? [...new Set<number>(d.read.map((n: unknown) => Math.round(num(n))).filter((n: number) => n >= 0))].slice(0, 5000) : [] }
              : { x: finite(d.x), y: finite(d.y) },
      text: String(r.text ?? '').slice(0, 8000),
      createdAt: num(r.createdAt) || num(r.updatedAt),
      updatedAt: num(r.updatedAt)
    };
  },
  {
    toBody: (r) => ({ doc: r.doc, page: r.page, kind: r.kind, color: r.color, data: r.data, text: r.text, createdAt: r.createdAt }),
    fromRow: (r) => ({ id: r.key, doc: r.doc, page: r.page, kind: r.kind, color: r.color, data: r.data, text: r.text, createdAt: r.createdAt, updatedAt: r.clientUpdated || 0 })
  }
);

const ALL = [ideas, tags, mapItems, mapLinks, refs, annots] as const;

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
  return { ideas: ideas.snapshot(), tags: tags.snapshot(), mapItems: mapItems.snapshot(), mapLinks: mapLinks.snapshot(), refs: refs.snapshot(), annots: annots.snapshot() };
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
