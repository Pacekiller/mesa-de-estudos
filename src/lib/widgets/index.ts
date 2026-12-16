import { registerWidget } from '../core/registry.svelte';
import { FILLS, okColor } from '../core/util';
import Sticky from './Sticky.svelte';
import Cards from './Cards.svelte';
import MindMap from './MindMap.svelte';
import Notebook from './Notebook.svelte';
import Timer from './Timer.svelte';
import Tasks from './Tasks.svelte';
import Reading from './Reading.svelte';
import Srs from './Srs.svelte';
import Cornell from './Cornell.svelte';
import Fichamento from './Fichamento.svelte';
import { blocos, fichaHtml, normaliza, novo as novaFicha } from '../fichamento/ficha';
import Calendar from './Calendar.svelte';
import PdfFile from './PdfFile.svelte';
import BibShortcut from '../bib/BibShortcut.svelte';
import { refs } from '../core/account.svelte';
import { authorsShort } from '../bib/bibtex';
import Kanban from './Kanban.svelte';
import ImageWidget from './image/ImageWidget.svelte';
import NoteStack from './NoteStack.svelte';
import Drawer from './Drawer.svelte';
import { ideas, tags } from '../core/account.svelte';
import { expandMentions } from '../core/mentions.svelte';
import { esc, legacyToHtml, plainToHtml, tokensToSpans } from '../rich/convert';

const DAY = 86_400_000;
/** Por quanto tempo o Caderno guarda a versão de antes da conversão para o editor novo. */
const LEGACY_DAYS = 30;

/** Itens de texto puro como lista HTML (para copiar como WhatsApp ou Markdown). */
const ul = (items: string[]) => (items.length ? `<ul>${items.map((t) => `<li><p>${esc(t)}</p></li>`).join('')}</ul>` : '');
const lines = (t: string) => plainToHtml(t || '');
type QA = { front: string; back: string };
const qa = (cards: QA[]) => cards.map((c) => c.front + (c.back ? `<blockquote>${c.back}</blockquote>` : '')).join('<hr>');
/** Cards e repetição espaçada: frente e verso eram texto puro até a etapa 4, fase 2. */
/**
 * Cards e Repetição espaçada em texto rico. v2: o texto simples virou HTML. v3 (0.7.0): as
 * menções que ficaram em código no HTML (@[w:…]) viram menções clicáveis do editor.
 */
const richCards = (d: { cards: QA[]; v?: number }) => {
  if (d.v === 3) return null;
  const html = (s: string) => tokensToSpans(d.v === 2 ? s || '' : plainToHtml(s || ''));
  return { ...d, v: 3, cards: (d.cards ?? []).map((c) => ({ ...c, front: html(c.front), back: html(c.back) })) };
};

/**
 * Tipos de widget que vêm com a aplicação.
 * Para criar um tipo novo: um componente Svelte que recebe `data` e uma chamada a registerWidget().
 */
registerWidget({
  type: 'sticky', tools: true, group: 'escrita', name: 'Nota adesiva', icon: 'sticky',
  size: { w: 216, h: 204 }, min: { w: 144, h: 120 },
  create: () => ({ html: '', color: FILLS[0] }),
  component: Sticky,
  migrate: (d) =>
    typeof d.html !== 'string'
      ? { color: d.color, html: tokensToSpans(plainToHtml(d.text || '')) }
      : /@\[[wr]:/.test(d.html)
        ? { ...d, html: tokensToSpans(d.html) }
        : null,
  toHtml: (d) => d.html,
  frameStyle: (d) => `--sticky:${okColor(d.color, FILLS[0])}`
});
registerWidget({
  type: 'notestack', tools: true, group: 'escrita', name: 'Notas incorporadas', icon: 'stack',
  size: { w: 260, h: 250 }, min: { w: 200, h: 160 },
  create: () => ({ notes: [], idx: 0 }),
  component: NoteStack,
  badge: (d) => d.notes?.length ?? 0,
  badgeLabel: 'notas',
  toHtml: (d) => (d.notes ?? []).map((n: { title: string; html: string }) => `<h3>${esc(n.title)}</h3>${n.html}`).join(''),
  frameStyle: (d) => `--sticky:${okColor(d.notes?.[Math.min(d.idx || 0, (d.notes?.length || 1) - 1)]?.color, FILLS[0])}`
});
registerWidget({
  type: 'drawer', group: 'organizacao', name: 'Gaveta de ideias', icon: 'drawer',
  size: { w: 340, h: 380 }, min: { w: 260, h: 220 },
  create: () => ({ filter: [], desk: '' }),
  component: Drawer,
  volatile: ['filter', 'desk'],
  badge: () => ideas.list.length,
  badgeLabel: 'ideias na conta',
  toHtml: () =>
    ideas.list.length
      ? `<ul>${ideas.list
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((i) => {
            const t = i.tags.map((k) => tags.items[k]?.name).filter(Boolean).map((s) => ` #${esc(s!)}`).join('');
            return `<li><p>${expandMentions(esc(i.text))}${t}</p></li>`;
          })
          .join('')}</ul>`
      : ''
});
registerWidget({
  type: 'cards', tools: true, group: 'memoria', name: 'Cards', icon: 'cards',
  size: { w: 336, h: 312 }, min: { w: 264, h: 240 },
  create: () => ({ cards: [], idx: 0, v: 3 }),
  component: Cards,
  migrate: richCards,
  toHtml: (d) => qa(d.cards)
});
registerWidget({
  type: 'mindmap', group: 'memoria', name: 'Mapa mental', icon: 'map',
  size: { w: 624, h: 420 }, min: { w: 360, h: 288 },
  create: () => ({
    nodes: [{ id: 'n1', x: 0, y: 0, text: 'Ideia central', shape: 'round', color: FILLS[0] }],
    edges: [], pan: { x: 0, y: 0 }, zoom: 1
  }),
  component: MindMap,
  toHtml: (d) => {
    // Árvore a partir das ideias que não recebem ligação; o resto entra solto no fim.
    type N = { id: string; text: string };
    const kids = new Map<string, string[]>();
    const hasParent = new Set<string>();
    for (const e of d.edges as { a: string; b: string }[]) {
      kids.set(e.a, [...(kids.get(e.a) ?? []), e.b]);
      hasParent.add(e.b);
    }
    const byId = new Map((d.nodes as N[]).map((n) => [n.id, n]));
    const seen = new Set<string>();
    const tree = (id: string): string => {
      if (seen.has(id) || !byId.has(id)) return '';
      seen.add(id);
      const sub = (kids.get(id) ?? []).map(tree).filter(Boolean).join('');
      return `<li><p>${esc(byId.get(id)!.text)}</p>${sub ? `<ul>${sub}</ul>` : ''}</li>`;
    };
    const roots = (d.nodes as N[]).filter((n) => !hasParent.has(n.id)).map((n) => tree(n.id));
    const rest = (d.nodes as N[]).filter((n) => !seen.has(n.id)).map((n) => tree(n.id));
    return `<ul>${[...roots, ...rest].join('')}</ul>`;
  }
});
registerWidget({
  type: 'notebook', tools: true, group: 'escrita', name: 'Caderno', icon: 'note',
  size: { w: 552, h: 396 }, min: { w: 300, h: 216 },
  create: () => ({ html: '', v: 2 }),
  component: Notebook,
  migrate: (d) => {
    if (d.v !== 2) {
      const old = typeof d.html === 'string' ? d.html : '';
      return { html: legacyToHtml(old), v: 2, ...(old.trim() ? { legacy: { html: old, at: Date.now() } } : {}) };
    }
    if (d.legacy && Date.now() - d.legacy.at > LEGACY_DAYS * DAY) {
      const { legacy, ...rest } = d;
      return rest;
    }
    return null;
  },
  toHtml: (d) => d.html
});
registerWidget({
  type: 'timer', group: 'organizacao', name: 'Cronômetro', icon: 'timer',
  size: { w: 264, h: 384 }, min: { w: 228, h: 300 },
  create: () => ({
    mode: 'foco', focusMin: 25, breakMin: 5, phase: 'foco', running: false, endAt: 0, remain: null,
    cycles: 0, day: '', swOn: false, swStart: 0, swAcc: 0, alarmTime: '', alarmOn: false, alarmAt: 0
  }),
  component: Timer,
  volatile: ['day']
});
registerWidget({
  type: 'tasks', group: 'organizacao', name: 'Tarefas', icon: 'check',
  size: { w: 276, h: 300 }, min: { w: 204, h: 180 },
  create: () => ({ items: [] }),
  component: Tasks,
  badge: (d) => d.items.filter((i: { done: boolean }) => !i.done).length,
  badgeLabel: 'tarefas abertas',
  toHtml: (d) =>
    d.items.length
      ? `<ul data-type="taskList">${d.items.map((i: { text: string; done: boolean }) => `<li data-type="taskItem" data-checked="${i.done}"><p>${esc(i.text)}</p></li>`).join('')}</ul>`
      : ''
});
registerWidget({
  type: 'reading', group: 'organizacao', name: 'Leitura', icon: 'book', globalizable: true,
  size: { w: 276, h: 204 }, min: { w: 216, h: 180 },
  create: () => ({ book: '', total: 200, page: 0 }),
  component: Reading
});
registerWidget({
  type: 'srs', tools: true, group: 'memoria', name: 'Repetição espaçada', icon: 'repeat',
  size: { w: 324, h: 300 }, min: { w: 264, h: 228 },
  create: () => ({ cards: [], v: 3 }),
  component: Srs,
  migrate: richCards,
  toHtml: (d) => qa(d.cards),
  badge: (d) => d.cards.filter((c: { due: number }) => c.due <= Date.now()).length,
  badgeLabel: 'cards para revisar agora'
});
registerWidget({
  type: 'cornell', group: 'escrita', name: 'Notas Cornell', icon: 'cornell',
  size: { w: 528, h: 420 }, min: { w: 336, h: 300 },
  create: () => ({ topic: '', cues: '', notes: '', summary: '' }),
  component: Cornell,
  toHtml: (d) =>
    (d.topic ? `<h2>${esc(d.topic)}</h2>` : '') +
    `<p><strong>Perguntas e palavras-chave</strong></p>${lines(d.cues)}` +
    `<p><strong>Anotações</strong></p>${lines(d.notes)}` +
    `<p><strong>Resumo</strong></p>${lines(d.summary)}`
});
registerWidget({
  // 0.8.3: veio da extensão "Fichamento ABNT" (kit de extensões), com os mesmos dados.
  type: 'fichamento', group: 'escrita', name: 'Fichamento ABNT', icon: 'ficha',
  size: { w: 460, h: 560 }, min: { w: 340, h: 320 },
  create: novaFicha,
  component: Fichamento,
  volatile: ['aba'],
  migrate: (d) => (d.v === 1 && d.obra && d.resumo && d.analise && d.mostrar && Array.isArray(d.citacoes) ? null : normaliza(d)),
  badge: (d) => d.citacoes?.length || null,
  badgeLabel: 'citações',
  toHtml: (d) => fichaHtml(blocos(normaliza(d)))
});
registerWidget({
  type: 'calendar', group: 'organizacao', name: 'Calendário', icon: 'calendar',
  size: { w: 324, h: 468 }, min: { w: 276, h: 220 },
  create: () => ({ events: [] }),
  component: Calendar
});
registerWidget({
  type: 'kanban', group: 'organizacao', name: 'Kanban', icon: 'kanban',
  size: { w: 600, h: 336 }, min: { w: 384, h: 228 },
  create: () => ({
    cols: [
      { id: 'todo', name: 'A fazer', cards: [] },
      { id: 'doing', name: 'Fazendo', cards: [] },
      { id: 'done', name: 'Feito', cards: [] }
    ]
  }),
  component: Kanban,
  toHtml: (d) =>
    d.cols
      .map((c: { name: string; cards: { text: string }[] }) => `<p><strong>${esc(c.name)}</strong></p>${ul(c.cards.map((k) => k.text))}`)
      .join('')
});
registerWidget({
  // Desde a 0.7.0 a Bibliografia é um painel global (src/lib/global/BibPanel.svelte); os
  // widgets antigos ficam como atalho para ele.
  type: 'bib', group: 'escrita', name: 'Bibliografia', icon: 'book', legacy: true,
  size: { w: 320, h: 200 }, min: { w: 240, h: 150 },
  create: () => ({ cols: ['file', 'author', 'title', 'year', 'venue', 'progress'], sort: { key: 'added', dir: -1 }, group: '', sel: '' }),
  component: BibShortcut,
  toHtml: () =>
    `<ol>${refs.list
      .slice()
      .sort((a, b) => (a.fields.author ?? '').localeCompare(b.fields.author ?? ''))
      .map((r) => `<li>${esc([authorsShort(r.fields.author || r.fields.editor || '', 6), r.fields.year && `(${r.fields.year})`, r.fields.title, r.fields.journal || r.fields.booktitle || r.fields.publisher || r.fields.school || r.fields.institution].filter(Boolean).join('. '))}</li>`)
      .join('')}</ol>`
});
registerWidget({
  type: 'pdf', group: 'escrita', name: 'PDF', icon: 'pdf',
  size: { w: 360, h: 168 }, min: { w: 276, h: 144 }, maximizable: true, globalizable: true,
  create: () => ({ file: null, name: '', size: 0 }),
  component: PdfFile,
  toHtml: (d) => (d.file ? `<p>[PDF: ${esc(d.name || 'documento.pdf')}]</p>` : '')
});
registerWidget({
  type: 'image', tools: true, group: 'escrita', name: 'Imagem', icon: 'image',
  size: { w: 600, h: 460 }, min: { w: 340, h: 280 },
  create: () => ({ file: null, iw: 0, ih: 0, strokes: [], texts: [] }),
  component: ImageWidget,
  toHtml: (d) => (d.file ? '<p>[imagem]</p>' : '') + d.texts.map((t: { html: string }) => t.html).join('')
});
