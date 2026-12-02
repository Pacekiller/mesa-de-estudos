// Estudo da voz só do corpo (0.7.0, M4): mostra, para cada PDF de uma pasta, o modelo do
// documento e o que a leitura em voz alta pularia em algumas páginas.
// Uso: node --experimental-strip-types scripts/estudo-layout.mts <pasta ou PDF> [páginas, ex.: 1,2,5]
// A pasta de PDFs de teste fica fora do Git (pdfs-teste/ está no .gitignore).
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildModel, geoOf, linesOf, samplePages, skipItems, type PageGeo } from '../src/lib/tts/layout.ts';

const arg = process.argv[2] ?? 'pdfs-teste';
const want = process.argv[3]?.split(',').map(Number);
const files = statSync(arg).isDirectory() ? readdirSync(arg).filter((f) => /\.pdf$/i.test(f)).map((f) => join(arg, f)) : [arg];

for (const f of files) {
  const doc = await getDocument({ data: new Uint8Array(readFileSync(f)), disableFontFace: true, verbosity: 0 }).promise;
  const geo = async (n: number): Promise<PageGeo> => {
    const pg = await doc.getPage(n);
    const tc = await pg.getTextContent({ includeMarkedContent: true });
    return { page: n, items: geoOf(tc.items as never, pg.view) };
  };
  const sample: PageGeo[] = [];
  for (const n of samplePages(doc.numPages)) sample.push(await geo(n));
  const m = buildModel(sample, doc.numPages);
  const arts = sample.reduce((s, p) => s + p.items.filter((i) => i.artifact).length, 0);
  console.log(`\n=== ${f}: ${doc.numPages} páginas, corpo ${m.body} pt, Artifact ${arts}, cabeçalhos ${JSON.stringify({ all: m.heads.all.map((y) => +y.toFixed(3)), par: m.heads.even.map((y) => +y.toFixed(3)), ímpar: m.heads.odd.map((y) => +y.toFixed(3)) })}`);
  for (const n of want ?? [1, 2, Math.ceil(doc.numPages / 2), doc.numPages]) {
    if (n > doc.numPages) continue;
    const p = await geo(n);
    const skip = skipItems(p, m, { head: true, notes: true });
    const lines = linesOf(p.items).sort((a, b) => a.y - b.y);
    console.log(`--- p${n}: pula ${skip.size} itens`);
    for (const l of lines) {
      const why = [...new Set(l.items.filter((i) => skip.has(i)).map((i) => skip.get(i)))];
      if (why.length) console.log(`  [${why.join(',')}] y=${l.y.toFixed(3)} ${l.size.toFixed(1)}pt ${JSON.stringify(l.items.filter((i) => skip.has(i)).map((i) => p.items[i].str).join(' ').slice(0, 90))}`);
    }
  }
}
