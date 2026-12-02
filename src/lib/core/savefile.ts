import { isTauri, saveBlob } from './util';

/**
 * Salvar um arquivo gerado pelo app (backup, exportações). No navegador, o download comum. No
 * app instalado, a janela "Salvar como" do sistema (o download do WebView não é confiável em
 * todos os sistemas): os bytes vão inteiros ao Rust, que grava onde a pessoa escolheu.
 * Devolve o caminho gravado (app), '' (navegador) ou null se a pessoa cancelou.
 */
export async function saveFile(blob: Blob, name: string): Promise<string | null> {
  if (!isTauri()) {
    saveBlob(blob, name);
    return '';
  }
  // (saveBlob, no app, chama esta função: não há volta para lá)
  const { invoke } = await import('@tauri-apps/api/core');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return invoke<string | null>('arquivo_salvar', bytes, { headers: { 'x-nome': encodeURIComponent(name) } });
}
