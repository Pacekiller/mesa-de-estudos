/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 5, fase 7: leitura em voz alta.
 *
 * A voz neural roda no dispositivo de cada pessoa, que copia o modelo uma vez. Desde a 0.6 o
 * modelo é o Phonon 40M (antes, Supertonic 3), entregue pela rota /api/mesa/voz do servidor
 * (ver voz.pb.js) ou por um espelho próprio (a pasta com phonon/ de scripts/baixar-voz.sh).
 *
 *   mesa_settings.ttsModelUrl   endereço do espelho (vazio = a rota do servidor)
 */
migrate((app) => {
  const s = app.findCollectionByNameOrId("mesa_settings");
  s.fields.add(new TextField({ name: "ttsModelUrl", max: 300, pattern: "^(https?://\\S+)?$" }));
  app.save(s);
}, (app) => {
  const s = app.findCollectionByNameOrId("mesa_settings");
  s.fields.removeByName("ttsModelUrl");
  app.save(s);
});
