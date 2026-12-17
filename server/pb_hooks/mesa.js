/// <reference path="../pb_data/types.d.ts" />

/**
 * Funções compartilhadas pelos hooks (carregadas com require dentro de cada handler,
 * porque no PocketBase cada handler roda isolado e não enxerga o escopo do arquivo).
 */
/**
 * Versão da Política de Privacidade e dos Termos de Uso em vigor. Tem de ser igual à de
 * src/lib/legal/versao.ts (npm run test:server confere). Trocar pede novo aceite a todos.
 */
const LEGAL_VERSION = "2026-12-18";

const LIMITS = {
  code: 180000,        // bytes do arquivo da extensão
  license: 30000,      // bytes do arquivo de licença
  dataLimited: 16000,  // dados por widget enquanto a extensão não foi aprovada
  dataFull: 200000,    // dados por widget de extensão aprovada
  openLimited: 2,      // widgets abertos enquanto a extensão não foi aprovada
  desks: 50,           // mesas por conta
  ideas: 2000,         // ideias da Gaveta por conta
  tags: 300,           // tags por conta (Gaveta e mapa)
  map_items: 1000,     // itens do mapa global por conta
  map_links: 3000,     // ligações feitas à mão no mapa global
  refs: 5000,          // referências da bibliografia por conta
  annots: 30000,       // anotações de PDF por conta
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
/** Extensão de uso completo para a conta: própria e aprovada, ou instalada do catálogo. */
function extFull(app, owner, type) {
  const extId = type.slice(4);
  try {
    const ext = app.findRecordById("extensions", extId);
    if (ext.getString("owner") === owner && ext.getString("status") === "approved") return true;
  } catch (_) {}
  try {
    app.findFirstRecordByFilter("installs", "user = {:u} && ext = {:e}", { u: owner, e: extId });
    return true;
  } catch (_) {}
  return false;
}

function checkWidget(app, record) {
  const type = record.getString("type");
  if (type.indexOf("ext:") !== 0) return;
  const extId = type.slice(4);
  const owner = record.getString("owner");
  try {
    const ext = app.findRecordById("extensions", extId);
    if (ext.getString("status") === "rejected") throw new ForbiddenError("Esta extensão foi recusada e está bloqueada.");
  } catch (err) {
    if (err instanceof ForbiddenError || (err && err.status === 403)) throw err;
  }
  const full = extFull(app, owner, type);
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

/**
 * Menções feitas pelo widget: só chaves válidas, sem repetir, sem a própria. Extensões ainda
 * não aprovadas ficam fora das menções: o widget delas não cita, e ninguém as cita.
 * Desde a 0.7.0, também "r:<chave>" de referências (ref@), só as que existem na Bibliografia
 * da mesma conta (as de outra conta saem).
 */
function cleanMentions(app, record) {
  const owner = record.getString("owner");
  const type = record.getString("type");
  const own = record.getString("key");
  let list = [];
  try { list = JSON.parse(record.getString("mentions") || "[]"); } catch (_) {}
  if (!Array.isArray(list)) list = [];
  const ok = [];
  const refKeys = [];
  for (const k of list) {
    if (ok.length + refKeys.length >= 300) break;
    if (typeof k !== "string") continue;
    // Referência da Bibliografia (ref@, 0.7.0): "r:<chave>", só da própria conta.
    if (/^r:[a-z0-9]{6,40}$/.test(k)) { if (refKeys.indexOf(k) < 0) refKeys.push(k); continue; }
    if (/^[a-z0-9]{6,40}$/.test(k) && k !== own && ok.indexOf(k) < 0) ok.push(k);
  }
  let mine = [];
  if (refKeys.length) {
    const rows = arrayOf(new DynamicModel({ key: "" }));
    const keys = refKeys.map((k) => k.slice(2));
    const params = { o: owner };
    const marks = keys.map((k, i) => { params["k" + i] = k; return "{:k" + i + "}"; });
    app.db().newQuery("SELECT key FROM refs WHERE owner = {:o} AND key IN (" + marks.join(",") + ")").bind(params).all(rows);
    const found = {};
    for (const r of rows) found[r.key] = true;
    mine = refKeys.filter((k) => found[k.slice(2)]);
  }
  let out = ok;
  if (type.indexOf("ext:") === 0 && !extFull(app, owner, type)) out = [];
  else if (ok.length) {
    const rows = arrayOf(new DynamicModel({ key: "", type: "" }));
    app.db().newQuery("SELECT key, type FROM widgets WHERE owner = {:o} AND type LIKE 'ext:%'").bind({ o: owner }).all(rows);
    const limited = {};
    const seen = {};
    for (const r of rows) {
      if (!(r.type in seen)) seen[r.type] = extFull(app, owner, r.type);
      if (!seen[r.type]) limited[r.key] = true;
    }
    out = ok.filter((k) => !limited[k]);
  }
  // Extensão em avaliação não cita nada; as outras levam também as referências conferidas.
  if (!(type.indexOf("ext:") === 0 && !extFull(app, owner, type))) out = out.concat(mine);
  record.set("mentions", out);
}

/** Lista JSON de chaves (tags de uma ideia ou de um item): só chaves válidas, sem repetir. */
function cleanKeys(record, field, max) {
  let list = [];
  try { list = JSON.parse(record.getString(field) || "[]"); } catch (_) {}
  const ok = [];
  if (Array.isArray(list)) {
    for (const k of list) {
      if (ok.length >= max) break;
      if (typeof k === "string" && /^[a-z0-9]{6,40}$/.test(k) && ok.indexOf(k) < 0) ok.push(k);
    }
  }
  record.set(field, ok);
}

/** Registros da conta fora das mesas: limite por conta e campos de chaves. */
function checkAccountRecord(app, record, isNew) {
  const name = record.collection().name;
  if (isNew) {
    const n = app.countRecords(name, $dbx.hashExp({ owner: record.getString("owner") }));
    if (n >= LIMITS[name]) throw new BadRequestError("Limite de " + LIMITS[name] + " registros desta lista por conta atingido.");
  }
  if (name === "ideas" || name === "map_items" || name === "refs") cleanKeys(record, "tags", 30);
  if (name === "refs") {
    let f = null;
    try { f = JSON.parse(record.getString("fields") || "{}"); } catch (_) {}
    if (!f || typeof f !== "object" || Array.isArray(f)) record.set("fields", {});
  }
  if (name === "map_links" && record.getString("a") === record.getString("b")) throw new BadRequestError("Uma ligação precisa de dois itens diferentes.");
  if (name === "tags" && !isNew && record.original().getBool("fixed") && !record.getBool("fixed")) throw new BadRequestError("Esta tag é fixa.");
}

/** Opções do servidor (registro único de mesa_settings), com padrões seguros se faltar. */
function settings(app) {
  const d = { signup: "invite", requireVerified: true, maxWidgets: 300, maxDataMB: 50, maxPdfMB: 30, ttsModelUrl: "", commercial: false, google: { webClientId: "", desktopClientId: "", desktopSecret: "", apiKey: "", appId: "" } };
  try {
    const r = app.findRecordById("mesa_settings", "mesasettings000");
    d.signup = r.getString("signup") || d.signup;
    d.requireVerified = r.getBool("requireVerified");
    d.maxWidgets = r.getInt("maxWidgets") || d.maxWidgets;
    d.maxDataMB = r.getInt("maxDataMB") || d.maxDataMB;
    d.maxPdfMB = r.getInt("maxPdfMB") || d.maxPdfMB;
    d.ttsModelUrl = r.getString("ttsModelUrl");
    d.commercial = r.getBool("commercial");
    d.google = {
      webClientId: r.getString("googleWebClientId"),
      desktopClientId: r.getString("googleDesktopClientId"),
      desktopSecret: r.getString("googleDesktopSecret"),
      apiKey: r.getString("googleApiKey"),
      appId: r.getString("googleAppId"),
    };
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

/** Bytes guardados pela conta: dados dos widgets (menos um, se indicado) e imagens. */
function usage(app, owner, exceptWidget) {
  const w = new DynamicModel({ total: 0 });
  app.db().newQuery("SELECT COALESCE(SUM(LENGTH(data)),0) as total FROM widgets WHERE owner = {:o} AND id != {:i}")
    .bind({ o: owner, i: exceptWidget || "" }).one(w);
  const f = new DynamicModel({ total: 0 });
  // Arquivos do Google Drive não ocupam o servidor: só a ficha fica aqui.
  app.db().newQuery("SELECT COALESCE(SUM(size),0) as total FROM files WHERE owner = {:o} AND storage != 'drive'").bind({ o: owner }).one(f);
  return { data: w.total, files: f.total };
}

function quotaError(cfg) {
  return new BadRequestError("Limite de " + cfg.maxDataMB + " MB por conta atingido (widgets e arquivos). Exclua arquivos ou widgets que não usa mais.");
}

/** Cotas por conta: número de widgets e total guardado (dados dos widgets e imagens). */
function checkQuota(app, record, isNew) {
  const cfg = settings(app);
  const owner = record.getString("owner");
  if (isNew) {
    // Widgets removidos que ainda são citados (só o nome) não contam no limite.
    const n = app.countRecords("widgets", $dbx.exp("owner = {:o} AND gone != TRUE", { o: owner }));
    if (n >= cfg.maxWidgets) throw new BadRequestError("Limite de " + cfg.maxWidgets + " widgets por conta atingido. Exclua widgets salvos que não usa mais.");
  }
  const u = usage(app, owner, record.id);
  if (u.data + u.files + record.getString("data").length > cfg.maxDataMB * 1000000) throw quotaError(cfg);
}

/** Arquivo novo: o tamanho vem do arquivo recebido, não do que o cliente declara. */
function checkFile(app, record, bytes) {
  const cfg = settings(app);
  const u = usage(app, record.getString("owner"), "");
  if (u.data + u.files + bytes > cfg.maxDataMB * 1000000) throw quotaError(cfg);
}

/**
 * Apaga imagens que nenhum widget da dona cita (a mesa cita a imagem pela chave dentro
 * dos dados do widget, inclusive na cópia da versão anterior do Caderno) e que têm mais
 * de `days` dias; o prazo cobre o "desfazer" e dispositivos que ficaram sem rede.
 */
function cleanupFiles(app, days) {
  const rows = arrayOf(new DynamicModel({ id: "" }));
  const lim = new Date(Date.now() - days * 86400000).toISOString().replace("T", " ");
  app.db().newQuery(
    "SELECT f.id FROM files f WHERE f.created <= {:lim} AND NOT EXISTS " +
    "(SELECT 1 FROM widgets w WHERE w.owner = f.owner AND instr(w.data, f.key) > 0) AND NOT EXISTS " +
    "(SELECT 1 FROM refs r WHERE r.owner = f.owner AND r.file = f.key)"
  ).bind({ lim: lim }).all(rows);
  let n = 0;
  for (const r of rows) {
    try { app.delete(app.findRecordById("files", r.id)); n++; } catch (_) {}
  }
  return n;
}

/**
 * Antes de apagar uma conta (qualquer caminho: rota de exclusão ou painel /_/): o que a
 * exclusão em cascata não cobre. Extensões da conta são apagadas (as cópias instaladas por
 * outras pessoas são registros delas e ficam); nos históricos (extensões, compartilhamentos)
 * e nos convites, a conta vira "conta excluída", sem id, nome nem e-mail.
 * O resto (widgets, mesas, arquivos com os bytes, Gaveta, mapa, Bibliografia, anotações,
 * amizades, compartilhamentos, instalações) sai pela exclusão em cascata das relações.
 */
const DELETED_NAME = "conta excluída";
function purgeAccount(app, id) {
  const exts = app.findRecordsByFilter("extensions", "owner = {:u}", "", 100000, 0, { u: id });
  for (const x of exts) app.delete(x);
  const q = (sql) => app.db().newQuery(sql).bind({ u: id, n: DELETED_NAME }).execute();
  q("UPDATE ext_audit SET actorName = {:n}, actor = '' WHERE actor = {:u}");
  q("UPDATE ext_audit SET owner = '' WHERE owner = {:u}");
  q("UPDATE share_audit SET ownerName = {:n}, owner = '' WHERE owner = {:u}");
  q("UPDATE share_audit SET friendName = {:n}, friend = '' WHERE friend = {:u}");
  q("UPDATE share_audit SET actor = '' WHERE actor = {:u}");
  q("UPDATE invites SET usedBy = '', note = '' WHERE usedBy = {:u}");
  q("UPDATE invites SET createdBy = '' WHERE createdBy = {:u}");
}

module.exports = { DELETED_NAME, purgeAccount, LEGAL_VERSION, checkAccountRecord, extFull, cleanMentions, cleanupFiles, LIMITS, isStaff, canWrite, parseHeader, lint, audit, inCatalog, checkWidget, settings, requireActive, checkQuota, checkFile, usage };
