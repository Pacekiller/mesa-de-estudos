/// <reference path="../pb_data/types.d.ts" />

/**
 *   GET  /api/mesa/config    público: o que a tela de entrada precisa saber
 *   GET  /api/mesa/google    conta autenticada: credenciais do projeto Google (não do usuário)
 *   POST /api/mesa/invites   Administrador: gera um convite de cadastro
 */
routerAdd("GET", "/api/mesa/config", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const cfg = m.settings(e.app);
  let admins = 0;
  try { admins = e.app.countRecords("users", $dbx.hashExp({ role: "admin" })); } catch (_) {}
  // firstRun: o servidor ainda não tem Administrador (ele é criado com `pocketbase mesa-admin`).
  return e.json(200, { signup: cfg.signup, requireVerified: cfg.requireVerified, firstRun: admins === 0, ttsModelUrl: cfg.ttsModelUrl });
});

/**
 * Credenciais do projeto Google (Drive) para o app, só para contas autenticadas.
 * Não há autorização de usuário aqui: ela fica no dispositivo de cada um.
 */
routerAdd("GET", "/api/mesa/google", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const g = m.settings(e.app).google;
  return e.json(200, Object.assign({ enabled: !!(g.webClientId || g.desktopClientId) }, g));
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
