/// <reference path="../pb_data/types.d.ts" />

/**
 * A primeira conta criada no servidor vira Administrador; as seguintes entram como Usuário.
 * Depois disso, só um Administrador muda papéis (regra de atualização de `users`).
 */
onRecordCreateRequest((e) => {
  let admins = 0;
  try {
    admins = e.app.countRecords("users", $dbx.hashExp({ role: "admin" }));
  } catch (_) {}
  e.record.set("role", admins === 0 ? "admin" : "user");
  e.next();
}, "users");
