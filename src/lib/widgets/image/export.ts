import { imageUrl } from '../../core/files.svelte';
import { saveBlob } from '../../core/util';
import { HL_ALPHA, canvasMeasure, fontCss, layout, render, type Stroke, type TextBox } from './ink';

/**
 * Exportação do widget Imagem: PNG (tudo desenhado na resolução da imagem) e PDF (a imagem
 * com os traços, e as caixas de texto como texto de verdade, que se seleciona e se busca).
 */

export interface ImageData {
  file: string | null;
  iw: number;
  ih: number;
  strokes: Stroke[];
  texts: TextBox[];
}

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('A imagem não carregou.'));
    im.src = url;
  });
}

async function fonts(texts: TextBox[]) {
  try {
    await Promise.all(
      [...new Set(texts.map((t) => t.font))].flatMap((f) => [
        document.fonts.load(`400 16px "${f}"`),
        document.fonts.load(`700 16px "${f}"`),
        document.fonts.load(`italic 400 16px "${f}"`)
      ])
    );
  } catch {}
}

/** Imagem original com os traços (e, se pedido, as caixas de texto), em tamanho real. */
export async function compose(d: ImageData, withText: boolean): Promise<HTMLCanvasElement> {
  if (!d.file) throw new Error('Não há imagem.');
  const url = await imageUrl(d.file, true);
  if (!url) throw new Error('A imagem original não está disponível agora (sem rede?).');
  const img = await loadImg(url);
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const k = d.iw ? W / d.iw : 1;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  // Marca-texto numa camada própria, opaca, aplicada com transparência: não escurece ao sobrepor.
  const hl = d.strokes.filter((s) => s.pen === 'highlighter');
  if (hl.length) {
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const o = off.getContext('2d')!;
    o.scale(k, k);
    o.lineCap = 'butt';
    o.lineJoin = 'round';
    for (const s of hl) {
      o.strokeStyle = s.color;
      o.lineWidth = s.size;
      o.stroke(new Path2D(render(s).d));
    }
    ctx.globalAlpha = HL_ALPHA;
    ctx.drawImage(off, 0, 0);
    ctx.globalAlpha = 1;
  }
  ctx.save();
  ctx.scale(k, k);
  for (const s of d.strokes) {
    if (s.pen === 'highlighter') continue;
    ctx.fillStyle = s.color;
    ctx.fill(new Path2D(render(s).d));
  }
  if (withText) {
    await fonts(d.texts);
    for (const box of d.texts) {
      ctx.fillStyle = box.color;
      for (const line of layout(box, canvasMeasure(ctx, box))) {
        for (const r of line.runs) {
          ctx.font = fontCss(r, box.size, box.font);
          ctx.fillText(r.text, box.x + r.x, box.y + line.y);
          const t = Math.max(1, box.size / 14);
          if (r.u) ctx.fillRect(box.x + r.x, box.y + line.y + box.size * 0.12, r.w, t);
          if (r.s) ctx.fillRect(box.x + r.x, box.y + line.y - box.size * 0.3, r.w, t);
        }
      }
    }
  }
  ctx.restore();
  return cv;
}

const safe = (name: string) => (name || 'imagem').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'imagem';

export async function exportPng(d: ImageData, name: string) {
  const cv = await compose(d, true);
  const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Não foi possível gerar o PNG.');
  saveBlob(blob, `${safe(name)}.png`);
}

export async function exportPdf(d: ImageData, name: string) {
  const [{ jsPDF }, pdfFonts, cv] = await Promise.all([import('jspdf'), import('../../pdf/fonts'), compose(d, false)]);
  const W = cv.width;
  const H = cv.height;
  const k = d.iw ? W / d.iw : 1;
  const doc = new jsPDF({ unit: 'px', format: [W, H], orientation: W > H ? 'landscape' : 'portrait', hotfixes: ['px_scaling'], compress: true });
  const jpeg = cv.toDataURL('image/jpeg', 0.92);
  const png = W * H > 4_000_000 ? '' : cv.toDataURL('image/png');
  // PNG preserva traços finos; em imagens muito grandes, JPEG mantém o PDF leve.
  if (png && png.length < jpeg.length * 2.5) doc.addImage(png, 'PNG', 0, 0, W, H);
  else doc.addImage(jpeg, 'JPEG', 0, 0, W, H);
  // As fontes do app vão embutidas (as mesmas da tela), nos quatro estilos de cada família usada.
  const fams = [...new Set(d.texts.map((b) => pdfFonts.pdfFamily(b.font)))];
  await pdfFonts.embed(doc, new Set(fams.flatMap((f) => ['normal', 'bold', 'italic', 'bolditalic'].map((st) => `${f}|${st}`))));
  for (const box of d.texts) {
    const fam = pdfFonts.pdfFamily(box.font);
    const size = box.size * k;
    const style = (r: { b: boolean; i: boolean }) => (r.b && r.i ? 'bolditalic' : r.b ? 'bold' : r.i ? 'italic' : 'normal');
    const measure = (r: { b: boolean; i: boolean }, text: string) => {
      doc.setFont(fam, style(r));
      doc.setFontSize(size * 0.75);
      return doc.getTextWidth(text);
    };
    const scaled = { ...box, x: box.x * k, y: box.y * k, w: box.w * k, size };
    doc.setTextColor(box.color);
    doc.setDrawColor(box.color);
    doc.setLineWidth(Math.max(0.75, size / 14));
    for (const line of layout(scaled, measure)) {
      for (const r of line.runs) {
        doc.setFont(fam, style(r));
        doc.setFontSize(size * 0.75);
        const x = scaled.x + r.x;
        const y = scaled.y + line.y;
        doc.text(pdfFonts.plainChars(r.text), x, y, { baseline: 'alphabetic' });
        if (r.u) doc.line(x, y + size * 0.12, x + r.w, y + size * 0.12);
        if (r.s) doc.line(x, y - size * 0.3, x + r.w, y - size * 0.3);
      }
    }
  }
  saveBlob(doc.output('blob'), `${safe(name)}.pdf`);
}
