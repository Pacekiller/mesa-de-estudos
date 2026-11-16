/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 2: extensões.
 *
 *   extensions  arquivo enviado pelo dono, situação da avaliação e do compartilhamento
 *   installs    cópia que cada pessoa instalou do catálogo (continua valendo após a retirada)
 *   ext_audit   histórico: quem enviou, quando, compartilhamento, retirada, decisões
 *
 * Nenhuma dessas coleções aceita escrita direta pela API: toda alteração passa pelas rotas
 * /api/mesa/ext (pb_hooks/extensoes.pb.js), que conferem papel, dono, licença e registram
 * a auditoria. Só a desinstalação é uma exclusão direta do próprio registro.
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const logged = '@request.auth.id != ""';
  const staff = '(@request.auth.role = "reviewer" || @request.auth.role = "admin")';
  const inCatalog = '(status = "approved" && public = true && withdrawn = "" && removed = false)';
  const dates = [
    { type: "autodate", name: "created", onCreate: true },
    { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
  ];
  const meta = [
    { type: "text", name: "name", required: true, max: 40 },
    { type: "text", name: "version", max: 20 },
    { type: "text", name: "description", max: 200 },
    { type: "number", name: "sizeW" },
    { type: "number", name: "sizeH" },
    { type: "text", name: "code", max: 200000 },
    { type: "text", name: "hash", max: 80 },
    { type: "text", name: "licenseName", max: 80 },
    { type: "text", name: "licenseText", max: 30000 },
  ];

  const visible = `${logged} && (owner = @request.auth.id || ${inCatalog} || ${staff})`;
  app.save(new Collection({
    type: "base",
    name: "extensions",
    listRule: visible,
    viewRule: visible,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "relation", name: "owner", collectionId: users.id, required: true, maxSelect: 1 },
      ...meta,
      { type: "bool", name: "share" },
      { type: "select", name: "status", required: true, maxSelect: 1, values: ["pending", "approved", "rejected"] },
      { type: "bool", name: "public" },
      { type: "date", name: "withdrawn" },
      { type: "bool", name: "removed" },
      { type: "json", name: "warnings", maxSize: 4000 },
      ...dates,
    ],
    indexes: [
      "CREATE INDEX idx_extensions_owner ON extensions (owner)",
      "CREATE INDEX idx_extensions_status ON extensions (status, public)",
    ],
  }));

  app.save(new Collection({
    type: "base",
    name: "installs",
    listRule: "user = @request.auth.id",
    viewRule: "user = @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: "user = @request.auth.id",
    fields: [
      { type: "relation", name: "user", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "ext", required: true, max: 15 },
      ...meta,
      ...dates,
    ],
    indexes: ["CREATE UNIQUE INDEX idx_installs_user_ext ON installs (user, ext)"],
  }));

  app.save(new Collection({
    type: "base",
    name: "ext_audit",
    listRule: 'owner = @request.auth.id || @request.auth.role = "admin"',
    viewRule: 'owner = @request.auth.id || @request.auth.role = "admin"',
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "ext", required: true, max: 15 },
      { type: "text", name: "extName", max: 40 },
      { type: "relation", name: "owner", collectionId: users.id, maxSelect: 1 },
      { type: "relation", name: "actor", collectionId: users.id, maxSelect: 1 },
      { type: "text", name: "actorName", max: 120 },
      { type: "select", name: "event", required: true, maxSelect: 1, values: [
        "upload", "share_later", "cancel_share", "withdraw", "reshare", "removed",
        "approved", "approved_public", "rejected", "admin_withdraw", "forced_close",
      ] },
      { type: "json", name: "detail", maxSize: 2000 },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_ext_audit_ext ON ext_audit (ext, created)"],
  }));
}, (app) => {
  for (const name of ["ext_audit", "installs", "extensions"]) {
    try { app.delete(app.findCollectionByNameOrId(name)); } catch (_) {}
  }
});
