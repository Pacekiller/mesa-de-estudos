/**
 * pdf.js sob demanda (etapa 5, fase 5). A versão "legacy" traz os complementos para motores
 * mais antigos (o WebKitGTK do app instalado no Linux); ela só é baixada quando um PDF é
 * aberto. Os arquivos auxiliares (fontes padrão, CMaps, WASM) vêm de /pdfjs/, servidos pelo
 * próprio app (vite.config.ts), então tudo funciona sem internet.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

export type PdfLib = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
export type { PDFDocumentProxy };

let lib: Promise<PdfLib> | null = null;

export function pdfjs(): Promise<PdfLib> {
  lib ??= (async () => {
    const [m, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    ]);
    m.GlobalWorkerOptions.workerSrc = worker.default;
    return m;
  })().catch((e) => {
    lib = null;
    throw e;
  });
  return lib;
}

const asset = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href;

export interface OpenedPdf {
  doc: PDFDocumentProxy;
  /** Libera o documento e o worker. */
  close: () => Promise<void>;
}

/** Abre um PDF a partir dos bytes (uma cópia: o pdf.js transfere o buffer ao worker). */
export async function openPdf(blob: Blob): Promise<OpenedPdf> {
  const m = await pdfjs();
  const data = new Uint8Array(await blob.arrayBuffer());
  const task = m.getDocument({
    data,
    cMapUrl: asset('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: asset('standard_fonts'),
    wasmUrl: asset('wasm'),
    iccUrl: asset('iccs'),
    enableXfa: false
  });
  const doc = await task.promise;
  return { doc, close: () => task.destroy() };
}

/** Texto das primeiras páginas (para achar o DOI de um PDF). */
export async function pdfText(blob: Blob, pages = 2): Promise<string> {
  const { doc, close } = await openPdf(blob);
  try {
    const out: string[] = [];
    for (let i = 1; i <= Math.min(pages, doc.numPages); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      out.push(tc.items.map((it) => ('str' in it ? it.str : '')).join(' '));
    }
    return out.join('\n');
  } finally {
    void close();
  }
}
