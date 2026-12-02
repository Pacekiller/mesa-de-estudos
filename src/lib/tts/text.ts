/**
 * Texto para a leitura em voz alta (etapa 5, fase 7): junta os trechos de texto de uma página
 * do PDF, desfaz hifenização de fim de linha, separa em frases e escolhe o idioma de cada uma.
 *
 * Cada frase guarda o intervalo de trechos (itens do pdf.js) que ela ocupa: o pdf.js cria um
 * <span> por item, na mesma ordem, e é assim que o leitor destaca a frase lida.
 */

export type Lang = 'pt' | 'en';

export interface TextItem {
  str?: string;
  hasEOL?: boolean;
}

export interface Sentence {
  page: number;
  text: string;
  /** Primeiro e último item (índices em `items` da página). */
  first: number;
  last: number;
  lang: Lang;
}

/** Frase maior que isto é quebrada (o modelo lê bem até ~300 caracteres por vez). */
export const MAX_LEN = 260;
/** Frases curtas se juntam à seguinte (cada pedaço tem um custo fixo de síntese). */
const MIN_LEN = 40;

const ABBR = new Set(
  ('sr sra srta dr dra prof profa exmo exma av art arts cap caps fig figs tab eq eqs vol vols ed eds ' +
    'p pp n nº no nos núm num op cit ib ibid id cf al etc ex obs pág págs séc ltda cia ' +
    'mr mrs ms jr st vs e.g i.e approx dept univ inc co corp ca et').split(' ')
);

const PT = new Set(
  ('de que não uma um para com os as do da em é são dos das pelo pela pelos pelas também mais foi ser ' +
    'como mas ao à aos às se na no nas nos isso este esta estes estas entre sobre quando muito pode ' +
    'seu sua seus suas há ou já porque onde até depois sem mesmo ainda assim cada outro outra estudo').split(' ')
);
const EN = new Set(
  ('the and of to is that for with are this was be by on as from which an it at or not have has were ' +
    'their its can these been but more also than such we our into between when other may there about ' +
    'study results using based however both each would should could they this those').split(' ')
);

/** Contagem simples de palavras funcionais; `null` quando o texto não dá pista suficiente. */
export function guessLang(text: string): Lang | null {
  let pt = 0;
  let en = 0;
  for (const w of text.toLowerCase().match(/[a-zà-ÿ]+/g) ?? []) {
    if (PT.has(w)) pt++;
    if (EN.has(w)) en++;
  }
  if (/[ãõçáéíóúâêô]/i.test(text)) pt += 2;
  if (pt + en < 3) return null;
  if (pt >= en * 1.5) return 'pt';
  if (en >= pt * 1.5) return 'en';
  return null;
}

/** Junta os itens de uma página num texto, com o mapa caractere → item. */
export function joinItems(items: TextItem[]): { text: string; owner: Int32Array } {
  let text = '';
  const owners: number[] = [];
  const push = (s: string, i: number) => {
    text += s;
    for (let k = 0; k < s.length; k++) owners.push(i);
  };
  let prevEol = true;
  for (let i = 0; i < items.length; i++) {
    const raw = items[i].str;
    if (raw === undefined) continue;
    let s = raw.normalize('NFKC').replace(/[\u0000-\u001f­​-‏﻿]/g, '');
    // número de página sozinho na linha
    if (prevEol && /^\s*\d{1,4}\s*$/.test(s) && (items[i].hasEOL || !items.slice(i + 1).some((it) => it.str?.trim()))) s = '';
    if (s.trim()) {
      const end = text.at(-1) ?? ' ';
      if (prevEol && /\p{L}-$/u.test(text) && /^\p{Ll}/u.test(s.trimStart())) {
        // "recupe-" + "ração" → "recuperação"
        text = text.slice(0, -1);
        owners.pop();
        s = s.trimStart();
      } else if (!/\s/.test(end) && !/^\s/.test(s) && !(prevEol && /\p{L}-$/u.test(text))) {
        push(' ', i);
      }
      push(s, i);
    }
    if (items[i].hasEOL && text && !/\s$/.test(text) && !/\p{L}-$/u.test(text)) push(' ', i);
    if (raw.trim() || items[i].hasEOL) prevEol = !!items[i].hasEOL;
  }
  return { text, owner: Int32Array.from(owners) };
}

/** Separa em frases: [início, fim) no texto. */
export function splitSentences(text: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /[.!?…]+["'”’»)\]]*(?=\s+["'“‘«(\[]?[\p{Lu}\d])|[.!?…]+["'”’»)\]]*$/gu;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    const before = text.slice(start, m.index);
    const word = (before.match(/([\p{L}.º]+)$/u)?.[1] ?? '').toLowerCase();
    // abreviação ("Dr.", "et al.", "p.") ou inicial ("J. Silva"): não termina a frase
    if (m[0] === '.' && (ABBR.has(word.replace(/\.$/, '')) || /^\p{L}$/u.test(word) || /(^|\.)\p{L}\.\p{L}$/u.test(word))) continue;
    out.push([start, end]);
    start = end;
  }
  if (text.slice(start).trim()) out.push([start, text.length]);
  return trimSpans(text, out);
}

function trimSpans(text: string, spans: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (let [a, b] of spans) {
    while (a < b && /\s/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (b > a && /\p{L}/u.test(text.slice(a, b))) out.push([a, b]);
  }
  return out;
}

/** Quebra um trecho longo em pedaços até `max`, de preferência em ; : , ou espaço. */
export function splitLong(text: string, a: number, b: number, max = MAX_LEN): [number, number][] {
  const out: [number, number][] = [];
  while (b - a > max) {
    const part = text.slice(a, a + max);
    let cut = -1;
    for (const re of [/[;:](?=\s)/g, /,(?=\s)/g, /\s/g]) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(part))) if (m.index > max * 0.4) cut = m.index + 1;
      if (cut > 0) break;
    }
    if (cut <= 0) cut = max;
    out.push([a, a + cut]);
    a += cut;
    while (a < b && /\s/.test(text[a])) a++;
  }
  if (b > a) out.push([a, b]);
  return out;
}

/**
 * Frases de uma página, prontas para ler. `lang`: idioma fixo ou "auto" (por frase, quando
 * ela dá pista clara; senão, o da página; senão, `fallback`).
 */
export function pageSentences(items: TextItem[], page: number, lang: Lang | 'auto', fallback: Lang = 'pt'): Sentence[] {
  const { text, owner } = joinItems(items);
  if (!text.trim()) return [];
  const pageLang = lang !== 'auto' ? lang : (guessLang(text) ?? fallback);
  const spans: [number, number][] = [];
  for (const [a, b] of splitSentences(text)) spans.push(...splitLong(text, a, b));
  // junta frases muito curtas à seguinte (sem passar do limite)
  const merged: [number, number][] = [];
  for (const s of spans) {
    const prev = merged.at(-1);
    if (prev && prev[1] - prev[0] < MIN_LEN && s[1] - prev[0] <= MAX_LEN) prev[1] = s[1];
    else merged.push([s[0], s[1]]);
  }
  return merged.map(([a, b]) => {
    const t = text.slice(a, b).replace(/\s+/g, ' ').trim();
    return { page, text: t, first: owner[a], last: owner[b - 1], lang: lang !== 'auto' ? lang : (guessLang(t) ?? pageLang) };
  });
}

/** Item onde está o ponto escolhido (seleção do usuário): a frase que o contém. */
export function sentenceAt(list: Sentence[], item: number): number {
  const i = list.findIndex((s) => item >= s.first && item <= s.last);
  if (i >= 0) return i;
  const j = list.findIndex((s) => s.first >= item);
  return j >= 0 ? j : Math.max(0, list.length - 1);
}

/**
 * "Ler a seleção" (0.7.0): a frase já passou do fim pedido? Para depois da frase que contém o
 * último item selecionado (a frase inteira é lida, não só o pedaço selecionado).
 */
export function pastUntil(s: { page: number; first: number }, until?: { page: number; item: number }): boolean {
  if (!until) return false;
  return s.page > until.page || (s.page === until.page && s.first > until.item);
}
