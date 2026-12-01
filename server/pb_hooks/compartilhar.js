/// <reference path="../pb_data/types.d.ts" />

/**
 * Funções do compartilhamento de mesas (carregadas com require dentro de cada handler).
 *
 * Um compartilhamento vale quando: o pedido de leitura vem do amigo indicado nele, a validade
 * não venceu e a amizade continua aceita. Qualquer outra situação responde 404, sem dizer se
 * a mesa existe.
 */
const nowStr = (ms) => new Date(ms ?? Date.now()).toISOString().replace("T", " ");
const KEY = /^[a-z0-9]{6,40}$/;

function displayName(u) {
  return u.getString("name") || u.getString("email").split("@")[0];
}

function userName(app, id) {
  try { return displayName(app.findRecordById("users", id)); } catch (_) { return ""; }
}

/** Amizade (aceita ou pendente) entre duas contas, ou null. */
function friendship(app, a, b) {
  try {
    return app.findFirstRecordByFilter("friendships", "(from = {:a} && to = {:b}) || (from = {:b} && to = {:a})", { a: a, b: b });
  } catch (_) {
    return null;
  }
}

const friends = (app, a, b) => {
  const f = friendship(app, a, b);
  return !!f && f.getString("status") === "accepted";
};

function expired(share, atMs) {
  const x = share.getString("expires");
  return !!x && x <= nowStr(atMs);
}

/** O compartilhamento, se está valendo para quem pede; senão, 404. */
function activeShare(app, id, authId) {
  let s;
  try { s = app.findRecordById("desk_shares", id); } catch (_) { throw new NotFoundError(); }
  if (s.getString("friend") !== authId || expired(s) || !friends(app, s.getString("owner"), authId)) throw new NotFoundError();
  return s;
}

function deskRecord(app, owner, key) {
  try { return app.findFirstRecordByFilter("desks", "owner = {:o} && key = {:k}", { o: owner, k: key }); } catch (_) { return null; }
}

function deskName(app, owner, key) {
  const d = deskRecord(app, owner, key);
  return d ? d.getString("name") : key === "principal" ? "Principal" : "Mesa";
}

function audit(app, share, event, actor) {
  const rec = new Record(app.findCollectionByNameOrId("share_audit"));
  const o = share.getString("owner");
  const f = share.getString("friend");
  const d = share.getString("desk");
  rec.set("owner", o);
  rec.set("friend", f);
  rec.set("ownerName", userName(app, o));
  rec.set("friendName", userName(app, f));
  rec.set("desk", d);
  rec.set("deskName", deskName(app, o, d));
  rec.set("event", event);
  rec.set("actor", actor || "");
  rec.set("expires", share.getString("expires"));
  app.save(rec);
}

/** Aviso pelo tempo real só para as conexões do amigo que assinaram "mesa_share". */
function notify(app, friendId, payload) {
  const msg = new SubscriptionMessage({ name: "mesa_share", data: JSON.stringify(payload) });
  const clients = app.subscriptionsBroker().clients();
  for (const id in clients) {
    const c = clients[id];
    if (!c.hasSubscription("mesa_share")) continue;
    const a = c.get("auth");
    if (a && a.id === friendId) {
      try { c.send(msg); } catch (_) {}
    }
  }
}

/** Algo mudou nas mesas `keys` da dona: avisa os amigos com quem elas estão compartilhadas. */
function pingDesks(app, owner, keys) {
  const ks = keys.filter(Boolean);
  if (!ks.length) return;
  let shares = [];
  try { shares = app.findRecordsByFilter("desk_shares", "owner = {:o}", "", 500, 0, { o: owner }); } catch (_) { return; }
  for (const s of shares) if (ks.indexOf(s.getString("desk")) >= 0) notify(app, s.getString("friend"), { share: s.id, kind: "changed" });
}

const json = (r, f, d) => {
  try { const v = JSON.parse(r.getString(f) || ""); return v == null ? d : v; } catch (_) { return d; }
};

/**
 * Widgets da mesa compartilhada que o amigo pode ver: os abertos da própria mesa (inclusive
 * os permanentes criados nela, se não estão ocultos nela). Ficam de fora os salvos, os
 * permanentes de outras mesas e as extensões não aprovadas. Removidos ainda citados vêm só
 * com o nome, para a menção mostrar "widget removido".
 */
function sharedWidgets(app, share) {
  const owner = share.getString("owner");
  const desk = share.getString("desk");
  const filter = desk === "principal" ? "owner = {:o} && (desk = {:d} || desk = '')" : "owner = {:o} && desk = {:d}";
  const rows = app.findRecordsByFilter("widgets", filter, "", 2000, 0, { o: owner, d: desk });
  const extOk = {};
  const out = [];
  for (const w of rows) {
    const gone = w.getBool("gone");
    if (w.getBool("closed") && !gone) continue;
    const type = w.getString("type");
    if (type.indexOf("ext:") === 0) {
      if (!(type in extOk)) {
        let ok = false;
        try {
          const x = app.findRecordById("extensions", type.slice(4));
          ok = x.getString("status") === "approved" && !x.getBool("removed");
        } catch (_) {}
        extOk[type] = ok;
      }
      if (!extOk[type]) continue;
    }
    const hidden = json(w, "hiddenIn", []);
    if (w.getBool("permanent") && Array.isArray(hidden) && hidden.indexOf(desk) >= 0) continue;
    out.push({
      id: w.getString("key"),
      type: type,
      title: w.getString("title"),
      x: w.getFloat("x"), y: w.getFloat("y"), w: w.getFloat("w"), h: w.getFloat("h"), z: w.getFloat("z"),
      gone: gone,
      heir: w.getString("heir"),
      mentions: gone ? [] : json(w, "mentions", []),
      data: gone ? {} : json(w, "data", {}),
      updated: w.getInt("clientUpdated"),
    });
  }
  // Calendário: o que liga a Google Agenda (agendas e eventos ocultos) é de quem compartilhou.
  for (const w of out) if (w.type === "calendar" && w.data && w.data.google) { w.data = Object.assign({}, w.data); delete w.data.google; }
  // Bibliografia: a biblioteca é da conta, não do widget. Vão as fichas (sem os arquivos:
  // os PDFs ficam na conta ou no Google Drive de quem compartilhou).
  if (out.some((w) => w.type === "bib" && !w.gone)) {
    const refs = app.findRecordsByFilter("refs", "owner = {:o}", "-addedAt", 5000, 0, { o: owner }).map((r) => ({
      id: r.getString("key"),
      citekey: r.getString("citekey"),
      type: r.getString("type"),
      fields: json(r, "fields", {}),
      tags: json(r, "tags", []),
      hasFile: !!r.getString("file"),
      comment: r.getString("comment"),
      addedAt: r.getInt("addedAt"),
    }));
    const groups = app.findRecordsByFilter("tags", "owner = {:o} && scope = 'bib'", "name", 300, 0, { o: owner }).map((t) => ({ id: t.getString("key"), name: t.getString("name") }));
    for (const w of out) if (w.type === "bib" && !w.gone) w.data = Object.assign({}, w.data, { shared: { refs: refs, groups: groups } });
  }
  return out;
}

/** Apaga os compartilhamentos de uma lista, com auditoria e aviso ao amigo. */
function dropShares(app, shares, event, actor) {
  for (const s of shares) {
    try { audit(app, s, event, actor); } catch (_) {}
    try { app.delete(s); } catch (_) {}
    notify(app, s.getString("friend"), { share: s.id, kind: "revoked" });
  }
}

/** Compartilhamentos vencidos até `atMs` saem (a leitura já os recusava). */
function expireShares(app, atMs) {
  const list = app.findRecordsByFilter("desk_shares", "expires != '' && expires <= {:at}", "", 1000, 0, { at: nowStr(atMs) });
  dropShares(app, list, "expired", "");
  return list.length;
}

module.exports = { KEY, nowStr, displayName, userName, friendship, friends, expired, activeShare, deskRecord, deskName, audit, notify, pingDesks, sharedWidgets, dropShares, expireShares };
