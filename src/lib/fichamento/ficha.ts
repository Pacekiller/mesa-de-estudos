import * as R from './regras.ts';
import type { Citacao, Obra, TipoObra, Trecho } from './regras.ts';

/**
 * A ficha montada a partir dos dados, como lista de blocos. O widget desenha os blocos na aba
 * "Ficha" e na cópia para o PDF; "Copiar ficha" e "Copiar como…" usam o HTML e o texto.
 *
 * Bloco: { k: 'h', t }                     título de seção
 *        { k: 'p', runs, recuo?, menor? }  parágrafo (runs = trechos com negrito)
 *        { k: 'kv', r, t }                 rótulo: valor
 */
export type Bloco = { k: 'h'; t: string } | { k: 'kv'; r: string; t: string } | { k: 'p'; runs: Trecho[]; recuo?: boolean; menor?: boolean };

export const TIPOS_FICHA: Record<string, string> = {
  bibliografico: 'Bibliográfico (geral)',
  citacoes: 'De citações',
  resumo: 'De resumo',
  comentario: 'De comentário (analítico)'
};

export interface Ficha {
  v: 1;
  aba: string;
  tipo: TipoObra;
  etAl: boolean;
  letra: string;
  obra: Obra;
  resumo: { ext: string; texto: string; chaves: string };
  citacoes: Citacao[];
  analise: { tipoFicha: string; assunto: string; ideias: string; critica: string; conexoes: string; local: string; data: string; autor: string };
  mostrar: { resumo: boolean; citacoes: boolean; analise: boolean };
}

/** Dados de um widget novo. */
export function novo(): Ficha {
  return {
    v: 1,
    aba: 'obra',
    tipo: 'livro',
    etAl: true,
    letra: '',
    obra: { autores: [{ sobrenome: '', nome: '' }], orgs: [], orgTipo: 'org.' },
    resumo: { ext: 'artigo', texto: '', chaves: '' },
    citacoes: [],
    analise: { tipoFicha: 'bibliografico', assunto: '', ideias: '', critica: '', conexoes: '', local: '', data: '', autor: '' },
    mostrar: { resumo: true, citacoes: true, analise: true }
  };
}

/** Completa dados parciais (ou vindos da extensão Fichamento ABNT 1.0) com os campos atuais. */
export function normaliza(d: any): Ficha {
  const n = novo();
  const x = d && typeof d === 'object' ? d : {};
  return {
    ...n,
    ...x,
    obra: { ...n.obra, ...(x.obra ?? {}) },
    resumo: { ...n.resumo, ...(x.resumo ?? {}) },
    analise: { ...n.analise, ...(x.analise ?? {}) },
    mostrar: { ...n.mostrar, ...(x.mostrar ?? {}) },
    citacoes: Array.isArray(x.citacoes) ? x.citacoes : []
  };
}

export const novaCitacao = (): Citacao => ({ tipo: 'direta', texto: '', pag: '', forma: 'auto', apud: '', grifo: false, traducao: false, comentario: '' });

export function isLonga(c: Citacao) {
  return c.tipo === 'direta' && (c.forma === 'longa' || (c.forma !== 'curta' && R.longa(c.texto)));
}

/** Texto da citação sem a chamada: aspas da ficha na direta curta, ponto final depois da chamada. */
export function corpoCitacao(c: Citacao) {
  let t = String(c.texto ?? '').trim();
  if (c.tipo === 'direta') t = t.replace(/^["“]\s*/, '').replace(/\s*["”]$/, '');
  t = t.replace(/(?<!\.\.)\.\s*$/, '');
  return isLonga(c) ? t : c.tipo === 'direta' ? `“${t}”` : t;
}

const par = (t: string): Bloco => ({ k: 'p', runs: [{ t, b: false }] });

export function blocos(d: Ficha): Bloco[] {
  const o = d.obra;
  const an = d.analise;
  const B: Bloco[] = [];
  if (an.assunto?.trim()) B.push({ k: 'kv', r: 'Assunto', t: an.assunto.trim() });
  B.push({ k: 'kv', r: 'Tipo de fichamento', t: TIPOS_FICHA[an.tipoFicha] ?? TIPOS_FICHA.bibliografico });

  B.push({ k: 'h', t: 'Referência (ABNT NBR 6023:2025)' });
  B.push({ k: 'p', runs: R.referencia(d.tipo, o, d.etAl) });
  B.push({ k: 'kv', r: 'Chamada', t: `${R.chamada(o, {}, d.letra, d.etAl)} ou ${R.autoriaNarr(o, d.etAl)} (${R.anoCham(o, d.letra)})` });

  if (d.mostrar.resumo && (d.resumo.texto.trim() || d.resumo.chaves.trim())) {
    B.push({ k: 'h', t: 'Resumo (ABNT NBR 6028:2021)' });
    for (const p of d.resumo.texto.split(/\n+/).map((s) => s.trim()).filter(Boolean)) B.push(par(p));
    const kw = R.palavrasChave(d.resumo.chaves);
    if (kw) B.push({ k: 'p', runs: [{ t: 'Palavras-chave:', b: true }, { t: kw.slice('Palavras-chave:'.length), b: false }] });
  }

  if (d.mostrar.citacoes && d.citacoes.some((c) => c.texto?.trim())) {
    B.push({ k: 'h', t: 'Citações (ABNT NBR 10520:2023)' });
    for (const c of d.citacoes) {
      if (!c.texto?.trim()) continue;
      const linha = `${corpoCitacao(c)} ${R.chamada(o, c, d.letra, d.etAl)}.`;
      B.push(isLonga(c) ? { k: 'p', runs: [{ t: linha, b: false }], recuo: true, menor: true } : par(linha));
      if (c.comentario?.trim()) B.push({ k: 'p', runs: [{ t: 'Comentário: ', b: true }, { t: c.comentario.trim(), b: false }], recuo: true });
    }
  }

  if (d.mostrar.analise) {
    const sec = [
      ['Ideias principais', an.ideias],
      ['Comentário crítico', an.critica],
      ['Conexões com outros textos', an.conexoes]
    ].filter(([, v]) => v?.trim());
    if (sec.length) {
      B.push({ k: 'h', t: 'Análise' });
      for (const [r, v] of sec) {
        B.push({ k: 'p', runs: [{ t: r, b: true }] });
        for (const p of v.split(/\n+/).map((s) => s.trim()).filter(Boolean)) B.push(par(p));
      }
    }
  }
  const rod = [
    an.local?.trim() ? ['Localização da obra', an.local.trim()] : null,
    an.data ? ['Data do fichamento', R.dataAbnt(an.data)] : null,
    an.autor?.trim() ? ['Fichado por', an.autor.trim()] : null
  ].filter((x): x is string[] => !!x);
  if (rod.length) {
    B.push({ k: 'h', t: 'Registro' });
    for (const [r, t] of rod) B.push({ k: 'kv', r, t });
  }
  return B;
}

/** HTML da ficha (para colar no editor de texto e para "Copiar como…"). */
export function fichaHtml(B: Bloco[]) {
  return B.map((b) =>
    b.k === 'h'
      ? `<h3>${R.escH(b.t)}</h3>`
      : b.k === 'kv'
        ? `<p><strong>${R.escH(b.r)}:</strong> ${R.escH(b.t)}</p>`
        : b.recuo
          ? `<blockquote><p>${b.runs.map((r) => (r.b ? `<strong>${R.escH(r.t)}</strong>` : R.escH(r.t))).join('')}</p></blockquote>`
          : `<p>${b.runs.map((r) => (r.b ? `<strong>${R.escH(r.t)}</strong>` : R.escH(r.t))).join('')}</p>`
  ).join('');
}

/** A ficha em texto simples. */
export function fichaTexto(B: Bloco[]) {
  return B.map((b) => (b.k === 'h' ? `\n${b.t.toUpperCase()}` : b.k === 'kv' ? `${b.r}: ${b.t}` : (b.recuo ? '    ' : '') + R.texto(b.runs)))
    .join('\n')
    .trim();
}
