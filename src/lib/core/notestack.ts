import type { WidgetRec } from './types';
import { addWidget, deskOf, desk, openWidgets, placeOf, removeWidget, touch } from './desk.svelte';
import { FILLS, uid } from './util';

/**
 * Incorporar notas: junta as notas adesivas abertas da mesa num só widget, com ‹ › e
 * "2 de 5", cada uma com a sua cor. Nunca entram notas de outras mesas nem permanentes
 * (os permanentes aparecem em várias mesas; tirá-los daqui os tiraria de todas).
 * "Desagrupar" devolve cada nota à mesa, com a mesma chave: menções a ela voltam a funcionar.
 */
export interface StackNote {
  id: string;
  title: string;
  html: string;
  color: string;
}

export const stackable = (): WidgetRec[] =>
  openWidgets().filter((w) => w.type === 'sticky' && !w.permanent && deskOf(w) === desk.current);

export function incorporate(): WidgetRec | null {
  const list = stackable().sort((a, b) => placeOf(a).y - placeOf(b).y || placeOf(a).x - placeOf(b).x);
  if (list.length < 2) return null;
  const ps = list.map(placeOf);
  const notes: StackNote[] = list.map((w) => ({ id: w.id, title: w.title, html: w.data?.html ?? '', color: w.data?.color ?? FILLS[0] }));
  const st = addWidget('notestack', { x: 0, y: 0 }, {
    title: 'Notas incorporadas',
    x: Math.min(...ps.map((p) => p.x)),
    y: Math.min(...ps.map((p) => p.y)),
    kept: true,
    data: { notes, idx: 0 }
  });
  if (!st) return null;
  for (const w of list) {
    removeWidget(w.id);
    // Citada por alguém: a nota vira "removida" com herdeiro no bloco, até ser desagrupada.
    const t = desk.widgets[w.id];
    if (t?.gone) {
      t.heir = st.id;
      touch(t.id);
    }
  }
  return st;
}

export function ungroup(stackId: string): number {
  const st = desk.widgets[stackId];
  if (!st || st.type !== 'notestack') return 0;
  const p = placeOf(st);
  const notes: StackNote[] = st.data?.notes ?? [];
  notes.forEach((n, i) => {
    const preset: Partial<WidgetRec> = {
      title: n.title || 'Nota adesiva',
      x: p.x + i * 24,
      y: p.y + i * 24,
      w: 216,
      h: 204,
      kept: true,
      data: { html: n.html, color: n.color }
    };
    const old = desk.widgets[n.id];
    if (old?.gone) {
      // A nota ainda existia como "removida" (era citada): volta com a mesma chave.
      Object.assign(old, preset, { type: 'sticky', gone: false, heir: '', closed: false, permanent: false, global: false, places: {}, hiddenIn: [], desk: desk.current });
      touch(old.id);
    } else addWidget('sticky', { x: 0, y: 0 }, { ...preset, id: old ? uid() : n.id });
  });
  removeWidget(stackId);
  return notes.length;
}
