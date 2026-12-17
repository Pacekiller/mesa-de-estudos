import type PocketBase from 'pocketbase';
import type { WidgetRec } from './types';
import { normalize } from './backend';
import { toast } from '../ui/dialogs.svelte';
import { quiet } from './sync';
import { setImageOverride } from './files.svelte';

/**
 * Amigos e mesas compartilhadas em somente leitura (só com conta).
 *
 * - Amizade: pedido pelo e-mail de quem já tem conta; a outra pessoa aceita; qualquer um desfaz.
 * - Compartilhar: a dona escolhe a mesa, o amigo e a validade; revoga quando quiser.
 * - Quem recebe abre a mesa num modo só de leitura, que se atualiza ao vivo. A leitura passa
 *   pelas rotas /api/mesa/shared/..., e o servidor confere amizade, validade e o que aparece.
 */
export interface Friend {
  id: string;
  status: 'pending' | 'accepted';
  outgoing: boolean;
  user: string;
  name: string;
  email: string;
}
export interface MyShare {
  id: string;
  desk: string;
  friend: string;
  friendName: string;
  expires: string;
}
export interface ShareWithMe {
  id: string;
  desk: string;
  deskName: string;
  ownerName: string;
  expires: string;
}
export interface AuditRow {
  id: string;
  event: string;
  friendName: string;
  ownerName: string;
  desk: string;
  deskName: string;
  created: string;
  expires: string;
}

export const social = $state({
  ready: false,
  friends: [] as Friend[],
  mine: [] as MyShare[],
  withMe: [] as ShareWithMe[]
});

/** Diálogo aberto: amigos, ou compartilhar a mesa de chave X ("share:X"). */
export const socialUi = $state({ which: '' as '' | 'friends' | `share:${string}` });

/** Mesa compartilhada aberta (somente leitura), ou null. */
export const shared = $state({
  open: null as null | {
    id: string;
    desk: string;
    deskName: string;
    ownerName: string;
    expires: string;
    widgets: Record<string, WidgetRec>;
  },
  loading: false
});

let pb: PocketBase | null = null;
let offs: (() => void)[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let sharedTimer: ReturnType<typeof setTimeout> | undefined;

export async function startSocial(client: PocketBase) {
  stopSocial();
  pb = client;
  await reload();
  social.ready = true;
  try {
    offs.push(await pb.collection('friendships').subscribe('*', () => reloadSoon()));
    offs.push(await pb.collection('desk_shares').subscribe('*', () => reloadSoon()));
    // Avisos do servidor sobre as mesas compartilhadas comigo (mudaram, ou foram revogadas).
    offs.push(
      await pb.realtime.subscribe('mesa_share', (e: { share?: string; kind?: string }) => {
        reloadSoon();
        if (!shared.open || e?.share !== shared.open.id) return;
        if (e.kind === 'revoked') {
          toast(`O compartilhamento da mesa “${shared.open.deskName}” terminou.`);
          closeShared();
        } else {
          clearTimeout(sharedTimer);
          sharedTimer = setTimeout(() => void refreshShared(), 300);
        }
      })
    );
  } catch {}
}

export function stopSocial() {
  offs.forEach(quiet);
  offs = [];
  pb = null;
  social.ready = false;
  social.friends = [];
  social.mine = [];
  social.withMe = [];
  closeShared();
}

function reloadSoon() {
  clearTimeout(timer);
  timer = setTimeout(() => void reload(), 250);
}

export async function reload() {
  if (!pb) return;
  try {
    const [f, s] = await Promise.all([
      pb.send<Friend[]>('/api/mesa/friends', { method: 'GET', requestKey: null }),
      pb.send<{ mine: MyShare[]; withMe: ShareWithMe[] }>('/api/mesa/shares', { method: 'GET', requestKey: null })
    ]);
    social.friends = f;
    social.mine = s.mine;
    social.withMe = s.withMe;
  } catch {}
}

const why = (e: any, fallback: string) => e?.response?.message || fallback;

export async function requestFriend(email: string): Promise<string> {
  if (!pb) return 'Sem conexão com o servidor.';
  try {
    const r = await pb.send<{ status: string }>('/api/mesa/friends', { method: 'POST', body: { email } });
    await reload();
    return r.status === 'accepted' ? 'Vocês agora são amigos (a outra pessoa já tinha pedido).' : 'Pedido enviado. Se houver uma conta com esse e-mail neste servidor, a pessoa vê o pedido na tela de amigos; quando ela aceitar, ela aparece aqui.';
  } catch (e) {
    throw new Error(why(e, 'Não foi possível enviar o pedido.'));
  }
}

export async function acceptFriend(id: string) {
  await pb!.send(`/api/mesa/friends/${id}/accept`, { method: 'POST' });
  await reload();
}

/** Recusa, cancela ou desfaz (desfazer revoga os compartilhamentos entre os dois). */
export async function dropFriend(id: string) {
  await pb!.collection('friendships').delete(id);
  await reload();
}

export type Validity = { days: number } | { until: string } | { permanent: true };

export async function shareDesk(desk: string, friend: string, v: Validity) {
  try {
    await pb!.send('/api/mesa/shares', { method: 'POST', body: { desk, friend, ...v } });
  } catch (e) {
    throw new Error(why(e, 'Não foi possível compartilhar.'));
  }
  await reload();
}

/** Dona revoga, ou amigo sai. */
export async function dropShare(id: string) {
  await pb!.collection('desk_shares').delete(id);
  await reload();
}

export async function shareHistory(desk: string): Promise<AuditRow[]> {
  if (!pb) return [];
  try {
    return (await pb.collection('share_audit').getList(1, 20, { filter: pb.filter('desk = {:d}', { d: desk }), sort: '-created' })).items as unknown as AuditRow[];
  } catch {
    return [];
  }
}

/* ------------------------------------------------- mesa compartilhada aberta */

interface SharedResponse {
  share: { id: string; desk: string; expires: string };
  deskName: string;
  ownerName: string;
  widgets: (Partial<WidgetRec> & { id: string; updated: number })[];
}

export async function openShared(id: string) {
  if (!pb) return;
  shared.loading = true;
  try {
    const r = await pb.send<SharedResponse>(`/api/mesa/shared/${id}`, { method: 'GET', requestKey: null });
    if (!shared.open || shared.open.id !== id) revokeUrls();
    setImageOverride(sharedImageUrl);
    shared.open = {
      id,
      desk: r.share.desk,
      deskName: r.deskName,
      ownerName: r.ownerName,
      expires: r.share.expires,
      widgets: Object.fromEntries(
        r.widgets.map((w) => [
          w.id,
          normalize({ ...(w as WidgetRec), closed: !!w.gone, kept: true, desk: r.share.desk, permanent: false, global: false, hiddenIn: [], places: {}, updatedAt: w.updated })
        ])
      )
    };
  } catch {
    toast('Esta mesa não está mais compartilhada com você.');
    shared.open = null;
    void reload();
  } finally {
    shared.loading = false;
  }
}

async function refreshShared() {
  if (shared.open) await openShared(shared.open.id);
}

export function closeShared() {
  shared.open = null;
  setImageOverride(null);
  revokeUrls();
}

/* Imagens da mesa compartilhada: baixadas pela rota do compartilhamento. */
const urls = new Map<string, string>();
function revokeUrls() {
  urls.forEach((u) => URL.revokeObjectURL(u));
  urls.clear();
}
export async function sharedImageUrl(key: string): Promise<string | null> {
  if (!pb || !shared.open) return null;
  const k = `${shared.open.id}/${key}`;
  if (urls.has(k)) return urls.get(k)!;
  try {
    const res = await fetch(pb.buildURL(`/api/mesa/shared/${shared.open.id}/file/${key}`), { headers: { Authorization: pb.authStore.token } });
    if (!res.ok) return null;
    const u = URL.createObjectURL(await res.blob());
    urls.set(k, u);
    return u;
  } catch {
    return null;
  }
}
