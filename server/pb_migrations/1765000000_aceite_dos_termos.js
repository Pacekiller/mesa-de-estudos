/// <reference path="../pb_data/types.d.ts" />

/**
 * P1 (LGPD/GDPR): aceite da Política de Privacidade e dos Termos de Uso.
 *
 *   users.termsVersion     versão aceita (LEGAL_VERSION de mesa.js e de src/lib/legal/versao.ts)
 *   users.termsAcceptedAt  quando foi aceita
 *
 * O cadastro sem aceite da versão atual é recusado (papeis.pb.js); um novo aceite passa pela
 * rota POST /api/mesa/terms/accept. A própria pessoa não grava esses campos direto.
 * Contas que já existiam ficam sem aceite e o app pede no próximo login.
 */
const OLD_SELF = "(id = @request.auth.id && @request.body.role:changed = false)";
const NEW_SELF = "(id = @request.auth.id && @request.body.role:changed = false && @request.body.termsVersion:changed = false && @request.body.termsAcceptedAt:changed = false)";

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.fields.add(new TextField({ name: "termsVersion", max: 40 }));
  users.fields.add(new DateField({ name: "termsAcceptedAt" }));
  users.updateRule = String(users.updateRule).replace(OLD_SELF, NEW_SELF);
  app.save(users);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.updateRule = String(users.updateRule).replace(NEW_SELF, OLD_SELF);
  users.fields.removeByName("termsVersion");
  users.fields.removeByName("termsAcceptedAt");
  app.save(users);
});
