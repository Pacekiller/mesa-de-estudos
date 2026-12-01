import { dropToken, getToken, google, GoogleError, isDesktop, loadScript, pickDesktop } from './google.svelte';
import { savePrefs, session } from './session.svelte';

/**
 * Google Drive (etapa 5, fase 3), com a permissão `drive.file`: o app só enxerga os arquivos
 * que ele mesmo criou ou que a pessoa escolheu no seletor do Google (Picker).
 *
 * Os PDFs ficam numa pasta visível, "Mesa de Estudos/Bibliografia", no Drive de cada pessoa.
 * Envio e download vão direto do app ao Google, sem passar pelo servidor da Mesa.
 */

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
const FIELDS = 'id,name,size,md5Checksum,webViewLink,mimeType,trashed';
export const ROOT_NAME = 'Mesa de Estudos';
export const BIB_NAME = 'Bibliografia';

export interface DriveFile {
  id: string;
  name: string;
  size: number;
  md5Checksum: string;
  webViewLink: string;
  mimeType: string;
  trashed?: boolean;
}

/** O arquivo não existe mais no Drive (apagado, lixeira esvaziada ou acesso retirado). */
export class DriveGone extends Error {
  constructor() {
    super('O arquivo não está mais no Google Drive.');
  }
}

const norm = (f: any): DriveFile => ({
  id: String(f.id), name: String(f.name ?? ''), size: Number(f.size) || 0, md5Checksum: String(f.md5Checksum ?? ''),
  webViewLink: String(f.webViewLink ?? ''), mimeType: String(f.mimeType ?? ''), trashed: !!f.trashed
});

/** Chamada à API do Drive com o token; um 401 pede outro token e tenta uma vez mais. */
async function call(url: string, init: RequestInit = {}, again = true): Promise<Response> {
  const t = await getToken();
  let r: Response;
  try {
    r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${t}` } });
  } catch {
    throw new GoogleError('offline', 'Sem rede para falar com o Google Drive.');
  }
  if (r.status === 401 && again) {
    dropToken();
    return call(url, init, false);
  }
  return r;
}

async function fail(r: Response, what: string): Promise<never> {
  let msg = '';
  try {
    msg = (await r.json())?.error?.message ?? '';
  } catch {}
  if (r.status === 403 && /quota|storage/i.test(msg)) throw new GoogleError('error', 'O Google Drive está sem espaço.');
  throw new GoogleError('error', `${what}: ${msg || `erro ${r.status}`}`);
}

/** Metadados do arquivo; null quando ele não existe mais (ou está na lixeira). */
export async function driveMeta(id: string): Promise<DriveFile | null> {
  const r = await call(`${API}/files/${encodeURIComponent(id)}?fields=${FIELDS}&supportsAllDrives=true`);
  if (r.status === 404) return null;
  if (!r.ok) await fail(r, 'Não foi possível ler o arquivo no Drive');
  const f = norm(await r.json());
  return f.trashed ? null : f;
}

async function findFolder(name: string, parent: string): Promise<string | null> {
  const q = `mimeType='${FOLDER}' and name='${name.replace(/'/g, "\\'")}' and '${parent}' in parents and trashed=false`;
  const r = await call(`${API}/files?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=1&spaces=drive`);
  if (!r.ok) await fail(r, 'Não foi possível procurar a pasta no Drive');
  return (await r.json()).files?.[0]?.id ?? null;
}

async function createFolder(name: string, parent: string): Promise<string> {
  const r = await call(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent] })
  });
  if (!r.ok) await fail(r, 'Não foi possível criar a pasta no Drive');
  return (await r.json()).id;
}

/**
 * Pasta "Mesa de Estudos/Bibliografia" desta conta Google. Os ids ficam nas preferências da
 * conta da Mesa (não são segredo); se a pasta sumiu, é criada de novo.
 */
export async function bibFolder(): Promise<string> {
  const saved = session.user?.prefs?.drive;
  if (saved && saved.email === google.email && saved.bib) {
    const f = await driveMeta(saved.bib);
    if (f && f.mimeType === FOLDER) return saved.bib;
  }
  const root = (await findFolder(ROOT_NAME, 'root')) ?? (await createFolder(ROOT_NAME, 'root'));
  const bib = (await findFolder(BIB_NAME, root)) ?? (await createFolder(BIB_NAME, root));
  await savePrefs({ drive: { email: google.email, root, bib } }).catch(() => {});
  return bib;
}

/** Envia um PDF para a pasta do app, com progresso. Devolve os metadados do arquivo criado. */
export async function driveUpload(blob: Blob, name: string, onProgress?: (loaded: number, total: number) => void): Promise<DriveFile> {
  const parent = await bibFolder();
  const send = async (again: boolean): Promise<DriveFile> => {
    const t = await getToken();
    const boundary = 'mesa' + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name, mimeType: blob.type || 'application/pdf', parents: [parent] });
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
      `--${boundary}\r\nContent-Type: ${blob.type || 'application/pdf'}\r\n\r\n`,
      blob,
      `\r\n--${boundary}--`
    ]);
    const res = await new Promise<{ status: number; text: string }>((ok, ko) => {
      const x = new XMLHttpRequest();
      x.open('POST', `${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`);
      x.setRequestHeader('Authorization', `Bearer ${t}`);
      x.setRequestHeader('Content-Type', `multipart/related; boundary=${boundary}`);
      x.upload.onprogress = (e) => onProgress?.(e.loaded, e.total || body.size);
      x.onload = () => ok({ status: x.status, text: x.responseText });
      x.onerror = () => ko(new GoogleError('offline', 'Sem rede para enviar ao Google Drive.'));
      x.send(body);
    });
    if (res.status === 401 && again) {
      dropToken();
      return send(false);
    }
    if (res.status >= 300) {
      let msg = '';
      try {
        msg = JSON.parse(res.text)?.error?.message ?? '';
      } catch {}
      throw new GoogleError('error', /quota|storage/i.test(msg) ? 'O Google Drive está sem espaço.' : `O Google Drive recusou o envio: ${msg || `erro ${res.status}`}`);
    }
    return norm(JSON.parse(res.text));
  };
  return send(true);
}

/** Baixa os bytes do arquivo. Lança DriveGone se ele não existe mais. */
export async function driveDownload(id: string): Promise<Blob> {
  const r = await call(`${API}/files/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
  if (r.status === 404 || r.status === 410) throw new DriveGone();
  if (!r.ok) await fail(r, 'Não foi possível baixar o arquivo do Drive');
  return r.blob();
}

/* ---------------------------------------------------------------- seletor */

let picker: Promise<any> | null = null;

/**
 * Seletor do Google (Picker): a pessoa escolhe um PDF do próprio Drive, e o app passa a ter
 * acesso só a ele. Devolve null se ela fechar sem escolher.
 */
export async function drivePick(): Promise<DriveFile | null> {
  if (isDesktop()) {
    // App instalado: o seletor roda no navegador do sistema, dentro da tela do Google.
    const p = await pickDesktop();
    if (!p.fileIds.length) return null;
    let r: Response;
    try {
      r = await fetch(`${API}/files/${encodeURIComponent(p.fileIds[0])}?fields=${FIELDS}&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${p.accessToken}` } });
    } catch {
      throw new GoogleError('offline', 'Sem rede para falar com o Google Drive.');
    }
    if (!r.ok) await fail(r, 'Não foi possível ler o arquivo escolhido');
    return norm(await r.json());
  }
  const c = google.config;
  if (!c?.apiKey || !c.appId) throw new GoogleError('unavailable', 'O seletor do Drive precisa da chave de API e do número do projeto nas opções do servidor.');
  const t = await getToken();
  picker ??= loadScript('https://apis.google.com/js/api.js', () => (window as any).gapi)
    .then((gapi) => new Promise<any>((res) => gapi.load('picker', () => res((window as any).google.picker))))
    .catch((e) => {
      picker = null;
      throw e;
    });
  const gp = await picker;
  const picked = await new Promise<any>((res) => {
    const view = new gp.DocsView(gp.ViewId.DOCS).setMimeTypes('application/pdf').setIncludeFolders(true).setSelectFolderEnabled(false);
    new gp.PickerBuilder()
      .addView(view)
      .setOAuthToken(t)
      .setDeveloperKey(c.apiKey)
      .setAppId(c.appId)
      .setLocale('pt-BR')
      .setTitle('Escolha um PDF do seu Google Drive')
      .setCallback((d: any) => {
        if (d.action === gp.Action.PICKED) res(d.docs?.[0] ?? null);
        else if (d.action === gp.Action.CANCEL) res(null);
      })
      .build()
      .setVisible(true);
  });
  if (!picked) return null;
  // O seletor já deu acesso ao arquivo; os metadados completos vêm da API.
  return (await driveMeta(picked.id)) ?? null;
}
