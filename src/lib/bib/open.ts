import { refs } from '../core/account.svelte';
import { addWidget, bringToFront, desk, openWidgets, restoreWidget } from '../core/desk.svelte';
import { closeBib, globalUi, openBib } from '../global/global.svelte';
import { toast } from '../ui/dialogs.svelte';

/**
 * A Bibliografia fica na camada global, por cima da mesa: o leitor aberto na mesa ficaria
 * escondido atrás dela. Então ela fecha (com "Reabrir" no aviso). Leitor destacado já fica
 * por cima e não precisa disso.
 */
function reveal(id: string | null): string | null {
  const w = id ? desk.widgets[id] : null;
  if (w && !w.global && globalUi.bib && !globalUi.hidden) {
    closeBib();
    toast('Bibliografia fechada para mostrar o leitor.', () => openBib(), 'Reabrir');
  }
  return id;
}

/**
 * Abre o PDF de uma referência no leitor (widget PDF) da mesa aberta. Se já há um leitor dela
 * aberto aqui, ele vem para a frente; se há um guardado (fechado), ele volta.
 */
export function openInReader(refId: string): string | null {
  return reveal(openReader(refId));
}

function openReader(refId: string): string | null {
  const r = refs.items[refId];
  if (!r) return null;
  const open = openWidgets().find((w) => w.type === 'pdf' && (w.data as { ref?: string }).ref === refId);
  if (open) {
    bringToFront(open.id);
    return open.id;
  }
  const saved = Object.values(desk.widgets).find((w) => w.type === 'pdf' && !w.gone && w.closed && (w.data as { ref?: string }).ref === refId);
  if (saved) {
    restoreWidget({ ...saved, closed: false, desk: desk.current, updatedAt: Date.now() });
    bringToFront(saved.id);
    return saved.id;
  }
  const title = `PDF · ${r.citekey || r.fields.title || 'referência'}`.slice(0, 200);
  const w = addWidget('pdf', { x: 120, y: 60 }, {
    title,
    w: 760,
    h: 680,
    data: { file: null, name: '', size: 0, ref: refId, page: r.progress.page || 1 }
  });
  return w?.id ?? null;
}
