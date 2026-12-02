import { MAIN_DESK, type Backend, type Place, type WidgetRec } from './types';
import { getDef } from './registry.svelte';
import { clone, snap, uid } from './util';
import { toast } from '../ui/dialogs.svelte';
import { normalize } from './backend';
import { extractMentions } from './mentiontext';
import { look } from './appearance.svelte';
import { globalUi, raise } from '../global/global.svelte';

/**
 * Estado da mesa e gravação. Os componentes alteram os registros diretamente
 * (são reativos) e chamam touch(id); a gravação é agrupada e feita um widget por vez.
 */
export type SaveStatus = 'loading' | 'saving' | 'local' | 'server' | 'offline' | 'error';

export const desk = $state({
  widgets: {} as Record<string, WidgetRec>,
  status: 'loading' as SaveStatus,
  loaded: false,
  /** Chave da mesa aberta. */
  current: MAIN_DESK
});

/* ---------------------------- mesas e permanentes ---------------------------- */

let deskExists: (key: string) => boolean = () => true;
/** O módulo de mesas informa quais chaves existem (widget de mesa desconhecida vai para a principal). */
export function setDeskCheck(fn: (key: string) => boolean) {
  deskExists = fn;
}

/** Mesa do widget (a de origem, para um permanente). Mesa que não existe mais vale a principal. */
export const deskOf = (w: WidgetRec) => (w.desk && deskExists(w.desk) ? w.desk : MAIN_DESK);

/** Permanente visto numa mesa que não é a de origem. */
export const awayFromOrigin = (w: WidgetRec, cur = desk.current) => w.permanent && deskOf(w) !== cur;

/** O widget aparece aberto na mesa. */
export function shownIn(w: WidgetRec, cur = desk.current): boolean {
  if (w.closed || w.gone) return false;
  if (w.global) return true; // destacado: por cima de qualquer mesa
  if (w.permanent) return !w.hiddenIn.includes(cur);
  return deskOf(w) === cur;
}

/** O widget aparece no menu de salvos da mesa (fechado nela, ou permanente oculto nela). */
export function savedIn(w: WidgetRec, cur = desk.current): boolean {
  if (w.gone) return false;
  if (w.permanent) return w.closed || w.hiddenIn.includes(cur);
  return w.closed && deskOf(w) === cur;
}

/** Posição do widget na mesa aberta: o ajuste da mesa, para um permanente fora da origem. */
export function placeOf(w: WidgetRec): Place {
  if (w.global) return globalPlace(w);
  if (awayFromOrigin(w)) {
    const p = w.places?.[desk.current];
    if (p) return p;
  }
  return { x: w.x, y: w.y, w: w.w, h: w.h, z: w.z };
}

/** Muda a posição na mesa aberta (fora da origem, um permanente guarda o ajuste só desta mesa). */
export function setPlace(w: WidgetRec, patch: Partial<Place>) {
  if (w.global) {
    const { z, ...rect } = patch;
    if (z !== undefined) globalUi.z[w.id] = z;
    if (Object.keys(rect).length) {
      const g = globalPlace(w);
      w.data.globalAt = { x: g.x, y: g.y, w: g.w, h: g.h, ...rect };
    }
    return;
  }
  if (awayFromOrigin(w)) w.places[desk.current] = { ...placeOf(w), ...patch };
  else Object.assign(w, patch);
}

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
    all: withAll && !partial && !ids.length ? (Object.values($state.snapshot(desk.widgets)) as WidgetRec[]) : null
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

/**
 * Widgets abertos na mesa aberta (os dela e os permanentes que não estão ocultos nela) e os
 * destacados. A mesa desenha todos na mesma lista: destacar ou fixar não recria o widget.
 */
export const openWidgets = () => Object.values(desk.widgets).filter((w) => shownIn(w));
/** Só os que estão na mesa (sem os destacados). */
export const deskWidgets = () => openWidgets().filter((w) => !w.global);
/** Leitores destacados (PDF e Leitura). */
export const globalReaders = () => Object.values(desk.widgets).filter((w) => w.global && !w.closed && !w.gone);
export const savedOf = (type: string) =>
  Object.values(desk.widgets).filter((w) => w.type === type && savedIn(w));
const topZ = () => Math.max(0, ...deskWidgets().map((w) => placeOf(w).z || 0));

/* ---------------------------- destacados (camada global) ---------------------------- */

type Rect = { x: number; y: number; w: number; h: number };
/** Base da pilha da camada global (o valor inicial de globalUi.top). */
const GLOBAL_BASE = 10000;

/** Posição de um destacado, relativa à área útil da janela. */
function globalPlace(w: WidgetRec): Place {
  const r = (w.data?.globalAt ?? {}) as Partial<Rect>;
  const n = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
  return { x: n(r.x, 40), y: n(r.y, 40), w: n(r.w, w.w), h: n(r.h, w.h), z: globalUi.z[w.id] ?? GLOBAL_BASE };
}

/**
 * Destaca da mesa: o widget vai para a camada global no mesmo lugar da tela (`screen`,
 * relativo à área útil). Deixa de ser permanente; `desk` guarda a mesa de onde saiu.
 */
export function detachWidget(id: string, screen: Rect) {
  const w = desk.widgets[id];
  if (!w || w.global || !getDef(w.type)?.globalizable) return;
  delete w.data.maxFrom;
  w.data.globalAt = { x: Math.max(0, Math.round(screen.x)), y: Math.max(0, Math.round(screen.y)), w: Math.round(screen.w), h: Math.round(screen.h) };
  Object.assign(w, { global: true, permanent: false, places: {}, hiddenIn: [] });
  globalUi.z[id] = raise();
  globalUi.hidden = false;
  touch(id);
}

/** Fixa na mesa aberta, onde está na tela (`at`, já em coordenadas da mesa). */
export function pinWidget(id: string, at: { x: number; y: number }) {
  const w = desk.widgets[id];
  if (!w || !w.global) return;
  const g = globalPlace(w);
  delete w.data.globalAt;
  delete w.data.maxFrom;
  delete globalUi.z[id];
  Object.assign(w, { global: false, desk: desk.current, x: snap(Math.max(0, at.x)), y: snap(Math.max(0, at.y)), w: g.w, h: g.h, z: topZ() + 1 });
  touch(id);
}

/**
 * Fecha um destacado pela regra de sempre: sem alterações sai; com alterações fica guardado
 * no menu "+" da mesa aberta. Devolve o que aconteceu.
 */
export function closeGlobal(id: string): 'removed' | 'saved' | null {
  const w = desk.widgets[id];
  if (!w || !w.global) return null;
  delete w.data.globalAt;
  delete w.data.maxFrom;
  delete globalUi.z[id];
  Object.assign(w, { global: false, desk: desk.current });
  if (isUntouched(w)) return removeWidget(id) ? 'removed' : null;
  closeAndSave(id);
  return 'saved';
}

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

/*
 * Widgets em janela própria (0.7.0, M5): na mesa principal, o widget aberto noutra janela não
 * é gravado daqui (a janela dele é quem grava). Na janela do widget, a mesa carregada é só de
 * apoio: ela não grava a cópia inteira da mesa no dispositivo, para não passar por cima da
 * cópia que a mesa principal mantém.
 */
let guard: ((id: string) => boolean) | null = null;
let partial = false;
export function setTouchGuard(fn: ((id: string) => boolean) | null) {
  guard = fn;
}
export function setPartialDesk(on: boolean) {
  partial = on;
}

export function touch(id: string) {
  if (guard?.(id)) return;
  const w = desk.widgets[id];
  if (w) {
    w.updatedAt = Date.now();
    // Menções feitas: recalculadas a cada gravação (um removido guarda as que fazia).
    if (!w.gone) {
      const m = extractMentions($state.snapshot(w) as WidgetRec);
      if (m.join() !== (w.mentions ?? []).join()) w.mentions = m;
    }
  }
  dirty.add(id);
  schedule();
  sweepSoon();
}

/**
 * A menção `m` chega a `id`: direto, ou por herança (cita um removido cujo herdeiro, ou o
 * herdeiro do herdeiro, é `id`).
 */
export function reaches(m: string, id: string): boolean {
  let t: string | undefined = m;
  for (let i = 0; t && i < 8; i++) {
    if (t === id) return true;
    const w: WidgetRec | undefined = desk.widgets[t];
    t = w?.gone ? w.heir : undefined;
  }
  return false;
}

/** Algum widget vivo cita este, direto ou por herança. */
export const isCited = (id: string) =>
  Object.values(desk.widgets).some((o) => !o.gone && o.id !== id && o.mentions?.some((m) => reaches(m, id)));

/** Removidos que ninguém mais cita saem de vez (alguns segundos depois da última alteração). */
let sweepTimer: ReturnType<typeof setTimeout> | undefined;
function sweepSoon() {
  clearTimeout(sweepTimer);
  sweepTimer = setTimeout(() => {
    for (const w of Object.values(desk.widgets)) {
      if (w.gone && !isCited(w.id)) {
        delete desk.widgets[w.id];
        dirty.add(w.id);
      }
    }
    if (dirty.size) schedule();
  }, 3000);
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
    desk: desk.current,
    permanent: false,
    global: false,
    hiddenIn: [],
    places: {},
    id: uid(),
    type,
    title: def.name,
    x: snap(at.x + 36 + (n % 6) * 24),
    y: snap(at.y + 36 + (n % 6) * 24),
    w: def.size.w,
    h: def.size.h,
    z: topZ() + 1,
    mentions: [],
    gone: false,
    heir: '',
    // Tipos com barra de ferramentas nascem com ela visível ou não, conforme a preferência.
    toolsHidden: !!def.tools && !look.tools,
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
  const p = placeOf(w);
  addWidget(w.type, { x: 0, y: 0 }, {
    title: w.title,
    x: p.x + 24,
    y: p.y + 24,
    w: p.w,
    h: p.h,
    kept: false,
    toolsHidden: w.toolsHidden,
    data: clone($state.snapshot(w.data))
  });
}

/** Mostra ou esconde a barra de ferramentas do widget (o cabeçalho continua sempre visível). */
export function setToolsHidden(id: string, hidden: boolean) {
  const w = desk.widgets[id];
  if (!w || w.toolsHidden === hidden) return;
  w.toolsHidden = hidden;
  touch(id);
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
  if (w.permanent) w.hiddenIn = w.hiddenIn.filter((k) => k !== desk.current);
  setPlace(w, { z: topZ() + 1 });
  touch(id);
}

/** Permanente fora da origem: fechar só oculta nesta mesa. */
export function hideHere(id: string) {
  const w = desk.widgets[id];
  if (!w || !w.permanent || w.hiddenIn.includes(desk.current)) return;
  w.hiddenIn = [...w.hiddenIn, desk.current];
  touch(id);
}

/**
 * Liga ou desliga "permanente". Só na mesa de origem; ao desligar, os ajustes e as
 * ocultações das outras mesas são descartados.
 */
export function setPermanent(id: string, on: boolean) {
  const w = desk.widgets[id];
  if (!w || w.global || w.permanent === on || awayFromOrigin(w)) return;
  w.permanent = on;
  if (!on) {
    w.places = {};
    w.hiddenIn = [];
  }
  touch(id);
}

/**
 * Passa a origem de um permanente para outra mesa (a anterior foi excluída). Se ele já tinha
 * um ajuste na mesa nova, esse ajuste vira a posição de origem.
 */
export function moveOrigin(id: string, to: string) {
  const w = desk.widgets[id];
  if (!w) return;
  const p = w.places[to];
  if (p) Object.assign(w, { x: p.x, y: p.y, w: p.w, h: p.h, z: p.z });
  const { [to]: _gone, ...rest } = w.places;
  w.places = rest;
  w.hiddenIn = w.hiddenIn.filter((k) => k !== to);
  w.desk = to;
  touch(id);
}

/**
 * Remove de vez. Devolve o registro para permitir desfazer.
 * Se outro widget o cita, fica só o nome (e as menções que ele fazia), para que a citação
 * mostre "widget removido" e possa seguir para um herdeiro; sai de vez quando ninguém mais
 * o citar.
 */
export function removeWidget(id: string): WidgetRec | null {
  const w = desk.widgets[id];
  if (!w || w.gone) return null;
  const copy = clone($state.snapshot(w)) as WidgetRec;
  if (isCited(id)) {
    Object.assign(w, { gone: true, closed: true, kept: true, permanent: false, global: false, data: {}, places: {}, hiddenIn: [], heir: '' });
    touch(id);
    return copy;
  }
  delete desk.widgets[id];
  dirty.add(id);
  schedule();
  sweepSoon();
  return copy;
}

export function restoreWidget(w: WidgetRec) {
  desk.widgets[w.id] = w;
  touch(w.id);
}

export function bringToFront(id: string) {
  const w = desk.widgets[id];
  if (!w) return;
  if (w.global) {
    if ((globalUi.z[id] ?? 0) < globalUi.top) globalUi.z[id] = raise();
    return;
  }
  const top = topZ();
  const alone = deskWidgets().filter((o) => (placeOf(o).z || 0) === top).length === 1;
  if ((placeOf(w).z || 0) >= top && alone) return;
  setPlace(w, { z: top + 1 });
  touch(id);
}

export function sendToBack(id: string) {
  const w = desk.widgets[id];
  if (!w || w.global) return;
  const rest = deskWidgets()
    .filter((o) => o.id !== id)
    .sort((a, b) => (placeOf(a).z || 0) - (placeOf(b).z || 0));
  [w, ...rest].forEach((o, i) => {
    if (placeOf(o).z !== i + 1) {
      setPlace(o, { z: i + 1 });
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
  const list = deskWidgets().map((w) => ({ w, p: placeOf(w) }));
  for (const { w, p } of list.sort((a, b) => a.p.y - b.p.y || a.p.x - b.p.x)) {
    if (x > gap && x + p.w > maxW) {
      x = gap;
      y += rowH + gap;
      rowH = 0;
    }
    if (p.x !== x || p.y !== y) {
      setPlace(w, { x, y });
      touch(w.id);
    }
    x += p.w + gap;
    rowH = Math.max(rowH, p.h);
  }
}

/** Troca a mesa inteira (importação de backup). */
export function replaceAll(list: WidgetRec[]) {
  list.forEach(migrate);
  for (const w of list) if (!w.gone) w.mentions = extractMentions(w);
  const next = Object.fromEntries(list.map((w) => [w.id, w]));
  for (const id of Object.keys(desk.widgets)) if (!next[id]) dirty.add(id);
  desk.widgets = next;
  touchAll();
}

export function exportAll(): WidgetRec[] {
  return Object.values($state.snapshot(desk.widgets)) as WidgetRec[];
}
