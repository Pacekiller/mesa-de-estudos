/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 5, fase 4: bibliografia.
 *
 *   refs          referências da conta (não de uma mesa): qualquer widget Bibliografia, em
 *                 qualquer mesa, mostra a mesma biblioteca.
 *     citekey     chave de citação (BibTeX)
 *     type        tipo da entrada (article, book, inproceedings…)
 *     fields      campos BibTeX em texto Unicode: { author, title, year, journal, doi, … }
 *     file        chave do PDF na coleção files ("" = sem arquivo)
 *     lost        o PDF sumiu do Drive e a pessoa escolheu manter a referência sem arquivo
 *     tags        grupos (chaves de tags com scope "bib")
 *     comment     comentários livres
 *     addedAt     quando entrou na biblioteca
 *
 *   tags.scope    ganha "bib" (grupos da bibliografia)
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const own = "owner = @request.auth.id";
  const canWrite = '@request.auth.id != "" && @request.auth.role != "reader"';
  const KEY = "^[a-z0-9]{6,40}$";
  app.save(new Collection({
    type: "base",
    name: "refs",
    listRule: own,
    viewRule: own,
    createRule: `${canWrite} && ${own}`,
    updateRule: `${canWrite} && ${own} && @request.body.owner:changed = false && @request.body.key:changed = false`,
    deleteRule: `${canWrite} && ${own}`,
    fields: [
      { type: "relation", name: "owner", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "key", required: true, max: 40, pattern: KEY },
      { type: "text", name: "citekey", max: 120 },
      { type: "text", name: "type", max: 30 },
      { type: "json", name: "fields", maxSize: 40000 },
      { type: "text", name: "file", max: 40, pattern: "^([a-z0-9]{6,40})?$" },
      { type: "bool", name: "lost" },
      { type: "json", name: "tags", maxSize: 4000 },
      { type: "text", name: "comment", max: 8000 },
      { type: "number", name: "addedAt" },
      { type: "number", name: "clientUpdated" },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_refs_owner_key ON refs (owner, key)",
      "CREATE INDEX idx_refs_owner ON refs (owner)",
      "CREATE INDEX idx_refs_owner_file ON refs (owner, file)",
    ],
  }));

  const tags = app.findCollectionByNameOrId("tags");
  tags.fields.getByName("scope").values = ["gaveta", "mapa", "bib"];
  app.save(tags);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("refs")); } catch (_) {}
  const tags = app.findCollectionByNameOrId("tags");
  tags.fields.getByName("scope").values = ["gaveta", "mapa"];
  app.save(tags);
});
