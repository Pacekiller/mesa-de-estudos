/// <reference path="../pb_data/types.d.ts" />

/**
 * Funções compartilhadas pelos hooks (carregadas com require dentro de cada handler,
 * porque no PocketBase cada handler roda isolado e não enxerga o escopo do arquivo).
 */
const LIMITS = {
  code: 180000,        // bytes do arquivo da extensão
  license: 30000,      // bytes do arquivo de licença
  dataLimited: 16000,  // dados por widget enquanto a extensão não foi aprovada
  dataFull: 200000,    // dados por widget de extensão aprovada
  openLimited: 2,      // widgets abertos enquanto a extensão não foi aprovada
};

function isStaff(auth) {
  const role = auth ? auth.getString("role") : "";
  return role === "reviewer" || role === "admin";
}

function canWrite(auth) {
  return !!auth && auth.getString("role") !== "reader";
}

/** Lê o cabeçalho  /* @mesa {...} * /  do arquivo. Lança BadRequestError se faltar. */
function parseHeader(code) {
  const m = /\/\*!?\s*@mesa\s+(\{[\s\S]*?\})\s*\*\//.exec(code);
  if (!m) throw new BadRequestError('O arquivo não tem o cabeçalho /* @mesa {"name":"…","version":"…"} */.');
  let j;
  try { j = JSON.parse(m[1]); } catch (_) { throw new BadRequestError("O cabeçalho @mesa não é um JSON válido."); }
  if (!j || typeof j.name !== "string" || !j.name.trim()) throw new BadRequestError('O cabeçalho @mesa precisa de "name".');
  const clamp = (v, lo, hi, d) => { v = Math.round(Number(v)); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const size = j.size || {};
  return {
    name: j.name.trim().slice(0, 40),
    version: String(j.version || "0.1.0").slice(0, 20),
    description: String(j.description || "").slice(0, 200),
    sizeW: clamp(size.w, 180, 900, 300),
    sizeH: clamp(size.h, 120, 800, 240),
  };
}

/** Verificação estática: não prova nada, aponta o que o avaliador deve olhar. */
function lint(code) {
  const w = [];
  const t = (re, msg) => { if (re.test(code)) w.push(msg); };
  t(/while\s*\(\s*(true|1|!0)\s*\)|for\s*\(\s*;\s*;\s*\)/, "Laço sem condição de parada (while(true), for(;;)): risco de travamento.");
  t(/\beval\s*\(|new\s+Function\s*\(/, "Usa eval ou new Function.");
  t(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts/, "Tenta usar a rede, que é bloqueada no ambiente isolado.");
  t(/\b(top|parent)\s*\.\s*(location|document)|window\.open\s*\(/, "Tenta alcançar a página da mesa ou abrir janelas.");
  t(/document\.cookie|localStorage|sessionStorage|indexedDB/, "Tenta usar o armazenamento do navegador, indisponível para extensões (use ctx.save).");
  return w;
}

/** Registro de auditoria. Só o servidor escreve nesta coleção. */
function audit(app, ext, actor, event, detail) {
  const rec = new Record(app.findCollectionByNameOrId("ext_audit"));
  rec.set("ext", ext.id);
  rec.set("extName", ext.getString("name"));
  rec.set("owner", ext.getString("owner"));
  if (actor) {
    rec.set("actor", actor.id);
    rec.set("actorName", actor.getString("name") || actor.getString("email"));
  }
  rec.set("event", event);
  rec.set("detail", detail || {});
  app.save(rec);
}

function inCatalog(ext) {
  return ext.getString("status") === "approved" && ext.getBool("public") &&
    !ext.getString("withdrawn") && !ext.getBool("removed");
}

/**
 * Limites de um widget de extensão (tipo "ext:<id>").
 * Uso completo: extensão própria aprovada, ou instalada do catálogo. Caso contrário, limitado.
 */
function checkWidget(app, record) {
  const type = record.getString("type");
  if (type.indexOf("ext:") !== 0) return;
  const extId = type.slice(4);
  const owner = record.getString("owner");
  let full = false;
  try {
    const ext = app.findRecordById("extensions", extId);
    if (ext.getString("status") === "rejected") throw new ForbiddenError("Esta extensão foi recusada e está bloqueada.");
    full = ext.getString("owner") === owner && ext.getString("status") === "approved";
  } catch (err) {
    if (err instanceof ForbiddenError || (err && err.status === 403)) throw err;
  }
  if (!full) {
    try {
      app.findFirstRecordByFilter("installs", "user = {:u} && ext = {:e}", { u: owner, e: extId });
      full = true;
    } catch (_) {}
  }
  const size = record.getString("data").length; // o campo json chega como texto bruto
  const max = full ? LIMITS.dataFull : LIMITS.dataLimited;
  if (size > max) throw new BadRequestError("Os dados deste widget passam do limite de " + Math.round(max / 1000) + " KB" + (full ? "." : " das extensões em avaliação."));
  if (!full && !record.getBool("closed")) {
    const open = app.countRecords("widgets", $dbx.exp(
      "owner = {:o} AND type = {:t} AND closed = FALSE AND id != {:i}", { o: owner, t: type, i: record.id }
    ));
    if (open >= LIMITS.openLimited) throw new BadRequestError("Extensão em avaliação: no máximo " + LIMITS.openLimited + " widgets abertos.");
  }
}

/** Opções do servidor (registro único de mesa_settings), com padrões seguros se faltar. */
function settings(app) {
  const d = { signup: "open", requireVerified: false, maxWidgets: 300, maxDataMB: 50 };
  try {
    const r = app.findRecordById("mesa_settings", "mesasettings000");
    d.signup = r.getString("signup") || d.signup;
    d.requireVerified = r.getBool("requireVerified");
    d.maxWidgets = r.getInt("maxWidgets") || d.maxWidgets;
    d.maxDataMB = r.getInt("maxDataMB") || d.maxDataMB;
  } catch (_) {}
  return d;
}

/** Com a opção ligada, só contas com e-mail confirmado gravam (o Administrador sempre grava). */
function requireActive(app, auth) {
  if (!auth) return;
  if (settings(app).requireVerified && !auth.getBool("verified") && auth.getString("role") !== "admin") {
    throw new ForbiddenError("Confirme seu e-mail para gravar no servidor.");
  }
}

/** Cotas por conta: número de widgets e total de dados guardados. */
function checkQuota(app, record, isNew) {
  const cfg = settings(app);
  const owner = record.getString("owner");
  if (isNew) {
    const n = app.countRecords("widgets", $dbx.hashExp({ owner: owner }));
    if (n >= cfg.maxWidgets) throw new BadRequestError("Limite de " + cfg.maxWidgets + " widgets por conta atingido. Exclua widgets salvos que não usa mais.");
  }
  const r = new DynamicModel({ total: 0 });
  app.db().newQuery("SELECT COALESCE(SUM(LENGTH(data)),0) as total FROM widgets WHERE owner = {:o} AND id != {:i}")
    .bind({ o: owner, i: record.id }).one(r);
  const total = r.total + record.getString("data").length;
  if (total > cfg.maxDataMB * 1000000) throw new BadRequestError("Limite de " + cfg.maxDataMB + " MB de dados por conta atingido.");
}

module.exports = { LIMITS, isStaff, canWrite, parseHeader, lint, audit, inCatalog, checkWidget, settings, requireActive, checkQuota };
