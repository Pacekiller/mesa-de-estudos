import { client, savePrefs, session } from './session.svelte';
import { isTauri } from './util';
import { ask } from '../ui/dialogs.svelte';

/**
 * Conexão com o Google (etapa 5, fase 3): Drive (só os arquivos do app, `drive.file`).
 * A Agenda (só leitura, fase 6) está desligada desde a 0.8.0: veja GOOGLE_AGENDA.
 *
 * A autorização de cada pessoa nunca passa pelo servidor da Mesa:
 * - app instalado: o login acontece no navegador do sistema; a autorização permanente fica
 *   no cofre de senhas do sistema (src-tauri/src/google.rs) e o JavaScript só recebe o
 *   token de acesso, de cerca de 1 hora;
 * - web: o Google entrega um token de cerca de 1 hora, que fica só na memória desta página
 *   (some ao fechar a aba). Renovar usa a sessão Google do navegador e precisa de um clique.
 *
 * O servidor só fornece as credenciais do projeto no Google Cloud (GET /api/mesa/google).
 */

/**
 * Interruptor da Google Agenda. Desligado (0.8.0), o Google só é usado para o Drive: a
 * permissão da Agenda não é pedida e o widget Calendário não mostra o painel do Google.
 * O código da Agenda (gcal.ts e o painel) continua no projeto; o que cada calendário
 * guardou em `data.google` fica intocado. Para religar: true aqui e conectar de novo.
 */
export const GOOGLE_AGENDA = false;

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

export const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.file',
  ...(GOOGLE_AGENDA ? [CALENDAR_SCOPE] : [])
];

/** Permissões concedidas incluem a Agenda, que o app não usa mais. */
export const hasAgendaGrant = (scope: string | undefined) => !GOOGLE_AGENDA && !!scope && scope.split(/\s+/).includes(CALENDAR_SCOPE);

export interface GoogleConfig {
  enabled: boolean;
  webClientId: string;
  desktopClientId: string;
  desktopSecret: string;
  apiKey: string;
  appId: string;
}

/**
 *   unavailable  sem servidor, sem conta, ou o Administrador não configurou o Google
 *   off          configurado, mas esta conta não conectou o Google neste dispositivo
 *   sleep        web: conectado antes; o próximo uso renova a autorização (um clique)
 *   on           pronto para usar
 *   expired      a autorização venceu ou foi revogada: é preciso conectar de novo
 *   error        o último uso falhou (mensagem em `error`)
 */
export type GoogleStatus = 'unavailable' | 'off' | 'sleep' | 'on' | 'expired' | 'error';

export const google = $state({
  config: null as GoogleConfig | null,
  status: 'unavailable' as GoogleStatus,
  email: '',
  error: '',
  busy: false,
  /** Onde ficam os PDFs novos desta conta. */
  pdfTo: 'server' as 'drive' | 'server',
  /** A conexão atual ainda inclui a permissão da Agenda (concedida antes da 0.8.0). */
  agendaGrant: false
});

export const isDesktop = () => isTauri();

/** Diálogo da conta Google (menu da conta). */
export const googleUi = $state({ open: false });

let token: { value: string; expiresAt: number } | null = null;
let account = '';

/** Erro com código, como os do lado Rust: not-connected, expired, denied, timeout, offline, error. */
export class GoogleError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message);
  }
}

const MESSAGES: Record<string, string> = {
  'not-connected': 'A conta Google não está conectada neste dispositivo.',
  expired: 'A conexão com o Google venceu ou foi revogada. Conecte de novo.',
  denied: 'A conexão com o Google foi recusada na tela do Google.',
  timeout: 'A tela do Google não foi concluída a tempo. Tente de novo.',
  offline: 'Sem rede para falar com o Google.',
  popup: 'O navegador bloqueou a janela do Google. Permita janelas para este site e tente de novo.',
  unavailable: 'O Google não está configurado neste servidor.'
};

function toError(raw: unknown): GoogleError {
  if (raw instanceof GoogleError) return raw;
  const text = String((raw as any)?.message ?? raw ?? '');
  const code = text.split(':')[0].trim();
  if (MESSAGES[code]) return new GoogleError(code, MESSAGES[code]);
  return new GoogleError('error', text.replace(/^error:\s*/, '') || 'Falha ao falar com o Google.');
}

const hintKey = () => `mesa:google:${account}`;
const agendaKey = () => `mesa:google:agenda-aviso:${account}`;
function agendaSeen(): boolean {
  try {
    return !!localStorage.getItem(agendaKey());
  } catch {
    return true;
  }
}

/**
 * Guarda as permissões de um token novo. Se ainda incluem a Agenda, avisa uma vez por conta
 * neste dispositivo, oferecendo reconectar (o que remove a permissão).
 */
function noteScope(scope: string | undefined) {
  google.agendaGrant = hasAgendaGrant(scope);
  if (!google.agendaGrant || !account) return;
  try {
    if (localStorage.getItem(agendaKey())) return;
    localStorage.setItem(agendaKey(), '1');
  } catch {
    return;
  }
  void ask(
    'A Google Agenda foi desligada',
    'A Mesa agora usa o Google só para o Drive. A sua conexão ainda dá à Mesa permissão de ler a sua Google Agenda. Para remover essa permissão, reconecte a conta Google.',
    [['re', 'Reconectar agora', 'pri'], ['', 'Depois']]
  ).then((v) => {
    if (v === 're') googleUi.open = true;
  });
}

/**
 * Reconecta pedindo só as permissões atuais. Desconectar revoga a autorização antiga no
 * Google (com a Agenda); no app instalado, conecta de novo em seguida. Na web, a janela do
 * Google precisa de outro clique (o navegador bloqueia janelas abertas fora de um clique).
 */
export async function reconnect(): Promise<'done' | 'click'> {
  await disconnect();
  if (!isDesktop()) return 'click';
  await connect();
  return 'done';
}

/* ---------------------------------------------------------------- abrir */

/** Chamado ao abrir a mesa de uma conta (com servidor e rede) ou sem conta (sem Google). */
export async function initGoogle() {
  token = null;
  google.error = '';
  google.email = '';
  google.config = null;
  google.status = 'unavailable';
  google.agendaGrant = false;
  const pb = client();
  const user = session.user;
  account = user?.id ?? '';
  const pref = user?.prefs?.pdfTo;
  if (!pb || !user || session.mode !== 'server' || session.offline) return;
  try {
    // A chave do cliente de computador só vem para o app instalado (ver admin.pb.js).
    google.config = await pb.send('/api/mesa/google', { method: 'GET', requestKey: null, query: isDesktop() ? { client: 'desktop' } : {} });
  } catch {
    return;
  }
  const c = google.config!;
  if (isDesktop() ? !c.desktopClientId : !c.webClientId) return;
  if (isDesktop()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const email = await invoke<string | null>('google_status', { account });
      google.email = email ?? '';
      google.status = email !== null ? 'on' : 'off';
      // Conectada antes da 0.8.0? Um token novo diz se a permissão da Agenda ainda está lá
      // (só até o aviso ter sido mostrado nesta conta, neste dispositivo).
      if (email !== null && !GOOGLE_AGENDA && !agendaSeen()) void getToken().catch(() => {});
    } catch (e) {
      google.status = 'error';
      google.error = toError(e).message;
    }
  } else {
    let hint = '';
    try {
      hint = localStorage.getItem(hintKey()) ?? '';
    } catch {}
    google.email = hint;
    google.status = hint ? 'sleep' : 'off';
  }
  google.pdfTo = pref === 'server' || pref === 'drive' ? pref : google.status === 'off' ? 'server' : 'drive';
}

/** Saiu da conta: esquece o token desta página. */
export function resetGoogle() {
  token = null;
  account = '';
  google.config = null;
  google.status = 'unavailable';
  google.email = '';
  google.error = '';
  google.agendaGrant = false;
}

export const googleReady = () => google.status === 'on' || google.status === 'sleep';

/** Há um token válido na memória (na web, usá-lo não abre a janela do Google). */
export const tokenFresh = () => !!token && token.expiresAt - Date.now() > 60_000;

/* ------------------------------------------------------------- conectar */

export async function connect(): Promise<void> {
  const c = google.config;
  if (!c || google.status === 'unavailable') throw new GoogleError('unavailable', MESSAGES.unavailable);
  google.busy = true;
  google.error = '';
  try {
    if (isDesktop()) {
      const { invoke } = await import('@tauri-apps/api/core');
      const s = await invoke<{ accessToken: string; expiresAt: number; email: string; scope?: string }>('google_sign_in', {
        account, clientId: c.desktopClientId, clientSecret: c.desktopSecret, scopes: SCOPES
      });
      token = { value: s.accessToken, expiresAt: s.expiresAt };
      google.email = s.email;
      google.agendaGrant = hasAgendaGrant(s.scope);
    } else {
      const t = await webToken('consent');
      token = t;
      google.agendaGrant = hasAgendaGrant(t.scope);
      google.email = await webEmail(t.value);
      try {
        localStorage.setItem(hintKey(), google.email || '?');
      } catch {}
    }
    google.status = 'on';
    if (!session.user?.prefs?.pdfTo) google.pdfTo = 'drive';
  } catch (e) {
    const err = toError(e);
    google.status = err.code === 'expired' ? 'expired' : google.status === 'on' ? 'on' : google.status;
    google.error = err.message;
    throw err;
  } finally {
    google.busy = false;
  }
}

export async function disconnect(): Promise<void> {
  google.busy = true;
  try {
    if (isDesktop()) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('google_sign_out', { account });
    } else {
      const g = (window as any).google?.accounts?.oauth2;
      if (token && g) await new Promise<void>((res) => g.revoke(token!.value, () => res()));
      try {
        localStorage.removeItem(hintKey());
      } catch {}
    }
  } catch (e) {
    google.error = toError(e).message;
  } finally {
    token = null;
    google.email = '';
    google.agendaGrant = false;
    google.status = google.config ? 'off' : 'unavailable';
    google.busy = false;
  }
}

/** Onde ficam os PDFs novos desta conta (preferência da conta). */
export async function setPdfTo(to: 'drive' | 'server') {
  google.pdfTo = to;
  await savePrefs({ pdfTo: to }).catch(() => {});
}

/* ---------------------------------------------------------------- token */

/**
 * Token de acesso válido. No app instalado, renova sozinho a partir do cofre. Na web, renovar
 * pode abrir a janela do Google: chame a partir de um clique.
 */
export async function getToken(): Promise<string> {
  if (token && token.expiresAt - Date.now() > 60_000) return token.value;
  const c = google.config;
  if (!c || google.status === 'unavailable') throw new GoogleError('unavailable', MESSAGES.unavailable);
  if (google.status === 'off') throw new GoogleError('not-connected', MESSAGES['not-connected']);
  try {
    if (isDesktop()) {
      const { invoke } = await import('@tauri-apps/api/core');
      const s = await invoke<{ accessToken: string; expiresAt: number; email: string; scope?: string }>('google_access_token', {
        account, clientId: c.desktopClientId, clientSecret: c.desktopSecret
      });
      token = { value: s.accessToken, expiresAt: s.expiresAt };
      if (s.email) google.email = s.email;
      noteScope(s.scope);
    } else {
      const t = await webToken('');
      token = t;
      noteScope(t.scope);
    }
    google.status = 'on';
    google.error = '';
    return token.value;
  } catch (e) {
    const err = toError(e);
    if (err.code === 'expired' || err.code === 'not-connected') {
      google.status = isDesktop() ? 'expired' : 'sleep';
      token = null;
    }
    google.error = err.message;
    throw err;
  }
}

/**
 * Seletor do Drive no app instalado (trigger_onepick): abre o navegador do sistema; o token
 * devolvido só tem `drive.file` e serve apenas para ler o arquivo escolhido.
 */
export async function pickDesktop(): Promise<{ fileIds: string[]; accessToken: string }> {
  const c = google.config;
  if (!c?.desktopClientId) throw new GoogleError('unavailable', MESSAGES.unavailable);
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke('google_pick', { account, clientId: c.desktopClientId, clientSecret: c.desktopSecret });
  } catch (e) {
    throw toError(e);
  }
}

/** O token atual foi recusado pelo Google (401): esquece para pedir outro. */
export function dropToken() {
  token = null;
}

/* ------------------------------------------------------------------ web */

let gis: Promise<any> | null = null;

/**
 * Carrega um script do Google uma vez. `ready` diz se ele já está carregado: o login (GIS) e o
 * seletor (Picker) dividem o mesmo objeto global `google`, então não basta ver se ele existe.
 */
export function loadScript(src: string, ready: () => any): Promise<any> {
  return new Promise((res, rej) => {
    if (ready()) return res(ready());
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => res(ready());
    s.onerror = () => rej(new GoogleError('offline', MESSAGES.offline));
    document.head.append(s);
  });
}

function webToken(prompt: '' | 'consent'): Promise<{ value: string; expiresAt: number; scope?: string }> {
  gis ??= loadScript('https://accounts.google.com/gsi/client', () => (window as any).google?.accounts?.oauth2 && (window as any).google).catch((e) => {
    gis = null;
    throw e;
  });
  return gis.then(
    (g) =>
      new Promise((res, rej) => {
        const tc = g.accounts.oauth2.initTokenClient({
          client_id: google.config!.webClientId,
          scope: SCOPES.join(' '),
          callback: (r: any) => {
            if (r.error) return rej(new GoogleError(r.error === 'access_denied' ? 'denied' : 'error', r.error_description || r.error));
            res({ value: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) || 3600) * 1000, scope: r.scope });
          },
          error_callback: (e: any) => rej(new GoogleError(e?.type === 'popup_failed_to_open' ? 'popup' : 'denied', MESSAGES[e?.type === 'popup_failed_to_open' ? 'popup' : 'denied']))
        });
        tc.requestAccessToken({ prompt, ...(google.email && google.email !== '?' ? { login_hint: google.email } : {}) });
      })
  );
}

async function webEmail(access: string): Promise<string> {
  try {
    const r = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${access}` } });
    return r.ok ? String((await r.json()).email ?? '') : '';
  } catch {
    return '';
  }
}
