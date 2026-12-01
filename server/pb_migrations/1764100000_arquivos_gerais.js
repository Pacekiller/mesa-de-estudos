/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 5, fase 2: arquivos em geral.
 *
 * A coleção files, que só guardava imagens, passa a guardar também documentos (PDF) e a
 * dizer onde cada arquivo está:
 *
 *   files.kind       "image" ou "doc" (registros antigos: imagem)
 *   files.name       nome mostrado e usado no download (o PocketBase acrescenta um sufixo
 *                    aleatório ao arquivo que guarda, então o nome real vem daqui)
 *   files.storage    "server" (os bytes estão no PocketBase) ou "drive" (os bytes estão no
 *                    Google Drive da dona; aqui fica só a ficha). Vazio = server.
 *   files.driveId    id do arquivo no Drive (storage = drive)
 *   files.driveLink  link para abrir o arquivo no Drive (storage = drive)
 *   files.md5        assinatura do conteúdo, para conferir uma cópia baixada
 *   files.file       deixa de ser obrigatório (um registro do Drive não tem bytes aqui)
 *                    e aceita PDF. O limite de cada tipo é conferido em pb_hooks/arquivos.pb.js.
 *
 *   mesa_settings.maxPdfMB  tamanho máximo de um PDF guardado no servidor (padrão 30 MB)
 */
migrate((app) => {
  const files = app.findCollectionByNameOrId("files");
  const f = files.fields.getByName("file");
  f.required = false;
  f.maxSize = 200 * 1024 * 1024;
  f.mimeTypes = ["image/png", "image/jpeg", "image/webp", "image/gif", "application/pdf"];
  files.fields.add(new TextField({ name: "kind", max: 10, pattern: "^(image|doc)?$" }));
  files.fields.add(new TextField({ name: "name", max: 200 }));
  files.fields.add(new TextField({ name: "storage", max: 10, pattern: "^(server|drive)?$" }));
  files.fields.add(new TextField({ name: "driveId", max: 200 }));
  files.fields.add(new TextField({ name: "driveLink", max: 500 }));
  files.fields.add(new TextField({ name: "md5", max: 64 }));
  app.save(files);
  app.db().newQuery("UPDATE files SET kind = 'image' WHERE kind = '' OR kind IS NULL").execute();
  app.db().newQuery("UPDATE files SET storage = 'server' WHERE storage = '' OR storage IS NULL").execute();

  const settings = app.findCollectionByNameOrId("mesa_settings");
  settings.fields.add(new NumberField({ name: "maxPdfMB", min: 1, max: 200 }));
  app.save(settings);
  try {
    const rec = app.findRecordById("mesa_settings", "mesasettings000");
    if (!rec.getInt("maxPdfMB")) {
      rec.set("maxPdfMB", 30);
      app.save(rec);
    }
  } catch (_) {}
}, (app) => {
  const files = app.findCollectionByNameOrId("files");
  for (const n of ["kind", "name", "storage", "driveId", "driveLink", "md5"]) files.fields.removeByName(n);
  const f = files.fields.getByName("file");
  f.required = true;
  f.maxSize = 15 * 1024 * 1024;
  f.mimeTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  app.save(files);
  const settings = app.findCollectionByNameOrId("mesa_settings");
  settings.fields.removeByName("maxPdfMB");
  app.save(settings);
});
