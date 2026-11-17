import type PocketBase from 'pocketbase';
import type { Backend, WidgetRec } from './types';

const LS_KEY = 'mesa:v1:widgets';

/** Guarda a mesa no próprio dispositivo (navegador ou app instalado). */
export class LocalBackend implements Backend {
  kind = 'local' as const;
  private cache: Record<string, WidgetRec> = {};

  /** true quando nunca houve mesa neste dispositivo. */
  static isFirstRun(): boolean {
    try {
      return localStorage.getItem(LS_KEY) === null;
    } catch {
      return true;
    }
  }

  async load(): Promise<WidgetRec[]> {
    try {
      this.cache = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {};
    } catch {
      this.cache = {};
    }
    return Object.values(this.cache);
  }

  private write() {
    localStorage.setItem(LS_KEY, JSON.stringify(this.cache));
  }

  async save(w: WidgetRec) {
    this.cache[w.id] = w;
    this.write();
  }

  async remove(id: string) {
    delete this.cache[id];
    this.write();
  }
}

/** Converte um registro da coleção `widgets` no formato usado pela mesa. */
export function toRec(r: any): WidgetRec {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    x: r.x,
    y: r.y,
    w: r.w,
    h: r.h,
    z: r.z,
    closed: !!r.closed,
    data: r.data ?? {},
    updatedAt: r.clientUpdated || 0
  };
}

/** Guarda a mesa na conta do usuário, no servidor PocketBase. */
export class PocketBackend implements Backend {
  kind = 'server' as const;
  private known = new Set<string>();

  constructor(
    private pb: PocketBase,
    private owner: string
  ) {}

  async load(): Promise<WidgetRec[]> {
    const rows = await this.pb.collection('widgets').getFullList({ requestKey: null });
    this.known = new Set(rows.map((r) => r.id));
    return rows.map(toRec);
  }

  async save(w: WidgetRec) {
    const body = {
      owner: this.owner,
      type: w.type,
      title: w.title,
      x: w.x,
      y: w.y,
      w: w.w,
      h: w.h,
      z: w.z,
      closed: w.closed,
      data: w.data,
      clientUpdated: w.updatedAt
    };
    const col = this.pb.collection('widgets');
    // `known` pode estar incompleto quando a mesa abriu sem rede: tenta o outro caminho.
    if (this.known.has(w.id)) {
      try {
        await col.update(w.id, body, { requestKey: null });
        return;
      } catch (e: any) {
        if (e?.status !== 404) throw e;
      }
    }
    try {
      await col.create({ id: w.id, ...body }, { requestKey: null });
    } catch (e: any) {
      if (e?.status !== 400 || this.known.has(w.id)) throw e;
      await col.update(w.id, body, { requestKey: null });
    }
    this.known.add(w.id);
  }

  async remove(id: string) {
    try {
      await this.pb.collection('widgets').delete(id, { requestKey: null });
    } catch (e: any) {
      if (e?.status !== 404) throw e;
    }
    this.known.delete(id);
  }
}
