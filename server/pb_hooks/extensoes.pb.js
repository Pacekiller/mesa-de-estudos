/// <reference path="../pb_data/types.d.ts" />

/**
 * Rotas das extensões. Todas exigem login; cada uma confere papel e dono, aplica as regras
 * de licença e compartilhamento e registra a auditoria.
 *
 *   POST /api/mesa/ext                 enviar (qualquer conta que possa gravar)
 *   POST /api/mesa/ext/{id}/share      dono: pedir compartilhamento (exige licença) ou voltar ao catálogo
 *   POST /api/mesa/ext/{id}/unshare    dono: cancelar pedido ou retirar do catálogo; avaliador: retirar
 *   POST /api/mesa/ext/{id}/remove     dono: remover a extensão (o histórico fica)
 *   POST /api/mesa/ext/{id}/decide     avaliador/admin: aprovar ou recusar
 *   POST /api/mesa/ext/{id}/install    instalar do catálogo (cópia própria)
 *   POST /api/mesa/ext/{id}/strike     registrar fechamento à força
 */

routerAdd("POST", "/api/mesa/ext", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  if (!m.canWrite(e.auth)) throw new ForbiddenError("Seu papel não permite enviar extensões.");
  const body = e.requestInfo().body;
  const code = typeof body.code === "string" ? body.code : "";
  if (!code) throw new BadRequestError("Envie o arquivo da extensão.");
  if (code.length > m.LIMITS.code) throw new BadRequestError("O arquivo da extensão passa de " + m.LIMITS.code / 1000 + " KB.");
  const meta = m.parseHeader(code);
  const licenseText = typeof body.licenseText === "string" ? body.licenseText : "";
  if (licenseText.length > m.LIMITS.license) throw new BadRequestError("O arquivo de licença passa de " + m.LIMITS.license / 1000 + " KB.");
  const hasLicense = licenseText.trim().length > 0;
  const hash = $security.sha256(code);
  try {
    e.app.findFirstRecordByFilter("extensions", "owner = {:o} && hash = {:h} && removed = false", { o: e.auth.id, h: hash });
    throw new BadRequestError("Esta mesma extensão já foi enviada por você.");
  } catch (err) {
    if (err instanceof BadRequestError || (err && err.status === 400)) throw err;
  }

  const rec = new Record(e.app.findCollectionByNameOrId("extensions"));
  rec.set("owner", e.auth.id);
  for (const k in meta) rec.set(k, meta[k]);
  rec.set("code", code);
  rec.set("hash", hash);
  rec.set("licenseName", hasLicense ? String(body.licenseName || "LICENSE").slice(0, 80) : "");
  rec.set("licenseText", hasLicense ? licenseText : "");
  // Sem licença o compartilhamento fica bloqueado, mesmo que tenha sido pedido.
  rec.set("share", !!body.share && hasLicense);
  rec.set("status", "pending");
  rec.set("public", false);
  rec.set("removed", false);
  rec.set("warnings", m.lint(code));
  e.app.save(rec);
  m.audit(e.app, rec, e.auth, "upload", { share: rec.getBool("share"), version: meta.version });
  return e.json(200, rec);
}, $apis.requireAuth());

routerAdd("POST", "/api/mesa/ext/{id}/share", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const ext = e.app.findRecordById("extensions", e.request.pathValue("id"));
  if (ext.getString("owner") !== e.auth.id || ext.getBool("removed")) throw new NotFoundError();
  if (!m.canWrite(e.auth)) throw new ForbiddenError("Seu papel não permite compartilhar extensões.");
  if (ext.getString("status") === "rejected") throw new BadRequestError("Uma extensão recusada não pode ser compartilhada.");
  const body = e.requestInfo().body;
  if (typeof body.licenseText === "string" && body.licenseText.trim()) {
    if (body.licenseText.length > m.LIMITS.license) throw new BadRequestError("O arquivo de licença passa de " + m.LIMITS.license / 1000 + " KB.");
    ext.set("licenseText", body.licenseText);
    ext.set("licenseName", String(body.licenseName || "LICENSE").slice(0, 80));
  }
  if (!ext.getString("licenseText").trim()) throw new BadRequestError("Sem arquivo de licença o compartilhamento fica bloqueado.");
  const back = !!ext.getString("withdrawn");
  ext.set("withdrawn", "");
  ext.set("share", true);
  e.app.save(ext);
  m.audit(e.app, ext, e.auth, back ? "reshare" : "share_later", {});
  return e.json(200, ext);
}, $apis.requireAuth());

routerAdd("POST", "/api/mesa/ext/{id}/unshare", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const ext = e.app.findRecordById("extensions", e.request.pathValue("id"));
  const mine = ext.getString("owner") === e.auth.id;
  if (!mine && !m.isStaff(e.auth)) throw new NotFoundError();
  const wasPublic = m.inCatalog(ext);
  let event;
  if (mine) {
    // O dono retira quando quiser. Quem instalou antes continua com a própria cópia.
    if (wasPublic) { ext.set("withdrawn", new DateTime()); event = "withdraw"; }
    else { ext.set("share", false); event = "cancel_share"; }
  } else {
    if (!wasPublic) throw new BadRequestError("Esta extensão não está no catálogo.");
    ext.set("public", false);
    ext.set("share", false);
    event = "admin_withdraw";
  }
  e.app.save(ext);
  m.audit(e.app, ext, e.auth, event, {});
  return e.json(200, ext);
}, $apis.requireAuth());

routerAdd("POST", "/api/mesa/ext/{id}/remove", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const ext = e.app.findRecordById("extensions", e.request.pathValue("id"));
  if (ext.getString("owner") !== e.auth.id || ext.getBool("removed")) throw new NotFoundError();
  ext.set("removed", true);
  ext.set("public", false);
  ext.set("share", false);
  ext.set("code", "");
  e.app.save(ext);
  m.audit(e.app, ext, e.auth, "removed", {});
  return e.json(200, { ok: true });
}, $apis.requireAuth());

routerAdd("POST", "/api/mesa/ext/{id}/decide", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  if (!m.isStaff(e.auth)) throw new ForbiddenError("Só avaliadores e administradores decidem sobre extensões.");
  const ext = e.app.findRecordById("extensions", e.request.pathValue("id"));
  if (ext.getBool("removed")) throw new BadRequestError("Esta extensão foi removida pelo dono.");
  const approve = !!e.requestInfo().body.approve;
  // Só entra no catálogo o que o dono permitiu compartilhar e tem licença.
  const pub = approve && ext.getBool("share") && !!ext.getString("licenseText").trim();
  ext.set("status", approve ? "approved" : "rejected");
  ext.set("public", pub);
  e.app.save(ext);
  m.audit(e.app, ext, e.auth, approve ? (pub ? "approved_public" : "approved") : "rejected", {});
  return e.json(200, ext);
}, $apis.requireAuth());

routerAdd("POST", "/api/mesa/ext/{id}/install", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  if (!m.canWrite(e.auth)) throw new ForbiddenError("Seu papel não permite instalar extensões no servidor.");
  const ext = e.app.findRecordById("extensions", e.request.pathValue("id"));
  if (!m.inCatalog(ext)) throw new NotFoundError("Esta extensão não está no catálogo.");
  try {
    const had = e.app.findFirstRecordByFilter("installs", "user = {:u} && ext = {:e}", { u: e.auth.id, e: ext.id });
    return e.json(200, had);
  } catch (_) {}
  const rec = new Record(e.app.findCollectionByNameOrId("installs"));
  rec.set("user", e.auth.id);
  rec.set("ext", ext.id);
  for (const k of ["name", "version", "description", "sizeW", "sizeH", "code", "hash", "licenseName", "licenseText"]) rec.set(k, ext.get(k));
  e.app.save(rec);
  return e.json(200, rec);
}, $apis.requireAuth());

routerAdd("POST", "/api/mesa/ext/{id}/strike", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const ext = e.app.findRecordById("extensions", e.request.pathValue("id"));
  const mine = ext.getString("owner") === e.auth.id;
  let installed = false;
  try { e.app.findFirstRecordByFilter("installs", "user = {:u} && ext = {:e}", { u: e.auth.id, e: ext.id }); installed = true; } catch (_) {}
  if (!mine && !installed) throw new NotFoundError();
  m.audit(e.app, ext, e.auth, "forced_close", {});
  return e.json(200, { ok: true });
}, $apis.requireAuth());

/* A cada gravação de widget: e-mail confirmado (se exigido), cotas da conta e limites de extensão. */
onRecordCreateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  m.checkQuota(e.app, e.record, true);
  m.checkWidget(e.app, e.record);
  m.cleanMentions(e.app, e.record);
  e.next();
}, "widgets");

onRecordUpdateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  m.checkQuota(e.app, e.record, false);
  m.checkWidget(e.app, e.record);
  m.cleanMentions(e.app, e.record);
  e.next();
}, "widgets");
