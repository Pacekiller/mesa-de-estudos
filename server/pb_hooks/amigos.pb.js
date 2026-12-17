/// <reference path="../pb_data/types.d.ts" />

/**
 * Amigos e mesas compartilhadas em somente leitura (etapa 4, fase 5).
 *
 *   GET    /api/mesa/friends                    amizades e pedidos recebidos, com nome e e-mail
 *                                               (os pedidos enviados só aparecem quando aceitos)
 *   POST   /api/mesa/friends                    pede amizade pelo e-mail ({email}); resposta
 *                                               genérica; se a outra pessoa já tinha pedido,
 *                                               a amizade é aceita
 *   POST   /api/mesa/friends/{id}/accept        aceita um pedido recebido
 *   DELETE /api/collections/friendships/...     qualquer um dos dois desfaz; os
 *                                               compartilhamentos entre os dois são revogados
 *   POST   /api/mesa/shares                     compartilha uma mesa com um amigo
 *                                               ({desk, friend, days | until | permanent});
 *                                               se já existe, muda a validade
 *   GET    /api/mesa/shares                     os que fiz (mine) e os feitos comigo (withMe),
 *                                               com os nomes das mesas e das pessoas
 *   DELETE /api/collections/desk_shares/...     dona revoga ou amigo sai
 *   GET    /api/mesa/shared/{id}                a mesa compartilhada, para o amigo
 *   GET    /api/mesa/shared/{id}/file/{key}     uma imagem citada por um widget dessa mesa
 *   a cada 10 minutos                           os compartilhamentos vencidos saem
 *
 * Mudanças nos widgets e nas mesas avisam os amigos pelo tempo real (tópico "mesa_share").
 */
routerAdd("GET", "/api/mesa/friends", (e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  // Pedidos enviados e ainda não aceitos não aparecem para quem pediu: assim a lista não
  // revela se havia uma conta com o e-mail informado (ver POST abaixo).
  const rows = e.app.findRecordsByFilter("friendships", "to = {:a} || (from = {:a} && status = 'accepted')", "-created", 500, 0, { a: e.auth.id });
  const out = rows.map((r) => {
    const outgoing = r.getString("from") === e.auth.id;
    const other = outgoing ? r.getString("to") : r.getString("from");
    let u = null;
    try { u = e.app.findRecordById("users", other); } catch (_) {}
    return { id: r.id, status: r.getString("status"), outgoing: outgoing, user: other, name: u ? c.displayName(u) : "", email: u ? u.getString("email") : "" };
  });
  return e.json(200, out);
}, $apis.requireAuth());

/*
 * Pedido de amizade pelo e-mail. A resposta é a mesma ("sent") exista ou não uma conta com
 * o e-mail, e para um pedido repetido: ninguém descobre por aqui quem tem conta no servidor.
 * Só muda quando a outra pessoa já tinha pedido (a amizade é aceita na hora) ou quando os
 * dois já são amigos: nesses casos ela mesma já se revelou.
 */
routerAdd("POST", "/api/mesa/friends", (e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const email = String((e.requestInfo().body || {}).email || "").trim().toLowerCase();
  if (!email || email.indexOf("@") < 1) throw new BadRequestError("Informe o e-mail da conta da outra pessoa.");
  if (email === String(e.auth.getString("email")).toLowerCase()) throw new BadRequestError("Este é o e-mail da sua própria conta.");
  const sent = { status: "sent" };
  let u = null;
  try { u = e.app.findAuthRecordByEmail("users", email); } catch (_) {}
  if (!u) return e.json(200, sent);
  const f = c.friendship(e.app, e.auth.id, u.id);
  if (f) {
    if (f.getString("status") === "accepted") throw new BadRequestError("Vocês já são amigos.");
    if (f.getString("from") === e.auth.id) return e.json(200, sent);
    f.set("status", "accepted");
    e.app.save(f);
    return e.json(200, { id: f.id, status: "accepted" });
  }
  const r = new Record(e.app.findCollectionByNameOrId("friendships"));
  r.set("from", e.auth.id);
  r.set("to", u.id);
  r.set("status", "pending");
  e.app.save(r);
  return e.json(200, sent);
}, $apis.requireAuth());

routerAdd("POST", "/api/mesa/friends/{id}/accept", (e) => {
  let f;
  try { f = e.app.findRecordById("friendships", e.request.pathValue("id")); } catch (_) { throw new NotFoundError(); }
  if (f.getString("to") !== e.auth.id) throw new NotFoundError();
  if (f.getString("status") !== "pending") throw new BadRequestError("Este pedido já foi respondido.");
  f.set("status", "accepted");
  e.app.save(f);
  return e.json(200, { id: f.id, status: "accepted" });
}, $apis.requireAuth());

/* Desfazer a amizade revoga os compartilhamentos entre os dois, nos dois sentidos. */
onRecordDeleteRequest((e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const a = e.record.getString("from");
  const b = e.record.getString("to");
  e.next();
  const shares = e.app.findRecordsByFilter("desk_shares", "(owner = {:a} && friend = {:b}) || (owner = {:b} && friend = {:a})", "", 1000, 0, { a: a, b: b });
  c.dropShares(e.app, shares, "unfriended", e.auth ? e.auth.id : "");
}, "friendships");

routerAdd("POST", "/api/mesa/shares", (e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const m = require(`${__hooks}/mesa.js`);
  m.requireActive(e.app, e.auth);
  if (!m.canWrite(e.auth)) throw new ForbiddenError("Contas de leitura não compartilham mesas.");
  const body = e.requestInfo().body || {};
  const desk = String(body.desk || "");
  const friend = String(body.friend || "");
  if (!c.KEY.test(desk) || !c.deskRecord(e.app, e.auth.id, desk)) throw new NotFoundError("Mesa não encontrada.");
  if (!c.friends(e.app, e.auth.id, friend)) throw new BadRequestError("Só dá para compartilhar com amigos (pedido aceito).");
  let expires = "";
  if (!body.permanent) {
    let ms = 0;
    if (body.until) ms = Date.parse(String(body.until));
    else {
      const days = Math.round(Number(body.days));
      if (!(days >= 1 && days <= 3650)) throw new BadRequestError("Escolha a validade: dias, data ou permanente.");
      ms = Date.now() + days * 86400000;
    }
    if (!(ms > Date.now())) throw new BadRequestError("A validade precisa ser uma data futura.");
    expires = c.nowStr(ms);
  }
  let s = null;
  try { s = e.app.findFirstRecordByFilter("desk_shares", "owner = {:o} && friend = {:f} && desk = {:d}", { o: e.auth.id, f: friend, d: desk }); } catch (_) {}
  const event = s ? "extended" : "created";
  if (!s) {
    s = new Record(e.app.findCollectionByNameOrId("desk_shares"));
    s.set("owner", e.auth.id);
    s.set("friend", friend);
    s.set("desk", desk);
  }
  s.set("expires", expires);
  e.app.save(s);
  c.audit(e.app, s, event, e.auth.id);
  c.notify(e.app, friend, { share: s.id, kind: "changed" });
  return e.json(200, { id: s.id, desk: desk, friend: friend, expires: expires, event: event });
}, $apis.requireAuth());

routerAdd("GET", "/api/mesa/shares", (e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const me = e.auth.id;
  const rows = e.app.findRecordsByFilter("desk_shares", "owner = {:m} || friend = {:m}", "-created", 1000, 0, { m: me });
  const mine = [];
  const withMe = [];
  for (const s of rows) {
    if (c.expired(s)) continue;
    const o = s.getString("owner");
    const base = { id: s.id, desk: s.getString("desk"), expires: s.getString("expires") };
    if (o === me) mine.push(Object.assign(base, { friend: s.getString("friend"), friendName: c.userName(e.app, s.getString("friend")) }));
    else if (c.friends(e.app, o, me)) withMe.push(Object.assign(base, { deskName: c.deskName(e.app, o, s.getString("desk")), ownerName: c.userName(e.app, o) }));
  }
  return e.json(200, { mine: mine, withMe: withMe });
}, $apis.requireAuth());

/* Dona revoga, ou o amigo sai do compartilhamento. */
onRecordDeleteRequest((e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const s = e.record;
  const actor = e.auth ? e.auth.id : "";
  e.next();
  try { c.audit(e.app, s, actor === s.getString("owner") ? "revoked" : "left", actor); } catch (_) {}
  c.notify(e.app, s.getString("friend"), { share: s.id, kind: "revoked" });
}, "desk_shares");

routerAdd("GET", "/api/mesa/shared/{id}", (e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const s = c.activeShare(e.app, e.request.pathValue("id"), e.auth.id);
  const owner = s.getString("owner");
  e.response.header().set("Cache-Control", "no-store");
  return e.json(200, {
    share: { id: s.id, desk: s.getString("desk"), expires: s.getString("expires") },
    deskName: c.deskName(e.app, owner, s.getString("desk")),
    ownerName: c.userName(e.app, owner),
    widgets: c.sharedWidgets(e.app, s),
  });
}, $apis.requireAuth());

routerAdd("GET", "/api/mesa/shared/{id}/file/{key}", (e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const s = c.activeShare(e.app, e.request.pathValue("id"), e.auth.id);
  const key = e.request.pathValue("key");
  if (!c.KEY.test(key)) throw new NotFoundError();
  // Só imagens citadas por um widget que o amigo pode ver.
  const cited = c.sharedWidgets(e.app, s).some((w) => JSON.stringify(w.data).indexOf(key) >= 0);
  if (!cited) throw new NotFoundError();
  let f;
  try { f = e.app.findFirstRecordByFilter("files", "owner = {:o} && key = {:k}", { o: s.getString("owner"), k: key }); } catch (_) { throw new NotFoundError(); }
  const name = f.getString("file");
  const fsys = e.app.newFilesystem();
  try {
    const thumb = f.baseFilesPath() + "/thumbs_" + name + "/1600x0_" + name;
    const path = fsys.exists(thumb) ? thumb : f.baseFilesPath() + "/" + name;
    e.response.header().set("Cache-Control", "private, max-age=600");
    fsys.serve(e.response, e.request, path, name);
  } finally {
    fsys.close();
  }
}, $apis.requireAuth());

cronAdd("mesa_compartilhamentos_vencidos", "*/10 * * * *", () => {
  const c = require(`${__hooks}/compartilhar.js`);
  const n = c.expireShares($app);
  if (n) console.log("mesa: " + n + " compartilhamentos vencidos");
});

/* O Administrador roda a expiração na hora; `at` (ISO) simula outro momento, para testes. */
routerAdd("POST", "/api/mesa/shares/expire", (e) => {
  if (e.auth.getString("role") !== "admin") throw new ForbiddenError("Só o Administrador roda a expiração.");
  const c = require(`${__hooks}/compartilhar.js`);
  const at = Date.parse(String((e.requestInfo().body || {}).at || "")) || Date.now();
  return e.json(200, { expired: c.expireShares(e.app, at) });
}, $apis.requireAuth());

/* Mudanças que o amigo precisa ver ao vivo. */
onRecordAfterCreateSuccess((e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  c.pingDesks(e.app, e.record.getString("owner"), [e.record.getString("desk") || "principal"]);
  e.next();
}, "widgets");

onRecordAfterUpdateSuccess((e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const o = e.record.original();
  c.pingDesks(e.app, e.record.getString("owner"), [e.record.getString("desk") || "principal", o.getString("desk") || "principal"]);
  e.next();
}, "widgets");

onRecordAfterDeleteSuccess((e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  c.pingDesks(e.app, e.record.getString("owner"), [e.record.getString("desk") || "principal"]);
  e.next();
}, "widgets");

onRecordAfterUpdateSuccess((e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  c.pingDesks(e.app, e.record.getString("owner"), [e.record.getString("key")]);
  e.next();
}, "desks");

/* Mesa excluída: os compartilhamentos dela saem. */
onRecordAfterDeleteSuccess((e) => {
  const c = require(`${__hooks}/compartilhar.js`);
  const owner = e.record.getString("owner");
  const shares = e.app.findRecordsByFilter("desk_shares", "owner = {:o} && desk = {:d}", "", 500, 0, { o: owner, d: e.record.getString("key") });
  c.dropShares(e.app, shares, "revoked", owner);
  e.next();
}, "desks");
