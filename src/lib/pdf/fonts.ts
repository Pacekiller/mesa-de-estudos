import type { jsPDF } from 'jspdf';

/**
 * Fontes do app embutidas no PDF. O jsPDF precisa de TTF, e o app tem as fontes do Fontsource
 * em WOFF: a conversão é feita aqui, no navegador, só na hora de exportar. Os arquivos são os
 * mesmos da tela (subconjunto latino, que cobre o português), então o texto no PDF tem as
 * mesmas larguras e cai no mesmo lugar.
 */
import plex400 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff?url';
import plex600 from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff?url';
import plex400i from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-italic.woff?url';
import plex600i from '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-italic.woff?url';
import mono500 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff?url';
import mono600 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff?url';
import mono500i from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-italic.woff?url';
import cav500 from '@fontsource/caveat/files/caveat-latin-500-normal.woff?url';
import cav700 from '@fontsource/caveat/files/caveat-latin-700-normal.woff?url';
import lit400 from '@fontsource/literata/files/literata-latin-400-normal.woff?url';
import lit700 from '@fontsource/literata/files/literata-latin-700-normal.woff?url';
import lit400i from '@fontsource/literata/files/literata-latin-400-italic.woff?url';
import lit700i from '@fontsource/literata/files/literata-latin-700-italic.woff?url';
import bri600 from '@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-600-normal.woff?url';
import bri700 from '@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-700-normal.woff?url';

export type Style = 'normal' | 'bold' | 'italic' | 'bolditalic';

/** Família no PDF → arquivo de cada estilo (o que falta usa o mais próximo). */
const FAMILIES: Record<string, Partial<Record<Style, string>>> = {
  PlexSans: { normal: plex400, bold: plex600, italic: plex400i, bolditalic: plex600i },
  PlexMono: { normal: mono500, bold: mono600, italic: mono500i },
  Caveat: { normal: cav500, bold: cav700 },
  Literata: { normal: lit400, bold: lit700, italic: lit400i, bolditalic: lit700i },
  Bricolage: { normal: bri600, bold: bri700 }
};

/** Nome da fonte no CSS → família no PDF. */
export function pdfFamily(cssFamily: string): string {
  const f = cssFamily.toLowerCase();
  if (f.includes('mono')) return 'PlexMono';
  if (f.includes('caveat') || f.includes('cursive')) return 'Caveat';
  if (f.includes('literata') || /\bserif\b/.test(f.replace('sans-serif', ''))) return 'Literata';
  if (f.includes('bricolage')) return 'Bricolage';
  return 'PlexSans';
}

export function styleOf(weight: string, fontStyle: string): Style {
  const bold = (parseInt(weight) || 400) >= 600;
  const it = fontStyle === 'italic' || fontStyle.startsWith('oblique');
  return bold ? (it ? 'bolditalic' : 'bold') : it ? 'italic' : 'normal';
}

/** Métricas verticais (em unidades da fonte), para pôr a linha de base no lugar certo. */
export interface Metrics {
  ascent: number;
  descent: number;
  upm: number;
}

interface Loaded {
  ttf: Uint8Array;
  metrics: Metrics;
}

const cache = new Map<string, Promise<Loaded>>();

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** WOFF 1.0 → TTF (sfnt): tira a compressão de cada tabela e monta o arquivo de novo. */
async function woffToTtf(buf: ArrayBuffer): Promise<Loaded> {
  const v = new DataView(buf);
  if (v.getUint32(0) !== 0x774f4646) throw new Error('Fonte em formato inesperado.');
  const flavor = v.getUint32(4);
  const n = v.getUint16(12);
  const tables: { tag: number; checksum: number; data: Uint8Array }[] = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20;
    const tag = v.getUint32(o);
    const off = v.getUint32(o + 4);
    const comp = v.getUint32(o + 8);
    const orig = v.getUint32(o + 12);
    const raw = new Uint8Array(buf, off, comp);
    tables.push({ tag, checksum: v.getUint32(o + 16), data: comp < orig ? await inflate(raw) : raw.slice() });
  }
  let pow = 1;
  let log = 0;
  while (pow * 2 <= n) {
    pow *= 2;
    log++;
  }
  const headLen = 12 + 16 * n;
  const total = tables.reduce((s, t) => s + ((t.data.length + 3) & ~3), headLen);
  const out = new Uint8Array(total);
  const w = new DataView(out.buffer);
  w.setUint32(0, flavor);
  w.setUint16(4, n);
  w.setUint16(6, pow * 16);
  w.setUint16(8, log);
  w.setUint16(10, n * 16 - pow * 16);
  let at = headLen;
  const metrics: Metrics = { ascent: 1000, descent: -250, upm: 1000 };
  tables.forEach((t, i) => {
    const d = 12 + i * 16;
    w.setUint32(d, t.tag);
    w.setUint32(d + 4, t.checksum);
    w.setUint32(d + 8, at);
    w.setUint32(d + 12, t.data.length);
    out.set(t.data, at);
    const tv = new DataView(t.data.buffer, t.data.byteOffset, t.data.byteLength);
    if (t.tag === 0x68686561) {
      // hhea
      metrics.ascent = tv.getInt16(4);
      metrics.descent = tv.getInt16(6);
    } else if (t.tag === 0x68656164) metrics.upm = tv.getUint16(18); // head
    at += (t.data.length + 3) & ~3;
  });
  return { ttf: out, metrics };
}

function load(url: string): Promise<Loaded> {
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error('Não foi possível carregar a fonte.');
          return r.arrayBuffer();
        })
        .then(woffToTtf)
    );
  }
  return cache.get(url)!;
}

function b64(u8: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Embute no documento as famílias e estilos usados e devolve as métricas de cada um. */
export async function embed(doc: jsPDF, used: Set<string>): Promise<Map<string, Metrics>> {
  const out = new Map<string, Metrics>();
  for (const key of used) {
    const [fam, style] = key.split('|') as [string, Style];
    const files = FAMILIES[fam] ?? FAMILIES.PlexSans;
    const url = files[style] ?? (style === 'bolditalic' ? files.bold : undefined) ?? files.normal!;
    const f = await load(url);
    const vfs = `${fam}-${style}.ttf`;
    doc.addFileToVFS(vfs, b64(f.ttf));
    doc.addFont(vfs, fam, style, undefined, 'Identity-H');
    out.set(key, f.metrics);
  }
  return out;
}

/** Caracteres que as fontes (subconjunto latino) não têm, trocados por equivalentes. */
export const plainChars = (s: string) =>
  s.replace(/→/g, '->').replace(/←/g, '<-').replace(/[✓✔☑]/g, 'v').replace(/☐/g, '[ ]').replace(/[\u{1F000}-\u{1FFFF}]/gu, '');
