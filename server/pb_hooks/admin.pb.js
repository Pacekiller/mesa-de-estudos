/// <reference path="../pb_data/types.d.ts" />

/**
 *   GET  /api/mesa/config    público: o que a tela de entrada precisa saber
 *   POST /api/mesa/terms/accept  conta autenticada: aceita a versão atual dos termos
 *   GET  /api/mesa/google    conta autenticada: credenciais do projeto Google (não do usuário)
 *   POST /api/mesa/invites   Administrador: gera um convite de cadastro
 */
routerAdd("GET", "/api/mesa/config", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const cfg = m.settings(e.app);
  let admins = 0;
  try { admins = e.app.countRecords("users", $dbx.hashExp({ role: "admin" })); } catch (_) {}
  // firstRun: o servidor ainda não tem Administrador (ele é criado com `pocketbase mesa-admin`).
  return e.json(200, { signup: cfg.signup, requireVerified: cfg.requireVerified, firstRun: admins === 0, ttsModelUrl: cfg.ttsModelUrl, commercial: cfg.commercial, legalVersion: m.LEGAL_VERSION });
});

/**
 * Novo aceite da Política de Privacidade e dos Termos de Uso (versão nova, ou conta criada
 * antes do aceite existir, ou pelo comando mesa-admin). Grava a versão e a data na conta.
 */
routerAdd("POST", "/api/mesa/terms/accept", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const body = e.requestInfo().body || {};
  if (String(body.version || "") !== m.LEGAL_VERSION) throw new BadRequestError("Versão dos termos desatualizada. Recarregue a página.");
  const u = e.app.findRecordById("users", e.auth.id);
  u.set("termsVersion", m.LEGAL_VERSION);
  u.set("termsAcceptedAt", new DateTime());
  e.app.save(u);
  return e.json(200, { termsVersion: u.getString("termsVersion"), termsAcceptedAt: u.getString("termsAcceptedAt") });
}, $apis.requireAuth());

/**
 * Credenciais do projeto Google (Drive) para o app, só para contas autenticadas.
 * Não há autorização de usuário aqui: ela fica no dispositivo de cada um.
 *
 * A chave secreta do cliente "App para computador" só vai para o app instalado: ele pede
 * com ?client=desktop e o navegador dele se apresenta com a origem do Tauri
 * (tauri://localhost no Linux/macOS, http(s)://tauri.localhost no Windows) ou, no
 * desenvolvimento (npm run tauri dev), com http://localhost:5173. Uma página web na origem
 * do servidor não manda Origin num GET da mesma origem, então não a recebe. Não é um
 * segredo de verdade (o Google trata como pública a chave de app instalado), mas não há
 * por que entregá-la a quem usa a web.
 */
routerAdd("GET", "/api/mesa/google", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const g = m.settings(e.app).google;
  const origin = String(e.request.header.get("Origin") || "");
  const desktop = e.request.url.query().get("client") === "desktop" &&
    ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://localhost:5173", "http://127.0.0.1:5173"].indexOf(origin) >= 0;
  const out = { enabled: !!(g.webClientId || g.desktopClientId), webClientId: g.webClientId, apiKey: g.apiKey, appId: g.appId, desktopClientId: g.desktopClientId, desktopSecret: "" };
  if (desktop) out.desktopSecret = g.desktopSecret;
  return e.json(200, out);
}, $apis.requireAuth());

routerAdd("POST", "/api/mesa/invites", (e) => {
  if (e.auth.getString("role") !== "admin") throw new ForbiddenError("Só o Administrador gera convites.");
  const body = e.requestInfo().body;
  const days = Math.min(365, Math.max(1, Math.round(Number(body.days) || 7)));
  const rec = new Record(e.app.findCollectionByNameOrId("invites"));
  rec.set("code", $security.randomString(12));
  rec.set("note", String(body.note || "").slice(0, 120));
  rec.set("createdBy", e.auth.id);
  rec.set("expires", new Date(Date.now() + days * 86400000).toISOString().replace("T", " "));
  e.app.save(rec);
  return e.json(200, rec);
}, $apis.requireAuth());

/**
 * Contas do servidor para o Administrador (nome, e-mail, papel, confirmação). Com
 * emailVisibility desligado, a API de coleções não mostra o e-mail das outras contas.
 */
routerAdd("GET", "/api/mesa/accounts", (e) => {
  if (e.auth.getString("role") !== "admin") throw new ForbiddenError("Só o Administrador lista as contas.");
  const rows = e.app.findRecordsByFilter("users", "id != ''", "email", 10000, 0);
  return e.json(200, rows.map((u) => ({ id: u.id, email: u.getString("email"), name: u.getString("name"), role: u.getString("role"), verified: u.getBool("verified") })));
}, $apis.requireAuth());
