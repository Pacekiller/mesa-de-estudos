/**
 * Supertonic 3 (Supertone; modelo sob a licença Open RAIL-M) com o ONNX Runtime: síntese de
 * voz no próprio dispositivo, a partir do texto direto (sem fonetizador), em pt e en.
 *
 * Adaptado do exemplo para navegador do repositório supertone-inc/supertonic (código MIT),
 * com tensores planos em vez de listas aninhadas. Roda dentro de um Web Worker.
 */
import type * as Ort from 'onnxruntime-web';

export const VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'] as const;
export type Voice = (typeof VOICES)[number];

export const MODEL_FILES = [
  'onnx/tts.json',
  'onnx/unicode_indexer.json',
  'onnx/duration_predictor.onnx',
  'onnx/text_encoder.onnx',
  'onnx/vocoder.onnx',
  'onnx/vector_estimator.onnx',
  ...VOICES.map((v) => `voice_styles/${v}.json`)
];

interface Cfg {
  ae: { sample_rate: number; base_chunk_size: number };
  ttl: { chunk_compress_factor: number; latent_dim: number };
}

interface StyleJson {
  style_ttl: { dims: number[]; data: unknown };
  style_dp: { dims: number[]; data: unknown };
}

const REPLACE: [string | RegExp, string][] = [
  [/[–‑—]/g, '-'],
  ['_', ' '],
  [/[“”]/g, '"'],
  [/[‘’´`]/g, "'"],
  [/[[\]|/#→←]/g, ' '],
  [/[♥☆♡©\\]/g, ''],
  [/ ([,.!?;:'])/g, '$1'],
  [/"{2,}/g, '"'],
  [/'{2,}/g, "'"],
  [/\s+/g, ' ']
];

/** Limpeza do texto antes de virar índices (como no exemplo oficial). */
export function preprocess(text: string, lang: string): string {
  let t = text.normalize('NFKD').replace(/\p{Extended_Pictographic}/gu, '');
  for (const [a, b] of REPLACE) t = typeof a === 'string' ? t.replaceAll(a, b) : t.replace(a, b);
  t = t.trim();
  if (!/[.!?;:,'")\]}…。」』】〉》›»]$/.test(t)) t += '.';
  return `<${lang}>${t}</${lang}>`;
}

export class Supertonic {
  private styles = new Map<string, { ttl: Ort.Tensor; dp: Ort.Tensor }>();
  readonly sampleRate: number;

  constructor(
    private ort: typeof Ort,
    private cfg: Cfg,
    private indexer: number[],
    private dp: Ort.InferenceSession,
    private enc: Ort.InferenceSession,
    private est: Ort.InferenceSession,
    private voc: Ort.InferenceSession,
    styles: Record<string, StyleJson>
  ) {
    this.sampleRate = cfg.ae.sample_rate;
    for (const [name, s] of Object.entries(styles)) {
      const t = (x: StyleJson['style_ttl']) => new ort.Tensor('float32', Float32Array.from((x.data as number[]).flat(Infinity) as number[]), x.dims);
      this.styles.set(name, { ttl: t(s.style_ttl), dp: t(s.style_dp) });
    }
  }

  static async load(ort: typeof Ort, files: Record<string, ArrayBuffer>, providers: string[]): Promise<Supertonic> {
    const json = (n: string) => JSON.parse(new TextDecoder().decode(files[n]));
    const opts = { executionProviders: providers, graphOptimizationLevel: 'all' as const };
    const sess = (n: string) => ort.InferenceSession.create(new Uint8Array(files[n]), opts);
    const dp = await sess('onnx/duration_predictor.onnx');
    const enc = await sess('onnx/text_encoder.onnx');
    const est = await sess('onnx/vector_estimator.onnx');
    const voc = await sess('onnx/vocoder.onnx');
    const styles: Record<string, StyleJson> = {};
    for (const v of VOICES) styles[v] = json(`voice_styles/${v}.json`);
    return new Supertonic(ort, json('onnx/tts.json'), json('onnx/unicode_indexer.json'), dp, enc, est, voc, styles);
  }

  /** Áudio (mono, `sampleRate`) de um trecho curto (até ~300 caracteres). */
  async synth(text: string, lang: string, voice: string, speed = 1.05, steps = 8): Promise<Float32Array> {
    const ort = this.ort;
    const style = this.styles.get(voice) ?? this.styles.values().next().value!;
    const t = preprocess(text, lang);
    const len = t.length;
    const ids = new BigInt64Array(len);
    for (let i = 0; i < len; i++) {
      const cp = t.codePointAt(i)!;
      ids[i] = BigInt(cp < this.indexer.length ? this.indexer[cp] : -1);
    }
    const textIds = new ort.Tensor('int64', ids, [1, len]);
    const textMask = new ort.Tensor('float32', new Float32Array(len).fill(1), [1, 1, len]);

    const { duration } = await this.dp.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask });
    const dur = (duration.data as Float32Array)[0] / speed;
    const { text_emb } = await this.enc.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask });

    const sr = this.sampleRate;
    const chunk = this.cfg.ae.base_chunk_size * this.cfg.ttl.chunk_compress_factor;
    const dim = this.cfg.ttl.latent_dim * this.cfg.ttl.chunk_compress_factor;
    const wavLen = Math.floor(dur * sr);
    const latLen = Math.max(1, Math.floor((wavLen + chunk - 1) / chunk));
    let xt = new Float32Array(dim * latLen);
    for (let i = 0; i < xt.length; i++) {
      const u1 = Math.max(1e-4, Math.random());
      xt[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * Math.random());
    }
    const latentMask = new ort.Tensor('float32', new Float32Array(latLen).fill(1), [1, 1, latLen]);
    const total = new ort.Tensor('float32', new Float32Array([steps]), [1]);
    for (let s = 0; s < steps; s++) {
      const out = await this.est.run({
        noisy_latent: new ort.Tensor('float32', xt, [1, dim, latLen]),
        text_emb,
        style_ttl: style.ttl,
        latent_mask: latentMask,
        text_mask: textMask,
        current_step: new ort.Tensor('float32', new Float32Array([s]), [1]),
        total_step: total
      });
      xt = Float32Array.from(out.denoised_latent.data as Float32Array);
    }
    const { wav_tts } = await this.voc.run({ latent: new ort.Tensor('float32', xt, [1, dim, latLen]) });
    const wav = wav_tts.data as Float32Array;
    return wav.slice(0, Math.min(wav.length, wavLen));
  }
}
