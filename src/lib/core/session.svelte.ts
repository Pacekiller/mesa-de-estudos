import PocketBase from 'pocketbase';
import type { Role } from './types';
import { isTauri } from './util';
import { LEGAL_VERSION } from '../legal/versao';

/**
 * Sessão: descobre se há servidor, cuida do login e informa o papel da conta.
 * - 'local'  : sem servidor, ou a pessoa escolheu usar só este dispositivo
 * - 'login'  : há servidor e ninguém entrou ainda
 * - 'server' : conta autenticada
 */
export interface Account {
  id: string;
  email: string;
  name: string;
  role: Role;
  verified: boolean;
  /** Preferências da conta (aparência da mesa e, nas próximas fases, atalhos). */
  prefs: Record<string, any>;
  /** Versão da Política de Privacidade e dos Termos de Uso aceita ('' = nenhuma). */
  termsVersion: string;
}

/** O que o servidor informa antes do login. */
export interface ServerConfig {
  signup: 'open' | 'invite' | 'closed';
  requireVerified: boolean;
  firstRun: boolean;
  /** Espelho da voz neural (pasta com phonon/); vazio = a rota /api/mesa/voz do servidor. */
  ttsModelUrl?: string;
  /** Servidor de uso comercial: a voz neural Phonon (CC BY-NC 4.0) fica desligada. */
  commercial?: boolean;
  /** Versão da Política de Privacidade e dos Termos de Uso em vigor no servidor. */
  legalVersion?: string;
}

export const session = $state({
  mode: 'boot' as 'boot' | 'login' | 'local' | 'server',
  serverUrl: '',
  serverOk: false,
  /** Há conta lembrada, mas o servidor não respondeu: a mesa abre da cópia local. */
  offline: false,
  config: { signup: 'open', requireVerified: false, firstRun: false } as ServerConfig,
  user: null as Account | null
});

/** A conta pode gravar no servidor (papel e, se exigido, e-mail confirmado). */
export const canStore = () =>
  !!session.user &&
  session.user.role !== 'reader' &&
  (!session.config.requireVerified || session.user.verified || session.user.role === 'admin');

const URL_KEY = 'mesa:server';
const LOCAL_KEY = 'mesa:preferLocal';
let pb: PocketBase | null = null;
let retry: ReturnType<typeof setInterval> | undefined;

async function reconnect() {
  if (!pb) return;
  try {
    await pb.health.check();
    session.serverOk = true;
    session.offline = false;
    clearInterval(retry);
    try {
      session.config = await pb.send('/api/mesa/config', { method: 'GET' });
      const auth = await pb.collection('users').authRefresh();
      session.user = toAccount(auth.record);
    } catch {}
  } catch {}
}

export const client = () => pb;

function resolveUrl(): string {
  try {
    const saved = localStorage.getItem(URL_KEY);
    if (saved) return saved;
  } catch {}
  const env = import.meta.env.VITE_PB_URL as string | undefined;
  if (env) return env;
  // Na web, o próprio PocketBase serve a aplicação: o servidor é a mesma origem.
  if (!isTauri() && location.protocol.startsWith('http')) return location.origin;
  return '';
}

function toAccount(r: any): Account {
  const role = (['reader', 'user', 'reviewer', 'admin'] as Role[]).includes(r.role) ? r.role : 'user';
  const prefs = r.prefs && typeof r.prefs === 'object' && !Array.isArray(r.prefs) ? r.prefs : {};
  return { id: r.id, email: r.email ?? '', name: r.name ?? '', role, verified: !!r.verified, prefs, termsVersion: r.termsVersion ?? '' };
}

export async function boot() {
  session.serverUrl = resolveUrl();
  session.serverOk = false;
  session.user = null;
  pb = null;
  if (session.serverUrl) {
    pb = new PocketBase(session.serverUrl);
    pb.autoCancellation(false);
    try {
      await pb.health.check();
      session.serverOk = true;
    } catch {
      session.serverOk = false;
    }
  }
  session.offline = false;
  clearInterval(retry);
  if (!session.serverOk || !pb) {
    // Sem resposta do servidor, mas com conta lembrada: abre a mesa da conta pela cópia local.
    if (pb?.authStore.isValid && pb.authStore.record) {
      session.user = toAccount(pb.authStore.record);
      session.offline = true;
      session.mode = 'server';
      retry = setInterval(reconnect, 15000);
      return;
    }
    session.mode = 'local';
    return;
  }
  try {
    session.config = await pb.send('/api/mesa/config', { method: 'GET' });
  } catch {}
  if (pb.authStore.isValid) {
    try {
      const auth = await pb.collection('users').authRefresh();
      session.user = toAccount(auth.record);
      session.mode = 'server';
      return;
    } catch {
      pb.authStore.clear();
    }
  }
  let preferLocal = false;
  try {
    preferLocal = localStorage.getItem(LOCAL_KEY) === '1';
  } catch {}
  session.mode = preferLocal ? 'local' : 'login';
}

function explain(e: any): string {
  const data = e?.response?.data ?? e?.data?.data;
  if (data && typeof data === 'object') {
    if (data.email?.code === 'validation_not_unique') return 'Já existe uma conta com este e-mail.';
    if (data.password) return 'A senha precisa ter entre 8 e 71 caracteres.';
    if (data.email) return 'Informe um e-mail válido.';
  }
  if (e?.status === 429) return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.';
  if (e?.status === 400) return 'E-mail ou senha incorretos.';
  if (e?.status === 0) return 'Não foi possível falar com o servidor. Confira a conexão.';
  return 'Não foi possível concluir. Tente de novo.';
}

export async function login(email: string, password: string): Promise<string> {
  if (!pb) return 'Nenhum servidor configurado.';
  try {
    const auth = await pb.collection('users').authWithPassword(email, password);
    session.user = toAccount(auth.record);
    try {
      localStorage.removeItem(LOCAL_KEY);
    } catch {}
    session.mode = 'server';
    return '';
  } catch (e) {
    return explain(e);
  }
}

export async function signup(name: string, email: string, password: string, invite = ''): Promise<string> {
  if (!pb) return 'Nenhum servidor configurado.';
  try {
    // emailVisibility desligado: o e-mail só aparece para a própria pessoa (e, por rotas da
    // Mesa, para o Administrador e os amigos).
    await pb.collection('users').create({ name, email, password, passwordConfirm: password, role: 'user', emailVisibility: false, invite, termsVersion: LEGAL_VERSION });
  } catch (e: any) {
    const msg = e?.response?.message;
    if (e?.status === 403 || (msg && !e?.response?.data?.email && !e?.response?.data?.password && msg !== 'Failed to create record.')) return msg;
    return explain(e);
  }
  if (session.config.requireVerified) void pb.collection('users').requestVerification(email).catch(() => {});
  return login(email, password);
}

export function logout() {
  pb?.authStore.clear();
  session.user = null;
  session.mode = session.serverOk ? 'login' : 'local';
}

/**
 * Sai da conta e apaga deste dispositivo os dados dela (cópia da mesa, alterações por enviar,
 * imagens e PDFs baixados). Recarrega a página para nenhuma sincronização em andamento gravar
 * de novo depois da limpeza.
 */
export async function logoutAndPurge(userId: string) {
  logout();
  try {
    const { localStore } = await import('./localstore');
    await (await localStore()).purgeAccount(userId);
  } catch {}
  location.reload();
}

/** Troca o nome da conta. Devolve '' ou a mensagem do problema. */
export async function updateName(name: string): Promise<string> {
  if (!pb || !session.user) return 'Sem conexão com o servidor.';
  const clean = name.trim().slice(0, 80);
  if (!clean) return 'Informe um nome.';
  try {
    const r = await pb.collection('users').update(session.user.id, { name: clean });
    session.user.name = (r as any).name ?? clean;
    return '';
  } catch (e: any) {
    return e?.response?.message || 'Não foi possível salvar o nome.';
  }
}

/**
 * Pede a troca de e-mail: o PocketBase manda um link de confirmação para o endereço novo
 * (que pede a senha). O e-mail só muda depois de confirmado, e aí é preciso entrar de novo.
 */
export async function requestEmailChange(newEmail: string): Promise<string> {
  if (!pb || !session.user) return 'Sem conexão com o servidor.';
  const clean = newEmail.trim().toLowerCase();
  if (!clean || clean.indexOf('@') < 1) return 'Informe um e-mail válido.';
  if (clean === session.user.email.toLowerCase()) return 'Este já é o e-mail da conta.';
  try {
    await pb.collection('users').requestEmailChange(clean);
    return '';
  } catch (e: any) {
    if (e?.status === 429) return 'Muitos pedidos seguidos. Aguarde alguns minutos.';
    const data = e?.response?.data;
    if (data?.newEmail) return 'Este e-mail não pode ser usado (é inválido ou já tem conta).';
    return 'Não foi possível pedir a troca agora. O servidor pode estar sem envio de e-mails configurado.';
  }
}

/** Exclui a conta no servidor (confirma a senha). Devolve '' ou a mensagem do problema. */
export async function deleteAccount(password: string): Promise<string> {
  if (!pb || !session.user) return 'Sem conexão com o servidor.';
  try {
    await pb.send('/api/mesa/account/delete', { method: 'POST', body: { password } });
    return '';
  } catch (e: any) {
    if (e?.status === 429) return 'Muitas tentativas seguidas. Aguarde alguns minutos.';
    return e?.response?.message || 'Não foi possível excluir a conta agora. Tente de novo.';
  }
}

/** Usar sem conta: tudo fica neste dispositivo. */
export function useLocal() {
  try {
    localStorage.setItem(LOCAL_KEY, '1');
  } catch {}
  session.mode = 'local';
}

export function goToLogin() {
  try {
    localStorage.removeItem(LOCAL_KEY);
  } catch {}
  if (session.serverOk) session.mode = 'login';
}

/** App instalado: a pessoa informa o endereço do servidor (ou deixa vazio para usar sem servidor). */
export async function setServerUrl(url: string) {
  const clean = url.trim().replace(/\/+$/, '');
  try {
    if (clean) localStorage.setItem(URL_KEY, clean);
    else localStorage.removeItem(URL_KEY);
    localStorage.removeItem(LOCAL_KEY);
  } catch {}
  session.mode = 'boot';
  await boot();
}

/** Grava preferências na conta (mescla com as que já existem). */
export async function savePrefs(patch: Record<string, unknown>) {
  if (!pb || !session.user || session.offline) return;
  const prefs = { ...session.user.prefs, ...patch };
  await pb.collection('users').update(session.user.id, { prefs });
  session.user.prefs = prefs;
}

/**
 * A conta precisa aceitar a versão atual da Política de Privacidade e dos Termos de Uso
 * (conta antiga, versão nova ou conta criada pelo comando mesa-admin).
 */
export const needsTerms = () =>
  session.mode === 'server' && !!session.user && !session.offline && !!session.config.legalVersion && session.user.termsVersion !== session.config.legalVersion;

/** Aceita a versão dos termos que este app mostra. Devolve '' ou a mensagem do problema. */
export async function acceptTerms(): Promise<string> {
  if (!pb || !session.user) return 'Sem conexão com o servidor.';
  try {
    const r = await pb.send<{ termsVersion: string }>('/api/mesa/terms/accept', { method: 'POST', body: { version: LEGAL_VERSION } });
    session.user.termsVersion = r.termsVersion;
    return '';
  } catch (e: any) {
    return e?.response?.message || 'Não foi possível registrar o aceite. Tente de novo.';
  }
}

/** Reenvia o e-mail de confirmação da conta atual. */
export async function resendVerification(): Promise<boolean> {
  if (!pb || !session.user) return false;
  try {
    await pb.collection('users').requestVerification(session.user.email);
    return true;
  } catch {
    return false;
  }
}

/** Confere de novo a conta (ex.: depois de confirmar o e-mail em outra aba). */
export async function refreshAccount() {
  if (!pb) return;
  try {
    const auth = await pb.collection('users').authRefresh();
    session.user = toAccount(auth.record);
  } catch {}
}

/* ---- opções do servidor e convites (somente Administrador; o servidor confere) ---- */
export interface ServerSettings {
  signup: 'open' | 'invite' | 'closed';
  requireVerified: boolean;
  maxWidgets: number;
  maxDataMB: number;
  /** Tamanho máximo de um PDF guardado no servidor. */
  maxPdfMB: number;
  /** Credenciais do projeto no Google Cloud (Drive); nenhuma é de usuário. */
  googleWebClientId: string;
  googleDesktopClientId: string;
  googleDesktopSecret: string;
  googleApiKey: string;
  googleAppId: string;
  /** Espelho da voz neural (pasta com phonon/; vazio = a rota /api/mesa/voz do servidor). */
  ttsModelUrl: string;
  /** Uso comercial: desliga a voz neural Phonon (CC BY-NC 4.0) e deixa só as vozes locais. */
  commercial: boolean;
}
export interface Invite {
  id: string;
  code: string;
  note: string;
  usedBy: string;
  expires: string;
}
const SETTINGS_ID = 'mesasettings000';

export async function loadSettings(): Promise<ServerSettings> {
  const r = await pb!.collection('mesa_settings').getOne(SETTINGS_ID);
  return {
    signup: r.signup, requireVerified: !!r.requireVerified, maxWidgets: r.maxWidgets, maxDataMB: r.maxDataMB, maxPdfMB: r.maxPdfMB || 30,
    googleWebClientId: r.googleWebClientId || '', googleDesktopClientId: r.googleDesktopClientId || '',
    googleDesktopSecret: r.googleDesktopSecret || '', googleApiKey: r.googleApiKey || '', googleAppId: r.googleAppId || '',
    ttsModelUrl: r.ttsModelUrl || '',
    commercial: !!r.commercial
  };
}
export async function saveSettings(s: ServerSettings) {
  await pb!.collection('mesa_settings').update(SETTINGS_ID, s);
  session.config = { ...session.config, signup: s.signup, requireVerified: s.requireVerified, ttsModelUrl: s.ttsModelUrl, commercial: s.commercial };
}
export async function listInvites(): Promise<Invite[]> {
  return (await pb!.collection('invites').getFullList({ sort: '-created' })) as unknown as Invite[];
}
export async function createInvite(note: string, days: number): Promise<Invite> {
  return pb!.send('/api/mesa/invites', { method: 'POST', body: { note, days } });
}
export async function deleteInvite(id: string) {
  await pb!.collection('invites').delete(id);
}

/* ---- administração de papéis (somente Administrador; o servidor confere) ---- */
export async function listAccounts(): Promise<Account[]> {
  if (!pb) return [];
  // Pela rota da Mesa: a API de coleções não mostra o e-mail das outras contas.
  const rows = await pb.send<any[]>('/api/mesa/accounts', { method: 'GET' });
  return rows.map(toAccount);
}

export async function setRole(id: string, role: Role) {
  if (!pb) throw new Error('Sem servidor.');
  await pb.collection('users').update(id, { role });
}
