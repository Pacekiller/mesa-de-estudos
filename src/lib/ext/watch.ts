import { Probe } from './sandbox';

/**
 * Vigia das extensões em execução. Cada moldura manda um sinal de vida por segundo;
 * 5 segundos sem sinal, com a aba visível, significam travamento.
 *
 * Molduras isoladas podem dividir um mesmo processo do navegador, então uma extensão em
 * laço congela as outras. A culpada é a que estava abrindo ou a que recebeu o último
 * clique; as demais são reiniciadas sem punição. Se não der para saber, todas fecham.
 */
export interface Frame {
  id: string; // id do widget
  extId: string;
  fr: HTMLIFrameElement | null;
  hello: number;
  ready: boolean;
  beat: number;
  born: number;
  errored: boolean;
  blocked: boolean;
  say(msg: string): void;
  restart(): void;
}

const frames = new Map<string, Frame>();
let lastKill = 0;
let started = false;
let onKill: (f: Frame, known: boolean) => void = () => {};

export const setKillHandler = (fn: typeof onKill) => (onKill = fn);
export const noteKill = () => (lastKill = Date.now());

export function register(f: Frame) {
  frames.set(f.id, f);
  start();
}
export function unregister(f: Frame) {
  if (frames.get(f.id) === f) frames.delete(f.id);
  Probe.done(f.id);
}
export const isCurrent = (f: Frame) => frames.get(f.id) === f;

function start() {
  if (started) return;
  started = true;
  document.addEventListener('visibilitychange', () => {
    const n = Date.now();
    frames.forEach((f) => {
      if (f.beat < n) f.beat = n;
      if (f.hello) f.hello = n;
    });
  });
  setInterval(tick, 1000);
}

function tick() {
  if (document.visibilityState !== 'visible' || !frames.size) return;
  const now = Date.now();
  const all = [...frames.values()];
  for (const f of all) {
    if (f.fr && !f.hello && !f.blocked && now - f.born > 4000) {
      f.blocked = true;
      Probe.done(f.id);
      f.say('A extensão não respondeu. Este ambiente pode estar bloqueando a execução isolada.');
    }
  }
  const stalled = all.filter(
    (f) => f.fr && f.hello && !f.errored && ((!f.ready && now - f.hello > 5000) || (f.ready && now - f.beat > 5000))
  );
  if (!stalled.length) return;
  if (now - lastKill < 8000) {
    stalled.forEach((f) => f.restart());
    return;
  }
  let bad = stalled.filter((f) => !f.ready);
  if (!bad.length) {
    const active = stalled.find((f) => document.activeElement === f.fr);
    if (active) bad = [active];
    else if (all.length === 1) bad = stalled;
  }
  if (bad.length) {
    lastKill = now;
    stalled.filter((f) => !bad.includes(f)).forEach((f) => f.restart());
    bad.forEach((f) => {
      Probe.done(f.id);
      onKill(f, true);
    });
  } else {
    stalled.forEach((f) => onKill(f, false));
  }
}
