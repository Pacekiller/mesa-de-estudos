# Operadores e terceiros que recebem dados

LGPD arts. 37 a 39 (operador) e GDPR art. 28 (processor). Documento interno. Para cada
**operador** (quem trata dados em nome do controlador), assine ou aceite o acordo de tratamento
de dados (DPA) e guarde uma cópia com a data. Os **terceiros** abaixo são controladores
independentes: a pessoa usa o serviço deles por escolha própria, e a política deles se aplica.

Os links foram conferidos em 17/12/2026. Os termos mudam: confira de novo ao contratar e uma
vez por ano. Onde está [LINK A CONFIRMAR], não achei a página oficial; peça ao provedor ou
procure na área de contrato da sua conta.

## Operadores (precisam de DPA)

| Operador | O que recebe | Papel | DPA / termos de tratamento | Região |
|---|---|---|---|---|
| **Hospedagem** Contabo GmbH (VPS) | tudo o que o servidor guarda: contas, conteúdo, arquivos, logs, cópias de segurança | operador | [LINK A CONFIRMAR]: a política da Contabo (https://contabo.com/en/legal/privacy/) não diz como o cliente obtém o DPA; peça ao suporte ou procure na área do cliente | União Europeia: Lauterbourg (Grand Est, França), pela geolocalização do IP do servidor [CONFIRMAR NO PAINEL DA CONTABO; GEOIP PODE ERRAR] |
| **Rede e proteção** Cloudflare, Inc. (proxy e Tunnel de `estudos.pacekiller.com`) | IP, cabeçalhos e todo o conteúdo em trânsito, inclusive senhas no login (o TLS termina na Cloudflare) | operador | https://www.cloudflare.com/cloudflare-customer-dpa/; segundo a Cloudflare (https://www.cloudflare.com/trust-hub/gdpr/), já faz parte do contrato self-serve, sem assinatura; guarde uma cópia com a data | EUA e rede global; a Cloudflare declara adesão ao EU-US Data Privacy Framework (https://www.cloudflare.com/privacypolicy/), com cláusulas-padrão no DPA |
| **E-mail (SMTP)** servidor próprio do controlador | nome e e-mail de quem recebe, conteúdo dos e-mails da conta (links de confirmação, troca de e-mail e senha) | o próprio controlador, sem serviço de envio de terceiros; se a máquina for alugada, a empresa que a hospeda é operadora | da empresa que hospeda a máquina, se houver [CONFIRMAR] | [CONFIRMAR A LOCALIZAÇÃO] |
| **Cofre das cópias externas** [S3/B2/OUTRO SERVIDOR] (se usar `scripts/backup-cifrado.sh` ou backup para S3) | cópias cifradas (com o script) ou o `.zip` com SSE do bucket | operador | o DPA do provedor do cofre | [REGIÃO] |

**Cloudflare: três cenários** para `estudos.pacekiller.com` (em 2026-12-21, o Tunnel):

| Cenário | A Cloudflare vê os dados? | Política e `ropa.md` |
|---|---|---|
| Cloudflare Tunnel (**atual**) | sim: IP, cabeçalhos e conteúdo em trânsito; o Tunnel só muda a ligação entre ela e o servidor | mantêm a Cloudflare |
| Proxy sem Tunnel, nuvem laranja | sim, o mesmo do Tunnel | mantêm a Cloudflare |
| Só DNS, nuvem cinza | não: o tráfego vai direto ao servidor | tire a Cloudflare da política (seções 2, 4 e 5) e a linha 15 do `ropa.md` |

**Cloudflare Access** (tela de login antes da Mesa, **ligada** em 2026-12-21): enquanto existir, a
Cloudflare trata também o e-mail e a identidade de quem entra, o IP e os logs de acesso, e grava um
cookie. Ao desligá-lo, tire o item "Tela de acesso da Cloudflare" da seção 4 da política e a linha
16 do `ropa.md`. Com ele ligado, `/sobre/`, `/privacidade/` e `/termos/` não abrem sem login, e o
Google exige que abram: libere essas páginas ou desligue-o antes da verificação.

Com o proxy ou o Tunnel, deixe desligados o Web Analytics, que contraria a política ("sem
ferramentas de análise"), e o Email Address Obfuscation, que esconde os e-mails de contato das
páginas estáticas de quem não usa JavaScript.

### Provedores comuns

Escolha a **região Brasil** (ex.: São Paulo) quando os usuários forem do Brasil: evita
transferência internacional (LGPD art. 33) e facilita atender a ANPD. Se houver muitos usuários
na UE, use uma região da **UE** e nomeie um representante na UE (GDPR art. 27). Fora dessas
regiões, a transferência precisa de um mecanismo: cláusulas-padrão contratuais (SCCs da
Comissão Europeia ou as cláusulas-padrão da ANPD, Resolução CD/ANPD nº 19/2024) ou adesão ao
EU-US Data Privacy Framework (para empresas dos EUA certificadas).

| Provedor | DPA (link oficial conferido) | Observação |
|---|---|---|
| Amazon Web Services (EC2, Lightsail, S3, SES) | https://d1.awsstatic.com/legal/aws-dpa/aws-dpa.pdf (incorporado pelos AWS Service Terms, https://aws.amazon.com/service-terms/) | tem região São Paulo (sa-east-1) e várias na UE |
| DigitalOcean | https://www.digitalocean.com/legal/data-processing-agreement | usa EU-US DPF e SCCs; regiões na UE (Amsterdã, Frankfurt), sem região no Brasil |
| Contabo (VPS) | [LINK A CONFIRMAR]: peça o DPA ao suporte; política: https://contabo.com/en/legal/privacy/ (Contabo GmbH, Munique, Alemanha) | empresa da UE; regiões na UE, EUA, Reino Unido e Ásia, sem região no Brasil; a política não diz que o disco é cifrado |
| Hetzner | [LINK A CONFIRMAR]: o DPA fica na área do cliente (Robot/Console); política: https://www.hetzner.com/legal/privacy-policy/ | na UE: datacenters na Alemanha e na Finlândia |
| Google Cloud (se hospedar lá) | https://cloud.google.com/terms/data-processing-addendum | região southamerica-east1 (São Paulo) |
| Postmark (SMTP) | https://postmarkapp.com/eu-privacy#dpa | guarda o conteúdo dos e-mails por 45 dias por padrão (dá para reduzir); suboperadores: AWS e Deft |
| Brevo (SMTP) | [LINK A CONFIRMAR] | empresa da UE (França) |
| Amazon SES (SMTP) | o mesmo DPA da AWS acima | região sa-east-1 disponível |

Ao escolher o SMTP, prefira um que permita **reduzir a retenção do conteúdo dos e-mails** e
desligar o rastreamento de abertura e de cliques (pixels e links redirecionados), que a Mesa não
precisa.

## Terceiros (controladores independentes, uso opcional pela pessoa)

| Terceiro | O que recebe | Quando | Termos e política |
|---|---|---|---|
| **Google LLC** (Drive) | e-mail da conta Google, token de acesso, os PDFs que a pessoa guarda no Drive | só se a pessoa conectar a conta Google | política: https://policies.google.com/privacy; o app segue a Google API Services User Data Policy: https://developers.google.com/terms/api-services-user-data-policy |
| **Google Cloud** (projeto do controlador: cliente OAuth e chave de API) | nenhum dado das contas da Mesa passa pelo servidor; o Google vê as requisições do navegador ao Drive | sempre que o Drive está configurado | o projeto do Google Cloud do controlador está sujeito a https://cloud.google.com/terms/data-processing-addendum |
| **Crossref** | DOI digitado e IP do dispositivo (pedido direto do navegador) | ao buscar uma referência pelo DOI | https://www.crossref.org/operations-and-sustainability/privacy/ |
| **Google ou Microsoft** (vozes online do navegador/sistema) | o texto lido em voz alta | só se a pessoa desligar "Só vozes locais" e confirmar | Google: https://policies.google.com/privacy; Microsoft: https://www.microsoft.com/privacy/privacystatement |
| **Espelho do modelo de voz** (se o Administrador configurar um) | IP do dispositivo ao baixar o modelo (~160 MB, uma vez) | ao baixar a voz neural | [POLÍTICA DO ESPELHO, SE HOUVER] |

## Checklist ao contratar ou trocar um operador

- [ ] DPA assinado ou aceito, com cópia e data guardadas em [LOCAL].
- [ ] Região escolhida (Brasil ou UE) e mecanismo de transferência, se fora delas.
- [ ] Lista de suboperadores do provedor conferida.
- [ ] Prazo de retenção do provedor compatível com a política (logs, e-mails, cópias).
- [ ] Contato de segurança e de incidentes do provedor anotado em `incidentes.md`.
- [ ] Política de privacidade (seções 4 e 5) e `ropa.md` atualizadas com o nome e o país.
