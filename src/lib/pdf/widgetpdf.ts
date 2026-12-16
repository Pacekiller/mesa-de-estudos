import { jsPDF } from 'jspdf';
import { embed, pdfFamily, plainChars, styleOf, type Metrics } from './fonts';
import { requestExtExport, sanitizeSvg } from '../ext/exportbridge';
import { saveBlob } from '../core/util';

/**
 * PDF vetorial de um widget: texto de verdade (selecionável e pesquisável) com as fontes do
 * app embutidas, fundos, bordas e traços como vetores; imagens e desenhos à mão entram como
 * imagem. Legibilidade antes da aparência:
 *   - o widget é copiado para fora da tela no tema claro, sobre fundo branco;
 *   - o que estava com rolagem é aberto inteiro (o PDF leva todo o conteúdo);
 *   - botões, barras de ferramentas e campos vazios saem; campos preenchidos viram texto;
 *   - texto, traços e bordas claros demais escurecem; preenchimentos claros mantêm a cor.
 * Widgets de extensão respondem a um pedido de exportação pela ponte de mensagens; as que não
 * respondem saem com um aviso no lugar do conteúdo.
 */

type RGB = [number, number, number];
type RGBA = [number, number, number, number];

type Op =
  | { k: 'fill'; x: number; y: number; w: number; h: number; rx: number; ry: number; c: RGB }
  | { k: 'stroke'; x: number; y: number; w: number; h: number; rx: number; ry: number; c: RGB; lw: number }
  | { k: 'text'; x: number; y: number; w: number; h: number; t: string; fam: string; st: string; size: number; c: RGB; under: boolean; strike: boolean }
  | { k: 'img'; x: number; y: number; w: number; h: number; src: HTMLImageElement | HTMLCanvasElement }
  | { k: 'poly'; pts: [number, number][]; closed: boolean; fill: RGB | null; stroke: RGB | null; lw: number; y: number; h: number };

const LIGHT: Record<string, string> = {
  '--panel': '#FBFCFB', '--panel-2': '#EEF2F1', '--ink': '#1B292D', '--muted': '#586a6f', '--line': '#C6D1D0',
  '--accent': '#2B45C4', '--accent-ink': '#ffffff', '--paper': '#FFFEF6', '--rule': '#B7C9E8', '--margin': '#E39A9A',
  '--ok': '#1C8556', '--warn': '#C0531A', '--shadow': 'none'
};
const WHITE: RGB = [255, 255, 255];

/* ------------------------------------------------------------------- cores */

function parseColor(s: string): RGBA | null {
  if (!s || s === 'transparent') return null;
  let m = /rgba?\(([^)]+)\)/.exec(s);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(s);
  if (m) return [+m[1] * 255, +m[2] * 255, +m[3] * 255, m[4] !== undefined ? +m[4] : 1];
  return null;
}

const over = (c: RGBA, bg: RGB): RGB => [0, 1, 2].map((i) => c[i] * c[3] + bg[i] * (1 - c[3])) as RGB;

function lum(c: RGB) {
  const f = (v: number) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}
const contrast = (a: RGB, b: RGB) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Escurece (ou clareia, sobre fundo escuro) até ter o contraste mínimo, mantendo o tom. */
function legible(c: RGB, bg: RGB, min: number): RGB {
  if (contrast(c, bg) >= min) return c;
  const toward: RGB = lum(bg) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  let out = c;
  for (let i = 1; i <= 20 && contrast(out, bg) < min; i++) {
    const t = i / 20;
    out = [0, 1, 2].map((k) => c[k] * (1 - t) + toward[k] * t) as RGB;
  }
  return out;
}

/* --------------------------------------------------------- preparar a cópia */

const DROP = ['.w-head', '.w-resize', '.w-copy', '.w-cites-menu', '.rt-bar', '[role=toolbar]', '.mm-hint', '.st-colors', '.x-note', '.x-msg', '.ns-split', 'select', 'datalist', 'input[type=color]', 'input[type=range]', 'input[type=file]', 'input[type=radio]', '.mesa-img-size', '.dw-tag-in'];

function copyFieldStyle(from: Element, to: HTMLElement) {
  const cs = getComputedStyle(from);
  for (const p of ['font', 'color', 'padding', 'textAlign', 'lineHeight', 'letterSpacing', 'width', 'boxSizing', 'textDecoration', 'verticalAlign'] as const) (to.style as any)[p] = (cs as any)[p];
  to.style.display = from.tagName === 'TEXTAREA' ? 'block' : 'inline-block';
  to.style.overflowWrap = 'anywhere';
}

/** Copia o widget e troca o que não faz sentido no papel. `orig` e `copy` têm a mesma estrutura. */
async function prepare(orig: HTMLElement, copy: HTMLElement) {
  // Valores digitados, caixas marcadas, desenhos em canvas e extensões não vêm na cópia.
  const pairs = <T extends Element>(sel: string) => {
    const a = [...orig.querySelectorAll<T>(sel)];
    const b = [...copy.querySelectorAll<T>(sel)];
    return a.map((o, i) => [o, b[i]] as [T, T]).filter(([, c]) => !!c);
  };
  for (const [o, c] of pairs<HTMLCanvasElement>('canvas')) {
    const img = new Image();
    try {
      img.src = o.toDataURL('image/png');
    } catch {}
    img.width = o.clientWidth;
    img.height = o.clientHeight;
    img.style.width = o.clientWidth + 'px';
    img.style.height = o.clientHeight + 'px';
    img.style.position = getComputedStyle(o).position;
    img.style.left = o.offsetLeft + 'px';
    img.style.top = o.offsetTop + 'px';
    c.replaceWith(img);
  }
  for (const [o, c] of pairs<HTMLIFrameElement>('iframe')) {
    const box = document.createElement('div');
    box.style.width = o.clientWidth + 'px';
    box.style.minHeight = '40px';
    box.style.padding = '10px';
    box.style.boxSizing = 'border-box';
    const r = await requestExtExport(o);
    const svg = r?.svg ? sanitizeSvg(r.svg) : null;
    if (svg) {
      svg.setAttribute('width', String(Math.max(40, o.clientWidth - 20)));
      if (!svg.getAttribute('height')) svg.setAttribute('height', String(o.clientHeight));
      box.append(svg);
    } else if (r?.png) {
      const img = new Image();
      img.src = r.png;
      await img.decode().catch(() => {});
      img.style.width = '100%';
      box.append(img);
    } else {
      box.textContent = 'Esta extensão não oferece exportação em PDF; atualize-a para que ela responda ao pedido de exportação.';
      box.style.cssText += ';color:#586a6f;font:italic 13px/1.4 "IBM Plex Sans";padding:12px;border:1px dashed #C6D1D0;border-radius:8px';
    }
    c.replaceWith(box);
  }
  for (const [o, c] of pairs<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
    const type = (o as HTMLInputElement).type;
    if (type === 'checkbox') {
      const box = document.createElement('span');
      const on = (o as HTMLInputElement).checked;
      box.style.cssText = `display:inline-block;width:12px;height:12px;border:1.5px solid #1B292D;border-radius:3px;flex:none;vertical-align:middle;margin:0 6px 0 2px;position:relative`;
      if (on) box.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" style="position:absolute;left:-1.5px;top:-1.5px"><polyline points="2.5,6.5 5,9 9.5,3" fill="none" stroke="#1B292D" stroke-width="1.8"/></svg>';
      c.replaceWith(box);
      continue;
    }
    if (['color', 'range', 'file', 'radio', 'hidden', 'button', 'submit'].includes(type)) continue;
    const val = o.value;
    if (!val.trim()) {
      c.remove();
      continue;
    }
    const div = document.createElement('div');
    copyFieldStyle(o, div);
    div.style.whiteSpace = o.tagName === 'TEXTAREA' ? 'pre-wrap' : 'pre';
    div.style.width = o.tagName === 'TEXTAREA' ? getComputedStyle(o).width : 'auto';
    div.style.flex = getComputedStyle(o).flex;
    div.style.minWidth = '0';
    div.textContent = val;
    c.replaceWith(div);
  }
  for (const sel of DROP) copy.querySelectorAll(sel).forEach((e) => e.remove());
  // O widget escolhe o que vai para o papel: data-pdf="skip" sai, data-pdf="only" (escondido
  // na tela) aparece. O Fichamento usa isso para levar a ficha inteira, e não a aba aberta.
  copy.querySelectorAll('[data-pdf="skip"]').forEach((e) => e.remove());
  copy.querySelectorAll<HTMLElement>('[data-pdf="only"]').forEach((e) => e.removeAttribute('hidden'));
  copy.querySelectorAll('button').forEach((b) => {
    if (!b.classList.contains('mention') && !b.classList.contains('tag')) b.remove();
  });
  // Formulários de "novo item" que ficaram vazios.
  copy.querySelectorAll('form').forEach((f) => {
    if (!f.textContent?.trim() && !f.querySelector('img, svg')) f.remove();
  });
  copy.querySelectorAll('[contenteditable]').forEach((e) => e.removeAttribute('contenteditable'));
}

/**
 * Abre tudo o que tinha rolagem: o PDF leva o conteúdo inteiro, não só o pedaço visível.
 * Áreas com corte e sem rolagem (a do Mapa mental, por exemplo) mantêm o tamanho da tela.
 */
function expand(root: HTMLElement) {
  const all = [...root.querySelectorAll<HTMLElement>('*')];
  const scrolls = all.filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1);
  if (!scrolls.length) return;
  for (const el of all) {
    const cs = getComputedStyle(el);
    if (/(hidden|clip)/.test(cs.overflowY) && !scrolls.some((s) => el.contains(s))) {
      el.style.height = el.offsetHeight + 'px';
      el.style.flex = 'none';
    }
  }
  root.style.height = 'auto';
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) {
        el.style.overflow = 'visible';
        el.style.height = 'auto';
        el.style.maxHeight = 'none';
        el.style.flex = 'none';
        changed = true;
      }
    }
    if (!changed) break;
  }
}

/* -------------------------------------------------------------- percorrer */

class Walker {
  ops: Op[] = [];
  fonts = new Set<string>();
  constructor(private ox: number, private oy: number) {}

  private box(r: DOMRect) {
    return { x: r.left - this.ox, y: r.top - this.oy, w: r.width, h: r.height };
  }

  walk(el: Element, bg: RGB) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return;
    if (el instanceof SVGSVGElement) return this.svg(el, bg);
    const inline = cs.display.startsWith('inline') && cs.display !== 'inline-block' && cs.display !== 'inline-flex';
    const rects = inline ? [...el.getClientRects()] : [el.getBoundingClientRect()];
    // Raio do canto: em px ou em % (50% faz elipse); "a b" = raios horizontal e vertical.
    const [ra, rb] = (cs.borderTopLeftRadius || '0').split(' ');
    const rad = (v: string, size: number) => (v.endsWith('%') ? (parseFloat(v) / 100) * size : parseFloat(v) || 0);
    const radius = (w: number, h: number) => ({ rx: Math.min(rad(ra, w), w / 2), ry: Math.min(rad(rb ?? ra, h), h / 2) });
    let inner = bg;
    const fill = parseColor(cs.backgroundColor);
    if (fill && fill[3] > 0.02) {
      const c = over(fill, bg);
      inner = c;
      const poly = /^polygon\((.+)\)$/.exec(cs.clipPath);
      for (const r of rects) {
        const b = this.box(r);
        if (b.w < 0.5 || b.h < 0.5) continue;
        if (poly) {
          const pts = poly[1].split(',').map((p) => {
            const [a, z] = p.trim().split(/\s+/);
            const v = (s: string, size: number) => (s.endsWith('%') ? (parseFloat(s) / 100) * size : parseFloat(s));
            return [b.x + v(a, b.w), b.y + v(z, b.h)] as [number, number];
          });
          this.ops.push({ k: 'poly', pts, closed: true, fill: c, stroke: null, lw: 0, y: b.y, h: b.h });
        } else this.ops.push({ k: 'fill', ...b, ...radius(b.w, b.h), c });
      }
    }
    this.borders(el, cs, rects, radius, inner);
    if (el instanceof HTMLImageElement) {
      if (el.complete && el.naturalWidth) this.ops.push({ k: 'img', ...this.box(el.getBoundingClientRect()), src: el });
      return;
    }
    if (el.tagName === 'LI') this.marker(el as HTMLLIElement, cs, inner);
    const textColor = parseColor(cs.color);
    for (const n of el.childNodes) {
      if (n.nodeType === 3) this.text(n as Text, cs, textColor, inner);
      else if (n.nodeType === 1) this.walk(n as Element, inner);
    }
  }

  private borders(el: Element, cs: CSSStyleDeclaration, rects: DOMRect[], radius: (w: number, h: number) => { rx: number; ry: number }, bg: RGB) {
    const side = (s: 'Top' | 'Right' | 'Bottom' | 'Left') => {
      const w = parseFloat((cs as any)[`border${s}Width`]) || 0;
      const style = (cs as any)[`border${s}Style`];
      const c = parseColor((cs as any)[`border${s}Color`]);
      return w > 0 && style !== 'none' && style !== 'hidden' && c && c[3] > 0.05 ? { w, c: legible(over(c, bg), bg, 1.4) } : null;
    };
    const t = side('Top');
    const r = side('Right');
    const b = side('Bottom');
    const l = side('Left');
    if (!t && !r && !b && !l) return;
    for (const rect of rects) {
      const x = this.box(rect);
      const same = t && r && b && l && [r, b, l].every((o) => o.w === t.w && o.c.join() === t.c.join());
      if (same) {
        const rr = radius(x.w, x.h);
        this.ops.push({ k: 'stroke', x: x.x + t.w / 2, y: x.y + t.w / 2, w: x.w - t.w, h: x.h - t.w, rx: Math.max(0, rr.rx - t.w / 2), ry: Math.max(0, rr.ry - t.w / 2), c: t.c, lw: t.w });
        continue;
      }
      const z = { rx: 0, ry: 0 };
      if (t) this.ops.push({ k: 'fill', x: x.x, y: x.y, w: x.w, h: t.w, ...z, c: t.c });
      if (b) this.ops.push({ k: 'fill', x: x.x, y: x.y + x.h - b.w, w: x.w, h: b.w, ...z, c: b.c });
      if (l) this.ops.push({ k: 'fill', x: x.x, y: x.y, w: l.w, h: x.h, ...z, c: l.c });
      if (r) this.ops.push({ k: 'fill', x: x.x + x.w - r.w, y: x.y, w: r.w, h: x.h, ...z, c: r.c });
    }
    void el;
  }

  private font(cs: CSSStyleDeclaration) {
    const fam = pdfFamily(cs.fontFamily);
    const st = styleOf(cs.fontWeight, cs.fontStyle);
    this.fonts.add(`${fam}|${st}`);
    return { fam, st, size: parseFloat(cs.fontSize) || 14 };
  }

  /** Texto: uma operação por linha, na posição em que o navegador a desenhou. */
  private text(node: Text, cs: CSSStyleDeclaration, color: RGBA | null, bg: RGB) {
    const s = node.data;
    if (!s.trim() || !color || color[3] < 0.05) return;
    const pre = /pre/.test(cs.whiteSpace);
    const f = this.font(cs);
    const c = legible(over(color, bg), bg, 4.5);
    const deco = cs.textDecorationLine || '';
    const range = document.createRange();
    let line: { t: string; x: number; y: number; r: number; b: number } | null = null;
    const flush = () => {
      if (!line) return;
      const t = plainChars(pre ? line.t.replace(/\s+$/, '') : line.t.replace(/\s+/g, ' ').trim());
      if (t) this.ops.push({ k: 'text', x: line.x - this.ox, y: line.y - this.oy, w: line.r - line.x, h: line.b - line.y, t, ...f, c, under: deco.includes('underline'), strike: deco.includes('line-through') });
      line = null;
    };
    const re = /\S+|\s+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      const word = m[0];
      const space = !word.trim();
      if (space) {
        if (line) line.t += pre ? word : ' ';
        if (pre && /\n/.test(word)) flush();
        continue;
      }
      range.setStart(node, m.index);
      range.setEnd(node, m.index + word.length);
      const rs = range.getClientRects();
      if (!rs.length) continue;
      const r = rs[0];
      if (line && Math.abs(r.top - line.y) < Math.max(2, r.height / 3)) {
        line.t += word;
        line.r = Math.max(line.r, rs[rs.length - 1].right);
        line.b = Math.max(line.b, r.bottom);
      } else {
        flush();
        line = { t: word, x: r.left, y: r.top, r: rs[rs.length - 1].right, b: r.bottom };
      }
      // Palavra longa quebrada em várias linhas: cada pedaço vira uma linha.
      if (rs.length > 1 && Math.abs(rs[rs.length - 1].top - r.top) > 2) flush();
    }
    flush();
  }

  /** Marcadores de lista (•, –, 1., a)), que o navegador desenha fora do texto. */
  private marker(li: HTMLLIElement, cs: CSSStyleDeclaration, bg: RGB) {
    const type = cs.listStyleType;
    if (!type || type === 'none' || cs.display !== 'list-item') return;
    const list = li.parentElement;
    const idx = [...(list?.children ?? [])].filter((e) => e.tagName === 'LI').indexOf(li);
    const start = parseInt(list?.getAttribute('start') || '1') || 1;
    const n = start + idx;
    let t: string;
    if (type.includes('alpha') || type.includes('alfa')) t = String.fromCharCode(96 + ((n - 1) % 26) + 1) + ')';
    else if (type.includes('decimal') || type.includes('num')) t = n + (list?.getAttribute('data-delim') === ')' || type.includes('parentese') ? ')' : '.');
    else if (type.startsWith('"')) t = type.slice(1, type.lastIndexOf('"')).trim();
    else t = type === 'circle' ? '◦' : type === 'square' ? '▪' : '•';
    const f = this.font(cs);
    const first = li.firstElementChild ?? li;
    const r = (first.getClientRects()[0] ?? li.getBoundingClientRect()) as DOMRect;
    const lh = Math.min(r.height, f.size * 1.6);
    const color = parseColor(cs.color) ?? [27, 41, 45, 1];
    this.ops.push({ k: 'text', x: li.getBoundingClientRect().left - this.ox - f.size * (t.length > 1 ? 1.6 : 1), y: r.top - this.oy, w: f.size, h: lh, t: plainChars(t), ...f, c: legible(over(color, bg), bg, 4.5), under: false, strike: false });
  }

  /** SVG: cada forma vira traço ou preenchimento vetorial, amostrando a geometria do navegador. */
  private svg(svg: SVGSVGElement, bg: RGB) {
    const shapes = svg.querySelectorAll<SVGGeometryElement>('path, line, polyline, polygon, circle, ellipse, rect');
    for (const el of shapes) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (el.closest('defs, marker, clipPath, mask, symbol')) continue;
      const m = el.getScreenCTM();
      if (!m) continue;
      let L = 0;
      try {
        L = el.getTotalLength();
      } catch {
        continue;
      }
      if (!(L > 0)) continue;
      const k = Math.hypot(m.a, m.b) || 1;
      const op = parseFloat(cs.opacity || '1') * parseFloat((cs as any).strokeOpacity || '1');
      const fillC = parseColor(cs.fill);
      const strokeC = parseColor(cs.stroke);
      const lw = (parseFloat(cs.strokeWidth) || 1) * k;
      const closedShape = ['polygon', 'circle', 'ellipse', 'rect'].includes(el.tagName) || /z\s*$/i.test(el.getAttribute('d') || '');
      const step = Math.max(0.6 / k, Math.min(4 / k, L / 240));
      const at = (t: number): [number, number] => {
        const p = el.getPointAtLength(Math.min(L, Math.max(0, t)));
        const q = new DOMPoint(p.x, p.y).matrixTransform(m);
        return [q.x - this.ox, q.y - this.oy];
      };
      // Amostra de a até b, partindo onde há salto (subcaminhos separados).
      const sample = (a: number, b: number): [number, number][][] => {
        const out: [number, number][][] = [];
        let cur: [number, number][] = [];
        let prev: [number, number] | null = null;
        for (let t = a; t <= b + 1e-6; t += step) {
          const p = at(Math.min(t, b));
          if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) > step * k * 3 + 1) {
            if (cur.length > 1) out.push(cur);
            cur = [];
          }
          cur.push(p);
          prev = p;
        }
        if (cur.length > 1) out.push(cur);
        return out;
      };
      const bounds = (pts: [number, number][]) => {
        const ys = pts.map((p) => p[1]);
        const y = Math.min(...ys);
        return { y, h: Math.max(...ys) - y };
      };
      if (fillC && fillC[3] * op > 0.05) {
        const fc = over([fillC[0], fillC[1], fillC[2], fillC[3] * op], bg);
        for (const pts of sample(0, L)) this.ops.push({ k: 'poly', pts, closed: true, fill: fc, stroke: null, lw: 0, ...bounds(pts) });
      }
      if (strokeC && strokeC[3] * op > 0.05 && lw > 0) {
        const sc = legible(over([strokeC[0], strokeC[1], strokeC[2], strokeC[3] * op], bg), bg, 1.8);
        const dash = (cs.strokeDasharray || 'none') === 'none' ? [] : cs.strokeDasharray.split(/[\s,]+/).map(parseFloat).filter((v) => v >= 0);
        const parts: [number, number][][] = [];
        if (dash.length && dash.some((v) => v > 0)) {
          const pat = dash.length % 2 ? [...dash, ...dash] : dash;
          let t = -(parseFloat(cs.strokeDashoffset) || 0);
          let i = 0;
          while (t < L) {
            const len = pat[i % pat.length];
            if (i % 2 === 0 && t + len > 0) parts.push(...sample(Math.max(0, t), Math.min(L, t + len)));
            t += len;
            i++;
            if (i > 20000) break;
          }
        } else parts.push(...sample(0, L));
        for (const pts of parts) this.ops.push({ k: 'poly', pts, closed: closedShape && !dash.length, fill: null, stroke: sc, lw, ...bounds(pts) });
      }
    }
    for (const t of svg.querySelectorAll('text')) {
      const cs = getComputedStyle(t);
      const color = parseColor(cs.fill) ?? parseColor(cs.color);
      const r = t.getBoundingClientRect();
      if (!color || !t.textContent?.trim()) continue;
      const f = this.font(cs);
      this.ops.push({ k: 'text', x: r.left - this.ox, y: r.top - this.oy, w: r.width, h: r.height, t: plainChars(t.textContent.trim()), ...f, c: legible(over(color, bg), bg, 4.5), under: false, strike: false });
    }
  }
}

/* --------------------------------------------------------------- desenhar */

function imageData(src: HTMLImageElement | HTMLCanvasElement): { data: string; fmt: 'PNG' | 'JPEG' } | null {
  try {
    if (src instanceof HTMLCanvasElement) return { data: src.toDataURL('image/png'), fmt: 'PNG' };
    const c = document.createElement('canvas');
    c.width = src.naturalWidth;
    c.height = src.naturalHeight;
    c.getContext('2d')!.drawImage(src, 0, 0);
    // Fotos grandes em JPEG (o PDF fica bem menor); o resto em PNG, que guarda a transparência.
    const big = c.width * c.height > 400_000;
    return big ? { data: c.toDataURL('image/jpeg', 0.9), fmt: 'JPEG' } : { data: c.toDataURL('image/png'), fmt: 'PNG' };
  } catch {
    return null;
  }
}

export interface PdfInfo {
  title: string;
  subtitle: string;
}

/** Gera o PDF do widget que está na mesa (pela chave) e entrega o arquivo. */
export async function exportWidgetPdf(id: string, info: PdfInfo) {
  const src = document.querySelector<HTMLElement>(`section.w[data-id="${id}"]`);
  if (!src) throw new Error('O widget precisa estar aberto na mesa.');
  const host = document.createElement('div');
  host.className = 'pdf-export';
  host.style.cssText = `position:fixed;left:-40000px;top:0;width:${src.offsetWidth}px;background:#fff;color-scheme:light;` + Object.entries(LIGHT).map(([k, v]) => `${k}:${v}`).join(';');
  const copy = src.cloneNode(true) as HTMLElement;
  copy.removeAttribute('data-id');
  copy.style.cssText += ';position:relative;left:0;top:0;box-shadow:none;transform:none;z-index:auto;outline:none;animation:none';
  host.append(copy);
  document.body.append(host);
  try {
    await prepare(src, copy);
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expand(copy);
    await new Promise((r) => requestAnimationFrame(r));
    await Promise.all([...copy.querySelectorAll('img')].map((i) => (i.complete ? null : i.decode().catch(() => {}))));

    const R = copy.getBoundingClientRect();
    const walker = new Walker(R.left, R.top);
    walker.walk(copy, WHITE);
    const W = R.width;
    const H = R.height;

    const land = W > 720;
    const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: land ? 'landscape' : 'portrait', compress: true });
    const pw = doc.internal.pageSize.getWidth();
    const ph = doc.internal.pageSize.getHeight();
    const M = 36;
    const s = Math.min(0.75, (pw - 2 * M) / W);
    const HEAD = 34;
    walker.fonts.add('Bricolage|bold');
    walker.fonts.add('PlexSans|normal');
    const metrics = await embed(doc, walker.fonts);
    doc.setProperties({ title: info.title, subject: info.subtitle, creator: 'Mesa de Estudos' });

    // Quebras de página: nunca no meio de uma linha de texto.
    const lines = walker.ops.filter((o) => o.k === 'text') as Extract<Op, { k: 'text' }>[];
    const avail = (first: boolean) => (ph - M - (first ? M + HEAD : M)) / s;
    const pages: [number, number][] = [];
    let start = 0;
    while (start < H - 0.5) {
      let end = start + avail(!pages.length);
      if (end < H) {
        const cut = lines.filter((l) => l.y < end && l.y + l.h > end);
        const top = Math.min(...cut.map((l) => l.y));
        if (cut.length && top > start + 40) end = top - 1;
      } else end = H;
      pages.push([start, end]);
      start = end;
    }

    const rgb = (c: RGB) => c.map((v) => Math.round(Math.max(0, Math.min(255, v)))) as RGB;
    pages.forEach(([a, b], pi) => {
      if (pi) doc.addPage();
      const top = pi ? M : M + HEAD;
      if (!pi) {
        doc.setFont('Bricolage', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(27, 41, 45);
        doc.text(plainChars(info.title), M, M + 12);
        doc.setFont('PlexSans', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(88, 106, 111);
        doc.text(plainChars(info.subtitle), M, M + 25);
      }
      doc.setFont('PlexSans', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(120, 130, 133);
      if (pages.length > 1) doc.text(`${pi + 1} de ${pages.length}`, pw - M, ph - 18, { align: 'right' });

      const X = (x: number) => M + x * s;
      const Y = (y: number) => top + (y - a) * s;
      doc.saveGraphicsState();
      doc.rect(M - 2, top, pw - 2 * M + 4, (b - a) * s, null);
      doc.clip();
      doc.discardPath();
      for (const o of walker.ops) {
        const oy = o.y;
        const oh = o.h;
        if (oy + oh < a || oy > b) continue;
        if (o.k === 'fill') {
          doc.setFillColor(...rgb(o.c));
          if (o.rx > 0.5 && o.ry > 0.5) doc.roundedRect(X(o.x), Y(o.y), o.w * s, o.h * s, o.rx * s, o.ry * s, 'F');
          else doc.rect(X(o.x), Y(o.y), o.w * s, o.h * s, 'F');
        } else if (o.k === 'stroke') {
          doc.setDrawColor(...rgb(o.c));
          doc.setLineWidth(o.lw * s);
          if (o.rx > 0.5 && o.ry > 0.5) doc.roundedRect(X(o.x), Y(o.y), o.w * s, o.h * s, o.rx * s, o.ry * s, 'S');
          else doc.rect(X(o.x), Y(o.y), o.w * s, o.h * s, 'S');
        } else if (o.k === 'img') {
          const d = imageData(o.src);
          if (d) doc.addImage(d.data, d.fmt, X(o.x), Y(o.y), o.w * s, o.h * s, undefined, 'FAST');
        } else if (o.k === 'poly') {
          if (o.pts.length < 2) continue;
          const [x0, y0] = o.pts[0];
          const segs = o.pts.slice(1).map((p, i) => [(p[0] - o.pts[i][0]) * s, (p[1] - o.pts[i][1]) * s]);
          if (o.fill) doc.setFillColor(...rgb(o.fill));
          if (o.stroke) {
            doc.setDrawColor(...rgb(o.stroke));
            doc.setLineWidth(o.lw * s);
            doc.setLineCap('round');
            doc.setLineJoin('round');
          }
          doc.lines(segs, X(x0), Y(y0), [1, 1], o.fill && o.stroke ? 'FD' : o.fill ? 'F' : 'S', o.closed);
        } else if (o.k === 'text') {
          const met: Metrics = metrics.get(`${o.fam}|${o.st}`) ?? { ascent: 1000, descent: -250, upm: 1000 };
          const asc = (met.ascent / met.upm) * o.size;
          const desc = (-met.descent / met.upm) * o.size;
          const base = o.y + (o.h - (asc + desc)) / 2 + asc;
          doc.setFont(o.fam, o.st);
          doc.setFontSize(o.size * s);
          doc.setTextColor(...rgb(o.c));
          doc.text(o.t, X(o.x), Y(base), { baseline: 'alphabetic' });
          if (o.under || o.strike) {
            const tw = doc.getTextWidth(o.t);
            doc.setDrawColor(...rgb(o.c));
            doc.setLineWidth(Math.max(0.4, o.size * 0.06 * s));
            if (o.under) doc.line(X(o.x), Y(base + o.size * 0.12), X(o.x) + tw, Y(base + o.size * 0.12));
            if (o.strike) doc.line(X(o.x), Y(base - o.size * 0.28), X(o.x) + tw, Y(base - o.size * 0.28));
          }
        }
      }
      doc.restoreGraphicsState();
    });

    const name = (info.title || 'widget').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'widget';
    saveBlob(doc.output('blob'), `${name}.pdf`);
    return { pages: pages.length };
  } finally {
    host.remove();
  }
}
