import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { session } from '../core/session.svelte';
import { guessLang, pageSentences, sentenceAt, type Lang, type Sentence } from './text';
import { MODEL_FILES, VOICES, type Voice } from './supertonic';
import { clearFiles, putFile, storedNames } from './store';

/**
 * Leitura em voz alta (etapa 5, fase 7).
 *
 * Dois motores:
 * - **voz neural** (Supertonic 3): roda no próprio dispositivo, num Web Worker, depois de
 *   baixar o modelo uma vez (~400 MB, guardado no IndexedDB deste dispositivo);
 * - **voz do sistema** (Web Speech): sem download, com as vozes que o sistema oferecer.
 *
 * O texto do PDF nunca sai do dispositivo.
 */

/** Arquivo do modelo no Hugging Face, na revisão fixada (o projeto original foi arquivado). */
export const DEFAULT_MODEL_URL = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/';
/** Tamanhos aproximados (MB), para o progresso quando o servidor não informa o tamanho. */
const APPROX_MB: Record<string, number> = {
  'onnx/vector_estimator.onnx': 257, 'onnx/vocoder.onnx': 101, 'onnx/text_encoder.onnx': 36.4, 'onnx/duration_predictor.onnx': 3.7,
  'onnx/unicode_indexer.json': 0.28, 'onnx/tts.json': 0.01
};
const approx = (n: string) => (APPROX_MB[n] ?? 0.1) * 1e6;
export const MODEL_MB = Math.round(MODEL_FILES.reduce((a, n) => a + approx(n), 0) / 1e6);

export const modelBase = () => {
  const u = (session.config as { ttsModelUrl?: string }).ttsModelUrl?.trim() || DEFAULT_MODEL_URL;
  return u.endsWith('/') ? u : u + '/';
};

/* ----------------------------------------------------------- configurações */

export interface VoiceSettings {
  engine: 'neural' | 'system';
  voice: Voice;
  /** 1 = normal; o modelo aceita de 0,7 a 1,6. */
  speed: number;
  /** Passos do modelo: mais passos, voz mais limpa e mais lenta para gerar. */
  steps: number;
  lang: Lang | 'auto';
  sysPt: string;
  sysEn: string;
  /** Rolar o PDF para acompanhar a leitura. */
  follow: boolean;
}
const KEY = 'mesa:voz';
const DEFAULTS: VoiceSettings = { engine: 'neural', voice: 'F1', speed: 1, steps: 8, lang: 'auto', sysPt: '', sysEn: '', follow: true };

function loadSettings(): VoiceSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const v = { ...DEFAULTS, ...(s && typeof s === 'object' ? s : {}) };
    if (!VOICES.includes(v.voice)) v.voice = DEFAULTS.voice;
    if (v.engine !== 'neural' && v.engine !== 'system') v.engine = 'neural';
    v.speed = Math.min(1.6, Math.max(0.7, Number(v.speed) || 1));
    v.steps = Math.min(16, Math.max(2, Math.round(Number(v.steps) || 8)));
    return v;
  } catch {
    return { ...DEFAULTS };
  }
}

/** Preferências da voz (deste dispositivo: o modelo e as vozes do sistema são locais). */
export const voiceCfg = $state<VoiceSettings>(loadSettings());
export function saveVoiceCfg() {
  try {
    localStorage.setItem(KEY, JSON.stringify(voiceCfg));
  } catch {}
}

export const hasSystemVoice = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

export function systemVoices(lang: Lang): SpeechSynthesisVoice[] {
  if (!hasSystemVoice()) return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(lang));
}

/* ------------------------------------------------------------------ modelo */

export type ModelState = 'unknown' | 'missing' | 'downloading' | 'stored' | 'loading' | 'ready' | 'error';
export const model = $state({ state: 'unknown' as ModelState, loaded: 0, total: 0, error: '', provider: '' });

let abort: AbortController | null = null;

export async function checkModel(): Promise<void> {
  if (model.state === 'downloading' || model.state === 'loading' || model.state === 'ready') return;
  try {
    const have = await storedNames();
    model.state = MODEL_FILES.every((n) => have.has(n)) ? 'stored' : 'missing';
  } catch (e) {
    model.state = 'error';
    model.error = `Este dispositivo não permite guardar o modelo (${String((e as Error)?.message ?? e)}).`;
  }
}

/** Baixa o que falta do modelo (retoma por arquivo se for interrompido). */
export async function downloadModel(): Promise<void> {
  if (model.state === 'downloading') return;
  abort = new AbortController();
  model.state = 'downloading';
  model.error = '';
  const base = modelBase();
  try {
    try {
      await navigator.storage?.persist?.();
    } catch {}
    const have = await storedNames();
    const todo = MODEL_FILES.filter((n) => !have.has(n));
    model.total = MODEL_FILES.reduce((a, n) => a + approx(n), 0);
    model.loaded = MODEL_FILES.filter((n) => have.has(n)).reduce((a, n) => a + approx(n), 0);
    for (const name of todo) {
      const r = await fetch(base + name, { signal: abort.signal });
      if (!r.ok) throw new Error(`${name}: erro ${r.status} ao baixar de ${new URL(base).host}`);
      const size = Number(r.headers.get('content-length')) || approx(name);
      const start = model.loaded;
      const parts: BlobPart[] = [];
      let got = 0;
      const reader = r.body!.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        model.loaded = start + Math.min(got, size) * (approx(name) / size);
      }
      await putFile(name, new Blob(parts));
      model.loaded = start + approx(name);
    }
    model.state = 'stored';
  } catch (e) {
    const aborted = (e as Error)?.name === 'AbortError';
    model.state = aborted ? 'missing' : 'error';
    model.error = aborted ? '' : /QuotaExceeded|quota/i.test(String(e)) ? 'Sem espaço neste dispositivo para guardar o modelo.' : `Não foi possível baixar o modelo: ${String((e as Error)?.message ?? e)}`;
  } finally {
    abort = null;
  }
}

export const cancelDownload = () => abort?.abort();

export async function removeModel(): Promise<void> {
  stop();
  worker?.terminate();
  worker = null;
  ready = null;
  await clearFiles();
  model.state = 'missing';
  model.loaded = 0;
  model.provider = '';
}

/* ------------------------------------------------------------------ worker */

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let gen = 0;
let seq = 0;
const waiting = new Map<number, { res: (v: { wav: Float32Array; sampleRate: number }) => void; rej: (e: Error) => void }>();
let idle: ReturnType<typeof setTimeout> | undefined;

function ensureWorker(): Promise<void> {
  clearTimeout(idle);
  if (ready) return ready;
  model.state = 'loading';
  const w = new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' });
  worker = w;
  ready = new Promise<void>((res, rej) => {
    w.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'ready') {
        model.state = 'ready';
        model.provider = m.provider;
        res();
      } else if (m.type === 'audio') {
        waiting.get(m.id)?.res({ wav: m.wav, sampleRate: m.sampleRate });
        waiting.delete(m.id);
      } else if (m.type === 'error') {
        if (m.id === undefined) {
          model.state = 'error';
          model.error = `Não foi possível carregar o modelo de voz: ${m.message}`;
          rej(new Error(model.error));
        } else {
          waiting.get(m.id)?.rej(new Error(m.message));
          waiting.delete(m.id);
        }
      }
    };
    w.onerror = (e) => {
      model.state = 'error';
      model.error = `O motor de voz falhou: ${e.message || 'erro no worker'}`;
      rej(new Error(model.error));
    };
  }).catch((e) => {
    w.terminate();
    if (worker === w) worker = null;
    ready = null;
    throw e;
  });
  w.postMessage({ type: 'init' });
  return ready;
}

function synth(s: Sentence, myGen: number): Promise<{ wav: Float32Array; sampleRate: number }> {
  const id = ++seq;
  return new Promise((res, rej) => {
    waiting.set(id, { res, rej });
    worker!.postMessage({ type: 'synth', id, gen: myGen, text: s.text, lang: s.lang, voice: voiceCfg.voice, speed: voiceCfg.speed * 1.05, steps: voiceCfg.steps });
  });
}

/** Sem uso por alguns minutos, o worker sai (o modelo ocupa memória). */
function releaseLater() {
  clearTimeout(idle);
  idle = setTimeout(() => {
    if (narr.playing) return;
    worker?.terminate();
    worker = null;
    ready = null;
    if (model.state === 'ready') model.state = 'stored';
  }, 5 * 60_000);
}

/* ---------------------------------------------------------------- narrador */

export interface Position {
  page: number;
  /** Item de texto onde começar (seleção); sem ele, o começo da página. */
  item?: number;
  /** Índice da frase na página (para pular frase a frase). */
  index?: number;
}

/** Estado da leitura: uma só por vez, em qualquer leitor da mesa. */
export const narr = $state({
  owner: '',
  playing: false,
  paused: false,
  /** Gerando o próximo trecho (a voz neural ficou para trás). */
  waiting: false,
  cur: null as (Sentence & { index: number }) | null,
  error: ''
});

let doc: PDFDocumentProxy | null = null;
const pages = new Map<number, Sentence[]>();
let ctx: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
let endPlay: (() => void) | null = null;

async function sentencesOf(p: number): Promise<Sentence[]> {
  if (!doc || p < 1 || p > doc.numPages) return [];
  let s = pages.get(p);
  if (!s) {
    const tc = await (await doc.getPage(p)).getTextContent();
    s = pageSentences(tc.items as { str?: string; hasEOL?: boolean }[], p, voiceCfg.lang, docLang);
    pages.set(p, s);
  }
  return s;
}
let docLang: Lang = 'pt';

/** Frases a partir de uma posição, página após página (pula páginas sem texto). */
async function* from(pos: Position, myGen: number): AsyncGenerator<Sentence & { index: number }> {
  let p = pos.page;
  let i = pos.index ?? -1;
  if (i < 0) i = pos.item !== undefined ? sentenceAt(await sentencesOf(p), pos.item) : 0;
  let empty = 0;
  while (doc && p <= doc.numPages && myGen === gen) {
    const list = await sentencesOf(p);
    if (!list.length && ++empty > 30) return; // PDF escaneado: sem texto
    for (; i < list.length; i++) yield { ...list[i], index: i };
    if (list.length) empty = 0;
    p++;
    i = 0;
  }
}

export interface StartOpts {
  owner: string;
  doc: PDFDocumentProxy;
  at: Position;
}

export async function start(o: StartOpts): Promise<void> {
  stop();
  const myGen = ++gen;
  narr.owner = o.owner;
  narr.error = '';
  if (doc !== o.doc) {
    doc = o.doc;
    pages.clear();
    docLang = 'pt';
    // idioma de base do documento: o das primeiras páginas com pista
    for (let p = 1; p <= Math.min(3, o.doc.numPages); p++) {
      const tc = await (await o.doc.getPage(p)).getTextContent();
      const g = guessLang(tc.items.map((it) => ('str' in it ? it.str : '')).join(' '));
      if (g) {
        docLang = g;
        break;
      }
    }
    if (myGen !== gen) return;
  }
  narr.playing = true;
  narr.paused = false;
  try {
    if (voiceCfg.engine === 'system') await runSystem(o.at, myGen);
    else await runNeural(o.at, myGen);
  } catch (e) {
    if (myGen === gen) narr.error = String((e as Error)?.message ?? e);
  } finally {
    if (myGen === gen) {
      narr.playing = false;
      narr.paused = false;
      narr.waiting = false;
      narr.cur = null;
      if (voiceCfg.engine === 'neural') releaseLater();
    }
  }
}

async function runNeural(at: Position, myGen: number) {
  if (model.state !== 'ready') await ensureWorker();
  if (myGen !== gen) return;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') await ctx.resume();
  const it = from(at, myGen);
  const ahead: { s: Sentence & { index: number }; audio: Promise<{ wav: Float32Array; sampleRate: number }> }[] = [];
  let ended = false;
  const fill = async () => {
    while (!ended && ahead.length < 3 && myGen === gen) {
      const n = await it.next();
      if (n.done) {
        ended = true;
        break;
      }
      const audio = synth(n.value, myGen);
      audio.catch(() => {});
      ahead.push({ s: n.value, audio });
    }
  };
  await fill();
  while (ahead.length && myGen === gen) {
    const { s, audio } = ahead.shift()!;
    const filling = fill();
    // "gerando…" só aparece se o próximo trecho demorar de verdade
    const slow = setTimeout(() => (narr.waiting = true), 250);
    let out: { wav: Float32Array; sampleRate: number };
    try {
      out = await audio;
    } catch (e) {
      if (myGen !== gen) return;
      throw e;
    } finally {
      clearTimeout(slow);
    }
    narr.waiting = false;
    if (myGen !== gen) return;
    narr.cur = s;
    await play(out.wav, out.sampleRate);
    await filling;
  }
}

function play(wav: Float32Array, rate: number): Promise<void> {
  return new Promise((res) => {
    const buf = ctx!.createBuffer(1, Math.max(1, wav.length), rate);
    buf.copyToChannel(wav as Float32Array<ArrayBuffer>, 0);
    const src = ctx!.createBufferSource();
    src.buffer = buf;
    src.connect(ctx!.destination);
    source = src;
    endPlay = () => {
      endPlay = null;
      source = null;
      res();
    };
    src.onended = () => endPlay?.();
    src.start();
  });
}

async function runSystem(at: Position, myGen: number) {
  if (!hasSystemVoice()) throw new Error('Este navegador não tem voz do sistema. Use a voz neural.');
  for await (const s of from(at, myGen)) {
    if (myGen !== gen) return;
    narr.cur = s;
    await speakSystem(s, myGen);
    while (narr.paused && myGen === gen) {
      await new Promise((r) => (resumeSystem = r as () => void));
      if (myGen === gen && !narr.paused) await speakSystem(s, myGen);
    }
  }
}
let resumeSystem: (() => void) | null = null;

function speakSystem(s: Sentence, myGen: number): Promise<void> {
  return new Promise((res) => {
    const u = new SpeechSynthesisUtterance(s.text);
    u.lang = s.lang === 'pt' ? 'pt-BR' : 'en-US';
    const want = s.lang === 'pt' ? voiceCfg.sysPt : voiceCfg.sysEn;
    const list = systemVoices(s.lang);
    const v = list.find((x) => x.voiceURI === want) ?? list.find((x) => x.localService) ?? list[0];
    if (v) u.voice = v;
    u.rate = voiceCfg.speed;
    let done = false;
    const fin = () => {
      if (!done) {
        done = true;
        res();
      }
    };
    u.onend = fin;
    u.onerror = fin;
    if (myGen !== gen) return fin();
    speechSynthesis.speak(u);
  });
}

export function pause() {
  if (!narr.playing || narr.paused) return;
  narr.paused = true;
  if (voiceCfg.engine === 'system') speechSynthesis.cancel();
  else void ctx?.suspend();
}

export function resume() {
  if (!narr.paused) return;
  narr.paused = false;
  if (voiceCfg.engine === 'system') {
    resumeSystem?.();
    resumeSystem = null;
  } else void ctx?.resume();
}

export function stop() {
  gen++;
  worker?.postMessage({ type: 'cancel', gen });
  for (const w of waiting.values()) w.rej(new Error('cancelado'));
  waiting.clear();
  if (hasSystemVoice()) speechSynthesis.cancel();
  resumeSystem?.();
  resumeSystem = null;
  try {
    source?.stop();
  } catch {}
  endPlay?.();
  void ctx?.resume();
  narr.playing = false;
  narr.paused = false;
  narr.waiting = false;
  narr.cur = null;
}

/** Frase anterior ou seguinte (reinicia a leitura dali). */
export async function skip(delta: 1 | -1) {
  const c = narr.cur;
  if (!c || !doc) return;
  let page = c.page;
  let index = c.index + delta;
  if (index < 0) {
    for (page = c.page - 1; page >= 1; page--) {
      const l = await sentencesOf(page);
      if (l.length) {
        index = l.length - 1;
        break;
      }
    }
    if (page < 1) {
      page = c.page;
      index = 0;
    }
  }
  void start({ owner: narr.owner, doc, at: { page, index } });
}

/** Trocou idioma ou voz: as frases já separadas da página são refeitas. */
export function settingsChanged() {
  saveVoiceCfg();
  pages.clear();
}

/** O documento foi fechado (leitor saiu da tela). */
export function release(owner: string) {
  if (narr.owner === owner) {
    stop();
    narr.owner = '';
    doc = null;
    pages.clear();
  }
}
