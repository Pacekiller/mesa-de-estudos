/// <reference path="../pb_data/types.d.ts" />

/**
 * Exclusão da conta pela própria pessoa (LGPD art. 18, VI / GDPR art. 17).
 *
 *   POST /api/mesa/account/delete {password}   apaga a conta e tudo o que é dela
 *
 * Confirma a senha. O único Administrador não se exclui enquanto não houver outro
 * (o superusuário, no painel /_/, pode). As cópias de segurança diárias guardam as 7 últimas
 * versões do banco, então a conta some delas em até 7 dias.
 * A limpeza do que não sai em cascata (purgeAccount em mesa.js) roda em qualquer exclusão de
 * conta, inclusive pelo painel /_/.
 */
routerAdd("POST", "/api/mesa/account/delete", (e) => {
  const body = e.requestInfo().body || {};
  const user = e.app.findRecordById("users", e.auth.id);
  if (!user.validatePassword(String(body.password || ""))) throw new BadRequestError("Senha incorreta.");
  if (user.getString("role") === "admin") {
    const admins = e.app.countRecords("users", $dbx.hashExp({ role: "admin" }));
    if (admins <= 1) throw new BadRequestError("Você é o único Administrador. Promova outra conta a Administrador antes de excluir a sua.");
  }
  e.app.delete(user);
  return e.json(200, { deleted: true });
}, $apis.requireAuth());

onRecordDelete((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.purgeAccount(e.app, e.record.id);
  e.next();
  // Só o id (aleatório, sem nome nem e-mail), nos logs por 14 dias: se for preciso restaurar
  // uma cópia de segurança, a conta é excluída de novo (scripts/backup-cifrado.sh excluidas).
  e.app.logger().info("Conta excluída", "accountId", e.record.id);
}, "users");
