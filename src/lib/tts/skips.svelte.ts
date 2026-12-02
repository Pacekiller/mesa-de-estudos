import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildModel, geoOf, linesOf, samplePages, skipItems, type DocModel, type PageGeo, type SkipWhy } from './layout';
import { voiceCfg } from './voice.svelte';

/**
 * O que a leitura em voz alta pula em cada página (0.7.0, M4), com cache por documento:
 * a geometria das páginas e o modelo do documento (cabeçalhos repetidos, corpo) feito com
 * uma amostra das páginas. As regras ficam em layout.ts.
 */
interface DocCache {
  geo: Map<number, Promise<PageGeo>>;
  model: Promise<DocModel> | null;
}
const cache = new WeakMap<PDFDocumentProxy, DocCache>();
const of = (doc: PDFDocumentProxy) => {
  let c = cache.get(doc);
  if (!c) cache.set(doc, (c = { geo: new Map(), model: null }));
  return c;
};

export function pageGeo(doc: PDFDocumentProxy, n: number): Promise<PageGeo> {
  const c = of(doc);
  let g = c.geo.get(n);
  if (!g) {
    g = (async () => {
      const pg = await doc.getPage(n);
      const tc = await pg.getTextContent({ includeMarkedContent: true });
      return { page: n, items: geoOf(tc.items as never, pg.view) };
    })();
    c.geo.set(n, g);
  }
  return g;
}

export function docModel(doc: PDFDocumentProxy): Promise<DocModel> {
  const c = of(doc);
  if (!c.model) c.model = (async () => buildModel(await Promise.all(samplePages(doc.numPages).map((n) => pageGeo(doc, n))), doc.numPages))();
  return c.model;
}

/** Correção do leitor: dos itens pulados automaticamente, os que voltam a ser lidos. */
export type Adjust = (page: number) => number[];

export interface PageSkips {
  /** Pulados automaticamente, com o motivo (antes da correção). */
  auto: Map<number, SkipWhy>;
  /** Grupos para a correção por clique: a linha do cabeçalho, o bloco de notas, a chamada. */
  groups: number[][];
}

/** Pulados automaticamente numa página, pelas opções da barra de voz. */
export async function autoSkips(doc: PDFDocumentProxy, n: number): Promise<PageSkips> {
  const [geo, m] = await Promise.all([pageGeo(doc, n), docModel(doc)]);
  const auto = skipItems(geo, m, { head: voiceCfg.skipHead, notes: voiceCfg.skipNotes });
  const groups: number[][] = [];
  const notes = [...auto.entries()].filter(([, w]) => w === 'note').map(([i]) => i);
  if (notes.length) groups.push(notes);
  for (const l of linesOf(geo.items)) {
    const inLine = l.items.filter((i) => auto.has(i) && auto.get(i) !== 'note' && auto.get(i) !== 'callout');
    if (inLine.length) groups.push(inLine);
  }
  for (const [i, w] of auto) if (w === 'callout') groups.push([i]);
  return { auto, groups };
}

/** Itens pulados de fato: os automáticos menos os que a pessoa devolveu à leitura. */
export async function skippedItems(doc: PDFDocumentProxy, n: number, adjust?: Adjust): Promise<Set<number>> {
  const { auto } = await autoSkips(doc, n);
  const read = new Set(adjust?.(n) ?? []);
  return new Set([...auto.keys()].filter((i) => !read.has(i)));
}
