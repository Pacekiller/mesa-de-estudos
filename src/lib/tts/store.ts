/**
 * Arquivos do modelo de voz guardados neste dispositivo (IndexedDB "mesa-tts"), usados tanto
 * pela página quanto pelo worker de síntese. Não sincronizam: cada dispositivo baixa uma vez.
 */

export const MODEL_ID = 'supertonic-3@aafc6e3';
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

/** Apaga tudo (este modelo e versões antigas). */
export const clearFiles = () => tx('readwrite', (s) => s.clear());
