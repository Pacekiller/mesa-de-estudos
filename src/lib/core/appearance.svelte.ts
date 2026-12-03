import { savePrefs, session } from './session.svelte';
import { AUTO, isHex, sanitizeTheme, type Theme } from './themes';

export { isHex };

/**
 * Aparência da conta (0.8.0, M4: temas).
 *
 * - `look`: o tema da conta ("auto" = Claro ou Escuro, como o sistema), o fundo e a grade
 *   padrão das mesas que não escolheram os seus, e a barra de ferramentas dos widgets novos.
 * - `themes.custom`: os temas próprios.
 *
 * Ficam no dispositivo e, com conta, também nas preferências da conta (valem em qualquer
 * dispositivo). O tema, o fundo e a grade de cada mesa ficam na própria mesa (theme.svelte.ts).
 */
export interface Look {
  /** Fundo padrão das mesas em HEX, ou null para o fundo do tema. */
  bg: string | null;
  grid: boolean;
  /** Widgets novos nascem com a barra de ferramentas visível. */
  tools: boolean;
  /** Tema da conta: "auto" ou o id de um tema. */
  theme: string;
}

const KEY = 'mesa:look';
const THEMES_KEY = 'mesa:themes';
export const SUGGESTED = ['#DCE5E3', '#F4EFE6', '#E6ECF5', '#EFE7F3', '#1E2430', '#12302A', '#2A2233', '#FFFFFF'];
export const THEMES_MAX = 30;

function normLook(v: any): Look {
  return {
    bg: v && typeof v.bg === 'string' && isHex(v.bg) ? v.bg : null,
    grid: v?.grid !== false,
    tools: v?.tools !== false,
    theme: typeof v?.theme === 'string' && /^[a-z0-9-]{3,40}$/.test(v.theme) ? v.theme : AUTO
  };
}
const normThemes = (v: any): Theme[] =>
  (Array.isArray(v) ? v : [])
    .map(sanitizeTheme)
    .filter((x): x is Theme => !!x)
    .filter((x, i, all) => all.findIndex((y) => y.id === x.id) === i)
    .slice(0, THEMES_MAX);

function read<T>(key: string, norm: (v: any) => T): T {
  try {
    return norm(JSON.parse(localStorage.getItem(key) || 'null'));
  } catch {
    return norm(null);
  }
}

export const look = $state<Look>(read(KEY, normLook));
export const themes = $state<{ custom: Theme[] }>({ custom: read(THEMES_KEY, normThemes) });

/** O sistema está no modo escuro (para o tema automático). */
export const sys = $state({ dark: false });
if (typeof window !== 'undefined' && window.matchMedia) {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  sys.dark = mq.matches;
  mq.addEventListener?.('change', (e) => (sys.dark = e.matches));
}

// Outra janela do app (widget destacado) mudou a aparência: acompanha.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) Object.assign(look, read(KEY, normLook));
    else if (e.key === THEMES_KEY) themes.custom = read(THEMES_KEY, normThemes);
  });
}

let timer: ReturnType<typeof setTimeout>;
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify($state.snapshot(look)));
    localStorage.setItem(THEMES_KEY, JSON.stringify($state.snapshot(themes.custom)));
  } catch {}
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (session.user) void savePrefs({ appearance: $state.snapshot(look), themes: $state.snapshot(themes.custom) }).catch(() => {});
  }, 600);
}

/** Muda a aparência da conta: grava no dispositivo e, com conta, nas preferências. */
export function setLook(patch: Partial<Look>, save = true) {
  Object.assign(look, patch);
  if (save) persist();
}

/** Troca a lista de temas próprios (criar, editar, apagar). */
export function setThemes(list: Theme[]) {
  themes.custom = normThemes(list);
  persist();
}

/** Ao entrar numa conta, a aparência e os temas gravados nela prevalecem sobre os do dispositivo. */
export function adoptAccountLook() {
  const p = session.user?.prefs;
  if (p?.appearance && typeof p.appearance === 'object') Object.assign(look, normLook(p.appearance));
  if (Array.isArray(p?.themes)) themes.custom = normThemes(p.themes);
  try {
    localStorage.setItem(KEY, JSON.stringify($state.snapshot(look)));
    localStorage.setItem(THEMES_KEY, JSON.stringify($state.snapshot(themes.custom)));
  } catch {}
}

/** Backup: junta temas próprios de fora (os que não existem aqui, pelo id). Devolve quantos entraram. */
export function mergeThemes(raw: unknown): number {
  const add = normThemes(raw).filter((t) => !themes.custom.some((x) => x.id === t.id));
  if (!add.length) return 0;
  setThemes([...themes.custom, ...add]);
  return add.length;
}
