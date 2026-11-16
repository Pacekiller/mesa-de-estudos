import PocketBase from 'pocketbase';
import type { Role } from './types';
import { isTauri } from './util';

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
}

export const session = $state({
  mode: 'boot' as 'boot' | 'login' | 'local' | 'server',
  serverUrl: '',
  serverOk: false,
  user: null as Account | null
});

const URL_KEY = 'mesa:server';
const LOCAL_KEY = 'mesa:preferLocal';
let pb: PocketBase | null = null;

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
  return { id: r.id, email: r.email ?? '', name: r.name ?? '', role };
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
  if (!session.serverOk || !pb) {
    session.mode = 'local';
    return;
  }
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

export async function signup(name: string, email: string, password: string): Promise<string> {
  if (!pb) return 'Nenhum servidor configurado.';
  try {
    // emailVisibility: quem pode ver o registro (a própria pessoa e o Administrador) vê também o e-mail.
    await pb.collection('users').create({ name, email, password, passwordConfirm: password, role: 'user', emailVisibility: true });
  } catch (e) {
    return explain(e);
  }
  return login(email, password);
}

export function logout() {
  pb?.authStore.clear();
  session.user = null;
  session.mode = session.serverOk ? 'login' : 'local';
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

/* ---- administração de papéis (somente Administrador; o servidor confere) ---- */
export async function listAccounts(): Promise<Account[]> {
  if (!pb) return [];
  const rows = await pb.collection('users').getFullList({ sort: 'email' });
  return rows.map(toAccount);
}

export async function setRole(id: string, role: Role) {
  if (!pb) throw new Error('Sem servidor.');
  await pb.collection('users').update(id, { role });
}
