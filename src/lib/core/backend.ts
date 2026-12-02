import type PocketBase from 'pocketbase';
import type { RecordModel } from 'pocketbase';
import { MAIN_DESK, type Backend, type Place, type WidgetRec } from './types';
import { localStore } from './localstore';

/** Completa campos que registros antigos não têm. */
export function normalize(w: WidgetRec): WidgetRec {
  const places: Record<string, Place> = {};
  if (w.places && typeof w.places === 'object' && !Array.isArray(w.places)) {
    for (const [k, p] of Object.entries(w.places)) {
      if (p && typeof p === 'object') places[k] = { x: +p.x || 0, y: +p.y || 0, w: +p.w || 300, h: +p.h || 240, z: +p.z || 1 };
    }
  }
  return {
    ...w,
    closed: !!w.closed,
    kept: w.kept ?? !!w.closed,
    desk: typeof w.desk === 'string' && w.desk ? w.desk : MAIN_DESK,
    permanent: !!w.permanent && !w.global,
    global: !!w.global,
    hiddenIn: Array.isArray(w.hiddenIn) ? w.hiddenIn.filter((k) => typeof k === 'string') : [],
    places,
    mentions: Array.isArray(w.mentions) ? w.mentions.filter((k) => typeof k === 'string') : [],
    gone: !!w.gone,
    heir: typeof w.heir === 'string' ? w.heir : '',
    toolsHidden: !!w.toolsHidden
  };
}

/** Guarda a mesa no próprio dispositivo (navegador ou app instalado). */
export class LocalBackend implements Backend {
  kind = 'local' as const;

  /** true quando nunca houve mesa neste dispositivo. */
  static async isFirstRun(): Promise<boolean> {
    return !(await (await localStore()).get('local:started'));
  }

  static async markStarted() {
    await (await localStore()).set('local:started', true);
  }

  async load(): Promise<WidgetRec[]> {
    return (await (await localStore()).widgets('local')).map(normalize);
  }

  async save(w: WidgetRec) {
    await (await localStore()).putWidget('local', w);
  }

  async remove(id: string) {
    await (await localStore()).delWidget('local', id);
  }
}

/**
 * Converte um registro da coleção `widgets` no formato usado pela mesa.
 * O identificador do widget na mesa é a chave dele dentro da conta (`key`), não o id do
 * registro no servidor: assim um backup de outra conta nunca colide com registros alheios.
 */
export function toRec(r: any): WidgetRec {
  return normalize({
    id: r.key || r.id,
    type: r.type,
    title: r.title,
    x: r.x,
    y: r.y,
    w: r.w,
    h: r.h,
    z: r.z,
    closed: !!r.closed,
    kept: r.kept,
    data: r.data ?? {},
    updatedAt: r.clientUpdated || 0,
    desk: r.desk,
    permanent: !!r.permanent,
    global: !!r.global,
    hiddenIn: r.hiddenIn,
    places: r.places,
    mentions: r.mentions,
    gone: !!r.gone,
    heir: r.heir,
    toolsHidden: !!r.toolsHidden
  });
}

/** Guarda a mesa na conta do usuário, no servidor PocketBase. */
export class PocketBackend implements Backend {
  kind = 'server' as const;
  /** chave do widget na conta → id do registro no servidor */
  private ids = new Map<string, string>();

  constructor(
    private pb: PocketBase,
    private owner: string
  ) {}

  /** Anota o id de servidor de um registro recebido (carga ou tempo real). */
  remember(r: RecordModel) {
    this.ids.set(r.key || r.id, r.id);
  }
  forget(key: string) {
    this.ids.delete(key);
  }

  async load(): Promise<WidgetRec[]> {
    const rows = await this.pb.collection('widgets').getFullList({ requestKey: null });
    this.ids = new Map(rows.map((r) => [r.key || r.id, r.id]));
    return rows.map(toRec);
  }

  /** Procura no servidor o registro de uma chave (quando ele não foi visto nesta sessão). */
  private async lookup(key: string): Promise<string | null> {
    try {
      const r = await this.pb
        .collection('widgets')
        .getFirstListItem(this.pb.filter('key = {:k}', { k: key }), { requestKey: null });
      this.remember(r);
      return r.id;
    } catch (e: any) {
      if (e?.status === 404) return null;
      throw e;
    }
  }

  async save(w: WidgetRec) {
    const body = {
      owner: this.owner,
      key: w.id,
      type: w.type,
      title: w.title,
      x: w.x,
      y: w.y,
      w: w.w,
      h: w.h,
      z: w.z,
      closed: w.closed,
      kept: w.kept,
      data: w.data,
      clientUpdated: w.updatedAt,
      desk: w.desk,
      permanent: w.permanent,
      global: w.global,
      hiddenIn: w.hiddenIn,
      places: w.places,
      mentions: w.mentions,
      gone: w.gone,
      heir: w.heir,
      toolsHidden: w.toolsHidden
    };
    const col = this.pb.collection('widgets');
    const { key: _key, owner: _owner, ...changes } = body;
    let rid = this.ids.get(w.id);
    if (rid) {
      try {
        await col.update(rid, changes, { requestKey: null });
        return;
      } catch (e: any) {
        if (e?.status !== 404) throw e;
        this.ids.delete(w.id);
      }
    }
    try {
      const r = await col.create(body, { requestKey: null });
      this.remember(r);
    } catch (e: any) {
      // A chave já existe (a mesa abriu sem rede, ou o envio anterior chegou sem resposta).
      if (e?.status !== 400) throw e;
      rid = (await this.lookup(w.id)) ?? undefined;
      if (!rid) throw e;
      await col.update(rid, changes, { requestKey: null });
    }
  }

  async remove(key: string) {
    const rid = this.ids.get(key) ?? (await this.lookup(key));
    if (!rid) return;
    try {
      await this.pb.collection('widgets').delete(rid, { requestKey: null });
    } catch (e: any) {
      if (e?.status !== 404) throw e;
    }
    this.ids.delete(key);
  }
}
