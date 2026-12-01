/// <reference path="../pb_data/types.d.ts" />

/**
 * Etapa 5, fase 3: conexão com o Google (Drive e Agenda).
 *
 * O Administrador informa uma vez as credenciais do projeto no Google Cloud. Nenhuma delas é
 * segredo de verdade: o id de cliente e a chave de API vão para o navegador de qualquer jeito,
 * e o Google trata o "segredo" de cliente de app instalado como público. Mesmo assim, só contas
 * autenticadas os recebem (GET /api/mesa/google).
 *
 * A autorização de cada usuário NUNCA passa por aqui: no app instalado ela fica no cofre de
 * senhas do sistema; na web, só na memória da página.
 *
 *   mesa_settings.googleWebClientId      id de cliente OAuth "Aplicativo da Web"
 *   mesa_settings.googleDesktopClientId  id de cliente OAuth "App para computador"
 *   mesa_settings.googleDesktopSecret    segredo desse cliente (exigido pelo Google, não é sigiloso)
 *   mesa_settings.googleApiKey           chave de API (Google Picker)
 *   mesa_settings.googleAppId            número do projeto (Google Picker)
 */
migrate((app) => {
  const s = app.findCollectionByNameOrId("mesa_settings");
  s.fields.add(new TextField({ name: "googleWebClientId", max: 200 }));
  s.fields.add(new TextField({ name: "googleDesktopClientId", max: 200 }));
  s.fields.add(new TextField({ name: "googleDesktopSecret", max: 100 }));
  s.fields.add(new TextField({ name: "googleApiKey", max: 100 }));
  s.fields.add(new TextField({ name: "googleAppId", max: 30, pattern: "^[0-9]*$" }));
  app.save(s);
}, (app) => {
  const s = app.findCollectionByNameOrId("mesa_settings");
  for (const n of ["googleWebClientId", "googleDesktopClientId", "googleDesktopSecret", "googleApiKey", "googleAppId"]) s.fields.removeByName(n);
  app.save(s);
});
