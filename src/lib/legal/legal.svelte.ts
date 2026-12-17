import privacidade from './privacidade.md?raw';
import termos from './termos.md?raw';
import { LEGAL_DATE, LEGAL_VERSION } from './versao';

/**
 * Política de Privacidade e Termos de Uso (textos em privacidade.md e termos.md).
 * Abrem num diálogo (LegalDialog.svelte), com ou sem login, e pelos endereços
 * /#privacidade e /#termos (o link público pedido pelo Google e para divulgar).
 */
export type LegalDoc = 'privacidade' | 'termos';

export const legalUi = $state({ doc: '' as '' | LegalDoc });

export const LEGAL_TITLE: Record<LegalDoc, string> = { privacidade: 'Política de Privacidade', termos: 'Termos de Uso' };

const SOURCE: Record<LegalDoc, string> = { privacidade, termos };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Negrito e os trechos a preencher ([EM MAIÚSCULAS]), já com o texto escapado. */
function inline(s: string): string {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\[([A-ZÀ-Ý0-9][^\]]*)\]/g, '<mark class="lg-fill">[$1]</mark>');
}

/** Markdown simples dos textos legais: títulos, parágrafos, listas, tabelas e negrito. */
export function mdToHtml(md: string): string {
  const out: string[] = [];
  const lines = md.replace(/\r/g, '').split('\n');
  let list = false;
  let table: string[][] | null = null;
  const flush = () => {
    if (list) out.push('</ul>');
    list = false;
    if (table) {
      const [head, , ...rows] = table;
      out.push('<div class="lg-table"><table><thead><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>');
    }
    table = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) { flush(); const n = h[1].length + 1; out.push(`<h${n}>${inline(h[2])}</h${n}>`); continue; }
    if (line.startsWith('|')) {
      if (list) { out.push('</ul>'); list = false; }
      (table ??= []).push(line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      continue;
    }
    if (line.startsWith('- ')) {
      if (table) flush();
      if (!list) { out.push('<ul>'); list = true; }
      out.push(`<li>${inline(line.slice(2))}</li>`);
      continue;
    }
    flush();
    out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('\n');
}

export function legalHtml(doc: LegalDoc): string {
  return mdToHtml(SOURCE[doc].replaceAll('{{VERSAO}}', LEGAL_VERSION).replaceAll('{{DATA}}', LEGAL_DATE));
}

/** Abre o documento pedido no endereço (/#privacidade, /#termos). */
export function legalFromHash() {
  const h = typeof location !== 'undefined' ? location.hash.replace(/^#\/?/, '') : '';
  if (h === 'privacidade' || h === 'termos') legalUi.doc = h;
}
