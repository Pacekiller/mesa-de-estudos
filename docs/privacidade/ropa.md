# Registro das operações de tratamento (ROPA)

LGPD art. 37 e GDPR art. 30. Documento interno de quem opera o servidor da Mesa de Estudos.
Mantenha-o atualizado quando o app ou a hospedagem mudarem, e revise-o pelo menos uma vez por
ano. Os trechos entre colchetes só quem opera o servidor sabe; preencha antes de abrir ao
público. Agentes de pequeno porte podem usar o modelo simplificado da ANPD (Resolução CD/ANPD
nº 2/2022, art. 9º), e esta tabela já cobre o que ele pede.

- **Controlador:** André Luiz Iurko, pessoa física, admin-mesa@pacekiller.com (opcional: [CPF OU CNPJ], [ENDEREÇO])
- **Encarregado (DPO):** não há encarregado nomeado, por se tratar de agente de tratamento de
  pequeno porte (Resolução CD/ANPD nº 2/2022). Canal dos titulares: privacidade@pacekiller.com
- **Representante na UE (GDPR art. 27), se houver titulares na UE:** não há
  representante nomeado. Se houver titulares na UE, confirme se cabe a exceção do art. 27(2)
  (tratamento ocasional e de baixo risco)
- **Última revisão:** [DATA] por [NOME]

Titulares, em todas as linhas salvo indicação: pessoas com conta no servidor (estudantes,
professores e demais usuários). Nenhum tratamento usa dados sensíveis de propósito nem faz
decisão automatizada ou perfilamento.

Siglas da base legal: **contrato** = LGPD art. 7º, V / GDPR art. 6(1)(b); **consentimento** =
LGPD art. 7º, I / GDPR art. 6(1)(a); **legítimo interesse** = LGPD art. 7º, IX / GDPR art. 6(1)(f);
**obrigação legal** = LGPD art. 7º, II / GDPR art. 6(1)(c).

## Tratamentos

| # | Tratamento | Dados | Finalidade | Base legal | Retenção | Operadores / destinatários | Transferência internacional | Medidas de segurança |
|---|---|---|---|---|---|---|---|---|
| 1 | **Conta** (coleção `users`) | nome, e-mail, hash da senha, papel, e-mail confirmado, versão e data do aceite dos termos, preferências | criar e manter a conta, autenticar, provar o aceite dos termos | contrato; aceite: obrigação legal/defesa em processo (LGPD art. 7º, VI) | enquanto a conta existir; exclusão pela própria pessoa (Minha conta) apaga na hora; cópias de segurança: até 7 dias | hospedagem Contabo GmbH (VPS) | União Europeia (provavelmente Lauterbourg, França, pela geolocalização do IP [CONFIRMAR NO PAINEL]): para titulares no Brasil, LGPD art. 33, IX (execução do contrato); dentro da UE, sem transferência | HTTPS/HSTS; senha só como hash (bcrypt, PocketBase); regras de acesso por conta; e-mail oculto na API (`emailVisibility` desligado); limite de tentativas de login; exige e-mail confirmado |
| 2 | **E-mails da conta** | nome, e-mail, link de confirmação/troca/redefinição | confirmar e-mail, trocar e-mail, redefinir senha | contrato | o servidor não guarda os e-mails enviados; no servidor de e-mail próprio: [PRAZO DOS LOGS E DA FILA DE ENVIO] | servidor de e-mail próprio do controlador, sem serviço de envio de terceiros | conforme o local do servidor de e-mail [CONFIRMAR] | SMTP com TLS; limite de 5 pedidos a cada 10 min por IP |
| 3 | **Mesa e conteúdo** (`widgets`, `desks`, `ideas`, mapa global, `refs`, `annots`, temas) | tudo o que a pessoa escreve: notas, cadernos, tarefas, calendário, cards, Bibliografia, anotações em PDFs | guardar e sincronizar a mesa entre dispositivos | contrato | enquanto a conta existir (o que a pessoa apaga sai do servidor); cópias: até 7 dias | hospedagem | idem 1 | cada pessoa só lê e altera os próprios registros; cópia local no dispositivo apagada ao sair (padrão) ou ao excluir a conta |
| 4 | **Arquivos** (`files`: imagens e PDFs no servidor) | imagens e PDFs enviados (podem conter dados de terceiros) | exibir imagens e PDFs na mesa | contrato | enquanto citados; imagens sem uso: 7 dias; exclusão da conta apaga todos; cópias: até 7 dias | hospedagem | idem 1 | download só com token de curta duração; cota por conta; tipos e tamanhos conferidos no servidor |
| 5 | **Social e compartilhamento** (`friendships`, `desk_shares`, `share_audit`) | quem pediu amizade a quem, estado, mesas compartilhadas e validade, histórico (nomes e datas) | amizades e mesas compartilhadas em somente leitura | consentimento (a cada pedido e compartilhamento; revogável) | amizade e compartilhamento: até serem desfeitos ou vencerem; histórico: enquanto as contas existirem, depois "conta excluída" | as pessoas escolhidas (amigos) | — | pedido de amizade não revela se o e-mail tem conta; o amigo só lê; revogação imediata |
| 6 | **Convites** (`invites`) | código, nota do Administrador, quem criou, quem usou, validade | cadastro só por convite | legítimo interesse (controle de acesso) | [DEFINIR: SUGESTÃO, APAGAR CONVITES USADOS OU VENCIDOS APÓS 90 DIAS]; exclusão da conta tira o vínculo | Administrador | — | só o Administrador cria e vê |
| 7 | **Extensões e auditoria** (`extensions`, `installs`, `ext_audit`) | código enviado, licença, quem enviou e decidiu, histórico de avaliação | avaliar e publicar extensões com segurança | legítimo interesse e contrato | enquanto a conta existir; exclusão apaga as extensões e anonimiza o histórico | Administrador e Avaliadores | — | extensões rodam isoladas (iframe sandbox, CSP); avaliação antes de publicar |
| 8 | **Logs de acesso** (PocketBase `_logs`) | data, método, endereço pedido, status, user agent, tipo de conta; sem IP e sem id da conta; na exclusão de conta, só o id excluído | segurança, investigar abuso e falhas; refazer exclusões após restaurar cópia | legítimo interesse | 14 dias, apagados automaticamente | hospedagem | idem 1 | acesso só pelo superusuário (`/_/`); IP usado só em memória para o limite de requisições |
| 9 | **Cópias de segurança** | cópia completa do banco e dos arquivos (todos os dados acima) | recuperar o serviço após falha | legítimo interesse | 7 dias no servidor e no destino externo (`MESA_BACKUP_KEEP_DAYS`) | hospedagem; destino externo [PROVEDOR/LOCAL DO COFRE] | [PAÍS / MECANISMO] | disco da VPS: sem criptografia informada pela Contabo [CONFIRMAR; LUKS opcional]; cópia externa cifrada com chave pública (age/gpg), chave privada fora do servidor; teste mensal de restauração |
| 10 | **Google Drive** (opcional) | e-mail da conta Google, token de acesso (no navegador ou, no app instalado, o refresh token no chaveiro do sistema); PDFs escolhidos | guardar PDFs no Drive da própria pessoa | consentimento (ao conectar; revogável em Desconectar) | token: até desconectar, sair ou excluir a conta; PDFs no Drive: controle da própria pessoa | Google LLC (controlador independente dos dados no Drive) | EUA: [EU-US DATA PRIVACY FRAMEWORK / CLÁUSULAS-PADRÃO]; LGPD art. 33 | o servidor não recebe o token; escopos `openid`, `email` e `drive.file` (só os arquivos que o app cria ou que a pessoa abre nele); chave de API restrita por referenciador |
| 11 | **Crossref** (opcional) | DOI digitado e IP do dispositivo | preencher referências pelo DOI | legítimo interesse (pedido da própria pessoa) | não guardado pela Mesa; na Crossref: [CONFORME A POLÍTICA DELA] | Crossref (pedido direto do navegador) | EUA; LGPD art. 33, II/VIII, conforme o caso | nenhum dado da conta é enviado |
| 12 | **Leitura em voz alta (TTS)** | texto lido | ler textos em voz alta | contrato; vozes online: consentimento (confirmado na primeira vez) | voz neural da Mesa e vozes locais: nada sai do dispositivo; vozes online: conforme o fornecedor | vozes online do sistema/navegador: Google ou Microsoft | EUA, conforme o fornecedor | voz neural roda no dispositivo (WASM); vozes online marcadas e com confirmação; o modelo de voz é baixado do servidor ou do espelho configurado (só o IP chega ao espelho) |
| 13 | **Atendimento aos titulares** | pedido, identidade, resposta | cumprir LGPD art. 18 e GDPR arts. 15-22 | obrigação legal | [PRAZO, EX.: 5 ANOS] | controlador (canal privacidade@pacekiller.com) | — | registro em local restrito |
| 14 | **Incidentes** | descrição, dados e titulares afetados, comunicações | cumprir LGPD art. 48 e GDPR arts. 33-34 | obrigação legal | registro por pelo menos 5 anos (Resolução CD/ANPD nº 15/2024) | controlador; ANPD/autoridade da UE quando exigido | — | ver `incidentes.md` |
| 15 | **Tráfego pela Cloudflare** (proxy de `estudos.pacekiller.com`) | IP, cabeçalhos, conteúdo em trânsito | proteger o serviço contra ataques e entregar as páginas | legítimo interesse (segurança) e contrato | conforme a Cloudflare [CONFIRMAR O PRAZO DOS LOGS DELA] | Cloudflare, Inc. (operadora) | EUA e rede global: LGPD art. 33, IX; GDPR: EU-US Data Privacy Framework (adesão declarada pela Cloudflare) e cláusulas-padrão do DPA | TLS entre o dispositivo e a Cloudflare e dela até o servidor (modo "Full (strict)" ou Tunnel [CONFIRMAR]); vale com proxy (atual) ou Tunnel; sai se o registro ficar só DNS (ver `operadores.md`) |
| 16 | **Cloudflare Access** (só enquanto estiver ligado) | e-mail e identidade de quem entra, IP, logs de acesso, cookie de sessão | restringir quem chega ao site | legítimo interesse (controle de acesso) | [CONFIRMAR O PRAZO DOS LOGS DO ACCESS] | Cloudflare, Inc. (operadora) | idem 15 | lista de e-mails autorizados no painel da Cloudflare; sai se o Access for desligado |

## Notas

- **Dados no dispositivo** (IndexedDB e localStorage): cópia da mesa, alterações por enviar,
  imagens e PDFs baixados, aparência. Ficam sob controle da pessoa; o app oferece apagar ao sair
  e apaga ao excluir a conta.
- **Administração:** quem tem o papel Administrador vê nome, e-mail e papel das contas
  (`GET /api/mesa/accounts`) e os históricos de extensões e compartilhamentos. O superusuário
  (`/_/`) vê tudo: restrinja quem tem esse acesso e use senha forte com MFA (`/_/` > Settings).
- **Operadores e contratos:** ver `operadores.md`.
