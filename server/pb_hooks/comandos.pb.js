/// <reference path="../pb_data/types.d.ts" />

/**
 * Comandos de console da Mesa.
 *
 *   ./server/pocketbase mesa-admin EMAIL --dir server/pb_data --hooksDir server/pb_hooks
 *
 * Torna a conta EMAIL Administrador (e marca o e-mail como confirmado). Se a conta não
 * existir, ela é criada com a senha da variável de ambiente MESA_ADMIN_SENHA (mínimo de 8
 * caracteres), para a senha não ficar no histórico do terminal. É assim que se cria o
 * primeiro Administrador: o cadastro pela API nunca promove ninguém (ver papeis.pb.js).
 */
$app.rootCmd.addCommand(new Command({
  use: "mesa-admin EMAIL",
  short: "Torna uma conta Administrador da Mesa (cria a conta se não existir)",
  run: (cmd, args) => {
    const email = String((args && args[0]) || "").trim().toLowerCase();
    if (!email || email.indexOf("@") < 1) {
      console.error("Uso: pocketbase mesa-admin EMAIL   (conta nova: defina MESA_ADMIN_SENHA)");
      $os.exit(1);
    }
    let u = null;
    try { u = $app.findAuthRecordByEmail("users", email); } catch (_) {}
    const nova = !u;
    if (nova) {
      const senha = $os.getenv("MESA_ADMIN_SENHA");
      if (!senha || senha.length < 8) {
        console.error("Não há conta com " + email + ". Para criá-la, defina MESA_ADMIN_SENHA (mínimo de 8 caracteres).");
        $os.exit(1);
      }
      u = new Record($app.findCollectionByNameOrId("users"));
      u.setEmail(email);
      u.setPassword(senha);
      u.set("name", email.split("@")[0]);
      u.set("emailVisibility", false);
    }
    u.set("role", "admin");
    u.setVerified(true);
    $app.save(u);
    console.log((nova ? "Conta criada e promovida" : "Conta promovida") + " a Administrador: " + email);
  },
}));

/**
 * Resposta a incidente: derruba todas as sessões.
 *
 *   ./server/pocketbase mesa-revogar-sessoes [superusuarios] --dir server/pb_data --hooksDir server/pb_hooks
 *
 * Troca o segredo dos tokens de login da coleção users (e, com o argumento superusuarios, também o dos
 * superusuários) e os segredos dos links de confirmação, troca de e-mail e redefinição de
 * senha: todo token já emitido deixa de valer e todos entram de novo. Rode com o servidor
 * PARADO (ele guarda as coleções em memória) e suba-o em seguida. Ver docs/privacidade/incidentes.md.
 */
$app.rootCmd.addCommand(new Command({
  use: "mesa-revogar-sessoes [superusuarios]",
  short: "Invalida todos os tokens de login e links de e-mail já emitidos (incidente)",
  run: (cmd, args) => {
    const nomes = ["users"];
    if ((args || []).indexOf("superusuarios") >= 0) nomes.push("_superusers");
    for (const nome of nomes) {
      const c = $app.findCollectionByNameOrId(nome);
      for (const t of ["authToken", "passwordResetToken", "emailChangeToken", "verificationToken", "fileToken"]) {
        if (c[t]) c[t].secret = $security.randomString(50);
      }
      $app.save(c);
      console.log("Sessões e links revogados: " + nome);
    }
    console.log("Suba o servidor de novo. Todos precisam entrar outra vez.");
  },
}));
