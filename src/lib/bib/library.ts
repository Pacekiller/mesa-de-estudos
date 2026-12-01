import { refs, type RefRec } from '../core/account.svelte';
import { addDocument, files, linkFromDrive, PDF, safeName } from '../core/files.svelte';
import { google, googleReady } from '../core/google.svelte';
import { uid } from '../core/util';
import { cleanDoi, findDoi, parseBibtex, splitAuthors, toBibtex, type BibEntry } from './bibtex';

/**
 * Regras da bibliografia (etapa 5, fase 4): tipos e campos, chave de citação, nome do PDF,
 * duplicatas, Crossref e o PDF de cada referência.
 */

export const TYPES: { id: string; label: string }[] = [
  { id: 'article', label: 'Artigo' },
  { id: 'book', label: 'Livro' },
  { id: 'incollection', label: 'Capítulo em coletânea' },
  { id: 'inbook', label: 'Capítulo de livro' },
  { id: 'inproceedings', label: 'Trabalho em evento' },
  { id: 'phdthesis', label: 'Tese' },
  { id: 'mastersthesis', label: 'Dissertação' },
  { id: 'techreport', label: 'Relatório técnico' },
  { id: 'online', label: 'Página da web' },
  { id: 'manual', label: 'Manual' },
  { id: 'unpublished', label: 'Não publicado' },
  { id: 'misc', label: 'Outro' }
];
export const typeLabel = (t: string) => TYPES.find((x) => x.id === t)?.label ?? t;

export const LABELS: Record<string, string> = {
  author: 'Autor(es)', editor: 'Editor(es)', title: 'Título', journal: 'Periódico', booktitle: 'Livro ou evento',
  year: 'Ano', month: 'Mês', volume: 'Volume', number: 'Número', pages: 'Páginas', publisher: 'Editora',
  address: 'Local', school: 'Instituição', institution: 'Instituição', edition: 'Edição', series: 'Série',
  chapter: 'Capítulo', doi: 'DOI', url: 'URL', urldate: 'Acesso em', isbn: 'ISBN', issn: 'ISSN',
  keywords: 'Palavras-chave', abstract: 'Resumo', note: 'Nota', howpublished: 'Publicação', organization: 'Organização'
};

/** Campos obrigatórios por tipo; um grupo [a, b] aceita qualquer um deles. */
const REQUIRED: Record<string, (string | string[])[]> = {
  article: [['author'], 'title', 'journal', 'year'],
  book: [['author', 'editor'], 'title', 'publisher', 'year'],
  inbook: [['author', 'editor'], 'title', ['chapter', 'pages'], 'publisher', 'year'],
  incollection: ['author', 'title', 'booktitle', 'publisher', 'year'],
  inproceedings: ['author', 'title', 'booktitle', 'year'],
  phdthesis: ['author', 'title', ['school', 'institution'], 'year'],
  mastersthesis: ['author', 'title', ['school', 'institution'], 'year'],
  techreport: ['author', 'title', 'institution', 'year'],
  online: ['title', 'url'],
  manual: ['title'],
  unpublished: ['author', 'title', 'note'],
  misc: ['title']
};

/** Campos mostrados no editor, por tipo (os demais que existirem aparecem depois). */
const MAIN: Record<string, string[]> = {
  article: ['author', 'title', 'journal', 'year', 'volume', 'number', 'pages', 'doi', 'url'],
  book: ['author', 'editor', 'title', 'edition', 'publisher', 'address', 'year', 'isbn', 'doi', 'url'],
  inbook: ['author', 'editor', 'title', 'chapter', 'pages', 'publisher', 'address', 'year', 'doi', 'url'],
  incollection: ['author', 'title', 'booktitle', 'editor', 'pages', 'publisher', 'address', 'year', 'doi', 'url'],
  inproceedings: ['author', 'title', 'booktitle', 'pages', 'publisher', 'address', 'year', 'doi', 'url'],
  phdthesis: ['author', 'title', 'school', 'address', 'year', 'doi', 'url'],
  mastersthesis: ['author', 'title', 'school', 'address', 'year', 'doi', 'url'],
  techreport: ['author', 'title', 'institution', 'number', 'address', 'year', 'doi', 'url'],
  online: ['author', 'title', 'url', 'urldate', 'year'],
  manual: ['author', 'title', 'organization', 'edition', 'year', 'url'],
  unpublished: ['author', 'title', 'note', 'year'],
  misc: ['author', 'title', 'howpublished', 'year', 'doi', 'url']
};
export const mainFields = (type: string) => MAIN[type] ?? MAIN.misc;

const has = (r: { fields: Record<string, string> }, k: string) => !!r.fields[k]?.trim();

/** Campos obrigatórios que faltam (rótulos), para marcar a entrada incompleta. */
export function missingFields(r: RefRec): string[] {
  return (REQUIRED[r.type] ?? REQUIRED.misc)
    .filter((req) => (Array.isArray(req) ? !req.some((k) => has(r, k)) : !has(r, req)))
    .map((req) => (Array.isArray(req) ? req.map((k) => LABELS[k] ?? k).join(' ou ') : (LABELS[req] ?? req)));
}

/** Onde saiu: periódico, livro/evento, editora ou instituição. */
export const venue = (r: { fields: Record<string, string> }) =>
  r.fields.journal || r.fields.journaltitle || r.fields.booktitle || r.fields.publisher || r.fields.school || r.fields.institution || r.fields.howpublished || '';

/** Texto sem acentos nem símbolos (para chaves e nomes de arquivo). */
const ascii = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '');

const STOP = new Set(['a', 'an', 'the', 'o', 'os', 'as', 'um', 'uma', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'on', 'of', 'and', 'in', 'para', 'por', 'el', 'la', 'los', 'las', 'le', 'les', 'der', 'die', 'das']);
const firstWord = (title: string) =>
  ascii(
    (title ?? '')
      .split(/[\s:;,.—–-]+/)
      .find((w) => w.length > 2 && !STOP.has(w.toLowerCase())) ?? ''
  );
const firstLast = (r: { fields: Record<string, string> }) => splitAuthors(r.fields.author || r.fields.editor || '')[0]?.last ?? '';
const yearOf = (r: { fields: Record<string, string> }) => (r.fields.year || r.fields.date || '').match(/\d{4}/)?.[0] ?? '';

/** Chave de citação no estilo [Sobrenome][Ano][PrimeiraPalavra], única na biblioteca. */
export function makeCitekey(e: { fields: Record<string, string> }, except = ''): string {
  const w = firstWord(e.fields.title);
  const base = (ascii(firstLast(e)) || 'Ref') + (yearOf(e) || '') + w.charAt(0).toUpperCase() + w.slice(1);
  const taken = new Set(refs.list.filter((r) => r.id !== except).map((r) => r.citekey.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let i = 0; i < 26 * 27; i++) {
    const suf = i < 26 ? String.fromCharCode(97 + i) : String.fromCharCode(97 + Math.floor(i / 26) - 1) + String.fromCharCode(97 + (i % 26));
    if (!taken.has((base + suf).toLowerCase())) return base + suf;
  }
  return base + uid().slice(0, 4);
}

/**
 * Nome do PDF: o DOI, com os caracteres que não podem ir num nome de arquivo trocados por "_"
 * (10.1038/s41586-020-2649-2 → 10.1038_s41586-020-2649-2.pdf). Sem DOI: a sugestão
 * Sobrenome_Ano_PalavraDoTitulo.pdf, que a pessoa pode editar.
 */
export function suggestPdfName(r: { fields: Record<string, string> }): { name: string; byDoi: boolean } {
  const doi = cleanDoi(r.fields.doi ?? '');
  if (doi) return { name: safeName(doi.replace(/[\\/:*?"<>|\s]+/g, '_')), byDoi: true };
  const parts = [ascii(firstLast(r)) || 'Sem-autor', yearOf(r) || 's.d.', firstWord(r.fields.title) || 'documento'];
  return { name: safeName(parts.join('_')), byDoi: false };
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Parecem a mesma referência: mesmo DOI, mesma chave, ou mesmo título e ano. */
export function sameRef(a: { citekey: string; fields: Record<string, string> }, b: { citekey: string; fields: Record<string, string> }): boolean {
  const doi = cleanDoi(a.fields.doi ?? '').toLowerCase();
  const key = a.citekey.toLowerCase();
  const tt = norm(a.fields.title ?? '');
  return (
    (!!doi && cleanDoi(b.fields.doi ?? '').toLowerCase() === doi) ||
    (!!key && b.citekey.toLowerCase() === key) ||
    (tt.length > 8 && norm(b.fields.title ?? '') === tt && yearOf(a) === yearOf(b))
  );
}

/** Referência da biblioteca que parece ser a mesma da entrada. */
export function duplicateOf(e: BibEntry, except = ''): RefRec | undefined {
  return refs.list.find((r) => r.id !== except && sameRef(e, r));
}

/** Acrescenta entradas à biblioteca. Devolve as referências criadas. */
export function addEntries(entries: BibEntry[], groups: string[] = []): RefRec[] {
  const out: RefRec[] = [];
  const now = Date.now();
  entries.forEach((e, i) => {
    const fields = { ...e.fields };
    if (fields.doi) fields.doi = cleanDoi(fields.doi) || fields.doi;
    const id = uid();
    const draft = { fields };
    let citekey = e.citekey.trim().slice(0, 120);
    if (!citekey || refs.list.some((r) => r.citekey.toLowerCase() === citekey.toLowerCase())) citekey = makeCitekey(draft);
    const r: RefRec = { id, citekey, type: e.type || 'misc', fields, file: '', lost: false, tags: [...groups], comment: '', addedAt: now + i, progress: { page: 0, total: 0, at: 0 }, updatedAt: now };
    refs.put(r);
    out.push(refs.items[id]);
  });
  return out;
}

export const entryOf = (r: RefRec): BibEntry => ({ type: r.type, citekey: r.citekey, fields: r.fields });
export const exportBib = (list: RefRec[]) => list.map((r) => toBibtex(entryOf(r))).join('\n');

/** Aplica um texto BibTeX editado à mão (aba BibTeX). Lança Error se não houver entrada. */
export function applyBibtex(r: RefRec, text: string) {
  const p = parseBibtex(text);
  const e = p.entries[0];
  if (!e) throw new Error(p.errors[0] ?? 'Nenhuma entrada BibTeX encontrada.');
  r.type = e.type;
  r.citekey = e.citekey || makeCitekey(e, r.id);
  r.fields = e.fields;
  refs.touch(r.id);
}

/* --------------------------------------------------------------- Crossref */

const CROSSREF_TYPES: Record<string, string> = {
  'journal-article': 'article', 'proceedings-article': 'inproceedings', 'book-chapter': 'incollection', 'book-section': 'incollection',
  book: 'book', monograph: 'book', 'edited-book': 'book', 'reference-book': 'book', dissertation: 'phdthesis', report: 'techreport',
  'posted-content': 'misc', dataset: 'misc', standard: 'manual'
};

/** Dados de uma referência pelo DOI, na Crossref. Lança Error com a explicação. */
export async function crossref(doiIn: string): Promise<BibEntry> {
  const doi = cleanDoi(doiIn);
  if (!doi) throw new Error('Isto não parece um DOI (ele começa com "10.").');
  let res: Response;
  try {
    res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('Sem rede para consultar a Crossref.');
  }
  if (res.status === 404) throw new Error('A Crossref não conhece este DOI.');
  if (!res.ok) throw new Error(`A Crossref respondeu com erro ${res.status}.`);
  const m = (await res.json())?.message ?? {};
  const type = CROSSREF_TYPES[m.type] ?? 'misc';
  const people = (list: any[]) =>
    (list ?? [])
      .map((a: any) => (a.family ? (a.given ? `${a.family}, ${a.given}` : a.family) : a.name ?? ''))
      .filter(Boolean)
      .join(' and ');
  const date = m.issued?.['date-parts']?.[0] ?? m.published?.['date-parts']?.[0] ?? m['published-print']?.['date-parts']?.[0] ?? [];
  const container = (m['container-title'] ?? [])[0] ?? '';
  const f: Record<string, string> = {
    author: people(m.author),
    editor: people(m.editor),
    title: [(m.title ?? [])[0], (m.subtitle ?? [])[0]].filter(Boolean).join(': '),
    year: date[0] ? String(date[0]) : '',
    volume: m.volume ?? '',
    number: m.issue ?? '',
    pages: (m.page ?? '').replace(/-/g, '–'),
    publisher: m.publisher ?? '',
    doi,
    url: m.URL ?? `https://doi.org/${doi}`,
    isbn: (m.ISBN ?? [])[0] ?? '',
    issn: (m.ISSN ?? [])[0] ?? ''
  };
  if (type === 'article') f.journal = container;
  else if (container) f.booktitle = container;
  for (const k of Object.keys(f)) if (!f[k]) delete f[k];
  // O título da Crossref às vezes vem com marcação (<i>…</i>).
  if (f.title) f.title = f.title.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  return { type, citekey: '', fields: f };
}

/** Completa os campos vazios com os de `e` (não troca o que já foi preenchido). */
export function fillMissing(r: RefRec, e: BibEntry): string[] {
  const added: string[] = [];
  for (const [k, v] of Object.entries(e.fields)) {
    if (!r.fields[k]?.trim() && v) {
      r.fields[k] = v;
      added.push(LABELS[k] ?? k);
    }
  }
  if (r.type === 'misc' && e.type !== 'misc') r.type = e.type;
  if (added.length) refs.touch(r.id);
  return added;
}

/* ------------------------------------------------------------------ PDF */

/** Procura um DOI nos bytes do PDF (metadados e texto não comprimido). '' se não achar.
 *  O texto das páginas (comprimido) é lido depois, pelo pdf.js, em planAttach. */
export async function doiFromPdf(blob: Blob): Promise<string> {
  const MB = 1024 * 1024;
  const parts = blob.size <= 8 * MB ? [blob] : [blob.slice(0, 4 * MB), blob.slice(blob.size - MB)];
  for (const p of parts) {
    const text = new TextDecoder('latin1').decode(await p.arrayBuffer());
    // XMP: <prism:doi>…</prism:doi> ou dc:identifier doi:…; Info: /doi (…); texto solto
    const hit = text.match(/prism:doi>\s*([^<]+)</i)?.[1] ?? text.match(/\/doi\s*\(([^)]+)\)/i)?.[1] ?? findDoi(text);
    const d = cleanDoi(hit ?? '');
    if (d) return d;
  }
  return '';
}

/** O que acontece ao anexar: o DOI achado no PDF (se faltava) e o nome proposto. */
export interface AttachPlan {
  file: File | Blob;
  foundDoi: string;
  name: string;
  /** Sem DOI: a pessoa confirma ou edita o nome antes de guardar. */
  needsName: boolean;
}

export async function planAttach(r: RefRec, file: File | Blob): Promise<AttachPlan> {
  const hasDoi = !!cleanDoi(r.fields.doi ?? '');
  let foundDoi = hasDoi ? '' : await doiFromPdf(file);
  if (!hasDoi && !foundDoi) {
    // Texto das primeiras páginas, pelo pdf.js (o DOI costuma estar no cabeçalho ou no rodapé).
    try {
      const { pdfText } = await import('../pdf/pdfjs');
      foundDoi = findDoi(await pdfText(file, 2));
    } catch {}
  }
  const s = suggestPdfName(foundDoi ? { fields: { ...r.fields, doi: foundDoi } } : r);
  return { file, foundDoi, name: s.name, needsName: !s.byDoi };
}

/** Onde vão os PDFs novos agora: Drive (se conectado e escolhido) ou servidor. */
export const pdfDestination = (): 'drive' | 'server' => (files.account && googleReady() && google.pdfTo === 'drive' ? 'drive' : 'server');

/** Guarda o PDF e o liga à referência. O DOI achado no PDF entra se faltava. */
export async function attachPdf(r: RefRec, plan: AttachPlan, name = plan.name): Promise<void> {
  const f = plan.file;
  const blob = f.type === PDF ? f : new Blob([f], { type: PDF });
  const saved = await addDocument(blob, safeName(name), pdfDestination());
  if (plan.foundDoi && !r.fields.doi) r.fields.doi = plan.foundDoi;
  r.file = saved.key;
  r.lost = false;
  refs.touch(r.id);
}

/** Vincular do Drive: liga um PDF que já está no Drive. false = desistiu. */
export async function linkRefFromDrive(r: RefRec): Promise<boolean> {
  const got = await linkFromDrive();
  if (!got) return false;
  r.file = got.key;
  r.lost = false;
  refs.touch(r.id);
  return true;
}

/** Tira o arquivo da referência; `lost` marca que foi por vínculo perdido. */
export function detachPdf(r: RefRec, lost = false) {
  r.file = '';
  r.lost = lost;
  refs.touch(r.id);
}
