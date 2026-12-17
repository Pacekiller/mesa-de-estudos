/// <reference path="../pb_data/types.d.ts" />

/**
 * P2 (LGPD/GDPR): registros de acesso (logs) com menos dados e prazo curto.
 *
 *   maxDays 14     o PocketBase apaga sozinho os logs com mais de 14 dias
 *   logIP false    o IP de quem acessa não vai para os logs (nem remoteIP nem userIP)
 *
 * O limite de requisições continua por IP: ele conta em memória, a cada requisição, e não
 * lê os logs. O id da conta também não vai para os logs de requisição (logAuthId, desligado
 * por padrão no PocketBase); fica só o tipo de conta ("users"), método, endereço, status e
 * user agent. A exclusão de uma conta deixa uma linha com o id dela (pb_hooks/excluir.pb.js).
 */
migrate((app) => {
  const s = app.settings();
  s.logs.maxDays = 14;
  s.logs.logIP = false;
  app.save(s);
}, (app) => {
  const s = app.settings();
  s.logs.maxDays = 5;
  s.logs.logIP = true;
  app.save(s);
});
