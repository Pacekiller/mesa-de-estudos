import type { Backend, WidgetRec } from './types';
import { getDef } from './registry.svelte';
import { clone, snap, uid } from './util';
import { toast } from '../ui/dialogs.svelte';
import { normalize } from './backend';

/**
 * Estado da mesa e gravação. Os componentes alteram os registros diretamente
 * (são reativos) e chamam touch(id); a gravação é agrupada e feita um widget por vez.
 */
export type SaveStatus = 'loading' | 'saving' | 'local' | 'server' | 'offline' | 'error';

export const desk = $state({
  widgets: {} as Record<string, WidgetRec>,
  status: 'loading' as SaveStatus,
  loaded: false
});

let backend: Backend | null = null;
const dirty = new Set<string>();
const inflight = new Set<string>();
let failed = false;
let timer: ReturnType<typeof setTimeout>;

/** Pendências a guardar no dispositivo, para sobreviver a fechar a página sem rede. */
export interface Pending {
  dirty: WidgetRec[];
  deleted: string[];
  /** Mesa inteira, enviada só quando não há nada pendente (cópia para abrir sem rede). */
  all: WidgetRec[] | null;
}
let persist: ((p: Pending) => void) | null = null;
let persistTimer: ReturnType<typeof setTimeout> | undefined;

export function setPersist(fn: typeof persist) {
  persist = fn;
}

function savePending(withAll = false) {
  clearTimeout(persistTimer);
  persistTimer = undefined;
  if (!persist) return;
  const ids = [...new Set([...dirty, ...inflight])];
  persist({
    dirty: ids.filter((id) => desk.widgets[id]).map((id) => $state.snapshot(desk.widgets[id]) as WidgetRec),
    deleted: ids.filter((id) => !desk.widgets[id]),
    all: withAll && !ids.length ? (Object.values($state.snapshot(desk.widgets)) as WidgetRec[]) : null
  });
}

/* ---- alterações vindas de outro dispositivo ---- */
const remoteJson = new Map<string, string>();

export const isPending = (id: string) => dirty.has(id) || inflight.has(id);

/** Converte dados de versões anteriores do tipo. Devolve true se mudou algo. */
function migrate(w: WidgetRec): boolean {
  const def = getDef(w.type);
  if (!def?.migrate) return false;
  try {
    const next = def.migrate(w.data);
    if (!next) return false;
    w.data = next;
    return true;
  } catch (e) {
    console.warn('migração de widget falhou', w.type, e);
    return false;
  }
}

/** Aplica um widget recebido do servidor sem marcá-lo como alteração local. */
export function applyRemote(w: WidgetRec) {
  migrate(w);
  remoteJson.set(w.id, JSON.stringify([w.data, w.title]));
  const cur = desk.widgets[w.id];
  if (cur) Object.assign(cur, w);
  else desk.widgets[w.id] = w;
}

export function applyRemoteDelete(id: string) {
  remoteJson.delete(id);
  delete desk.widgets[id];
}

/** true quando o conteúdo atual é exatamente o que veio do servidor (não regravar). */
export const isRemoteEcho = (id: string, data: unknown, title: string) =>
  remoteJson.get(id) === JSON.stringify([data, title]);

/** Marca ids como pendentes sem mexer na data de alteração (pendências de uma sessão anterior). */
export function markDirty(ids: string[]) {
  if (!ids.length) return;
  ids.forEach((id) => dirty.add(id));
  schedule();
}

export const openWidgets = () => Object.values(desk.widgets).filter((w) => !w.closed);
export const savedOf = (type: string) =>
  Object.values(desk.widgets).filter((w) => w.closed && w.type === type);
const topZ = () => Math.max(0, ...Object.values(desk.widgets).map((w) => w.z || 0));

export async function initDesk(b: Backend, initial?: WidgetRec[]) {
  clearTimeout(timer);
  dirty.clear();
  remoteJson.clear();
  backend = b;
  desk.loaded = false;
  desk.status = 'loading';
  const list = (initial ?? (await b.load())).map(normalize);
  // Dados de versões anteriores são convertidos uma vez e gravados de volta.
  const migrated = list.filter(migrate).map((w) => w.id);
  desk.widgets = Object.fromEntries(list.map((w) => [w.id, w]));
  desk.loaded = true;
  desk.status = b.kind;
  markDirty(migrated);
}

/** Marca tudo como pendente (ex.: mesa local adotada pela conta, importação de backup). */
export function touchAll() {
  for (const id of Object.keys(desk.widgets)) dirty.add(id);
  schedule();
}

export function touch(id: string) {
  const w = desk.widgets[id];
  if (w) w.updatedAt = Date.now();
  dirty.add(id);
  schedule();
}

function schedule(ms = 700) {
  if (!backend) return;
  desk.status = 'saving';
  clearTimeout(timer);
  timer = setTimeout(flush, ms);
  if (persist && !persistTimer) persistTimer = setTimeout(savePending, 400);
}

async function flush() {
  if (!backend) return;
  failed = false;
  await Promise.all([...dirty].map(push));
  savePending(true);
  if (failed) {
    desk.status = backend.kind === 'server' ? 'offline' : 'error';
    clearTimeout(timer);
    timer = setTimeout(flush, 5000);
  } else if (!dirty.size && !inflight.size) {
    desk.status = backend.kind;
  }
}

async function push(id: string) {
  if (!backend || inflight.has(id)) return;
  dirty.delete(id);
  inflight.add(id);
  try {
    const w = desk.widgets[id];
    if (w) await backend.save($state.snapshot(w) as WidgetRec);
    else await backend.remove(id);
  } catch (e: any) {
    const status = Number(e?.status) || 0;
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
      // O servidor recusou (cota, limite de extensão, permissão): repetir não adianta.
      toast(`“${desk.widgets[id]?.title ?? 'Widget'}” não foi salvo na conta: ${e?.response?.message || 'o servidor recusou a gravação.'}`);
    } else {
      failed = true;
      dirty.add(id);
    }
  }
  inflight.delete(id);
  if (dirty.has(id) && !failed) schedule();
}

/** Grava o que estiver pendente agora (ao sair da página). */
export function flushNow() {
  savePending();
  clearTimeout(timer);
  void flush();
}

/* --------------------------------- ações --------------------------------- */

/** Extensões em avaliação têm limite de widgets abertos. */
function overLimit(type: string): boolean {
  const max = getDef(type)?.maxOpen;
  if (!max || openWidgets().filter((w) => w.type === type).length < max) return false;
  toast(`Extensão em avaliação: no máximo ${max} widgets abertos até a aprovação.`);
  return true;
}

/** Fecha um widget que travou; o conteúdo fica salvo e reabre pelo menu do tipo. */
export function forceClose(id: string, why: string) {
  const w = desk.widgets[id];
  if (!w || w.closed) return;
  w.closed = true;
  w.kept = true;
  touch(id);
  toast(`“${w.title}” foi fechado à força: ${why} O conteúdo ficou salvo.`);
}

export function addWidget(type: string, at = { x: 0, y: 0 }, preset: Partial<WidgetRec> = {}) {
  const def = getDef(type);
  if (!def) return null;
  if (overLimit(type)) return null;
  const n = openWidgets().length;
  const w: WidgetRec = {
    id: uid(),
    type,
    title: def.name,
    x: snap(at.x + 36 + (n % 6) * 24),
    y: snap(at.y + 36 + (n % 6) * 24),
    w: def.size.w,
    h: def.size.h,
    z: topZ() + 1,
    closed: false,
    kept: false,
    data: def.create(),
    updatedAt: Date.now(),
    ...preset
  };
  desk.widgets[w.id] = w;
  touch(w.id);
  return w;
}

export function duplicateWidget(id: string) {
  const w = desk.widgets[id];
  if (!w) return;
  addWidget(w.type, { x: 0, y: 0 }, {
    title: w.title,
    x: w.x + 24,
    y: w.y + 24,
    w: w.w,
    h: w.h,
    kept: false,
    data: clone($state.snapshot(w.data))
  });
}

/** Fecha guardando: o widget sai da mesa e fica no menu do seu tipo. */
export function closeAndSave(id: string) {
  const w = desk.widgets[id];
  if (!w) return;
  w.closed = true;
  w.kept = true;
  touch(id);
}

/**
 * O widget continua como foi criado: nenhum conteúdo nem título alterados.
 * Posição e tamanho não contam; campos marcados como voláteis no tipo também não.
 */
export function isUntouched(w: WidgetRec): boolean {
  const def = getDef(w.type);
  if (!def || w.title !== def.name) return false;
  const strip = (d: unknown) => {
    const o = clone(d) as Record<string, unknown>;
    if (o && typeof o === 'object') for (const k of def.volatile ?? []) delete o[k];
    return JSON.stringify(o);
  };
  return strip($state.snapshot(w.data)) === strip(def.create());
}

export function reopen(id: string) {
  const w = desk.widgets[id];
  if (!w) return;
  if (overLimit(w.type)) return;
  w.closed = false;
  w.z = topZ() + 1;
  touch(id);
}

/** Remove de vez. Devolve o registro para permitir desfazer. */
export function removeWidget(id: string): WidgetRec | null {
  const w = desk.widgets[id];
  if (!w) return null;
  const copy = clone($state.snapshot(w)) as WidgetRec;
  delete desk.widgets[id];
  dirty.add(id);
  schedule();
  return copy;
}

export function restoreWidget(w: WidgetRec) {
  desk.widgets[w.id] = w;
  touch(w.id);
}

export function bringToFront(id: string) {
  const w = desk.widgets[id];
  if (!w) return;
  const top = topZ();
  const alone = Object.values(desk.widgets).filter((o) => (o.z || 0) === top).length === 1;
  if ((w.z || 0) >= top && alone) return;
  w.z = top + 1;
  touch(id);
}

export function sendToBack(id: string) {
  const w = desk.widgets[id];
  if (!w) return;
  const rest = Object.values(desk.widgets)
    .filter((o) => o.id !== id)
    .sort((a, b) => (a.z || 0) - (b.z || 0));
  [w, ...rest].forEach((o, i) => {
    if (o.z !== i + 1) {
      o.z = i + 1;
      touch(o.id);
    }
  });
}

/** Arruma os widgets abertos em fileiras, na ordem em que estão. */
export function tidy(width: number) {
  const gap = 24;
  const maxW = Math.max(360, width - gap);
  let x = gap;
  let y = gap;
  let rowH = 0;
  for (const w of openWidgets().sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (x > gap && x + w.w > maxW) {
      x = gap;
      y += rowH + gap;
      rowH = 0;
    }
    if (w.x !== x || w.y !== y) {
      w.x = x;
      w.y = y;
      touch(w.id);
    }
    x += w.w + gap;
    rowH = Math.max(rowH, w.h);
  }
}

/** Troca a mesa inteira (importação de backup). */
export function replaceAll(list: WidgetRec[]) {
  list.forEach(migrate);
  const next = Object.fromEntries(list.map((w) => [w.id, w]));
  for (const id of Object.keys(desk.widgets)) if (!next[id]) dirty.add(id);
  desk.widgets = next;
  touchAll();
}

export function exportAll(): WidgetRec[] {
  return Object.values($state.snapshot(desk.widgets)) as WidgetRec[];
}
