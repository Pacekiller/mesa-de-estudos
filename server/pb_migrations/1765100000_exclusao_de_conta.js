/// <reference path="../pb_data/types.d.ts" />

/**
 * P1 (LGPD/GDPR): exclusão de conta só pela rota POST /api/mesa/account/delete, que confirma a
 * senha e protege o único Administrador (pb_hooks/excluir.pb.js). A exclusão direta pela API
 * de coleções deixa de valer para contas comuns; o superusuário continua podendo pelo painel.
 */
const RULE = { label: "POST /api/mesa/account/delete", audience: "", duration: 600, maxRequests: 5 };

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  users.deleteRule = null;
  app.save(users);
  // a rota confirma a senha: limita tentativas, como no login
  const s = app.settings();
  const rules = (s.rateLimits.rules || []).filter((r) => r.label !== RULE.label);
  s.rateLimits.rules = [RULE].concat(rules);
  app.save(s);
}, (app) => {
  const users = app.findCollectionByNameOrId("users");
  users.deleteRule = 'id = @request.auth.id || @request.auth.role = "admin"';
  app.save(users);
});
