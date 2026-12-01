/**
 * BibTeX: leitura e escrita (etapa 5, fase 4).
 *
 * Leitura tolerante: entradas com erro são relatadas e as demais seguem. Entende @string,
 * concatenação com #, valores entre chaves (aninhadas) ou aspas, números e as abreviações de
 * mês. Os comandos de acento do LaTeX (\'e, {\"o}, \c{c}, \~a…) viram Unicode; os nomes dos
 * campos ficam em minúsculas.
 *
 * Escrita: UTF-8 (biblatex e o BibTeX moderno aceitam), valores entre chaves.
 */

export interface BibEntry {
  type: string;
  citekey: string;
  fields: Record<string, string>;
}

export interface BibParse {
  entries: BibEntry[];
  /** Problemas encontrados (a entrada com erro é pulada). */
  errors: string[];
}

const MONTHS: Record<string, string> = {
  jan: '1', feb: '2', mar: '3', apr: '4', may: '5', jun: '6', jul: '7', aug: '8', sep: '9', oct: '10', nov: '11', dec: '12'
};

/* ----------------------------------------------------------------- LaTeX */

const ACCENTS: Record<string, string> = {
  "'": '́', '`': '̀', '^': '̂', '"': '̈', '~': '̃', '=': '̄', '.': '̇',
  u: '̆', v: '̌', H: '̋', c: '̧', k: '̨', r: '̊', d: '̣', b: '̱'
};
const SYMBOLS: Record<string, string> = {
  ss: 'ß', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', l: 'ł', L: 'Ł', i: 'ı', j: 'ȷ',
  textendash: '–', textemdash: '—', textquoteleft: '‘', textquoteright: '’', textquotedblleft: '“', textquotedblright: '”',
  textellipsis: '…', ldots: '…', dots: '…', textregistered: '®', copyright: '©', S: '§', P: '¶', dag: '†', ddag: '‡',
  textunderscore: '_', textbackslash: '\\', textasciitilde: '~', textdegree: '°', euro: '€', pounds: '£', TeX: 'TeX', LaTeX: 'LaTeX'
};

/** Converte texto LaTeX de um campo BibTeX em Unicode legível. */
export function latexToUnicode(input: string): string {
  let s = input;
  // comandos de formatação comuns: \emph{x} \textit{x} \textbf{x} \url{x} → x (antes dos acentos:
  // \url começa com "u", que também é um acento)
  s = s.replace(/\\(?:emph|textit|textbf|textsc|textrm|textsf|texttt|textup|mathrm|mathit|mathbf|url|mbox|text|uppercase|lowercase)\s*\{/g, '{');
  const accent = (acc: string, base: string) => (base + ACCENTS[acc]).normalize('NFC');
  // acentos de símbolo: \'e  \'{e}  {\'e}  \"{\i}
  s = s.replace(/\\([`'^"~=.])\s*(?:\{\\?([A-Za-z])\}|\\?([A-Za-z]))/g, (_m, acc: string, a?: string, b?: string) => accent(acc, (a ?? b)!));
  // acentos de letra: só com chaves ou espaço (\c{c}, \c c, \v{s}), para não confundir com comandos
  s = s.replace(/\\([uvHckrdb])(?:\s*\{\\?([A-Za-z])\}|\s+([A-Za-z]))/g, (_m, acc: string, a?: string, b?: string) => accent(acc, (a ?? b)!));
  // acento sem letra (\'{}): some
  s = s.replace(/\\([`'^"~=.])\{\}/g, '');
  // \ss, \o, \aa, {\ss}
  s = s.replace(/\\([A-Za-z]+)(?![A-Za-z])\s?(\{\})?/g, (m, name: string) => (name in SYMBOLS ? SYMBOLS[name] : m));
  // \& \% \$ \# \_ \{ \}
  s = s.replace(/\\([&%$#_{}])/g, '$1');
  // outros comandos sem argumento (\TeX, \LaTeX, \relax): fica só o nome
  s = s.replace(/\\(?:relax|ignorespaces)\b\s*/g, '').replace(/\\([A-Za-z]+)/g, '$1');
  // travessões e espaço inseparável
  s = s.replace(/---/g, '—').replace(/--/g, '–').replace(/(?<!\\)~/g, '\u00a0');
  // chaves de proteção: { } somem (o conteúdo fica)
  s = s.replace(/(?<!\\)[{}]/g, '');
  return s.replace(/[ \t\r\n]+/g, ' ').trim();
}

/* ---------------------------------------------------------------- leitura */

class Reader {
  i = 0;
  readonly s: string;
  constructor(s: string) {
    this.s = s;
  }
  get done() {
    return this.i >= this.s.length;
  }
  peek() {
    return this.s[this.i];
  }
  ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
    // comentário de linha dentro de entrada (raro): % até o fim da linha
    if (this.s[this.i] === '%') {
      while (this.i < this.s.length && this.s[this.i] !== '\n') this.i++;
      this.ws();
    }
  }
  word(): string {
    const start = this.i;
    while (this.i < this.s.length && /[^\s,={}()"#%]/.test(this.s[this.i])) this.i++;
    return this.s.slice(start, this.i);
  }
  expect(ch: string) {
    this.ws();
    if (this.s[this.i] !== ch) throw new Error(`esperava "${ch}" na posição ${this.i}`);
    this.i++;
  }
  /** {…} com chaves aninhadas; devolve o conteúdo sem as chaves externas. */
  braced(): string {
    const start = ++this.i;
    let depth = 1;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === '\\') {
        this.i += 2;
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return this.s.slice(start, this.i++);
      this.i++;
    }
    throw new Error('chave "{" sem fechamento');
  }
  /** "…" (chaves dentro protegem aspas). */
  quoted(): string {
    const start = ++this.i;
    let depth = 0;
    while (this.i < this.s.length) {
      const c = this.s[this.i];
      if (c === '\\') {
        this.i += 2;
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '"' && depth === 0) return this.s.slice(start, this.i++);
      this.i++;
    }
    throw new Error('aspas sem fechamento');
  }
}

function value(r: Reader, strings: Record<string, string>): string {
  const parts: string[] = [];
  for (;;) {
    r.ws();
    const c = r.peek();
    if (c === '{') parts.push(r.braced());
    else if (c === '"') parts.push(r.quoted());
    else {
      const w = r.word();
      if (!w) throw new Error(`valor vazio na posição ${r.i}`);
      const k = w.toLowerCase();
      parts.push(/^\d+$/.test(w) ? w : (strings[k] ?? MONTHS[k] ?? w));
    }
    r.ws();
    if (r.peek() === '#') {
      r.i++;
      continue;
    }
    return parts.join('');
  }
}

/** Lê um texto BibTeX (arquivo .bib ou citação copiada). */
export function parseBibtex(text: string): BibParse {
  const r = new Reader(text);
  const strings: Record<string, string> = {};
  const entries: BibEntry[] = [];
  const errors: string[] = [];
  while (!r.done) {
    const at = text.indexOf('@', r.i);
    if (at < 0) break;
    r.i = at + 1;
    const type = r.word().toLowerCase();
    r.ws();
    const open = r.peek();
    if (open !== '{' && open !== '(') {
      if (type) errors.push(`@${type}: esperava "{" depois do tipo`);
      continue;
    }
    const close = open === '{' ? '}' : ')';
    if (type === 'comment' || type === 'preamble') {
      try {
        if (open === '{') r.braced();
        else r.i = text.indexOf(')', r.i) + 1 || text.length;
      } catch {
        r.i = text.length;
      }
      continue;
    }
    r.i++;
    const startAt = r.i;
    try {
      if (type === 'string') {
        r.ws();
        const name = r.word().toLowerCase();
        r.expect('=');
        strings[name] = value(r, strings);
        r.expect(close);
        continue;
      }
      r.ws();
      // chave: até a vírgula (pode faltar numa entrada sem campos)
      let citekey = '';
      const kstart = r.i;
      while (!r.done && r.peek() !== ',' && r.peek() !== close && r.peek() !== '\n') r.i++;
      citekey = text.slice(kstart, r.i).trim();
      if (citekey.includes('=')) {
        // sem chave: volta e lê só campos
        r.i = kstart;
        citekey = '';
      } else if (r.peek() === ',') r.i++;
      const fields: Record<string, string> = {};
      for (;;) {
        r.ws();
        if (r.peek() === close) {
          r.i++;
          break;
        }
        if (r.peek() === ',') {
          r.i++;
          continue;
        }
        if (r.done) throw new Error('entrada sem fechamento');
        const name = r.word().toLowerCase();
        if (!name) throw new Error(`campo sem nome na posição ${r.i}`);
        r.expect('=');
        const raw = value(r, strings);
        fields[name] = name === 'url' || name === 'doi' || name === 'file' ? raw.replace(/\\([_%#&])/g, '$1').trim() : latexToUnicode(raw);
      }
      entries.push({ type: type || 'misc', citekey, fields });
    } catch (e) {
      const label = text.slice(startAt, startAt + 40).split(/[,\n]/)[0].trim();
      errors.push(`@${type}{${label}…: ${e instanceof Error ? e.message : 'erro de leitura'}`);
      // pula para a próxima entrada
      const next = text.indexOf('\n@', startAt);
      r.i = next < 0 ? text.length : next + 1;
    }
  }
  return { entries, errors };
}

/* ---------------------------------------------------------------- escrita */

/** Ordem dos campos na escrita (os demais vêm depois, em ordem alfabética). */
const ORDER = ['author', 'editor', 'title', 'subtitle', 'booktitle', 'journal', 'journaltitle', 'year', 'date', 'month', 'volume', 'number', 'pages', 'publisher', 'address', 'location', 'school', 'institution', 'edition', 'series', 'isbn', 'issn', 'doi', 'url', 'urldate', 'abstract', 'keywords', 'note'];

const protect = (v: string) => {
  // chaves desequilibradas quebram o arquivo: escapa as que sobrarem
  let depth = 0;
  let out = '';
  for (const ch of v) {
    if (ch === '{') depth++;
    if (ch === '}') {
      if (depth === 0) {
        out += '\\}';
        continue;
      }
      depth--;
    }
    out += ch;
  }
  return out + '}'.repeat(depth);
};

export function toBibtex(e: BibEntry): string {
  const names = Object.keys(e.fields).filter((k) => e.fields[k]?.trim());
  names.sort((a, b) => {
    const ia = ORDER.indexOf(a);
    const ib = ORDER.indexOf(b);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
  });
  const lines = names.map((k) => `  ${k} = {${protect(e.fields[k].trim())}}`);
  return `@${e.type || 'misc'}{${e.citekey || 'semchave'},\n${lines.join(',\n')}\n}\n`;
}

/* ----------------------------------------------------------------- nomes */

/** Autores separados ("and"), cada um como { last, first }. Nomes institucionais ficam inteiros. */
export function splitAuthors(field: string): { last: string; first: string }[] {
  if (!field?.trim()) return [];
  return field
    .split(/\s+and\s+/i)
    .map((a) => a.trim())
    .filter((a) => a && a.toLowerCase() !== 'others')
    .map((a) => {
      if (a.includes(',')) {
        const [last, ...rest] = a.split(',');
        return { last: last.trim(), first: rest.join(',').trim() };
      }
      const parts = a.split(/\s+/);
      if (parts.length === 1) return { last: a, first: '' };
      // partículas (da, de, van, von) ficam com o sobrenome
      let i = parts.length - 1;
      while (i > 1 && /^(da|de|do|das|dos|di|du|del|della|van|von|der|den|le|la)$/i.test(parts[i - 1])) i--;
      return { last: parts.slice(i).join(' '), first: parts.slice(0, i).join(' ') };
    });
}

/** "Silva; Souza; Lima" ou "Silva et al." para a tabela. */
export function authorsShort(field: string, max = 3): string {
  const a = splitAuthors(field);
  if (!a.length) return '';
  if (a.length > max) return `${a[0].last} et al.`;
  return a.map((x) => x.last).join('; ');
}

/* ---------------------------------------------------------------- DOI */

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>{}]+)/i;

/** DOI limpo (sem https://doi.org/, sem pontuação no fim). '' se não for um DOI. */
export function cleanDoi(v: string): string {
  const m = String(v ?? '')
    .trim()
    .replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .match(DOI_RE);
  return m ? m[1].replace(/[.,;:)\]]+$/, '') : '';
}

/** Procura um DOI num texto qualquer. */
export function findDoi(text: string): string {
  const m = text.match(DOI_RE);
  return m ? cleanDoi(m[1]) : '';
}
