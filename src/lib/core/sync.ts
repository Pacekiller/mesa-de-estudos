import type PocketBase from 'pocketbase';
import { PocketBackend, toRec } from './backend';
import { applyRemote, applyRemoteDelete, desk, isPending, setPersist, type Pending } from './desk.svelte';
import { MAIN_DESK, type WidgetRec } from './types';
import { localStore } from './localstore';

/**
 * Sincronização da mesa com a conta.
 *
 * - Pendências: o que ainda não chegou ao servidor fica guardado no dispositivo e é
 *   reenviado quando a rede volta, mesmo depois de fechar e reabrir a aplicação.
 * - Cópia local: a última mesa conhecida permite abrir sem rede.
 * - Ao vivo: alterações feitas em outro dispositivo da mesma conta chegam por tempo real.
 *
 * Conflitos se resolvem por widget: vale a alteração mais recente (updatedAt).
 *
 * O tempo real só acompanha a mesa aberta e os permanentes. Ao trocar de mesa, os widgets
 * da mesa nova são conferidos com o servidor e o filtro do tempo real muda.
 */
interface Outbox {
  widgets: Record<string, WidgetRec>;
  deleted: string[];
}

/** Cancela uma assinatura do tempo real sem deixar erro solto (sem rede, a promessa falha). */
export function quiet(off: (() => unknown) | null | undefined) {
  if (!off) return;
  try {
    void Promise.resolve(off()).catch(() => {});
  } catch {}
}

export class ServerSync {
  private outKey: string;
  private cacheScope: string;
  /** Gravações locais em fila, uma de cada vez, na ordem em que foram pedidas. */
  private writes: Promise<void> = Promise.resolve();
  private unsubscribe: (() => void)[] = [];
  private offWidgets: (() => void) | null = null;
  private listening = false;
  private retry: ReturnType<typeof setInterval> | undefined;
  private connects = 0;
  private closed = false;

  constructor(
    private pb: PocketBase,
    userId: string,
    private remote: PocketBackend,
    private onOnline: (online: boolean) => void
  ) {
    this.outKey = `outbox:${userId}`;
    this.cacheScope = `cache:${userId}`;
  }

  /** Guarda as pendências (sempre) e a cópia da mesa (quando não há pendências). */
  persist = (p: Pending) => {
    const out: Outbox | null =
      p.dirty.length || p.deleted.length
        ? { widgets: Object.fromEntries(p.dirty.map((w) => [w.id, w])), deleted: p.deleted }
        : null;
    this.writes = this.writes.then(async () => {
      try {
        const store = await localStore();
        if (out) await store.set(this.outKey, out);
        else await store.del(this.outKey);
        if (p.all) await store.replaceWidgets(this.cacheScope, p.all);
      } catch {
        // Sem espaço ou sem acesso ao armazenamento: a mesa segue, só não abre sem rede.
      }
    });
  };

  /**
   * Lê a mesa: do servidor, ou da cópia local se não houver rede. Junta as pendências.
   * Devolve null quando não há rede nem cópia local.
   */
  async open(): Promise<{ rows: WidgetRec[]; dirty: string[]; offline: boolean } | null> {
    const store = await localStore();
    const out = (await store.get<Outbox>(this.outKey)) ?? { widgets: {}, deleted: [] };
    let rows: WidgetRec[];
    let offline = false;
    try {
      rows = await this.remote.load();
    } catch {
      offline = true;
      const cache = await store.widgets(this.cacheScope);
      if (!cache.length && !Object.keys(out.widgets).length) return null;
      rows = cache;
    }
    const map = new Map(rows.map((w) => [w.id, w]));
    const dirty: string[] = [];
    for (const w of Object.values(out.widgets)) {
      const r = map.get(w.id);
      if (!r || w.updatedAt >= r.updatedAt) {
        map.set(w.id, w);
        dirty.push(w.id);
      }
    }
    for (const id of out.deleted) {
      map.delete(id);
      dirty.push(id);
    }
    return { rows: [...map.values()], dirty, offline };
  }

  /** Liga a gravação de pendências e o tempo real (ou as tentativas de reconexão). */
  start(offline: boolean) {
    setPersist(this.persist);
    if (offline) this.waitForNetwork();
    else void this.listen();
  }

  private waitForNetwork() {
    this.onOnline(false);
    this.retry = setInterval(async () => {
      if (this.closed) return;
      try {
        await this.refresh();
        clearInterval(this.retry);
        this.retry = undefined;
        this.onOnline(true);
        void this.listen();
      } catch {}
    }, 10000);
  }

  /** Filtro da mesa aberta: os widgets dela, os permanentes e os destacados (globais). */
  private deskFilter(key: string) {
    const extra = key === MAIN_DESK ? ' || desk = ""' : '';
    return this.pb.filter(`desk = {:d}${extra} || permanent = true || global = true`, { d: key });
  }

  private async listen() {
    try {
      const offConnect = await this.pb.realtime.subscribe('PB_CONNECT', () => {
        // Reconexão: pode ter perdido eventos enquanto esteve fora.
        if (this.connects++ > 0) void this.refresh().catch(() => {});
      });
      this.unsubscribe.push(offConnect);
      this.listening = true;
      await this.watchDesk(desk.current);
    } catch {
      // Sem tempo real (proxy sem SSE, por exemplo): a mesa segue funcionando sem ele.
    }
  }

  private async watchDesk(key: string) {
    const old = this.offWidgets;
    this.offWidgets = null;
    quiet(old);
    if (this.closed || !this.listening) return;
    try {
      this.offWidgets = await this.pb.collection('widgets').subscribe(
        '*',
        (e) => {
          if (this.closed) return;
          const w = toRec(e.record);
          const id = w.id;
          if (e.action === 'delete') this.remote.forget(id);
          else this.remote.remember(e.record);
          if (isPending(id)) return; // a alteração local ainda vai subir e é mais nova
          if (e.action === 'delete') {
            if (desk.widgets[id]) applyRemoteDelete(id);
            return;
          }
          const cur = desk.widgets[id];
          if (!cur || w.updatedAt > cur.updatedAt) applyRemote(w);
        },
        { filter: this.deskFilter(key) }
      );
    } catch {}
  }

  /**
   * Troca de mesa: confere os widgets da mesa nova com o servidor (o tempo real não os
   * acompanhava) e passa a ouvir só ela e os permanentes.
   */
  async switchDesk(key: string) {
    if (this.closed) return;
    void this.watchDesk(key);
    try {
      const rows = await this.pb
        .collection('widgets')
        .getFullList({ filter: this.deskFilter(key), requestKey: null });
      if (this.closed || desk.current !== key) return;
      const seen = new Set<string>();
      for (const r of rows) {
        this.remote.remember(r);
        const w = toRec(r);
        seen.add(w.id);
        if (isPending(w.id)) continue;
        const cur = desk.widgets[w.id];
        if (!cur || w.updatedAt > cur.updatedAt) applyRemote(w);
      }
      // Algum widget daqui sumiu do filtro (excluído, ou mudou de mesa em outro dispositivo):
      // a conferência completa decide qual dos dois.
      const gone = Object.values(desk.widgets).some((w) => (w.permanent || w.global || w.desk === key) && !seen.has(w.id) && !isPending(w.id));
      if (gone) await this.refresh();
    } catch {
      // Sem rede: fica com o que já está na memória; a reconexão faz a conferência completa.
    }
  }

  /** Compara a mesa aberta com o servidor e aplica o que mudou por lá. */
  async refresh() {
    const rows = await this.remote.load();
    const ids = new Set(rows.map((r) => r.id));
    for (const w of rows) {
      if (isPending(w.id)) continue;
      const cur = desk.widgets[w.id];
      if (!cur || w.updatedAt > cur.updatedAt) applyRemote(w);
    }
    for (const id of Object.keys(desk.widgets)) if (!ids.has(id) && !isPending(id)) applyRemoteDelete(id);
  }

  close() {
    this.closed = true;
    clearInterval(this.retry);
    quiet(this.offWidgets);
    this.offWidgets = null;
    this.unsubscribe.forEach(quiet);
    this.unsubscribe = [];
    setPersist(null);
  }
}
