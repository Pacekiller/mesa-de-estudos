import type PocketBase from 'pocketbase';
import { Coll } from './coll.svelte';
import { MAIN_DESK, type DeskLook, type DeskRec, type WidgetRec } from './types';
import { awayFromOrigin, desk, deskOf, moveOrigin, removeWidget, restoreWidget, setDeskCheck, touch } from './desk.svelte';
import { clone, uid } from './util';

/**
 * Várias mesas, uma aberta por vez.
 *
 * - A mesa principal (chave fixa) não pode ser excluída, e sempre resta pelo menos ela.
 * - Excluir uma mesa leva os widgets dela, exceto os permanentes criados nela: esses passam
 *   a ter como origem a mesa que mais os menciona, ou a principal.
 * - A mesa aberta é lembrada por dispositivo.
 */
export const NAME_MAX = 60;

/** Aparência de uma mesa vinda de fora (servidor, backup): só o que é válido. */
export function normDeskLook(v: any): DeskLook | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: DeskLook = {};
  if (typeof v.theme === 'string' && /^[a-z0-9-]{3,40}$/.test(v.theme)) out.theme = v.theme;
  if (v.bg === null || (typeof v.bg === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.bg))) out.bg = v.bg;
  if (typeof v.grid === 'boolean') out.grid = v.grid;
  return Object.keys(out).length ? out : undefined;
}

const norm = (r: any): DeskRec => {
  const d: DeskRec = {
    id: String(r.id),
    name: String(r.name || 'Mesa').slice(0, NAME_MAX),
    order: Number(r.order) || 0,
    updatedAt: Number(r.updatedAt) || 0
  };
  const look = normDeskLook(r.look);
  if (look) d.look = look;
  return d;
};

export const desks = new Coll<DeskRec>('desks', norm, {
  toBody: (d) => ({ name: d.name, order: d.order, look: d.look ?? null }),
  fromRow: (r) => ({ id: r.key, name: r.name, order: r.order, look: r.look ?? undefined, updatedAt: r.clientUpdated || 0 })
});

setDeskCheck((key) => key === MAIN_DESK || !!desks.items[key]);

/** Mesas em ordem: a principal primeiro, depois pela ordem de criação. */
export const deskList = () =>
  desks.list.slice().sort((a, b) => (a.id === MAIN_DESK ? -1 : b.id === MAIN_DESK ? 1 : a.order - b.order || a.name.localeCompare(b.name)));

export const deskName = (key: string) => desks.items[key]?.name ?? (key === MAIN_DESK ? 'Principal' : 'Mesa');

let lastKey = '';
const remember = (key: string) => {
  try {
    if (lastKey) localStorage.setItem(lastKey, key);
  } catch {}
};

/** Avisado quando a mesa aberta muda (a sincronização troca o filtro do tempo real). */
let onSwitch: ((key: string) => void) | null = null;
export function onDeskSwitch(fn: typeof onSwitch) {
  onSwitch = fn;
}

/**
 * Abre a lista de mesas (sem conta, ou da conta) e restaura a última mesa aberta neste
 * dispositivo. A mesa principal é criada se faltar; sem rede e sem cópia, ela fica só na
 * memória até a lista real chegar.
 */
export async function openDesks(pb: PocketBase | null, owner: string | null) {
  let known = true;
  if (pb && owner) known = (await desks.openServer(pb, owner)).known;
  else await desks.openLocal();
  const main: DeskRec = { id: MAIN_DESK, name: 'Principal', order: 0, updatedAt: 0 };
  if (!desks.items[MAIN_DESK]) {
    if (known) desks.put(main);
    else desks.assume(main);
  }
  lastKey = `mesa:desk:${owner ?? 'local'}`;
  let key = MAIN_DESK;
  try {
    key = localStorage.getItem(lastKey) || MAIN_DESK;
  } catch {}
  desk.current = desks.items[key] ? key : MAIN_DESK;
}

export function switchDesk(key: string) {
  if (!desks.items[key] || key === desk.current) return;
  // Tira o foco antes: um editor que some da tela com o foco dentro grava no meio da troca.
  const a = document.activeElement;
  if (a instanceof HTMLElement && a.closest('section.w')) a.blur();
  desk.current = key;
  remember(key);
  onSwitch?.(key);
}

const nextOrder = () => Math.max(0, ...desks.list.map((d) => d.order)) + 1;

export function createDesk(name: string): string {
  const id = uid();
  desks.put({ id, name: name.trim().slice(0, NAME_MAX) || 'Mesa nova', order: nextOrder(), updatedAt: Date.now() });
  return id;
}

export function renameDesk(key: string, name: string) {
  const d = desks.items[key];
  const n = name.trim().slice(0, NAME_MAX);
  if (!d || !n || n === d.name) return;
  d.name = n;
  desks.touch(key);
}

/**
 * Duplica uma mesa com os widgets dela (abertos e salvos). Os permanentes não são copiados,
 * porque já aparecem em todas as mesas, mas a cópia herda o ajuste e a ocultação que eles
 * tinham na mesa original.
 */
export function duplicateDesk(key: string): string | null {
  const src = desks.items[key];
  if (!src) return null;
  const id = uid();
  desks.put({ id, name: `${src.name} (cópia)`.slice(0, NAME_MAX), order: nextOrder(), updatedAt: Date.now() });
  for (const w of Object.values(desk.widgets)) {
    if (w.gone || w.global) continue; // destacados não são da mesa
    if (w.permanent) {
      const p = deskOf(w) === key ? { x: w.x, y: w.y, w: w.w, h: w.h, z: w.z } : w.places[key];
      let changed = false;
      if (p) {
        w.places = { ...w.places, [id]: { ...p } };
        changed = true;
      }
      if (w.hiddenIn.includes(key)) {
        w.hiddenIn = [...w.hiddenIn, id];
        changed = true;
      }
      if (changed) touch(w.id);
      continue;
    }
    if (deskOf(w) !== key) continue;
    const copy = clone($state.snapshot(w)) as WidgetRec;
    restoreWidget({ ...copy, id: uid(), desk: id, updatedAt: Date.now() });
  }
  return id;
}

/**
 * Para onde vai a origem de um permanente quando a mesa dele é excluída: a mesa que mais o
 * menciona (as menções chegam na próxima parte da fase 4) ou a principal.
 */
let heirOf: (w: WidgetRec, gone: string) => string = () => MAIN_DESK;
export function setHeirRule(fn: typeof heirOf) {
  heirOf = fn;
}

/** O que sai junto com a mesa, para a confirmação. */
export function deskImpact(key: string) {
  const mine = Object.values(desk.widgets).filter((w) => !w.gone && !w.global && deskOf(w) === key);
  return { removed: mine.filter((w) => !w.permanent).length, kept: mine.filter((w) => w.permanent).length };
}

/** Exclui a mesa. Devolve as chaves dos widgets removidos (para oferecer a herança das citações). */
export function deleteDesk(key: string): string[] {
  if (key === MAIN_DESK || !desks.items[key]) return [];
  if (desk.current === key) switchDesk(MAIN_DESK);
  const removed: string[] = [];
  const doomed = Object.values(desk.widgets).filter((w) => !w.gone && !w.global && deskOf(w) === key && !w.permanent);
  // Citações só entre widgets que saem juntos não seguram nenhum: a limpeza dos removidos os tira.
  for (const w of doomed) if (removeWidget(w.id)) removed.push(w.id);
  for (const w of Object.values(desk.widgets)) {
    if (w.gone) continue;
    if (w.global && w.desk === key) {
      // destacado que saiu desta mesa: continua na camada global, agora "da" principal
      w.desk = MAIN_DESK;
      touch(w.id);
      continue;
    }
    if (!w.permanent) continue;
    if (deskOf(w) === key) {
      const to = heirOf(w, key);
      moveOrigin(w.id, desks.items[to] && to !== key ? to : MAIN_DESK);
    }
    if (w.places[key] || w.hiddenIn.includes(key)) {
      const { [key]: _gone, ...rest } = w.places;
      w.places = rest;
      w.hiddenIn = w.hiddenIn.filter((k) => k !== key);
      touch(w.id);
    }
  }
  desks.remove(key);
  return removed;
}

/** Onde o widget está, para menções, mapa e exportação: "Global" para os destacados. */
export const whereName = (w: WidgetRec) => (w.global ? 'Global' : deskName(deskOf(w)));

/** Pode excluir de vez: não é um permanente visto fora da mesa de origem. */
export const canDeleteHere = (w: WidgetRec) => !awayFromOrigin(w);
