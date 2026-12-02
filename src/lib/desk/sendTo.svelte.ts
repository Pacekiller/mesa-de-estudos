import type { WidgetRec } from '../core/types';
import { addWidget, desk, openWidgets, touch } from '../core/desk.svelte';
import { getDef } from '../core/registry.svelte';
import { uid } from '../core/util';
import { esc } from '../rich/convert';
import { refLabel } from '../core/mentions.svelte';
import { toast } from '../ui/dialogs.svelte';
import { whereName } from '../core/desks.svelte';

/**
 * Enviar para outro widget (0.7.0, M3): trechos do leitor de PDF para Cards, Nota adesiva e
 * Caderno, e cards para a Repetição espaçada.
 *
 * Regra do destino: nenhum aberto, cria um; um só, vai direto; vários, pergunta (lista com
 * "Criar novo", o último usado neste dispositivo e os demais).
 */
export type Target = 'cards' | 'sticky' | 'notebook' | 'srs';

/** De onde veio o trecho: a referência (vira ref@) ou o nome do arquivo, e a página. */
export interface Source {
  ref?: string;
  file?: string;
  page?: number;
}

/* ------------------------------------------------------------ escolha do destino */

export const destUi = $state({
  open: false,
  type: '' as Target | '',
  title: '',
  items: [] as { id: string; title: string; sub: string; last: boolean }[],
  i: 0
});
let answer: ((v: string | null) => void) | null = null;

const LAST = (t: string) => `mesa:destino:${t}`;
function lastUsed(t: Target): string {
  try {
    return localStorage.getItem(LAST(t)) ?? '';
  } catch {
    return '';
  }
}
function remember(t: Target, id: string) {
  try {
    localStorage.setItem(LAST(t), id);
  } catch {}
}

/** Lista de escolha (DestinationPicker). Devolve a chave, 'new' ou null (cancelado). */
function choose(t: Target, list: WidgetRec[]): Promise<string | null> {
  const last = lastUsed(t);
  const sorted = [...list].sort((a, b) => Number(b.id === last) - Number(a.id === last) || a.title.localeCompare(b.title));
  answer?.(null);
  Object.assign(destUi, {
    open: true,
    type: t,
    title: `Enviar para ${getDef(t)?.name ?? t}`,
    items: [
      ...sorted.map((w) => ({ id: w.id, title: w.title, sub: `${whereName(w)}${w.id === last ? ' · último usado' : ''}`, last: w.id === last })),
      { id: 'new', title: `Criar ${getDef(t)?.name ?? 'widget'} novo`, sub: 'nesta mesa', last: false }
    ],
    i: 0
  });
  return new Promise((res) => (answer = res));
}

export function pickDest(v: string | null) {
  destUi.open = false;
  const a = answer;
  answer = null;
  a?.(v);
}

/**
 * O widget de destino: o único aberto, o escolhido na lista, ou um novo. `near` posiciona o
 * novo perto de quem enviou (coordenadas da mesa).
 */
export async function destination(t: Target, near?: { x: number; y: number }): Promise<WidgetRec | null> {
  const list = openWidgets().filter((w) => w.type === t && !w.gone);
  let id: string | null;
  if (!list.length) id = 'new';
  else if (list.length === 1) id = list[0].id;
  else id = await choose(t, list);
  if (!id) return null;
  let w: WidgetRec | null = id === 'new' ? null : desk.widgets[id] ?? null;
  if (!w) {
    const made = addWidget(t, near ?? { x: 0, y: 0 });
    // o registro reativo da mesa (o que addWidget devolve é o objeto antes de entrar nela)
    w = made ? desk.widgets[made.id] ?? null : null;
    if (!w) return null;
  }
  remember(t, w.id);
  return w;
}

/* ------------------------------------------------------------------ conteúdo */

/** "— Silva (2021), p. 12" (ref@) ou "— artigo.pdf, p. 12" em texto. */
export function sourceHtml(s: Source): string {
  const pg = s.page ? `, p. ${s.page}` : '';
  if (s.ref) return `<p>— <span data-ref="${esc(s.ref)}">${esc(refLabel(`r:${s.ref}`))}</span>${pg}</p>`;
  if (s.file) return `<p>— ${esc(s.file)}${pg}</p>`;
  return '';
}

/** Trecho em parágrafos (as quebras de parágrafo do texto viram <p>). */
const paras = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join('');

/** Coloca o trecho no widget. Devolve o widget, ou null se nada foi enviado. */
export async function sendExcerpt(t: Exclude<Target, 'srs'>, text: string, src: Source, near?: { x: number; y: number }): Promise<WidgetRec | null> {
  const body = paras(text);
  if (!body) return null;
  const w = await destination(t, near);
  if (!w) return null;
  const by = sourceHtml(src);
  const d = w.data as Record<string, any>;
  if (t === 'cards') {
    d.cards = [...(d.cards ?? []), { id: uid(), kind: 'citacao', front: `<blockquote>${body}</blockquote>${by}`, back: '', status: '' }];
    d.idx = d.cards.length - 1;
  } else if (t === 'sticky') {
    d.html = String(d.html ?? '').replace(/(<p><\/p>)+$/, '') + body + by;
  } else {
    d.html = `${String(d.html ?? '').replace(/(<p><\/p>)+$/, '')}<blockquote>${body}</blockquote>${by}`;
  }
  touch(w.id);
  done(w);
  return w;
}

/** Aviso com atalho para o destino. */
export function done(w: WidgetRec, what = 'Enviado') {
  void import('../core/mentions.svelte').then(({ goTo }) => toast(`${what} para “${w.title}”.`, () => void goTo(w.id), 'Ver'));
}

/* ------------------------------------------------------ Cards → Repetição espaçada */

export interface QA {
  id: string;
  front: string;
  back: string;
  /** Já foi enviado para a Repetição espaçada (chave do widget de destino). */
  srs?: string;
}

/** Copia o card como card novo da Repetição espaçada, para revisar hoje. */
export async function sendToSrs(card: QA, near?: { x: number; y: number }): Promise<WidgetRec | null> {
  const w = await destination('srs', near);
  if (!w) return null;
  const d = w.data as { cards: unknown[] };
  d.cards = [...(d.cards ?? []), { id: uid(), front: card.front, back: card.back, due: Date.now(), interval: 0, ease: 2.5, reps: 0 }];
  card.srs = w.id;
  touch(w.id);
  done(w);
  return w;
}
