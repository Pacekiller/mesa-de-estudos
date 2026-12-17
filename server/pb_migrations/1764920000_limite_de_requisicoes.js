/// <reference path="../pb_data/types.d.ts" />

/**
 * P0 (LGPD/GDPR, segurança): limite de requisições por IP.
 *
 * Contra tentativa de senha em massa, cadastro automatizado e envio de e-mails em série.
 * Os limites valem por IP. Atrás de um proxy reverso (nginx, Caddy, Cloudflare), informe o
 * cabeçalho do IP real em Settings > Application > User IP proxy headers, senão todas as
 * pessoas parecem vir do mesmo IP. O superusuário ajusta tudo em Settings > Rate limiting.
 */
const RULES = [
  { label: "*:authWithPassword", audience: "", duration: 60, maxRequests: 10 },
  { label: "*:auth", audience: "", duration: 10, maxRequests: 5 },
  { label: "users:create", audience: "", duration: 600, maxRequests: 10 },
  { label: "*:requestVerification", audience: "", duration: 600, maxRequests: 5 },
  { label: "*:requestPasswordReset", audience: "", duration: 600, maxRequests: 5 },
  { label: "*:requestEmailChange", audience: "", duration: 600, maxRequests: 5 },
  { label: "*:requestOTP", audience: "", duration: 600, maxRequests: 5 },
  // pedido de amizade pelo e-mail: limita a descoberta de contas em série
  { label: "POST /api/mesa/friends", audience: "", duration: 600, maxRequests: 20 },
  { label: "POST /api/mesa/invites", audience: "", duration: 600, maxRequests: 30 },
  // padrões do PocketBase
  { label: "*:create", audience: "", duration: 5, maxRequests: 20 },
  { label: "/api/batch", audience: "", duration: 1, maxRequests: 3 },
  { label: "/api/", audience: "", duration: 10, maxRequests: 300 },
];

migrate((app) => {
  const s = app.settings();
  s.rateLimits.enabled = true;
  s.rateLimits.rules = RULES;
  app.save(s);
}, (app) => {
  const s = app.settings();
  s.rateLimits.enabled = false;
  app.save(s);
});
