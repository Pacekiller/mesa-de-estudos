/// <reference path="../pb_data/types.d.ts" />

/**
 * P0 (LGPD/GDPR, segurança): cabeçalhos de segurança em todas as respostas do servidor.
 *
 * A CSP vale para a aplicação servida de dist/ (e não atrapalha as respostas JSON da API).
 * O painel do PocketBase (/_/) recebe só os outros cabeçalhos: ele tem a própria interface.
 * Cada origem externa da CSP é usada pelo app:
 *   accounts.google.com     login do Google na web (script GIS, estilo e janela)
 *   apis.google.com         seletor do Drive (Picker): script gapi
 *   *.googleapis.com        API do Drive e do usuário Google; content.googleapis.com no Picker
 *   docs.google.com,
 *   drive.google.com        janela do seletor do Drive
 *   api.crossref.org        dados de uma referência pelo DOI
 *   espelho da voz          ttsModelUrl das opções do servidor, se houver
 * 'wasm-unsafe-eval': pdf.js e a voz neural (phonon-tts) rodam WebAssembly.
 * 'unsafe-inline' em script-src: as extensões rodam num iframe srcdoc isolado
 * (sandbox="allow-scripts", com CSP própria), que herda esta política; sem ele, nenhuma
 * extensão funciona. O HTML de fora é sempre limpo antes de aparecer (rich/convert.ts).
 */
routerUse((e) => {
  const h = e.response.header();
  const path = e.request.url.path || "/";
  h.set("X-Content-Type-Options", "nosniff");
  // strict-origin: para outros sites vai só a origem (sem caminho nem consulta). "no-referrer"
  // quebraria a chave de API do Google restrita por site (o Picker confere o Referer).
  h.set("Referrer-Policy", "strict-origin");
  h.set("X-Frame-Options", "DENY");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()");
  h.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  const proto = String(e.request.header.get("X-Forwarded-Proto") || "").toLowerCase();
  if (e.isTLS() || proto === "https") h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");

  if (path.indexOf("/_/") !== 0) {
    let mirror = "";
    try {
      const url = require(`${__hooks}/mesa.js`).settings(e.app).ttsModelUrl;
      const m = /^(https?:\/\/[^/\s?#]+)/i.exec(url || "");
      if (m) mirror = " " + m[1];
    } catch (_) {}
    h.set("Content-Security-Policy", [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://accounts.google.com https://apis.google.com",
      "style-src 'self' 'unsafe-inline' https://accounts.google.com",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' blob: data: https://*.googleapis.com https://accounts.google.com https://api.crossref.org" + mirror,
      "media-src 'self' blob: data:",
      "worker-src 'self' blob:",
      "frame-src 'self' blob: https://accounts.google.com https://docs.google.com https://drive.google.com https://content.googleapis.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "));
  }
  return e.next();
});
