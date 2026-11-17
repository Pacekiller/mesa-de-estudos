/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 3: administração do servidor.
 *
 *   mesa_settings  um único registro com as opções do servidor (só o Administrador altera)
 *   invites        convites de cadastro, gerados pelo Administrador
 *
 * Também liga o backup automático diário do PocketBase (03:00, mantendo os 7 últimos).
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const isAdmin = '@request.auth.role = "admin"';

  const settings = new Collection({
    type: "base",
    name: "mesa_settings",
    listRule: isAdmin,
    viewRule: isAdmin,
    createRule: null,
    updateRule: isAdmin,
    deleteRule: null,
    fields: [
      // open: qualquer pessoa se cadastra; invite: só com convite; closed: ninguém
      { type: "select", name: "signup", required: true, maxSelect: 1, values: ["open", "invite", "closed"] },
      // exige e-mail confirmado para gravar no servidor (precisa de SMTP configurado)
      { type: "bool", name: "requireVerified" },
      { type: "number", name: "maxWidgets", min: 1, max: 5000 },
      { type: "number", name: "maxDataMB", min: 1, max: 2000 },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
  });
  app.save(settings);
  const rec = new Record(settings);
  rec.set("id", "mesasettings000");
  rec.set("signup", "open");
  rec.set("requireVerified", false);
  rec.set("maxWidgets", 300);
  rec.set("maxDataMB", 50);
  app.save(rec);

  app.save(new Collection({
    type: "base",
    name: "invites",
    listRule: isAdmin,
    viewRule: isAdmin,
    createRule: null,
    updateRule: null,
    deleteRule: isAdmin,
    fields: [
      { type: "text", name: "code", required: true, max: 40 },
      { type: "text", name: "note", max: 120 },
      { type: "relation", name: "createdBy", collectionId: users.id, maxSelect: 1 },
      { type: "relation", name: "usedBy", collectionId: users.id, maxSelect: 1 },
      { type: "date", name: "usedAt" },
      { type: "date", name: "expires" },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_invites_code ON invites (code)"],
  }));

  const s = app.settings();
  if (!s.backups.cron) {
    s.backups.cron = "0 3 * * *";
    s.backups.cronMaxKeep = 7;
    app.save(s);
  }
}, (app) => {
  for (const name of ["invites", "mesa_settings"]) {
    try { app.delete(app.findCollectionByNameOrId(name)); } catch (_) {}
  }
});
