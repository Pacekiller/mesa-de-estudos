/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 4, fase 1.
 *
 *   widgets.key    identificador do widget dentro da conta; único por conta (owner + key).
 *                  É o identificador que a mesa usa; o id do registro fica só no servidor.
 *   widgets.kept   o widget já tem versão salva: fechar só guarda, sem perguntar.
 *   users.prefs    preferências da conta (aparência da mesa, por enquanto).
 *
 * Widgets existentes: key = id do registro, kept = fechado.
 */
migrate((app) => {
  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.fields.add(new TextField({ name: "key", max: 40, pattern: "^[a-z0-9]{6,40}$" }));
  widgets.fields.add(new BoolField({ name: "kept" }));
  app.save(widgets);

  app.db().newQuery("UPDATE widgets SET key = id WHERE key = '' OR key IS NULL").execute();
  app.db().newQuery("UPDATE widgets SET kept = closed").execute();

  const w2 = app.findCollectionByNameOrId("widgets");
  w2.fields.getByName("key").required = true;
  w2.addIndex("idx_widgets_owner_key", true, "owner, key", "");
  w2.updateRule = w2.updateRule + " && @request.body.key:changed = false";
  app.save(w2);

  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new JSONField({ name: "prefs", maxSize: 20000 }));
  app.save(users);
}, (app) => {
  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.removeIndex("idx_widgets_owner_key");
  widgets.fields.removeByName("key");
  widgets.fields.removeByName("kept");
  widgets.updateRule = widgets.updateRule.replace(" && @request.body.key:changed = false", "");
  app.save(widgets);
  const users = app.findCollectionByNameOrId("users");
  users.fields.removeByName("prefs");
  app.save(users);
});
