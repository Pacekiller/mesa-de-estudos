import { localStore, type FileInfo, type FileRow } from './localstore';
import { client } from './session.svelte';
import { desk } from './desk.svelte';
import { saveBlob, uid } from './util';
import { DriveGone, driveDownload, drivePick, driveUpload, type DriveFile } from './drive';
import { GoogleError } from './google.svelte';

/**
 * Arquivos da mesa: imagens e documentos (PDF).
 *
 * O widget guarda só a chave do arquivo; os bytes ficam à parte:
 * - sem conta, no IndexedDB do dispositivo (escopo "local");
 * - com conta, no servidor (coleção files, protegida), com uma cópia no dispositivo.
 *   Uma imagem colada sem rede fica na fila e sobe quando a conexão volta.
 *
 * Para mostrar, fileUrl(chave) (ou imageUrl) devolve um endereço local (blob:) — do original,
 * se este dispositivo o tem, ou da versão de tela baixada do servidor (só imagens têm versão
 * de tela). Um documento baixado uma vez fica no dispositivo e abre sem rede.
 *
 * No servidor, cada arquivo diz onde está (files.storage): "server" (os bytes estão lá) ou
 * "drive" (só a ficha; os bytes estão no Google Drive da dona, a partir da fase 3).
 */

export const MAX_BYTES = 15 * 1024 * 1024;
/** Lado maior acima do qual a imagem é reduzida antes de guardar. */
const MAX_SIDE = 3200;
/** Imagens que nenhum widget cita ficam este tempo antes de serem apagadas (cobre o desfazer). */
const GRACE = 7 * 86_400_000;
const OK_MIME = /^image\/(png|jpeg|webp|gif)$/;
export const PDF = 'application/pdf';
/** Sem conta não há limite do servidor; este evita encher o dispositivo por engano. */
const MAX_DOC_LOCAL = 200 * 1024 * 1024;
export const isDoc = (mime: string) => mime === PDF;

export const files = $state({
  scope: 'local',
  account: false,
  /** Com conta: bytes guardados no servidor (dados dos widgets e imagens) e o limite. */
  server: null as null | { data: number; files: number; limit: number; pdfLimit?: number },
  /** Bytes de arquivos deste escopo guardados no dispositivo. */
  local: 0,
  /** Estimativa do navegador para todo o armazenamento da aplicação. */
  device: null as null | { usage: number; quota: number },
  pending: [] as FileInfo[],
  sending: null as null | { key: string; loaded: number; total: number },
  /** false quando o último envio falhou por falta de rede. */
  online: true,
  /** Arquivos do Drive que não existem mais lá (vínculo perdido). */
  broken: {} as Record<string, true>,
  /** Último problema com o Google ao abrir um arquivo do Drive (por chave). */
  googleError: {} as Record<string, string>
});

let ownerId = '';
const urls = new Map<string, { url: string; full: boolean }>();
const loading = new Map<string, Promise<string | null>>();

const ext = (mime: string) => ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', [PDF]: 'pdf' })[mime] ?? 'png';

export const fmtBytes = (n: number) =>
  n < 1e6
    ? `${Math.max(n / 1e3, n ? 0.1 : 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KB`
    : `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;

/* ----------------------------------------------------------------- escopo */

/** Chamado ao abrir a mesa: sem conta (local) ou de uma conta. */
export async function setFileScope(mode: 'local' | 'server', userId?: string) {
  const scope = mode === 'server' && userId ? `u:${userId}` : 'local';
  if (scope !== files.scope) {
    urls.forEach((u) => URL.revokeObjectURL(u.url));
    urls.clear();
  }
  files.scope = scope;
  files.account = scope !== 'local';
  files.server = null;
  ownerId = userId ?? '';
  await refresh();
  if (files.account) kick();
}

/** A mesa deste dispositivo foi levada para a conta: as imagens dela vão junto. */
export async function adoptLocalFiles() {
  if (!files.account) return;
  const st = await localStore();
  for (const f of await st.fileInfos('local')) {
    if (await st.getFile(files.scope, f.key)) continue;
    const row = await st.getFile('local', f.key);
    if (row) await st.putFile({ ...row, scope: files.scope, state: 'pending', error: undefined });
  }
  await refresh();
  kick();
}

export async function refresh() {
  const st = await localStore();
  const list = await st.fileInfos(files.scope);
  files.local = list.reduce((n, f) => n + f.size, 0);
  files.pending = list.filter((f) => f.state === 'pending').sort((a, b) => a.created - b.created);
  try {
    const e = await navigator.storage?.estimate?.();
    if (e) files.device = { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {}
  if (files.account) {
    try {
      files.server = (await client()?.send('/api/mesa/usage', {})) ?? null;
    } catch {}
  }
}

/* ------------------------------------------------------------ guardar */

/** Lê a imagem, reduz se for grande demais e devolve o que será guardado. */
async function prepare(input: Blob): Promise<{ blob: Blob; mime: string; w: number; h: number }> {
  if (!/^image\//.test(input.type)) throw new Error('O arquivo não é uma imagem.');
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(input);
  } catch {
    throw new Error('Não foi possível ler esta imagem.');
  }
  const { width: w, height: h } = bmp;
  const gif = input.type === 'image/gif';
  const big = Math.max(w, h) > MAX_SIDE || input.size > MAX_BYTES;
  if ((OK_MIME.test(input.type) && !big) || (gif && input.size <= MAX_BYTES)) {
    bmp.close();
    return { blob: input, mime: input.type, w, h };
  }
  // Formato que o servidor não aceita (BMP, SVG…) ou grande demais: redesenha.
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k));
  const ch = Math.max(1, Math.round(h * k));
  const cv = document.createElement('canvas');
  cv.width = cw;
  cv.height = ch;
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cw, ch);
  bmp.close();
  const to = (type: string, q?: number) => new Promise<Blob | null>((res) => cv.toBlob(res, type, q));
  let out = input.type === 'image/png' ? await to('image/png') : await to('image/jpeg', 0.9);
  if (!out || out.size > MAX_BYTES) out = await to('image/jpeg', 0.82);
  if (!out || out.size > MAX_BYTES) throw new Error('A imagem passa de 15 MB mesmo reduzida.');
  return { blob: out, mime: out.type, w: cw, h: ch };
}

/** Guarda uma imagem nova e devolve a chave que o widget deve citar. */
export async function addImage(input: Blob, name = ''): Promise<{ key: string; w: number; h: number }> {
  const img = await prepare(input);
  const s = files.server;
  if (s && s.data + s.files + files.pending.reduce((n, f) => n + f.size, 0) + img.blob.size > s.limit)
    throw new Error(`A conta chegou ao limite de ${fmtBytes(s.limit)}. Apague imagens ou widgets que não usa mais.`);
  const key = uid();
  const st = await localStore();
  await st.putFile({
    scope: files.scope, key, blob: img.blob, mime: img.mime, size: img.blob.size, w: img.w, h: img.h,
    created: Date.now(), state: files.account ? 'pending' : 'local', name: name.slice(0, 80)
  });
  urls.set(key, { url: URL.createObjectURL(img.blob), full: true });
  await refresh();
  kick();
  return { key, w: img.w, h: img.h };
}

/** Confere a assinatura de um PDF (%PDF-) nos primeiros bytes. */
async function looksLikePdf(b: Blob): Promise<boolean> {
  try {
    return new TextDecoder().decode(await b.slice(0, 5).arrayBuffer()) === '%PDF-';
  } catch {
    return false;
  }
}

/** Nome de arquivo seguro: sem caracteres que algum sistema recusa, com a extensão certa. */
export function safeName(name: string, extension = 'pdf'): string {
  const base = name
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 180);
  const clean = base.replace(new RegExp(`\\.${extension}$`, 'i'), '') || 'documento';
  return `${clean}.${extension}`;
}

/**
 * Guarda um documento (PDF) e devolve a chave que o widget deve citar. Com conta, entra na
 * fila de envio ao servidor, como as imagens; sem conta, fica só no dispositivo.
 */
export async function addDocument(input: Blob, name = '', to: 'drive' | 'server' = 'server'): Promise<{ key: string; name: string; size: number }> {
  const pdf = input.type === PDF || /\.pdf$/i.test(name) || input.type === '' || input.type === 'application/octet-stream';
  if (!pdf || !(await looksLikePdf(input))) throw new Error('O arquivo não é um PDF.');
  const s = files.server;
  const max = files.account ? (s?.pdfLimit ?? 30_000_000) : MAX_DOC_LOCAL;
  if (input.size > max) throw new Error(`O PDF tem ${fmtBytes(input.size)} e passa do limite de ${fmtBytes(max)}${files.account ? ' do servidor' : ''}.`);
  if (s && s.data + s.files + files.pending.reduce((n, f) => n + f.size, 0) + input.size > s.limit)
    throw new Error(`A conta chegou ao limite de ${fmtBytes(s.limit)}. Apague arquivos ou widgets que não usa mais.`);
  const key = uid();
  const shown = safeName(name || 'documento.pdf');
  const blob = input.type === PDF ? input : new Blob([input], { type: PDF });
  if (files.account && to === 'drive') return toDrive(key, blob, shown);
  const st = await localStore();
  await st.putFile({
    scope: files.scope, key, blob, mime: PDF, size: blob.size, w: 0, h: 0,
    created: Date.now(), state: files.account ? 'pending' : 'local', name: shown
  });
  urls.set(key, { url: URL.createObjectURL(blob), full: true });
  await refresh();
  kick();
  return { key, name: shown, size: blob.size };
}

/**
 * Ficha de um arquivo do Drive no servidor da Mesa: só metadados, sem os bytes. É ela que dá
 * ao widget uma chave, como a de qualquer arquivo, e que outros dispositivos encontram.
 */
async function registerDrive(key: string, f: DriveFile, name: string) {
  const pb = client();
  if (!pb) throw new Error('Sem servidor.');
  await pb.collection('files').create(
    { owner: ownerId, key, kind: 'doc', name, storage: 'drive', driveId: f.id, driveLink: f.webViewLink, md5: f.md5Checksum, size: f.size, mime: PDF },
    { requestKey: null }
  );
}

/** Envia o PDF ao Google Drive (precisa de rede) e guarda a ficha na conta e a cópia aqui. */
async function toDrive(key: string, blob: Blob, name: string): Promise<{ key: string; name: string; size: number }> {
  files.sending = { key, loaded: 0, total: blob.size };
  try {
    const f = await driveUpload(blob, name, (loaded, total) => (files.sending = { key, loaded, total }));
    await registerDrive(key, f, name);
    const st = await localStore();
    await st.putFile({
      scope: files.scope, key, blob, mime: PDF, size: blob.size, w: 0, h: 0,
      created: Date.now(), state: 'sent', name, driveId: f.id, driveLink: f.webViewLink
    });
    urls.set(key, { url: URL.createObjectURL(blob), full: true });
    await refresh();
    return { key, name, size: blob.size };
  } finally {
    files.sending = null;
  }
}

/**
 * Vincular do Drive: a pessoa escolhe um PDF que já está no Drive dela (seletor do Google).
 * Nada é copiado agora; o PDF é baixado na primeira vez que for aberto. null = desistiu.
 */
export async function linkFromDrive(): Promise<{ key: string; name: string; size: number } | null> {
  const f = await drivePick();
  if (!f) return null;
  if (f.mimeType && f.mimeType !== PDF) throw new Error('Escolha um arquivo PDF.');
  const key = uid();
  const name = f.name || 'documento.pdf';
  await registerDrive(key, f, name);
  return { key, name, size: f.size };
}

/**
 * Onde está o arquivo, para mostrar ao usuário:
 *   local    sem conta, só neste dispositivo
 *   pending  com conta, esperando para subir
 *   sent     na conta, e este dispositivo tem o original
 *   cached   na conta, e há uma cópia neste dispositivo
 *   remote   na conta (servidor ou Drive), ainda sem cópia neste dispositivo
 *   missing  não está aqui nem na conta (ou sem rede para conferir)
 *   broken   a ficha aponta para um arquivo do Drive que não existe mais lá
 */
export type FileWhere = 'local' | 'pending' | 'sent' | 'cached' | 'remote' | 'missing' | 'broken';
export interface FileStatus {
  where: FileWhere;
  name: string;
  size: number;
  mime: string;
  storage: 'server' | 'drive' | 'device';
  error?: string;
  /** Link para abrir no Google Drive (arquivos do Drive). */
  driveLink?: string;
}

export async function fileStatus(key: string): Promise<FileStatus> {
  const row = await (await localStore()).getFile(files.scope, key);
  const sending = files.pending.find((f) => f.key === key);
  if (files.broken[key]) return { where: 'broken', name: row?.name ?? '', size: row?.size ?? 0, mime: PDF, storage: 'drive', driveLink: row?.driveLink };
  if (row) {
    return {
      where: row.state, name: row.name ?? '', size: row.size, mime: row.mime,
      storage: row.driveId ? 'drive' : files.account ? 'server' : 'device', error: sending?.error, driveLink: row.driveLink
    };
  }
  const pb = client();
  if (files.account && pb) {
    try {
      const rec = await pb.collection('files').getFirstListItem(pb.filter('key = {:k}', { k: key }), { requestKey: null });
      return {
        where: 'remote', name: rec.name || '', size: rec.size || 0, mime: rec.mime || '',
        storage: rec.storage === 'drive' ? 'drive' : 'server', driveLink: rec.driveLink || undefined
      };
    } catch {}
  }
  return { where: 'missing', name: '', size: 0, mime: '', storage: files.account ? 'server' : 'device' };
}

/** Estado resumido de um arquivo, para listas (a coluna de arquivo da bibliografia). */
export interface FileBrief {
  /** drive: Google Drive · server: servidor da Mesa · device: só neste dispositivo (sem conta) */
  storage: 'drive' | 'server' | 'device';
  /** Há cópia (ou o original) neste dispositivo: abre sem rede. */
  here: boolean;
  /** Ainda na fila para subir à conta. */
  pending: boolean;
  /** Não existe mais no Drive. */
  broken: boolean;
  /** Não está aqui nem na conta (ou sem rede para conferir). */
  missing: boolean;
}

/** Estado de vários arquivos de uma vez: uma leitura local e, com conta, uma consulta ao servidor. */
export async function fileIndex(keys: string[]): Promise<Record<string, FileBrief>> {
  const want = new Set(keys.filter(Boolean));
  const out: Record<string, FileBrief> = {};
  if (!want.size) return out;
  for (const f of await (await localStore()).fileInfos(files.scope)) {
    if (!want.has(f.key)) continue;
    out[f.key] = {
      storage: (f as { driveId?: string }).driveId ? 'drive' : files.account ? 'server' : 'device',
      here: true, pending: f.state === 'pending', broken: !!files.broken[f.key], missing: false
    };
  }
  const pb = client();
  let remote: Map<string, string> | null = null;
  if (files.account && pb) {
    try {
      remote = new Map(
        (await pb.collection('files').getFullList({ fields: 'key,storage', filter: 'kind = "doc"', requestKey: null })).map((r) => [r.key as string, r.storage as string])
      );
    } catch {}
  }
  for (const k of want) {
    if (out[k]) continue;
    const st = remote?.get(k);
    out[k] = st
      ? { storage: st === 'drive' ? 'drive' : 'server', here: false, pending: false, broken: !!files.broken[k], missing: false }
      : { storage: files.account ? 'server' : 'device', here: false, pending: false, broken: !!files.broken[k], missing: remote !== null || !files.account };
  }
  return out;
}

/**
 * Abre o arquivo numa aba (no app instalado, baixa). Devolve '' se abriu, 'broken' se o
 * arquivo sumiu do Drive, ou a mensagem do problema.
 */
export async function openFile(key: string, name = ''): Promise<string> {
  const url = await fileUrl(key);
  if (!url) return files.broken[key] ? 'broken' : files.googleError[key] || 'O PDF ainda não está neste dispositivo e não foi possível baixá-lo agora (sem rede?).';
  const isApp = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  // Sem 'noopener': com ele, window.open sempre devolve null e não daria para saber se abriu.
  const win = isApp ? null : window.open(url, '_blank');
  if (win) win.opener = null;
  else if (!(await downloadFile(key, name))) return 'Não foi possível abrir o PDF.';
  return '';
}

/** Baixa o arquivo para o computador, com o nome guardado. */
export async function downloadFile(key: string, name = ''): Promise<boolean> {
  const got = await imageBlob(key);
  if (!got) return false;
  const mime = got.blob.type || PDF;
  saveBlob(got.blob, name || got.name || safeName('documento', ext(mime)));
  return true;
}

/* -------------------------------------------------------------- mostrar */

/**
 * Endereço local (blob:) da imagem. `full` pede o original (para exportar); sem ele, basta
 * a versão de tela. Devolve null se a imagem ainda não chegou ao servidor ou não há rede.
 */
/** Outra origem para as imagens (a mesa compartilhada aberta, que é de outra conta). */
let override: ((key: string) => Promise<string | null>) | null = null;
export function setImageOverride(fn: typeof override) {
  override = fn;
}

/** Endereço local (blob:) de qualquer arquivo; para documentos, sempre o original. */
export const fileUrl = (key: string) => imageUrl(key, true);

export function imageUrl(key: string, full = false): Promise<string | null> {
  if (override) return override(key);
  const have = urls.get(key);
  if (have && (!full || have.full)) return Promise.resolve(have.url);
  const id = key + (full ? ':f' : '');
  if (!loading.has(id)) loading.set(id, load(key, full).finally(() => loading.delete(id)));
  return loading.get(id)!;
}

function setUrl(key: string, blob: Blob, full: boolean) {
  const old = urls.get(key);
  if (old) URL.revokeObjectURL(old.url);
  const url = URL.createObjectURL(blob);
  urls.set(key, { url, full });
  return url;
}

async function load(key: string, full: boolean): Promise<string | null> {
  const st = await localStore();
  const row = await st.getFile(files.scope, key);
  const isFull = (r: FileRow) => r.state !== 'cached' || !!r.full;
  if (row && (!full || isFull(row))) return setUrl(key, row.blob, isFull(row));
  const pb = client();
  if (!files.account || !pb) return row ? setUrl(key, row.blob, isFull(row)) : null;
  try {
    const rec = await pb.collection('files').getFirstListItem(pb.filter('key = {:k}', { k: key }));
    const token = await pb.files.getToken();
    if (rec.storage === 'drive') {
      // Os bytes vêm do Drive da dona, com a autorização deste dispositivo.
      if (files.googleError[key]) {
        const { [key]: _old, ...rest } = files.googleError;
        files.googleError = rest;
      }
      let blob: Blob;
      try {
        blob = await driveDownload(rec.driveId);
      } catch (e) {
        if (e instanceof DriveGone) files.broken = { ...files.broken, [key]: true };
        throw e;
      }
      if (files.broken[key]) {
        const { [key]: _ok, ...rest } = files.broken;
        files.broken = rest;
      }
      await st.putFile({
        scope: files.scope, key, blob, mime: PDF, size: blob.size, w: 0, h: 0, created: Date.parse(rec.created) || Date.now(),
        state: 'cached', full: true, name: rec.name || undefined, driveId: rec.driveId, driveLink: rec.driveLink || undefined
      });
      void refresh();
      return setUrl(key, blob, true);
    }
    const screen = !full && rec.kind !== 'doc' && rec.width > 1600 && rec.mime !== 'image/gif';
    const res = await fetch(pb.files.getURL(rec, rec.file, { token, ...(screen ? { thumb: '1600x0' } : {}) }));
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    await st.putFile({
      scope: files.scope, key, blob, mime: blob.type || rec.mime, size: blob.size, w: rec.width, h: rec.height,
      created: Date.parse(rec.created) || Date.now(), state: 'cached', full: !screen, name: rec.name || undefined
    });
    void refresh();
    return setUrl(key, blob, !screen);
  } catch (e) {
    if (e instanceof GoogleError) files.googleError = { ...files.googleError, [key]: e.message };
    return row ? setUrl(key, row.blob, isFull(row)) : null;
  }
}

/** Dimensões guardadas da imagem, se ela está no dispositivo. */
export async function imageInfo(key: string): Promise<FileInfo | null> {
  const row = await (await localStore()).getFile(files.scope, key);
  if (!row) return null;
  const { blob: _b, ...rest } = row;
  return rest;
}

/* ---------------------------------------------------------------- envio */

let running = false;
let retry: ReturnType<typeof setTimeout> | undefined;
/** Chaves com falha recusada pelo servidor: só voltam a tentar quando a pessoa pede. */
const held = new Set<string>();

if (typeof window !== 'undefined') window.addEventListener('online', () => kick());

export function kick() {
  clearTimeout(retry);
  if (!running && files.account) void pump();
}

/** Tenta de novo um envio que o servidor recusou (ex.: depois de liberar espaço). */
export function retryUpload(key?: string) {
  if (key) held.delete(key);
  else held.clear();
  kick();
}

function upload(row: FileRow): Promise<void> {
  const pb = client();
  if (!pb?.authStore.token) return Promise.reject({ status: 0 });
  const fd = new FormData();
  fd.append('owner', ownerId);
  fd.append('key', row.key);
  fd.append('width', String(row.w));
  fd.append('height', String(row.h));
  fd.append('kind', isDoc(row.mime) ? 'doc' : 'image');
  fd.append('name', row.name ?? '');
  fd.append('storage', 'server');
  fd.append('file', new File([row.blob], `${row.key}.${ext(row.mime)}`, { type: row.mime }));
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open('POST', pb.buildURL('/api/collections/files/records'));
    x.setRequestHeader('Authorization', pb.authStore.token);
    x.upload.onprogress = (e) => {
      files.sending = { key: row.key, loaded: e.loaded, total: e.total || row.size };
    };
    x.onload = () => {
      if (x.status < 300) return res();
      let body: any = {};
      try {
        body = JSON.parse(x.responseText);
      } catch {}
      rej({ status: x.status, message: body?.message, data: body?.data });
    };
    x.onerror = () => rej({ status: 0 });
    x.send(fd);
  });
}

async function pump() {
  running = true;
  const st = await localStore();
  try {
    for (;;) {
      if (!files.account) break;
      const next = (await st.fileInfos(files.scope))
        .filter((f) => f.state === 'pending' && !held.has(f.key))
        .sort((a, b) => a.created - b.created)[0];
      if (!next) break;
      const row = await st.getFile(files.scope, next.key);
      if (!row) continue;
      files.sending = { key: row.key, loaded: 0, total: row.size };
      try {
        await upload(row);
        await st.putFile({ ...row, state: 'sent', error: undefined });
        files.online = true;
      } catch (e: any) {
        const status = Number(e?.status) || 0;
        if (status === 400 && e?.data?.key) {
          // A chave já existe na conta: um envio anterior chegou, só a resposta se perdeu.
          await st.putFile({ ...row, state: 'sent', error: undefined });
        } else if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
          held.add(row.key);
          await st.putFile({ ...row, error: e?.message || 'O servidor recusou o arquivo.' });
        } else {
          files.online = false;
          retry = setTimeout(kick, 15_000);
          break;
        }
      }
      await refresh();
    }
  } finally {
    running = false;
    files.sending = null;
    await refresh();
  }
}

/* -------------------------------------------------------------- limpeza */

/**
 * Apaga do dispositivo as imagens que nenhum widget cita há mais de 7 dias. Imagens que
 * ainda iam subir também saem: o servidor apagaria do mesmo jeito.
 */
export async function cleanupLocal() {
  const st = await localStore();
  const all = JSON.stringify(Object.values($state.snapshot(desk.widgets)).map((w) => w.data));
  const now = Date.now();
  let n = 0;
  for (const f of await st.fileInfos(files.scope)) {
    if (now - f.created < GRACE || all.includes(f.key)) continue;
    await st.delFile(files.scope, f.key);
    const u = urls.get(f.key);
    if (u) URL.revokeObjectURL(u.url);
    urls.delete(f.key);
    n++;
  }
  if (n) await refresh();
  return n;
}

/* ---------------------------------------------------------------- backup */

/** Chaves de imagens desta mesa/conta que algum widget cita (para levar no backup). */
export async function citedImageKeys(texts: string[]): Promise<string[]> {
  const keys = new Set<string>();
  const st = await localStore();
  // Só imagens: o backup não leva documentos (PDFs ficam na conta ou no Google Drive).
  for (const f of await st.fileInfos(files.scope)) if (!isDoc(f.mime)) keys.add(f.key);
  const pb = client();
  if (files.account && pb) {
    try {
      for (const r of await pb.collection('files').getFullList({ fields: 'key,kind', filter: 'kind != "doc"', requestKey: null })) keys.add(r.key);
    } catch {}
  }
  const all = texts.join('\n');
  return [...keys].filter((k) => all.includes(k));
}

/** Os bytes originais de uma imagem, do dispositivo ou do servidor. */
export async function imageBlob(key: string): Promise<{ blob: Blob; w: number; h: number; name: string } | null> {
  const st = await localStore();
  const row = await st.getFile(files.scope, key);
  if (row && (row.state !== 'cached' || row.full)) return { blob: row.blob, w: row.w, h: row.h, name: row.name ?? '' };
  const url = await imageUrl(key, true);
  if (!url) return row ? { blob: row.blob, w: row.w, h: row.h, name: row.name ?? '' } : null;
  try {
    const blob = await (await fetch(url)).blob();
    return { blob, w: row?.w ?? 0, h: row?.h ?? 0, name: row?.name ?? '' };
  } catch {
    return null;
  }
}

/**
 * Importação de backup (0.7.0): guarda o PDF com a chave que a referência ou o widget cita.
 * Se ele já está aqui, nada muda; com conta, entra na fila de envio ao servidor. Devolve true
 * quando o PDF era novo.
 */
export async function importDocument(key: string, input: Blob, name = ''): Promise<boolean> {
  if (!/^[a-z0-9]{6,40}$/.test(key)) return false;
  if (!(await looksLikePdf(input))) return false;
  const st = await localStore();
  if (await st.getFile(files.scope, key)) return false;
  const blob = input.type === PDF ? input : new Blob([input], { type: PDF });
  await st.putFile({
    scope: files.scope, key, blob, mime: PDF, size: blob.size, w: 0, h: 0,
    created: Date.now(), state: files.account ? 'pending' : 'local', name: safeName(name || 'documento.pdf')
  });
  await refresh();
  kick();
  return true;
}

/**
 * Importação de backup: guarda a imagem com a chave que os widgets citam. Se ela já está aqui,
 * nada muda; com conta, entra na fila de envio (se o servidor já a tem, o envio só confirma).
 * Devolve true quando a imagem era nova.
 */
export async function importImage(key: string, input: Blob, name = ''): Promise<boolean> {
  if (!/^[a-z0-9]{6,40}$/.test(key)) return false;
  const st = await localStore();
  if (await st.getFile(files.scope, key)) return false;
  const img = await prepare(input);
  await st.putFile({
    scope: files.scope, key, blob: img.blob, mime: img.mime, size: img.blob.size, w: img.w, h: img.h,
    created: Date.now(), state: files.account ? 'pending' : 'local', name: name.slice(0, 80)
  });
  await refresh();
  kick();
  return true;
}
