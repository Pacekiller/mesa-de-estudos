import { desk, closeAndSave, forceClose, openWidgets } from '../core/desk.svelte';
import { registerWidget, unregisterWhere } from '../core/registry.svelte';
import { client, session } from '../core/session.svelte';
import { uid } from '../core/util';
import { localStore } from '../core/localstore';
import ExtWidget from './ExtWidget.svelte';
import { LIMITS, Probe, fingerprint, lint, loadTest, parseHeader } from './sandbox';
import { noteKill, setKillHandler } from './watch';

/**
 * Extensões instaladas nesta mesa e as operações sobre elas.
 * Com conta, tudo passa pelas rotas /api/mesa/ext do servidor, que é quem decide.
 * Sem conta (ou como Leitor), a extensão fica só neste dispositivo, sempre em uso limitado.
 */
export type ExtStatus = 'local' | 'pending' | 'approved' | 'rejected';

export interface ExtInfo {
  id: string;
  origin: 'own' | 'catalog' | 'local';
  name: string;
  version: string;
  description: string;
  size: { w: number; h: number };
  code: string;
  licenseName: string;
  licenseText: string;
  status: ExtStatus;
  share: boolean;
  /** Está no catálogo agora. */
  listed: boolean;
  /** Data da retirada do catálogo pelo dono, se houve. */
  withdrawn: string;
  warnings: string[];
  owner?: string;
  installId?: string;
}

export interface AuditRow {
  id: string;
  ext: string;
  extName: string;
  actorName: string;
  event: string;
  detail: Record<string, unknown>;
  created: string;
}

export const exts = $state({ list: [] as ExtInfo[], quarantine: {} as Record<string, number> });

const LOCAL_KEY = 'exts:local'; // no armazenamento local (IndexedDB)
const localList = async () => ((await (await localStore()).get<ExtInfo[]>(LOCAL_KEY)) ?? []);
const saveLocalList = async (list: ExtInfo[]) => (await localStore()).set(LOCAL_KEY, $state.snapshot(list));
const Q_KEY = 'mesa:v1:ext-quarantine';
const BAD_KEY = 'mesa:v1:ext-bad';

const read = <T>(k: string, d: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) || 'null') ?? d;
  } catch {
    return d;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

/** Há servidor e a conta pode gravar nele. */
export const online = () => session.mode === 'server' && !!session.user && session.user.role !== 'reader' && !!client();
export const isStaff = () => session.user?.role === 'reviewer' || session.user?.role === 'admin';
export const isFull = (e: ExtInfo) => e.origin === 'catalog' || e.status === 'approved';
export const isQuarantined = (id: string) => (exts.quarantine[id] ?? 0) >= 2;
const usable = (e: ExtInfo) => !!e.code && e.status !== 'rejected' && !isQuarantined(e.id);

function fromRecord(r: any, origin: 'own' | 'catalog'): ExtInfo {
  return {
    id: origin === 'catalog' && r.ext ? r.ext : r.id,
    origin,
    name: r.name,
    version: r.version || '',
    description: r.description || '',
    size: { w: r.sizeW || 300, h: r.sizeH || 240 },
    code: r.code || '',
    licenseName: r.licenseName || '',
    licenseText: r.licenseText || '',
    status: origin === 'catalog' ? 'approved' : r.status,
    share: !!r.share,
    listed: r.status === 'approved' && !!r.public && !r.withdrawn && !r.removed,
    withdrawn: r.withdrawn || '',
    warnings: Array.isArray(r.warnings) ? r.warnings : [],
    owner: r.owner,
    installId: origin === 'catalog' && r.ext ? r.id : undefined
  };
}

/** Carrega as extensões desta mesa e registra as utilizáveis como tipos de widget. */
export async function loadExts() {
  exts.quarantine = read(Q_KEY, {});
  let list: ExtInfo[] = [];
  const pb = client();
  if (online() && pb) {
    try {
      const own = await pb.collection('extensions').getFullList({ filter: pb.filter('owner = {:o} && removed = false', { o: session.user!.id }) });
      const inst = await pb.collection('installs').getFullList();
      list = own.map((r) => fromRecord(r, 'own'));
      for (const r of inst) if (!list.some((e) => e.id === r.ext)) list.push(fromRecord(r, 'catalog'));
    } catch {
      list = [];
    }
  } else {
    list = await localList();
  }
  exts.list = list;
  unregisterWhere((d) => d.type.startsWith('ext:'));
  for (const e of list) {
    if (!usable(e)) continue;
    registerWidget({
      type: 'ext:' + e.id,
      name: e.name,
      icon: 'plug',
      group: 'ext',
      size: e.size,
      min: { w: 180, h: 120 },
      create: () => ({}),
      component: ExtWidget as any,
      ext: { id: e.id, name: e.name, code: e.code },
      maxOpen: isFull(e) ? 0 : LIMITS.openLimited
    });
  }
}

async function api(path: string, body: Record<string, unknown> = {}) {
  const pb = client();
  if (!pb) throw new Error('Sem servidor.');
  try {
    return await pb.send('/api/mesa/ext' + path, { method: 'POST', body });
  } catch (e: any) {
    throw new Error(e?.response?.message || e?.message || 'O servidor recusou a operação.');
  }
}

export interface License {
  name: string;
  text: string;
}

/** Verifica, testa e instala um arquivo de extensão. Vale ao recarregar a página. */
export async function installFile(code: string, license: License | null, share: boolean) {
  if (code.length > LIMITS.code) throw new Error(`O arquivo da extensão passa de ${LIMITS.code / 1000} KB.`);
  const meta = parseHeader(code);
  const print = fingerprint(code);
  if (read<string[]>(BAD_KEY, []).includes(print))
    throw new Error('Este arquivo travou a página no teste de carga anterior e foi bloqueado. Corrija o código e envie uma nova versão.');
  if (exts.list.some((e) => e.code && fingerprint(e.code) === print)) throw new Error('Esta mesma extensão já está instalada.');
  const warnings = lint(code);
  const test = await loadTest(code, noteKill);
  if (!test.ok) throw new Error(test.msg);

  let info: ExtInfo;
  if (online()) {
    const rec = await api('', { code, share: share && !!license, licenseName: license?.name ?? '', licenseText: license?.text ?? '' });
    info = fromRecord(rec, 'own');
  } else {
    info = {
      id: uid(), origin: 'local', ...meta, code, licenseName: license?.name ?? '', licenseText: license?.text ?? '',
      status: 'local', share: false, listed: false, withdrawn: '', warnings
    };
    await saveLocalList([...(await localList()), info]);
  }
  exts.list.push(info);
  return { info, tested: test.tested };
}

export async function installFromCatalog(id: string) {
  const rec = await api(`/${id}/install`);
  const info = fromRecord(rec, 'catalog');
  if (!exts.list.some((e) => e.id === info.id)) exts.list.push(info);
  return info;
}

export async function removeExt(e: ExtInfo) {
  const pb = client();
  if (e.origin === 'own') await api(`/${e.id}/remove`);
  else if (e.origin === 'catalog' && e.installId && pb) await pb.collection('installs').delete(e.installId);
  else await saveLocalList((await localList()).filter((x) => x.id !== e.id));
  exts.list = exts.list.filter((x) => x.id !== e.id);
  unregisterWhere((d) => d.type === 'ext:' + e.id);
}

function apply(e: ExtInfo, rec: any) {
  Object.assign(e, fromRecord(rec, 'own'), { code: e.code || rec.code });
}

/** Pede o compartilhamento (exige licença) ou volta ao catálogo depois de uma retirada. */
export async function shareExt(e: ExtInfo, license?: License) {
  const back = !!e.withdrawn;
  apply(e, await api(`/${e.id}/share`, license ? { licenseName: license.name, licenseText: license.text } : {}));
  return back;
}

/** Retira do catálogo, ou cancela o pedido ainda não atendido. Devolve true se estava no catálogo. */
export async function unshareExt(e: ExtInfo) {
  const was = e.listed;
  apply(e, await api(`/${e.id}/unshare`));
  return was;
}

/* ---- catálogo, avaliação e auditoria ---- */
export async function loadCatalog(): Promise<ExtInfo[]> {
  const pb = client();
  if (!pb) return [];
  const rows = await pb.collection('extensions').getFullList({
    filter: 'status = "approved" && public = true && withdrawn = "" && removed = false',
    fields: 'id,owner,name,version,description,licenseName,licenseText,status,public,withdrawn,removed,sizeW,sizeH',
    sort: 'name'
  });
  return rows.map((r) => fromRecord(r, 'own'));
}

export async function loadQueue(): Promise<ExtInfo[]> {
  const pb = client();
  if (!pb) return [];
  const rows = await pb.collection('extensions').getFullList({
    filter: '(status = "pending" || (status = "approved" && share = true && public = false)) && removed = false',
    sort: 'created',
    expand: 'owner'
  });
  return rows.map((r) => Object.assign(fromRecord(r, 'own'), { owner: r.expand?.owner?.name || r.expand?.owner?.email || 'conta sem nome visível' }));
}

export const decide = (id: string, approve: boolean) => api(`/${id}/decide`, { approve });
export const staffWithdraw = (id: string) => api(`/${id}/unshare`);

export async function loadAudit(extId?: string): Promise<AuditRow[]> {
  const pb = client();
  if (!pb) return [];
  const rows = await pb.collection('ext_audit').getFullList({
    filter: extId ? pb.filter('ext = {:e}', { e: extId }) : '',
    sort: 'created'
  });
  return rows as unknown as AuditRow[];
}

/* ---- travamentos ---- */
function strike(extId: string, hard = false) {
  exts.quarantine[extId] = hard ? 2 : (exts.quarantine[extId] ?? 0) + 1;
  write(Q_KEY, $state.snapshot(exts.quarantine));
  if (online()) void api(`/${extId}/strike`).catch(() => {});
}

export function revive(extId: string) {
  delete exts.quarantine[extId];
  write(Q_KEY, $state.snapshot(exts.quarantine));
}

setKillHandler((f, known) => {
  if (known) strike(f.extId);
  forceClose(f.id, known ? 'a extensão parou de responder.' : 'as extensões pararam de responder e não foi possível saber qual travou.');
});

// Os marcadores da sessão anterior são lidos assim que a página carrega, antes de qualquer
// extensão desta sessão começar a abrir (ela gravaria marcadores novos por cima).
let crash: { left: ReturnType<typeof Probe.get>; live: boolean } | null = { left: Probe.get(), live: Probe.wasLive() };
Probe.set({});
Probe.live(false);

/**
 * No início da sessão: confere se a sessão anterior travou com extensões em execução.
 * Fecha (salvando) os widgets envolvidos e devolve o aviso a mostrar, ou ''.
 */
export function recoverFromCrash(): string {
  if (!crash) return '';
  const { left, live } = crash;
  crash = null;
  const closed: string[] = [];
  const bad: string[] = [];
  const shut = (id: string) => {
    const w = desk.widgets[id];
    if (!w || w.closed) return;
    closeAndSave(id);
    closed.push(w.title);
  };
  const entries = Object.entries(left);
  const widgetExts = new Set(entries.filter(([k]) => !k.startsWith('t:')).map(([, v]) => v.ext));
  for (const [k, v] of entries) {
    if (k.startsWith('t:')) {
      if (v.hash) write(BAD_KEY, [...read<string[]>(BAD_KEY, []), v.hash].slice(-50));
      continue;
    }
    // Uma só extensão estava abrindo: foi ela. Várias ao mesmo tempo: não dá para saber.
    if (v.ext && widgetExts.size === 1) {
      strike(v.ext, true);
      const name = exts.list.find((e) => e.id === v.ext)?.name;
      if (name && !bad.includes(name)) bad.push(name);
    }
    shut(k);
  }
  if (!entries.length && live) openWidgets().filter((w) => w.type.startsWith('ext:')).forEach((w) => shut(w.id));
  if (!entries.length && !closed.length) return '';
  return (
    'A sessão anterior travou ou não terminou normalmente.' +
    (closed.length
      ? ` Por segurança, ${closed.length === 1 ? `o widget de extensão “${closed[0]}” foi fechado e salvo` : `${closed.length} widgets de extensão foram fechados e salvos`}: reabra pelo botão da extensão na barra.`
      : '') +
    (bad.length ? ` A extensão “${bad.join('”, “')}” travou ao abrir e ficou em quarentena; reative-a em Extensões para tentar de novo.` : '') +
    (!closed.length && !bad.length ? ' A extensão que estava em teste de carga foi bloqueada.' : '')
  );
}
