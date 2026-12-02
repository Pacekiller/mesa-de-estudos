/// <reference path="../pb_data/types.d.ts" />

/**
 * 0.7.0 (M4): voz só do corpo da página.
 *
 *   annots.kind  ganha "skip": a correção do que a leitura em voz alta pula numa página
 *                (data.read = itens de texto que voltam a ser lidos). Uma por página do PDF.
 */
migrate((app) => {
  const c = app.findCollectionByNameOrId("annots");
  c.fields.getByName("kind").values = ["highlight", "ink", "note", "skip"];
  app.save(c);
}, (app) => {
  app.db().newQuery("DELETE FROM annots WHERE kind = 'skip'").execute();
  const c = app.findCollectionByNameOrId("annots");
  c.fields.getByName("kind").values = ["highlight", "ink", "note"];
  app.save(c);
});
