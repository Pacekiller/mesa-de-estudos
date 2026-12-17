import Dexie, { type Table } from 'dexie';
import type { WidgetRec } from './types';

/**
 * Armazenamento local da aplicação (navegador e app instalado).
 *
 * Toda leitura e gravação de dados no dispositivo passa por esta interface. Hoje ela usa o
 * IndexedDB (via Dexie), que não tem o limite de cerca de 5 MB do localStorage e guarda
 * arquivos binários. Trocar o banco local no futuro é trocar só este módulo.
 *
 * Escopos de widgets:
 *   local          mesa usada sem conta
 *   cache:<conta>  cópia da mesa da conta, para abrir sem rede
 *
 * Escopos de arquivos (imagens):
 *   local          imagens da mesa sem conta
 *   u:<conta>      imagens da conta: as que ainda vão subir e as cópias já baixadas
 *
 * Preferências pequenas e marcadores que precisam ser lidos de forma síncrona (endereço do
 * servidor, detecção de travamento das extensões) continuam no localStorage.
 */
export interface LocalStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  widgets(scope: string): Promise<WidgetRec[]>;
  putWidget(scope: string, w: WidgetRec): Promise<void>;
  delWidget(scope: string, id: string): Promise<void>;
  /** Substitui todos os widgets do escopo pela lista dada. */
  replaceWidgets(scope: string, list: WidgetRec[]): Promise<void>;
  getFile(scope: string, key: string): Promise<FileRow | undefined>;
  putFile(row: FileRow): Promise<void>;
  delFile(scope: string, key: string): Promise<void>;
  /** Arquivos do escopo, sem os bytes (para contas e listas). */
  fileInfos(scope: string): Promise<FileInfo[]>;
  /**
   * Apaga deste dispositivo tudo o que é da conta: cópia da mesa e das listas (cache:<conta>…),
   * alterações por enviar (outbox:<conta>…), marcadores e as imagens e PDFs (u:<conta>).
   */
  purgeAccount(userId: string): Promise<void>;
  /** Quantas alterações e arquivos da conta ainda não subiram ao servidor. */
  pendingFor(userId: string): Promise<number>;
}

/** A chave (ou escopo) pertence à conta: os ids do PocketBase são longos e aleatórios. */
const ofAccount = (k: string, id: string) => !!id && k.includes(id);
/** Itens de uma caixa de saída ({ items, deleted }), para contar o que falta enviar. */
const outboxSize = (v: any) => (v && typeof v === 'object' ? Object.keys(v.items ?? {}).length + (Array.isArray(v.deleted) ? v.deleted.length : 0) : 0);

/**
 * Situação de uma imagem guardada no dispositivo:
 *   local    mesa sem conta; fica só aqui
 *   pending  conta: espera para subir ao servidor
 *   sent     conta: já subiu; este dispositivo guarda o original
 *   cached   conta: cópia baixada do servidor (versão de tela ou original)
 */
export type FileState = 'local' | 'pending' | 'sent' | 'cached';

export interface FileInfo {
  scope: string;
  key: string;
  mime: string;
  size: number;
  w: number;
  h: number;
  created: number;
  state: FileState;
  /** Para cópias baixadas: true quando é o original, e não a versão de tela. */
  full?: boolean;
  name?: string;
  /** Última falha de envio (mensagem para a lista de pendências). */
  error?: string;
  /** Arquivo do Google Drive: id e link (os bytes daqui são uma cópia). */
  driveId?: string;
  driveLink?: string;
}

export interface FileRow extends FileInfo {
  blob: Blob;
}

interface KV {
  key: string;
  value: unknown;
}
interface Row {
  scope: string;
  id: string;
  rec: WidgetRec;
}

class MesaDB extends Dexie {
  kv!: Table<KV, string>;
  widgets!: Table<Row, [string, string]>;
  files!: Table<FileRow, [string, string]>;
  constructor() {
    super('mesa-de-estudos');
    this.version(1).stores({ kv: 'key', widgets: '[scope+id], scope' });
    this.version(2).stores({ kv: 'key', widgets: '[scope+id], scope', files: '[scope+key], scope' });
  }
}

const info = ({ blob: _b, ...rest }: FileRow): FileInfo => rest;

class DexieStore implements LocalStore {
  constructor(private db: MesaDB) {}
  async get<T>(key: string) {
    return (await this.db.kv.get(key))?.value as T | undefined;
  }
  async set(key: string, value: unknown) {
    await this.db.kv.put({ key, value });
  }
  async del(key: string) {
    await this.db.kv.delete(key);
  }
  async widgets(scope: string) {
    return (await this.db.widgets.where('scope').equals(scope).toArray()).map((r) => r.rec);
  }
  async putWidget(scope: string, w: WidgetRec) {
    await this.db.widgets.put({ scope, id: w.id, rec: w });
  }
  async delWidget(scope: string, id: string) {
    await this.db.widgets.delete([scope, id]);
  }
  async replaceWidgets(scope: string, list: WidgetRec[]) {
    await this.db.transaction('rw', this.db.widgets, async () => {
      await this.db.widgets.where('scope').equals(scope).delete();
      await this.db.widgets.bulkPut(list.map((rec) => ({ scope, id: rec.id, rec })));
    });
  }
  async getFile(scope: string, key: string) {
    return this.db.files.get([scope, key]);
  }
  async putFile(row: FileRow) {
    await this.db.files.put(row);
  }
  async delFile(scope: string, key: string) {
    await this.db.files.delete([scope, key]);
  }
  async fileInfos(scope: string) {
    const out: FileInfo[] = [];
    await this.db.files.where('scope').equals(scope).each((r) => {
      out.push(info(r));
    });
    return out;
  }
  async purgeAccount(userId: string) {
    if (!userId) return;
    await this.db.transaction('rw', this.db.kv, this.db.widgets, this.db.files, async () => {
      await this.db.kv.filter((r) => ofAccount(r.key, userId)).delete();
      await this.db.widgets.filter((r) => ofAccount(r.scope, userId)).delete();
      await this.db.files.filter((r) => ofAccount(r.scope, userId)).delete();
    });
  }
  async pendingFor(userId: string) {
    let n = 0;
    await this.db.kv.filter((r) => r.key.startsWith('outbox:' + userId)).each((r) => (n += outboxSize(r.value)));
    n += await this.db.files.where('scope').equals('u:' + userId).filter((r) => r.state === 'pending').count();
    return n;
  }
}

/** Reserva para ambientes sem IndexedDB: guarda só enquanto a página estiver aberta. */
class MemoryStore implements LocalStore {
  private kv = new Map<string, unknown>();
  private rows = new Map<string, Map<string, WidgetRec>>();
  private scope(s: string) {
    if (!this.rows.has(s)) this.rows.set(s, new Map());
    return this.rows.get(s)!;
  }
  async get<T>(key: string) {
    return this.kv.get(key) as T | undefined;
  }
  async set(key: string, value: unknown) {
    this.kv.set(key, value);
  }
  async del(key: string) {
    this.kv.delete(key);
  }
  async widgets(scope: string) {
    return [...this.scope(scope).values()];
  }
  async putWidget(scope: string, w: WidgetRec) {
    this.scope(scope).set(w.id, w);
  }
  async delWidget(scope: string, id: string) {
    this.scope(scope).delete(id);
  }
  async replaceWidgets(scope: string, list: WidgetRec[]) {
    this.rows.set(scope, new Map(list.map((w) => [w.id, w])));
  }
  private fs = new Map<string, FileRow>();
  async getFile(scope: string, key: string) {
    return this.fs.get(scope + '|' + key);
  }
  async putFile(row: FileRow) {
    this.fs.set(row.scope + '|' + row.key, row);
  }
  async delFile(scope: string, key: string) {
    this.fs.delete(scope + '|' + key);
  }
  async fileInfos(scope: string) {
    return [...this.fs.values()].filter((r) => r.scope === scope).map(info);
  }
  async purgeAccount(userId: string) {
    for (const k of [...this.kv.keys()]) if (ofAccount(k, userId)) this.kv.delete(k);
    for (const k of [...this.rows.keys()]) if (ofAccount(k, userId)) this.rows.delete(k);
    for (const [k, r] of [...this.fs]) if (ofAccount(r.scope, userId)) this.fs.delete(k);
  }
  async pendingFor(userId: string) {
    let n = 0;
    for (const [k, v] of this.kv) if (k.startsWith('outbox:' + userId)) n += outboxSize(v);
    for (const r of this.fs.values()) if (r.scope === 'u:' + userId && r.state === 'pending') n++;
    return n;
  }
}

const LEGACY = { widgets: 'mesa:v1:widgets', outbox: 'mesa:v1:outbox:', cache: 'mesa:v1:cache:', exts: 'mesa:v1:exts' };

/** Leva os dados guardados no localStorage pelas versões anteriores para o novo armazenamento. */
async function migrateLegacy(store: LocalStore) {
  if (await store.get('migrated:v1')) return;
  let ls: Storage;
  try {
    ls = localStorage;
  } catch {
    await store.set('migrated:v1', true);
    return;
  }
  const parse = (k: string) => {
    try {
      return JSON.parse(ls.getItem(k) || 'null');
    } catch {
      return null;
    }
  };
  const done: string[] = [];
  const local = parse(LEGACY.widgets);
  if (local && typeof local === 'object') {
    await store.replaceWidgets('local', Object.values(local) as WidgetRec[]);
    await store.set('local:started', true);
    done.push(LEGACY.widgets);
  }
  const exts = parse(LEGACY.exts);
  if (Array.isArray(exts)) {
    await store.set('exts:local', exts);
    done.push(LEGACY.exts);
  }
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (!k) continue;
    if (k.startsWith(LEGACY.outbox)) {
      await store.set('outbox:' + k.slice(LEGACY.outbox.length), parse(k));
      done.push(k);
    } else if (k.startsWith(LEGACY.cache)) {
      const list = parse(k);
      if (Array.isArray(list)) await store.replaceWidgets('cache:' + k.slice(LEGACY.cache.length), list);
      done.push(k);
    }
  }
  await store.set('migrated:v1', true);
  // Só apaga o formato antigo depois de tudo gravado no novo.
  done.forEach((k) => {
    try {
      ls.removeItem(k);
    } catch {}
  });
}

let ready: Promise<LocalStore> | null = null;

/** O armazenamento local, aberto e com os dados antigos já migrados. */
export function localStore(): Promise<LocalStore> {
  ready ??= (async () => {
    let store: LocalStore;
    try {
      const db = new MesaDB();
      await db.open();
      store = new DexieStore(db);
    } catch {
      store = new MemoryStore();
    }
    try {
      await migrateLegacy(store);
    } catch {}
    return store;
  })();
  return ready;
}
