import { refs, type RefRec } from '../core/account.svelte';
import { copyRich } from '../core/clipboard';
import { toast } from '../ui/dialogs.svelte';
import { openBib } from '../global/global.svelte';
import { toAbntList } from './abnt.ts';

/**
 * Copiar a referência ABNT (0.7.0, M2): do leitor de PDF e do menu da Bibliografia. Vários
 * registros saem em ordem alfabética, um por parágrafo. O aviso diz o que falta e leva à
 * referência para completar.
 */
export async function copyAbnt(list: RefRec[]): Promise<boolean> {
  if (!list.length) return false;
  const out = toAbntList(list.map((r) => ({ type: r.type, citekey: r.citekey, fields: r.fields, id: r.id })));
  const ok = await copyRich(out.html, out.text);
  if (!ok) {
    toast('Não foi possível usar a área de transferência.');
    return false;
  }
  const n = list.length;
  const what = n === 1 ? 'Referência ABNT copiada' : `${n} referências ABNT copiadas`;
  if (!out.missing.length) {
    toast(`${what}.`);
    return true;
  }
  const first = out.missing[0];
  const id = (first.item as { id?: string }).id ?? '';
  const ref = refs.items[id];
  const who = ref?.citekey || ref?.fields.title || 'uma referência';
  const more = out.missing.length > 1 ? ` (e mais ${out.missing.length - 1} incompleta${out.missing.length > 2 ? 's' : ''})` : '';
  toast(`${what}. Falta em ${who}: ${first.missing.join(', ')}${more}.`, () => openBib(id), 'Completar');
  return true;
}
