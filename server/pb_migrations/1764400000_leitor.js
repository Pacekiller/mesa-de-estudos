/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 5, fase 5: leitor de PDF.
 *
 *   annots         anotações dos PDFs, guardadas à parte do arquivo (o PDF não muda; elas só
 *                  entram nele ao exportar). Sincronizadas como as outras listas da conta.
 *     doc          a que documento pertencem: a chave da referência (se o PDF é de uma
 *                  referência da bibliografia; assim elas voltam se o PDF for vinculado de
 *                  novo) ou a chave do arquivo (PDF solto num widget)
 *     page         página (1, 2, …)
 *     kind         highlight (destaque), ink (lápis ou caneta) ou note (nota)
 *     color        cor (#rrggbb)
 *     data         geometria, em frações da página: { rects: [[x,y,w,h]…] } para destaques,
 *                  { strokes: [[[x,y]…]…], size, pen } para desenhos, { x, y } para notas
 *     text         texto destacado, ou o texto da nota
 *
 *   refs.progress  progresso de leitura da referência: { page, total, at }
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const own = "owner = @request.auth.id";
  const canWrite = '@request.auth.id != "" && @request.auth.role != "reader"';
  const KEY = "^[a-z0-9]{6,40}$";
  app.save(new Collection({
    type: "base",
    name: "annots",
    listRule: own,
    viewRule: own,
    createRule: `${canWrite} && ${own}`,
    updateRule: `${canWrite} && ${own} && @request.body.owner:changed = false && @request.body.key:changed = false`,
    deleteRule: `${canWrite} && ${own}`,
    fields: [
      { type: "relation", name: "owner", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "key", required: true, max: 40, pattern: KEY },
      { type: "text", name: "doc", required: true, max: 40, pattern: KEY },
      { type: "number", name: "page", min: 1, onlyInt: true },
      { type: "select", name: "kind", required: true, maxSelect: 1, values: ["highlight", "ink", "note"] },
      { type: "text", name: "color", max: 9, pattern: "^(#[0-9a-fA-F]{3,8})?$" },
      { type: "json", name: "data", maxSize: 200000 },
      { type: "text", name: "text", max: 8000 },
      { type: "number", name: "createdAt" },
      { type: "number", name: "clientUpdated" },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_annots_owner_key ON annots (owner, key)",
      "CREATE INDEX idx_annots_owner_doc ON annots (owner, doc)",
    ],
  }));

  const refs = app.findCollectionByNameOrId("refs");
  refs.fields.add(new JSONField({ name: "progress", maxSize: 2000 }));
  app.save(refs);
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("annots")); } catch (_) {}
  const refs = app.findCollectionByNameOrId("refs");
  refs.fields.removeByName("progress");
  app.save(refs);
});
