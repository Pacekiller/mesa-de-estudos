import { MAIN_DESK, type DeskRec, type WidgetRec } from './types';
import { normalize } from './backend';
import { desk, deskOf, exportAll, restoreWidget, touch } from './desk.svelte';
import { desks, NAME_MAX, normDeskLook } from './desks.svelte';
import { mergeThemes, themes } from './appearance.svelte';
import { annots, exportAccount, ideas, mapItems, mapLinks, refs, tags, type AnnotRec, type IdeaRec, type MapItem, type MapLink, type RefRec, type TagRec } from './account.svelte';
import { citedImageKeys, imageBlob, importDocument, importImage, PDF } from './files.svelte';
import { Zip, ZipPassThrough, strToU8, strFromU8, unzip } from 'fflate';
import { clone, uid } from './util';
import { localStore } from './localstore';

/**
 * Backup e importação com merge.
 *
 * O backup (versão 5, 0.7.0) é um .zip: backup.json com as mesas, os widgets, a Gaveta, o mapa
 * global, a Bibliografia e as anotações, e a pasta arquivos/ com as imagens citadas e os PDFs
 * (das referências e dos widgets PDF), com as mesmas chaves. Assim um app sem conta importa a
 * mesa inteira de outro. O backup antigo (versão 4, um .json com as imagens dentro) continua
 * sendo lido.
 * Importar não substitui nada: entra o que não existe; widget idêntico ao que já está aqui é
 * ignorado; e os conflitos vão para uma tela de revisão, lado a lado:
 *   - a mesma chave com conteúdo diferente (versões do mesmo widget);
 *   - outro widget do mesmo tipo e título (provavelmente o mesmo, de outra conta).
 * Em cada conflito: manter o atual, usar o importado ou manter os dois.
 */

const KEY = /^[a-z0-9]{6,40}$/;
const okKey = (k: unknown): k is string => typeof k === 'string' && KEY.test(k);

export interface BackupImage {
  key: string;
  name: string;
  data: string;
}

/** Arquivo do backup .zip: imagem ou PDF, com a chave que os widgets e as referências citam. */
export interface BackupFile {
  key: string;
  name: string;
  mime: string;
  data: Uint8Array;
}

export interface Backup {
  desks: DeskRec[];
  widgets: WidgetRec[];
  ideas: IdeaRec[] | null;
  tags: TagRec[] | null;
  mapItems: MapItem[] | null;
  mapLinks: MapLink[] | null;
  /** Bibliografia (fase 4). Os PDFs não vão no backup: ficam na conta ou no Google Drive. */
  refs: RefRec[] | null;
  /** Anotações dos PDFs (fase 5). */
  annots: AnnotRec[] | null;
  images: BackupImage[];
  /** Backup .zip (versão 5): imagens e PDFs em arquivos. */
  files: BackupFile[];
  /** Temas próprios (0.8.0). */
  themes: unknown[];
}

/* ------------------------------------------------------------------ gerar */

/** Chaves dos PDFs: os das referências e os dos widgets PDF soltos. */
function docKeys(widgets: WidgetRec[]): string[] {
  const out = new Set<string>();
  for (const r of refs.list) if (r.file) out.add(r.file);
  for (const w of widgets) {
    const d = w.data as { file?: unknown; ref?: unknown };
    if (w.type === 'pdf' && !d?.ref && typeof d?.file === 'string' && okKey(d.file)) out.add(d.file);
  }
  return [...out];
}

const extOf = (mime: string) => ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', [PDF]: 'pdf' })[mime] ?? 'bin';

export interface ZipResult {
  blob: Blob;
  images: number;
  docs: number;
  /** Arquivos que não estavam disponíveis agora (sem rede, Drive sem conexão, apagado). */
  missing: number;
}

/**
 * Backup .zip. `withFiles`: inclui as imagens citadas e os PDFs. Os arquivos vão sem
 * compressão (imagem e PDF já são comprimidos) e são escritos um de cada vez.
 */
export async function buildBackupZip(withFiles: boolean, progress?: (done: number, total: number) => void): Promise<ZipResult> {
  const widgets = exportAll();
  const chunks: Uint8Array[] = [];
  let fail: unknown = null;
  const zip = new Zip((err, data) => {
    if (err) fail = err;
    else chunks.push(data);
  });
  const put = (path: string, data: Uint8Array) => {
    const f = new ZipPassThrough(path);
    zip.add(f);
    f.push(data, true);
  };
  const manifest: { key: string; name: string; mime: string; path: string }[] = [];
  let images = 0;
  let docs = 0;
  let missing = 0;
  if (withFiles) {
    const imgKeys = await citedImageKeys(widgets.map((w) => JSON.stringify(w.data)));
    const all = [...imgKeys.map((k) => ({ k, doc: false })), ...docKeys(widgets).map((k) => ({ k, doc: true }))];
    let done = 0;
    for (const { k, doc } of all) {
      progress?.(done++, all.length);
      const got = await imageBlob(k).catch(() => null);
      if (!got) {
        missing++;
        continue;
      }
      const mime = got.blob.type || (doc ? PDF : 'image/png');
      const path = `arquivos/${k}.${extOf(mime)}`;
      put(path, new Uint8Array(await got.blob.arrayBuffer()));
      manifest.push({ key: k, name: got.name, mime, path });
      if (doc) docs++;
      else images++;
    }
    progress?.(all.length, all.length);
  }
  const json = JSON.stringify({ app: 'mesa-de-estudos', v: 5, desks: desks.snapshot(), widgets, ...exportAccount(), themes: themes.custom, images: [], files: manifest }, null, 1);
  put('backup.json', strToU8(json));
  zip.end();
  if (fail) throw fail;
  return { blob: new Blob(chunks as BlobPart[], { type: 'application/zip' }), images, docs, missing };
}

/** Lê um backup: .zip (versão 5) ou .json (versões anteriores). */
export async function readBackupFile(f: Blob): Promise<Backup> {
  const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
  if (!(head[0] === 0x50 && head[1] === 0x4b)) return parseBackup(await f.text());
  const raw = new Uint8Array(await f.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((res, rej) =>
    unzip(raw, (err, data) => (err ? rej(new Error('Este .zip não pôde ser lido (arquivo corrompido?).')) : res(data)))
  );
  const main = entries['backup.json'];
  if (!main) throw new Error('Este .zip não é um backup da Mesa de Estudos (falta o backup.json).');
  const b = parseBackup(strFromU8(main));
  let p: any = {};
  try {
    p = JSON.parse(strFromU8(main));
  } catch {}
  for (const m of Array.isArray(p.files) ? p.files : []) {
    if (!m || !okKey(m.key) || typeof m.path !== 'string') continue;
    const data = entries[m.path];
    if (!data) continue;
    const mime = typeof m.mime === 'string' ? m.mime : '';
    if (mime !== PDF && !/^image\/(png|jpeg|webp|gif)$/.test(mime)) continue;
    b.files.push({ key: m.key, name: String(m.name ?? '').slice(0, 180), mime, data });
  }
  return b;
}

/* ------------------------------------------------------------------- ler */

/** Lê e valida um backup de qualquer versão. Lança Error com a explicação. */
export function parseBackup(text: string): Backup {
  let p: any;
  try {
    p = JSON.parse(text);
  } catch {
    throw new Error('Este arquivo não é um backup válido (JSON malformado).');
  }
  const deskRows: DeskRec[] = [];
  for (const d of Array.isArray(p?.desks) ? p.desks : []) {
    if (!d || !okKey(d.id) || deskRows.some((x) => x.id === d.id)) continue;
    const look = normDeskLook(d.look);
    deskRows.push({ id: d.id, name: String(d.name || 'Mesa').slice(0, NAME_MAX), order: +d.order || 0, updatedAt: Date.now(), ...(look ? { look } : {}) });
  }
  const raw = Array.isArray(p?.widgets) ? p.widgets : Object.values(p?.widgets ?? {});
  const widgets: WidgetRec[] = [];
  let z = 0;
  for (const w of raw as any[]) {
    if (!w || typeof w.type !== 'string' || typeof w.data !== 'object' || !w.data) continue;
    // Backup antigo (sem mesas): tudo na principal.
    const deskKey = okKey(w.desk) ? w.desk : MAIN_DESK;
    widgets.push(
      normalize({
        id: okKey(w.id) ? w.id : uid(),
        type: w.type,
        title: String(w.title || w.type).slice(0, 200),
        x: Math.max(0, +w.x || 0),
        y: Math.max(0, +w.y || 0),
        w: Math.max(120, +w.w || 300),
        h: Math.max(100, +w.h || 240),
        z: +w.z || ++z,
        closed: !!w.closed,
        kept: w.kept ?? !!w.closed,
        data: w.data,
        updatedAt: +w.updatedAt || Date.now(),
        desk: deskKey,
        permanent: !!w.permanent,
        global: !!w.global,
        hiddenIn: Array.isArray(w.hiddenIn) ? w.hiddenIn.filter(okKey) : [],
        places: w.places && typeof w.places === 'object' ? w.places : {},
        mentions: Array.isArray(w.mentions) ? w.mentions.filter(okKey) : [],
        gone: !!w.gone,
        heir: okKey(w.heir) ? w.heir : '',
        toolsHidden: !!w.toolsHidden
      })
    );
  }
  if (!widgets.length) throw new Error('Este arquivo não contém widgets. Use um backup gerado por esta aplicação.');
  const rows = <T>(v: unknown): T[] | null => (Array.isArray(v) ? (v.filter((r) => r && typeof r === 'object' && okKey(r.id)) as T[]) : null);
  const images = (Array.isArray(p?.images) ? p.images : []).filter(
    (i: any) => i && okKey(i.key) && typeof i.data === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/.test(i.data)
  ) as BackupImage[];
  return { desks: deskRows, widgets, ideas: rows(p.ideas), tags: rows(p.tags), mapItems: rows(p.mapItems), mapLinks: rows(p.mapLinks), refs: rows(p.refs), annots: rows(p.annots), images, files: [], themes: Array.isArray(p?.themes) ? p.themes : [] };
}

/* ------------------------------------------------- mesa sem conta → conta */

/**
 * O que está guardado neste dispositivo no modo sem conta (todas as mesas, os widgets de
 * todas elas, a Gaveta e o mapa global), no formato do backup. As imagens não entram aqui:
 * elas sobem pela fila de envio (adoptLocalFiles), com as mesmas chaves.
 * Devolve null quando não há nada guardado sem conta.
 */
export async function localBackup(): Promise<Backup | null> {
  const store = await localStore();
  if (!(await store.get('local:started'))) return null;
  const raw = (await store.widgets('local')) as WidgetRec[];
  if (!raw.length) return null;
  const list = async (name: string) => await store.widgets(`local#${name}`);
  // Passa pela mesma validação do backup em arquivo.
  return parseBackup(
    JSON.stringify({
      desks: await list('desks'),
      widgets: raw,
      ideas: await list('ideas'),
      tags: await list('tags'),
      mapItems: await list('map_items'),
      mapLinks: await list('map_links'),
      refs: await list('refs'),
      annots: await list('annots'),
      images: [],
      files: []
    })
  );
}

/** Há algo a levar: mesas, widgets ou conflitos (o que já está igual na conta não conta). */
export const planHasWork = (p: Plan) =>
  p.newDesks.length > 0 || p.add.length > 0 || p.conflicts.length > 0 || (p.backup.refs ?? []).some((r) => !refs.items[r.id]);

/** Assinatura do conteúdo sem conta, para não perguntar de novo pelo mesmo conteúdo. */
export function localSignature(b: Backup): string {
  const parts = [...b.desks.map((d) => `d${d.id}:${d.name}`), ...b.widgets.map((w) => `w${w.id}:${w.updatedAt}`)].sort();
  let h = 0;
  for (const ch of parts.join('|')) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return `${parts.length}:${h >>> 0}`;
}

/* ------------------------------------------------------------------ planejar */

export type Choice = 'cur' | 'imp' | 'both';
export interface Conflict {
  cur: WidgetRec;
  imp: WidgetRec;
  /** same-id: o mesmo widget em outra versão; same-title: outro widget de mesmo tipo e título. */
  reason: 'same-id' | 'same-title';
  choice: Choice;
}
export interface Plan {
  backup: Backup;
  newDesks: DeskRec[];
  add: WidgetRec[];
  same: number;
  conflicts: Conflict[];
}

/** JSON com as chaves em ordem: o servidor devolve os objetos com as chaves reordenadas. */
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v as object)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canon((v as Record<string, unknown>)[k])}`)
          .join(',')}}`
      : JSON.stringify(v ?? null);
const content = (w: WidgetRec) => canon([w.type, w.title, w.data]);

export function planImport(b: Backup): Plan {
  const newDesks = b.desks.filter((d) => !desks.items[d.id] && d.id !== MAIN_DESK);
  const known = new Set([...Object.keys(desks.items), ...newDesks.map((d) => d.id), MAIN_DESK]);
  const live = Object.values(desk.widgets).filter((w) => !w.gone);
  const add: WidgetRec[] = [];
  const conflicts: Conflict[] = [];
  let same = 0;
  const taken = new Set<string>();
  for (const w0 of b.widgets) {
    if (w0.gone) continue; // removidos só fazem sentido na conta de origem
    const w = { ...w0, desk: known.has(w0.desk) ? w0.desk : MAIN_DESK };
    const mine = desk.widgets[w.id];
    if (mine && !mine.gone) {
      if (content(mine) === content(w)) same++;
      else conflicts.push({ cur: mine, imp: w, reason: 'same-id', choice: w.updatedAt > mine.updatedAt ? 'imp' : 'cur' });
      continue;
    }
    // Mesmo tipo e título: de preferência um idêntico, depois um da mesma mesa.
    const twins = live.filter((o) => o.type === w.type && o.title === w.title && !taken.has(o.id));
    const twin = twins.find((o) => content(o) === content(w)) ?? twins.find((o) => deskOf(o) === w.desk) ?? twins[0];
    if (twin) {
      taken.add(twin.id);
      if (content(twin) === content(w)) same++;
      else conflicts.push({ cur: twin, imp: w, reason: 'same-title', choice: 'both' });
      continue;
    }
    add.push(w);
  }
  return { backup: b, newDesks, add, same, conflicts };
}

/* ------------------------------------------------------------------- aplicar */

export interface Summary {
  desks: number;
  added: number;
  replaced: number;
  both: number;
  kept: number;
  same: number;
  images: number;
  /** PDFs (0.7.0, backup .zip). */
  docs: number;
  ideas: number;
  mapItems: number;
  refs: number;
  /** Temas próprios (0.8.0). */
  themes: number;
}

/** Lista da conta: entra o que falta; com a mesma chave, vale a alteração mais recente. */
function mergeList<T extends { id: string; updatedAt: number }>(coll: { items: Record<string, T>; put(r: T): void }, list: T[], fix: (r: T) => T | null): number {
  let n = 0;
  for (const r0 of list) {
    const r = fix({ ...r0 });
    if (!r) continue;
    const cur = coll.items[r.id];
    if (!cur) {
      coll.put({ ...r, updatedAt: Date.now() });
      n++;
    } else if ((+r.updatedAt || 0) > cur.updatedAt) coll.put({ ...r, updatedAt: Date.now() });
  }
  return n;
}

export async function applyImport(plan: Plan): Promise<Summary> {
  const b = plan.backup;
  const sum: Summary = { desks: 0, added: 0, replaced: 0, both: 0, kept: 0, same: plan.same, images: 0, docs: 0, ideas: 0, mapItems: 0, refs: 0, themes: 0 };
  // Imagens antes dos widgets, para já estarem no lugar quando eles abrirem.
  for (const img of b.images) {
    try {
      const blob = await (await fetch(img.data)).blob();
      if (await importImage(img.key, blob, img.name)) sum.images++;
    } catch {}
  }
  // Backup .zip: imagens e PDFs com as mesmas chaves (o que já está aqui não muda).
  for (const f of b.files) {
    try {
      const blob = new Blob([f.data as BlobPart], { type: f.mime });
      if (f.mime === PDF) {
        if (await importDocument(f.key, blob, f.name)) sum.docs++;
      } else if (await importImage(f.key, blob, f.name)) sum.images++;
    } catch {}
  }
  for (const d of plan.newDesks) {
    desks.put({ ...d, order: Math.max(0, ...desks.list.map((x) => x.order)) + 1, updatedAt: Date.now() });
    sum.desks++;
  }
  const now = Date.now();
  for (const w of plan.add) {
    restoreWidget({ ...clone(w), updatedAt: now });
    sum.added++;
  }
  for (const c of plan.conflicts) {
    if (c.choice === 'cur') {
      sum.kept++;
    } else if (c.choice === 'imp') {
      const cur = desk.widgets[c.cur.id];
      if (!cur) continue;
      cur.title = c.imp.title;
      cur.data = clone(c.imp.data);
      touch(cur.id);
      sum.replaced++;
    } else {
      const id = desk.widgets[c.imp.id] ? uid() : c.imp.id;
      restoreWidget({ ...clone(c.imp), id, title: `${c.imp.title} (importado)`.slice(0, 200), x: c.imp.x + 24, y: c.imp.y + 24, updatedAt: now });
      sum.both++;
    }
  }
  // Tags com o mesmo nome (e escopo) viram a mesma tag; as referências são trocadas.
  const tagMap = new Map<string, string>();
  for (const t of b.tags ?? []) {
    if (tags.items[t.id]) continue;
    const twin = tags.list.find((x) => x.scope === t.scope && x.name.toLowerCase() === String(t.name).toLowerCase());
    if (twin) tagMap.set(t.id, twin.id);
  }
  const mapTags = (list: string[]) => [...new Set((list ?? []).map((k) => tagMap.get(k) ?? k))];
  mergeList(tags, b.tags ?? [], (t) => (tagMap.has(t.id) ? null : t));
  sum.ideas = mergeList(ideas, b.ideas ?? [], (i) => ({ ...i, tags: mapTags(i.tags) }));
  const onMap = new Set(mapItems.list.map((i) => i.widget));
  sum.mapItems = mergeList(mapItems, b.mapItems ?? [], (i) => (onMap.has(i.widget) && !mapItems.items[i.id] ? null : { ...i, tags: mapTags(i.tags) }));
  mergeList(mapLinks, b.mapLinks ?? [], (l) => (mapItems.items[l.a] && mapItems.items[l.b] ? l : null));
  // Referências: entram com os grupos trocados; o PDF vem no backup .zip (mesma chave).
  sum.refs = mergeList(refs, b.refs ?? [], (r) => ({ ...r, tags: mapTags(r.tags) }));
  mergeList(annots, b.annots ?? [], (a) => a);
  // Temas (0.8.0): entram os próprios que faltam; mesa que já existe e não tem aparência
  // própria recebe a do backup.
  sum.themes = mergeThemes(b.themes ?? []);
  for (const d of b.desks) {
    const mine = desks.items[d.id];
    if (mine && !mine.look && d.look) desks.put({ ...mine, look: d.look, updatedAt: Date.now() });
  }
  return sum;
}
