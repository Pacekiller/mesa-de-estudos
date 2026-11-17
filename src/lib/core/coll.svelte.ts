import type PocketBase from 'pocketbase';
import type { RecordModel } from 'pocketbase';
import { localStore } from './localstore';
import { toast } from '../ui/dialogs.svelte';
import { quiet } from './sync';

/**
 * Coleção pequena da conta, sincronizada como os widgets: mesas e, nas próximas partes da
 * fase 4, ideias, tags e itens do mapa global.
 *
 * - Sem conta: guarda no dispositivo (escopo `local#<nome>`).
 * - Com conta: grava no servidor; o que não subiu fica em pendências no dispositivo e sobe
 *   quando a rede voltar; a cópia `cache:<conta>#<nome>` abre a coleção sem rede; as
 *   alterações de outro dispositivo chegam por tempo real.
 *
 * Cada registro tem `id` (a chave dentro da conta) e `updatedAt`. Conflitos se resolvem por
 * registro: vale a alteração mais recente.
 */
export interface KRec {
  id: string;
  updatedAt: number;
}

interface Outbox<T> {
  items: Record<string, T>;
  deleted: string[];
}

/** Como um registro vira corpo do servidor e volta. `key`, `owner` e `clientUpdated` são da coleção. */
export interface ServerShape<T extends KRec> {
  toBody(r: T): Record<string, unknown>;
  fromRow(r: RecordModel): T;
}

export class Coll<T extends KRec> {
  items = $state<Record<string, T>>({});
  loaded = $state(false);

  private mode: 'none' | 'local' | 'server' = 'none';
  private scope = '';
  private dirty = new Set<string>();
  private inflight = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setInterval> | undefined;
  private failed = false;
  private writes: Promise<void> = Promise.resolve();
  private offs: (() => void)[] = [];
  private closed = false;

  private pb: PocketBase | null = null;
  private owner = '';
  private ids = new Map<string, string>();
  private outKey = '';

  constructor(
    readonly name: string,
    private norm: (r: any) => T,
    private shape: ServerShape<T>
  ) {}

  /* ------------------------------ abrir ------------------------------ */

  async openLocal() {
    this.close();
    this.closed = false;
    this.mode = 'local';
    this.scope = `local#${this.name}`;
    const store = await localStore();
    this.items = Object.fromEntries(((await store.widgets(this.scope)) as unknown as T[]).map((r) => [r.id, this.norm(r)]));
    this.loaded = true;
  }

  /**
   * Abre a coleção da conta. Devolve `known: true` quando a lista veio do servidor (ou da cópia
   * local) e é confiável para criar registros que faltam (ex.: a mesa principal).
   */
  async openServer(pb: PocketBase, owner: string): Promise<{ offline: boolean; known: boolean }> {
    this.close();
    this.closed = false;
    this.mode = 'server';
    this.pb = pb;
    this.owner = owner;
    this.scope = `cache:${owner}#${this.name}`;
    this.outKey = `outbox:${owner}#${this.name}`;
    const store = await localStore();
    const out = (await store.get<Outbox<T>>(this.outKey)) ?? { items: {}, deleted: [] };
    let rows: T[];
    let offline = false;
    let known = true;
    try {
      rows = await this.load();
    } catch {
      offline = true;
      rows = (await store.widgets(this.scope)) as unknown as T[];
      known = rows.length > 0;
    }
    const map = new Map(rows.map((r) => [r.id, this.norm(r)]));
    const dirty: string[] = [];
    for (const r of Object.values(out.items)) {
      const cur = map.get(r.id);
      if (!cur || r.updatedAt >= cur.updatedAt) {
        map.set(r.id, this.norm(r));
        dirty.push(r.id);
      }
    }
    for (const id of out.deleted) {
      map.delete(id);
      dirty.push(id);
    }
    this.items = Object.fromEntries(map);
    this.loaded = true;
    dirty.forEach((id) => this.dirty.add(id));
    if (dirty.length) this.schedule();
    if (offline) this.waitForNetwork();
    else void this.listen();
    return { offline, known };
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.retry);
    this.offs.forEach(quiet);
    this.offs = [];
    this.dirty.clear();
    this.loaded = false;
    this.mode = 'none';
  }

  /* ----------------------------- alterar ----------------------------- */

  get list(): T[] {
    return Object.values(this.items);
  }

  /** Grava um registro novo ou trocado por inteiro. */
  put(r: T) {
    this.items[r.id] = r;
    this.touch(r.id);
  }

  /** Marca um registro alterado no lugar (os registros em `items` são reativos). */
  touch(id: string) {
    const r = this.items[id];
    if (r) r.updatedAt = Date.now();
    this.dirty.add(id);
    this.schedule();
  }

  remove(id: string) {
    delete this.items[id];
    this.dirty.add(id);
    this.schedule();
  }

  /** Põe um registro só na memória, sem gravar (ex.: padrão enquanto a lista real não chegou). */
  assume(r: T) {
    if (!this.items[r.id]) this.items[r.id] = r;
  }

  isPending = (id: string) => this.dirty.has(id) || this.inflight.has(id);

  /** Troca tudo (importação de backup). */
  replaceAll(list: T[]) {
    const next = Object.fromEntries(list.map((r) => [r.id, this.norm(r)]));
    for (const id of Object.keys(this.items)) if (!next[id]) this.dirty.add(id);
    this.items = next;
    for (const id of Object.keys(next)) this.dirty.add(id);
    this.schedule();
  }

  snapshot(): T[] {
    return Object.values($state.snapshot(this.items)) as T[];
  }

  /* ----------------------------- gravar ----------------------------- */

  private schedule(ms = 600) {
    if (this.mode === 'none') return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  flushNow() {
    clearTimeout(this.timer);
    this.persist();
    void this.flush();
  }

  private async flush() {
    this.failed = false;
    await Promise.all([...this.dirty].map((id) => this.push(id)));
    this.persist();
    if (this.failed) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.flush(), 5000);
    }
  }

  private async push(id: string) {
    if (this.inflight.has(id)) return;
    this.dirty.delete(id);
    this.inflight.add(id);
    const r = this.items[id] ? ($state.snapshot(this.items[id]) as T) : null;
    try {
      if (this.mode === 'local') {
        const store = await localStore();
        if (r) await store.putWidget(this.scope, r as any);
        else await store.delWidget(this.scope, id);
      } else if (this.mode === 'server') {
        if (r) await this.save(r);
        else await this.del(id);
      }
    } catch (e: any) {
      const status = Number(e?.status) || 0;
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        toast(`Não foi possível gravar na conta: ${e?.response?.message || 'o servidor recusou a gravação.'}`);
      } else {
        this.failed = true;
        this.dirty.add(id);
      }
    }
    this.inflight.delete(id);
    if (this.dirty.has(id) && !this.failed) this.schedule();
  }

  /** Conta: guarda as pendências e, sem pendências, a cópia para abrir sem rede. */
  private persist() {
    if (this.mode !== 'server') return;
    const ids = [...new Set([...this.dirty, ...this.inflight])];
    const out: Outbox<T> | null = ids.length
      ? {
          items: Object.fromEntries(ids.filter((id) => this.items[id]).map((id) => [id, $state.snapshot(this.items[id]) as T])),
          deleted: ids.filter((id) => !this.items[id])
        }
      : null;
    const all = ids.length ? null : this.snapshot();
    const outKey = this.outKey;
    const scope = this.scope;
    this.writes = this.writes.then(async () => {
      try {
        const store = await localStore();
        if (out) await store.set(outKey, out);
        else await store.del(outKey);
        if (all) await store.replaceWidgets(scope, all as any);
      } catch {}
    });
  }

  /* ----------------------------- servidor ----------------------------- */

  private col() {
    return this.pb!.collection(this.name);
  }

  private async load(): Promise<T[]> {
    const rows = await this.col().getFullList({ requestKey: null });
    this.ids = new Map(rows.map((r) => [r.key, r.id]));
    return rows.map((r) => this.norm(this.shape.fromRow(r)));
  }

  private async lookup(key: string): Promise<string | null> {
    try {
      const r = await this.col().getFirstListItem(this.pb!.filter('key = {:k}', { k: key }), { requestKey: null });
      this.ids.set(key, r.id);
      return r.id;
    } catch (e: any) {
      if (e?.status === 404) return null;
      throw e;
    }
  }

  private async save(r: T) {
    const changes = { ...this.shape.toBody(r), clientUpdated: r.updatedAt };
    let rid = this.ids.get(r.id);
    if (rid) {
      try {
        await this.col().update(rid, changes, { requestKey: null });
        return;
      } catch (e: any) {
        if (e?.status !== 404) throw e;
        this.ids.delete(r.id);
      }
    }
    try {
      const rec = await this.col().create({ ...changes, owner: this.owner, key: r.id }, { requestKey: null });
      this.ids.set(r.id, rec.id);
    } catch (e: any) {
      if (e?.status !== 400) throw e;
      rid = (await this.lookup(r.id)) ?? undefined;
      if (!rid) throw e;
      await this.col().update(rid, changes, { requestKey: null });
    }
  }

  private async del(key: string) {
    const rid = this.ids.get(key) ?? (await this.lookup(key));
    if (!rid) return;
    try {
      await this.col().delete(rid, { requestKey: null });
    } catch (e: any) {
      if (e?.status !== 404) throw e;
    }
    this.ids.delete(key);
  }

  private apply(r: T) {
    const cur = this.items[r.id];
    if (cur) Object.assign(cur, r);
    else this.items[r.id] = r;
  }

  /** Compara com o servidor e aplica o que mudou por lá. */
  async refresh() {
    if (this.mode !== 'server') return;
    const rows = await this.load();
    const ids = new Set(rows.map((r) => r.id));
    for (const r of rows) {
      if (this.isPending(r.id)) continue;
      const cur = this.items[r.id];
      if (!cur || r.updatedAt > cur.updatedAt) this.apply(r);
    }
    for (const id of Object.keys(this.items)) if (!ids.has(id) && !this.isPending(id)) delete this.items[id];
  }

  private waitForNetwork() {
    this.retry = setInterval(async () => {
      if (this.closed) return;
      try {
        await this.refresh();
        clearInterval(this.retry);
        this.retry = undefined;
        if (this.dirty.size) this.schedule(0);
        void this.listen();
      } catch {}
    }, 10000);
  }

  private async listen() {
    try {
      let connects = 0;
      const offConnect = await this.pb!.realtime.subscribe('PB_CONNECT', () => {
        if (connects++ > 0) void this.refresh().catch(() => {});
      });
      const off = await this.col().subscribe('*', (e) => {
        if (this.closed) return;
        const r = this.norm(this.shape.fromRow(e.record));
        if (e.action === 'delete') this.ids.delete(r.id);
        else this.ids.set(r.id, e.record.id);
        if (this.isPending(r.id)) return;
        if (e.action === 'delete') {
          delete this.items[r.id];
          return;
        }
        const cur = this.items[r.id];
        if (!cur || r.updatedAt > cur.updatedAt) this.apply(r);
      });
      this.offs.push(offConnect, off);
    } catch {}
  }
}
