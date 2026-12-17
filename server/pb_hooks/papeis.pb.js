/// <reference path="../pb_data/types.d.ts" />

/**
 * Cadastro de contas.
 * - Nenhum cadastro pela API vira Administrador sozinho (nem o primeiro): o primeiro
 *   Administrador é criado por quem opera o servidor, com o comando
 *   `./server/pocketbase mesa-admin EMAIL` (ver comandos.pb.js) ou pelo painel /_/,
 *   autenticado como superusuário.
 * - Vale a opção "signup" de mesa_settings: aberto, por convite ou fechado.
 * - Toda conta nova entra como Usuário; só um Administrador (ou o superusuário) muda papéis.
 */
onRecordCreateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  // Superusuário (painel /_/): pode criar a conta já com o papel escolhido.
  if (e.hasSuperuserAuth()) {
    if (["reader", "user", "reviewer", "admin"].indexOf(e.record.getString("role")) < 0) e.record.set("role", "user");
    return e.next();
  }

  // Aceite da Política de Privacidade e dos Termos de Uso da versão em vigor (LGPD/GDPR).
  if (e.record.getString("termsVersion") !== m.LEGAL_VERSION) {
    throw new BadRequestError("Para criar a conta, aceite a Política de Privacidade e os Termos de Uso.");
  }
  e.record.set("termsAcceptedAt", new DateTime());

  const mode = m.settings(e.app).signup;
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
