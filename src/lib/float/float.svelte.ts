import type { WidgetRec } from '../core/types';
import { applyRemote, desk, flushNow, placeOf, setPartialDesk, setTouchGuard } from '../core/desk.svelte';
import { normalize } from '../core/backend';
import { isTauri } from '../core/util';
import { ask, toast } from '../ui/dialogs.svelte';

/**
 * Widgets em janela própria no app instalado (0.7.0, M5).
 *
 * - A mesa continua aberta: o widget sai para uma janela sem moldura (src-tauri/src/janelas.rs),
 *   que pode ficar noutro monitor. No lugar dele, a mesa mostra uma ficha "aberto em janela".
 * - Dono único: só a janela do widget o edita e grava. A cada gravação ela avisa a mesa
 *   principal (evento `janela:salvo`), que atualiza a cópia dela sem gravar.
 * - Voltar à mesa (ou fechar a janela): a janela grava, manda o registro (`janela:voltou`) e
 *   fecha; a mesa volta a mostrar o widget.
 * - O que está em janela e onde fica guardado só neste dispositivo (localStorage): no celular
 *   e na web o widget continua normal na mesa. Ao abrir o app, as janelas voltam.
 */

/** Chave do widget desta janela (vazio na mesa principal). */
export const floatKey = typeof location !== 'undefined' ? (new URLSearchParams(location.search).get('float') ?? '').replace(/[^a-z0-9]/g, '') : '';
export const MAX_WINDOWS = 4;

export interface Saved {
  w: number;
  h: number;
  x?: number;
  y?: number;
  /** Fixada por cima das outras janelas. */
  top?: boolean;
  /** KDE Wayland: há uma regra de janela "Manter acima" para ela no kwinrulesrc. */
  rule?: boolean;
}
export interface Env {
  sistema: 'windows' | 'linux' | 'macos';
  wayland: boolean;
  area: string;
}

const STORE = 'mesa:janelas';
function load(): Record<string, Saved> {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export const floatUi = $state({ open: load(), env: null as Env | null });

function persist() {
  try {
    localStorage.setItem(STORE, JSON.stringify($state.snapshot(floatUi.open)));
  } catch {}
}

/** Janelas abertas segundo outra janela do app (o localStorage é o mesmo). */
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === STORE) floatUi.open = load();
  });

export const canFloat = () => isTauri() && !floatKey;
export const isFloating = (id: string) => !floatKey && !!floatUi.open[id];

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}
async function emit(event: string, payload: unknown) {
  const { emit } = await import('@tauri-apps/api/event');
  await emit(event, payload);
}
async function listen<T>(event: string, cb: (payload: T) => void) {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<T>(event, (e) => cb(e.payload));
}

export async function env(): Promise<Env | null> {
  if (!isTauri()) return null;
  if (!floatUi.env) floatUi.env = await invoke<Env>('janela_ambiente').catch(() => null);
  return floatUi.env;
}

/* ------------------------------------------------------------ mesa principal */

function open(w: WidgetRec, s: Saved) {
  return invoke('janela_abrir', { abrir: { chave: w.id, nome: w.title, w: s.w, h: s.h, x: s.x ?? null, y: s.y ?? null, porCima: !!s.top } });
}

/** Esconde a mesa (fica o ícone na bandeja; a última janela fechada a traz de volta). */
export async function hideDesk() {
  try {
    await invoke('janela_esconder_mesa');
  } catch (e) {
    toast(String(e));
  }
}
export const showDesk = () => invoke('janela_mostrar_mesa').catch(() => {});

/** Abre o widget numa janela própria (`hide`: e esconde a mesa, para quem usa um monitor só). */
export async function openInWindow(w: WidgetRec, hide = false) {
  if (!canFloat() || floatUi.open[w.id]) return focusWindow(w.id);
  if (Object.keys(floatUi.open).length >= MAX_WINDOWS) {
    toast(`No máximo ${MAX_WINDOWS} widgets em janela ao mesmo tempo. Volte um deles à mesa antes.`);
    return;
  }
  flushNow();
  const p = placeOf(w);
  const s: Saved = { w: Math.max(320, p.w), h: Math.max(240, p.h) + 8 };
  floatUi.open[w.id] = s;
  persist();
  try {
    await open(w, s);
    if (hide) await hideDesk();
    else toast(`“${w.title}” abriu numa janela própria. A mesa continua aberta; a janela pode ir para outro monitor.`);
  } catch (e) {
    delete floatUi.open[w.id];
    persist();
    toast(String(e));
  }
}

export async function focusWindow(id: string) {
  try {
    await invoke('janela_focar', { chave: id });
  } catch {
    // a janela não está aberta (o app foi fechado com ela, ou ela travou): abre de novo
    const w = desk.widgets[id];
    const s = floatUi.open[id];
    if (w && s) await open(w, s).catch((e) => toast(String(e)));
  }
}

/** Pede à janela que devolva o widget; sem janela aberta, a mesa o recupera sozinha. */
export async function backToDesk(id: string) {
  try {
    await invoke('janela_focar', { chave: id });
    await emit('janela:voltar', { chave: id });
  } catch {
    delete floatUi.open[id];
    persist();
  }
}

let mainReady = false;
/** Mesa principal: ouve as janelas e reabre as que estavam abertas neste dispositivo. */
export async function startMain() {
  if (!canFloat() || mainReady) return;
  mainReady = true;
  setTouchGuard((id) => !!floatUi.open[id]);
  await listen<{ rec: WidgetRec }>('janela:salvo', ({ rec }) => {
    if (rec?.id && desk.widgets[rec.id]) applyRemote(normalize(rec));
  });
  await listen<{ chave: string; rec: WidgetRec | null }>('janela:voltou', ({ chave, rec }) => {
    if (rec?.id && desk.widgets[rec.id]) applyRemote(normalize(rec));
    delete floatUi.open[chave];
    persist();
  });
  await listen<{ chave: string; saved: Saved }>('janela:onde', ({ chave, saved }) => {
    if (floatUi.open[chave]) floatUi.open[chave] = saved;
  });
  for (const [id, s] of Object.entries(floatUi.open)) {
    const w = desk.widgets[id];
    if (!w || w.gone || w.closed) {
      delete floatUi.open[id];
      continue;
    }
    await open(w, s).catch(() => delete floatUi.open[id]);
  }
  persist();
}

/* ------------------------------------------------------------ janela do widget */

let leaving = false;

/** Grava, devolve o widget à mesa e fecha esta janela. */
export async function leaveWindow() {
  if (leaving || !floatKey) return;
  leaving = true;
  flushNow();
  const w = desk.widgets[floatKey];
  await emit('janela:voltou', { chave: floatKey, rec: w ? $state.snapshot(w) : null }).catch(() => {});
  delete floatUi.open[floatKey];
  persist();
  await invoke('janela_fechar', { chave: floatKey }).catch(() => window.close());
}

let savedTimer: ReturnType<typeof setTimeout> | undefined;
/** A mesa principal recebe cada alteração (sem gravar de novo). */
export function announce() {
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => {
    const w = desk.widgets[floatKey];
    if (w) void emit('janela:salvo', { rec: $state.snapshot(w) }).catch(() => {});
  }, 350);
}

let whereTimer: ReturnType<typeof setTimeout> | undefined;
export async function startFloat() {
  if (!floatKey || !isTauri()) return;
  setPartialDesk(true);
  await listen('janela:fechar', () => void leaveWindow());
  await listen<{ chave: string }>('janela:voltar', ({ chave }) => {
    if (chave === floatKey) void leaveWindow();
  });
  await listen('mesa:sair', () => flushNow());
  await listen<{ x: number; y: number; w: number; h: number }>('janela:geometria', (g) => {
    if (leaving) return;
    clearTimeout(whereTimer);
    whereTimer = setTimeout(() => {
      const cur = floatUi.open[floatKey] ?? { w: g.w, h: g.h };
      const saved: Saved = { ...cur, w: Math.round(g.w), h: Math.round(g.h) };
      // no Wayland a posição não é do app: guarda só o tamanho
      if (!floatUi.env?.wayland) Object.assign(saved, { x: Math.round(g.x), y: Math.round(g.y) });
      floatUi.open[floatKey] = saved;
      persist();
      void emit('janela:onde', { chave: floatKey, saved }).catch(() => {});
    }, 400);
  });
  // fixada por cima da última vez: liga de novo (no KDE Wayland, a regra já cuida disso)
  const s = floatUi.open[floatKey];
  if (s?.top && !s.rule) setTimeout(() => void setOnTop(true, true), 700);
  void env();
}

const kdeWayland = (e: Env | null) => !!e?.wayland && /kde/i.test(e.area);

/**
 * Por cima das outras janelas. Windows e X11: o app decide. KDE com Wayland: script do KWin
 * e, se ele não confirmar, a regra de janela (com a confirmação da pessoa). Outros Wayland:
 * explica como fazer pelo menu da janela.
 */
export async function setOnTop(on: boolean, quiet = false): Promise<boolean> {
  const e = await env();
  const cur = floatUi.open[floatKey];
  const save = (patch: Partial<Saved>) => {
    if (!floatUi.open[floatKey]) return;
    Object.assign(floatUi.open[floatKey], patch);
    persist();
  };
  if (kdeWayland(e)) {
    if (!on && cur?.rule) {
      await invoke('janela_regra_kde', { chave: floatKey, ligar: false }).catch((x) => toast(String(x)));
      save({ rule: false });
    }
    const done = await invoke<boolean>('janela_por_cima_kde', { chave: floatKey, ligar: on }).catch(() => false);
    save({ top: on });
    if (done || !on) return done || !on;
    if (quiet) return false;
    const r = await ask(
      'O KDE não confirmou',
      'O script do KWin não conseguiu pôr esta janela por cima. A alternativa é uma regra de janela do KDE (“Manter acima”, só para esta janela), gravada em ~/.config/kwinrulesrc sem mexer nas suas outras regras. Ela sai quando você desligar “Por cima”.',
      [['y', 'Criar a regra', 'pri'], ['', 'Agora não']]
    );
    if (r !== 'y') return false;
    const ok = await invoke<boolean>('janela_regra_kde', { chave: floatKey, ligar: true }).catch((x) => {
      toast(String(x));
      return false;
    });
    save({ rule: ok });
    if (ok) toast('Regra criada. Se a janela ainda não ficou por cima, feche e abra de novo.');
    return ok;
  }
  const ok = await invoke<boolean>('janela_por_cima', { chave: floatKey, ligar: on }).catch(() => false);
  save({ top: on });
  if (on && !ok && !quiet) {
    toast('No Wayland o app não consegue se pôr por cima sozinho: use o menu da janela do sistema (no GNOME, Alt+Espaço, “Sempre por cima”).');
  }
  return ok;
}
