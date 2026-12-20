import { allowedVoices, pickVoice } from './vozes';
import { effectiveEngine, neuralAllowed, type Engine } from './licenca';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PhononTTS } from 'phonon-tts';
import { client, session } from '../core/session.svelte';
import { guessLang, pageSentences, pastUntil, sentenceAt, type Lang, type Sentence } from './text';
import { pageGeo, skippedItems, type Adjust } from './skips.svelte';
import { dropOldModels, getFile, putFile, storedNames } from './store';

/**
 * Leitura em voz alta.
 *
 * Dois motores:
 * - **voz neural** (Phonon 40M, da Gradium): um modelo para português e outro para inglês,
 *   rodando no próprio dispositivo (runtime phonon-tts em WebAssembly, ou WebGPU quando há).
 *   Os arquivos (~160 MB) vêm uma vez do servidor da Mesa, de um espelho ou do disco, e
 *   ficam no IndexedDB deste dispositivo. Os modelos são restritos no Hugging Face e a licença
 *   é CC BY-NC 4.0 (uso não comercial), por isso o app não os baixa de lá sozinho;
 * - **voz do sistema** (Web Speech): sem download, com as vozes que o sistema oferecer.
 *
 * O texto do PDF nunca sai do dispositivo.
 *
 * Num servidor marcado como comercial (licenca.ts), a voz neural fica desligada e só as
 * vozes locais do sistema são usadas.
 */

/** Arquivos de cada idioma, como `scripts/baixar-voz.sh` os deixa (pasta phonon/). */
const LANG_FILES = ['config.json', 'tokenizer.json', 'model.q8.gguf', 'default-voice.safetensors'];
export const BASE_FILES = [...(['pt', 'en'] as const).flatMap((l) => LANG_FILES.map((f) => `${l}/${f}`)), 'vozes.json'];
const APPROX_MB: Record<string, number> = { 'model.q8.gguf': 74.6, 'tokenizer.json': 0.28, 'default-voice.safetensors': 0.26 };
const approx = (n: string) => (APPROX_MB[n.split('/').pop()!] ?? (n.startsWith('voices/') ? 0.26 : 0.01)) * 1e6;
export const MODEL_MB = 160;

export interface VoiceInfo {
  id: string;
  name: string;
  lang: Lang;
  locale: string;
  gender: string;
  file: string;
}

/** Onde baixar: espelho do Administrador, ou a rota do servidor da Mesa (conta logada). */
export function modelSource(): { base: string; auth: string; label: string } | null {
  const mirror = session.config.ttsModelUrl?.trim();
  if (mirror) return { base: (mirror.endsWith('/') ? mirror : mirror + '/') + 'phonon/', auth: '', label: 'do espelho do servidor' };
  const pb = client();
  if (pb?.authStore.token) return { base: pb.buildURL('/api/mesa/voz/phonon/'), auth: pb.authStore.token, label: 'do servidor da Mesa' };
  return null;
}

/* ----------------------------------------------------------- configurações */

export interface VoiceSettings {
  engine: 'neural' | 'system';
  /** Vozes da voz neural (ids do catálogo; vazio = a padrão do modelo). */
  voicePt: string;
  voiceEn: string;
  /** 1 = normal (0,7 a 1,6; o tom não muda). */
  speed: number;
  lang: Lang | 'auto';
  sysPt: string;
  sysEn: string;
  /** Rolar o PDF para acompanhar a leitura. */
  follow: boolean;
  /** 0.7.0: pular cabeçalho, rodapé e número de página. */
  skipHead: boolean;
  /** 0.7.0: pular notas de rodapé e chamadas de nota. */
  skipNotes: boolean;
  /** Só vozes do sistema que funcionam no dispositivo (as online enviam o texto). */
  onlyLocal: boolean;
}
const KEY = 'mesa:voz';
const DEFAULTS: VoiceSettings = { engine: 'neural', voicePt: '', voiceEn: '', speed: 1, lang: 'auto', sysPt: '', sysEn: '', follow: true, skipHead: true, skipNotes: true, onlyLocal: true };

function loadSettings(): VoiceSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const v = { ...DEFAULTS, ...(s && typeof s === 'object' ? s : {}) };
    if (v.engine !== 'neural' && v.engine !== 'system') v.engine = 'neural';
    if (typeof v.voicePt !== 'string') v.voicePt = '';
    if (typeof v.voiceEn !== 'string') v.voiceEn = '';
    v.speed = Math.min(1.6, Math.max(0.7, Number(v.speed) || 1));
    v.skipHead = v.skipHead !== false;
    v.skipNotes = v.skipNotes !== false;
    v.onlyLocal = v.onlyLocal !== false;
    delete (v as Record<string, unknown>).voice; // da voz anterior (Supertonic)
    delete (v as Record<string, unknown>).steps;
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

/** A voz neural pode ser usada aqui? (não numa conta de servidor comercial) */
export const neuralOk = () => neuralAllowed(session.config, session.mode);
/** Motor que vale de fato (a preferência guardada fica intacta para outro servidor). */
export const engineNow = (): Engine => effectiveEngine(voiceCfg.engine, neuralOk());
/** Só vozes locais: escolha da pessoa, e sempre num servidor comercial. */
export const onlyLocalNow = () => voiceCfg.onlyLocal || !neuralOk();

export const hasSystemVoice = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/** Vozes do sistema para o idioma, já sem as online quando "Só vozes locais" está ligado. */
export function systemVoices(lang: Lang): SpeechSynthesisVoice[] {
  if (!hasSystemVoice()) return [];
  return allowedVoices(speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(lang)), onlyLocalNow());
}

/* ------------------------------------------------------------------ modelo */

export type ModelState = 'unknown' | 'missing' | 'downloading' | 'stored' | 'loading' | 'ready' | 'error';
export const model = $state({
  state: 'unknown' as ModelState,
  loaded: 0,
  total: 0,
  error: '',
  /** Onde a voz roda: "WebGPU" ou "CPU (n linhas)". */
  provider: '',
  /** Vozes do catálogo guardadas neste dispositivo. */
  voices: [] as VoiceInfo[]
});

let abort: AbortController | null = null;

async function readVoices(): Promise<VoiceInfo[]> {
  const b = await getFile('vozes.json');
  if (!b) return [];
  try {
    const list = JSON.parse(await b.text());
    return Array.isArray(list) ? list.filter((v) => v && typeof v.id === 'string' && typeof v.file === 'string' && (v.lang === 'pt' || v.lang === 'en')) : [];
  } catch {
    return [];
  }
}

/** Arquivos que faltam para a voz neural funcionar neste dispositivo. */
async function missing(): Promise<string[]> {
  const have = await storedNames();
  const voices = have.has('vozes.json') ? await readVoices() : [];
  return [...BASE_FILES, ...voices.map((v) => v.file)].filter((n) => !have.has(n));
}

export async function checkModel(): Promise<void> {
  if (model.state === 'downloading' || model.state === 'loading' || model.state === 'ready') return;
  try {
    await dropOldModels();
    const miss = await missing();
    model.voices = await readVoices();
    model.state = miss.length ? 'missing' : 'stored';
  } catch (e) {
    model.state = 'error';
    model.error = `Este dispositivo não permite guardar a voz (${String((e as Error)?.message ?? e)}).`;
  }
}

/** Baixa o que falta do servidor ou do espelho (retoma por arquivo se for interrompido). */
export async function downloadModel(): Promise<void> {
  const src = modelSource();
  if (!src || model.state === 'downloading' || !neuralOk()) return;
  abort = new AbortController();
  model.state = 'downloading';
  model.error = '';
  const get = async (name: string) => {
    const r = await fetch(src.base + name, { signal: abort!.signal, headers: src.auth ? { Authorization: src.auth } : {} });
    if (r.status === 404) throw new Error(`o ${src.label.replace(/^do /, '')} não tem a voz neural (${name}). O Administrador a instala com scripts/baixar-voz.sh server/voz.`);
    if (!r.ok) throw new Error(`${name}: erro ${r.status}`);
    return r;
  };
  try {
    try {
      await navigator.storage?.persist?.();
    } catch {}
    let have = await storedNames();
    if (!have.has('vozes.json')) await putFile('vozes.json', await (await get('vozes.json')).blob());
    const voices = await readVoices();
    const all = [...BASE_FILES, ...voices.map((v) => v.file)];
    have = await storedNames();
    model.total = all.reduce((a, n) => a + approx(n), 0);
    model.loaded = all.filter((n) => have.has(n)).reduce((a, n) => a + approx(n), 0);
    for (const name of all.filter((n) => !have.has(n))) {
      const r = await get(name);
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
    model.voices = voices;
    model.state = 'stored';
  } catch (e) {
    const aborted = (e as Error)?.name === 'AbortError';
    model.state = aborted ? 'missing' : 'error';
    model.error = aborted ? '' : /QuotaExceeded|quota/i.test(String(e)) ? 'Sem espaço neste dispositivo para guardar a voz.' : `Não foi possível baixar a voz: ${String((e as Error)?.message ?? e)}`;
  } finally {
    abort = null;
  }
}

export const cancelDownload = () => abort?.abort();

/** Caminho dentro da pasta phonon/ (aceita escolher a pasta phonon/, a de cima ou .tts-model). */
export function modelPath(rel: string): string | null {
  const parts = rel.replace(/\\/g, '/').split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const tail = parts.slice(i).join('/');
    if (/^(pt|en)\/(config\.json|tokenizer\.json|model\.q8\.gguf|default-voice\.safetensors)$|^vozes\.json$|^voices\/[A-Za-z0-9_-]+\.safetensors$/.test(tail)) return tail;
  }
  return null;
}

/** Guarda arquivos da voz vindos do disco e confere se a voz ficou completa. */
async function storeImported(items: { name: string; size: number; read: () => Promise<Blob> }[]): Promise<void> {
  model.error = '';
  if (!items.some((x) => x.name === 'vozes.json') && !(await storedNames()).has('vozes.json')) {
    model.state = 'error';
    model.error = 'Esta pasta não tem a voz: escolha a pasta "phonon" que o scripts/baixar-voz.sh criou (com pt/, en/, voices/ e vozes.json).';
    return;
  }
  model.state = 'downloading';
  model.total = items.reduce((a, x) => a + x.size, 0);
  model.loaded = 0;
  try {
    for (const x of items) {
      await putFile(x.name, await x.read());
      model.loaded += x.size;
    }
    const miss = await missing();
    model.voices = await readVoices();
    if (miss.length) {
      model.state = 'error';
      model.error = `Faltam ${miss.length} arquivo(s) na pasta, por exemplo ${miss[0]}. Rode o scripts/baixar-voz.sh de novo.`;
    } else model.state = 'stored';
  } catch (e) {
    model.state = 'error';
    model.error = /QuotaExceeded|quota/i.test(String(e)) ? 'Sem espaço neste dispositivo para guardar a voz.' : `Não foi possível importar: ${String((e as Error)?.message ?? e)}`;
  }
}

/** Importa a pasta baixada com scripts/baixar-voz.sh (no navegador: seletor de pasta da página). */
export async function importModel(list: FileList | File[]): Promise<void> {
  const files = [...list]
    .map((f) => ({ f, name: modelPath((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name) }))
    .filter((x): x is { f: File; name: string } => !!x.name);
  await storeImported(files.map(({ f, name }) => ({ name, size: f.size, read: async () => f })));
}

/**
 * No app instalado: o WebView do Linux não escolhe pastas, então o seletor nativo abre no
 * Rust (src-tauri/src/voz.rs), que devolve os arquivos da voz achados na pasta.
 */
export async function importModelDesktop(): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  let list: { nome: string; tamanho: number }[];
  try {
    list = await invoke('voz_escolher');
  } catch (e) {
    model.state = 'error';
    model.error = `Não foi possível abrir o seletor de pastas: ${String(e)}`;
    return;
  }
  if (!list.length) {
    if (model.state !== 'stored') {
      model.error = 'Nenhum arquivo da voz nessa pasta (ou a escolha foi cancelada). Escolha a pasta "phonon".';
    }
    return;
  }
  await storeImported(list.map((x) => ({ name: x.nome, size: x.tamanho, read: async () => new Blob([await invoke<ArrayBuffer>('voz_ler', { nome: x.nome })]) })));
}

export async function removeModel(): Promise<void> {
  stop();
  disposeEngines();
  const { clearFiles } = await import('./store');
  await clearFiles();
  model.state = 'missing';
  model.loaded = 0;
  model.provider = '';
  model.voices = [];
}

/* ------------------------------------------------------------------ motor */

const engines: Partial<Record<Lang, Promise<PhononTTS>>> = {};
let idle: ReturnType<typeof setTimeout> | undefined;

function disposeEngines() {
  for (const k of Object.keys(engines) as Lang[]) {
    engines[k]?.then((t) => t.dispose()).catch(() => {});
    delete engines[k];
  }
  if (model.state === 'ready' || model.state === 'loading') model.state = 'stored';
}

/** O modelo de um idioma, carregado do IndexedDB na primeira frase daquele idioma. */
function engine(lang: Lang): Promise<PhononTTS> {
  clearTimeout(idle);
  const have = engines[lang];
  if (have) return have;
  const p = (async () => {
    model.state = 'loading';
    const { PhononTTS } = await import('phonon-tts');
    const urls: string[] = [];
    const url = async (n: string) => {
      const b = await getFile(`${lang}/${n}`);
      if (!b) throw new Error(`Falta ${lang}/${n}. Baixe ou importe a voz de novo.`);
      const u = URL.createObjectURL(b);
      urls.push(u);
      return u;
    };
    try {
      const tts = await PhononTTS.load({
        lang,
        quant: 'q8',
        cache: false,
        device: 'auto',
        model: { weights: { q8: await url('model.q8.gguf') }, tokenizer: await url('tokenizer.json'), config: await url('config.json'), voices: { padrao: await url('default-voice.safetensors') }, defaultVoice: 'padrao' }
      });
      model.provider = tts.device === 'webgpu' ? 'WebGPU' : `CPU (${tts.threads} ${tts.threads > 1 ? 'linhas' : 'linha'})`;
      model.state = 'ready';
      return tts;
    } finally {
      for (const u of urls) URL.revokeObjectURL(u);
    }
  })();
  engines[lang] = p;
  p.catch((e) => {
    if (engines[lang] === p) delete engines[lang];
    model.state = 'error';
    model.error = `Não foi possível carregar a voz: ${String((e as Error)?.message ?? e)}`;
  });
  return p;
}

/** A voz escolhida para o idioma (do catálogo), registrada no modelo na primeira vez. */
async function voiceFor(tts: PhononTTS, lang: Lang): Promise<string> {
  const want = lang === 'pt' ? voiceCfg.voicePt : voiceCfg.voiceEn;
  const v = model.voices.find((x) => x.id === want && x.lang === lang) ?? defaultVoice(lang);
  if (!v) return 'padrao';
  if (!tts.voices.includes(v.id)) {
    const b = await getFile(v.file);
    if (!b) return 'padrao';
    await tts.addVoice(v.id, b);
  }
  return v.id;
}

/** Vozes sugeridas quando nada foi escolhido: Isadora (pt-br) e Easton (en-us). */
export function defaultVoice(lang: Lang): VoiceInfo | undefined {
  const list = model.voices.filter((v) => v.lang === lang);
  return list.find((v) => v.name === (lang === 'pt' ? 'Isadora' : 'Easton')) ?? list[0];
}

let synthAbort: AbortController | null = null;

async function synth(s: Sentence): Promise<{ pcm: Float32Array; rate: number }> {
  const tts = await engine(s.lang);
  const voice = await voiceFor(tts, s.lang);
  const pcm = await tts.synth(s.text, { voice, signal: synthAbort?.signal });
  return { pcm, rate: tts.sampleRate };
}

/** Sem uso por alguns minutos, os modelos saem da memória. */
function releaseLater() {
  clearTimeout(idle);
  idle = setTimeout(() => {
    if (!narr.playing) disposeEngines();
  }, 5 * 60_000);
}

/* ---------------------------------------------------------------- narrador */

export interface Position {
  page: number;
  /** Item de texto onde começar (seleção); sem ele, o começo da página. */
  item?: number;
  /** Índice da frase na página (para pular frase a frase). */
  index?: number;
  /** Ler a seleção: para depois da frase que contém este item (página e item do pdf.js). */
  until?: { page: number; item: number };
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
let gen = 0;
let audio: HTMLAudioElement | null = null;
let endPlay: (() => void) | null = null;
/** Pausou entre duas frases: a seguinte espera o "Continuar". */
let resumeWait: (() => void) | null = null;
const untilResumed = () => new Promise<void>((r) => (resumeWait = r));

async function sentencesOf(p: number): Promise<Sentence[]> {
  if (!doc || p < 1 || p > doc.numPages) return [];
  let s = pages.get(p);
  if (!s) {
    const d = doc;
    const geo = await pageGeo(d, p);
    // o que a leitura pula (cabeçalho, notas…) entra como texto vazio: os índices dos itens
    // continuam batendo com os <span> da camada de texto
    const skip = await skippedItems(d, p, adjust);
    const items = geo.items.map((it, i) => (skip.has(i) ? { str: '', hasEOL: it.hasEOL } : it));
    s = pageSentences(items, p, voiceCfg.lang, docLang);
    if (d !== doc) return s;
    pages.set(p, s);
  }
  return s;
}

/** Correções do leitor (itens que voltam a ser lidos), da leitura em curso. */
let adjust: Adjust | undefined;

/** As opções ou as correções mudaram: as frases das páginas são refeitas. */
export function resetPages() {
  pages.clear();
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
    for (; i < list.length; i++) {
      if (pastUntil(list[i], pos.until)) return;
      yield { ...list[i], index: i };
    }
    if (list.length) empty = 0;
    p++;
    i = 0;
  }
}

export interface StartOpts {
  owner: string;
  doc: PDFDocumentProxy;
  at: Position;
  /** Correções do leitor ao que é pulado (anotações skip). */
  adjust?: Adjust;
}

/** Fim da leitura em curso (ler a seleção), mantido ao pular frase a frase. */
let curUntil: Position['until'];

export async function start(o: StartOpts): Promise<void> {
  stop();
  const myGen = ++gen;
  curUntil = o.at.until;
  if (adjust !== o.adjust) pages.clear();
  adjust = o.adjust;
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
    if (engineNow() === 'system') await runSystem(o.at, myGen);
    else await runNeural(o.at, myGen);
  } catch (e) {
    if (myGen === gen) narr.error = String((e as Error)?.message ?? e);
  } finally {
    if (myGen === gen) {
      narr.playing = false;
      narr.paused = false;
      narr.waiting = false;
      narr.cur = null;
      if (engineNow() === 'neural') releaseLater();
    }
  }
}

async function runNeural(at: Position, myGen: number) {
  if (model.voices.length === 0) model.voices = await readVoices();
  synthAbort = new AbortController();
  const it = from(at, myGen);
  const ahead: { s: Sentence & { index: number }; out: Promise<{ pcm: Float32Array; rate: number }> }[] = [];
  let ended = false;
  const fill = async () => {
    while (!ended && ahead.length < 3 && myGen === gen) {
      const n = await it.next();
      if (n.done) {
        ended = true;
        break;
      }
      const out = synth(n.value);
      out.catch(() => {});
      ahead.push({ s: n.value, out });
    }
  };
  await fill();
  while (ahead.length && myGen === gen) {
    const { s, out } = ahead.shift()!;
    const filling = fill();
    // "gerando…" só aparece se o próximo trecho demorar de verdade
    const slow = setTimeout(() => (narr.waiting = true), 250);
    let res: { pcm: Float32Array; rate: number };
    try {
      res = await out;
    } catch (e) {
      if (myGen !== gen) return;
      throw e;
    } finally {
      clearTimeout(slow);
    }
    narr.waiting = false;
    while (narr.paused && myGen === gen) await untilResumed();
    if (myGen !== gen) return;
    narr.cur = s;
    await play(res.pcm, res.rate, myGen);
    await filling;
  }
}

/** Toca com <audio>: a velocidade muda sem mudar o tom da voz. */
async function play(pcm: Float32Array, rate: number, myGen: number): Promise<void> {
  const { encodeWav } = await import('phonon-tts');
  if (myGen !== gen) return;
  const url = URL.createObjectURL(encodeWav(pcm, rate));
  const a = new Audio(url);
  a.preservesPitch = true;
  a.playbackRate = voiceCfg.speed;
  audio = a;
  try {
    await new Promise<void>((res, rej) => {
      endPlay = () => {
        endPlay = null;
        res();
      };
      a.onended = () => endPlay?.();
      a.onerror = () => rej(new Error('O navegador não conseguiu tocar o áudio.'));
      a.play().catch((e) => (e?.name === 'AbortError' ? endPlay?.() : rej(e)));
    });
  } finally {
    if (audio === a) audio = null;
    URL.revokeObjectURL(url);
  }
}

async function runSystem(at: Position, myGen: number) {
  if (!hasSystemVoice()) throw new Error(neuralOk() ? 'Este navegador não tem voz do sistema. Use a voz neural.' : 'Este navegador não tem voz do sistema, e a voz neural está desligada neste servidor (uso comercial).');
  for await (const s of from(at, myGen)) {
    if (myGen !== gen) return;
    if (onlyLocalNow() && !systemVoices(s.lang).length)
      throw new Error(`Não há voz local do sistema para ${s.lang === 'pt' ? 'português' : 'inglês'} neste dispositivo. ${neuralOk() ? 'Use a voz neural ou desligue "Só vozes locais".' : 'Instale uma voz local do sistema para esse idioma.'}`);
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
    const v = pickVoice(list, want, onlyLocalNow());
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
  if (engineNow() === 'system') speechSynthesis.cancel();
  else audio?.pause();
}

export function resume() {
  if (!narr.paused) return;
  narr.paused = false;
  if (engineNow() === 'system') {
    resumeSystem?.();
    resumeSystem = null;
  } else {
    resumeWait?.();
    resumeWait = null;
    void audio?.play();
  }
}

export function stop() {
  gen++;
  synthAbort?.abort();
  synthAbort = null;
  if (hasSystemVoice()) speechSynthesis.cancel();
  resumeSystem?.();
  resumeSystem = null;
  resumeWait?.();
  resumeWait = null;
  audio?.pause();
  endPlay?.();
  narr.playing = false;
  narr.paused = false;
  narr.waiting = false;
  narr.cur = null;
}

/** Velocidade nova vale já para a frase que está tocando. */
export function applySpeed() {
  if (audio) audio.playbackRate = voiceCfg.speed;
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
  void start({ owner: narr.owner, doc, at: { page, index, until: curUntil }, adjust });
}

/** Trocou idioma ou voz: as frases já separadas da página são refeitas. */
export function settingsChanged() {
  saveVoiceCfg();
  pages.clear();
  applySpeed();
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
