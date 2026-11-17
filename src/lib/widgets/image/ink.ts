import { getStroke, type StrokeOptions } from 'perfect-freehand';

/**
 * Traços do widget Imagem. As coordenadas estão em pixels da imagem original, então os
 * traços acompanham o zoom e a exportação sai na resolução da imagem.
 */

/** x, y e pressão (0 a 1). */
export type Pt = [number, number, number];
export type Pen = 'pencil' | 'highlighter' | 'marker';
export type Tip = 'round' | 'chisel' | 'square' | 'brush';

export interface Stroke {
  id: string;
  pen: Pen;
  tip?: Tip;
  color: string;
  /** Espessura em pixels da imagem. */
  size: number;
  /** Pressão simulada pela velocidade (mouse, dedo) em vez da caneta digital. */
  sim: boolean;
  pts: Pt[];
}

export interface TextBox {
  id: string;
  x: number;
  y: number;
  /** Largura em pixels da imagem. */
  w: number;
  html: string;
  color: string;
  font: string;
  /** Tamanho da letra em pixels da imagem. */
  size: number;
}

export const PEN_LABEL: Record<Pen, string> = { pencil: 'Lápis', highlighter: 'Marca-texto', marker: 'Caneta' };
export const TIP_LABEL: Record<Tip, string> = { round: 'Redonda', chisel: 'Chanfrada', square: 'Quadrada', brush: 'Pincel' };
/** Opacidade do marca-texto: aplicada à camada inteira, para não escurecer onde se sobrepõe. */
export const HL_ALPHA = 0.4;

/** Ângulo da ponta chanfrada (45°, como uma caneta caligráfica). */
const NIB = Math.PI / 4;

function options(s: Stroke, last: boolean): StrokeOptions {
  const base = { size: s.size, simulatePressure: s.sim, last };
  if (s.pen === 'pencil') return { ...base, thinning: 0.15, smoothing: 0.5, streamline: 0.45 };
  switch (s.tip) {
    case 'square':
      return { ...base, thinning: 0.45, smoothing: 0.5, streamline: 0.5, start: { cap: false }, end: { cap: false } };
    case 'brush':
      return { ...base, thinning: 0.85, smoothing: 0.7, streamline: 0.55, start: { taper: s.size * 4, cap: true }, end: { taper: s.size * 5, cap: true } };
    default:
      return { ...base, thinning: 0.6, smoothing: 0.55, streamline: 0.5 };
  }
}

/** Contorno do perfect-freehand como caminho SVG (curvas pelos pontos médios). */
function outlinePath(points: number[][]): string {
  const n = points.length;
  if (n < 2) return '';
  const avg = (a: number, b: number) => ((a + b) / 2).toFixed(2);
  let d = `M${points[0][0].toFixed(2)},${points[0][1].toFixed(2)} Q`;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % n];
    d += `${x0.toFixed(2)},${y0.toFixed(2)} ${avg(x0, x1)},${avg(y0, y1)} `;
  }
  return d + 'Z';
}

/** Ponta chanfrada: a largura muda com a direção do traço, como numa caneta de pena. */
function chiselPath(s: Stroke): string {
  const pts = s.pts;
  if (!pts.length) return '';
  const nib = (p: Pt) => {
    const k = (s.size / 2) * (s.sim ? 1 : 0.5 + p[2]);
    return [Math.cos(NIB) * k, -Math.sin(NIB) * k];
  };
  const f = (n: number) => n.toFixed(2);
  if (pts.length === 1) {
    const [x, y] = pts[0];
    const [dx, dy] = nib(pts[0]);
    const t = s.size * 0.15;
    return `M${f(x - dx)},${f(y - dy)}L${f(x + dx)},${f(y + dy)}L${f(x + dx + t)},${f(y + dy + t)}L${f(x - dx + t)},${f(y - dy + t)}Z`;
  }
  let d = '';
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const [ax, ay] = nib(a);
    const [bx, by] = nib(b);
    d += `M${f(a[0] - ax)},${f(a[1] - ay)}L${f(a[0] + ax)},${f(a[1] + ay)}L${f(b[0] + bx)},${f(b[1] + by)}L${f(b[0] - bx)},${f(b[1] - by)}Z`;
  }
  return d;
}

/** Linha central (marca-texto): ponta reta, largura constante. */
function linePath(pts: Pt[]): string {
  if (!pts.length) return '';
  const f = (n: number) => n.toFixed(2);
  if (pts.length === 1) return `M${f(pts[0][0])},${f(pts[0][1])}L${f(pts[0][0] + 0.01)},${f(pts[0][1])}`;
  return 'M' + pts.map((p) => `${f(p[0])},${f(p[1])}`).join('L');
}

/**
 * Como desenhar o traço: um caminho preenchido (lápis, caneta) ou uma linha com espessura
 * (marca-texto).
 */
export function render(s: Stroke, last = true): { d: string; fill: boolean } {
  if (s.pen === 'highlighter') return { d: linePath(s.pts), fill: false };
  if (s.pen === 'marker' && s.tip === 'chisel') return { d: chiselPath(s), fill: true };
  return { d: outlinePath(getStroke(s.pts, options(s, last))), fill: true };
}

/** Distância do ponto ao traço (para a borracha). */
export function distance(s: Stroke, x: number, y: number): number {
  let best = Infinity;
  const p = s.pts;
  if (p.length === 1) return Math.hypot(p[0][0] - x, p[0][1] - y);
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1];
    const [bx, by] = p[i];
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
  }
  return best;
}

/* -------------------------------------------------------- texto das caixas */

export interface Run {
  text: string;
  b: boolean;
  i: boolean;
  u: boolean;
  s: boolean;
}
export interface Line {
  runs: (Run & { x: number; w: number })[];
  y: number;
}

/** Parágrafos da caixa de texto como sequências de trechos com a sua formatação. */
export function paragraphs(html: string): Run[][] {
  const body = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
  const out: Run[][] = [];
  const walk = (n: Node, st: Omit<Run, 'text'>, para: Run[]) => {
    if (n.nodeType === 3) {
      if (n.textContent) para.push({ text: n.textContent, ...st });
      return;
    }
    if (n.nodeType !== 1) return;
    const t = (n as Element).tagName.toLowerCase();
    if (t === 'br') {
      out.push(para.splice(0));
      return;
    }
    const next = {
      b: st.b || t === 'strong' || t === 'b',
      i: st.i || t === 'em' || t === 'i',
      u: st.u || t === 'u',
      s: st.s || t === 's' || t === 'del' || t === 'strike'
    };
    n.childNodes.forEach((c) => walk(c, next, para));
  };
  const block = (el: Element, prefix = '') => {
    for (const c of [...el.children]) {
      const t = c.tagName.toLowerCase();
      if (t === 'ul' || t === 'ol') {
        let k = 1;
        for (const li of [...c.children]) {
          const mark = t === 'ol' ? `${k++}. ` : c.getAttribute('data-marker') === 'dash' ? '– ' : c.getAttribute('data-type') === 'taskList' ? (li.getAttribute('data-checked') === 'true' ? '☑ ' : '☐ ') : '• ';
          block(li, prefix + mark);
        }
      } else if (/^(p|h[1-6]|div|blockquote|li)$/.test(t) && [...c.children].some((x) => /^(p|ul|ol|div)$/i.test(x.tagName))) {
        block(c, prefix);
      } else {
        const para: Run[] = prefix ? [{ text: prefix, b: false, i: false, u: false, s: false }] : [];
        prefix = '';
        walk(c, { b: false, i: false, u: false, s: false }, para);
        out.push(para);
      }
    }
  };
  block(body);
  if (!out.length && body.textContent) out.push([{ text: body.textContent, b: false, i: false, u: false, s: false }]);
  return out;
}

export const fontCss = (r: Pick<Run, 'b' | 'i'>, size: number, family: string) =>
  `${r.i ? 'italic ' : ''}${r.b ? '700' : '400'} ${size}px "${family}"`;

export type Measure = (r: Pick<Run, 'b' | 'i'>, text: string) => number;

/** Mede com um canvas, usando as fontes da aplicação. */
export const canvasMeasure = (ctx: CanvasRenderingContext2D, box: TextBox): Measure => (r, text) => {
  ctx.font = fontCss(r, box.size, box.font);
  return ctx.measureText(text).width;
};

/** Quebra os parágrafos em linhas que cabem na largura da caixa. */
export function layout(box: TextBox, measure: Measure): Line[] {
  const lh = box.size * 1.3;
  const lines: Line[] = [];
  let y = box.size;
  for (const para of paragraphs(box.html)) {
    let line: Line = { runs: [], y };
    let x = 0;
    for (const r of para) {
      for (const word of r.text.split(/(\s+)/)) {
        if (!word) continue;
        const w = measure(r, word);
        if (x > 0 && x + w > box.w && word.trim()) {
          lines.push(line);
          y += lh;
          line = { runs: [], y };
          x = 0;
        }
        if (x === 0 && !word.trim()) continue;
        line.runs.push({ ...r, text: word, x, w });
        x += w;
      }
    }
    lines.push(line);
    y += lh;
  }
  return lines;
}
