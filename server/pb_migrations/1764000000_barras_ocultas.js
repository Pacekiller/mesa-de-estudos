/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 5, fase 1: barra de ferramentas ocultável.
 *
 *   widgets.toolsHidden  a barra de ferramentas do widget está escondida (o cabeçalho fica
 *                        sempre visível). Registros existentes ficam com a barra visível.
 */
migrate((app) => {
  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.fields.add(new BoolField({ name: "toolsHidden" }));
  app.save(widgets);
}, (app) => {
  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.fields.removeByName("toolsHidden");
  app.save(widgets);
});
