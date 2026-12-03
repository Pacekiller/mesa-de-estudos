import { isTauri } from './util';
import { BUNDLED_FONTS, okFont } from './themes';

/**
 * Fontes do computador para os temas (0.8.0, M4). Nenhum caminho pede administrador.
 *
 * - App instalado: o comando Rust `fontes_sistema` lê as pastas de fontes.
 * - Web (Chrome e Edge): a Local Font Access API, que pede permissão à pessoa.
 * - Outros navegadores: não há lista; a pessoa digita o nome (conferido com fontAvailable).
 */

/** Dá para listar as fontes neste ambiente? */
export const canListFonts = () => isTauri() || (typeof window !== 'undefined' && 'queryLocalFonts' in window);

let cache: string[] | null = null;

/** Famílias instaladas (sem repetição, em ordem), ou null se não deu para listar. */
export async function listSystemFonts(): Promise<string[] | null> {
  if (cache) return cache;
  try {
    let names: string[] = [];
    if (isTauri()) {
      const { invoke } = await import('@tauri-apps/api/core');
      names = await invoke<string[]>('fontes_sistema');
    } else if ('queryLocalFonts' in window) {
      const list: { family: string }[] = await (window as any).queryLocalFonts();
      names = list.map((f) => f.family);
    } else return null;
    const seen = new Map<string, string>();
    for (const n of names) if (okFont(n) && !seen.has(n.toLowerCase())) seen.set(n.toLowerCase(), n.trim());
    cache = [...seen.values()].sort((a, b) => a.localeCompare(b, 'pt', { sensitivity: 'base' }));
    return cache;
  } catch {
    return null;
  }
}

/**
 * A fonte está disponível aqui? Mede um texto com ela e com duas fontes genéricas: se a
 * largura muda em relação às duas, a fonte existe. As que vêm com o app sempre contam.
 */
export function fontAvailable(name: string): boolean {
  if (!okFont(name)) return false;
  if (BUNDLED_FONTS.some((b) => b.toLowerCase() === name.trim().toLowerCase())) return true;
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return true;
  const sample = 'mmmmmmmmmmlli WwQq 0123 ãçé';
  const width = (font: string) => {
    ctx.font = `32px ${font}`;
    return ctx.measureText(sample).width;
  };
  return ['monospace', 'serif'].some((g) => width(`"${name.trim()}",${g}`) !== width(g));
}
