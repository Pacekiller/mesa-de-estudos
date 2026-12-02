/// <reference path="../pb_data/types.d.ts" />

/**
 * 0.7.0 (M1): painéis globais.
 *
 *   widgets.global  o widget foi destacado da mesa e fica na camada global, por cima de
 *                   qualquer mesa (posição em data.globalAt). `desk` guarda a mesa de onde saiu.
 *                   A mesa compartilhada não leva os destacados.
 */
migrate((app) => {
  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.fields.add(new BoolField({ name: "global" }));
  app.save(widgets);
}, (app) => {
  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.fields.removeByName("global");
  app.save(widgets);
});
