/// <reference path="../pb_data/types.d.ts" />

/**
 * Mesas (etapa 4, fase 4): e-mail confirmado (se exigido), limite de mesas por conta e a
 * mesa principal, que tem a chave fixa "principal" (a regra de exclusão a protege).
 */
onRecordCreateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  const n = e.app.countRecords("desks", $dbx.hashExp({ owner: e.record.getString("owner") }));
  if (n >= m.LIMITS.desks) throw new BadRequestError("Limite de " + m.LIMITS.desks + " mesas por conta atingido.");
  e.next();
}, "desks");

onRecordUpdateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  e.next();
}, "desks");

onRecordDeleteRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  e.next();
}, "desks");
