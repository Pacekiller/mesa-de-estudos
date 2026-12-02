/** Confirmações e avisos da aplicação (sem alert/confirm do navegador). */
export type AskButton = [value: string, label: string, kind?: 'pri' | 'danger'];

export const askState = $state({
  open: false,
  title: '',
  text: '',
  buttons: [] as AskButton[]
});
let resolver: ((v: string) => void) | null = null;

export function ask(title: string, text: string, buttons: AskButton[]): Promise<string> {
  resolver?.('');
  Object.assign(askState, { open: true, title, text, buttons });
  return new Promise((res) => (resolver = res));
}

export function answer(v: string) {
  askState.open = false;
  resolver?.(v);
  resolver = null;
}

export const toastState = $state({ msg: '', undo: null as null | (() => void), label: 'Desfazer', seq: 0 });
let toastTimer: ReturnType<typeof setTimeout>;

/** Aviso rápido. `undo` vira um botão ("Desfazer", ou `label` para outra ação). */
export function toast(msg: string, undo?: () => void, label = 'Desfazer') {
  toastState.msg = msg;
  toastState.undo = undo ?? null;
  toastState.label = label;
  toastState.seq++;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastState.msg = ''), 7000);
}

export function dismissToast() {
  toastState.msg = '';
}
