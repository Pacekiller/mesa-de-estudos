import { look, sys, themes } from './appearance.svelte';
import { desks } from './desks.svelte';
import { BUILTIN, FONT_VARS, fontStack, gridFor, resolveTheme, VARS, type ColorKey, type FontRole, type Theme } from './themes';
import type { DeskLook } from './types';

/**
 * Tema em uso (0.8.0, M4).
 *
 * Cada mesa pode ter o seu tema, fundo e grade (desks.look); o que ela não escolheu vem da
 * conta. O app aplica o da mesa aberta; uma janela destacada, o da mesa do widget. No mapa
 * global e na mesa compartilhada (que é de outra pessoa), vale o da conta.
 */

/** Gerenciador de temas aberto. */
export const themeUi = $state({ open: false });

/** Qual mesa decide a aparência agora (null = a da conta). Definido pelo App. */
export const themeCtx = $state({ desk: null as string | null });

export const deskLook = (key: string | null): DeskLook => (key ? (desks.items[key]?.look ?? {}) : {});

/** Muda a aparência de uma mesa. `undefined` num campo volta a seguir a conta. */
export function setDeskLook(key: string, patch: Partial<Record<keyof DeskLook, unknown>>) {
  const d = desks.items[key];
  if (!d) return;
  const next: Record<string, unknown> = { ...(d.look ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  desks.put({ ...d, look: Object.keys(next).length ? (next as DeskLook) : undefined, updatedAt: Date.now() });
}

/** Todos os temas para escolher: os prontos e os próprios. */
export const allThemes = (): Theme[] => [...BUILTIN, ...themes.custom];

/** O que vale agora: tema, fundo e grade. */
export function current(key: string | null = themeCtx.desk) {
  const dl = deskLook(key);
  const theme = resolveTheme(dl.theme ?? look.theme, themes.custom, sys.dark);
  const bg = dl.bg !== undefined ? dl.bg : look.bg;
  const grid = dl.grid ?? look.grid;
  return { theme, bg: bg ?? null, grid };
}

/** O tema em uso tem fundo escuro (o leitor de PDF noturno segue isto). */
export const themeDark = () => current().theme.dark;

/** Aplica um tema às variáveis CSS da página. */
export function applyTheme(theme: Theme, bg: string | null, grid: boolean) {
  const root = document.documentElement;
  const st = root.style;
  for (const k of Object.keys(VARS) as ColorKey[]) st.setProperty(VARS[k], theme.c[k]);
  for (const role of Object.keys(FONT_VARS) as FontRole[]) {
    if (theme.f[role]) st.setProperty(FONT_VARS[role], fontStack(role, theme.f[role]));
    else st.removeProperty(FONT_VARS[role]);
  }
  const desk = bg ?? theme.c.desk;
  st.setProperty('--desk', desk);
  const g = gridFor(desk);
  st.setProperty('--grid', grid ? g.grid : 'transparent');
  st.setProperty('--grid-strong', grid ? g.strong : 'transparent');
  root.dataset.theme = theme.dark ? 'dark' : 'light';
}

/** Mantém a página com o tema certo (chamado uma vez pelo App). */
export function startThemes() {
  $effect.root(() => {
    $effect(() => {
      const { theme, bg, grid } = current();
      applyTheme(theme, bg, grid);
    });
  });
}
