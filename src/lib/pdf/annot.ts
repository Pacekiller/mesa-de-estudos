import { getStroke } from 'perfect-freehand';
import type { AnnotRec } from '../core/account.svelte';

/**
 * Anotações do leitor de PDF (etapa 5, fase 5). Tudo em frações da página (0 a 1), para
 * acompanhar o zoom e sair no lugar certo na exportação.
 */

export type Tool = 'select' | 'highlight' | 'pencil' | 'pen' | 'note' | 'erase';

export const COLORS = ['#F2C94C', '#7ED17E', '#6FB7FF', '#FF8FB1', '#E5484D', '#1B292D'];
export const COLOR_NAMES: Record<string, string> = {
  '#F2C94C': 'amarelo', '#7ED17E': 'verde', '#6FB7FF': 'azul', '#FF8FB1': 'rosa', '#E5484D': 'vermelho', '#1B292D': 'grafite'
};
/** Espessura em pontos da página (1/72 pol.): lápis fino, caneta mais grossa. */
export const PEN_SIZE = { pencil: 1.2, pen: 2.6 } as const;
export const HL_ALPHA = 0.35;

/** Retângulos de uma seleção de texto, já relativos à página: junta os da mesma linha. */
export function mergeRects(rects: number[][]): number[][] {
  const sorted = rects.filter((r) => r[2] > 0.001 && r[3] > 0.001).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const out: number[][] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    const sameLine = last && Math.abs(last[1] + last[3] / 2 - (r[1] + r[3] / 2)) < Math.min(last[3], r[3]) * 0.5;
    if (sameLine && r[0] <= last[0] + last[2] + 0.01) {
      const x1 = Math.min(last[0], r[0]);
      const y1 = Math.min(last[1], r[1]);
      const x2 = Math.max(last[0] + last[2], r[0] + r[2]);
      const y2 = Math.max(last[1] + last[3], r[1] + r[3]);
      out[out.length - 1] = [x1, y1, x2 - x1, y2 - y1];
    } else out.push([...r]);
  }
  return out.map((r) => r.map((v) => Math.round(v * 1e5) / 1e5));
}

/** Contorno do traço (perfect-freehand) em pixels, como caminho SVG. */
export function strokePath(points: number[][], w: number, h: number, size: number, pen: 'pencil' | 'pen', last = true): string {
  const pts = points.map((p) => [p[0] * w, p[1] * h, p[2] ?? 0.5]);
  const outline = getStroke(pts, {
    size,
    last,
    simulatePressure: points.every((p) => p[2] === undefined || p[2] === 0.5),
    thinning: pen === 'pencil' ? 0.15 : 0.5,
    smoothing: 0.5,
    streamline: 0.5
  });
  if (outline.length < 2) return '';
  const d = outline.reduce(
    (acc: (string | number)[], [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length];
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
      return acc;
    },
    ['M', ...outline[0], 'Q']
  );
  return d.map((v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)).join(' ') + ' Z';
}

/** A anotação está sob o ponto (frações da página)? `tol` em frações da largura. */
export function hits(a: AnnotRec, x: number, y: number, tol = 0.012): boolean {
  if (a.kind === 'highlight') return (a.data.rects ?? []).some(([rx, ry, rw, rh]) => x >= rx - tol && x <= rx + rw + tol && y >= ry - tol && y <= ry + rh + tol);
  if (a.kind === 'note') return Math.hypot((a.data.x ?? 0) - x, (a.data.y ?? 0) - y) < tol * 2.5;
  return (a.data.strokes ?? []).some((s) => s.some((p, i) => {
    const q = s[i + 1] ?? p;
    // distância do ponto ao segmento p–q
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const t = dx || dy ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(p[0] + t * dx - x, p[1] + t * dy - y) < tol;
  }));
}

const rgb01 = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  return [parseInt(f.slice(0, 2), 16) / 255, parseInt(f.slice(2, 4), 16) / 255, parseInt(f.slice(4, 6), 16) / 255];
};

/**
 * Cópia do PDF com as anotações desenhadas nas páginas (destaques, traços e notas). O
 * original não muda. Páginas giradas no próprio PDF são tratadas como se não estivessem.
 */
export async function exportAnnotated(original: Blob, list: AnnotRec[]): Promise<Blob> {
  const { PDFDocument, StandardFonts, rgb, BlendMode, LineCapStyle } = await import('pdf-lib');
  const pdf = await PDFDocument.load(await original.arrayBuffer(), { ignoreEncryption: true });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  // A fonte padrão só tem o alfabeto latino (WinAnsi): o resto vira "?".
  const safe = (s: string) =>
    [...s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')]
      .map((ch) => {
        try {
          font.encodeText(ch);
          return ch;
        } catch {
          return ch === '\n' ? '\n' : '?';
        }
      })
      .join('');
  const pages = pdf.getPages();
  for (const a of list) {
    const page = pages[a.page - 1];
    if (!page) continue;
    const { width: W, height: H } = page.getSize();
    const [r, g, b] = rgb01(a.color);
    const color = rgb(r, g, b);
    if (a.kind === 'highlight') {
      for (const [x, y, w, h] of a.data.rects ?? []) {
        page.drawRectangle({ x: x * W, y: H - (y + h) * H, width: w * W, height: h * H, color, opacity: HL_ALPHA, blendMode: BlendMode.Multiply });
      }
    } else if (a.kind === 'ink') {
      const size = a.data.size ?? PEN_SIZE.pencil;
      for (const s of a.data.strokes ?? []) {
        if (!s.length) continue;
        const d = s.map((p, i) => `${i ? 'L' : 'M'} ${(p[0] * W).toFixed(2)} ${(p[1] * H).toFixed(2)}`).join(' ');
        page.drawSvgPath(s.length === 1 ? `${d} L ${(s[0][0] * W + 0.1).toFixed(2)} ${(s[0][1] * H).toFixed(2)}` : d, {
          x: 0, y: H, borderColor: color, borderWidth: size, borderOpacity: a.data.pen === 'pencil' ? 0.85 : 1, borderLineCap: LineCapStyle.Round
        });
      }
    } else {
      const x = (a.data.x ?? 0) * W;
      const y = H - (a.data.y ?? 0) * H;
      page.drawRectangle({ x: x - 6, y: y - 6, width: 12, height: 12, color, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.6 });
      const text = safe(a.text.trim());
      if (text) {
        const maxWidth = Math.min(220, W - x - 12);
        const size = 8;
        const lines = text.split('\n').flatMap((ln) => {
          const words = ln.split(' ');
          const out: string[] = [];
          let cur = '';
          for (const w of words) {
            const t = cur ? `${cur} ${w}` : w;
            if (font.widthOfTextAtSize(t, size) > maxWidth && cur) {
              out.push(cur);
              cur = w;
            } else cur = t;
          }
          out.push(cur);
          return out;
        });
        const boxH = lines.length * (size + 2) + 6;
        const boxW = Math.min(maxWidth, Math.max(...lines.map((l) => font.widthOfTextAtSize(l, size)))) + 8;
        const bx = x + 10;
        const by = Math.max(4, y - boxH + 6);
        page.drawRectangle({ x: bx, y: by, width: boxW, height: boxH, color: rgb(1, 1, 0.88), borderColor: color, borderWidth: 0.8, opacity: 0.95 });
        lines.forEach((l, i) => page.drawText(l, { x: bx + 4, y: by + boxH - 4 - (i + 1) * (size + 2) + 2, size, font, color: rgb(0.1, 0.1, 0.1) }));
      }
    }
  }
  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
