/**
 * Conversões do texto rico da mesa.
 *
 * O conteúdo rico é guardado como HTML (o mesmo que o editor produz). Este módulo:
 * - limpa HTML vindo de fora ou de versões antigas (sanitize);
 * - converte HTML em texto com marcações do WhatsApp ou do Markdown (htmlToText);
 * - converte texto com marcações em HTML (textToHtml), usado ao colar.
 *
 * Não depende do editor: funciona com o DOMParser do navegador.
 */

export type Dialect = 'whatsapp' | 'markdown';

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const parse = (html: string) => new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html').body;

/* ------------------------------------------------------------------ limpeza */

/** Elementos aceitos e os atributos que cada um pode ter. */
const ALLOWED: Record<string, string[]> = {
  p: ['data-indent'], h1: ['data-indent'], h2: ['data-indent'], h3: ['data-indent'],
  br: [], strong: [], b: [], em: [], i: [], u: [], s: [], del: [], strike: [], mark: [],
  code: [], pre: [], blockquote: [], hr: [], span: ['style', 'data-mention', 'data-line', 'data-ref', 'data-type', 'data-latex'],
  ul: ['data-marker', 'data-type'], ol: ['type', 'start', 'data-delim'],
  li: ['data-type', 'data-checked'], label: [], input: ['type', 'checked'], div: ['data-type', 'data-latex'],
  img: ['data-file', 'width', 'alt']
};
/** Removidos com o conteúdo. Os demais elementos desconhecidos só perdem a marcação. */
const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript', 'video', 'audio', 'link', 'meta', 'form', 'button', 'select', 'textarea', 'head', 'title']);
const STYLE_OK = new Set(['font-family', 'font-size', 'color', 'background-color']);

function cleanStyle(v: string): string {
  return v
    .split(';')
    .map((d) => d.split(':'))
    .filter(([k, val]) => k && val && STYLE_OK.has(k.trim().toLowerCase()) && !/url\(|expression|javascript:/i.test(val))
    .map(([k, val]) => `${k.trim().toLowerCase()}: ${val.trim()}`)
    .join('; ');
}

function cleanNode(el: Element) {
  for (const child of [...el.children]) {
    const tag = child.tagName.toLowerCase();
    if (DROP.has(tag)) {
      child.remove();
      continue;
    }
    // Só imagens da própria mesa (pela chave); nunca endereços de fora.
    if (tag === 'img' && !/^[a-z0-9]{6,40}$/.test(child.getAttribute('data-file') || '')) {
      child.remove();
      continue;
    }
    // Fórmula (KaTeX): só o código fica; o desenho é refeito ao mostrar.
    if (isMath(child)) {
      const latex = (child.getAttribute('data-latex') || '').slice(0, 2000);
      for (const a of [...child.attributes]) child.removeAttribute(a.name);
      child.setAttribute('data-type', tag === 'div' ? 'block-math' : 'inline-math');
      child.setAttribute('data-latex', latex);
      child.replaceChildren();
      continue;
    }
    cleanNode(child);
    const keep = ALLOWED[tag];
    if (!keep) {
      child.replaceWith(...child.childNodes);
      continue;
    }
    for (const a of [...child.attributes]) {
      const name = a.name.toLowerCase();
      if (!keep.includes(name)) child.removeAttribute(a.name);
      else if (name === 'style') {
        const s = cleanStyle(a.value);
        if (s) child.setAttribute('style', s);
        else child.removeAttribute('style');
      } else if (tag === 'input' && name === 'type' && a.value !== 'checkbox') child.remove();
    }
    if (tag === 'input') child.setAttribute('disabled', '');
  }
  // comentários
  for (const n of [...el.childNodes]) if (n.nodeType === 8) n.remove();
}

/** Fórmula guardada (span na linha, div em bloco), com o código em data-latex. */
function isMath(el: Element): boolean {
  const t = el.getAttribute('data-type');
  return el.hasAttribute('data-latex') && ((el.tagName === 'SPAN' && t === 'inline-math') || (el.tagName === 'DIV' && t === 'block-math'));
}

/** HTML seguro para mostrar com {@html}: só formatação de texto, sem scripts, links ou eventos. */
export function sanitize(html: string): string {
  const body = parse(html);
  cleanNode(body);
  return body.innerHTML;
}

/** Texto puro (linhas) em HTML: cada linha vira um parágrafo. */
/**
 * Menções em código (@[w:…], @[r:…]) dentro de HTML viram os nós de menção do editor rico.
 * Usado ao converter texto simples antigo (cards, notas) para texto rico.
 */
export function tokensToSpans(html: string): string {
  return html.replace(/@\[(w|r):([a-z0-9]{6,40})(?::(\d{1,6}))?\]/g, (_m, k: string, key: string, line?: string) =>
    k === 'r' ? `<span data-ref="${key}">ref</span>` : `<span data-mention="${key}"${line ? ` data-line="${line}"` : ''}>@widget</span>`
  );
}

export function plainToHtml(text: string): string {
  if (!text) return '';
  return text
    .split(/\r?\n/)
    .map((l) => `<p>${esc(l)}</p>`)
    .join('');
}

/* ----------------------------------------------------- HTML → texto marcado */

type Out = Dialect | 'plain';

/** Envolve com a marca, deixando os espaços das pontas do lado de fora (*a* e não *a *). */
function wrap(mark: string, s: string, close = mark): string {
  const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  return m[2] ? `${m[1]}${mark}${m[2]}${close}${m[3]}` : s;
}

function inline(node: Node, out: Out): string {
  if (node.nodeType === 3) {
    const t = (node.textContent ?? '').replace(/\u00a0/g, ' ');
    return out === 'markdown' ? t.replace(/([\\*_~`])/g, '\\$1').replace(/==/g, '\\=\\=') : t;
  }
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') return '\n';
  if (tag === 'img') return '[imagem]';
  if (isMath(el)) {
    const latex = el.getAttribute('data-latex') ?? '';
    return el.tagName === 'DIV' ? `$$${latex}$$` : `$${latex}$`;
  }
  if (tag === 'input' || tag === 'label') return '';
  const inner = [...el.childNodes].map((c) => inline(c, out)).join('');
  if (out === 'plain') return inner;
  const wa = out === 'whatsapp';
  switch (tag) {
    case 'strong': case 'b': return wrap(wa ? '*' : '**', inner);
    case 'em': case 'i': return wrap(wa ? '_' : '*', inner);
    case 's': case 'del': case 'strike': return wrap(wa ? '~' : '~~', inner);
    case 'code': return wrap('`', el.textContent ?? '');
    case 'u': return wa ? inner : wrap('<u>', inner, '</u>');
    case 'mark': return wa ? inner : wrap('==', inner);
    default: return inner;
  }
}

const letter = (n: number) => {
  let s = '';
  for (n = Math.max(1, n); n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s;
  return s;
};

interface Ctx {
  out: Out;
  /** Recuo (em espaços) dos blocos dentro de listas. */
  pad: string;
}

/** Converte um bloco em linhas. Blocos de texto viram uma ou mais linhas; listas, várias. */
function block(el: Element, ctx: Ctx): string[] {
  const tag = el.tagName.toLowerCase();
  const { out, pad } = ctx;
  const md = out === 'markdown';
  const text = () => [...el.childNodes].map((c) => inline(c, out)).join('');
  const lines = (s: string, first = '', rest = first) =>
    s.split('\n').map((l, i) => pad + (i ? rest : first) + l);

  switch (tag) {
    case 'p':
    case 'div': {
      if (isMath(el)) return lines(`$$${el.getAttribute('data-latex') ?? ''}$$`);
      if (tag === 'div' && [...el.children].some((c) => isBlock(c))) return blocks(el, ctx);
      const ind = Math.min(8, parseInt(el.getAttribute('data-indent') || '0') || 0);
      const lead = out === 'plain' ? '\t'.repeat(ind) : '\u00a0'.repeat(ind * 4);
      return lines(text(), lead);
    }
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
      const t = text();
      if (md) return lines(t, '#'.repeat(+tag[1]) + ' ');
      return lines(out === 'whatsapp' ? wrap('*', t.replace(/\*/g, '')) : t);
    }
    case 'blockquote': {
      const inner = blocks(el, { out, pad: '' });
      return inner.map((l) => pad + (out === 'plain' ? '' : '> ') + l);
    }
    case 'pre': {
      const code = el.textContent ?? '';
      if (out === 'plain') return lines(code);
      return md ? [pad + '```', ...lines(code), pad + '```'] : lines('```' + code + '```');
    }
    case 'hr':
      return [pad + (out === 'plain' ? '———' : '---')];
    case 'img':
      return [pad + '[imagem]'];
    case 'ul':
    case 'ol':
      return list(el, ctx);
    default:
      return lines(text());
  }
}

function isBlock(el: Element) {
  return /^(p|div|h[1-6]|ul|ol|pre|blockquote|hr|img)$/i.test(el.tagName);
}

function list(el: Element, ctx: Ctx): string[] {
  const { out, pad } = ctx;
  const tag = el.tagName.toLowerCase();
  const task = el.getAttribute('data-type') === 'taskList';
  const dash = el.getAttribute('data-marker') === 'dash';
  const alpha = (el.getAttribute('type') || '1').toLowerCase() === 'a';
  const delim = el.getAttribute('data-delim') === ')' ? ')' : '.';
  let n = parseInt(el.getAttribute('start') || '1') || 1;
  const res: string[] = [];
  for (const li of [...el.children].filter((c) => c.tagName === 'LI')) {
    let marker: string;
    if (task || li.getAttribute('data-type') === 'taskItem') {
      const on = li.getAttribute('data-checked') === 'true';
      marker = out === 'whatsapp' ? (on ? '☑ ' : '☐ ') : out === 'plain' ? (on ? '[x] ' : '[ ] ') : on ? '- [x] ' : '- [ ] ';
    } else if (tag === 'ol') {
      marker = (alpha ? letter(n) : String(n)) + (alpha ? ')' : delim) + ' ';
      n++;
    } else marker = out === 'whatsapp' ? (dash ? '- ' : '• ') : out === 'plain' ? (dash ? '- ' : '• ') : dash ? '- ' : '* ';
    const indent = ' '.repeat(marker.length);
    // O primeiro bloco de texto fica na linha do marcador; os seguintes (e sublistas) recuados.
    const kids = [...li.childNodes].filter((c) => c.nodeType === 1 || (c.textContent ?? '').trim());
    let first = true;
    let inlineBuf = '';
    const flushInline = () => {
      if (!inlineBuf) return;
      push(inlineBuf.split('\n'));
      inlineBuf = '';
    };
    const push = (ls: string[]) => {
      ls.forEach((l) => {
        res.push(first ? pad + marker + l : pad + indent + l);
        first = false;
      });
    };
    for (const k of kids) {
      if (k.nodeType === 1 && (k as Element).tagName === 'LABEL') continue;
      if (k.nodeType === 1 && isBlock(k as Element)) {
        flushInline();
        const sub = block(k as Element, { out, pad: '' });
        if (/^(UL|OL)$/.test((k as Element).tagName)) {
          if (first) push(['']);
          sub.forEach((l) => res.push(pad + indent + l));
        } else push(sub);
      } else inlineBuf += inline(k, out);
    }
    flushInline();
    if (first) push(['']);
  }
  return res;
}

function blocks(root: Element, ctx: Ctx): string[] {
  const res: string[] = [];
  let buf = '';
  const flush = () => {
    if (buf.trim()) res.push(...buf.split('\n').map((l) => ctx.pad + l));
    buf = '';
  };
  const md = ctx.out === 'markdown';
  let prevList = false;
  for (const n of [...root.childNodes]) {
    if (n.nodeType === 1 && isBlock(n as Element)) {
      flush();
      const el = n as Element;
      const isList = /^(UL|OL)$/.test(el.tagName);
      // Markdown separa parágrafos com uma linha em branco; listas seguidas também.
      if (md && res.length && !(isList && prevList)) res.push('');
      const ls = block(el, ctx);
      if (md && el.tagName === 'P' && !ls.join('').trim()) {
        if (res.length && res[res.length - 1] === '') res.pop();
        continue;
      }
      res.push(...ls);
      prevList = isList;
    } else buf += inline(n, ctx.out);
  }
  flush();
  return res;
}

/** HTML do editor em texto com as marcações do WhatsApp, do Markdown ou sem marcações. */
export function htmlToText(html: string, out: Out = 'plain'): string {
  const body = parse(html);
  return blocks(body, { out, pad: '' })
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* ----------------------------------------------------- texto marcado → HTML */

/** Indica se o texto tem alguma marcação que vale converter ao colar. */
export function hasMarkup(text: string): boolean {
  return (
    /^[ \t\u00a0]*([-*+•]\s|\d+[.)]\s|[a-z]\)\s|\[[ xX]\]\s|[☐☑]\s?|#{1,6}\s|>\s?|```)/m.test(text) ||
    /(^|[\s(])([*_~])\S([^\n]*?\S)?\2(?=$|[\s.,;:!?)])/m.test(text) ||
    /\*\*\S|~~\S|==\S|`[^`\n]+`|__\S/.test(text) ||
    /\$\$[^$\n]+\$\$|(^|[^\p{L}\p{N}$\\])\$\S([^$\n]*?\S)?\$(?![\p{L}\p{N}$])/u.test(text)
  );
}

/** Adivinha o dialeto. Na dúvida, WhatsApp (onde *assim* é negrito). */
export function detect(text: string): Dialect {
  let md = 0;
  let wa = 0;
  if (/^#{1,6}\s/m.test(text)) md += 2;
  if (/\*\*\S|__\S/.test(text)) md += 2;
  if (/~~\S/.test(text)) md += 2;
  if (/==\S[^=\n]*==/.test(text)) md += 1;
  if (/^\s*[-*+]\s+\[[ xX]\]\s/m.test(text)) md += 2;
  if (/^```\s*\w*\s*$/m.test(text)) md += 1;
  if (/\[[^\]\n]+\]\([^)\s]+\)/.test(text)) md += 1;
  if (/<u>[^<]+<\/u>/.test(text)) md += 1;
  if (/(^|[\s(])\*[^*\s]([^*\n]*[^*\s])?\*(?=$|[\s.,;:!?)])/m.test(text) && !/\*\*/.test(text)) wa += 2;
  if (/(^|[\s(])~[^~\s]([^~\n]*[^~\s])?~(?=$|[\s.,;:!?)])/m.test(text) && !/~~/.test(text)) wa += 2;
  if (/^\s*[☐☑]/m.test(text)) wa += 2;
  if (/^\s*•\s/m.test(text)) wa += 1;
  return md > wa ? 'markdown' : 'whatsapp';
}

/** Marcações dentro de uma linha. Recebe texto puro e devolve HTML. */
export function inlineToHtml(src: string, d: Dialect): string {
  const keep: string[] = [];
  const hold = (html: string) => `\u0001${keep.push(html) - 1}\u0002`;
  let s = src;
  // Escapes do Markdown (\* fica como asterisco literal).
  if (d === 'markdown') s = s.replace(/\\([\\*_~`=#>\-[\]()])/g, (_, c) => hold(esc(c)));
  // Código primeiro: nada dentro dele é formatado.
  s = s.replace(/```([^`\n]+?)```/g, (_, c) => hold(`<code>${esc(c)}</code>`));
  s = s.replace(/`([^`\n]+?)`/g, (_, c) => hold(`<code>${esc(c)}</code>`));
  // Fórmulas: $$…$$ e $…$ (o $ de abertura não vem depois de letra ou número, como em R$10).
  s = s.replace(/\$\$([^$\n]+?)\$\$/g, (_, c) => hold(`<span data-type="inline-math" data-latex="${esc(c.trim())}"></span>`));
  s = s.replace(/(^|[^\p{L}\p{N}$\\])\$(\S(?:[^$\n]*?\S)?)\$(?![\p{L}\p{N}$])/gu, (_, pre, c) => pre + hold(`<span data-type="inline-math" data-latex="${esc(c)}"></span>`));
  if (d === 'markdown') s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_, t, u) => `${t} (${u})`);
  s = esc(s);
  const B = '(^|[^\\w])';
  const E = '(?![\\w])';
  if (d === 'markdown') {
    s = s.replace(/&lt;u&gt;([\s\S]+?)&lt;\/u&gt;/g, '<u>$1</u>');
    s = s.replace(/\*\*(\S(?:[\s\S]*?\S)?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(new RegExp(B + '__(\\S(?:[\\s\\S]*?\\S)?)__' + E, 'g'), '$1<strong>$2</strong>');
    s = s.replace(/~~(\S(?:[\s\S]*?\S)?)~~/g, '<s>$1</s>');
    s = s.replace(/==(\S(?:[\s\S]*?\S)?)==/g, '<mark>$1</mark>');
    s = s.replace(new RegExp(B + '\\*(\\S(?:[^*]*?\\S)?)\\*' + E, 'g'), '$1<em>$2</em>');
    s = s.replace(new RegExp(B + '_(\\S(?:[^_]*?\\S)?)_' + E, 'g'), '$1<em>$2</em>');
  } else {
    s = s.replace(new RegExp(B + '\\*(\\S(?:[^*\\n]*?\\S)?)\\*' + E, 'g'), '$1<strong>$2</strong>');
    s = s.replace(new RegExp(B + '_(\\S(?:[^_\\n]*?\\S)?)_' + E, 'g'), '$1<em>$2</em>');
    s = s.replace(new RegExp(B + '~(\\S(?:[^~\\n]*?\\S)?)~' + E, 'g'), '$1<s>$2</s>');
  }
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u0001(\d+)\u0002/g, (_, i) => keep[+i]);
}

type Kind = 'bullet' | 'dash' | 'ordered' | 'alpha' | 'task';
interface Item { html: string; checked: boolean; children: List[] }
interface List { kind: Kind; col: number; start: number; delim: string; items: Item[] }

const LIST_RE = {
  task: /^(?:[-*+]\s+)?\[([ xX])\]\s+(.*)$/,
  taskWa: /^([☐☑✅✔])\s*(.*)$/,
  bullet: /^([-*+•])\s+(.*)$/,
  ordered: /^(\d{1,4})([.)])\s+(.*)$/,
  alpha: /^([a-z])\)\s+(.*)$/
};

function listLine(line: string): { col: number; kind: Kind; text: string; start: number; delim: string; checked: boolean } | null {
  const m = line.match(/^([ \t\u00a0]*)(.*)$/)!;
  const col = [...m[1]].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);
  const rest = m[2];
  let r: RegExpMatchArray | null;
  if ((r = rest.match(LIST_RE.task))) return { col, kind: 'task', text: r[2], start: 1, delim: '.', checked: r[1] !== ' ' };
  if ((r = rest.match(LIST_RE.taskWa))) return { col, kind: 'task', text: r[2], start: 1, delim: '.', checked: r[1] !== '☐' };
  if ((r = rest.match(LIST_RE.bullet))) return { col, kind: r[1] === '-' ? 'dash' : 'bullet', text: r[2], start: 1, delim: '.', checked: false };
  if ((r = rest.match(LIST_RE.ordered))) return { col, kind: 'ordered', text: r[3], start: +r[1], delim: r[2], checked: false };
  if ((r = rest.match(LIST_RE.alpha))) return { col, kind: 'alpha', text: r[2], start: r[1].charCodeAt(0) - 96, delim: ')', checked: false };
  return null;
}

function listHtml(l: List): string {
  const items = l.items
    .map((it) => {
      const kids = it.children.map(listHtml).join('');
      return l.kind === 'task'
        ? `<li data-type="taskItem" data-checked="${it.checked}"><p>${it.html}</p>${kids}</li>`
        : `<li><p>${it.html}</p>${kids}</li>`;
    })
    .join('');
  switch (l.kind) {
    case 'task': return `<ul data-type="taskList">${items}</ul>`;
    case 'dash': return `<ul data-marker="dash">${items}</ul>`;
    case 'bullet': return `<ul>${items}</ul>`;
    case 'alpha': return `<ol type="a"${l.start > 1 ? ` start="${l.start}"` : ''} data-delim=")">${items}</ol>`;
    default: return `<ol${l.start > 1 ? ` start="${l.start}"` : ''}${l.delim === ')' ? ' data-delim=")"' : ''}>${items}</ol>`;
  }
}

/**
 * Texto com marcações (WhatsApp ou Markdown) em HTML do editor.
 * Cada linha vira um parágrafo; linhas de lista viram listas (com subníveis pelo recuo).
 */
export function textToHtml(text: string, dialect: Dialect = detect(text)): string {
  const md = dialect === 'markdown';
  const src = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let roots: List[] = [];
  let stack: List[] = [];

  const closeLists = () => {
    out.push(...roots.map(listHtml));
    roots = [];
    stack = [];
  };

  for (let i = 0; i < src.length; i++) {
    const line = src[i];

    // Bloco de código com cerca (```), em linhas próprias.
    if (/^\s*```[\w-]*\s*$/.test(line)) {
      const body: string[] = [];
      let j = i + 1;
      while (j < src.length && !/^\s*```\s*$/.test(src[j])) body.push(src[j++]);
      if (j < src.length) {
        closeLists();
        out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
        i = j;
        continue;
      }
    }
    // WhatsApp: ```bloco que começa numa linha e termina em outra```
    if (!md && /^```/.test(line) && !/```.*```/.test(line)) {
      const body = [line.slice(3)];
      let j = i + 1;
      while (j < src.length && !/```\s*$/.test(src[j])) body.push(src[j++]);
      if (j < src.length) {
        body.push(src[j].replace(/```\s*$/, ''));
        closeLists();
        out.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
        i = j;
        continue;
      }
    }

    const li = listLine(line);
    if (li) {
      const item: Item = { html: inlineToHtml(li.text, dialect), checked: li.checked, children: [] };
      while (stack.length && stack[stack.length - 1].col > li.col) stack.pop();
      let top = stack[stack.length - 1];
      if (top && top.col === li.col && top.kind !== li.kind) {
        stack.pop();
        top = stack[stack.length - 1];
        const fresh: List = { kind: li.kind, col: li.col, start: li.start, delim: li.delim, items: [item] };
        if (top) top.items[top.items.length - 1].children.push(fresh);
        else roots.push(fresh);
        stack.push(fresh);
      } else if (top && top.col === li.col) {
        top.items.push(item);
      } else {
        const fresh: List = { kind: li.kind, col: li.col, start: li.start, delim: li.delim, items: [item] };
        if (top) top.items[top.items.length - 1].children.push(fresh);
        else roots.push(fresh);
        stack.push(fresh);
      }
      continue;
    }

    // Linha recuada logo depois de um item: continua o mesmo item.
    if (stack.length && /^[ \t\u00a0]{2,}\S/.test(line)) {
      const top = stack[stack.length - 1];
      const it = top.items[top.items.length - 1];
      it.html += '<br>' + inlineToHtml(line.trim(), dialect);
      continue;
    }

    closeLists();
    if (md && !line.trim()) continue; // no Markdown, a linha em branco só separa parágrafos

    let r: RegExpMatchArray | null;
    if ((r = line.match(/^\s*\$\$([^$]+)\$\$\s*$/))) {
      out.push(`<div data-type="block-math" data-latex="${esc(r[1].trim())}"></div>`);
    } else if (md && (r = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      const n = Math.min(3, r[1].length);
      out.push(`<h${n}>${inlineToHtml(r[2], dialect)}</h${n}>`);
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line) && md) {
      out.push('<hr>');
    } else if ((r = line.match(/^>\s?(.*)$/))) {
      const q = [r[1]];
      while (i + 1 < src.length && /^>/.test(src[i + 1])) q.push(src[++i].replace(/^>\s?/, ''));
      out.push(`<blockquote>${q.map((l) => `<p>${inlineToHtml(l, dialect)}</p>`).join('')}</blockquote>`);
    } else {
      const m = line.match(/^([\t\u00a0]*|(?:\u00a0{4})*)(.*)$/)!;
      const lead = [...m[1]].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0);
      const ind = Math.min(8, Math.floor(lead / 4));
      out.push(`<p${ind ? ` data-indent="${ind}"` : ''}>${inlineToHtml(m[2].replace(/ {2}$/, ''), dialect)}</p>`);
    }
  }
  closeLists();
  return out.join('');
}

/* --------------------------------------------------- conteúdo do editor antigo */

const OLD_SIZES: Record<string, string> = { '1': '10px', '2': '13px', '3': '17px', '4': '19px', '5': '21px', '6': '25px', '7': '32px' };

/**
 * Converte o HTML do editor nativo (execCommand) usado até a fase 1 para o formato do
 * editor novo: <font> vira estilo, fundo amarelo vira marca-texto, <div> vira parágrafo
 * e texto solto ganha parágrafo.
 */
export function legacyToHtml(old: string): string {
  if (!old || !old.trim()) return '';
  const body = parse(old);
  body.querySelectorAll('font').forEach((f) => {
    const sp = body.ownerDocument.createElement('span');
    const st: string[] = [];
    const face = f.getAttribute('face');
    const size = f.getAttribute('size');
    const color = f.getAttribute('color');
    if (face) st.push(`font-family: ${face}`);
    if (size && OLD_SIZES[size]) st.push(`font-size: ${OLD_SIZES[size]}`);
    if (color) st.push(`color: ${color}`);
    if (st.length) sp.setAttribute('style', st.join('; '));
    sp.append(...f.childNodes);
    f.replaceWith(sp);
  });
  body.querySelectorAll<HTMLElement>('span[style]').forEach((sp) => {
    if (!/background(-color)?\s*:/i.test(sp.getAttribute('style') || '')) return;
    sp.style.removeProperty('background-color');
    sp.style.removeProperty('background');
    const mark = body.ownerDocument.createElement('mark');
    mark.append(...sp.childNodes);
    if (sp.getAttribute('style')?.trim()) {
      sp.append(mark);
    } else sp.replaceWith(mark);
  });
  // <div> por linha (Chrome) e texto solto no topo viram parágrafos.
  body.querySelectorAll('div').forEach((d) => {
    if ([...d.children].some((c) => isBlock(c))) return;
    const p = body.ownerDocument.createElement('p');
    const onlyBr = d.childNodes.length === 1 && (d.firstChild as Element).tagName === 'BR';
    if (!onlyBr) p.append(...d.childNodes);
    d.replaceWith(p);
  });
  const doc = body.ownerDocument;
  let run: Node[] = [];
  const flush = (before: Node | null) => {
    if (!run.length) return;
    // texto separado por <br> no topo: uma linha por parágrafo
    let p = doc.createElement('p');
    const ps = [p];
    for (const n of run) {
      if (n.nodeType === 1 && (n as Element).tagName === 'BR') {
        p = doc.createElement('p');
        ps.push(p);
        n.parentNode?.removeChild(n);
      } else p.append(n);
    }
    ps.forEach((x) => body.insertBefore(x, before));
    run = [];
  };
  for (const n of [...body.childNodes]) {
    if (n.nodeType === 1 && isBlock(n as Element)) flush(n);
    else run.push(n);
  }
  flush(null);
  body.querySelectorAll('p').forEach((p) => {
    if (p.childNodes.length === 1 && p.firstChild?.nodeType === 3 && !p.textContent?.trim()) p.textContent = '';
  });
  return sanitize(body.innerHTML);
}
