/// <reference path="../pb_data/types.d.ts" />

/**
 * Cadastro de contas.
 * - A primeira conta do servidor vira Administrador, qualquer que seja o modo de cadastro.
 * - Depois disso vale a opção "signup" de mesa_settings: aberto, por convite ou fechado.
 * - Toda conta nova entra como Usuário; só um Administrador muda papéis.
 */
onRecordCreateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  let admins = 0;
  try {
    admins = e.app.countRecords("users", $dbx.hashExp({ role: "admin" }));
  } catch (_) {}
  if (admins === 0) {
    e.record.set("role", "admin");
    return e.next();
  }

  const mode = e.hasSuperuserAuth() ? "open" : m.settings(e.app).signup;
  if (mode === "closed") throw new ForbiddenError("O cadastro neste servidor está fechado.");
  let invite = null;
  if (mode === "invite") {
    const code = String(e.requestInfo().body.invite || "").trim();
    if (!code) throw new BadRequestError("Este servidor só aceita cadastro com convite.");
    try {
      invite = e.app.findFirstRecordByFilter("invites", "code = {:c} && usedBy = ''", { c: code });
    } catch (_) {
      throw new BadRequestError("Convite inválido ou já usado.");
    }
    const exp = invite.getString("expires");
    if (exp && new Date(exp.replace(" ", "T")).getTime() < Date.now()) throw new BadRequestError("Este convite expirou.");
  }

  e.record.set("role", "user");
  e.next();

  if (invite) {
    invite.set("usedBy", e.record.id);
    invite.set("usedAt", new DateTime());
    e.app.save(invite);
  }
}, "users");
