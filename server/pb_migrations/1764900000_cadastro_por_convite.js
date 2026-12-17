/// <reference path="../pb_data/types.d.ts" />

/**
 * P0 (LGPD/GDPR): cadastro por convite por padrão.
 *
 * Um servidor publicado na web não fica mais aberto a qualquer cadastro: o modo padrão
 * passa a ser "invite". O Administrador pode abrir o cadastro depois (Conta > Administração).
 * Servidores que estavam em "open" passam para "invite"; "closed" continua fechado.
 */
migrate((app) => {
  try {
    const rec = app.findRecordById("mesa_settings", "mesasettings000");
    if (rec.getString("signup") === "open" || !rec.getString("signup")) {
      rec.set("signup", "invite");
      app.save(rec);
    }
  } catch (_) {}
}, (app) => {
  try {
    const rec = app.findRecordById("mesa_settings", "mesasettings000");
    if (rec.getString("signup") === "invite") {
      rec.set("signup", "open");
      app.save(rec);
    }
  } catch (_) {}
});
