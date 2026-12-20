/// <reference path="../pb_data/types.d.ts" />

/**
 * P3 (LGPD/GDPR, item 19): licença da voz neural.
 *
 * Os modelos Phonon 40M são CC BY-NC 4.0 (uso não comercial). Com mesa_settings.commercial
 * ligado, o servidor não entrega a voz neural (voz.pb.js) e o app usa só as vozes locais do
 * sistema. Desligado por padrão: o servidor de estudos pessoal ou de grupo não é comercial.
 */
migrate((app) => {
  const s = app.findCollectionByNameOrId("mesa_settings");
  s.fields.add(new BoolField({ name: "commercial" }));
  app.save(s);
}, (app) => {
  const s = app.findCollectionByNameOrId("mesa_settings");
  s.fields.removeByName("commercial");
  app.save(s);
});
