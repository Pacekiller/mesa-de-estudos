/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 4, fase 3: imagens.
 *
 *   files   imagens coladas no Caderno ou no widget Imagem, guardadas à parte dos widgets.
 *           O widget guarda só a chave (key), única dentro da conta, como nos widgets.
 *           O arquivo é protegido: só a dona o baixa, com um token de acesso de curta duração.
 *           Não há alteração: uma imagem nova é sempre um registro novo.
 *           Os bytes entram na cota de dados da conta (ver pb_hooks/arquivos.pb.js).
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const own = "owner = @request.auth.id";
  const canWrite = '@request.auth.id != "" && @request.auth.role != "reader"';
  app.save(new Collection({
    type: "base",
    name: "files",
    listRule: own,
    viewRule: own,
    createRule: `${canWrite} && ${own}`,
    updateRule: null,
    deleteRule: `${canWrite} && ${own}`,
    fields: [
      { type: "relation", name: "owner", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "key", required: true, max: 40, pattern: "^[a-z0-9]{6,40}$" },
      {
        type: "file", name: "file", required: true, maxSelect: 1, maxSize: 15 * 1024 * 1024, protected: true,
        mimeTypes: ["image/png", "image/jpeg", "image/webp", "image/gif"],
        // versão de tela (até 1600 px de largura), usada para mostrar a imagem em outro dispositivo
        thumbs: ["1600x0"],
      },
      { type: "text", name: "mime", max: 40 },
      { type: "number", name: "size", onlyInt: true },
      { type: "number", name: "width", onlyInt: true },
      { type: "number", name: "height", onlyInt: true },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_files_owner_key ON files (owner, key)",
      "CREATE INDEX idx_files_owner ON files (owner)",
    ],
  }));
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("files")); } catch (_) {}
});
