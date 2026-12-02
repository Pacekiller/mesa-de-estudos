import { cleanDoi, splitAuthors } from './bibtex.ts';

/**
 * Referência no formato da ABNT NBR 6023:2025 (0.7.0, M2), a partir dos campos BibTeX da
 * Bibliografia. Módulo puro: sem dependências da mesa, testado em scripts/test-bibtex.mts.
 *
 * Tipos: article, book, incollection e inbook, inproceedings, phdthesis e mastersthesis,
 * techreport e misc (o resto cai em misc).
 *
 * Decisões:
 * - Até 3 autores, todos; 4 ou mais, o primeiro seguido de "et al." (a norma permite).
 * - Sobrenome em maiúsculas; partículas em minúsculas (da, de, van…) vão para depois do
 *   prenome ("SOUZA, Maria de"); Neto, Júnior, Filho e Sobrinho ficam com o sobrenome
 *   ("ASSIS NETO, Mário"). Autor institucional ({IBGE}) sai inteiro em maiúsculas.
 * - Sem autor, a entrada começa pelo título, com a primeira palavra em maiúsculas.
 * - Sem local: [S. l.]; sem editora: [s. n.]; sem os dois: [S. l.: s. n.].
 * - 2025: ISSN não entra (ficou complementar); artigo eletrônico sem páginas usa a
 *   e-localização (campo eid); evento sem cidade fica sem ela.
 * - DOI como endereço (https://doi.org/…); URL com "Disponível em:" e, se houver urldate,
 *   "Acesso em:". Sem data de acesso, a URL entra e o aviso pede a data.
 *
 * Devolve o HTML (título em negrito), o texto simples e o que falta para a referência ficar
 * completa (para o aviso ao copiar).
 */
export interface AbntInput {
  type: string;
  citekey?: string;
  fields: Record<string, string>;
  /** Qualquer identificação de quem chama (volta em `missing`). */
  id?: string;
}
export interface Abnt {
  html: string;
  text: string;
  missing: string[];
}

const MONTHS = ['jan.', 'fev.', 'mar.', 'abr.', 'maio', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const MONTH_NAMES: Record<string, number> = { jan: 1, feb: 2, fev: 2, mar: 3, apr: 4, abr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, set: 9, oct: 10, out: 10, nov: 11, dec: 12, dez: 12 };
const SUFFIX = /^(neto|neta|júnior|junior|jr\.?|filho|filha|sobrinho|sobrinha)$/i;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const upper = (s: string) => s.toLocaleUpperCase('pt-BR');
/** Termina com ponto, sem dobrar ("A." não vira "A.."). */
const dot = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/* -------------------------------------------------------------------- nomes */

function oneName(a: { last: string; first: string; inst?: boolean }): string {
  if (a.inst) return upper(a.last);
  let last = a.last.trim();
  let first = a.first.trim();
  // "Assis, Mário, Neto" (parte jr do BibTeX)
  const jr = /^(.*),\s*([^,]+)$/.exec(first);
  if (jr && SUFFIX.test(jr[2].trim())) {
    first = jr[1].trim();
    last = `${last} ${jr[2].trim()}`;
  }
  // "Mário Assis Neto": o sufixo sozinho não é sobrenome
  if (SUFFIX.test(last) && first) {
    const w = first.split(/\s+/);
    if (w.length > 1) {
      last = `${w.pop()} ${last}`;
      first = w.join(' ');
    }
  }
  // partículas em minúsculas vão para o fim do prenome
  const parts = last.split(/\s+/);
  const lead: string[] = [];
  while (parts.length > 1 && /^(d[aeo]s?|d'|e|van|von|der|den|di|du|del|della|le|la)$/.test(parts[0])) lead.push(parts.shift()!);
  last = parts.join(' ');
  if (lead.length) first = `${first} ${lead.join(' ')}`.trim();
  return first ? `${upper(last)}, ${first}` : upper(last);
}

/** "SILVA, Ana; SOUZA, Bruno" ou "SILVA, Ana et al."; '' sem nomes. */
export function abntNames(field: string): string {
  const list = splitAuthors(field ?? '');
  if (!list.length) return '';
  const others = /\band\s+others\s*$/i.test(field);
  if (list.length > 3 || (others && list.length >= 1)) return `${oneName(list[0])} et al`;
  return list.map(oneName).join('; ');
}

/* ------------------------------------------------------------------- partes */

/** Título (negrito no HTML) e subtítulo; sem autor, a primeira palavra em maiúsculas e sem negrito. */
function titleParts(t: string, bold: boolean, lead: boolean): { html: string; text: string } {
  const clean = t.trim().replace(/[.\s]+$/, '');
  const i = clean.indexOf(': ');
  let main = i > 0 ? clean.slice(0, i) : clean;
  const sub = i > 0 ? clean.slice(i + 2) : '';
  if (lead) {
    const m = /^(\S+)(.*)$/.exec(main);
    if (m) main = upper(m[1]) + m[2];
  }
  const b = bold && !lead;
  return {
    html: (b ? `<b>${esc(main)}</b>` : esc(main)) + (sub ? `: ${esc(sub)}` : ''),
    text: main + (sub ? `: ${sub}` : '')
  };
}

const pages = (p: string) => {
  const v = (p ?? '').trim().replace(/[–—]+|--+/g, '-');
  if (!v) return '';
  return /^\d+$/.test(v) ? `p. ${v}` : /^\d+\s*-\s*\d+$/.test(v) ? `p. ${v.replace(/\s+/g, '')}` : `p. ${v}`;
};

function monthOf(m: string): string {
  const v = (m ?? '').trim().toLowerCase();
  if (!v) return '';
  const n = /^\d+$/.test(v) ? +v : MONTH_NAMES[v.slice(0, 3)];
  return n >= 1 && n <= 12 ? MONTHS[n - 1] : '';
}

/** "5 mar. 2024" a partir de "2024-03-05" (urldate); outro formato fica como veio. */
function accessDate(v: string): string {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec((v ?? '').trim());
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : (v ?? '').trim();
}

function edition(e: string): string {
  const v = (e ?? '').trim();
  if (!v) return '';
  const n = /^(\d+)/.exec(v);
  if (n) return +n[1] > 1 ? `${+n[1]}. ed.` : '';
  return dot(v.toLowerCase().replace(/\bedition\b/, 'ed.').replace(/\bedição\b/, 'ed.'));
}

/** "Local: Editora, ano." com [S. l.] e [s. n.]. */
function imprint(place: string, pub: string, year: string): string {
  const p = (place ?? '').trim();
  const n = (pub ?? '').trim();
  const head = p && n ? `${p}: ${n}` : p ? `${p}: [s. n.]` : n ? `[S. l.]: ${n}` : '[S. l.: s. n.]';
  return `${head}, ${year}.`;
}

/* -------------------------------------------------------------------- geral */

export function toAbnt(r: AbntInput): Abnt {
  const f = r.fields ?? {};
  const t = (r.type || 'misc').toLowerCase();
  const missing: string[] = [];
  const need = (v: string | undefined, label: string) => {
    if (!v?.trim()) missing.push(label);
    return (v ?? '').trim();
  };

  const authors = abntNames(f.author || '') || (t === 'book' && f.editor ? `${abntNames(f.editor)} (org.)` : '');
  if (!authors && t !== 'misc' && t !== 'techreport') missing.push('autor');
  const year = (f.year || f.date?.slice(0, 4) || '').trim();
  if (!year) missing.push('ano');
  const y = year || '[sem data]';
  const lead = !authors;
  const H: string[] = [];
  const T: string[] = [];
  const both = (s: string) => {
    if (!s) return;
    H.push(esc(s));
    T.push(s);
  };
  const title = (v: string, bold: boolean) => {
    const p = titleParts(v || '[sem título]', bold, lead && H.length === 0);
    H.push(dot(p.html).replace(/\.$/, '') + '.');
    T.push(dot(p.text));
  };
  if (!f.title?.trim()) missing.push('título');
  if (authors) both(dot(authors));

  switch (t) {
    case 'article': {
      title(f.title, false);
      const j = need(f.journal || f.journaltitle, 'periódico');
      const bits = [f.address?.trim(), f.volume?.trim() && `v. ${f.volume.trim()}`, f.number?.trim() && `n. ${f.number.trim()}`, f.eid?.trim() || pages(f.pages), [monthOf(f.month), y].filter(Boolean).join(' ')].filter(Boolean) as string[];
      H.push(`<b>${esc(j || '[periódico]')}</b>, ${esc(bits.join(', '))}.`);
      T.push(`${j || '[periódico]'}, ${bits.join(', ')}.`);
      break;
    }
    case 'book': {
      title(f.title, true);
      both(edition(f.edition));
      if (!f.publisher?.trim()) missing.push('editora');
      if (!f.address?.trim()) missing.push('local');
      both(imprint(f.address, f.publisher, y));
      if (f.series?.trim()) both(`(${f.series.trim()}${f.number?.trim() ? `, ${f.number.trim()}` : ''}).`);
      break;
    }
    case 'incollection':
    case 'inbook': {
      const numbered = t === 'inbook' && /^\d+$/.test((f.chapter ?? '').trim());
      const chapterTitle = t === 'incollection' ? f.title : numbered ? '' : f.chapter;
      const bookTitle = t === 'incollection' ? f.booktitle : f.title;
      if (chapterTitle?.trim()) {
        const p = titleParts(chapterTitle, false, lead && H.length === 0);
        H.push(dot(p.html));
        T.push(dot(p.text));
        const eds = f.editor?.trim() ? `${abntNames(f.editor)} (org.).` : authors ? dot(authors) : '';
        H.push(`In: ${esc(eds)}`.trim());
        T.push(`In: ${eds}`.trim());
      }
      if (!bookTitle?.trim()) missing.push(t === 'incollection' ? 'título do livro' : 'título');
      const bp = titleParts(bookTitle || '[sem título]', true, false);
      H.push(dot(bp.html));
      T.push(dot(bp.text));
      both(edition(f.edition));
      if (!f.publisher?.trim()) missing.push('editora');
      both(imprint(f.address, f.publisher, y));
      const loc = [numbered ? `cap. ${f.chapter.trim()}` : '', pages(f.pages)].filter(Boolean).join(', ');
      if (loc) both(`${loc}.`);
      else missing.push('páginas');
      break;
    }
    case 'inproceedings':
    case 'conference': {
      title(f.title, false);
      const bt = (f.booktitle ?? '').trim();
      const event = (f.eventtitle || bt.replace(/^(anais|atas|proceedings|actas)\s+(do|da|dos|das|de|of\s+the|of)\s+/i, '')).trim();
      if (!event) missing.push('evento');
      const city = (f.venue || f.address || '').trim();
      const ev = [upper(event || '[evento]'), year, city].filter(Boolean).join(', ');
      const vol = /^proceedings/i.test(bt) ? 'Proceedings' : /^atas/i.test(bt) ? 'Atas' : 'Anais';
      H.push(`In: ${esc(ev)}. <b>${vol}</b> [...].`);
      T.push(`In: ${ev}. ${vol} [...].`);
      both(imprint(f.address, f.publisher || f.organization, y));
      if (f.pages?.trim()) both(`${pages(f.pages)}.`);
      break;
    }
    case 'phdthesis':
    case 'mastersthesis':
    case 'thesis': {
      title(f.title, true);
      both(`${y}.`);
      const kind = f.type?.trim() || (t === 'mastersthesis' ? 'Dissertação (Mestrado)' : 'Tese (Doutorado)');
      const school = need(f.school || f.institution, 'instituição');
      both(`${kind} – ${[school || '[instituição]', f.address?.trim()].filter(Boolean).join(', ')}, ${y}.`);
      break;
    }
    case 'techreport':
    case 'report': {
      title(f.title, true);
      const inst = need(f.institution || f.publisher, 'instituição');
      both(imprint(f.address, inst, y));
      const kind = f.type?.trim() || 'Relatório técnico';
      both(`(${kind}${f.number?.trim() ? `, n. ${f.number.trim()}` : ''}).`);
      break;
    }
    default: {
      title(f.title, true);
      if (f.howpublished?.trim() && !/^\\?url/i.test(f.howpublished)) both(dot(f.howpublished));
      if (f.publisher?.trim() || f.address?.trim()) both(imprint(f.address, f.publisher, y));
      else both(`${y}.`);
      if (f.note?.trim()) both(dot(f.note));
    }
  }

  const doi = cleanDoi(f.doi ?? '');
  if (doi) both(`DOI: https://doi.org/${doi}.`);
  const url = (f.url ?? '').trim();
  if (url && !(doi && url.includes(doi))) {
    H.push(`Disponível em: ${esc(url)}.`);
    T.push(`Disponível em: ${url}.`);
    if (f.urldate?.trim()) both(`Acesso em: ${accessDate(f.urldate)}.`);
    else missing.push('data de acesso');
  }
  return { html: H.filter(Boolean).join(' '), text: T.filter(Boolean).join(' '), missing };
}

/** Várias referências: em ordem alfabética, uma por parágrafo (HTML) ou por linha (texto). */
export function toAbntList(list: AbntInput[]): { html: string; text: string; missing: { item: AbntInput; missing: string[] }[] } {
  const all = list.map((item) => ({ item, a: toAbnt(item) }));
  const key = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  all.sort((x, y) => key(x.a.text).localeCompare(key(y.a.text)));
  return {
    html: all.map((x) => `<p>${x.a.html}</p>`).join(''),
    text: all.map((x) => x.a.text).join('\n\n'),
    missing: all.filter((x) => x.a.missing.length).map((x) => ({ item: x.item, missing: x.a.missing }))
  };
}
