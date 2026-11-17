import type PocketBase from 'pocketbase';
import { PocketBackend, toRec } from './backend';
import { applyRemote, applyRemoteDelete, desk, isPending, setPersist, type Pending } from './desk.svelte';
import type { WidgetRec } from './types';

/**
 * Sincronização da mesa com a conta.
 *
 * - Pendências: o que ainda não chegou ao servidor fica guardado no dispositivo e é
 *   reenviado quando a rede volta, mesmo depois de fechar e reabrir a aplicação.
 * - Cópia local: a última mesa conhecida permite abrir sem rede.
 * - Ao vivo: alterações feitas em outro dispositivo da mesma conta chegam por tempo real.
 *
 * Conflitos se resolvem por widget: vale a alteração mais recente (updatedAt).
 */
interface Outbox {
  widgets: Record<string, WidgetRec>;
  deleted: string[];
}

export class ServerSync {
  private outKey: string;
  private cacheKey: string;
  private unsubscribe: (() => void)[] = [];
  private retry: ReturnType<typeof setInterval> | undefined;
  private connects = 0;
  private closed = false;

  constructor(
    private pb: PocketBase,
    userId: string,
    private remote: PocketBackend,
    private onOnline: (online: boolean) => void
  ) {
    this.outKey = `mesa:v1:outbox:${userId}`;
    this.cacheKey = `mesa:v1:cache:${userId}`;
  }

  private read<T>(key: string): T | null {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
      return null;
    }
  }

  /** Guarda as pendências (sempre) e a cópia da mesa (quando cabe). */
  persist = (p: Pending) => {
    try {
      if (p.dirty.length || p.deleted.length) {
        const out: Outbox = { widgets: Object.fromEntries(p.dirty.map((w) => [w.id, w])), deleted: p.deleted };
        localStorage.setItem(this.outKey, JSON.stringify(out));
      } else localStorage.removeItem(this.outKey);
    } catch {}
    if (p.all) {
      try {
        localStorage.setItem(this.cacheKey, JSON.stringify(p.all));
      } catch {
        // Mesa grande demais para a cópia local: sem ela, abrir sem rede não é possível.
        try {
          localStorage.removeItem(this.cacheKey);
        } catch {}
      }
    }
  };

  /**
   * Lê a mesa: do servidor, ou da cópia local se não houver rede. Junta as pendências.
   * Devolve null quando não há rede nem cópia local.
   */
  async open(): Promise<{ rows: WidgetRec[]; dirty: string[]; offline: boolean } | null> {
    const out = this.read<Outbox>(this.outKey) ?? { widgets: {}, deleted: [] };
    let rows: WidgetRec[];
    let offline = false;
    try {
      rows = await this.remote.load();
    } catch {
      offline = true;
      const cache = this.read<WidgetRec[]>(this.cacheKey);
      if (!cache && !Object.keys(out.widgets).length) return null;
      rows = cache ?? [];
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

  private async listen() {
    try {
      const offConnect = await this.pb.realtime.subscribe('PB_CONNECT', () => {
        // Reconexão: pode ter perdido eventos enquanto esteve fora.
        if (this.connects++ > 0) void this.refresh().catch(() => {});
      });
      const offWidgets = await this.pb.collection('widgets').subscribe('*', (e) => {
        if (this.closed) return;
        const id = e.record.id;
        if (isPending(id)) return; // a alteração local ainda vai subir e é mais nova
        if (e.action === 'delete') {
          if (desk.widgets[id]) applyRemoteDelete(id);
          return;
        }
        const w = toRec(e.record);
        const cur = desk.widgets[id];
        if (!cur || w.updatedAt > cur.updatedAt) applyRemote(w);
      });
      this.unsubscribe.push(offConnect, offWidgets);
    } catch {
      // Sem tempo real (proxy sem SSE, por exemplo): a mesa segue funcionando sem ele.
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
    this.unsubscribe.forEach((off) => {
      try {
        off();
      } catch {}
    });
    this.unsubscribe = [];
    setPersist(null);
  }
}
