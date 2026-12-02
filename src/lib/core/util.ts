const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Id de 15 caracteres [a-z0-9], o mesmo formato dos registros do PocketBase. */
export function uid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  let s = '';
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return s;
}

export const SNAP = 12;
export const snap = (v: number) => Math.round(v / SNAP) * SNAP;
export const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
export const okColor = (c: unknown, fallback: string) =>
  typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c) ? c : fallback;

export const FILLS = ['#FFE873', '#FFB8C9', '#AEDBFF', '#BDEBB0', '#FFCF99', '#D9C8FF', '#FFFFFF'];
export const STROKES = ['ink', '#D64545', '#2B6FD6', '#1F9D62', '#D98A14', '#8A4FD6'];

export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Entrega um arquivo para download (no app instalado, vai para a pasta de downloads). */
export function saveBlob(blob: Blob, name: string) {
  // No app instalado, a janela "Salvar como" do sistema (savefile.ts).
  if (isTauri()) {
    void import('./savefile').then((m) => m.saveFile(blob, name)).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
