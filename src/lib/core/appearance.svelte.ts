import { savePrefs, session } from './session.svelte';

/**
 * Aparência da mesa: cor de fundo e grade.
 * Fica no dispositivo e, com conta, também nas preferências da conta (vale em qualquer
 * dispositivo). Na fase 4, com várias mesas, passa a ser guardada em cada mesa.
 */
export interface Look {
  /** Cor de fundo em HEX, ou null para seguir o tema claro/escuro. */
  bg: string | null;
  grid: boolean;
  /** Widgets novos nascem com a barra de ferramentas visível. */
  tools: boolean;
}

const KEY = 'mesa:look';
export const SUGGESTED = ['#DCE5E3', '#F4EFE6', '#E6ECF5', '#EFE7F3', '#1E2430', '#12302A', '#2A2233', '#FFFFFF'];
export const isHex = (s: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s.trim());

function read(): Look {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object') return { bg: typeof v.bg === 'string' && isHex(v.bg) ? v.bg : null, grid: v.grid !== false, tools: v.tools !== false };
  } catch {}
  return { bg: null, grid: true, tools: true };
}

export const look = $state<Look>(read());

/** Luminância relativa (0 = preto, 1 = branco). */
function luminance(hex: string): number {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Aplica a aparência às variáveis CSS da página. */
export function applyLook() {
  const st = document.documentElement.style;
  if (look.bg) {
    st.setProperty('--desk', look.bg);
    const dark = luminance(look.bg) < 0.3;
    st.setProperty('--grid', dark ? 'rgba(255,255,255,.055)' : 'rgba(30,70,75,.09)');
    st.setProperty('--grid-strong', dark ? 'rgba(255,255,255,.11)' : 'rgba(30,70,75,.17)');
  } else {
    st.removeProperty('--desk');
    st.removeProperty('--grid');
    st.removeProperty('--grid-strong');
  }
  if (!look.grid) {
    st.setProperty('--grid', 'transparent');
    st.setProperty('--grid-strong', 'transparent');
  }
}

let timer: ReturnType<typeof setTimeout>;

/** Muda a aparência, grava no dispositivo e, com conta, nas preferências da conta. */
export function setLook(patch: Partial<Look>, persist = true) {
  Object.assign(look, patch);
  applyLook();
  if (!persist) return;
  try {
    localStorage.setItem(KEY, JSON.stringify($state.snapshot(look)));
  } catch {}
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (session.user) void savePrefs({ appearance: $state.snapshot(look) }).catch(() => {});
  }, 600);
}

/** Ao entrar numa conta, a aparência gravada nela prevalece sobre a do dispositivo. */
export function adoptAccountLook() {
  const a = session.user?.prefs?.appearance;
  if (a && typeof a === 'object') setLook({ bg: typeof a.bg === 'string' && isHex(a.bg) ? a.bg : null, grid: a.grid !== false, tools: a.tools !== false }, false);
}
