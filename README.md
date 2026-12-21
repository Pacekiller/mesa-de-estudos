# Mesa de Estudos

Dashboard de estudos modular: uma mesa livre onde você acrescenta, arrasta, redimensiona
e sobrepõe widgets. Funciona como aplicação web, como app instalável (Linux e Windows) e
com servidor para vários usuários, cada um com a sua mesa, sem leitura cruzada.

| Camada | Tecnologia |
| --- | --- |
| Interface | Svelte 5 + TypeScript + Vite |
| App instalável | Tauri 2 |
| Servidor | PocketBase 0.40 (um executável, banco SQLite) |

Para compilar e testar localmente, veja [Como compilar](Como%20compilar.md).

## O que a Mesa faz hoje

- **Temas**: Claro, Escuro, Sépia, Azul noite e Alto contraste, ou automático pelo sistema;
  temas próprios com cores e fontes (inclusive as instaladas no computador); um tema, um
  fundo e uma grade para cada mesa.
- **Fórmulas** em LaTeX (KaTeX) em todo texto rico: `$…$`, `$$…$$` ou o botão ∑.
- **Mesas**: várias mesas por conta, widgets livres (arrastar, redimensionar, sobrepor),
  widgets permanentes que aparecem em todas as mesas, mapa mental global, menções entre
  widgets com @ e a referências da Bibliografia com ref@.
- **Camada global**: a Bibliografia é um painel único da conta, por cima de qualquer mesa;
  PDF e Leitura podem ser destacados da mesa e continuam abertos ao trocar de mesa (até
  três). Ctrl+Alt+P esconde e mostra essa camada.
- **No app instalado**, qualquer widget abre numa janela própria (por exemplo, o leitor num
  monitor e a mesa no outro), com "por cima" (inclusive no KDE Wayland), ícone na bandeja e
  opção de esconder a mesa.
- **Widgets**: Nota adesiva (e notas incorporadas), Gaveta de ideias, Cards, Mapa mental,
  Caderno (texto rico, cores, imagens), Cronômetro, Tarefas, Leitura, Repetição espaçada,
  Notas Cornell, Fichamento ABNT (referência NBR 6023:2025, resumo NBR 6028:2021 e citações
  autor-data NBR 10520:2023), Calendário (por mesa ou geral e "só hoje"), Kanban,
  Bibliografia (no estilo JabRef, com BibTeX, DOI e referência ABNT NBR 6023:2025 para
  copiar), PDF (leitor com anotações, menu para enviar trechos a Cards, Notas e Caderno, e
  leitura em voz alta só do corpo da página, sem cabeçalho, rodapé e notas) e Imagem (com
  traços). Novos tipos entram como extensões isoladas.
- **Calculadora** flutuante, por cima de qualquer mesa.
- **Conta e servidor**: sincronização entre dispositivos (com fila sem rede e atualização ao
  vivo), amigos e mesas compartilhadas em somente leitura, backup em .zip (com as imagens e
  os PDFs) e importação com merge, cotas e convites.
- **Google** (opcional): PDFs no Google Drive de cada pessoa; a autorização fica no
  dispositivo, nunca no servidor. A Google Agenda está desligada desde a 0.8.0.
- **Três modos de uso**: sem conta (dados no dispositivo), com conta (dados no servidor) e
  app instalado (Linux e Windows), com ou sem servidor.

## Requisitos

- Node.js 22 ou mais recente (os testes usam `--experimental-strip-types`).
- Para o servidor: `npm run server:get` baixa o PocketBase da plataforma (Linux, macOS ou
  Windows; amd64 ou arm64) para `server/`, confere o SHA-256 com o do release oficial e
  descompacta (usa `unzip` no Linux/macOS e PowerShell no Windows). O binário não fica no Git.
  Sem Node: `scripts/get-pocketbase.sh` (Linux/macOS, também confere o SHA-256) ou, à mão,
  baixe `pocketbase_<versão>_<sistema>_<arquitetura>.zip` em
  https://github.com/pocketbase/pocketbase/releases, confira com o `checksums.txt` do mesmo
  release (`sha256sum`, ou `Get-FileHash` no PowerShell) e extraia o `pocketbase` para
  `server/`. Outra versão: `POCKETBASE_VERSION=0.40.7 npm run server:get`.
- Para o app instalável: Rust e as dependências de sistema do Tauri 2
  (no Linux, entre outras, `webkit2gtk-4.1`). Veja https://tauri.app/start/prerequisites/

## Desenvolvimento

```bash
npm install
npm run server:get     # uma vez: baixa o PocketBase para server/pocketbase
npm run build          # o servidor também serve a pasta dist/
npm run server         # PocketBase em http://127.0.0.1:8090
npm run dev            # interface em http://localhost:5173 (encaminha /api ao servidor)
```

Sem o servidor rodando, a interface abre no modo "só neste dispositivo".

Nenhum cadastro vira **Administrador** sozinho: toda conta nova entra como **Usuário**.
O primeiro Administrador é criado por quem opera o servidor, no terminal:

```bash
# conta que já existe: só promove
./server/pocketbase mesa-admin voce@exemplo.org --dir server/pb_data --hooksDir server/pb_hooks
# conta nova: a senha vem da variável de ambiente (não fica no histórico do terminal)
read -rs MESA_ADMIN_SENHA && export MESA_ADMIN_SENHA
./server/pocketbase mesa-admin voce@exemplo.org --dir server/pb_data --hooksDir server/pb_hooks
unset MESA_ADMIN_SENHA
```

Outra forma: no painel `/_/`, autenticado como superusuário, crie a conta em `users` com
`role = admin` (o superusuário pode escolher o papel).

O servidor começa com o **cadastro por convite**: o Administrador gera convites em
Conta > Administração e pode abrir ou fechar o cadastro ali mesmo.
O painel do PocketBase fica em `http://127.0.0.1:8090/_/` (crie o superusuário com
`./server/pocketbase superuser upsert EMAIL SENHA --dir server/pb_data`).

### Verificações

```bash
npm run check          # tipos (svelte-check + tsc)
npm run test:bib       # leitor de BibTeX
npm run test:tts       # texto da leitura em voz alta (frases, hifenização, idioma)
npm run test:calc      # calculadora
npm run test:ficha     # regras da ABNT do Fichamento
npm run test:temas     # temas: prontos, contraste, derivar, validar
npm run test:server    # 358 conferências das regras de acesso, num banco temporário
```

O CI (`.github/workflows/ci.yml`) roda as mesmas a cada push. Os comandos de build e de
lançamento estão em [Como compilar](Como%20compilar.md).

## Publicar na web

O PocketBase serve a aplicação e a API na mesma origem:

```bash
npm run build
./server/pocketbase serve mesa.exemplo.org \
  --dir server/pb_data --migrationsDir server/pb_migrations \
  --hooksDir server/pb_hooks --publicDir dist \
  --origins https://mesa.exemplo.org,tauri://localhost,http://tauri.localhost,https://tauri.localhost
```

Ou, com o mesmo efeito: `MESA_HTTP=mesa.exemplo.org MESA_ORIGINS=... npm run server`.

**CORS (`--origins`):** só essas origens chamam a API a partir de outro site. A primeira é o
próprio endereço; as `tauri://localhost`, `http://tauri.localhost` e `https://tauri.localhost`
são do app instalado (Linux/macOS e Windows), que fala com o servidor de outra origem. Sem
`--origins`, o PocketBase aceita qualquer origem: use isso só no desenvolvimento.

**Limite de requisições:** ligado por padrão (migração `1764920000`), por IP: 10 tentativas
de senha por minuto (e 5 a cada 10 s), 10 cadastros a cada 10 min, 5 pedidos de
confirmação, troca de e-mail ou de senha a cada 10 min, 20 pedidos de amizade a cada
10 min e 300 requisições a cada 10 s no geral. Ajuste em `/_/` > Settings > Rate limiting.
Atrás de um proxy reverso, informe o cabeçalho do IP real em Settings > Application > User
IP proxy headers (ex.: `X-Forwarded-For`), senão todo mundo conta como um só IP.
Atrás da Cloudflare (Tunnel ou nuvem laranja), use `CF-Connecting-IP`. Só confie nesse cabeçalho se
o servidor aceitar conexões apenas da Cloudflare (Cloudflare Tunnel, Authenticated Origin Pulls ou
firewall): quem alcança o servidor direto pode forjar o IP e escapar do limite. Com o Tunnel, os
pedidos de fora só chegam pelo `cloudflared`, e o cabeçalho é confiável **desde que** a porta do
PocketBase (e a do proxy do Coolify, se houver) não fique exposta na internet: não a publique no IP
da VPS e feche-a no firewall.

**Logs** (migração `1765400000`): o PocketBase guarda os registros de acesso por 14 dias e
não grava o IP (Settings > Logs: "Max days retention" 14, "Enable IP logging" desligado). O
limite de requisições continua por IP, porque conta em memória e não lê os logs. Os logs
guardam data, método, endereço, status e user agent, sem IP nem id da conta ("Enable auth
id logging" desligado, o padrão). Para investigar abuso, ligue temporariamente o que
precisar e registre o motivo. A exclusão de conta grava uma linha só com o id excluído.
Se mudar o prazo, mude também a seção 6 da política e a versão (`LEGAL_VERSION`).

**Cabeçalhos de segurança** (`server/pb_hooks/seguranca.pb.js`): CSP só com as origens que o
app usa (Google para login e Drive, Crossref, o espelho da voz se houver), HSTS (com HTTPS,
direto ou atrás de proxy com `X-Forwarded-Proto: https`), `frame-ancestors 'none'`,
`X-Content-Type-Options`, `Referrer-Policy: strict-origin` e `Permissions-Policy` sem câmera,
microfone e localização. Um serviço externo novo no app precisa entrar na CSP desse arquivo.

Com um domínio como argumento, o PocketBase emite o certificado HTTPS sozinho.

### Publicar com o Coolify (Docker Compose)

O `docker-compose.yml` da raiz sobe tudo num contêiner só; as URLs e as portas estão
destacadas no começo do arquivo. O endereço é `estudos.pacekiller.com`; em outro servidor,
troque pelo seu.

1. **Cloudflare Tunnel** (o servidor atual chega à internet por ele):
   - **Rota do túnel** (Published application): `estudos.pacekiller.com`, tipo HTTP, URL
     `http://localhost:8090`. O compose publica a 8090 só em `127.0.0.1` da VPS, e o túnel vai
     direto à Mesa, sem passar pelo proxy do Coolify. Isso vale para o `cloudflared` instalado na
     VPS ou na rede do host; num contêiner com rede própria, `localhost` seria o próprio
     contêiner. O túnel cria o registro de DNS.
   - **Access:** o endereço precisa ser público. Um login do Access na frente bloqueia o app
     instalado, os links de confirmação de e-mail e as páginas `/privacidade/` e `/termos/`.
   - **Portas:** nenhuma fica aberta para a internet, nem 80 e 443. Feche no firewall do
     provedor da VPS: o Docker passa por cima das regras do `ufw`. Antes, confira se nenhum
     outro serviço da VPS depende delas sem o túnel.
   - **Limite:** a Cloudflare recusa envios acima de 100 MB nos planos Free e Pro (a Mesa aceita
     arquivos de até 200 MB). Ela também é operadora de dados: veja
     `docs/privacidade/operadores.md`.
2. **Coolify:** crie um recurso a partir deste repositório, com o build pack **Docker Compose**
   e o arquivo `/docker-compose.yml`.
3. **URL pública:** já está na `MESA_ORIGINS` do `docker-compose.yml`; não há variável para
   preencher no Coolify. Em outro servidor, troque ali o primeiro endereço.
4. **Domains** do serviço `mesa`: pode ficar vazio, porque o túnel não usa o proxy do Coolify.
   Na Cloudflare, ligue **Always Use HTTPS**.
5. **Deploy.** Depois, no **Terminal** do contêiner, crie o superusuário do painel e o primeiro
   Administrador. Rode **uma linha por vez**: depois de cada `read`, digite a senha (ela não
   aparece) e tecle Enter. Se colar tudo junto, a linha seguinte vira a senha.

   ```bash
   cd /app
   read -rs SENHA
   ./server/pocketbase superuser upsert voce@exemplo.org "$SENHA" --dir server/pb_data
   read -rs MESA_ADMIN_SENHA && export MESA_ADMIN_SENHA
   ./server/pocketbase mesa-admin voce@exemplo.org --dir server/pb_data --hooksDir server/pb_hooks
   unset SENHA MESA_ADMIN_SENHA
   ```

   Errou a senha? A do superusuário se corrige repetindo o `superuser upsert`. O `mesa-admin`
   não troca a senha de uma conta que já existe: mude-a em `/_/` > Collections > users.

6. No painel `https://estudos.pacekiller.com/_/`, em **Settings > Application**: **Application
   URL** = `https://estudos.pacekiller.com` e, em **User IP proxy headers**, `CF-Connecting-IP`.
   Sem isso, o limite de requisições conta todas as pessoas como um só IP. Esse cabeçalho só é
   confiável com as portas 80 e 443 fechadas; senão, quem acessa a VPS direto pode forjá-lo.
   Configure também o SMTP (abaixo).

**Sem o túnel** (DNS apontando direto para a VPS, pelo proxy do Coolify): crie um registro `A`
para o IP da VPS (na Cloudflare, **DNS only**), abra as portas 80 e 443, use
`https://estudos.pacekiller.com:8090` em **Domains** (o `:8090` só indica a porta do contêiner),
deixe o **Redirect HTTP to HTTPS** ligado e use `X-Forwarded-For` no lugar de
`CF-Connecting-IP`, sem marcar a opção do IP mais à esquerda.

Os dados ficam no volume `mesa_dados`, que sobrevive aos deploys. Para o
`scripts/backup-cifrado.sh` no cron da VPS, `MESA_DATA` é a pasta desse volume no host: ache o
nome com `docker volume ls | grep mesa` (o Coolify põe um prefixo) e a pasta com
`docker volume inspect NOME --format '{{ .Mountpoint }}'`.

### Cópias de segurança

Contas e mesas ficam em `server/pb_data`. O PocketBase faz um `.zip` por dia às 3h e guarda os
7 últimos em `server/pb_data/backups` (migração `1763200000`; ajuste em `/_/` > Settings >
Backups). Esses `.zip` **não são cifrados** e ficam no mesmo disco: protegem contra erro, não
contra perda do servidor nem contra quem o invadir. Para produção:

1. **Disco cifrado no host** (LUKS/dm-crypt, ou o volume cifrado do provedor): protege dados,
   cópias e logs se o disco for descartado ou copiado fora do servidor ligado.
2. **Cópia cifrada fora do servidor** com `scripts/backup-cifrado.sh` (age ou gpg, com a chave
   PÚBLICA de quem guarda; a privada fica fora do servidor e fora do repositório):

   ```bash
   # crontab do usuário do servidor, depois do backup das 3h
   30 3 * * * cd /srv/mesa && MESA_BACKUP_RECIPIENT=age1... MESA_BACKUP_DEST=rclone:cofre:mesa scripts/backup-cifrado.sh enviar
   ```

   O destino pode ser uma pasta montada, `rclone:REMOTO:caminho` (S3, B2...) ou
   `scp:usuario@host:caminho`. Cópias com mais de 7 dias saem do destino
   (`MESA_BACKUP_KEEP_DAYS`), como promete a política. **Teste a restauração** todo mês num
   computador com a chave privada: `scripts/backup-cifrado.sh testar mesa-....zip.age` decifra,
   confere a integridade do banco e sobe um servidor temporário com a cópia.
   `scripts/backup-cifrado.sh restaurar` mostra os passos; antes de restaurar, guarde a saída de
   `scripts/backup-cifrado.sh excluidas` (contas excluídas nos últimos 14 dias) para excluí-las
   de novo, porque elas voltam com a cópia.
3. **Alternativa: backup direto para S3** (`/_/` > Settings > Backups > "Store backups in S3"):
   use um bucket privado, com criptografia padrão do bucket (SSE) ligada, versionamento e
   regra de ciclo de vida que apague depois de 7 dias, numa região do Brasil ou da UE. A SSE
   protege o disco do provedor, não do provedor: para isso, use o script (cifra antes de
   enviar). As chaves de acesso ficam só nas Settings do servidor.

### E-mail (SMTP) e confirmação de conta

O servidor exige **e-mail confirmado** para gravar (padrão desde a P0 de privacidade; o
Administrador grava sempre e pode desligar a exigência em Conta > Administração). Para os
e-mails de confirmação saírem, no painel `/_/`:

1. **Settings > Application**: em **Application URL**, o endereço público
   (`https://mesa.exemplo.org`). O link de confirmação usa esse endereço.
2. **Settings > Mail settings**: nome e endereço do remetente; ligue **Use SMTP mail server**
   e informe servidor, porta (587 com STARTTLS ou 465 com TLS), usuário e senha do provedor
   (o do seu domínio, ou um serviço como Amazon SES, Brevo, Mailgun, Postmark). Use
   **Send test email** para conferir.
3. Opcional: em **Collections > users > Options > Mail templates**, traduza os textos.

Sem SMTP, as contas novas não conseguem confirmar o e-mail (a mesa delas fica só no
dispositivo). A conta ainda não confirmada vê um aviso com **Reenviar e-mail** e **Já
confirmei**. O superusuário pode marcar uma conta como confirmada no painel.

## Privacidade e termos (LGPD/GDPR)

A Política de Privacidade e os Termos de Uso ficam em `src/lib/legal/privacidade.md` e
`src/lib/legal/termos.md` (Markdown simples: títulos, parágrafos, listas, tabelas, negrito).
Abrem com ou sem login (rodapé da tela de entrada, menu da conta > Privacidade e termos) e
pelos endereços `https://seu-dominio/#privacidade` e `#termos`. O build também gera páginas
estáticas, sem JavaScript: `/sobre/` (página inicial pública: o que a Mesa faz e como usa a
conta Google), `/privacidade/` e `/termos/`. Use essas três no Google Cloud Console (veja
`docs/privacidade/google-verificacao.md`, o checklist para sair do modo Teste). Antes de publicar, **preencha os trechos entre
colchetes**, se houver (aparecem destacados). Ao mudar um texto de forma relevante, troque `LEGAL_VERSION` em
`src/lib/legal/versao.ts` **e** em `server/pb_hooks/mesa.js`: cada conta aceita de novo no
próximo login.

Direitos de quem usa (LGPD art. 18 / GDPR arts. 15-22), direto no app:

- **Acesso e portabilidade:** Backup > Baixar backup (.zip com tudo) e "Exportar .bib".
- **Correção:** menu da conta > Minha conta: nome e troca de e-mail (link de confirmação no
  endereço novo; precisa de SMTP e da Application URL).
- **Eliminação:** Minha conta > Excluir minha conta, com a senha. Apaga a conta, as mesas,
  os arquivos, as extensões, as amizades e os compartilhamentos; nos históricos de outras
  pessoas fica "conta excluída". O único Administrador precisa promover outro antes. As
  cópias de segurança diárias (7 últimas) deixam de ter a conta em até 7 dias.
- **Sair da conta** pergunta se apaga deste dispositivo a cópia da mesa e dos arquivos.
- **Amigos:** o pedido de amizade não revela se o e-mail tem conta; os e-mails das contas
  não aparecem na API (o Administrador os vê em Administração).

Documentos internos de quem opera o servidor, em `docs/privacidade/`: `ropa.md` (registro
das operações de tratamento), `incidentes.md` (plano de resposta a incidentes, com o comando
`mesa-revogar-sessoes`), `operadores.md` (operadores, DPAs e regiões) e
`google-verificacao.md` (publicar o app no Google). Preencha os trechos
entre colchetes antes de abrir ao público.

## App instalável

```bash
npm run tauri dev      # desenvolvimento
npm run tauri build    # instaladores em src-tauri/target/release/bundle/
```

O app guarda a mesa no dispositivo. Para usar uma conta, informe o endereço do servidor
em Conta > Servidor. Cada sistema é compilado nele mesmo (Windows no Windows).

## Configurar o Google (uma vez, pelo Administrador)

No [Google Cloud Console](https://console.cloud.google.com/):

1. Crie um projeto (por exemplo, "Mesa de Estudos").
2. **APIs e serviços → Biblioteca**: ative **Google Drive API** e **Google Picker API**.
3. **Google Auth Platform**:
   - em **Branding**, preencha o nome do app e o e-mail de suporte;
   - em **Público**, escolha **Externo** e mantenha o status **Em teste**. Em
     **Usuários de teste**, adicione o e-mail Google de cada pessoa que vai conectar (até 100);
   - em **Acesso a dados**, adicione os escopos `openid`, `email` e `.../auth/drive.file`.
     Nenhum deles é "sensível" para o Google, o que simplifica a verificação do app. (Até a
     0.7.0 a Mesa pedia também `.../auth/calendar.readonly`; ele pode ser removido.)
   - para sair do modo Teste (sem limite de 100 pessoas e sem a autorização vencer em 7 dias),
     siga `docs/privacidade/google-verificacao.md`: domínio verificado, página inicial
     `/sobre/`, política `/privacidade/`, termos `/termos/` e verificação da marca.
4. **Google Auth Platform → Clientes → Criar cliente**:
   - tipo **App para computador**: copie o **ID do cliente** e a **chave secreta** (o app
     instalado usa os dois; o Google trata essa chave como pública). O servidor só entrega a
     chave secreta ao app instalado (`GET /api/mesa/google?client=desktop` com a origem do
     Tauri), nunca a quem usa a web;
   - tipo **Aplicativo da Web**: em **Origens JavaScript autorizadas**, informe o endereço do
     servidor da Mesa (por exemplo, `https://mesa.exemplo.com`; para testes,
     `http://localhost:8090`). A web exige HTTPS, exceto em `localhost`. Não é preciso URI
     de redirecionamento.
5. **APIs e serviços → Credenciais → Criar credenciais → Chave de API** (usada pelo seletor
   do Drive na web). **Restrinja a chave** (ela vai para o navegador de qualquer conta
   logada): em **Restrições de aplicativo → Sites (referenciadores HTTP)**, só o endereço do
   servidor (`https://mesa.exemplo.org/*`) e `https://docs.google.com/*`; em **Restrições de
   API**, só Google Picker API e Google Drive API. O servidor manda `Referrer-Policy:
   strict-origin`, que envia a origem que essa restrição confere.
6. **IAM e administrador → Configurações**: anote o **Número do projeto**.
7. Na Mesa: **menu da conta → Administração → Google**, preencha os cinco campos e salve.

Depois, cada pessoa conecta a própria conta em **menu da conta → Google Drive**.

## Instalar a voz neural (Administrador)

A leitura em voz alta usa os modelos Phonon 40M da Gradium (português e inglês, ~160 MB com
as vozes). Eles são restritos no Hugging Face e de uso não comercial (CC BY-NC 4.0), então o
app não os baixa de lá: o servidor da Mesa os entrega às contas.

1. Com a sua conta do Hugging Face, aceite os termos em
   https://huggingface.co/gradium/phonon-40m-pt e https://huggingface.co/gradium/phonon-40m-en
   e crie um token de leitura (https://huggingface.co/settings/tokens).
2. No servidor, na pasta do projeto: `HF_TOKEN=hf_xxx scripts/baixar-voz.sh server/voz`.
3. Pronto: em "Ouvir" → "Baixar a voz", cada dispositivo copia os arquivos de
   `/api/mesa/voz/` (só contas autenticadas) e os guarda no próprio IndexedDB.

Sem servidor (ou para não usar o dele), baixe a pasta com o mesmo script no computador e use
"Importar do disco…" escolhendo a pasta `phonon`. Um espelho próprio também serve: em
Administração → "Leitura em voz alta", informe o endereço da pasta que contém `phonon/`.

### Licença da voz e servidor comercial

- **Atribuição.** Voz neural: modelos [Phonon 40M](https://huggingface.co/gradium/phonon-40m-pt)
  da Gradium, licença [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/deed.pt-br)
  (uso **não comercial**); vozes do catálogo
  [gradium/phonon-voices](https://huggingface.co/gradium/phonon-voices) (Apache 2.0). O app
  mostra essa atribuição na barra de leitura ("Voz…" e a caixa de baixar a voz).
- **Servidor comercial.** Se o servidor for usado com fins comerciais (assinatura, serviço
  pago, uso por empresa etc.), marque em **Administração → Leitura em voz alta → "Servidor de
  uso comercial"**. Com a opção ligada, a rota `/api/mesa/voz/` responde 403, o app esconde a
  voz neural e a leitura usa só as **vozes locais do sistema** (as online ficam bloqueadas).
  A opção vem desligada. Em caso de dúvida sobre o que conta como uso comercial, leia a licença
  e consulte quem cuida do jurídico do projeto.
- **Alternativas com licença permissiva** (não integradas; trocar o modelo pede uma decisão e
  um novo runtime no app). Licenças conferidas nas páginas oficiais em 17/12/2026:
  - [hexgrad/Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M): **Apache 2.0**, e o
    cartão do modelo diz que ele já é usado em APIs comerciais. Vários idiomas; o cartão não
    confirma o português do Brasil (ver a lista de vozes do repositório).
  - [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices): repositório de vozes
    marcado **MIT**, em ONNX, com vozes pt_BR (cadu, edresson, faber, jeff). Confira o
    `MODEL_CARD` de cada voz (a faber usa um conjunto de dados CC0). Atenção: o motor atual,
    [OHF-Voice/piper1-gpl](https://github.com/OHF-Voice/piper1-gpl), é **GPL-3.0**.
  - Não permissivas no sentido estrito, para comparação: Supertonic 3
    ([supertone-oss-archive/supertonic](https://github.com/supertone-oss-archive/supertonic),
    repositório arquivado) tem modelo sob **OpenRAIL-M** (restrições de uso) e roda no
    navegador com onnxruntime-web; o KittenTTS tem código Apache 2.0, mas os modelos têm
    licença própria.

## Lançar uma versão

`.github/workflows/release.yml`: ao empurrar uma tag `v*`, gera os instaladores para Linux
(.deb, .rpm, .AppImage) e Windows (.msi, .exe) e cria um rascunho de release.

```bash
npm version 0.8.3 --sign-git-tag   # atualiza package.json e cria a tag v0.8.3 assinada
git push --follow-tags
```

A versão do app instalável vem de `package.json`. Para o commit da versão também sair
assinado, deixe `commit.gpgsign` ligado no Git.

## Estrutura

```
src/
  App.svelte               decide entre login e mesa; escolhe onde a mesa é guardada
  lib/core/
    types.ts               WidgetRec, WidgetDef, papéis, Backend
    registry.svelte.ts     tipos de widget registrados
    desk.svelte.ts         estado da mesa aberta, permanentes, ações e gravação agrupada
    desks.svelte.ts        várias mesas: criar, renomear, duplicar, excluir e trocar
    coll.svelte.ts         coleção da conta sincronizada (mesas, ideias, tags, mapa, refs, anotações)
    account.svelte.ts      listas da conta: ideias, tags, mapa global, referências e anotações
    mentions.svelte.ts     menções: nomes, lista do @, campos simples, quem cita, herança
    mentiontext.ts         menções no texto guardado: @[w:…] e ref@ @[r:…] (campo mentions)
    notestack.ts           incorporar e desagrupar notas adesivas
    importer.ts            backup .zip (com imagens e PDFs) e importação com merge
    clipboard.ts           copiar HTML e texto juntos (ClipboardItem ou evento de cópia)
    savefile.ts            salvar arquivo (no app instalado, o "Salvar como" do sistema)
    abrir.ts               links externos (só https://): navegador do sistema no app instalado
    themes.ts              temas prontos, contraste, derivar e validar (módulo puro, test:temas)
    appearance.svelte.ts   aparência da conta: tema, fundo e grade padrão, temas próprios
    theme.svelte.ts        tema da mesa aberta (ou da conta) aplicado às variáveis CSS
    fonts.ts               fontes do computador (app: fontes_sistema; web: Local Font Access)
    social.svelte.ts       amigos, compartilhamentos e a mesa compartilhada aberta
    backend.ts             LocalBackend (dispositivo) e PocketBackend (servidor)
    session.svelte.ts      servidor, login, papel da conta, opções e convites
    shortcuts.svelte.ts    atalhos de teclado personalizáveis
    files.svelte.ts        imagens e PDFs: guardar, fila de envio, baixar, limpeza
    sync.ts                pendências sem rede, cópia local e atualização ao vivo
    google.svelte.ts       conexão com o Google (token no dispositivo, nunca no servidor)
    drive.ts               Google Drive: pasta do app, envio, download e seletor
    gcal.ts                Google Agenda, só leitura (desligada: GOOGLE_AGENDA)
    seed.ts                widgets de exemplo da primeira abertura
  lib/desk/                barra, barra lateral de widgets, superfície, moldura dos widgets,
                           mesas, mapa global, diálogos
    sendTo.svelte.ts       enviar para outro widget (trechos do PDF, cards → Repetição espaçada)
  lib/global/              camada global: painel, Bibliografia em painel, limite de leitores
  lib/float/               janela própria de um widget (app instalado): FloatApp e estado
  lib/rich/
    editor.ts              editor TipTap (carregado sob demanda), listas, recuo, cor, fórmulas e atalhos
    math.ts                fórmulas: regras do $, opções do KaTeX, desenho no texto só de leitura
    MathEditor.svelte      editor de fórmulas (código LaTeX, prévia, modelos)
    RichText.svelte        campo de texto rico usado pelos widgets
    convert.ts             limpeza de HTML, WhatsApp/Markdown nos dois sentidos, editor antigo
  lib/widgets/             um componente por tipo + index.ts com os registros
    image/                 widget Imagem: traços (ink.ts), exportação PNG/PDF (export.ts)
  lib/pdf/
    pdfjs.ts               pdf.js sob demanda (abrir, texto das páginas)
    night.svelte.ts        modo noturno do leitor: preferências, fundo e a dica
    PdfReader.svelte       leitor: páginas, zoom, ferramentas, lista de anotações, tela cheia
    ContextMenu.svelte     menu do botão direito (enviar, ler a seleção, copiar)
    PdfPage.svelte         uma página: canvas, camada de texto, anotações e frase lida
    annot.ts               anotações (traços, destaques) e "Exportar anotado" (pdf-lib)
    widgetpdf.ts           PDF vetorial de um widget (cópia fora da tela, texto, vetores, páginas)
    fonts.ts               fontes do app embutidas no PDF (WOFF → TTF no navegador)
  lib/bib/                 Bibliografia: BibTeX, biblioteca, tabela, editor, importação, PDFs
    abnt.ts                referência ABNT NBR 6023:2025 (módulo puro, testado em test:bib)
    cite.ts                copiar a referência ABNT, com o aviso do que falta
  lib/fichamento/          widget Fichamento ABNT (módulos puros, testados em test:ficha)
    regras.ts              referência NBR 6023:2025, chamada NBR 10520:2023, resumo NBR 6028:2021
    ficha.ts               dados do widget e a ficha montada (blocos, HTML, texto)
  lib/tts/
    text.ts                texto para ouvir: frases, hifenização, idioma, fim da seleção
    licenca.ts             licença da voz neural (CC BY-NC 4.0) e o modo servidor comercial (puro)
    layout.ts              só o corpo da página: cabeçalho, rodapé, números e notas (puro)
    skips.svelte.ts        o que a voz pula em cada página, com cache por documento
    store.ts               arquivos da voz no IndexedDB do dispositivo
    voice.svelte.ts        voz neural (Phonon 40M via phonon-tts), narrador, voz do sistema
    VoiceBar.svelte        barra "Ouvir" do leitor de PDF
  lib/calc/                calculadora flutuante e avaliador de expressões
  lib/auth/                login e diálogos (backup, usuários, servidor), revisão da importação
  lib/ext/
    sandbox.ts             documento do iframe isolado, verificação e teste de carga
    watch.ts               vigia de travamento das extensões em execução
    exts.svelte.ts         extensões instaladas e chamadas ao servidor
    exportbridge.ts        pedido de exportação (PDF) à extensão e limpeza do SVG recebido
    ExtWidget.svelte       widget que hospeda uma extensão
    ExtManager.svelte      tela Extensões (minhas, catálogo, avaliação, auditoria)
  lib/ui/                  ícones, cores e diálogos de confirmação
server/
  pb_migrations/           coleções e regras de acesso, uma migração por fase
  pb_hooks/
    papeis.pb.js           cadastro: sempre como Usuário, convites, cadastro fechado
    comandos.pb.js         comando `pocketbase mesa-admin EMAIL` (cria/promove o Administrador)
    admin.pb.js            configuração pública, credenciais do Google e convites
    extensoes.pb.js        rotas /api/mesa/ext e limites dos widgets de extensão
    arquivos.pb.js         imagens e PDFs: tamanho real e cota no envio, uso da conta, limpeza
    mesas.pb.js            mesas: e-mail confirmado (se exigido) e limite por conta
    conta.pb.js            coleções da conta: limites, tag fixa, chaves válidas
    amigos.pb.js           amigos, compartilhamentos, leitura da mesa compartilhada, avisos
    compartilhar.js        o que vai na mesa compartilhada (amizade, validade, o que aparece)
    voz.pb.js              entrega a voz neural (server/voz) às contas autenticadas
    mesa.js                funções compartilhadas pelos hooks
kit-extensao/              projeto modelo para escrever uma extensão em Svelte
src-tauri/                 casca do app instalável
  src/google.rs            login do Google no navegador do sistema e cofre de senhas
  src/janelas.rs           janelas de widget, bandeja e mesa escondida
  src/kwin.rs              "por cima" no KDE Wayland: script do KWin e regra de janela
  src/fontes.rs            fontes instaladas no computador, para os temas (sem administrador)
scripts/
  get-pocketbase.js        baixa o PocketBase (npm run server:get)
  server.js                sobe o PocketBase (npm run server)
  test-server.sh           regras de acesso do servidor (npm run test:server)
  test-bibtex.mts          leitor de BibTeX (npm run test:bib)
  test-tts.mts             texto da leitura em voz alta (npm run test:tts)
  test-calc.mts            calculadora (npm run test:calc)
  test-fichamento.mts      regras da ABNT do Fichamento (npm run test:ficha)
  test-themes.mts          temas (npm run test:temas)
  estudo-layout.mts        estudo da voz só do corpo com PDFs reais (pdfs-teste/, fora do Git)
  baixar-voz.sh            baixa a voz neural Phonon 40M (para importar ou para server/voz)
```

## Criar um tipo de widget

1. Escreva um componente em `src/lib/widgets/` que receba `data` (JSON reativo) e o altere
   diretamente. A gravação é automática.
2. Registre-o em `src/lib/widgets/index.ts`:

```ts
registerWidget({
  type: 'meu-tipo', name: 'Meu widget', icon: 'note',
  size: { w: 300, h: 240 }, min: { w: 200, h: 140 },
  create: () => ({ texto: '' }),
  component: MeuWidget,
  // opcionais:
  migrate: (d) => null,          // converte dados antigos; null = nada a mudar
  toHtml: (d) => `<p>${d.texto}</p>` // conteúdo para "Copiar como WhatsApp/Markdown"
});
```

Para texto rico, use `RichText` (`src/lib/rich/RichText.svelte`) e guarde o HTML que ele
devolve; para mostrar sem editar, passe o HTML por `sanitize()` de `convert.ts`.

## Papéis

| Papel | Pode |
| --- | --- |
| Leitor | Usar a mesa só no próprio dispositivo; o servidor recusa gravações |
| Usuário | Guardar a própria mesa no servidor |
| Avaliador | Como Usuário, e ainda ler a fila, aprovar, recusar e retirar extensões do catálogo |
| Administrador | Como Avaliador, e ainda definir papéis, opções do servidor e convites (Conta > Administração) e ver a auditoria |

As regras ficam no servidor (`server/pb_migrations`): ninguém muda o próprio papel, e cada
conta só lê e altera os próprios widgets.

## Limites conhecidos

- Na web, abrir a aplicação sem rede não é possível (ela é servida pelo servidor); a fila de
  pendências cobre a queda de rede com a página aberta. No app instalado, abre sem rede.
- A cópia local da mesa fica no IndexedDB, cujo limite depende do navegador e do espaço livre
  em disco; se ele acabar, a mesa segue funcionando, só não abre sem rede.
- Widgets de extensão não se atualizam ao vivo enquanto abertos em dois dispositivos;
  atualizam ao reabrir. Um texto rico com o cursor dentro recebe a alteração do outro
  dispositivo quando perde o foco (se não houver nada local por gravar).
- Na edição dentro do balão do Mapa mental o @ não abre a lista (as menções existentes são
  preservadas); para citar, use o formulário "+ Item".
- Widgets de extensão não recebem a lista do @ no próprio conteúdo (rodam isolados).
- Na mesa compartilhada, as imagens vêm na versão de tela quando ela já foi gerada; senão,
  no tamanho original.
- O tempo real só acompanha a mesa aberta e os permanentes: o que muda numa mesa fechada,
  em outro dispositivo, chega ao abrir aquela mesa.
- Um app anterior à fase 4 aberto em outro computador não conhece as mesas: ele mostra
  todos os widgets juntos e, ao gravar, não apaga a mesa de cada um. Atualize todos os
  dispositivos juntos.
- Um app da fase 1 ainda aberto em outro computador não entende as notas e os cards
  convertidos para texto rico: atualize todos os dispositivos juntos.
- O backup .zip é montado e lido inteiro na memória: com centenas de MB de PDFs funciona,
  mas uma biblioteca de vários GB fica pesada. Arquivos que não estão no dispositivo e não
  puderam ser baixados (sem rede, ou o Google Drive desconectado) ficam de fora, com aviso.
- As cópias de imagens baixadas de outro dispositivo não têm limite de espaço no
  dispositivo; só saem quando nenhum widget as cita.
- No PDF, caracteres fora do subconjunto latino das fontes (setas, emojis) são trocados por
  equivalentes simples ("->") ou omitidos; sombras e degradês não entram.
- No app instalado, salvar arquivos (backup, PNG, PDF, .bib) usa o "Salvar como" do sistema
  pelo Rust; testado com um Tauri simulado. Confira no primeiro `npm run tauri dev`.
- Colar converte só para os editores ricos; campos de texto simples (Tarefas, Kanban,
  Cornell, Mapa mental) recebem o texto como veio.
- O identificador do app (`io.github.pacekiller.mesa-de-estudos`) é provisório.
- Extensões no app instalado: a política de segurança do Tauri foi ajustada para permitir o
  iframe isolado (`script-src 'unsafe-inline'`), mas isso ainda não foi validado num build
  real. Confira no primeiro `npm run tauri dev`.
- O vigia de travamento depende de o navegador isolar o iframe em outro processo. Onde isso
  não acontece, um laço infinito congela a aba; ao recarregar, a mesa fecha e salva os
  widgets de extensão que estavam abertos.
- A verificação estática do código gera avisos; não prova que uma extensão termina.
- O DOI de um PDF só é encontrado nos metadados ou no texto das duas primeiras páginas; PDFs
  escaneados (imagem, sem texto) não têm DOI legível.
- Leitor de PDF: PDFs com senha não abrem; páginas giradas no próprio PDF saem na exportação
  anotada como se não estivessem giradas; notas exportadas usam a fonte padrão do PDF, então
  caracteres fora do alfabeto latino viram "?".
- Na mesa compartilhada, os widgets PDF mostram só o nome: o arquivo é de quem compartilhou.
- Leitura em voz alta: PDFs escaneados (sem camada de texto) não são lidos; tabelas e
  fórmulas são lidas como texto corrido. A voz neural roda no WebView do app instalado; no
  WebKitGTK (sem WebGPU) ela usa a CPU com uma linha de execução. A voz do sistema pode não
  existir no app instalado no Linux. Os modelos Phonon 40M são de uso não comercial
  (CC BY-NC 4.0).
- Google Agenda: desligada desde a 0.8.0 (`GOOGLE_AGENDA` em `core/google.svelte.ts`). Se
  for religada: sem rede não há eventos do Google (não ficam guardados no dispositivo);
  convites e eventos só podem ser respondidos ou editados no próprio Google Agenda.
- O leitor no app instalado (Tauri) foi testado no navegador; confira no primeiro
  `npm run tauri dev` (pdf.js legacy e WASM no WebKitGTK).
- A Crossref é consultada direto do navegador; sem rede, "Por DOI" e "Completar pelo DOI"
  não funcionam.
- Enviar um PDF ao Google Drive precisa de rede na hora (não entra na fila sem rede, como o
  envio ao servidor). Sem rede, escolha "No servidor da Mesa" no diálogo do Google.
- Na web, a autorização do Google dura cerca de 1 hora e só vive na aba; renovar pede um
  clique (o navegador pode bloquear a janela do Google se ela não vier de um clique).
- O login do Google no app instalado (navegador do sistema, cofre de senhas e o seletor)
  foi testado com um Google simulado e compila com o Tauri, mas ainda não num build real
  conectado ao Google: confira no primeiro `npm run tauri dev`.
- No Linux, o cofre de senhas usa o Secret Service (GNOME Keyring ou KWallet); sem um
  deles ativo, conectar o Google no app instalado falha com uma mensagem.
- Voz só do corpo da página: a separação é heurística (altura repetida, tamanho da fonte,
  número ou símbolo no começo da nota). Foi conferida com sete PDFs reais; no que errar, um
  clique no trecho esmaecido corrige (e fica guardado por página).
- Janelas de widget (app instalado): só foram testadas com um Tauri simulado e pelos testes
  em Rust. No Wayland a posição da janela é do compositor (o app guarda só o tamanho). "Por
  cima" no KDE Wayland usa um script do KWin pelo D-Bus; se ele não confirmar, o app oferece
  uma regra de janela. No GNOME com Wayland, o app só explica como fazer (Alt+Espaço). Sem
  ícone na bandeja (GNOME sem extensão), a mesa não se esconde. Ver o roteiro manual em
  [Como compilar](Como%20compilar.md).
- Copiar com formatação (ABNT, "Copiar com formatação"): no WebKitGTK do Linux, se o
  ClipboardItem falhar, o app usa o evento de cópia; confira no app instalado.
- Pendente (desde a 0.7.0): as extensões aprovadas não recebem as referências da
  bibliografia pela ponte de mensagens (nem a lista das menções `ref@`). Ficaram de fora
  da 0.7.0 de propósito; rever numa versão seguinte, enviando só autor, título e ano.
- Pendente (desde a 0.7.0): as referências citadas com `ref@` não aparecem como nós no
  mapa mental global, que continua só com widgets. A referência mostra quem a cita na lista
  "Citado em". Avaliar numa versão seguinte se o mapa passa a mostrá-las, com a ligação
  automática tracejada.
- Em verificação (desde a 0.8.0): na voz neural, o destaque da frase lida pode se adiantar
  ao áudio depois de alguns trechos, mais perto da troca de página. Foi visto na 0.6.0 e
  ainda vai ser conferido na 0.7.0/0.8.0; se continuar, a correção é fazer o destaque seguir
  o som de fato tocando (evento `playing`) em vez do comando de tocar.
- Modo noturno do leitor: com dois ou mais leitores abertos, o balão da dica aparece só no
  primeiro que abriu, que pode estar atrás de outro widget.

## Histórico por etapa

Da mais recente para a mais antiga.

### 0.8.3: widget Fichamento ABNT

- **Fichamento ABNT** (grupo Escrita), para livros, capítulos, artigos, teses, dissertações,
  TCCs e documentos on-line. Começou como extensão feita com o kit e virou widget interno,
  com os mesmos dados. Cinco abas:
  - **Obra:** os campos mudam com o tipo. Gera a referência pela NBR 6023:2025 (sobrenome em
    maiúsculas, título em negrito, até 3 autores e "et al." opcional com 4 ou mais,
    autor-entidade, entrada pelo título sem autor, [S. l.] e [s. n.], DOI, "Disponível em" e
    "Acesso em") e a chamada autor-data pela NBR 10520:2023, nas duas formas: (Silva, 2020) e
    Silva (2020), com letra para obras do mesmo autor no mesmo ano. Avisa os elementos
    essenciais que faltam. Preenche a partir de uma referência da Bibliografia ou de uma
    entrada BibTeX colada.
  - **Resumo:** contador de palavras com a extensão da NBR 6028:2021 (artigo 100 a 250,
    trabalho acadêmico 150 a 500, outros 50 a 100, resenha sem limite) e palavras-chave no
    formato "Palavras-chave: a; b; c.".
  - **Citações:** diretas (página obrigatória; curta entre aspas ou longa em bloco, automática
    pelo tamanho ou escolhida), indiretas, citação de citação (apud), "grifo nosso",
    "tradução nossa" e comentário. Editar, reordenar e remover com confirmação no widget.
  - **Análise:** tipo de fichamento, assunto, ideias principais, comentário crítico, conexões,
    localização da obra, data e quem fichou.
  - **Ficha:** a ficha montada, com "Copiar ficha" (com negrito, para o Caderno ou um editor
    de texto). O selo mostra o número de citações; "Copiar como…" usa a ficha.
- **Exportação em PDF:** um widget pode marcar o que sai do papel (`data-pdf="skip"`) e o que
  só aparece nele (`data-pdf="only"`). O Fichamento usa isso para exportar a ficha inteira,
  qualquer que seja a aba aberta.
- Regras em `src/lib/fichamento/` (`regras.ts` e `ficha.ts`), testadas com `npm run test:ficha`.

### 0.8.2: seletor de fontes no gerenciador de temas

- **Correção: fontes no gerenciador de temas.** Os campos de fonte eram caixas de texto com
  sugestões do navegador (`datalist`), que só apareciam ao digitar e quase não aparecem no
  WebKitGTK do app instalado no Linux; nos temas prontos ficavam desativados sem explicação.
  Agora cada papel (títulos, texto, notas manuscritas) tem um seletor (`desk/FontPicker.svelte`):
  um botão com a fonte atual escrita nela mesma, que abre uma lista com busca, a padrão, as
  fontes do app e as do computador (no app instalado, lidas na hora; no Chrome e no Edge,
  depois de "Mostrar as fontes do computador"), e a opção de usar um nome digitado. A lista
  se posiciona pela tela e abre para cima quando não cabe embaixo. Nos temas prontos, um aviso
  explica que eles não mudam, com o botão "Duplicar para editar".

### 0.8.1: fórmulas LaTeX (KaTeX) no texto rico

- **Fórmulas (KaTeX)** em todos os campos de texto rico: Caderno, Cards, Repetição
  espaçada, Nota adesiva, Pilha de notas e caixas de texto da Imagem. Digitando:
  `$a^2+b^2=c^2$` vira fórmula na linha e `$$…$$` sozinho num parágrafo vira fórmula em
  bloco ("R$ 10" e "US$20" continuam texto: o `$` de abertura não pode vir logo depois de
  letra ou número nem antes de espaço). O botão ∑ da barra (e Ctrl+Shift+E) abre o editor
  de fórmulas: código LaTeX, na linha ou em bloco, prévia ao vivo, aviso de erro e modelos
  (fração, raiz, índices, somatório, integral, casos, matriz, símbolos, letras gregas). Um
  clique numa fórmula abre para editar ou remover; com texto selecionado, o atalho usa a
  seleção como código.
- Guardado como o código LaTeX no HTML (`<span data-type="inline-math" data-latex="…">` e
  `<div data-type="block-math" …>`, extensão oficial `@tiptap/extension-mathematics`); o
  desenho é refeito ao mostrar, inclusive no texto só de leitura (cards, Repetição espaçada,
  prévia). "Copiar como Markdown" e o texto puro levam `$…$`/`$$…$$`; colar texto com essas
  marcações vira fórmula.
- KaTeX sem comandos que abrem links ou imagens (`trust: false`), erro em vermelho sem quebrar
  a folha, saída também em MathML (leitores de tela). Carregado sob demanda, junto com o
  editor; funciona offline, inclusive no app instalado.
- TipTap atualizado para 3.35.2 (a extensão exige a mesma versão do núcleo).

### 0.8.0: Google só com o Drive, DOI, barra nova, temas e leitor noturno

- **Google só para o Drive** (M1): a Google Agenda foi desligada por um interruptor no
  código (`GOOGLE_AGENDA = false` em `core/google.svelte.ts`). A conexão com o Google pede só
  `openid`, `email` e `drive.file`; o widget Calendário não mostra mais o botão do globo nem
  o painel, e nada é buscado na Calendar API. O que cada calendário guardou da Agenda fica
  intocado, para o caso de religar.
- Quem conectou antes da 0.8.0 ainda tem a permissão de leitura da Agenda. A Mesa avisa uma
  vez (por conta, em cada dispositivo) e oferece **Reconectar sem a Agenda** no diálogo
  **Google Drive**: desconectar revoga a autorização antiga no Google e conectar pede só o
  Drive. No app instalado isso é um clique; na web, o navegador exige um segundo clique em
  "Conectar conta Google". Também é possível tirar o acesso em myaccount.google.com →
  Segurança → Apps de terceiros.
- **Abrir DOI** (M2): um botão com o ícone de link externo abre `https://doi.org/<doi>` da
  referência: na barra da Bibliografia (referência selecionada), no menu do botão direito da
  linha, ao lado do campo DOI no editor e na barra do leitor de PDF de uma referência. Na
  coluna DOI da tabela o próprio texto vira link. O campo aceita o DOI puro, `doi:10.…` e os
  endereços `doi.org` / `dx.doi.org` (`doiUrl()` em `bib/bibtex.ts`, com testes no
  `test:bib`); sem um DOI válido o botão fica desativado.
- **Links externos no app instalado**: o WebView não abria `target="_blank"` de forma
  confiável. Agora todos os links externos (DOI, URL da referência, "Abrir no Drive") passam
  por `abrirLink()` em `core/abrir.ts`: no app instalado, o plugin `tauri-plugin-opener` entrega
  o endereço ao navegador padrão; na web, uma aba nova sem `opener`. Só `https://` é aberto
  (também na permissão do plugin, em `capabilities/default.json`); `http:`, `file:` e outros
  são recusados.
- **Barra superior** (M3): sem o título "Mesa de Estudos"; o seletor de mesa vai para a
  ponta esquerda, logo depois do ☰. Bibliografia, Calculadora, Extensões, Aparência e Backup
  ficam só com ícone (livros, calculadora, peça de quebra-cabeça, paleta e disquete), com o
  nome na dica e para leitores de tela. Mapa global e Organizar não mudam.
- **Barra lateral de widgets** (M3): o menu "+ Widget" virou um painel à esquerda, aberto e
  fechado pelo ☰ (com o número de widgets salvos num selo). Ele empurra a mesa em vez de
  cobri-la, continua aberto depois de criar um widget e lembra, neste dispositivo, se estava
  aberto. Traz os grupos, "Novo" de cada tipo e os salvos para reabrir ou excluir. O atalho
  de acrescentar widget (Ctrl+Alt+N) abre a barra e leva o foco ao primeiro tipo; Esc dentro
  dela fecha. Não aparece no mapa global nem na mesa compartilhada (o ☰ volta à mesa).
- **Temas** (M4): o botão da paleta abre a Aparência. **Tema da conta**: Automático (Claro ou
  Escuro, como o sistema), Claro, Escuro, Sépia, Azul noite, Alto contraste ou um tema
  próprio. **Esta mesa**: o tema, o fundo e a grade de cada mesa (o que ela não escolher vem
  da conta). Trocar de mesa troca as cores; uma janela destacada usa o tema da mesa do widget;
  o mapa global e a mesa compartilhada (de outra pessoa) usam o tema da conta de quem vê.
- **Gerenciar temas**: os prontos não se editam; "Duplicar" cria um próprio, com nome, sete
  cores (as outras são derivadas: painel secundário, texto sobre o destaque, claro ou escuro)
  e as fontes de títulos, texto e notas manuscritas. Um aviso aparece quando o contraste
  fica abaixo do recomendado pela WCAG (4,5:1 para texto). "Usar fontes do computador" lista
  as fontes instaladas: no app instalado pelo comando `fontes_sistema` (crate `fontdb`, só
  leitura, sem administrador); na web, no Chrome e no Edge, pela Local Font Access (pede
  permissão); nos outros navegadores, digita-se o nome. O tema guarda só o nome da fonte: num
  computador sem ela vale a padrão daquele papel, com aviso no gerenciador.
- Onde fica: o tema, o fundo e a grade da conta e os temas próprios em `users.prefs`
  (`appearance` e `themes`); os de cada mesa em `desks.look` (migração
  `1764800000_temas.js`). O backup leva os dois; ao importar, entram os temas próprios que
  faltam e a aparência das mesas que não tinham a sua.
- **Modo noturno no leitor de PDF** (M5): botão Sol/Lua na barra do leitor (Sol = normal, Lua
  = noturno) e atalho Ctrl+Alt+O. O texto preto fica claro e o fundo branco fica cinza escuro
  (#1E1E1E, padrão) ou preto, à escolha no ▾ ao lado do botão. A página é invertida por um
  filtro de CSS (com `hue-rotate`, para links e cores voltarem ao tom) e as fotos e figuras
  que o pdf.js informa (`recordImages`, `page.imageCoordinates`) são repintadas por cima com
  as cores originais. Uma página escaneada (uma imagem cobrindo 85% ou mais) fica como é.
  Desenhos vetoriais (gráficos, tabelas coloridas) invertem junto com o texto.
- O noturno **liga sozinho com o tema escuro** ("Seguir o tema do app", ligado por padrão).
  Nas 3 primeiras aberturas em que isso acontece, um balão aponta o Sol para desligar (no
  máximo um balão por abertura do app; "Entendi" encerra). Clicar no Sol/Lua passa a valer a
  escolha à mão. As preferências ficam no dispositivo e valem para todos os PDFs.
- No noturno o marca-texto clareia em vez de escurecer (`screen`) e os traços de caneta
  invertem (a caneta preta aparece clara); o que a voz pula fica esmaecido em escuro. Nada
  disso muda o arquivo, as anotações gravadas, o "Exportar anotado", a cópia, a voz ou o
  "Enviar para": o canvas da página continua o original, só a exibição muda.

### 0.7.0: camada global, ref@ e ABNT, leitor com menu, voz só do corpo e janelas

- **Camada global** (M1): a Bibliografia vira um painel único da conta, por cima de qualquer
  mesa (os widgets Bibliografia antigos viram atalhos); colunas, ordem e grupos nas
  preferências da conta. PDF e Leitura podem ser destacados da mesa (campo `global`) sem
  recriar o leitor, então a voz não para ao trocar de mesa; até três leitores destacados (o
  de arquivo maior sai, com confirmação). Ctrl+Alt+P esconde e mostra a camada.
- **ref@ e ABNT** (M2): menção a referências (`@[r:chave]`, `<span data-ref>`), mostrada como
  "Silva (2021)" e calculada na hora; o servidor só aceita referências da própria conta.
  Ctrl+clique abre a referência no painel; o editor mostra "Citado em". Gerador ABNT
  NBR 6023:2025 (artigo, livro, capítulo, evento, tese, relatório) e "Copiar ABNT" no leitor
  e na Bibliografia, com HTML e texto e o aviso do que falta. Autor institucional
  (`{{IBGE}}`) é preservado na importação do BibTeX.
- **Leitor** (M3): menu do botão direito (e Shift+F10) com Enviar para Cards, Nota adesiva e
  Caderno (com "— Silva (2021), p. 12" como ref@), Ler a seleção (para no fim), Ler a partir
  daqui e Copiar. Destino com escolha quando há mais de um widget e "último usado". Cards
  podem ir para a Repetição espaçada; menções antigas em código viram clicáveis.
- **Voz só do corpo** (M4): cabeçalhos e rodapés que se repetem, números de página, notas de
  rodapé e chamadas de nota ficam de fora da leitura (opções na barra "Voz…"). O que é pulado
  aparece esmaecido; um clique corrige e a correção fica guardada (anotação `skip`).
  Correção: o destaque da frase lida usava a posição na camada de texto, que desalinhava em
  PDFs com itens vazios.
- **Janelas** (M5, app instalado): "Abrir em janela" em qualquer widget, com a mesa aberta
  (vários monitores) ou escondida (bandeja). Só a janela edita o widget; a mesa recebe as
  alterações. As janelas voltam ao reabrir o app. "Por cima" no Windows, X11 e KDE Wayland.
- **Backup .zip**: as imagens e os PDFs (das referências e dos widgets PDF, inclusive do
  Drive) vão no backup, com as mesmas chaves; um app sem conta recebe a mesa inteira. O
  backup .json antigo continua sendo lido. No app instalado, salvar usa o "Salvar como".

### Depois da 0.5.0: Phonon e maximizar

- **Maximizar** (PDF e Bibliografia): botão no cabeçalho que faz o widget ocupar a área
  visível da mesa, sem fixá-lo; "Restaurar" volta ao tamanho e ao lugar de antes. Arrastar
  ou redimensionar à mão desfaz o maximizado. Outros tipos podem ligar com
  `maximizable: true` no registro.
- **Voz neural trocada**: sai o Supertonic 3, entra o Phonon 40M (Gradium), com um modelo
  para português do Brasil e outro para inglês, 12 vozes em português e 25 em inglês. O
  runtime `phonon-tts` roda num worker (CPU em WebAssembly, ou WebGPU quando há); o ONNX
  Runtime saiu (o app ficou ~40 MB menor). A velocidade agora muda sem mudar o tom.
- Os modelos são restritos no Hugging Face: o servidor os entrega (`server/voz`, rota
  `/api/mesa/voz`, só para contas) ou a pessoa importa a pasta do disco. Ver "Instalar a voz
  neural". O Supertonic guardado nos dispositivos é apagado na primeira abertura.

### Etapa 5: ajustes antes da versão

- **Calendário geral**: no widget Calendário, "Esta mesa" / "Geral" alterna entre os itens
  deste calendário e os de todos os calendários de todas as mesas (cada item mostra a mesa de
  origem). Itens novos entram no calendário desta mesa; remover no geral tira do calendário
  de origem.
- **Só hoje**: recolhe o calendário para o dia de hoje (itens de hoje, "Depois:" com os
  próximos e "Anteriores" com o histórico), encolhendo o widget; "Expandir" volta ao mês e ao
  tamanho de antes. Nada é apagado ao recolher.
- **Calculadora**: botão "Calculadora" no topo. Fica por cima de qualquer mesa, sem pertencer
  a nenhuma (não sincroniza nem entra nos backups). Aceita teclado e o teclado na tela,
  + − × ÷, potência, raiz, parênteses, porcentagem como nas calculadoras de mão
  (200 + 10% = 220) e vírgula decimal; mostra o resultado enquanto se digita, copia o
  resultado e guarda o histórico e a posição neste dispositivo. Testes: `npm run test:calc`.
- **Caderno**: cor do texto (seis cores básicas, legíveis no tema claro e no escuro) e
  "Sem quebra" na barra, para desligar a quebra de linha automática da folha (linhas longas
  rolam para o lado). A opção fica guardada em cada folha.

### Etapa 5, fase 7: leitura em voz alta

- **Ouvir**, na barra do leitor de PDF, abre a leitura em voz alta: Ler/Pausar/Continuar,
  frase anterior e seguinte, Parar. A frase lida fica destacada no PDF e o leitor acompanha
  a leitura (dá para desligar em "Voz…"). Começa no trecho selecionado ou no início da
  página atual.
- **Voz neural (Supertonic 3)**: roda no próprio dispositivo, num Web Worker com o ONNX
  Runtime (WebGPU quando há, senão WebAssembly), em português e inglês, com 10 vozes.
  O texto do PDF não sai do dispositivo. Na primeira vez, o app baixa o modelo (~400 MB),
  que fica guardado no IndexedDB deste dispositivo ("Voz…" → "Remover do dispositivo").
- **Voz do sistema** (Web Speech): sem download, com as vozes que o sistema oferecer;
  escolhe uma voz para português e outra para inglês.
- **Idioma automático por frase**: um resumo em inglês num artigo em português é lido com
  pronúncia inglesa. Também dá para fixar o idioma.
- **Texto limpo para ouvir**: desfaz a hifenização de fim de linha, não lê o número da
  página e não corta frases em abreviações ("Dr.", "et al.", "Fig.", "e.g.").
- **De onde vem o modelo**: do arquivo do Supertonic 3 no Hugging Face, numa revisão fixada.
  A Supertone encerrou as atividades em 2026 e o repositório foi arquivado; por isso o
  Administrador pode apontar um **espelho próprio** em Administração → "Leitura em voz alta".
  Para montar o espelho: `scripts/baixar-voz.sh pasta-do-espelho` e publicar a pasta (com
  CORS liberado) num servidor web.
- Licença do modelo: Open RAIL-M (uso pessoal permitido; não pode ser usado para imitar a voz
  de alguém sem consentimento). O código adaptado do exemplo oficial é MIT.
- Preferências da voz (motor, voz, velocidade, qualidade, idioma) ficam neste dispositivo.
- Testes: `npm run test:tts` (texto: frases, hifenização, idioma).

### Etapa 5, fase 6: Google Agenda (só leitura)

> **Desligada desde a 0.8.0.** O que segue descreve o recurso como era; o código continua no
> projeto, atrás do interruptor `GOOGLE_AGENDA`.

- **No widget Calendário**, o botão do globo abre o painel da Google Agenda: "Mostrar eventos
  da Google Agenda" liga a camada, e a lista de agendas escolhe quais aparecem (de início,
  as que estão visíveis no próprio Google Agenda).
- Os eventos aparecem com a cor da agenda: marcadores nos dias, a lista do dia (horário,
  local e "↗" para abrir no Google Agenda) e os "Próximos". Eventos de dia inteiro e de
  vários dias ocupam cada dia do período; repetições vêm expandidas; cancelados não aparecem.
- **Ocultar no app (⊘)**: esconde o evento só na Mesa, sem mexer no Google. Num evento que
  se repete, o app pergunta se oculta só este ou a série. "Ocultos no app" lista tudo, com
  "Mostrar" e a opção de ver os ocultos riscados no calendário.
- **Só leitura e direto do Google**: a Mesa não cria nem altera eventos. Os eventos vêm do
  Google para o app e ficam só na memória (cache de 5 minutos); o widget guarda apenas a
  escolha de agendas e os ocultos (id e nome, para a lista). Na mesa compartilhada, o
  Calendário vai sem a camada do Google (`compartilhar.js` tira essa configuração).
- No app instalado, os eventos carregam sozinhos. Na web, depois de recarregar a página, o
  calendário mostra "Carregar a Google Agenda" (renovar o acesso abre a janela do Google e
  precisa de um clique). A permissão `calendar.readonly` já era pedida desde a fase 3; se ela
  foi desmarcada na tela do Google, o app pede para conectar de novo.

### Etapa 5, fase 5: leitor de PDF

- **O widget PDF virou leitor**: páginas com texto selecionável, navegação (setas, número
  da página, PgUp/PgDn), zoom (+/−, "Ajustar" à largura) e **Tela cheia** (Esc sai). Ao
  anexar um PDF, o widget cresce para dar espaço à leitura.
- **Ferramentas**: Selecionar (com "Destacar seleção"), Destacar (selecione o texto), Lápis,
  Caneta, Nota (clique na página; o texto abre num balão) e Borracha (clique na anotação),
  em seis cores. "Desfazer" (Ctrl+Z) tira a última anotação feita no leitor.
- **Anotações à parte do PDF** (coleção `annots`): o arquivo não muda e elas sincronizam
  entre os dispositivos como o resto da conta. Para um PDF da bibliografia, elas são da
  referência: voltam se o PDF for vinculado de novo. "Anotações (n)" lista tudo por página.
- **Exportar anotado** baixa uma cópia do PDF com os destaques, traços e notas desenhados
  (pdf-lib). O original fica intacto.
- **Bibliografia → Ler**: clicar no PDF da tabela (ou "Ler", no editor) abre a referência no
  leitor da mesa; se já houver um leitor dela aberto, ele vem para a frente. "Abrir em outra
  aba" continua disponível.
- **Progresso de leitura na referência** (`refs.progress`): o leitor grava a página ao
  navegar, e o total vem do PDF. Só navegar grava: um leitor apenas aberto em outro
  dispositivo não desfaz o progresso. A tabela ganhou a coluna **Leitura** (%).
- **Widget Leitura**: "Vincular a uma referência…" passa a mostrar e editar o progresso dela
  (com "Ler o PDF"); sem vínculo, funciona como antes.
- **DOI pelo texto das páginas**: ao anexar um PDF sem DOI, o app também lê o texto das duas
  primeiras páginas (o DOI costuma estar no cabeçalho ou no rodapé).
- O pdf.js (versão "legacy", com complementos para o WebKitGTK do app no Linux) e o pdf-lib
  só carregam ao abrir ou exportar um PDF. Fontes padrão, CMaps e decodificadores WASM do
  pdf.js vêm junto com o app (`/pdfjs/`, ver `vite.config.ts`), então o leitor funciona sem
  internet. O CSP do Tauri ganhou `'wasm-unsafe-eval'` para esses decodificadores.
- Depois de atualizar o código: `npm install` (dependências novas: `pdfjs-dist`, `pdf-lib`).

### Etapa 5, fase 4: bibliografia

- **Widget Bibliografia** (menu + Widget → Escrita), inspirado no JabRef. A biblioteca é da
  conta (coleção `refs`): todo widget Bibliografia, em qualquer mesa, mostra as mesmas
  referências; o widget guarda só a vista (colunas, ordem, grupo, seleção).
- **Tabela**: colunas escolhidas em "Colunas" (Arquivo, Chave, Autor(es), Título, Ano,
  Periódico/evento, Tipo, DOI, Grupos, Adicionada), ordenação por clique no cabeçalho, busca,
  setas para navegar e Enter (ou duplo clique) para editar.
- **Coluna de arquivo**: `PDF` (verde: com cópia neste dispositivo; tracejado: baixa ao abrir),
  `Drive`, `+` (sem arquivo: clique ou solte um PDF na linha) e `!` (vínculo perdido).
  Clicar abre o PDF.
- **Grupos** à esquerda (tags com scope `bib`), mais as vistas Todas, Sem arquivo,
  Incompletas (faltam campos obrigatórios do tipo, marcadas na tabela) e Sem grupo.
  Duplo clique renomeia um grupo.
- **Editor** em abas: Principal (tipo, chave, campos do tipo, outros campos, grupos,
  "Completar pelo DOI"), Arquivos e links, Comentários e BibTeX (editar o código e aplicar).
- **Entrada**: "Importar BibTeX" (colar uma citação ou escolher um `.bib`) mostra o que foi
  lido, marca o que já existe ou se repete no mesmo texto (mesmo DOI, chave, ou título e
  ano) e as entradas com erro; depois pede o PDF de cada referência importada, uma a uma.
  "Por DOI" cria a referência com os dados da Crossref.
- **Nome do PDF**: com DOI, o próprio DOI com os caracteres proibidos trocados por `_`
  (`10.1038/s41586-020-2649-2` → `10.1038_s41586-020-2649-2.pdf`). Sem DOI, o app procura
  um nos metadados e no texto não comprimido do PDF; se achar, ele entra na referência. Se
  não achar, sugere `Sobrenome_Ano_PalavraDoTitulo.pdf`, que você confirma ou edita.
- Os PDFs vão para o Google Drive ou para o servidor, como no widget PDF (fase 3).
- **Vínculo perdido**: se o PDF sumiu do Drive, o app pergunta se você quer vincular de novo
  ou manter a referência sem arquivo; ela continua, com as citações.
- **Mesa compartilhada**: quem vê a mesa vê as fichas, só para leitura, com o aviso de que
  os PDFs ficam na conta ou no Drive de quem compartilhou (o app não compartilha arquivos).
- "Exportar .bib" exporta a vista atual. O backup leva as referências (sem os PDFs).
- A limpeza diária de arquivos do servidor passa a respeitar os PDFs ligados a referências.
- `npm run test:bib` testa o leitor e a escrita de BibTeX (também no CI).
- Correções: o botão "Abrir" do widget PDF baixava o arquivo além de abrir a aba; e a mesa
  compartilhada quebrava ao abrir se tivesse um widget de Tarefas.

### Etapa 5, fase 3: conexão com o Google (Drive)

- **Menu da conta → Google Drive e Agenda**: cada pessoa conecta a própria conta Google.
  Permissões pedidas: `drive.file` (o app só enxerga os arquivos que ele criou ou que a
  pessoa escolheu no seletor do Drive) e Agenda só leitura (usada na fase 6).
- **A autorização nunca passa pelo servidor da Mesa**, e o Administrador não tem acesso a ela:
  - **app instalado**: o login abre o navegador do sistema e volta para um endereço local
    temporário (`127.0.0.1`), com PKCE. A autorização permanente fica no cofre de senhas do
    sistema (Secret Service no Linux, Credential Manager no Windows, Keychain no macOS); o
    JavaScript só recebe tokens de cerca de 1 hora (`src-tauri/src/google.rs`);
  - **web**: o Google entrega um token de cerca de 1 hora que fica só na memória da aba.
    Renovar usa a sessão Google do navegador e pede um clique.
- **PDFs no Drive**: com a conta conectada, os PDFs novos vão para a pasta
  `Mesa de Estudos/Bibliografia` do Drive (ou para o servidor, conforme a escolha no mesmo
  diálogo). O envio e o download vão direto do app ao Google; o servidor guarda só a ficha
  (`files.storage = drive`), fora da cota. Uma cópia fica no dispositivo.
- **Vincular do Drive** (widget PDF): escolhe um PDF que já está no Drive. Na web, abre o
  seletor do Google; no app instalado, o seletor abre no navegador do sistema, com uma
  autorização à parte só para ler o arquivo escolhido.
- **Vínculo perdido**: se o PDF sumiu do Drive, o app pergunta se você quer vincular de novo
  ou manter o widget sem arquivo (o nome e as citações ficam).
- **Abrir no Drive**: link direto para o arquivo, útil na web sem a autorização ativa.
- Enquanto o projeto Google estiver em modo de teste, a autorização do app instalado vence
  em cerca de 7 dias; a Mesa mostra um aviso com "Conectar de novo".

Como configurar: veja "Configurar o Google" acima.

### Etapa 5, fase 2: arquivos em geral (PDF)

- A coleção `files`, que guardava só imagens, passa a guardar também **PDFs** e a dizer onde
  cada arquivo está (`storage`): `server` (os bytes estão no PocketBase) ou `drive` (só a
  ficha; os bytes ficam no Google Drive da dona, a partir da fase 3). Campos novos: `kind`
  (image ou doc), `name` (nome mostrado e usado no download), `driveId`, `driveLink`, `md5`.
- O servidor confere o tipo pelo conteúdo do arquivo. Limites: imagem até 15 MB; PDF até o
  valor de **PDF no servidor, por arquivo (MB)** nas opções do Administrador (padrão 30 MB).
  Os bytes contam na cota da conta; fichas do Drive não contam.
- A fila de envio sem rede, a cota, a limpeza diária e a cópia no dispositivo valem para
  qualquer tipo. Um PDF baixado uma vez abre sem rede.
- **Widget PDF** (menu + Widget → Escrita): escolher ou soltar um PDF, ver onde ele está
  (só neste dispositivo, na fila, na conta, com cópia aqui), abrir e baixar com o nome
  guardado. Na fase 5 ele ganha o leitor com anotações.
- O backup continua levando só as imagens: PDFs ficam na conta (ou, depois, no Drive).

### Etapa 5, fase 1: barra de ferramentas ocultável

- **Esconder a barra de ferramentas** de um widget pelo botão de barra no cabeçalho, nos tipos
  que têm barra: Nota adesiva, Notas incorporadas, Cards, Caderno, Repetição espaçada e
  Imagem. O cabeçalho (barra de título) fica sempre visível.
- Com a barra visível, o botão aparece ao passar o mouse, como o de fixar; com a barra
  escondida, ele fica à vista e destacado.
- **Ctrl+Alt+B** (personalizável na tela de atalhos) mostra por um momento a barra escondida do
  widget em foco; ela volta a esconder quando o foco sai do widget. Os atalhos de formatação
  funcionam com a barra escondida.
- A escolha é de cada widget e sincroniza com a conta (campo `widgets.toolsHidden`). Em
  **Aparência**, "Widgets novos com a barra de ferramentas visível" define como os novos nascem.
- Widgets anteriores a esta fase continuam com a barra visível.

### Etapa 4, fase 5: importação com merge e backup com imagens (parte 3)

- **Backup (versão 4)** leva as mesas, todos os widgets, a Gaveta, o mapa global e, se
  marcado, as imagens citadas pelos widgets (do dispositivo ou baixadas da conta).
- **Importar não substitui mais nada.** Entra o que não existe (mesas e widgets apagados
  voltam); o que já está igual é ignorado; e os conflitos abrem uma revisão lado a lado, com
  as diferenças marcadas por palavra (jsdiff):
  - a mesma chave com conteúdo diferente (outra versão do mesmo widget);
  - outro widget do mesmo tipo e título (o mesmo widget vindo de outra conta).
  Em cada um: manter o atual, usar o importado ou manter os dois (o importado entra como
  "(importado)"); há botões para escolher o mesmo em todos. Cancelar não muda nada.
- **Listas da conta:** ideias, itens e ligações do mapa entram se faltam; com a mesma chave
  vale a versão mais recente. Tags com o mesmo nome viram a mesma tag.
- **Imagens importadas** mantêm a chave (os widgets continuam citando a mesma imagem). Com
  conta, entram na fila de envio; se o servidor já tem a imagem, o envio só confirma.
- Backups das versões 1 a 3 continuam sendo aceitos (os sem mesas entram na principal).

### Etapa 4, fase 5: PDF vetorial por widget (parte 2)

- **Exportar em PDF** no menu de copiar da moldura (agora em todos os widgets). O PDF tem o
  título do widget, a mesa e a data, e o conteúdo inteiro: o que estava com rolagem é aberto,
  e conteúdo longo continua em outras páginas A4, sem cortar linha de texto.
- **Vetorial e legível.** O texto é texto de verdade (selecionável e pesquisável) com as
  fontes do app embutidas; fundos, bordas, marcadores de lista e os traços do Mapa mental e do
  Foco são vetores. Imagens coladas e desenhos à mão entram como imagem. O widget é copiado
  para fora da tela no tema claro, sobre fundo branco; botões, barras e campos vazios saem;
  campos preenchidos viram texto; texto, traços e bordas claros demais escurecem, e
  preenchimentos claros mantêm a cor.
- **Fontes.** O jsPDF precisa de TTF: os WOFF do Fontsource (os mesmos da tela) são
  convertidos no navegador na hora de exportar (`src/lib/pdf/fonts.ts`). O módulo do PDF e as
  fontes só carregam na primeira exportação. O PDF do widget Imagem passou a usar as mesmas
  fontes embutidas.
- **Extensões.** A mesa pede o conteúdo à extensão pela ponte de mensagens; a extensão
  responde com `export(dados)` → `{ svg }` (vetorial) ou `{ png }`. Sem resposta, o PDF leva
  um aviso no lugar. O kit (`kit-extensao/src/main.js`) traz um exemplo.

### Etapa 4, fase 5: amigos e mesas compartilhadas (parte 1)

- **Amigos.** Conta → Amigos: pedido pelo e-mail de quem já tem conta no servidor; a outra
  pessoa aceita ou recusa; qualquer um dos dois desfaz. Se os dois pedem, a amizade vale.
- **Compartilhar uma mesa** (botão de compartilhar no seletor de mesas): escolhe-se o amigo e
  a validade (1, 7 ou 30 dias, uma data ou permanente). A dona vê com quem está
  compartilhada, revoga quando quiser e vê o histórico. Desfazer a amizade revoga tudo
  entre os dois; excluir a mesa também.
- **Quem recebe** vê a mesa em "Compartilhadas comigo", no seletor, com uma faixa de
  somente leitura: sem mover, editar, fechar ou exportar. Atualiza ao vivo. Pode sair do
  compartilhamento. Menções a widgets de outras mesas aparecem como "não compartilhado";
  widget de extensão que o amigo não tem aparece como aviso; extensões em avaliação, widgets
  salvos e permanentes de outras mesas ficam de fora.
- **Servidor.** Coleções `friendships`, `desk_shares` e `share_audit` (só o servidor
  escreve). As regras de leitura de `widgets`, `desks` e `files` não mudaram: o amigo lê a
  mesa pelas rotas `/api/mesa/shared/{id}` e `/api/mesa/shared/{id}/file/{chave}`, que
  conferem amizade aceita, validade e o que pode aparecer, e respondem 404 em qualquer
  outro caso. O "ao vivo" é um aviso pelo tempo real (tópico `mesa_share`) mandado só para
  as conexões do amigo; o app então busca a mesa de novo. Vencidos saem a cada 10 minutos
  (e a leitura já os recusa na hora).

### Etapa 4, fase 4: organização (parte 3, notas, Gaveta e mapa global)

- **Incorporar notas.** No menu "+", "Incorporar notas (n)" junta as notas adesivas abertas
  da mesa num só widget, com ‹ ›, "2 de 5" e a cor de cada nota. Nunca entram notas de
  outras mesas nem permanentes (eles aparecem em várias mesas; tirá-los daqui os tiraria de
  todas). "Desagrupar" devolve cada nota à mesa com a mesma chave: quem citava uma nota
  passa a apontar para o bloco enquanto ela está nele, e volta para a nota depois.
- **Gaveta de ideias.** As ideias são da conta e aparecem em qualquer Gaveta, de qualquer
  mesa. Cada ideia tem tags e uma tag fixa com a mesa onde nasceu; cada Gaveta filtra por
  tags e pela mesa. Ideia nova entra com as tags do filtro ativo. O texto aceita menções
  (`@`), mas uma ideia não é widget: ela não aparece em "quem me cita".
- **Mapa mental global** (botão "Mapa global" ou Ctrl+Alt+G). Tela própria, fora das mesas.
  Cada item aponta para um widget de qualquer mesa; dois cliques abrem a mesa e destacam o
  widget. Ligações feitas à mão ("Ligar") são contínuas e se apagam (Delete); as que vêm
  das menções entre widgets são tracejadas e cinzas e só somem quando a menção some. Tags
  do mapa têm cor e grupo (`tag / grupo` ao acrescentar) e destacam os itens que as têm.
  Widget excluído aparece como "widget removido".
- **Servidor.** Coleções `ideas`, `tags`, `map_items` e `map_links`, isoladas por conta,
  com limite por conta; tag fixa não se apaga. Todas usam o módulo de coleção sincronizada.
- **Backup** na versão 3, com ideias, tags e o mapa global.

### Etapa 4, fase 4: organização (parte 2, menções entre widgets)

- **Citar outro widget.** Em qualquer campo de texto, `@` abre uma lista filtrável dos
  widgets de todas as mesas (os da mesa aberta primeiro); setas e Enter escolhem. A menção
  aparece como `@widget:[Mesa]:[Tipo]:[Nome]` e, com `:número` no fim da busca, aponta uma
  linha: `@widget:[Mesa]:[Tipo]:[Nome]:[3]`.
- **Por baixo, a chave.** No texto rico a menção é um elemento próprio
  (`<span data-mention="chave" data-line="3">`); nos campos simples fica `@[w:chave:3]`.
  O nome mostrado é sempre o atual: renomear ou mover não quebra a menção.
- **Abrir o citado.** Ctrl+clique na menção abre a mesa do widget, o traz para a frente e o
  destaca (a linha também, se houver). Onde o texto só é mostrado, como nos cartões do
  Kanban e nos eventos do Calendário, basta o clique.
- **Quem me cita.** Selo `↩ n` na moldura; o clique lista quem cita e leva até ele.
- **Widget removido.** Se outro widget o cita, fica só o nome (`gone`), e a menção mostra
  "widget removido". Numa cadeia W1 → W2 → W3, ao excluir W2 o app pergunta se W1 herda
  (passa a apontar para W3); excluindo vários de uma vez (uma mesa, por exemplo), pergunta
  uma vez só. O removido sai de vez quando ninguém mais o cita, direto ou por herança.
- **Permanente de mesa excluída.** A origem passa para a mesa que mais o cita (empate ou
  nenhuma citação: a principal).
- **Campo de menções.** Cada widget guarda as chaves que cita (`mentions`), recalculadas a
  cada gravação. O servidor limpa a lista e deixa de fora as extensões ainda não aprovadas:
  o widget delas não cita ninguém e ninguém as cita.
- **Copiar como** WhatsApp, Markdown ou formatado leva a menção em texto, com os nomes atuais.

### Etapa 4, fase 4: organização (parte 1, mesas e permanentes)

- **Várias mesas, uma aberta por vez.** O seletor ao lado do nome do app (ou Ctrl+Alt+M)
  troca, cria, renomeia, duplica e exclui mesas. Ctrl+Alt+PageUp e Ctrl+Alt+PageDown passam
  para a mesa anterior e a próxima. Cada dispositivo lembra a última mesa aberta.
- **Mesa principal.** Tem a chave fixa `principal` e não pode ser excluída (o servidor
  confere). Widgets anteriores à fase 4 ficam nela, e um widget de mesa que não existe mais
  aparece nela.
- **Excluir uma mesa** leva os widgets dela, abertos e salvos. Os permanentes criados nela
  continuam: a origem passa para a mesa principal (quando as menções chegarem, para a mesa
  que mais os menciona). Se o permanente já tinha um ajuste na mesa nova, esse ajuste vira a
  posição de origem.
- **Duplicar uma mesa** copia os widgets dela. Os permanentes não são copiados, mas a cópia
  herda o ajuste e a ocultação que eles tinham na mesa original.
- **Widget permanente.** O pino na moldura (aparece ao passar o mouse) faz o widget aparecer
  em todas as mesas, na posição da mesa de origem. Mover ou redimensionar em outra mesa
  guarda um ajuste só daquela mesa. Fora da origem, fechar só oculta ali (reabre pelo menu
  "+") e não há exclusão definitiva; ligar e desligar o pino também só na origem. Desligar
  descarta os ajustes e as ocultações.
- **Sincronização.** As mesas usam um módulo genérico de coleção (`coll.svelte.ts`), com
  pendências sem rede, cópia local e tempo real; Gaveta, tags e mapa global vão usar o mesmo
  módulo. O tempo real dos widgets acompanha só a mesa aberta e os permanentes; ao trocar
  de mesa, os widgets dela são conferidos com o servidor.
- **Backup** na versão 2, com as mesas. Um backup antigo (sem mesas) é importado inteiro na
  mesa principal.
- **Servidor.** Coleção `desks` (dona, chave, nome, ordem), no máximo 50 por conta. Em
  `widgets`: `desk`, `permanent`, `hiddenIn` e `places`.

### Etapa 4, fase 3: imagens

- **Imagens guardadas à parte.** O widget guarda só a chave da imagem. Sem conta, os bytes
  ficam no IndexedDB do dispositivo; com conta, sobem para a coleção `files` do servidor
  (arquivo protegido: só a dona baixa, com token de curta duração) e entram na cota de dados
  da conta. Imagens com o lado maior acima de 3200 px são reduzidas antes de guardar; o
  limite por arquivo é 15 MB.
- **Sem rede.** Imagem colada sem conexão fica na fila do dispositivo e sobe sozinha quando a
  rede volta. Outro dispositivo baixa a versão de tela (até 1600 px de largura) e guarda uma
  cópia para abrir sem rede; exportar usa sempre o original.
- **Barra no rodapé.** Mostra o espaço usado (na conta, com o limite) e o progresso do envio;
  um clique abre o detalhe e a lista do que falta subir, com o motivo de cada recusa e
  "Tentar de novo".
- **Imagens no Caderno.** Colar, arrastar ou o botão "Imagem"; um puxador no canto muda a
  largura. "Copiar como" marca a posição com `[imagem]`.
- **Widget Imagem.** Imagem por baixo e uma camada de anotações por cima, guardada em JSON
  no widget (cada traço e caixa de texto pode ser apagado ou desfeito depois):
  - lápis fino; marca-texto largo, de ponta reta, que não escurece onde se sobrepõe; caneta
    com ponta redonda, chanfrada, quadrada ou pincel, com espessura pela pressão da caneta
    digital ou, no mouse, pela velocidade;
  - caixas de texto com negrito, itálico, sublinhado, tachado, fonte e tamanho;
  - cinco cores sugeridas, HEX, paleta do sistema e as últimas cores usadas;
  - borracha (apaga o traço inteiro), desfazer e refazer (Ctrl+Z, Ctrl+Y), zoom (Ctrl+roda,
    botões, "Ajustar") e mover (ferramenta Mover, botão do meio ou espaço + arrastar);
  - exportar em PNG (tamanho original) e PDF (a imagem com os traços, e o texto das caixas
    como texto de verdade, que se seleciona e se busca).
- **Limpeza.** Imagens que nenhum widget cita há mais de 7 dias são apagadas: no servidor,
  todo dia às 04:10 (o Administrador também pode rodar `POST /api/mesa/files/cleanup`); no
  dispositivo, ao abrir a mesa.

### Etapa 4, fase 2: editor rico

- **Editor novo (TipTap).** Caderno, notas adesivas e cards (frente e verso, inclusive na
  Repetição espaçada) usam o mesmo editor (`src/lib/rich/`), carregado só quando um widget
  de texto aparece pela primeira vez.
- **Caderno.** Tab recua o parágrafo e, numa lista, desce um nível (Shift+Tab volta; Esc
  sai do editor). Listas com "•", "-", "1.", "a)" e checkbox; digitar `- `, `* `, `1. `,
  `a) ` ou `[ ] ` no início da linha cria a lista. Fonte, tamanho e marca-texto continuam.
- **Migração.** O HTML do editor antigo (fontes, tamanhos, marca-texto, uma `<div>` por
  linha) é convertido na primeira abertura e gravado de volta; a versão anterior fica no
  widget por 30 dias, com "Ver a anterior", "Restaurar" e "Dispensar". Notas e cards eram
  texto puro: a conversão não perde nada, então não guarda cópia.
- **WhatsApp e Markdown.** Colar texto com `*negrito*`, `_itálico_`, `~tachado~`, listas e
  ``` monoespaçado ``` (WhatsApp) ou Markdown (títulos, `**`, `~~`, `==`, `- [ ]`) vira
  formatação; o dialeto é detectado sozinho e Ctrl+Shift+V cola sem converter. O botão de
  copiar na moldura copia o widget como WhatsApp, Markdown ou com formatação (Caderno,
  notas, cards, Repetição espaçada, Tarefas, Kanban, Notas Cornell e Mapa mental).
- **Atalhos personalizáveis.** A tecla `?` (ou o botão `?` da barra) abre a tela de atalhos:
  cada ação pode receber outra combinação, a tela avisa quando ela já pertence a outra ação
  (e oferece trocar) ou costuma ser do sistema, e recusa teclas sozinhas que atrapalhariam a
  escrita. Letras e números valem pela posição da tecla, então Ctrl+Shift+7 funciona igual no
  ABNT2. Os atalhos ficam no dispositivo e, com conta, em `users.prefs.shortcuts`.
- **Tipos de widget** ganharam dois ganchos opcionais: `migrate(data)` converte dados de
  versões anteriores (a mesa grava o resultado) e `toHtml(data)` alimenta o "Copiar como".

### Etapa 4, fase 1: fundações

- **Armazenamento local em IndexedDB.** A mesa sem conta, a cópia para abrir sem rede, as
  pendências e as extensões locais saem do `localStorage` e vão para o IndexedDB
  (`src/lib/core/localstore.ts`), sem o limite de cerca de 5 MB. Os dados das versões
  anteriores são migrados sozinhos na primeira abertura.
- **Identificador do widget por conta.** Cada widget tem uma chave (`key`) única dentro da
  conta; a chave completa é conta + chave. O id do registro fica só no servidor, então um
  backup de outra conta nunca colide. Widgets existentes recebem `key = id` na migração.
- **Menu "+".** Um só botão (ou Ctrl+Alt+N) abre todos os tipos de widget, em grupos; os
  salvos de cada tipo aparecem ali, para reabrir ou excluir de vez.
- **Fechar com detecção de alterações.** Widget intocado fecha sem perguntar; alterado e
  nunca salvo pergunta se salva; com versão salva, fecha guardando, e a exclusão definitiva
  só acontece pela lixeira do menu "+".
- **Selo de contagem na moldura.** Tarefas mostra as abertas; Repetição espaçada, os cards
  para revisar agora. Qualquer tipo pode informar um selo (`badge` em `registerWidget`).
- **Aparência.** Cor de fundo da mesa (sugestões, HEX ou paleta) e grade ligada ou não; com
  conta, fica nas preferências da conta (`users.prefs`).
- **PgUp e PgDown** com o foco num widget rolam só o widget, inclusive nas extensões.

### Etapa 3: sincronização, administração e distribuição

**Sincronização**

- O que ainda não chegou ao servidor fica guardado no dispositivo e sobe quando a rede
  volta, mesmo depois de fechar e reabrir a aplicação.
- A última mesa conhecida fica em cópia local: o app instalado abre a mesa da conta sem rede.
- Alterações feitas em outro dispositivo da mesma conta aparecem ao vivo. Em caso de
  conflito no mesmo widget, vale a alteração mais recente.

**Administração** (Conta > Administração, só o Administrador)

- Cadastro aberto, só com convite ou fechado. Convites valem 7 dias e servem uma vez.
- Exigir e-mail confirmado para gravar. Requer o envio de e-mails configurado no painel do
  PocketBase (Settings > Mail settings).
- Cotas por conta: número de widgets (padrão 300) e total de dados (padrão 50 MB).
- Backup automático diário do banco às 03:00, mantendo os 7 últimos, em
  `server/pb_data/backups`. Ajuste ou envie para S3 no painel (Settings > Backups).

**Distribuição**

- `.github/workflows/ci.yml`: tipos, build e teste das regras do servidor a cada push.
- `.github/workflows/release.yml`: ao empurrar uma tag `v*`, gera instaladores para Linux e
  Windows e cria um rascunho de release.

```bash
npm version 0.3.1          # atualiza package.json e cria a tag v0.3.1
git push --follow-tags
```

A versão do app instalável vem de `package.json`. Para commits e tags assinados, use
`npm version --sign-git-tag` com `commit.gpgsign` ligado.

### Etapa 2: extensões

Um widget novo pode ser instalado como extensão: um arquivo `.js` (em geral um componente
Svelte compilado com o kit em `kit-extensao/`) enviado pelo botão **Extensões**.

- **Isolamento, sempre:** a extensão roda num iframe com `sandbox`, sem rede e sem acesso à
  página, aos outros widgets ou ao armazenamento do navegador.
- **No envio:** verificação estática do código e teste de carga; o que trava é recusado.
- **Em uso:** sinal de vida a cada segundo; 5 segundos sem resposta fecham o widget à força
  (o conteúdo fica salvo) e, na reincidência, a extensão vai para quarentena.
- **Uso limitado até a aprovação:** 2 widgets abertos e 16 KB de dados por widget. O servidor
  confere esses limites a cada gravação.
- **Avaliação:** todo envio entra na fila do Avaliador, que lê o código e aprova ou recusa.
- **Compartilhamento:** só com permissão do dono e arquivo de licença, no envio ou depois.
- **Retirada:** o dono retira do catálogo quando quiser; quem instalou antes continua com a
  própria cópia.
- **Auditoria:** quem enviou, quando, compartilhamento, retirada e decisões. Só o servidor
  escreve nesse histórico.

As extensões valem a partir do próximo carregamento da página. Sem conta, ficam só no
dispositivo, sempre em uso limitado.

### Etapa 1: a mesa e os widgets básicos

- Mesa com posição livre, empilhamento, organizar, backup em arquivo.
- Onze widgets: nota adesiva, cards de leitura rápida, mapa mental, caderno pautado,
  cronômetro/alarme, tarefas, progresso de leitura, repetição espaçada, notas Cornell,
  calendário de revisões e kanban.
- Fechar com detecção de alterações; widgets salvos reabrem pelo menu "+".
- Três modos de uso: sem conta (dados no dispositivo), com conta (dados no servidor) e
  app instalado apontando ou não para um servidor.
- Papéis no servidor: Leitor, Usuário, Avaliador e Administrador.

## Licença

GPL v3. Veja `LICENSE`.
