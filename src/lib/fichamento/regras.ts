import { cleanDoi, splitAuthors } from '../bib/bibtex.ts';

// Regras da ABNT do widget Fichamento (0.8.3; nasceu como extensão do kit). Módulo puro, sem
// Svelte, testado em scripts/test-fichamento.mts.
//
// Referência:   ABNT NBR 6023:2025 (3.ª ed.). Título em negrito; sem autor, a entrada
//               começa pelo título com a primeira palavra em maiúsculas.
// Chamada:      ABNT NBR 10520:2023. Sistema autor-data, sobrenome em maiúsculas e
//               minúsculas: (Silva, 2020, p. 15). "et al." é opcional na norma; aqui é
//               uma opção da ficha (padrão: ligado com 4 ou mais autores).
// Resumo:       ABNT NBR 6028:2021. Extensão recomendada por tipo de documento;
//               "Palavras-chave:" separadas por ponto e vírgula e finalizadas por ponto.
//
// As funções de referência devolvem uma lista de trechos { t, b } (b = negrito). Com ela a
// ficha desenha o HTML, o texto simples e o SVG do PDF sem repetir a lógica.

export interface Pessoa {
  sobrenome: string;
  nome: string;
  /** Autor-entidade (instituição, órgão, evento): sai inteiro, sem inverter. */
  inst?: boolean;
}
export type TipoObra = 'livro' | 'capitulo' | 'artigo' | 'tese' | 'online';
/** Campos da obra; os que não se aplicam ao tipo ficam vazios. */
export interface Obra {
  autores: Pessoa[];
  orgs: Pessoa[];
  orgTipo: string;
  [campo: string]: any;
}
export interface Trecho {
  t: string;
  b: boolean;
}
export interface Citacao {
  tipo: 'direta' | 'indireta';
  texto: string;
  pag: string;
  /** auto (pelo tamanho), curta ou longa */
  forma: 'auto' | 'curta' | 'longa';
  apud: string;
  grifo: boolean;
  traducao: boolean;
  comentario: string;
}

export const MESES = ['jan.', 'fev.', 'mar.', 'abr.', 'maio', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
const PARTICULA = /^(d[aeo]s?|d'|e|van|von|der|den|di|du|del|della|le|la)$/i;

const up = (s: string) => s.toLocaleUpperCase('pt-BR');
const limpa = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ');
/** Termina com ponto, sem dobrar. */
export const ponto = (s: unknown) => {
  const v = limpa(s);
  return !v ? '' : /[.!?]$/.test(v) ? v : v + '.';
};

/* ------------------------------------------------------------------ nomes */

/** Separa "Maria de Souza" em sobrenome "Souza" e prenome "Maria de" (partículas vão para o prenome). */
function partes(p: Pessoa) {
  let sob = limpa(p.sobrenome);
  let nome = limpa(p.nome);
  const ws = sob.split(' ');
  const lead: string[] = [];
  while (ws.length > 1 && PARTICULA.test(ws[0])) lead.push(ws.shift()!);
  sob = ws.join(' ');
  if (lead.length) nome = limpa(`${nome} ${lead.join(' ')}`);
  return { sob, nome };
}

/** "SOUZA, Maria de"; instituição inteira em maiúsculas; sufixos (Neto, Júnior) ficam no sobrenome. */
export function nomeRef(p: Pessoa) {
  if (p.inst) return up(limpa(p.sobrenome));
  const { sob, nome } = partes(p);
  if (!sob) return '';
  return nome ? `${up(sob)}, ${nome}` : up(sob);
}

/** Até 3 autores todos; 4 ou mais, o primeiro e "et al." (se etAl). */
export function autoresRef(lista: Pessoa[] | undefined, etAl = true) {
  const v = (lista ?? []).filter((p) => limpa(p.sobrenome));
  if (!v.length) return '';
  if (v.length > 3 && etAl) return `${nomeRef(v[0])} et al.`;
  return v.map(nomeRef).join('; ');
}

/** Sobrenome para a chamada: "Silva", "Assis Neto", "Souza" (de "de Souza"), sigla como veio. */
export function sobrenomeCham(p: Pessoa) {
  if (p.inst) return limpa(p.sobrenome);
  const { sob } = partes(p);
  // quem digitou "SILVA" vê "Silva": a norma de 2023 aboliu a caixa alta na chamada
  return sob
    .split(' ')
    .map((w) => (w.length > 1 && w === up(w) ? w[0] + w.slice(1).toLocaleLowerCase('pt-BR') : w))
    .join(' ');
}

/* ---------------------------------------------------------------- partes */

/** Título com subtítulo; sem autor, primeira palavra em maiúsculas e sem negrito. */
function titulo(t: unknown, sub: unknown, negrito: boolean, entrada: boolean): Trecho[] {
  let main = limpa(t).replace(/[.:\s]+$/, '');
  const s = limpa(sub).replace(/[.\s]+$/, '');
  if (!main) main = '[sem título]';
  if (entrada) {
    const m = /^(\S+)(.*)$/.exec(main);
    if (m) main = up(m[1]) + m[2];
  }
  const out: Trecho[] = [{ t: main, b: negrito && !entrada }];
  if (s) out.push({ t: `: ${s}`, b: false });
  out.push({ t: '. ', b: false });
  return out;
}

export function edicao(e: unknown) {
  const v = limpa(e);
  if (!v) return '';
  const n = /^(\d+)/.exec(v);
  if (n) return +n[1] > 1 ? `${+n[1]}. ed. ` : '';
  return ponto(v.replace(/\bedição\b/i, 'ed.')) + ' ';
}

/** "Local: Editora, ano." com [S. l.] e [s. n.]. */
export function imprenta(local: unknown, editora: unknown, ano: string) {
  const l = limpa(local);
  const e = limpa(editora);
  const h = l && e ? `${l}: ${e}` : l ? `${l}: [s. n.]` : e ? `[S. l.]: ${e}` : '[S. l.: s. n.]';
  return `${h}, ${ano}. `;
}

export function paginas(a: unknown, b: unknown) {
  const x = limpa(a);
  const y = limpa(b);
  if (x && y) return `p. ${x}-${y}`;
  return x ? `p. ${x}` : '';
}

/** "5 mar. 2024" a partir de "2024-03-05" (valor de <input type=date>). */
export function dataAbnt(v: unknown) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(limpa(v));
  return m ? `${+m[3]} ${MESES[+m[2] - 1]} ${m[1]}` : limpa(v);
}

/* ------------------------------------------------------------ referência */

export const TIPOS: Record<TipoObra, string> = {
  livro: 'Livro',
  capitulo: 'Capítulo de livro',
  artigo: 'Artigo de periódico',
  tese: 'Tese, dissertação ou TCC',
  online: 'Documento on-line'
};

/** Campos que faltam para a referência ficar completa (elementos essenciais). */
export function faltando(tipo: TipoObra, o: Obra) {
  const f: string[] = [];
  const tem = (k: string) => limpa(o[k]);
  if (!tem('titulo')) f.push('título');
  if (!tem('ano')) f.push('ano');
  if (tipo === 'livro' || tipo === 'capitulo') {
    if (!tem('local')) f.push('local');
    if (!tem('editora')) f.push('editora');
  }
  if (tipo === 'capitulo') {
    if (!tem('livroTitulo')) f.push('título do livro');
    if (!tem('pagIni')) f.push('páginas do capítulo');
  }
  if (tipo === 'artigo' && !tem('periodico')) f.push('título do periódico');
  if (tipo === 'tese') {
    if (!tem('grau')) f.push('tipo de trabalho');
    if (!tem('instituicao')) f.push('instituição');
  }
  if (tipo === 'online' && !tem('url')) f.push('endereço (URL)');
  if (tem('url') && !tem('acesso')) f.push('data de acesso');
  return f;
}

/** Referência como trechos { t, b }. */
export function referencia(tipo: TipoObra, o: Obra, etAl = true): Trecho[] {
  const R: Trecho[] = [];
  const add = (t: string, b = false) => {
    if (t) R.push({ t, b });
  };
  const aut = autoresRef(o.autores, etAl);
  const ano = limpa(o.ano) || '[s. d.]';
  const entrada = !aut;
  if (aut) add(ponto(aut) + ' ');

  switch (tipo) {
    case 'capitulo': {
      R.push(...titulo(o.titulo, o.subtitulo, false, entrada));
      const orgs = autoresRef(o.orgs, etAl);
      const resp = orgs ? `${orgs} (${o.orgTipo || 'org.'}).` : aut ? ponto(aut) : '';
      add(`In: ${resp} `.replace(/\s+$/, ' '));
      R.push(...titulo(o.livroTitulo, o.livroSub, true, false));
      add(edicao(o.edicao));
      add(imprenta(o.local, o.editora, ano));
      const pg = paginas(o.pagIni, o.pagFim);
      if (pg) add(`${pg}. `);
      break;
    }
    case 'artigo': {
      R.push(...titulo(o.titulo, o.subtitulo, false, entrada));
      add(limpa(o.periodico) || '[periódico]', true);
      const mesAno = [limpa(o.mes), ano].filter(Boolean).join(' ');
      const bits = [
        limpa(o.local),
        limpa(o.volume) && `v. ${limpa(o.volume)}`,
        limpa(o.numero) && `n. ${limpa(o.numero)}`,
        paginas(o.pagIni, o.pagFim) || limpa(o.eloc),
        mesAno
      ].filter(Boolean);
      add(`, ${bits.join(', ')}. `);
      break;
    }
    case 'tese': {
      R.push(...titulo(o.titulo, o.subtitulo, true, entrada));
      add(`${limpa(o.ano) || '[s. d.]'}. `);
      if (limpa(o.folhas)) add(`${limpa(o.folhas).replace(/\s*f\.?$/, '')} f. `);
      const grau = limpa(o.grau) || '[Tipo de trabalho]';
      const inst = [limpa(o.instituicao) || '[instituição]', limpa(o.local)].filter(Boolean).join(', ');
      add(`${grau} – ${inst}, ${limpa(o.defesa) || ano}. `);
      break;
    }
    case 'online': {
      R.push(...titulo(o.titulo, o.subtitulo, true, entrada));
      if (limpa(o.editora) || limpa(o.local)) add(imprenta(o.local, o.editora, ano));
      else add(`${ano}. `);
      break;
    }
    default: {
      // livro
      R.push(...titulo(o.titulo, o.subtitulo, true, entrada));
      add(edicao(o.edicao));
      add(imprenta(o.local, o.editora, ano));
      if (limpa(o.folhas)) add(`${limpa(o.folhas).replace(/\s*p\.?$/, '')} p. `);
      if (limpa(o.serie)) add(`(${limpa(o.serie)}). `);
    }
  }

  const doi = cleanDoi(o.doi ?? '');
  if (doi) add(`DOI: https://doi.org/${doi}. `);
  const url = limpa(o.url);
  if (url && !(doi && url.includes(doi))) {
    add(`Disponível em: ${url}. `);
    if (limpa(o.acesso)) add(`Acesso em: ${dataAbnt(o.acesso)}. `);
  }
  // junta trechos vizinhos com o mesmo estilo e tira o espaço do fim
  const out: Trecho[] = [];
  for (const r of R) {
    const last = out[out.length - 1];
    if (last && !!last.b === !!r.b) last.t += r.t;
    else out.push({ t: r.t, b: !!r.b });
  }
  if (out.length) out[out.length - 1].t = out[out.length - 1].t.replace(/\s+$/, '');
  return out;
}

export const texto = (runs: Trecho[]) => runs.map((r) => r.t).join('');
export const escH = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const html = (runs: Trecho[]) => runs.map((r) => (r.b ? `<b>${escH(r.t)}</b>` : escH(r.t))).join('');

/* --------------------------------------------------------------- chamada */

/**
 * Autoria da chamada: "Silva", "Silva; Souza", "Silva; Souza; Lima", "Silva et al.".
 * Sem autor: primeira palavra do título e [...] (NBR 10520:2023).
 */
export function autoriaCham(o: Obra, etAl = true): string {
  const v = (o.autores ?? []).filter((p) => limpa(p.sobrenome));
  if (!v.length) {
    const w = limpa(o.titulo).split(' ');
    if (!w[0]) return '[s. a.]';
    return w.length > 1 ? `${w[0]} [...]` : w[0];
  }
  if (v.length > 3 && etAl) return `${sobrenomeCham(v[0])} et al.`;
  return v.map(sobrenomeCham).join('; ');
}

/** Forma no texto (narrativa): "Silva", "Silva e Souza", "Silva, Souza e Lima", "Silva et al.". */
export function autoriaNarr(o: Obra, etAl = true): string {
  const v = (o.autores ?? []).filter((p) => limpa(p.sobrenome));
  if (!v.length) return autoriaCham(o, etAl);
  if (v.length > 3 && etAl) return `${sobrenomeCham(v[0])} et al.`;
  const n = v.map(sobrenomeCham);
  return n.length === 1 ? n[0] : `${n.slice(0, -1).join(', ')} e ${n[n.length - 1]}`;
}

/** Ano com a letra de desempate (2020a), [s. d.] sem ano. */
export const anoCham = (o: Obra, letra: string) => (limpa(o.ano) || '[s. d.]') + limpa(letra).toLowerCase();

/**
 * Chamada entre parênteses de uma citação:
 * (Silva, 2020, p. 15, grifo nosso) · (Freire, 1970 apud Silva, 2020, p. 15).
 */
export function chamada(o: Obra, c: Partial<Citacao> = {}, letra = '', etAl = true) {
  const pg = limpa(c.pag);
  const loc = pg ? (/^[pf]\.|^s\./i.test(pg) ? pg : `p. ${pg.replace(/\s*[-–]\s*/, '-')}`) : '';
  const notas = [c.grifo && 'grifo nosso', c.traducao && 'tradução nossa'].filter(Boolean);
  const base = [`${autoriaCham(o, etAl)}, ${anoCham(o, letra)}`, loc, ...notas].filter(Boolean).join(', ');
  const apud = limpa(c.apud);
  return `(${apud ? `${apud} apud ` : ''}${base})`;
}

/** Direta com mais de 3 linhas: estimada pelo tamanho (~90 caracteres por linha em corpo 12). */
export const longa = (t: unknown) => limpa(t).length > 270;

/* ----------------------------------------------------------------- resumo */

export const EXTENSAO: Record<string, { min: number; max: number; rot: string }> = {
  artigo: { min: 100, max: 250, rot: 'artigo de periódico: 100 a 250 palavras' },
  academico: { min: 150, max: 500, rot: 'trabalho acadêmico ou relatório: 150 a 500 palavras' },
  outros: { min: 50, max: 100, rot: 'outros documentos: 50 a 100 palavras' },
  resenha: { min: 0, max: Infinity, rot: 'resenha ou recensão: sem limite de palavras' }
};

export const contaPalavras = (t: unknown) => (limpa(t).match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) ?? []).length;

/** "Palavras-chave: a; b; c." a partir de termos separados por ; ou , ou linha. */
export function palavrasChave(s: unknown) {
  const v = String(s ?? '')
    .split(/[;\n,]+/)
    .map((x) => limpa(x).replace(/\.$/, ''))
    .filter(Boolean);
  return v.length ? `Palavras-chave: ${v.join('; ')}.` : '';
}

/* ---------------------------------------------------------------- BibTeX */

const pessoasBib = (s: string): Pessoa[] => splitAuthors(s ?? '').map((a) => ({ sobrenome: a.last, nome: a.first, ...(a.inst ? { inst: true } : {}) }));

const MES_BIB: Record<string, number> = { jan: 1, feb: 2, fev: 2, mar: 3, apr: 4, abr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, ago: 8, sep: 9, set: 9, oct: 10, out: 10, nov: 11, dec: 12, dez: 12 };

/** Uma entrada BibTeX (tipo e campos já em Unicode, como na Bibliografia) em tipo e campos da ficha. */
export function obraDeBib(type: string, f: Record<string, string>): { tipo: TipoObra; obra: Partial<Obra> } {
  const t = (type || 'misc').toLowerCase();
  const tipo: TipoObra =
    t === 'article' ? 'artigo' : t === 'incollection' || t === 'inbook' ? 'capitulo' : /thesis/.test(t) ? 'tese' : t === 'book' ? 'livro' : f.url ? 'online' : 'livro';
  const [titulo, ...sub] = (f.title ?? '').split(/:\s+/);
  const [pi, pf] = (f.pages ?? '').split(/\s*(?:-+|–|—)\s*/);
  const mes = (f.month ?? '').trim().toLowerCase();
  const mesN = /^\d+$/.test(mes) ? +mes : MES_BIB[mes.slice(0, 3)];
  const obra: Partial<Obra> = {
    autores: pessoasBib(f.author ?? ''),
    titulo: titulo ?? '',
    subtitulo: sub.join(': '),
    edicao: f.edition ?? '',
    local: f.address ?? '',
    editora: f.publisher || f.institution || '',
    ano: f.year || (f.date ?? '').slice(0, 4),
    serie: f.series ?? '',
    doi: f.doi ?? '',
    url: f.url ?? '',
    acesso: f.urldate ?? '',
    periodico: f.journal || f.journaltitle || '',
    volume: f.volume ?? '',
    numero: f.number ?? '',
    mes: mesN >= 1 && mesN <= 12 ? MESES[mesN - 1] : '',
    pagIni: pi ?? '',
    pagFim: pf ?? '',
    eloc: f.eid ?? '',
    instituicao: f.school || f.institution || '',
    grau: f.type || (t === 'mastersthesis' ? 'Dissertação (Mestrado)' : t === 'phdthesis' ? 'Tese (Doutorado)' : '')
  };
  if (tipo === 'capitulo') {
    obra.orgs = pessoasBib(f.editor ?? '');
    const [lt, ...ls] = (f.booktitle || (t === 'inbook' ? f.title : '') || '').split(/:\s+/);
    obra.livroTitulo = lt ?? '';
    obra.livroSub = ls.join(': ');
    if (t === 'inbook') {
      const cap = (f.chapter ?? '').trim();
      obra.titulo = cap && !/^\d+$/.test(cap) ? cap : '';
      obra.subtitulo = '';
    }
  }
  return { tipo, obra };
}
