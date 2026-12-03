/**
 * Temas (0.8.0, M4). Um tema é um conjunto nomeado das cores do app (as variáveis CSS de
 * app.css) e, opcionalmente, das fontes. Este arquivo é puro (sem estado nem DOM), para os
 * testes em scripts/test-themes.mts.
 *
 * - Temas prontos: Claro, Escuro (os de sempre), Sépia, Azul noite e Alto contraste.
 * - "Automático" (AUTO): Claro ou Escuro, como o sistema.
 * - Temas próprios: cópias editáveis, guardadas na conta (prefs.themes).
 */

export type ColorKey = 'desk' | 'panel' | 'panel2' | 'ink' | 'muted' | 'line' | 'accent' | 'accentInk' | 'paper' | 'rule' | 'margin' | 'ok' | 'warn';
export type FontRole = 'display' | 'ui' | 'hand';
export type Colors = Record<ColorKey, string>;

export interface Theme {
  id: string;
  name: string;
  /** Fundo escuro: define color-scheme e o que "segue o tema escuro" (ex.: leitor noturno). */
  dark: boolean;
  c: Colors;
  /** Fontes por papel; ausente = a fonte padrão daquele papel. */
  f: Partial<Record<FontRole, string>>;
  builtin?: boolean;
}

export const AUTO = 'auto';

/** Variável CSS de cada cor. */
export const VARS: Record<ColorKey, string> = {
  desk: '--desk', panel: '--panel', panel2: '--panel-2', ink: '--ink', muted: '--muted', line: '--line',
  accent: '--accent', accentInk: '--accent-ink', paper: '--paper', rule: '--rule', margin: '--margin', ok: '--ok', warn: '--warn'
};
export const FONT_VARS: Record<FontRole, string> = { display: '--f-display', ui: '--f-ui', hand: '--f-hand' };
/** Fontes padrão de cada papel (as de app.css), usadas como reserva. */
export const FONT_DEFAULT: Record<FontRole, string> = {
  display: '"Bricolage Grotesque","Trebuchet MS",sans-serif',
  ui: '"IBM Plex Sans","Segoe UI",Roboto,sans-serif',
  hand: '"Caveat","Segoe Print","Comic Sans MS",cursive'
};
export const FONT_LABEL: Record<FontRole, string> = { display: 'Títulos', ui: 'Texto', hand: 'Notas manuscritas' };
/** Fontes que já vêm com o app (valem em qualquer computador). */
export const BUNDLED_FONTS = ['Bricolage Grotesque', 'IBM Plex Sans', 'IBM Plex Mono', 'Literata', 'Caveat'];

/** As cores que o editor de temas mostra; as outras são derivadas ou vêm do tema de base. */
export const EDITABLE: { k: ColorKey; label: string }[] = [
  { k: 'desk', label: 'Fundo da mesa' },
  { k: 'panel', label: 'Painéis e widgets' },
  { k: 'ink', label: 'Texto' },
  { k: 'muted', label: 'Texto secundário' },
  { k: 'line', label: 'Bordas' },
  { k: 'accent', label: 'Destaque' },
  { k: 'paper', label: 'Papel (caderno)' }
];

const t = (id: string, name: string, dark: boolean, c: Colors): Theme => ({ id, name, dark, c, f: {}, builtin: true });

export const BUILTIN: Theme[] = [
  t('claro', 'Claro', false, {
    desk: '#DCE5E3', panel: '#FBFCFB', panel2: '#EEF2F1', ink: '#1B292D', muted: '#586A6F', line: '#C6D1D0',
    accent: '#2B45C4', accentInk: '#FFFFFF', paper: '#FFFEF6', rule: '#B7C9E8', margin: '#E39A9A', ok: '#1C8556', warn: '#C0531A'
  }),
  t('escuro', 'Escuro', true, {
    desk: '#12302A', panel: '#1E2A27', panel2: '#26342F', ink: '#E8EFEA', muted: '#9BAFA7', line: '#3A4B45',
    accent: '#F2C94C', accentInk: '#1C1A0C', paper: '#222B27', rule: '#3A4A60', margin: '#7C4646', ok: '#5BD19A', warn: '#F0935A'
  }),
  t('sepia', 'Sépia', false, {
    desk: '#E6DBC3', panel: '#F8F1E2', panel2: '#EEE4D0', ink: '#3B2F22', muted: '#6F604B', line: '#D3C3A3',
    accent: '#8B4A1C', accentInk: '#FFFFFF', paper: '#FCF6E8', rule: '#C9B48F', margin: '#C98A7A', ok: '#4E7A3A', warn: '#B5541C'
  }),
  t('azul-noite', 'Azul noite', true, {
    desk: '#0F1724', panel: '#172235', panel2: '#1F2C43', ink: '#E3EAF5', muted: '#98A8C1', line: '#30405C',
    accent: '#6CA8FF', accentInk: '#0A1424', paper: '#1A2538', rule: '#33476A', margin: '#7A4A5A', ok: '#5FD3A0', warn: '#F2A65E'
  }),
  t('alto-contraste', 'Alto contraste', true, {
    desk: '#000000', panel: '#0A0A0A', panel2: '#1C1C1C', ink: '#FFFFFF', muted: '#D6D6D6', line: '#A0A0A0',
    accent: '#FFD400', accentInk: '#000000', paper: '#050505', rule: '#4A6FA5', margin: '#B05050', ok: '#5CFF9C', warn: '#FF9E5C'
  })
];

export const builtinById = (id: string) => BUILTIN.find((x) => x.id === id);

/* ------------------------------------------------------------------ cores */

export const isHex = (s: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(s ?? '').trim());

function rgb(hex: string): [number, number, number] {
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
const toHex = (n: number[]) => '#' + n.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();

/** Luminância relativa (WCAG): 0 = preto, 1 = branco. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste (WCAG), de 1 a 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Mistura duas cores (t = 0: a; t = 1: b). */
export function mix(a: string, b: string, k: number): string {
  const p = rgb(a), q = rgb(b);
  return toHex(p.map((v, i) => v + (q[i] - v) * k));
}

export const isDarkColor = (hex: string) => luminance(hex) < 0.3;

/** Texto sobre a cor de destaque: branco ou quase preto, o que contrastar mais. */
export const inkOn = (bg: string) => (contrast(bg, '#FFFFFF') >= contrast(bg, '#111111') ? '#FFFFFF' : '#111111');

/** Cores da grade sobre um fundo. */
export function gridFor(bg: string): { grid: string; strong: string } {
  return isDarkColor(bg) ? { grid: 'rgba(255,255,255,.055)', strong: 'rgba(255,255,255,.11)' } : { grid: 'rgba(30,70,75,.09)', strong: 'rgba(30,70,75,.17)' };
}

/* ----------------------------------------------------------------- temas */

/**
 * Tema editado: aplica as cores mudadas e refaz as derivadas (painel secundário, texto sobre
 * o destaque, escuro ou claro). Régua, margem, ok e alerta vêm do tema de base.
 */
export function derive(base: Theme, patch: Partial<Colors>): Theme {
  const c: Colors = { ...base.c };
  for (const { k } of EDITABLE) if (patch[k] && isHex(patch[k]!)) c[k] = patch[k]!.toUpperCase();
  const dark = isDarkColor(c.panel);
  c.panel2 = mix(c.panel, c.ink, dark ? 0.07 : 0.05);
  c.accentInk = inkOn(c.accent);
  // Régua e margem do caderno seguem o claro ou escuro do papel.
  const ref = builtinById(dark ? 'escuro' : 'claro')!;
  if (isDarkColor(c.paper) !== isDarkColor(base.c.paper)) {
    c.rule = ref.c.rule;
    c.margin = ref.c.margin;
  }
  if (dark !== base.dark) {
    c.ok = ref.c.ok;
    c.warn = ref.c.warn;
  }
  return { ...base, c, dark, builtin: false };
}

/** Problemas de leitura de um tema (mensagens curtas), pela razão de contraste da WCAG. */
export function contrastIssues(th: Theme): string[] {
  const out: string[] = [];
  const r = (a: string, b: string) => contrast(a, b);
  if (r(th.c.ink, th.c.panel) < 4.5) out.push(`Texto sobre os painéis: contraste ${r(th.c.ink, th.c.panel).toFixed(1)}:1 (o mínimo recomendado é 4,5:1).`);
  if (r(th.c.ink, th.c.paper) < 4.5) out.push(`Texto sobre o papel: contraste ${r(th.c.ink, th.c.paper).toFixed(1)}:1 (mínimo 4,5:1).`);
  if (r(th.c.muted, th.c.panel) < 3) out.push(`Texto secundário: contraste ${r(th.c.muted, th.c.panel).toFixed(1)}:1 (mínimo 3:1).`);
  if (r(th.c.accentInk, th.c.accent) < 4.5) out.push(`Texto sobre o destaque: contraste ${r(th.c.accentInk, th.c.accent).toFixed(1)}:1 (mínimo 4,5:1).`);
  return out;
}

const FONT_RE = /^[\p{L}\p{N} .,'&()_+-]{1,64}$/u;
/** Nome de fonte aceitável (vai para o CSS entre aspas). */
export const okFont = (s: unknown) => typeof s === 'string' && FONT_RE.test(s.trim()) && !/["\\;{}<>]/.test(s);

/** CSS da fonte de um papel: a escolhida, com a padrão como reserva. */
export const fontStack = (role: FontRole, name?: string) => (name && okFont(name) ? `"${name.trim()}",${FONT_DEFAULT[role]}` : FONT_DEFAULT[role]);

const ID_RE = /^[a-z0-9-]{3,40}$/;
export const NAME_MAX = 40;

/** Tema próprio vindo de fora (conta, backup): só o que é válido; null se não serve. */
export function sanitizeTheme(raw: any): Theme | null {
  if (!raw || typeof raw !== 'object' || !ID_RE.test(String(raw.id ?? '')) || builtinById(raw.id) || raw.id === AUTO) return null;
  const base = builtinById(raw.dark ? 'escuro' : 'claro')!;
  const c = { ...base.c };
  for (const k of Object.keys(VARS) as ColorKey[]) if (isHex(raw.c?.[k])) c[k] = String(raw.c[k]).toUpperCase();
  const f: Theme['f'] = {};
  for (const role of Object.keys(FONT_VARS) as FontRole[]) if (okFont(raw.f?.[role])) f[role] = String(raw.f[role]).trim();
  const name = String(raw.name ?? '').trim().slice(0, NAME_MAX) || 'Tema';
  return { id: raw.id, name, dark: isDarkColor(c.panel), c, f };
}

/**
 * Tema em uso para uma escolha (id), com os próprios e o claro ou escuro do sistema.
 * Escolha vazia, "auto" ou um tema que não existe mais: Claro ou Escuro, como o sistema.
 */
export function resolveTheme(id: string | undefined, custom: Theme[], systemDark: boolean): Theme {
  if (id && id !== AUTO) {
    const found = builtinById(id) ?? custom.find((x) => x.id === id);
    if (found) return found;
  }
  return builtinById(systemDark ? 'escuro' : 'claro')!;
}

/** Id novo para um tema próprio. */
export function newThemeId(taken: string[]): string {
  for (;;) {
    const id = 'tema-' + Math.random().toString(36).slice(2, 10);
    if (!taken.includes(id)) return id;
  }
}
