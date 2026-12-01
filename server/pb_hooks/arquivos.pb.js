/// <reference path="../pb_data/types.d.ts" />

/**
 * Arquivos (coleção files): imagens e documentos (PDF).
 *
 *   ao enviar            e-mail confirmado (se exigido), tamanho e tipo tirados do arquivo,
 *                        limite por tipo (imagem 15 MB, PDF conforme as opções), cota.
 *                        Ficha do Google Drive (storage = drive): sem bytes aqui, fora da cota.
 *   GET /api/mesa/usage  quanto a conta guarda (dados dos widgets e imagens) e o limite
 *   todo dia às 04:10    apaga imagens com mais de 7 dias que nenhum widget da dona cita
 */
onRecordCreateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  const f = e.record.get("file");
  const bytes = f && f.size ? f.size : 0;
  const clip = (s, n) => String(s || "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, n);
  e.record.set("name", clip(e.record.getString("name"), 200));
  if (e.record.getString("storage") === "drive") {
    // Só a ficha: os bytes ficam no Drive da dona e não contam na cota do servidor.
    if (bytes) throw new BadRequestError("Um arquivo do Google Drive não leva os bytes para o servidor.");
    if (!e.record.getString("driveId")) throw new BadRequestError("Informe o arquivo do Google Drive.");
    if (e.record.getString("kind") !== "image") e.record.set("kind", "doc");
    e.next();
    return;
  }
  e.record.set("storage", "server");
  if (!bytes) throw new BadRequestError("Envie o arquivo.");
  const original = String((f && f.originalName) || "").toLowerCase();
  const ext = original.slice(original.lastIndexOf(".") + 1);
  const mime = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", pdf: "application/pdf" }[ext] || "";
  if (!mime) throw new BadRequestError("Tipo de arquivo não aceito. Envie uma imagem (PNG, JPEG, WebP, GIF) ou um PDF.");
  const doc = mime === "application/pdf";
  const max = doc ? m.settings(e.app).maxPdfMB * 1000000 : 15 * 1024 * 1024;
  if (bytes > max) throw new BadRequestError(doc ? "O PDF passa do limite de " + m.settings(e.app).maxPdfMB + " MB do servidor." : "A imagem passa de 15 MB.");
  e.record.set("size", bytes);
  e.record.set("mime", mime);
  e.record.set("kind", doc ? "doc" : "image");
  m.checkFile(e.app, e.record, bytes);
  e.next();
}, "files");

routerAdd("GET", "/api/mesa/usage", (e) => {
  const m = require(`${__hooks}/mesa.js`);
  const u = m.usage(e.app, e.auth.id, "");
  const cfg = m.settings(e.app);
  return e.json(200, { data: u.data, files: u.files, limit: cfg.maxDataMB * 1000000, pdfLimit: cfg.maxPdfMB * 1000000 });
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
