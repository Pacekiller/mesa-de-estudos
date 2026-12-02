import type { WidgetRec } from './types';
import { getDef } from './registry.svelte';

/**
 * Menções no texto guardado (sem dependências da mesa, para o cálculo na gravação).
 *
 * Widgets:
 * - Campos de texto simples guardam  @[w:<chave>]  ou  @[w:<chave>:<linha>].
 * - Texto rico guarda  <span data-mention="<chave>" data-line="<linha>">…</span>.
 *
 * Referências da Bibliografia (ref@, 0.7.0):
 * - Texto simples:  @[r:<chave>].  Texto rico:  <span data-ref="<chave>">…</span>.
 * - Dentro do app, o alvo de uma menção a referência é escrito "r:<chave>" (o mesmo valor
 *   que vai para o campo `mentions` do widget); o de um widget é só a chave dele.
 *
 * Na tela, a menção a widget mostra  @widget:[Mesa]:[Tipo]:[Nome]:[linha]  com o nome atual,
 * e a menção a referência mostra "Autor (ano)": renomear, mover ou corrigir não quebra nada.
 */
export const TOKEN = /@\[(w|r):([a-z0-9]{6,40})(?::(\d{1,6}))?\]/g;
/** No JSON dos dados as aspas do atributo aparecem escapadas. */
const SPAN = /data-mention=\\?"([a-z0-9]{6,40})\\?"/g;
const REF_SPAN = /data-ref=\\?"([a-z0-9]{6,40})\\?"/g;

/** Prefixo do alvo de uma menção a referência. */
export const REF = 'r:';
export const isRef = (target: string) => target.startsWith(REF);
/** Alvo da menção a partir do que o TOKEN encontrou (tipo e chave). */
export const targetOf = (kind: string, key: string) => (kind === 'r' ? REF + key : key);

export const tokenOf = (target: string, line?: number | null) =>
  isRef(target) ? `@[r:${target.slice(REF.length)}]` : `@[w:${target}${line ? `:${line}` : ''}]`;

/** Widget de extensão ainda não aprovada: fica fora das menções. */
export const outOfMentions = (w: WidgetRec) => !!getDef(w.type)?.maxOpen || (w.type.startsWith('ext:') && !getDef(w.type));

/** O que o widget cita (chaves de widgets e "r:<chave>" de referências), sem repetir e sem ele. */
export function extractMentions(w: WidgetRec): string[] {
  if (outOfMentions(w)) return [];
  const s = JSON.stringify(w.data ?? {});
  const out = new Set<string>();
  const add = (t: string) => {
    if (t !== w.id && out.size < 300) out.add(t);
  };
  TOKEN.lastIndex = 0;
  for (const m of s.matchAll(TOKEN)) add(targetOf(m[1], m[2]));
  for (const [re, ref] of [[SPAN, false], [REF_SPAN, true]] as const) {
    re.lastIndex = 0;
    for (const m of s.matchAll(re)) add(ref ? REF + m[1] : m[1]);
  }
  return [...out];
}
