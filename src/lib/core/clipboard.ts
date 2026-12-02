/**
 * Área de transferência com formatação (0.7.0): HTML e texto juntos, para colar no editor de
 * texto com negrito e na conversa como texto simples.
 *
 * 1. ClipboardItem (navegadores atuais e WebView2 no Windows).
 * 2. Evento de cópia (document.execCommand('copy') com clipboardData): funciona no WebKitGTK
 *    do app no Linux, que pode recusar o ClipboardItem; precisa vir de um clique.
 * 3. Só o texto (writeText) ou uma área de texto temporária.
 */
export async function copyRich(html: string, text: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' })
        })
      ]);
      return true;
    }
  } catch {}
  if (copyEvent(html, text)) return true;
  return copyText(text);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {}
  return copyEvent('', text);
}

function copyEvent(html: string, text: string): boolean {
  let done = false;
  const on = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    e.clipboardData.setData('text/plain', text);
    if (html) e.clipboardData.setData('text/html', html);
    e.preventDefault();
    done = true;
  };
  document.addEventListener('copy', on, true);
  // execCommand só copia com uma seleção; a área de texto garante uma.
  const ta = document.createElement('textarea');
  ta.value = text || ' ';
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0;pointer-events:none';
  const prev = document.activeElement as HTMLElement | null;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {}
  document.removeEventListener('copy', on, true);
  ta.remove();
  prev?.focus?.({ preventScroll: true });
  return ok && (done || !html);
}
