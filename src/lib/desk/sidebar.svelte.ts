/**
 * Barra lateral de widgets (0.8.0, M3): o que era o menu "+ Widget", agora um painel à
 * esquerda da mesa que a empurra para o lado. Aberta ou fechada fica neste dispositivo.
 */
const KEY = 'mesa:lateral';

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export const sideUi = $state({ open: read() });

export function setSide(open: boolean) {
  sideUi.open = open;
  try {
    localStorage.setItem(KEY, open ? '1' : '0');
  } catch {}
}

/** Leva o foco ao primeiro tipo de widget da barra lateral (depois de ela aparecer). */
export function focusSide() {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('.side .pm-add')?.focus());
}
