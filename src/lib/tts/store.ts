/**
 * Arquivos do modelo de voz guardados neste dispositivo (IndexedDB "mesa-tts"), usados tanto
 * pela página quanto pelo worker de síntese. Não sincronizam: cada dispositivo baixa uma vez.
 */

export const MODEL_ID = 'phonon-40m@1';
const DB = 'mesa-tts';
const STORE = 'files';

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error ?? new Error('IndexedDB indisponível'));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((res, rej) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => res(req.result);
      t.onerror = t.onabort = () => rej(t.error ?? new Error('Falha ao gravar no dispositivo'));
    });
  } finally {
    db.close();
  }
}

const key = (name: string) => `${MODEL_ID}/${name}`;

export const putFile = (name: string, blob: Blob) => tx('readwrite', (s) => s.put(blob, key(name)));
export const getFile = (name: string) => tx<Blob | undefined>('readonly', (s) => s.get(key(name)));

/** Nomes já guardados deste modelo. */
export async function storedNames(): Promise<Set<string>> {
  const keys = (await tx('readonly', (s) => s.getAllKeys())) as string[];
  const p = `${MODEL_ID}/`;
  return new Set(keys.filter((k) => typeof k === 'string' && k.startsWith(p)).map((k) => k.slice(p.length)));
}

/** Apaga arquivos de modelos antigos (como o Supertonic 3 da versão 0.5.0). */
export async function dropOldModels(): Promise<number> {
  const keys = (await tx('readonly', (s) => s.getAllKeys())) as string[];
  const old = keys.filter((k) => typeof k !== 'string' || !k.startsWith(`${MODEL_ID}/`));
  if (old.length) await tx('readwrite', (s) => { let r: IDBRequest = s.delete(old[0]); for (const k of old.slice(1)) r = s.delete(k); return r; });
  return old.length;
}

/** Apaga tudo (este modelo e versões antigas). */
export const clearFiles = () => tx('readwrite', (s) => s.clear());
