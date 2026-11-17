/**
 * Ambiente isolado das extensões.
 *
 * Toda extensão roda num iframe com sandbox="allow-scripts": origem opaca, sem rede (CSP
 * própria), sem acesso à página, aos outros widgets ou ao armazenamento do navegador.
 * A conversa com a mesa é só por postMessage, validada dos dois lados.
 */
export const LIMITS = {
  code: 180_000,
  license: 30_000,
  dataLimited: 16_000,
  dataFull: 200_000,
  openLimited: 2
};

export interface ExtMeta {
  name: string;
  version: string;
  description: string;
  size: { w: number; h: number };
}

const clampN = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

/** Lê o cabeçalho de comentário @mesa com nome e versão. */
export function parseHeader(code: string): ExtMeta {
  const m = /\/\*!?\s*@mesa\s+(\{[\s\S]*?\})\s*\*\//.exec(code);
  if (!m) throw new Error('O arquivo não tem o cabeçalho /* @mesa {"name":"…","version":"…"} */.');
  let j: any;
  try {
    j = JSON.parse(m[1]);
  } catch {
    throw new Error('O cabeçalho @mesa não é um JSON válido.');
  }
  if (!j || typeof j.name !== 'string' || !j.name.trim()) throw new Error('O cabeçalho @mesa precisa de "name".');
  return {
    name: j.name.trim().slice(0, 40),
    version: String(j.version || '0.1.0').slice(0, 20),
    description: String(j.description || '').slice(0, 200),
    size: { w: clampN(j.size?.w, 180, 900, 300), h: clampN(j.size?.h, 120, 800, 240) }
  };
}

/** Verificação estática: não prova que o código termina; aponta o que merece atenção. */
export function lint(code: string): string[] {
  const w: string[] = [];
  const t = (re: RegExp, msg: string) => {
    if (re.test(code)) w.push(msg);
  };
  t(/while\s*\(\s*(true|1|!0)\s*\)|for\s*\(\s*;\s*;\s*\)/, 'Laço sem condição de parada (while(true), for(;;)): risco de travamento.');
  t(/\beval\s*\(|new\s+Function\s*\(/, 'Usa eval ou new Function.');
  t(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts/, 'Tenta usar a rede, que é bloqueada no ambiente isolado.');
  t(/\b(top|parent)\s*\.\s*(location|document)|window\.open\s*\(/, 'Tenta alcançar a página da mesa ou abrir janelas.');
  t(/document\.cookie|localStorage|sessionStorage|indexedDB/, 'Tenta usar o armazenamento do navegador, indisponível para extensões (use ctx.save).');
  return w;
}

/** Impressão digital do arquivo (identifica "o mesmo arquivo" neste dispositivo). */
export function fingerprint(s: string): string {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = (Math.imul(b, 33) + c) | 0;
  }
  return (a >>> 0).toString(16) + (b >>> 0).toString(16) + s.length.toString(16);
}

const BOOT =
  "(function(){var def=null,init=null,on=false,cur=null,P=parent;function say(o){o.mesa=1;P.postMessage(o,'*');}" +
  "function go(){if(!def||!init||on)return;on=true;var data=init.data;" +
  "if((!data||!Object.keys(data).length)&&typeof def.create==='function')data=def.create()||{};cur=data;" +
  "try{def.mount(document.body,{data:data,limited:init.limited,save:function(d){if(d!==undefined)data=d;cur=data;" +
  "say({t:'save',data:JSON.parse(JSON.stringify(data))});}});say({t:'ready'});" +
  "setInterval(function(){say({t:'beat'});},1000);}catch(e){say({t:'error',m:String(e&&e.message||e)});}}" +
  "window.Mesa={widget:function(d){def=d;go();}};" +
  // PgUp e PgDown rolam só dentro da extensão, nunca a mesa.
  "addEventListener('keydown',function(e){if(e.key!=='PageUp'&&e.key!=='PageDown')return;e.preventDefault();" +
  "var d=e.key==='PageDown'?1:-1,el=e.target;while(el&&el.nodeType===1){if(el.scrollHeight>el.clientHeight+1&&(d>0?el.scrollTop+el.clientHeight<el.scrollHeight-1:el.scrollTop>0)){el.scrollBy(0,d*el.clientHeight*0.9);return;}el=el.parentElement;}},true);" +
  "addEventListener('message',function(ev){if(ev.source!==P||!ev.data||ev.data.mesa!==1)return;" +
  "if(ev.data.t==='init'){init=ev.data;go();}" +
  // Pedido de exportação (PDF): a extensão devolve { svg } ou { png } pela função export(dados).
  "else if(ev.data.t==='export'){var r=null,o=null;try{if(def&&typeof def.export==='function')r=def.export(cur);}catch(e){}" +
  "if(r&&typeof r==='object'){o={};if(typeof r.svg==='string')o.svg=r.svg.slice(0,2000000);" +
  "if(typeof r.png==='string'&&r.png.indexOf('data:image/png;base64,')===0)o.png=r.png.slice(0,8000000);}" +
  "say({t:'export',id:ev.data.id,r:o});}});" +
  "addEventListener('error',function(ev){say({t:'error',m:String(ev.message)});});say({t:'hello'});})();";

const TOKENS = ['--panel', '--panel-2', '--ink', '--muted', '--line', '--accent', '--accent-ink', '--paper', '--ok', '--warn'];

/** Documento carregado no iframe: tokens de cor da mesa, o código de partida e a extensão. */
export function frameDoc(code: string): string {
  const cs = getComputedStyle(document.documentElement);
  const vars = TOKENS.map((v) => v + ':' + cs.getPropertyValue(v).trim()).join(';');
  const close = '</' + 'script>';
  return (
    '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:">' +
    '<style>:root{' + vars + '}html,body{margin:0;height:100%}' +
    'body{box-sizing:border-box;padding:10px;font:14px/1.45 system-ui,sans-serif;color:var(--ink);background:var(--panel);overflow:auto}' +
    'button,input,select,textarea{font:inherit}</style></head><body>' +
    '<script>' + BOOT + close +
    '<script>' + code.replace(/<\/script/gi, '<\\/script') + '\n' + close +
    '</body></html>'
  );
}

export function makeFrame(title: string): HTMLIFrameElement {
  const fr = document.createElement('iframe');
  fr.setAttribute('sandbox', 'allow-scripts');
  fr.title = title;
  return fr;
}

/* ---- marcadores que sobrevivem a um travamento da página ---- */
const PROBE_KEY = 'mesa:v1:ext-probe';
const LIVE_KEY = 'mesa:v1:ext-live';

export const Probe = {
  get(): Record<string, { ext?: string; hash?: string }> {
    try {
      return JSON.parse(localStorage.getItem(PROBE_KEY) || '{}') || {};
    } catch {
      return {};
    }
  },
  set(o: Record<string, unknown>) {
    try {
      if (Object.keys(o).length) localStorage.setItem(PROBE_KEY, JSON.stringify(o));
      else localStorage.removeItem(PROBE_KEY);
    } catch {}
  },
  add(k: string, v: { ext?: string; hash?: string }) {
    const o = this.get();
    o[k] = v;
    this.set(o);
  },
  done(k: string) {
    const o = this.get();
    if (k in o) {
      delete o[k];
      this.set(o);
    }
  },
  /** true enquanto há extensão em execução; apagado ao sair normalmente da página. */
  live(on: boolean) {
    try {
      if (on) localStorage.setItem(LIVE_KEY, '1');
      else localStorage.removeItem(LIVE_KEY);
    } catch {}
  },
  wasLive(): boolean {
    try {
      return localStorage.getItem(LIVE_KEY) === '1';
    } catch {
      return false;
    }
  }
};

/**
 * Teste de carga: monta a extensão fora da tela e espera o sinal de pronta.
 * `tested: false` quando o ambiente não permite o iframe isolado (nada a concluir).
 */
export function loadTest(code: string, onTimeout?: () => void): Promise<{ ok: boolean; msg: string; tested: boolean }> {
  return new Promise((res) => {
    const key = 't:' + fingerprint(code);
    Probe.add(key, { hash: fingerprint(code) });
    const fr = makeFrame('teste');
    fr.setAttribute('aria-hidden', 'true');
    fr.tabIndex = -1;
    fr.style.cssText = 'position:fixed;left:-9999px;top:0;width:320px;height:240px;visibility:hidden;border:0';
    let done = false;
    let hello = false;
    const end = (ok: boolean, msg: string, tested = true) => {
      if (done) return;
      done = true;
      window.removeEventListener('message', on);
      clearTimeout(t1);
      clearTimeout(t2);
      fr.remove();
      Probe.done(key);
      res({ ok, msg, tested });
    };
    const on = (ev: MessageEvent) => {
      if (ev.source !== fr.contentWindow || ev.data?.mesa !== 1) return;
      const t = ev.data.t;
      if (t === 'hello') {
        hello = true;
        fr.contentWindow!.postMessage({ mesa: 1, t: 'init', data: {}, limited: true }, '*');
      } else if (t === 'ready') end(true, '');
      else if (t === 'error') end(false, 'A extensão deu erro ao carregar: ' + String(ev.data.m).slice(0, 160));
    };
    window.addEventListener('message', on);
    const t1 = setTimeout(() => {
      if (!hello) end(true, '', false);
    }, 1500);
    const t2 = setTimeout(() => {
      onTimeout?.();
      end(false, 'A extensão não respondeu em 4 segundos no teste de carga. Confira se ela chama Mesa.widget(…) e se não há laço infinito.');
    }, 4000);
    document.body.appendChild(fr);
    fr.srcdoc = frameDoc(code);
  });
}
