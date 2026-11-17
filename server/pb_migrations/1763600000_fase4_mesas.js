/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 4, fase 4: várias mesas e widgets permanentes.
 *
 *   desks              mesas da conta. Uma aberta por vez no app. A mesa principal tem a
 *                      chave fixa "principal" e não pode ser excluída.
 *   widgets.desk       chave da mesa do widget (para um permanente, a mesa de origem).
 *   widgets.permanent  o widget aparece em todas as mesas.
 *   widgets.hiddenIn   mesas onde um permanente foi fechado (lá ele só fica oculto).
 *   widgets.places     ajuste de posição e tamanho de um permanente em cada mesa que não é a
 *                      de origem: { "<mesa>": { x, y, w, h, z } }.
 *
 * Widgets existentes passam para a mesa principal.
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const own = "owner = @request.auth.id";
  const canWrite = '@request.auth.id != "" && @request.auth.role != "reader"';
  app.save(new Collection({
    type: "base",
    name: "desks",
    listRule: own,
    viewRule: own,
    createRule: `${canWrite} && ${own}`,
    updateRule: `${canWrite} && ${own} && @request.body.owner:changed = false && @request.body.key:changed = false`,
    deleteRule: `${canWrite} && ${own} && key != "principal"`,
    fields: [
      { type: "relation", name: "owner", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "key", required: true, max: 40, pattern: "^[a-z0-9]{6,40}$" },
      { type: "text", name: "name", required: true, max: 60 },
      { type: "number", name: "order" },
      { type: "number", name: "clientUpdated" },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_desks_owner_key ON desks (owner, key)",
      "CREATE INDEX idx_desks_owner ON desks (owner)",
    ],
  }));

  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.fields.add(new TextField({ name: "desk", max: 40, pattern: "^([a-z0-9]{6,40})?$" }));
  widgets.fields.add(new BoolField({ name: "permanent" }));
  widgets.fields.add(new JSONField({ name: "hiddenIn", maxSize: 4000 }));
  widgets.fields.add(new JSONField({ name: "places", maxSize: 20000 }));
  widgets.addIndex("idx_widgets_owner_desk", false, "owner, desk", "");
  app.save(widgets);
  app.db().newQuery("UPDATE widgets SET desk = 'principal' WHERE desk = '' OR desk IS NULL").execute();
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("desks")); } catch (_) {}
  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.removeIndex("idx_widgets_owner_desk");
  for (const f of ["desk", "permanent", "hiddenIn", "places"]) widgets.fields.removeByName(f);
  app.save(widgets);
});
