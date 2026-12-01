/// <reference path="../pb_data/types.d.ts" />

/**
 * Gaveta de ideias e mapa global (etapa 4, fase 4) e bibliografia (etapa 5, fase 4): e-mail
 * confirmado (se exigido), limite de registros por conta, tag fixa protegida e tags e
 * ligações só com chaves válidas. Também as anotações dos PDFs (fase 5).
 */
onRecordCreateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  m.checkAccountRecord(e.app, e.record, true);
  e.next();
}, "ideas", "tags", "map_items", "map_links", "refs", "annots");

onRecordUpdateRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  m.checkAccountRecord(e.app, e.record, false);
  e.next();
}, "ideas", "tags", "map_items", "map_links", "refs", "annots");

onRecordDeleteRequest((e) => {
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  if (e.record.collection().name === "tags" && e.record.getBool("fixed")) throw new BadRequestError("Esta tag é fixa e não pode ser apagada.");
  e.next();
}, "ideas", "tags", "map_items", "map_links", "refs", "annots");
