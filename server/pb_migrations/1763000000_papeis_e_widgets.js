/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 1: papéis nas contas e a coleção de widgets.
 *
 * Papéis (campo `role` de users):
 *   reader    usa a mesa só no próprio dispositivo; o servidor recusa gravações
 *   user      guarda a própria mesa no servidor
 *   reviewer  como user; na etapa 2 avalia extensões
 *   admin     define o papel das outras contas
 *
 * Ninguém muda o próprio papel. Cada pessoa só enxerga e altera os próprios widgets.
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");

  users.fields.add(new SelectField({
    name: "role",
    values: ["reader", "user", "reviewer", "admin"],
    maxSelect: 1,
  }));

  const self = "id = @request.auth.id";
  const isAdmin = '@request.auth.role = "admin"';
  users.listRule = `${self} || ${isAdmin}`;
  users.viewRule = `${self} || ${isAdmin}`;
  // Cadastro aberto, sempre como "user" (o primeiro cadastro vira admin; ver pb_hooks).
  users.createRule = '@request.body.role:isset = false || @request.body.role = "user"';
  users.updateRule = `(${self} && @request.body.role:changed = false) || ${isAdmin}`;
  users.deleteRule = `${self} || ${isAdmin}`;
  app.save(users);

  const own = "owner = @request.auth.id";
  const canWrite = '@request.auth.id != "" && @request.auth.role != "reader"';
  const widgets = new Collection({
    type: "base",
    name: "widgets",
    listRule: own,
    viewRule: own,
    createRule: `${canWrite} && ${own}`,
    updateRule: `${canWrite} && ${own} && @request.body.owner:changed = false`,
    deleteRule: `${canWrite} && ${own}`,
    fields: [
      { type: "relation", name: "owner", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "type", required: true, max: 80 },
      { type: "text", name: "title", max: 200 },
      { type: "number", name: "x" },
      { type: "number", name: "y" },
      { type: "number", name: "w" },
      { type: "number", name: "h" },
      { type: "number", name: "z" },
      { type: "bool", name: "closed" },
      { type: "json", name: "data", maxSize: 1000000 },
      { type: "number", name: "clientUpdated" },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_widgets_owner ON widgets (owner)"],
  });
  app.save(widgets);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("widgets")); } catch (_) {}
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("role");
  users.listRule = "id = @request.auth.id";
  users.viewRule = "id = @request.auth.id";
  users.createRule = "";
  users.updateRule = "id = @request.auth.id";
  users.deleteRule = "id = @request.auth.id";
  app.save(users);
});
