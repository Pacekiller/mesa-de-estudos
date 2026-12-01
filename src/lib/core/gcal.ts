import { dropToken, getToken, google, GoogleError, isDesktop, tokenFresh } from './google.svelte';

/**
 * Google Agenda, só leitura (etapa 5, fase 6), com a permissão `calendar.readonly`.
 *
 * Os eventos vão direto do Google ao app e ficam só na memória desta página (um cache curto,
 * dividido entre os widgets Calendário). Os eventos não são gravados no servidor da Mesa: o
 * widget guarda só quais agendas mostrar e quais eventos ocultar (id e nome, para a lista
 * "Ocultos no app").
 */

const API = 'https://www.googleapis.com/calendar/v3';
const EV_FIELDS = 'nextPageToken,items(id,status,summary,start,end,location,htmlLink,recurringEventId)';
const LIST_TTL = 30 * 60_000;
const EV_TTL = 5 * 60_000;

export interface GCal {
  id: string;
  name: string;
  color: string;
  primary: boolean;
  /** Marcada como visível no próprio Google Agenda. */
  selected: boolean;
}

export interface GEvent {
  id: string;
  cal: string;
  color: string;
  title: string;
  /** Datas locais (AAAA-MM-DD) que o evento ocupa; o primeiro é o início. */
  days: string[];
  allDay: boolean;
  /** Início e fim (ms); num evento de dia inteiro, meia-noite local. */
  start: number;
  end: number;
  location: string;
  link: string;
  series: string;
}

export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const localDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

async function call(url: string, again = true): Promise<Response> {
  const t = await getToken();
  let r: Response;
  try {
    r = await fetch(url, { headers: { Authorization: `Bearer ${t}` } });
  } catch {
    throw new GoogleError('offline', 'Sem rede para falar com a Google Agenda.');
  }
  if (r.status === 401 && again) {
    dropToken();
    return call(url, false);
  }
  if (r.ok) return r;
  let msg = '';
  try {
    msg = (await r.json())?.error?.message ?? '';
  } catch {}
  if (r.status === 403 && /insufficient|scope|permission/i.test(msg))
    throw new GoogleError('scope', 'A conexão com o Google não inclui a Agenda. Desconecte e conecte de novo, marcando a permissão da Agenda.');
  throw new GoogleError('error', `Google Agenda: ${msg || `erro ${r.status}`}`);
}

/** Dá para buscar sem pedir um clique? (Na web, renovar o token abre a janela do Google.) */
export const canAutoLoad = () => google.status === 'on' && (isDesktop() || tokenFresh());

let calCache: { at: number; who: string; list: GCal[] } | null = null;
const evCache = new Map<string, { at: number; list: GEvent[] }>();

/** Esquece o que veio do Google (trocou de conta, desconectou ou pediu para atualizar). */
export function forgetCalendar() {
  calCache = null;
  evCache.clear();
}

export async function listCalendars(force = false): Promise<GCal[]> {
  if (!force && calCache && calCache.who === google.email && Date.now() - calCache.at < LIST_TTL) return calCache.list;
  const list: GCal[] = [];
  let page = '';
  do {
    const r = await call(`${API}/users/me/calendarList?minAccessRole=reader&maxResults=250&fields=nextPageToken,items(id,summary,summaryOverride,backgroundColor,primary,selected,deleted,hidden)${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
    const j = await r.json();
    for (const c of j.items ?? []) {
      if (c.deleted) continue;
      list.push({
        id: String(c.id), name: String(c.summaryOverride || c.summary || c.id), color: /^#[0-9a-f]{6}$/i.test(c.backgroundColor) ? c.backgroundColor : '#6FB7FF',
        primary: !!c.primary, selected: !!c.selected && !c.hidden
      });
    }
    page = j.nextPageToken ?? '';
  } while (page);
  list.sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name, 'pt-BR'));
  calCache = { at: Date.now(), who: google.email, list };
  return list;
}

/** Dias locais ocupados por um evento que vai de `start` (inclusive) a `end` (exclusivo). */
function spanDays(start: Date, end: Date): string[] {
  const out: string[] = [];
  const d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const last = new Date(Math.max(end.getTime() - 1, start.getTime()));
  for (let i = 0; i < 366 && d <= last; i++) {
    out.push(isoDay(d));
    d.setDate(d.getDate() + 1);
  }
  return out.length ? out : [isoDay(start)];
}

export function toEvent(raw: any, cal: GCal): GEvent | null {
  if (!raw || raw.status === 'cancelled' || !raw.start) return null;
  const allDay = !!raw.start.date;
  const start = allDay ? localDate(raw.start.date) : new Date(raw.start.dateTime);
  const end = allDay ? localDate(raw.end?.date ?? raw.start.date) : new Date(raw.end?.dateTime ?? raw.start.dateTime);
  if (isNaN(start.getTime())) return null;
  if (allDay && end <= start) end.setDate(start.getDate() + 1);
  return {
    id: String(raw.id), cal: cal.id, color: cal.color, title: String(raw.summary ?? '').trim() || '(sem título)',
    days: spanDays(start, isNaN(end.getTime()) ? start : end), allDay, start: start.getTime(), end: isNaN(end.getTime()) ? start.getTime() : end.getTime(),
    location: String(raw.location ?? ''), link: /^https:\/\/(www\.)?google\.com\/calendar\//.test(raw.htmlLink ?? '') ? raw.htmlLink : '',
    series: String(raw.recurringEventId ?? '')
  };
}

/** Eventos de uma agenda entre os dias `from` e `to` (inclusive), com as repetições expandidas. */
export async function listEvents(cal: GCal, from: string, to: string, force = false): Promise<GEvent[]> {
  const key = `${google.email}|${cal.id}|${from}|${to}`;
  const hit = evCache.get(key);
  if (!force && hit && Date.now() - hit.at < EV_TTL) return hit.list;
  const min = localDate(from).toISOString();
  const max = new Date(localDate(to).getTime() + 86_400_000).toISOString();
  const list: GEvent[] = [];
  let page = '';
  let guard = 0;
  do {
    const r = await call(
      `${API}/calendars/${encodeURIComponent(cal.id)}/events?singleEvents=true&orderBy=startTime&maxResults=2500&timeMin=${encodeURIComponent(min)}&timeMax=${encodeURIComponent(max)}&fields=${encodeURIComponent(EV_FIELDS)}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`
    );
    const j = await r.json();
    for (const raw of j.items ?? []) {
      const e = toEvent(raw, cal);
      if (e) list.push(e);
    }
    page = j.nextPageToken ?? '';
  } while (page && ++guard < 10);
  evCache.set(key, { at: Date.now(), list });
  return list;
}

/** Horário curto: "14:30", "dia todo" ou "até 16/12". */
export function timeLabel(e: GEvent, day: string): string {
  if (e.allDay) return e.days.length > 1 ? `até ${localDate(e.days.at(-1)!).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : 'dia todo';
  const hm = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (day !== e.days[0]) return day === e.days.at(-1) ? `até ${hm(e.end)}` : 'dia todo';
  return hm(e.start);
}
