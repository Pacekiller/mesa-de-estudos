import type { WidgetRec } from './types';
import { getDef } from './registry.svelte';

/**
 * Menções no texto guardado (sem dependências da mesa, para o cálculo na gravação).
 *
 * - Campos de texto simples guardam  @[w:<chave>]  ou  @[w:<chave>:<linha>].
 * - Texto rico guarda  <span data-mention="<chave>" data-line="<linha>">…</span>.
 *
 * Na tela, as duas viram  @widget:[Mesa]:[Tipo]:[Nome]:[linha]  com o nome atual do widget,
 * então renomear ou mover não quebra a menção.
 */
export const TOKEN = /@\[w:([a-z0-9]{6,40})(?::(\d{1,6}))?\]/g;
/** No JSON dos dados as aspas do atributo aparecem escapadas. */
const SPAN = /data-mention=\\?"([a-z0-9]{6,40})\\?"/g;

export const tokenOf = (id: string, line?: number | null) => `@[w:${id}${line ? `:${line}` : ''}]`;

/** Widget de extensão ainda não aprovada: fica fora das menções. */
export const outOfMentions = (w: WidgetRec) => !!getDef(w.type)?.maxOpen || (w.type.startsWith('ext:') && !getDef(w.type));

/** Chaves que o widget cita, sem repetir e sem a própria. */
export function extractMentions(w: WidgetRec): string[] {
  if (outOfMentions(w)) return [];
  const s = JSON.stringify(w.data ?? {});
  const out = new Set<string>();
  for (const re of [TOKEN, SPAN]) {
    re.lastIndex = 0;
    for (const m of s.matchAll(re)) if (m[1] !== w.id && out.size < 300) out.add(m[1]);
  }
  return [...out];
}
