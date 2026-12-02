/**
 * Camada global (versão 0.7.0): o que fica por cima de qualquer mesa e não pertence a nenhuma.
 * A calculadora, a Bibliografia e os widgets destacados da mesa (PDF e Leitura).
 *
 * - `hidden`: Ctrl+Alt+P esconde a camada inteira sem fechar nada (a leitura em voz alta segue).
 * - `top`: a pilha dos painéis; clicar num painel o traz para a frente. Começa bem acima da
 *   ordem dos widgets da mesa, para a camada ficar sempre por cima deles.
 * - `z`: lugar de cada widget destacado na pilha (só neste dispositivo).
 * - `view`: a área útil da janela, abaixo da barra superior (acompanha o tamanho da janela).
 */
const BIB_OPEN = 'mesa:painel:bib:aberto';
const wasOpen = () => {
  try {
    return localStorage.getItem(BIB_OPEN) === '1';
  } catch {
    return false;
  }
};

export const globalUi = $state({
  hidden: false,
  /** Bibliografia aberta (lembrada neste dispositivo ao recarregar). */
  bib: wasOpen(),
  /** Referência a mostrar em destaque ao abrir a Bibliografia (menção ref@, M2). */
  bibFocus: '',
  top: 10000,
  z: {} as Record<string, number>,
  view: { top: 0, w: 1280, h: 720 }
});

/** No máximo três leitores destacados ao mesmo tempo (memória e voz). */
export const MAX_GLOBAL_READERS = 3;

/** Mede a área útil (chamado ao montar a mesa e quando a janela muda de tamanho). */
export function measureView() {
  if (typeof document === 'undefined') return;
  const bar = document.querySelector<HTMLElement>('header.bar');
  const top = bar ? Math.round(bar.getBoundingClientRect().bottom) : 0;
  const v = globalUi.view;
  if (v.top !== top || v.w !== window.innerWidth || v.h !== window.innerHeight - top) {
    globalUi.view = { top, w: window.innerWidth, h: window.innerHeight - top };
  }
}
if (typeof window !== 'undefined') window.addEventListener('resize', measureView);

/** Próximo lugar no topo da pilha da camada global. */
export const raise = () => ++globalUi.top;

export function toggleGlobal() {
  globalUi.hidden = !globalUi.hidden;
}

function rememberBib(on: boolean) {
  try {
    if (on) localStorage.setItem(BIB_OPEN, '1');
    else localStorage.removeItem(BIB_OPEN);
  } catch {}
}

export function openBib(focus = '') {
  globalUi.hidden = false;
  globalUi.bib = true;
  globalUi.bibFocus = focus;
  rememberBib(true);
}

export function closeBib() {
  globalUi.bib = false;
  rememberBib(false);
}

export interface PanelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Posição e tamanho de um painel, guardados neste dispositivo. */
export function loadRect(key: string, def: () => PanelRect): PanelRect {
  try {
    const r = JSON.parse(localStorage.getItem(`mesa:painel:${key}`) ?? 'null');
    if (r && [r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && isFinite(n))) return r;
  } catch {}
  return def();
}

export function saveRect(key: string, r: PanelRect) {
  try {
    localStorage.setItem(`mesa:painel:${key}`, JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }));
  } catch {}
}

/** Área útil da janela, abaixo da barra superior. */
export function viewArea(): PanelRect {
  const bar = document.querySelector<HTMLElement>('header.bar');
  const y = bar ? bar.getBoundingClientRect().bottom : 0;
  return { x: 0, y, w: window.innerWidth, h: window.innerHeight - y };
}

/** Mantém o painel alcançável: o título sempre dentro da janela. */
export function clampRect(r: PanelRect, min: { w: number; h: number }): PanelRect {
  const a = viewArea();
  const w = Math.max(min.w, Math.min(r.w, a.w));
  const h = Math.max(min.h, Math.min(r.h, a.h));
  return { w, h, x: Math.max(0, Math.min(r.x, a.w - Math.min(w, 120))), y: Math.max(a.y, Math.min(r.y, a.y + a.h - 40)) };
}
