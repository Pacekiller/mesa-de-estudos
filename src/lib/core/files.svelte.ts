import { localStore, type FileInfo, type FileRow } from './localstore';
import { client } from './session.svelte';
import { desk } from './desk.svelte';
import { uid } from './util';

/**
 * Imagens da mesa.
 *
 * O widget guarda só a chave da imagem; os bytes ficam à parte:
 * - sem conta, no IndexedDB do dispositivo (escopo "local");
 * - com conta, no servidor (coleção files, protegida), com uma cópia no dispositivo.
 *   Uma imagem colada sem rede fica na fila e sobe quando a conexão volta.
 *
 * Para mostrar, imageUrl(chave) devolve um endereço local (blob:) — do original, se este
 * dispositivo o tem, ou da versão de tela baixada do servidor.
 */

export const MAX_BYTES = 15 * 1024 * 1024;
/** Lado maior acima do qual a imagem é reduzida antes de guardar. */
const MAX_SIDE = 3200;
/** Imagens que nenhum widget cita ficam este tempo antes de serem apagadas (cobre o desfazer). */
const GRACE = 7 * 86_400_000;
const OK_MIME = /^image\/(png|jpeg|webp|gif)$/;

export const files = $state({
  scope: 'local',
  account: false,
  /** Com conta: bytes guardados no servidor (dados dos widgets e imagens) e o limite. */
  server: null as null | { data: number; files: number; limit: number },
  /** Bytes de imagens deste escopo guardados no dispositivo. */
  local: 0,
  /** Estimativa do navegador para todo o armazenamento da aplicação. */
  device: null as null | { usage: number; quota: number },
  pending: [] as FileInfo[],
  sending: null as null | { key: string; loaded: number; total: number },
  /** false quando o último envio falhou por falta de rede. */
  online: true
});

let ownerId = '';
const urls = new Map<string, { url: string; full: boolean }>();
const loading = new Map<string, Promise<string | null>>();

const ext = (mime: string) => ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' })[mime] ?? 'png';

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
    const screen = !full && rec.width > 1600 && rec.mime !== 'image/gif';
    const res = await fetch(pb.files.getURL(rec, rec.file, { token, ...(screen ? { thumb: '1600x0' } : {}) }));
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    await st.putFile({
      scope: files.scope, key, blob, mime: blob.type || rec.mime, size: blob.size, w: rec.width, h: rec.height,
      created: Date.parse(rec.created) || Date.now(), state: 'cached', full: !screen
    });
    void refresh();
    return setUrl(key, blob, !screen);
  } catch {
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
          await st.putFile({ ...row, error: e?.message || 'O servidor recusou a imagem.' });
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
  for (const f of await st.fileInfos(files.scope)) keys.add(f.key);
  const pb = client();
  if (files.account && pb) {
    try {
      for (const r of await pb.collection('files').getFullList({ fields: 'key', requestKey: null })) keys.add(r.key);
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
