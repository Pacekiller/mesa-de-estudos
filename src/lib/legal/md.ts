/**
 * Markdown simples dos textos legais (privacidade.md e termos.md), sem dependências do
 * Svelte: usado pelo diálogo do app (legal.svelte.ts) e pelo build, que gera as páginas
 * estáticas /privacidade/, /termos/ e /sobre/ (vite.config.ts) para o Google e para divulgar.
 */

/** Troca {{VERSAO}} e {{DATA}} pelos valores de versao.ts. */
export const fillLegal = (md: string, version: string, date: string) => md.replaceAll('{{VERSAO}}', version).replaceAll('{{DATA}}', date);

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Negrito e os trechos a preencher ([EM MAIÚSCULAS]), já com o texto escapado. */
export function inline(s: string): string {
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

export interface PageLink {
  href: string;
  label: string;
}

/**
 * Página HTML completa e estática (sem JavaScript), com o mesmo visual simples em claro e
 * escuro. `body` já vem em HTML (de mdToHtml ou montado aqui); `title` é escapado.
 */
export function staticPage(title: string, body: string, links: PageLink[]): string {
  const nav = links.map((l) => `<a href="${esc(l.href)}">${esc(l.label)}</a>`).join(' · ');
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)} · Mesa de Estudos</title>
<link rel="icon" href="/favicon.svg" />
<style>
  :root { color-scheme: light dark; --ink: #1d1d1f; --bg: #fbfaf7; --line: #ddd8cc; --warn: #b4531a; }
  @media (prefers-color-scheme: dark) { :root { --ink: #ecebe6; --bg: #1b1c1e; --line: #3a3b3e; --warn: #f0a36b; } }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.6 system-ui, sans-serif; }
  main { max-width: 46rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
  nav { font-size: 14px; border-bottom: 1px solid var(--line); padding-bottom: .75rem; margin-bottom: 1.5rem; }
  a { color: inherit; }
  table { border-collapse: collapse; width: 100%; font-size: 14px; }
  th, td { border: 1px solid var(--line); padding: 6px 8px; text-align: left; vertical-align: top; }
  .lg-table { overflow-x: auto; }
  .lg-fill { background: var(--warn); color: var(--bg); border-radius: 3px; padding: 0 3px; }
</style>
</head>
<body>
<main>
<nav>${nav}</nav>
${body}
</main>
</body>
</html>
`;
}
