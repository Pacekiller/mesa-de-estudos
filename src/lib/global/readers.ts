import type { WidgetRec } from '../core/types';
import { refs } from '../core/account.svelte';
import { fileStatus } from '../core/files.svelte';
import { globalUi } from './global.svelte';

/**
 * Limite de leitores destacados (M1 da 0.7.0): ao destacar o quarto, sai o de arquivo maior.
 * Na Leitura, conta o PDF da referência vinculada; sem arquivo, vale zero. Empate: o usado há
 * mais tempo (mais abaixo na pilha da camada global).
 */
function fileKey(w: WidgetRec): string | null {
  const d = (w.data ?? {}) as { ref?: string; file?: string | null };
  if (d.ref) return refs.items[d.ref]?.file || null;
  return w.type === 'pdf' ? d.file || null : null;
}

export async function readerSize(w: WidgetRec): Promise<number> {
  const known = w.type === 'pdf' && !(w.data as { ref?: string }).ref ? +(w.data as { size?: number }).size! || 0 : 0;
  if (known) return known;
  const key = fileKey(w);
  if (!key) return 0;
  try {
    return (await fileStatus(key)).size || 0;
  } catch {
    return 0;
  }
}

/** O leitor destacado que sai para dar lugar a outro. */
export async function heaviestReader(list: WidgetRec[]): Promise<{ w: WidgetRec; size: number } | null> {
  let best: { w: WidgetRec; size: number } | null = null;
  for (const w of list) {
    const size = await readerSize(w);
    const z = globalUi.z[w.id] ?? 0;
    if (!best || size > best.size || (size === best.size && z < (globalUi.z[best.w.id] ?? 0))) best = { w, size };
  }
  return best;
}
