/// <reference path="../pb_data/types.d.ts" />

/**
 * P1 (LGPD/GDPR): menos exposição de e-mails.
 *
 *   friendships  quem pediu não lista o próprio pedido pendente (a lista não revela se havia
 *                uma conta com o e-mail); quem recebe continua vendo e respondendo.
 *   users        emailVisibility desligado em todas as contas. O e-mail continua visível para
 *                a própria pessoa e para o superusuário; o Administrador vê os e-mails pela
 *                rota GET /api/mesa/accounts, e os amigos pela rota de amigos, como antes.
 */
const OLD = "from = @request.auth.id || to = @request.auth.id";
const NEW = 'to = @request.auth.id || (from = @request.auth.id && status = "accepted")';

migrate((app) => {
  const f = app.findCollectionByNameOrId("friendships");
  f.listRule = NEW;
  f.viewRule = NEW;
  app.save(f);
  app.db().newQuery("UPDATE users SET emailVisibility = FALSE").execute();
}, (app) => {
  const f = app.findCollectionByNameOrId("friendships");
  f.listRule = OLD;
  f.viewRule = OLD;
  app.save(f);
});
