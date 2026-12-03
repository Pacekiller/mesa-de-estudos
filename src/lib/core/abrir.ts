import { isTauri } from './util';

/**
 * Links externos (0.8.0): abrem no navegador do sistema.
 *
 * - App instalado: o WebView (WebKitGTK no Linux, WebView2 no Windows) não abre
 *   `target="_blank"` de forma confiável; o plugin opener do Tauri entrega o endereço ao
 *   navegador padrão. A permissão do plugin só aceita `https://` (capabilities/default.json).
 * - Web: uma aba nova, sem `opener` e sem `referrer`.
 *
 * Só endereços https:// são abertos; qualquer outro (http:, file:, javascript:…) é recusado.
 */
export function linkSeguro(url: string): string {
  try {
    const u = new URL(String(url ?? '').trim());
    return u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

/** Abre um link externo. Devolve false se o endereço não é https:// ou não foi possível abrir. */
export async function abrirLink(url: string): Promise<boolean> {
  const href = linkSeguro(url);
  if (!href) return false;
  if (isTauri()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(href);
      return true;
    } catch {
      return false;
    }
  }
  window.open(href, '_blank', 'noopener,noreferrer');
  return true;
}

/**
 * Ação para `<a href>` externos: o clique passa por abrirLink. O `href` continua no elemento
 * (copiar o endereço, ler a dica do navegador, leitores de tela).
 */
export function externo(node: HTMLAnchorElement) {
  const click = (e: MouseEvent) => {
    // clique normal ou com o botão do meio; o direito fica com o menu do navegador
    if (e.button !== (e.type === 'click' ? 0 : 1)) return;
    e.preventDefault();
    void abrirLink(node.href);
  };
  node.addEventListener('click', click);
  node.addEventListener('auxclick', click);
  return { destroy: () => (node.removeEventListener('click', click), node.removeEventListener('auxclick', click)) };
}
