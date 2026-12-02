/**
 * Voz só do corpo da página (0.7.0, M4): o que a leitura em voz alta pula — cabeçalhos e
 * rodapés que se repetem, números de página, notas de rodapé e chamadas de nota elevadas.
 *
 * Módulo puro (testado em scripts/test-tts.mts, como o text.ts). Trabalha sobre os itens de
 * texto do pdf.js com geometria normalizada: `y` é a linha de base de 0 (topo) a 1 (pé) e
 * `size` é o tamanho da fonte em pontos.
 *
 * O que o estudo com PDFs reais mostrou (scripts/estudo-layout.mjs):
  * - Cabeçalho corrido muda de texto (o capítulo, a página par e a ímpar), mas fica sempre na
 *   mesma altura, quase sempre com fonte menor que o corpo e separado dele por um espaço.
 *   Comparar só o texto não basta: conta a altura repetida e, para não confundir com a
 *   primeira linha do corpo (que também começa sempre na mesma altura), exige fonte diferente,
 *   texto repetido (sem dígitos) ou um vão maior que o entrelinha.
 * - Nota de rodapé: bloco no pé, fonte menor, começando por número ou símbolo.
 * - Chamada de nota: item curto (dígitos ou símbolo) com fonte bem menor que a da linha.
 * - PDFs marcados podem trazer cabeçalho e rodapé como "Artifact": esses saem direto.
 */

export interface GeoItem {
  str?: string;
  hasEOL?: boolean;
  /** Linha de base, de 0 (topo da página) a 1 (pé). */
  y?: number;
  /** Tamanho da fonte em pontos. */
  size?: number;
  /** Marcado como Artifact (PDF com marcação): cabeçalho, rodapé, número de página. */
  artifact?: boolean;
}

export interface PageGeo {
  page: number;
  items: GeoItem[];
}

export interface Line {
  y: number;
  size: number;
  items: number[];
  text: string;
}

/** Faixas de cima e de baixo onde moram cabeçalho, rodapé e número de página. */
const TOP = 0.1;
const BOTTOM = 0.94;
/** Mesma altura entre páginas (fração da página). */
const SAME_Y = 0.004;
const NOTE_START = /^\s*(\d{1,3}[.)]?\s|\d{1,3}$|[¹²³⁴⁵⁶⁷⁸⁹⁰]+|[*†‡§¶]+)/;
const MARKER = /^\s*([¹²³⁴⁵⁶⁷⁸⁹⁰]+|\d{1,3}|[*†‡§¶]{1,3})\s*$/;
const PAGE_NO = /^\s*(?:(?:p(?:ág(?:ina)?|age)?\.?\s*)?\d{1,4}(?:\s*(?:de|of|\/)\s*\d{1,4})?|[-–—]\s*\d{1,4}\s*[-–—]|[ivxlcdm]{1,7})\s*$/i;

/** Linhas da página: itens com a mesma linha de base (na ordem do pdf.js). */
export function linesOf(items: GeoItem[]): Line[] {
  const lines: Line[] = [];
  items.forEach((it, i) => {
    if (it.str === undefined || it.y === undefined) return;
    const size = it.size || 10;
    // mesma linha: base perto (as chamadas elevadas ficam um pouco acima)
    let line = lines.find((l) => Math.abs(l.y - it.y!) < (Math.max(l.size, size) * 0.45) / 800);
    if (!line) {
      line = { y: it.y, size: 0, items: [], text: '' };
      lines.push(line);
    }
    line.items.push(i);
    if (it.str.trim()) {
      line.text += (line.text && !/\s$/.test(line.text) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
      line.size = Math.max(line.size, size);
      // a base da linha é a do texto principal, não a da chamada elevada
      if (size >= line.size) line.y = it.y;
    }
  });
  return lines.filter((l) => l.text.trim());
}

/** Texto para comparar cabeçalhos: sem dígitos, sem espaço sobrando, minúsculo. */
export const keyOf = (t: string) => t.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();

/** Tamanho de fonte do corpo: o mais usado, pesado pelo número de letras. */
export function bodySize(pages: PageGeo[]): number {
  const w = new Map<number, number>();
  for (const p of pages)
    for (const it of p.items) {
      const n = (it.str ?? '').replace(/\s/g, '').length;
      if (!n || !it.size) continue;
      const s = Math.round(it.size * 2) / 2;
      w.set(s, (w.get(s) ?? 0) + n);
    }
  let best = 10;
  let most = -1;
  for (const [s, n] of w) if (n > most) [best, most] = [s, n];
  return best;
}

export interface DocModel {
  body: number;
  /** Alturas (linha de base) de cabeçalho e rodapé repetidos: todas as páginas, pares, ímpares. */
  heads: { all: number[]; even: number[]; odd: number[] };
  pages: number;
}

/**
 * Modelo do documento a partir de uma amostra (até 12 páginas): o corpo e as alturas que se
 * repetem nas faixas de cima e de baixo.
 */
export function buildModel(sample: PageGeo[], totalPages: number): DocModel {
  const body = bodySize(sample);
  const heads = { all: [] as number[], even: [] as number[], odd: [] as number[] };
  // páginas com texto (as em branco e as de imagem não contam), sem a primeira
  const pages = sample.filter((p) => p.page > 1 && p.items.some((i) => i.str?.trim()));
  if (totalPages <= 2 || pages.length < 2) return { body, heads, pages: totalPages };

  type Cand = { y: number; key: string; page: number; size: number; gap: number };
  const cands: Cand[] = [];
  for (const p of pages) {
    const lines = linesOf(p.items).sort((a, b) => a.y - b.y);
    lines.forEach((l, i) => {
      if (l.y >= TOP && l.y <= BOTTOM) return;
      const top = l.y < TOP;
      const nb = top ? lines[i + 1] : lines[i - 1];
      const gap = nb ? Math.abs(nb.y - l.y) : 1;
      cands.push({ y: l.y, key: keyOf(l.text), page: p.page, size: l.size, gap });
    });
  }
  // entrelinha típico do corpo (fração da página): a menor distância comum entre linhas
  const lead = (body * 1.15) / 792;

  const pick = (list: Cand[], n: number, into: number[]) => {
    const done = new Set<number>();
    for (const c of list) {
      if (into.some((y) => Math.abs(y - c.y) < SAME_Y)) continue;
      const same = list.filter((o) => Math.abs(o.y - c.y) < SAME_Y);
      const onPages = new Set(same.map((o) => o.page));
      // poucas páginas bastam (livros têm aberturas de capítulo sem cabeçalho); as outras
      // condições abaixo é que separam o cabeçalho da primeira linha do corpo
      if (onPages.size < Math.max(2, Math.ceil(n * 0.2))) continue;
      const keys = new Map<string, number>();
      for (const o of same) keys.set(o.key, (keys.get(o.key) ?? 0) + 1);
      const repeatedText = [...keys.values()].some((v) => v >= 2);
      // fonte menor que a do corpo e sempre a mesma (linha de fórmula também muda de tamanho,
      // mas cada uma de um jeito)
      const sizes = same.map((o) => o.size);
      // (e menor: o que vem maior que o corpo no pé é fórmula ou página em outra escala)
      const otherFont = Math.max(...sizes) - Math.min(...sizes) <= 0.6 && sizes[0] < body - 0.6;
      const apart = same.filter((o) => o.gap > lead * 1.6).length >= onPages.size * 0.6;
      // só número de página ("12", "Página 12"), não qualquer linha com dígitos (o corpo tem)
      const numbered = same.filter((o) => PAGE_NO.test(o.key.replace(/#/g, '1'))).length >= onPages.size * 0.6;
      if (repeatedText || otherFont || (apart && numbered)) {
        into.push(c.y);
        done.add(c.y);
      }
    }
  };
  pick(cands, pages.length, heads.all);
  pick(cands.filter((c) => c.page % 2 === 0), pages.filter((p) => p.page % 2 === 0).length, heads.even);
  pick(cands.filter((c) => c.page % 2 === 1), pages.filter((p) => p.page % 2 === 1).length, heads.odd);
  return { body, heads, pages: totalPages };
}

export interface SkipOpts {
  /** Cabeçalho, rodapé e número de página. */
  head: boolean;
  /** Notas de rodapé e chamadas de nota. */
  notes: boolean;
}

/** Por que um item é pulado (para mostrar e para os testes). */
export type SkipWhy = 'head' | 'pageno' | 'note' | 'callout' | 'artifact';

/** Itens a pular numa página, com o motivo. A primeira página só perde números e notas. */
export function skipItems(p: PageGeo, m: DocModel, o: SkipOpts): Map<number, SkipWhy> {
  const out = new Map<number, SkipWhy>();
  if (!o.head && !o.notes) return out;
  const lines = linesOf(p.items).sort((a, b) => a.y - b.y);
  const mark = (l: Line, why: SkipWhy) => l.items.forEach((i) => out.has(i) || out.set(i, why));
  const heads = [...m.heads.all, ...(p.page % 2 === 0 ? m.heads.even : m.heads.odd)];

  if (o.head) {
    p.items.forEach((it, i) => {
      if (it.artifact && it.str?.trim()) out.set(i, 'artifact');
    });
    for (const l of lines) {
      const band = l.y < TOP || l.y > BOTTOM;
      if (!band) continue;
      if (PAGE_NO.test(l.text)) mark(l, 'pageno');
      else if (p.page > 1 && m.pages > 2 && heads.some((y) => Math.abs(y - l.y) < SAME_Y)) mark(l, 'head');
    }
  }

  if (o.notes) {
    const body = m.body;
    const small = (l: Line) => l.size < body * 0.92;
    // bloco de notas: do pé para cima, linhas de fonte menor, no terço de baixo da página
    const rest = lines.filter((l) => !l.items.every((i) => out.has(i)));
    let k = rest.length - 1;
    const block: Line[] = [];
    while (k >= 0 && small(rest[k]) && rest[k].y > 0.55) block.unshift(rest[k--]);
    const starts = block.findIndex((l) => NOTE_START.test(l.text));
    // o bloco começa na primeira linha com número ou símbolo (o que vem antes é corpo pequeno)
    if (starts >= 0 && k >= 0) block.slice(starts).forEach((l) => mark(l, 'note'));
    // chamadas de nota: item curto, fonte bem menor que a da linha, no meio do texto
    for (const l of lines) {
      if (l.items.every((i) => out.has(i))) continue;
      for (const i of l.items) {
        const it = p.items[i];
        if (!it.str || out.has(i)) continue;
        // elevada: a base fica acima da linha (índice embaixo, como em x₂, é fórmula e fica)
        const raised = (it.y ?? l.y) < l.y - (l.size * 0.15) / 800;
        if ((it.size ?? body) < l.size * 0.8 && MARKER.test(it.str) && l.items.length > 1 && raised) out.set(i, 'callout');
      }
    }
  }
  return out;
}

/**
 * Itens de texto do pdf.js com a geometria normalizada. `items` é o que getTextContent
 * devolve com includeMarkedContent: as marcações saem da lista (para os índices baterem com
 * os <span> da camada de texto), mas o que estava dentro de um Artifact fica marcado.
 */
/** Páginas da amostra (até `max`), espalhadas pelo documento, a partir da segunda. */
export function samplePages(total: number, max = 16): number[] {
  if (total <= max + 1) return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set<number>([1]);
  for (let k = 0; k < max; k++) out.add(2 + Math.round((k * (total - 2)) / (max - 1)));
  return [...out].sort((a, b) => a - b);
}

export function geoOf(
  items: { str?: string; hasEOL?: boolean; transform?: number[]; type?: string; tag?: string }[],
  view: number[]
): GeoItem[] {
  const [, y0, , y1] = view;
  const h = y1 - y0 || 792;
  const out: GeoItem[] = [];
  const stack: (string | undefined)[] = [];
  for (const it of items) {
    if (it.type === 'beginMarkedContent' || it.type === 'beginMarkedContentProps') {
      stack.push(it.tag);
      continue;
    }
    if (it.type === 'endMarkedContent') {
      stack.pop();
      continue;
    }
    if (it.str === undefined) continue;
    const t = it.transform ?? [1, 0, 0, 1, 0, 0];
    out.push({
      str: it.str,
      hasEOL: it.hasEOL,
      y: (y1 - t[5]) / h,
      size: Math.hypot(t[2], t[3]) || Math.abs(t[3]) || 10,
      artifact: stack.includes('Artifact') || undefined
    });
  }
  return out;
}
