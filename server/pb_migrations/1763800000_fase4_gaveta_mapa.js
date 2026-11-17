/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 4, fase 4: Gaveta de ideias e mapa mental global. Tudo é da conta (não de uma mesa).
 *
 *   ideas       ideias da Gaveta: texto (com menções), tags e a mesa onde nasceram
 *               (mostrada como tag fixa).
 *   tags        tags da Gaveta (scope "gaveta") ou do mapa global (scope "mapa"); as do mapa
 *               podem ser agrupadas (groupName). "fixed": não pode ser apagada à mão.
 *   map_items   itens do mapa global: cada um aponta para um widget (pela chave), com
 *               posição e tags.
 *   map_links   ligações feitas à mão entre itens do mapa. As que vêm das menções entre
 *               widgets são calculadas pelo app e não ficam aqui.
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const own = "owner = @request.auth.id";
  const canWrite = '@request.auth.id != "" && @request.auth.role != "reader"';
  const KEY = "^[a-z0-9]{6,40}$";
  const base = (name, fields, extraIdx) => new Collection({
    type: "base",
    name,
    listRule: own,
    viewRule: own,
    createRule: `${canWrite} && ${own}`,
    updateRule: `${canWrite} && ${own} && @request.body.owner:changed = false && @request.body.key:changed = false`,
    deleteRule: `${canWrite} && ${own}`,
    fields: [
      { type: "relation", name: "owner", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "key", required: true, max: 40, pattern: KEY },
      ...fields,
      { type: "number", name: "clientUpdated" },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: [
      `CREATE UNIQUE INDEX idx_${name}_owner_key ON ${name} (owner, key)`,
      `CREATE INDEX idx_${name}_owner ON ${name} (owner)`,
      ...(extraIdx || []),
    ],
  });

  app.save(base("ideas", [
    { type: "text", name: "text", max: 4000 },
    { type: "json", name: "tags", maxSize: 4000 },
    { type: "text", name: "desk", max: 40, pattern: "^([a-z0-9]{6,40})?$" },
    { type: "text", name: "deskName", max: 60 },
    { type: "number", name: "createdAt" },
  ]));
  app.save(base("tags", [
    { type: "text", name: "name", required: true, max: 40 },
    { type: "select", name: "scope", required: true, maxSelect: 1, values: ["gaveta", "mapa"] },
    { type: "text", name: "groupName", max: 40 },
    { type: "text", name: "color", max: 9, pattern: "^(#[0-9a-fA-F]{3,8})?$" },
    { type: "bool", name: "fixed" },
  ]));
  app.save(base("map_items", [
    { type: "text", name: "widget", required: true, max: 40, pattern: KEY },
    { type: "number", name: "x" },
    { type: "number", name: "y" },
    { type: "json", name: "tags", maxSize: 4000 },
  ]));
  app.save(base("map_links", [
    { type: "text", name: "a", required: true, max: 40, pattern: KEY },
    { type: "text", name: "b", required: true, max: 40, pattern: KEY },
  ]));
}, (app) => {
  for (const n of ["map_links", "map_items", "tags", "ideas"]) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {}
  }
});
