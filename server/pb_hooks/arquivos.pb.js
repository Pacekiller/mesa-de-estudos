/// <reference path="../pb_data/types.d.ts" />

/**
 * Imagens (coleção files).
 *
 *   ao enviar            e-mail confirmado (se exigido), tamanho e tipo tirados do arquivo, cota
 *   GET /api/mesa/usage  quanto a conta guarda (dados dos widgets e imagens) e o limite
 *   todo dia às 04:10    apaga imagens com mais de 7 dias que nenhum widget da dona cita
 */
onRecordCreateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  const f = e.record.get("file");
  const bytes = f && f.size ? f.size : 0;
  if (!bytes) throw new BadRequestError("Envie o arquivo da imagem.");
  const name = String((f && f.originalName) || "").toLowerCase();
  const ext = name.slice(name.lastIndexOf(".") + 1);
  const mime = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" }[ext] || "";
  e.record.set("size", bytes);
  e.record.set("mime", mime);
  m.checkFile(e.app, e.record, bytes);
  e.next();
}, "files");

routerAdd("GET", "/api/mesa/usage", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const u = m.usage(e.app, e.auth.id, "");
  return e.json(200, { data: u.data, files: u.files, limit: m.settings(e.app).maxDataMB * 1000000 });
}, $apis.requireAuth());

/**
 * Limpeza diária das imagens sem uso (ver cleanupFiles em mesa.js).
 * O Administrador também pode rodá-la na hora: POST /api/mesa/files/cleanup.
 */
cronAdd("mesa_limpa_imagens", "10 4 * * *", () => {
  const m = require(`${__hooks}/mesa.js`);
  const n = m.cleanupFiles($app, 7);
  if (n) console.log("mesa: " + n + " imagens sem uso apagadas");
});

routerAdd("POST", "/api/mesa/files/cleanup", (e) => {
  if (e.auth.getString("role") !== "admin") throw new ForbiddenError("Só o Administrador roda a limpeza.");
  const m = require(`${__hooks}/mesa.js`);
  const body = e.requestInfo().body || {};
  const days = Math.max(0, Math.min(365, Number(body.days ?? 7)));
  return e.json(200, { removed: m.cleanupFiles(e.app, days) });
}, $apis.requireAuth());
