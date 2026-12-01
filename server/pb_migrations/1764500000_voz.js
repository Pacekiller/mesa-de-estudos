/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 5, fase 7: leitura em voz alta.
 *
 * A voz neural (Supertonic 3) roda no dispositivo de cada pessoa; o modelo (~400 MB) é baixado
 * uma vez por dispositivo, do arquivo no Hugging Face. O Administrador pode apontar um espelho
 * próprio (mesma estrutura de pastas: onnx/… e voice_styles/…; ver scripts/baixar-voz.sh).
 *
 *   mesa_settings.ttsModelUrl   endereço do espelho (vazio = Hugging Face)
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
