/// <reference path="../pb_data/types.d.ts" />

/**
 * P1 (LGPD/GDPR): a própria pessoa troca o e-mail só pelo fluxo com confirmação
 * (requestEmailChange → link no endereço novo → senha), nunca gravando o campo direto.
 */
const OLD = "@request.body.termsAcceptedAt:changed = false)";
const NEW = "@request.body.termsAcceptedAt:changed = false && @request.body.email:changed = false && @request.body.verified:changed = false)";

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.updateRule = String(users.updateRule).replace(OLD, NEW);
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.updateRule = String(users.updateRule).replace(NEW, OLD);
  app.save(users);
});
