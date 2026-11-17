/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 4, fase 4: menções entre widgets.
 *
 *   widgets.mentions  chaves dos widgets que este cita, recalculadas pelo app a cada gravação.
 *                     O servidor limpa a lista: tira chaves inválidas e repetidas, a do
 *                     próprio widget e as de widgets de extensões ainda não aprovadas; um
 *                     widget de extensão não aprovada não cita ninguém.
 *   widgets.gone      widget removido que ainda é citado: fica só o nome e as citações que
 *                     ele fazia, para mostrar "widget removido" e seguir a herança.
 *   widgets.heir      herdeiro de um widget removido: as citações passam a apontar para ele.
 */
migrate((app) => {
  const widgets = app.findCollectionByNameOrId("widgets");
  widgets.fields.add(new JSONField({ name: "mentions", maxSize: 20000 }));
  widgets.fields.add(new BoolField({ name: "gone" }));
  widgets.fields.add(new TextField({ name: "heir", max: 40, pattern: "^([a-z0-9]{6,40})?$" }));
  app.save(widgets);
}, (app) => {
  const widgets = app.findCollectionByNameOrId("widgets");
  for (const f of ["mentions", "gone", "heir"]) widgets.fields.removeByName(f);
  app.save(widgets);
});
