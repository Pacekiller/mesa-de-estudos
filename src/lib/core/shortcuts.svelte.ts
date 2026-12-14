import { savePrefs, session } from './session.svelte';

/**
 * Atalhos de teclado personalizáveis.
 *
 * Cada ação tem um atalho padrão; o usuário pode trocar qualquer um na tela de atalhos
 * (tecla ?). As trocas ficam no dispositivo e, com conta, nas preferências da conta.
 *
 * Formato: "Ctrl+Shift+X". Letras e números usam a posição física da tecla (event.code),
 * então Ctrl+Shift+7 funciona igual no teclado ABNT2 e no americano. Símbolos (?, \) usam
 * o caractere digitado, e o Shift fica implícito.
 */

export type Scope = 'editor' | 'mesa' | 'leitor';

export interface Action {
  id: string;
  label: string;
  scope: Scope;
  def: string;
}

export const ACTIONS: Action[] = [
  { id: 'ed.bold', label: 'Negrito', scope: 'editor', def: 'Ctrl+B' },
  { id: 'ed.italic', label: 'Itálico', scope: 'editor', def: 'Ctrl+I' },
  { id: 'ed.underline', label: 'Sublinhado', scope: 'editor', def: 'Ctrl+U' },
  { id: 'ed.strike', label: 'Tachado', scope: 'editor', def: 'Ctrl+Shift+X' },
  { id: 'ed.highlight', label: 'Marca-texto', scope: 'editor', def: 'Ctrl+Shift+H' },
  { id: 'ed.ordered', label: 'Lista numerada (1.)', scope: 'editor', def: 'Ctrl+Shift+7' },
  { id: 'ed.bullet', label: 'Lista com marcadores (•)', scope: 'editor', def: 'Ctrl+Shift+8' },
  { id: 'ed.task', label: 'Lista de checkbox', scope: 'editor', def: 'Ctrl+Shift+9' },
  { id: 'ed.dash', label: 'Lista com travessão (-)', scope: 'editor', def: 'Ctrl+Shift+6' },
  { id: 'ed.alpha', label: 'Lista com letras (a)', scope: 'editor', def: 'Ctrl+Shift+5' },
  { id: 'ed.clear', label: 'Limpar formatação', scope: 'editor', def: 'Ctrl+\\' },
  { id: 'ed.math', label: 'Fórmula (LaTeX)', scope: 'editor', def: 'Ctrl+Shift+E' },
  { id: 'desk.add', label: 'Abrir a barra de widgets (☰)', scope: 'mesa', def: 'Ctrl+Alt+N' },
  { id: 'desk.menu', label: 'Abrir o seletor de mesas', scope: 'mesa', def: 'Ctrl+Alt+M' },
  { id: 'desk.next', label: 'Ir para a próxima mesa', scope: 'mesa', def: 'Ctrl+Alt+PageDown' },
  { id: 'desk.prev', label: 'Voltar para a mesa anterior', scope: 'mesa', def: 'Ctrl+Alt+PageUp' },
  { id: 'desk.map', label: 'Abrir ou fechar o mapa global', scope: 'mesa', def: 'Ctrl+Alt+G' },
  { id: 'global.toggle', label: 'Mostrar ou esconder os painéis globais (calculadora, Bibliografia e widgets destacados)', scope: 'mesa', def: 'Ctrl+Alt+P' },
  { id: 'desk.help', label: 'Abrir esta tela de atalhos', scope: 'mesa', def: '?' },
  { id: 'pdf.night', label: 'Leitor de PDF: ligar ou desligar o modo noturno', scope: 'leitor', def: 'Ctrl+Alt+O' },
  { id: 'w.tools', label: 'Mostrar por um momento a barra de ferramentas escondida do widget em foco', scope: 'mesa', def: 'Ctrl+Alt+B' }
];

/** Atalhos fixos, só para consulta na tela de ajuda. */
export const FIXED: [string, string][] = [
  ['Tab', 'No editor: recua o parágrafo ou desce um nível na lista'],
  ['Shift+Tab', 'No editor: volta o recuo ou sobe um nível na lista'],
  ['Esc', 'Sai do editor (depois, Tab segue para o próximo controle)'],
  ['Ctrl+Z', 'Desfazer'],
  ['Ctrl+Y ou Ctrl+Shift+Z', 'Refazer'],
  ['Ctrl+V', 'Colar; texto com marcações do WhatsApp ou Markdown vira formatação'],
  ['Ctrl+Shift+V', 'Colar como texto simples, sem converter'],
  ['- , * , 1. , a) , [ ]', 'No início da linha, seguidos de espaço: criam a lista correspondente'],
  ['PgUp e PgDown', 'Rolam só o widget em foco, nunca a mesa']
];

/** Atalhos que costumam pertencer ao sistema, ao KDE ou ao navegador. */
const SYSTEM: Record<string, string> = {
  'Ctrl+C': 'copiar', 'Ctrl+V': 'colar', 'Ctrl+X': 'recortar', 'Ctrl+A': 'selecionar tudo',
  'Ctrl+Z': 'desfazer', 'Ctrl+Y': 'refazer', 'Ctrl+Shift+Z': 'refazer', 'Ctrl+Shift+V': 'colar sem formatação',
  'Ctrl+F': 'buscar', 'Ctrl+P': 'imprimir', 'Ctrl+S': 'salvar página', 'Ctrl+W': 'fechar aba', 'Ctrl+T': 'nova aba',
  'Ctrl+N': 'nova janela', 'Ctrl+Q': 'sair', 'Ctrl+R': 'recarregar', 'Ctrl+L': 'barra de endereço',
  'Ctrl+Shift+Escape': 'gerenciador de tarefas', 'Ctrl+Alt+Delete': 'sistema', 'Ctrl+Alt+T': 'terminal (KDE, GNOME)',
  'Ctrl+Alt+L': 'bloquear a tela (alguns ambientes)', 'Ctrl+Escape': 'menu do sistema', 'Alt+F4': 'fechar janela',
  'Alt+Tab': 'trocar de janela', 'Ctrl+Shift+0': 'idioma do teclado (Windows)', 'F5': 'recarregar', 'F11': 'tela cheia', 'F12': 'ferramentas do desenvolvedor'
};

const KEY = 'mesa:keys';
const MODS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified', 'OS', 'Fn']);
const NAMED: Record<string, string> = { ' ': 'Espaço', Escape: 'Esc', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

function read(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (v && typeof v === 'object') return clean(v);
  } catch {}
  return {};
}

function clean(v: Record<string, unknown>): Record<string, string> {
  const ok: Record<string, string> = {};
  for (const a of ACTIONS) if (typeof v[a.id] === 'string' && (v[a.id] as string).length < 40) ok[a.id] = v[a.id] as string;
  return ok;
}

/** Só as trocas feitas pelo usuário; o resto usa o padrão. "" = sem atalho. */
export const keys = $state<{ custom: Record<string, string> }>({ custom: read() });

export const comboFor = (id: string): string => keys.custom[id] ?? ACTIONS.find((a) => a.id === id)?.def ?? '';

/** Atalho de um evento de teclado no formato usado aqui, ou null para teclas sozinhas de modificador. */
export function comboOf(ev: KeyboardEvent): string | null {
  const k = ev.key;
  if (!k || MODS.has(k)) return null;
  const c = ev.code || '';
  let main: string;
  let symbol = false;
  if (/^Key[A-Z]$/.test(c)) main = c.slice(3);
  else if (/^Digit\d$/.test(c)) main = c.slice(5);
  else if (/^Numpad\d$/.test(c)) main = c.slice(6);
  else if (/^F\d{1,2}$/.test(k)) main = k;
  else if (k.length === 1 && k !== ' ') {
    main = k.toUpperCase();
    symbol = true;
  } else main = NAMED[k] ?? k;
  // AltGr (Ctrl+Alt no Windows) digitando um símbolo não é atalho: ex. AltGr+Q = "/" no ABNT2.
  if (ev.ctrlKey && ev.altKey && !symbol && k.length === 1 && /^(Key|Digit)/.test(c) && k.toUpperCase() !== main) return null;
  const parts: string[] = [];
  if (ev.ctrlKey || ev.metaKey) parts.push('Ctrl');
  if (ev.altKey) parts.push('Alt');
  if (ev.shiftKey && !symbol) parts.push('Shift');
  parts.push(main);
  return parts.join('+');
}

/** A ação do escopo que corresponde ao evento, se houver. */
export function actionFor(ev: KeyboardEvent, scope: Scope): string | null {
  const c = comboOf(ev);
  if (!c) return null;
  return ACTIONS.find((a) => a.scope === scope && comboFor(a.id) === c)?.id ?? null;
}

export const matches = (ev: KeyboardEvent, id: string) => {
  const c = comboOf(ev);
  return !!c && c === comboFor(id);
};

/** Atalhos que o editor tinha de fábrica: ficam inertes se o usuário os tirou da ação. */
export const EDITOR_FACTORY = ['Ctrl+B', 'Ctrl+I', 'Ctrl+U', 'Ctrl+Shift+S', 'Ctrl+Shift+H', 'Ctrl+Shift+7', 'Ctrl+Shift+8', 'Ctrl+Shift+9'];

/** Para a tela de atalhos: o que impede ou desaconselha usar a combinação nesta ação. */
export function problems(id: string, combo: string): { taken?: Action; system?: string; bad?: string } {
  const act = ACTIONS.find((a) => a.id === id)!;
  const hasMod = /^(Ctrl|Alt)\+/.test(combo);
  if (!hasMod && !/^F\d/.test(combo) && !(act.scope === 'mesa' && combo.length === 1))
    return { bad: 'Use Ctrl ou Alt junto: uma tecla sozinha atrapalharia a escrita.' };
  const taken = ACTIONS.find((a) => a.id !== id && comboFor(a.id) === combo);
  return { taken, system: SYSTEM[combo] };
}

let timer: ReturnType<typeof setTimeout>;

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(keys.custom));
  } catch {}
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (session.user) void savePrefs({ shortcuts: $state.snapshot(keys.custom) }).catch(() => {});
  }, 600);
}

/** Troca o atalho de uma ação. Se `swapWith` vier, a outra ação fica com o atalho antigo desta. */
export function setCombo(id: string, combo: string, swapWith?: string) {
  const before = comboFor(id);
  const def = ACTIONS.find((a) => a.id === id)?.def;
  const next = { ...keys.custom };
  if (combo === def) delete next[id];
  else next[id] = combo;
  if (swapWith) {
    const od = ACTIONS.find((a) => a.id === swapWith)?.def;
    if (before === od) delete next[swapWith];
    else next[swapWith] = before;
  }
  keys.custom = next;
  persist();
}

export function resetCombo(id?: string) {
  if (!id) keys.custom = {};
  else {
    const next = { ...keys.custom };
    delete next[id];
    keys.custom = next;
  }
  persist();
}

/** Ao entrar numa conta, os atalhos gravados nela prevalecem sobre os do dispositivo. */
export function adoptAccountKeys() {
  const s = session.user?.prefs?.shortcuts;
  if (s && typeof s === 'object') {
    keys.custom = clean(s as Record<string, unknown>);
    try {
      localStorage.setItem(KEY, JSON.stringify(keys.custom));
    } catch {}
  }
}

/** O foco está num lugar onde se digita (campo, área de texto ou editor). */
export const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && !!t.closest('input, textarea, select, [contenteditable="true"], .ProseMirror');

/** Dica dos botões: "Negrito (Ctrl+B)". */
export const hint = (id: string) => {
  const a = ACTIONS.find((x) => x.id === id);
  const k = comboFor(id);
  return a ? (k ? `${a.label} (${k})` : a.label) : id;
};

/** Tela de atalhos aberta ou fechada. */
export const keysUi = $state({ open: false });
