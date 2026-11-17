/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 4, fase 5: amigos e mesas compartilhadas em somente leitura.
 *
 *   friendships    pedido de amizade (from → to): pendente ou aceito. Criar e aceitar só pelas
 *                  rotas /api/mesa/friends; qualquer um dos dois desfaz (apagar).
 *   desk_shares    mesa (chave) da dona compartilhada com um amigo, com validade (vazia =
 *                  permanente). Criar só pela rota /api/mesa/shares; dona ou amigo apagam.
 *   share_audit    histórico: criado, prorrogado, revogado, saiu, amizade desfeita, expirou.
 *                  Só o servidor escreve.
 *
 * A leitura da mesa compartilhada não abre as regras de widgets, desks e files: passa pelas
 * rotas /api/mesa/shared/..., que conferem amizade, validade e o que pode aparecer.
 */
migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  const me = "@request.auth.id";
  const rel = (name) => ({ type: "relation", name, collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true });
  const dates = [
    { type: "autodate", name: "created", onCreate: true },
    { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
  ];

  app.save(new Collection({
    type: "base",
    name: "friendships",
    listRule: `from = ${me} || to = ${me}`,
    viewRule: `from = ${me} || to = ${me}`,
    createRule: null,
    updateRule: null,
    deleteRule: `from = ${me} || to = ${me}`,
    fields: [rel("from"), rel("to"), { type: "select", name: "status", required: true, maxSelect: 1, values: ["pending", "accepted"] }, ...dates],
    indexes: [
      "CREATE UNIQUE INDEX idx_friendships_pair ON friendships (`from`, `to`)",
      "CREATE INDEX idx_friendships_to ON friendships (`to`)",
    ],
  }));

  app.save(new Collection({
    type: "base",
    name: "desk_shares",
    listRule: `owner = ${me} || friend = ${me}`,
    viewRule: `owner = ${me} || friend = ${me}`,
    createRule: null,
    updateRule: null,
    deleteRule: `owner = ${me} || friend = ${me}`,
    fields: [
      rel("owner"),
      rel("friend"),
      { type: "text", name: "desk", required: true, max: 40, pattern: "^[a-z0-9]{6,40}$" },
      { type: "date", name: "expires" },
      ...dates,
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_desk_shares_trio ON desk_shares (owner, friend, desk)",
      "CREATE INDEX idx_desk_shares_friend ON desk_shares (friend)",
    ],
  }));

  app.save(new Collection({
    type: "base",
    name: "share_audit",
    listRule: `owner = ${me} || friend = ${me} || @request.auth.role = "admin"`,
    viewRule: `owner = ${me} || friend = ${me} || @request.auth.role = "admin"`,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "owner", max: 40 },
      { type: "text", name: "friend", max: 40 },
      { type: "text", name: "ownerName", max: 120 },
      { type: "text", name: "friendName", max: 120 },
      { type: "text", name: "desk", max: 40 },
      { type: "text", name: "deskName", max: 60 },
      { type: "select", name: "event", required: true, maxSelect: 1, values: ["created", "extended", "revoked", "left", "unfriended", "expired"] },
      { type: "text", name: "actor", max: 40 },
      { type: "text", name: "expires", max: 40 },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_share_audit_owner ON share_audit (owner)", "CREATE INDEX idx_share_audit_friend ON share_audit (friend)"],
  }));
}, (app) => {
  for (const n of ["share_audit", "desk_shares", "friendships"]) {
    try { app.delete(app.findCollectionByNameOrId(n)); } catch (_) {}
  }
});
