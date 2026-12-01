/// <reference lib="webworker" />
/**
 * Worker da voz neural: carrega o Supertonic 3 do IndexedDB e sintetiza um trecho por vez,
 * longe da página (a interface não trava enquanto o modelo trabalha).
 *
 *   → { type: 'init' }
 *   ← { type: 'ready', provider } | { type: 'error', message }
 *   → { type: 'synth', id, gen, text, lang, voice, speed, steps }
 *   ← { type: 'audio', id, wav (Float32Array, transferido), sampleRate, ms } | { type: 'error', id, message }
 *   → { type: 'cancel', gen }                      descarta o que estiver na fila
 */
import * as ort from 'onnxruntime-web';
import { MODEL_FILES, Supertonic } from './supertonic';
import { getFile } from './store';

let tts: Supertonic | null = null;
let queue: Promise<unknown> = Promise.resolve();
/** Último "cancel": trechos pedidos até essa geração são descartados sem sintetizar. */
let cancelled = 0;

async function init() {
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  ort.env.logLevel = 'error';
  const files: Record<string, ArrayBuffer> = {};
  for (const n of MODEL_FILES) {
    const b = await getFile(n);
    if (!b) throw new Error(`Falta o arquivo do modelo: ${n}. Baixe o modelo de novo.`);
    files[n] = await b.arrayBuffer();
  }
  const gpu = 'gpu' in navigator && !!(await (navigator as any).gpu?.requestAdapter?.().catch(() => null));
  let provider = gpu ? 'webgpu' : 'wasm';
  try {
    tts = await Supertonic.load(ort, files, gpu ? ['webgpu', 'wasm'] : ['wasm']);
  } catch (e) {
    if (!gpu) throw e;
    provider = 'wasm';
    tts = await Supertonic.load(ort, files, ['wasm']);
  }
  return provider;
}

self.onmessage = (ev: MessageEvent) => {
  const m = ev.data;
  if (m.type === 'init') {
    init().then(
      (provider) => self.postMessage({ type: 'ready', provider }),
      (e) => self.postMessage({ type: 'error', message: String(e?.message ?? e) })
    );
  } else if (m.type === 'cancel') {
    cancelled = Math.max(cancelled, m.gen);
  } else if (m.type === 'synth') {
    // um trecho por vez: o modelo não é reentrante
    queue = queue.then(async () => {
      if (m.gen <= cancelled) return void self.postMessage({ type: 'error', id: m.id, message: 'cancelado' });
      try {
        if (!tts) throw new Error('O modelo de voz não está carregado.');
        const t0 = performance.now();
        const wav = await tts.synth(m.text, m.lang, m.voice, m.speed, m.steps);
        self.postMessage({ type: 'audio', id: m.id, wav, sampleRate: tts.sampleRate, ms: performance.now() - t0 }, [wav.buffer]);
      } catch (e: any) {
        self.postMessage({ type: 'error', id: m.id, message: String(e?.message ?? e) });
      }
    });
  }
};
