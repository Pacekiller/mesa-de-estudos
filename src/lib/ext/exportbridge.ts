/**
 * Pedido de exportação a uma extensão (para o PDF). A moldura isolada não pode ser capturada
 * de fora: a extensão responde com um SVG (vetorial, o melhor) ou um PNG em data URL.
 * No código da extensão: Mesa.widget({ ..., export(dados) { return { svg: '<svg …>' } } }).
 * Sem resposta em 2,5 s (extensão antiga ou sem export), o PDF leva um aviso no lugar.
 */
export function requestExtExport(frame: HTMLIFrameElement, ms = 2500): Promise<{ svg?: string; png?: string } | null> {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const win = frame.contentWindow;
    if (!win) return resolve(null);
    const on = (ev: MessageEvent) => {
      if (ev.source !== win || ev.data?.mesa !== 1 || ev.data.t !== 'export' || ev.data.id !== id) return;
      done(ev.data.r ?? null);
    };
    const timer = setTimeout(() => done(null), ms);
    function done(r: { svg?: string; png?: string } | null) {
      clearTimeout(timer);
      window.removeEventListener('message', on);
      resolve(r);
    }
    window.addEventListener('message', on);
    win.postMessage({ mesa: 1, t: 'export', id }, '*');
  });
}

/** SVG vindo de uma extensão, sem nada que rode ou busque coisas de fora. */
export function sanitizeSvg(text: string): SVGSVGElement | null {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!(svg instanceof SVGSVGElement) || doc.querySelector('parsererror')) return null;
  svg.querySelectorAll('script, foreignObject, style, iframe, object, embed, audio, video, a').forEach((e) => e.remove());
  for (const el of [svg, ...svg.querySelectorAll('*')]) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      const v = a.value.trim().toLowerCase();
      if (n.startsWith('on') || ((n === 'href' || n === 'xlink:href') && !v.startsWith('#') && !v.startsWith('data:image/'))) el.removeAttribute(a.name);
    }
  }
  return document.importNode(svg, true) as SVGSVGElement;
}
