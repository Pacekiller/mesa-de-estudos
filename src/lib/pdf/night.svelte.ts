import { themeDark } from '../core/theme.svelte';

/**
 * Modo noturno do leitor de PDF (0.8.0, M5). Só muda o jeito de mostrar a página: o arquivo,
 * as anotações gravadas, o "Exportar anotado", a cópia de texto e a voz não mudam.
 *
 * - follow: liga sozinho quando o tema do app é escuro;
 * - on: ligado à mão (vale quando follow está desligado; clicar no Sol/Lua desliga o follow);
 * - bg: fundo cinza escuro (#1E1E1E, padrão) ou preto.
 * Fica neste dispositivo e vale para todos os PDFs.
 */
export type NightBg = 'gray' | 'black';
const KEY = 'mesa:noturno';
const TIP_KEY = 'mesa:noturno:dica';
/** Quantas vezes a dica aparece quando o noturno liga sozinho. */
export const TIP_TIMES = 3;

function read(): { follow: boolean; on: boolean; bg: NightBg } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return { follow: v?.follow !== false, on: v?.on === true, bg: v?.bg === 'black' ? 'black' : 'gray' };
  } catch {
    return { follow: true, on: false, bg: 'gray' };
  }
}

export const night = $state(read());

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) Object.assign(night, read());
  });
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify($state.snapshot(night)));
  } catch {}
}

/** O noturno está ligado agora? */
export const nightOn = () => (night.follow ? themeDark() : night.on);
/** Ligado só porque o tema é escuro (para a dica). */
export const nightByTheme = () => night.follow && themeDark();

/** Sol/Lua: troca o modo e passa a valer a escolha à mão. */
export function toggleNight() {
  night.on = !nightOn();
  night.follow = false;
  save();
}
export function setFollow(v: boolean) {
  night.follow = v;
  if (!v) night.on = themeDark();
  save();
}
export function setNightBg(bg: NightBg) {
  night.bg = bg;
  save();
}

/** Fundo da página no noturno e o quanto inverter para chegar nele (o branco vira esse fundo). */
export const NIGHT_BG: Record<NightBg, { color: string; invert: number }> = {
  gray: { color: '#1E1E1E', invert: 0.882 },
  black: { color: '#000000', invert: 1 }
};

let tipShown = false;
/**
 * A dica ainda deve aparecer? No máximo uma por abertura do app (com vários leitores abertos,
 * só o primeiro mostra), e conta uma vez a cada abertura em que ela aparece.
 */
export function takeTip(): boolean {
  if (tipShown) return false;
  tipShown = true;
  try {
    const n = Number(localStorage.getItem(TIP_KEY) || 0);
    if (n >= TIP_TIMES) return false;
    localStorage.setItem(TIP_KEY, String(n + 1));
    return true;
  } catch {
    return false;
  }
}
/** "Entendi" ou um clique no Sol/Lua: a dica não aparece mais. */
export function doneTip() {
  try {
    localStorage.setItem(TIP_KEY, String(TIP_TIMES));
  } catch {}
}
