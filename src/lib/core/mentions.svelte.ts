import { globalUi, openBib } from '../global/global.svelte';
import { tick, untrack } from 'svelte';
import type { WidgetRec } from './types';
import { MAIN_DESK } from './types';
import { getDef } from './registry.svelte';
import { bringToFront, desk, deskOf, isCited, reaches, reopen, shownIn, touch } from './desk.svelte';
import { deskName, desks, setHeirRule, switchDesk, whereName } from './desks.svelte';
import { outOfMentions, TOKEN, tokenOf } from './mentiontext';
import { ask, toast } from '../ui/dialogs.svelte';
import { esc } from '../rich/convert';
import { mapView } from '../desk/mapview.svelte';
import { shared } from './social.svelte';

/**
 * Menções entre widgets:  @widget:[Mesa]:[Tipo]:[Nome]:[linha opcional].
 *
 * - O @ abre uma lista filtrável dos widgets de todas as mesas (menos extensões ainda não
 *   aprovadas). Por baixo, a menção guarda a chave do widget: renomear ou mover não quebra.
 * - Ctrl+clique numa menção abre a mesa do widget e o destaca (onde o texto só é mostrado,
 *   como nos cartões do Kanban, basta o clique).
 * - Widget removido: a menção mostra "widget removido" e, se houver, o herdeiro.
 * - "Quem me cita": selo na moldura com os widgets que citam este.
 */

/* --------------------------------------------------------------- nomes */

const MAX_CHAIN = 8;

/** Segue a herança de um removido até um widget que existe (ou nada). */
export function resolve(id: string): WidgetRec | null {
  // Na mesa compartilhada, só os widgets dela (os do amigo, não os meus).
  const pool = shared.open ? shared.open.widgets : desk.widgets;
  let w: WidgetRec | undefined = pool[id];
  for (let i = 0; w?.gone && i < MAX_CHAIN; i++) w = w.heir ? pool[w.heir] : undefined;
  return w && !w.gone ? w : null;
}

const typeName = (w: WidgetRec) => getDef(w.type)?.name ?? (w.type.startsWith('ext:') ? 'Extensão' : w.type);

/** Texto da menção com os nomes atuais. Removido: "widget removido", e o herdeiro se houver. */
export function labelOf(id: string, line?: number | string | null, depth = 0): string {
  const ln = line ? `:[${line}]` : '';
  const sh = shared.open;
  if (sh) {
    // Mesa compartilhada: o que não veio com ela é de outra mesa da dona e fica sem nome.
    const s = sh.widgets[id];
    if (!s) return '@widget não compartilhado';
    if (!s.gone) return `@widget:[${sh.deskName}]:[${typeName(s)}]:[${s.title}]${ln}`;
    const next = s.heir && depth < MAX_CHAIN ? ` → ${labelOf(s.heir, null, depth + 1)}` : '';
    return `@widget removido “${s.title}”${next}`;
  }
  const w = desk.widgets[id];
  if (w && !w.gone) return `@widget:[${whereName(w)}]:[${typeName(w)}]:[${w.title}]${ln}`;
  if (!w) return '@widget removido';
  const next = w.heir && desk.widgets[w.heir] && depth < MAX_CHAIN ? ` → ${labelOf(w.heir, null, depth + 1)}` : '';
  return `@widget removido “${w.title}”${next}`;
}

/** Acompanha o texto de uma menção (para o editor rico). Devolve a função que para. */
export function watchLabel(id: string, line: number | null, cb: (label: string, alive: boolean) => void): () => void {
  return $effect.root(() => {
    $effect(() => {
      const label = labelOf(id, line);
      const alive = !!resolve(id);
      untrack(() => cb(label, alive));
    });
  });
}

/** Troca as menções do HTML pelo texto atual (Copiar como WhatsApp, Markdown ou formatado). */
export function expandMentions(html: string): string {
  return html
    .replace(TOKEN, (_m, id: string, line?: string) => esc(labelOf(id, line)))
    .replace(/<span\b[^>]*\bdata-mention="([a-z0-9]{6,40})"[^>]*>[\s\S]*?<\/span>/g, (m, id: string) => {
      const line = /data-line="(\d+)"/.exec(m)?.[1];
      return `<span>${esc(labelOf(id, line))}</span>`;
    });
}

/** Texto simples guardado → pedaços para mostrar (texto e menções). */
export type Piece = { text: string; id?: string; line?: number };
export function pieces(s: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of (s ?? '').matchAll(TOKEN)) {
    if (m.index! > last) out.push({ text: s.slice(last, m.index) });
    out.push({ text: labelOf(m[1], m[2]), id: m[1], line: m[2] ? +m[2] : undefined });
    last = m.index! + m[0].length;
  }
  if (last < (s ?? '').length) out.push({ text: s.slice(last) });
  return out;
}

/** Texto simples guardado → como aparece, e de volta (para campos de texto e edições soltas). */
export function plainCodec() {
  const map = new Map<string, string>();
  return {
    show(s: string): string {
      return (s ?? '').replace(TOKEN, (m, id: string, line?: string) => {
        const l = labelOf(id, line);
        map.set(l, m);
        return l;
      });
    },
    store(v: string): string {
      let out = v;
      for (const [l, t] of [...map].sort((a, b) => b[0].length - a[0].length)) out = out.split(l).join(t);
      return out;
    },
    add(label: string, token: string) {
      map.set(label, token);
    },
    /** Menção que cobre a posição do cursor no texto mostrado. */
    at(v: string, pos: number): { id: string; line?: number } | null {
      for (const [l, t] of map) {
        let i = v.indexOf(l);
        while (i >= 0) {
          if (pos >= i && pos <= i + l.length) {
            const m = new RegExp(TOKEN.source).exec(t);
            return m ? { id: m[1], line: m[2] ? +m[2] : undefined } : null;
          }
          i = v.indexOf(l, i + 1);
        }
      }
      return null;
    }
  };
}

/* ----------------------------------------------------------- quem cita */

/** Widgets vivos que citam este (direto ou por herança), na ordem dos nomes. */
export function citersOf(id: string): WidgetRec[] {
  return Object.values(desk.widgets)
    .filter((o) => !o.gone && o.id !== id && o.mentions?.some((m) => reaches(m, id)))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Mesa que mais cita um permanente (para herdar a origem quando a mesa dele é excluída). */
setHeirRule((w, gone) => {
  const count = new Map<string, number>();
  for (const o of citersOf(w.id)) {
    const k = deskOf(o);
    if (k !== gone && desks.items[k]) count.set(k, (count.get(k) ?? 0) + 1);
  }
  let best = MAIN_DESK;
  let n = 0;
  for (const [k, c] of count) if (c > n || (c === n && k === MAIN_DESK)) [best, n] = [k, c];
  return best;
});

/* ------------------------------------------------------------- ir até */

/** Abre a mesa do widget citado e o destaca (seguindo a herança, se ele foi removido). */
export async function goTo(id: string, line?: number) {
  if (shared.open) {
    const s = resolve(id);
    const el = s && document.querySelector<HTMLElement>(`section.w[data-id="${s.id}"]`);
    if (!el) {
      toast('Este widget não está compartilhado com você.');
      return;
    }
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1800);
    if (line && line > 0) showLine(el, line);
    return;
  }
  const w = resolve(id);
  if (!w) {
    toast('Este widget foi removido.');
    return;
  }
  // Bibliografia: desde a 0.7.0 é o painel global (o widget antigo é só um atalho).
  if (w.type === 'bib') {
    mapView.open = false;
    openBib();
    return;
  }
  mapView.open = false;
  // Destacado: está na camada global; aparece sem trocar de mesa.
  if (w.global && !w.closed) globalUi.hidden = false;
  if (!shownIn(w)) {
    if (w.permanent && !w.closed) reopen(w.id); // oculto nesta mesa: volta a aparecer aqui
    else {
      switchDesk(deskOf(w));
      if (!shownIn(w)) reopen(w.id);
    }
  }
  bringToFront(w.id);
  await tick();
  const el = document.querySelector<HTMLElement>(`section.w[data-id="${w.id}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1800);
  if (line && line > 0) showLine(el, line);
}

/** Linha N: o N-ésimo bloco do texto rico, ou a linha N do primeiro campo de texto longo. */
function showLine(el: HTMLElement, line: number) {
  const pm = el.querySelector<HTMLElement>('.ProseMirror');
  if (pm) {
    const blocks = [...pm.querySelectorAll<HTMLElement>(':scope > *, :scope li > p')].filter((b) => b.tagName !== 'UL' && b.tagName !== 'OL');
    const b = blocks[Math.min(line, blocks.length) - 1];
    if (!b) return;
    b.scrollIntoView({ block: 'center', behavior: 'smooth' });
    b.classList.add('flash-line');
    setTimeout(() => b.classList.remove('flash-line'), 2200);
    return;
  }
  const ta = el.querySelector<HTMLTextAreaElement>('textarea');
  if (!ta) return;
  const rows = ta.value.split('\n');
  const n = Math.min(line, rows.length) - 1;
  const start = rows.slice(0, n).reduce((s, r) => s + r.length + 1, 0);
  ta.focus();
  ta.setSelectionRange(start, start + rows[n].length);
}

/* ------------------------------------------------------- lista do @ */

export const pick = $state({
  open: false,
  x: 0,
  y: 0,
  q: '',
  line: 0,
  i: 0,
  items: [] as WidgetRec[],
  /** Quem abriu a lista (o campo ou o editor). */
  owner: null as unknown
});
let onChoose: ((id: string, line: number) => void) | null = null;
let self = '';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Widgets que podem ser citados e combinam com a busca (os da mesa aberta primeiro). */
export function candidates(q: string, exclude = ''): WidgetRec[] {
  const words = fold(q).split(/[\s:]+/).filter(Boolean);
  return Object.values(desk.widgets)
    .filter((w) => !w.gone && w.id !== exclude && !outOfMentions(w))
    .filter((w) => {
      const hay = fold(`${whereName(w)} ${typeName(w)} ${w.title}`);
      return words.every((x) => hay.includes(x));
    })
    .sort((a, b) => Number(shownIn(b)) - Number(shownIn(a)) || a.title.localeCompare(b.title))
    .slice(0, 8);
}

/** Abre (ou atualiza) a lista do @. `query` pode terminar em ":número" para apontar uma linha. */
export function openPicker(owner: unknown, at: { x: number; y: number }, query: string, from: Element | null, choose: (id: string, line: number) => void) {
  const m = /^(.*?)(?::(\d{1,6}))?$/.exec(query) ?? ['', query];
  const q = m[1] ?? '';
  const line = m[2] ? +m[2] : 0;
  if (!pick.open || pick.owner !== owner) {
    self = (from?.closest('section.w') as HTMLElement | null)?.dataset.id ?? '';
    pick.i = 0;
  }
  if (q !== pick.q) pick.i = 0;
  Object.assign(pick, { open: true, x: at.x, y: at.y, q, line, owner, items: candidates(q, self) });
  pick.i = Math.min(pick.i, Math.max(0, pick.items.length - 1));
  onChoose = choose;
}

export function closePicker(owner?: unknown) {
  if (owner !== undefined && pick.owner !== owner) return;
  pick.open = false;
  pick.owner = null;
  onChoose = null;
}

export function choose(i = pick.i) {
  const w = pick.items[i];
  const fn = onChoose;
  const line = pick.line;
  closePicker();
  if (w && fn) fn(w.id, line);
}

/** Teclas com a lista aberta. Devolve true quando a tecla foi usada pela lista. */
export function pickerKey(ev: KeyboardEvent, owner: unknown): boolean {
  if (!pick.open || pick.owner !== owner) return false;
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    const n = pick.items.length || 1;
    pick.i = (pick.i + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n;
    return true;
  }
  if (ev.key === 'Enter' || ev.key === 'Tab') {
    if (!pick.items.length) {
      closePicker();
      return false;
    }
    choose();
    return true;
  }
  if (ev.key === 'Escape') {
    closePicker();
    return true;
  }
  return false;
}

/** O que foi digitado depois do @, se o cursor está logo depois de um "@busca". */
export const AT_QUERY = /(?:^|[\s(])@([^\s@]{0,40})$/;

/* ------------------------------------------------- campos de texto simples */

type FieldEl = HTMLInputElement | HTMLTextAreaElement;
type FieldParams = { get: () => string; set: (v: string) => void };

/**
 * Campo de texto simples com menções: use:mentionable={{ get, set }} no lugar de bind:value.
 * O valor guardado tem as menções em código; o campo mostra os nomes atuais.
 */
export function mentionable(el: FieldEl, params: FieldParams) {
  let p = params;
  const codec = plainCodec();
  let stored: string | null = null;

  $effect(() => {
    const s = p.get() ?? '';
    const shown = codec.show(s); // lê os nomes: renomear um widget atualiza o campo
    untrack(() => {
      const focused = document.activeElement === el;
      if (s === stored && focused) return;
      stored = s;
      if (el.value !== shown) el.value = shown;
    });
  });

  const save = () => {
    stored = codec.store(el.value);
    p.set(stored);
  };

  const detect = () => {
    const pos = el.selectionStart ?? el.value.length;
    const m = AT_QUERY.exec(el.value.slice(0, pos));
    if (!m) return closePicker(el);
    const r = el.getBoundingClientRect();
    openPicker(el, { x: r.left, y: r.bottom + 2 }, m[1], el, (id, line) => {
      const start = pos - m[1].length - 1;
      const label = labelOf(id, line);
      codec.add(label, tokenOf(id, line));
      el.value = el.value.slice(0, start) + label + ' ' + el.value.slice(pos);
      const c = start + label.length + 1;
      el.setSelectionRange(c, c);
      save();
      el.focus();
    });
  };

  const onInput = () => {
    save();
    detect();
  };
  const onKey = (ev: Event) => {
    if (pickerKey(ev as KeyboardEvent, el)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };
  // Pode chegar no meio de uma atualização da tela (o campo saiu dela com o foco dentro).
  const onBlur = () => queueMicrotask(() => closePicker(el));
  const onClick = (e: Event) => {
    const ev = e as MouseEvent;
    if (!(ev.ctrlKey || ev.metaKey)) return;
    const hit = codec.at(el.value, el.selectionStart ?? 0);
    if (hit) {
      ev.preventDefault();
      void goTo(hit.id, hit.line);
    }
  };
  el.addEventListener('input', onInput);
  el.addEventListener('keydown', onKey);
  el.addEventListener('blur', onBlur);
  el.addEventListener('click', onClick);
  if (!el.title) el.title = 'Digite @ para citar outro widget; Ctrl+clique numa menção para abri-la';

  return {
    update(next: FieldParams) {
      p = next;
    },
    destroy() {
      el.removeEventListener('input', onInput);
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('blur', onBlur);
      el.removeEventListener('click', onClick);
      queueMicrotask(() => closePicker(el));
    }
  };
}

/* --------------------------------------------------------------- herança */

/** Primeiro widget vivo que um removido citava, seguindo a cadeia por outros removidos. */
function heirCandidate(w: WidgetRec, seen = new Set<string>()): WidgetRec | null {
  seen.add(w.id);
  for (const m of w.mentions ?? []) {
    if (seen.has(m)) continue;
    const t = desk.widgets[m];
    if (!t) continue;
    if (!t.gone && !outOfMentions(t)) return t;
    const deep = t.gone ? (t.heir ? resolve(t.heir) : heirCandidate(t, seen)) : null;
    if (deep) return deep;
  }
  return null;
}

/**
 * Depois de remover widgets: os que ainda são citados viram "widget removido". Se um deles
 * citava outro widget (W1 → W2 → W3, removendo W2), pergunta se quem citava passa a apontar
 * para ele. Removendo vários de uma vez, pergunta uma vez só.
 */
export async function offerHeirs(ids: string[]) {
  const plan: { w: WidgetRec; heir: WidgetRec }[] = [];
  for (const id of ids) {
    const w = desk.widgets[id];
    if (!w?.gone || w.heir || !isCited(id)) continue;
    const heir = heirCandidate(w);
    if (heir) plan.push({ w, heir });
  }
  if (!plan.length) return;
  let text: string;
  if (plan.length === 1) {
    const { w, heir } = plan[0];
    const by = citersOf(w.id).map((c) => `“${c.title}”`);
    const who = by.length > 2 ? `${by.slice(0, 2).join(', ')} e mais ${by.length - 2}` : by.join(' e ');
    text = `${who} ${by.length > 1 ? 'citam' : 'cita'} “${w.title}”, que foi removido. As citações passam a apontar para “${heir.title}”, que “${w.title}” citava?`;
  } else {
    text = `${plan.length} widgets removidos são citados por outros e citavam outros widgets. As citações passam a apontar para o widget que cada um citava (herança em cadeia)?`;
  }
  const r = await ask('Herdar as citações?', text, [['y', 'Sim, herdar', 'pri'], ['', 'Não']]);
  if (r !== 'y') return;
  for (const { w, heir } of plan) {
    if (!desk.widgets[w.id]?.gone) continue; // desfeito enquanto a pergunta estava aberta
    w.heir = heir.id;
    touch(w.id);
  }
}
