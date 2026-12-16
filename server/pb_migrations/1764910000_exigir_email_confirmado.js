/// <reference path="../pb_data/types.d.ts" />

/**
 * P0 (LGPD/GDPR): e-mail confirmado por padrão.
 *
 * Só contas com e-mail confirmado gravam no servidor (o Administrador sempre grava). Assim
 * ninguém guarda dados em nome de um e-mail que não é seu. Precisa de envio de e-mails
 * (SMTP) configurado no painel /_/ (Settings > Mail settings) e da URL do app
 * (Settings > Application > Application URL), usada no link de confirmação.
 * O Administrador pode desligar a exigência em Conta > Administração.
 */
migrate((app) => {
  try {
    const rec = app.findRecordById("mesa_settings", "mesasettings000");
    rec.set("requireVerified", true);
    app.save(rec);
  } catch (_) {}
}, (app) => {
  try {
    const rec = app.findRecordById("mesa_settings", "mesasettings000");
    rec.set("requireVerified", false);
    app.save(rec);
  } catch (_) {}
});
