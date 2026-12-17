/// <reference path="../pb_data/types.d.ts" />

/**
 * Voz neural da leitura em voz alta (Phonon 40M, pt e en).
 *
 *   GET /api/mesa/voz/{caminho}   conta autenticada: arquivos de server/voz/
 *
 * O Administrador baixa a voz com `scripts/baixar-voz.sh server/voz` (os modelos são
 * restritos no Hugging Face e a licença é CC BY-NC 4.0, uso não comercial) e cada dispositivo
 * a copia daqui uma vez. Só contas autenticadas recebem os arquivos.
 *
 * Servidor de uso comercial (mesa_settings.commercial, P3 item 19): a rota recusa com 403,
 * porque a licença dos modelos não permite esse uso; o app fica com as vozes do sistema.
 */
routerAdd("GET", "/api/mesa/voz/{path...}", (e) => {
  if (require(`${__hooks}/mesa.js`).settings(e.app).commercial) {
    throw new ForbiddenError("Voz neural desligada: este servidor é de uso comercial e a licença do Phonon (CC BY-NC 4.0) não permite.");
  }
  const rel = String(e.request.pathValue("path") || "");
  if (!/^phonon\/((pt|en)\/(config\.json|tokenizer\.json|model\.q8\.gguf|default-voice\.safetensors)|vozes\.json|voices\/[A-Za-z0-9_-]{4,64}\.safetensors)$/.test(rel)) {
    throw new NotFoundError("Arquivo de voz desconhecido.");
  }
  const dir = `${__hooks}/../voz`;
  try {
    $os.stat(`${dir}/${rel}`);
  } catch (_) {
    throw new NotFoundError("Este servidor não tem a voz neural (ver scripts/baixar-voz.sh).");
  }
  e.response.header().set("Cache-Control", "private, max-age=86400");
  return e.fileFS($os.dirFS(dir), rel);
}, $apis.requireAuth());
