# Mesa de Estudos

Dashboard de estudos modular: uma mesa livre onde você acrescenta, arrasta, redimensiona
e sobrepõe widgets. Funciona como aplicação web, como app instalável (Linux e Windows) e
com servidor para vários usuários, cada um com a sua mesa, sem leitura cruzada.

| Camada | Tecnologia |
| --- | --- |
| Interface | Svelte 5 + TypeScript + Vite |
| App instalável | Tauri 2 |
| Servidor | PocketBase 0.40 (um executável, banco SQLite) |

## Etapa 1 (este código)

- Mesa com posição livre, empilhamento, organizar, backup em arquivo.
- Onze widgets: nota adesiva, cards de leitura rápida, mapa mental, caderno pautado,
  cronômetro/alarme, tarefas, progresso de leitura, repetição espaçada, notas Cornell,
  calendário de revisões e kanban.
- Fechar com detecção de alterações; widgets salvos reabrem pelo menu "+".
- Três modos de uso: sem conta (dados no dispositivo), com conta (dados no servidor) e
  app instalado apontando ou não para um servidor.
- Papéis no servidor: Leitor, Usuário, Avaliador e Administrador.

## Etapa 2: extensões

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

## Requisitos

- Node.js 20 ou mais recente.
- Para o servidor: `curl` e `unzip` (o script baixa o PocketBase).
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

A primeira conta criada vira **Administrador**; as seguintes entram como **Usuário**.
O painel do PocketBase fica em `http://127.0.0.1:8090/_/` (crie o superusuário com
`./server/pocketbase superuser upsert EMAIL SENHA --dir server/pb_data`).

### Verificações

```bash
npm run check          # tipos (svelte-check + tsc)
npm run test:server    # 99 conferências das regras de acesso, num banco temporário
```

## Etapa 4, fase 2: editor rico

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

## Etapa 4, fase 1: fundações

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

## Etapa 3: sincronização, administração e distribuição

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

## Publicar na web

O PocketBase serve a aplicação e a API na mesma origem:

```bash
npm run build
./server/pocketbase serve mesa.exemplo.org \
  --dir server/pb_data --migrationsDir server/pb_migrations \
  --hooksDir server/pb_hooks --publicDir dist
```

Com um domínio como argumento, o PocketBase emite o certificado HTTPS sozinho.
Faça cópia de segurança de `server/pb_data`: é ali que ficam contas e mesas.

## App instalável

```bash
npm run tauri dev      # desenvolvimento
npm run tauri build    # instaladores em src-tauri/target/release/bundle/
```

O app guarda a mesa no dispositivo. Para usar uma conta, informe o endereço do servidor
em Conta > Servidor. Cada sistema é compilado nele mesmo (Windows no Windows).

## Estrutura

```
src/
  App.svelte               decide entre login e mesa; escolhe onde a mesa é guardada
  lib/core/
    types.ts               WidgetRec, WidgetDef, papéis, Backend
    registry.svelte.ts     tipos de widget registrados
    desk.svelte.ts         estado da mesa, ações e gravação agrupada
    backend.ts             LocalBackend (dispositivo) e PocketBackend (servidor)
    session.svelte.ts      servidor, login, papel da conta, opções e convites
    shortcuts.svelte.ts    atalhos de teclado personalizáveis
    sync.ts                pendências sem rede, cópia local e atualização ao vivo
    seed.ts                widgets de exemplo da primeira abertura
  lib/desk/                barra, superfície, moldura dos widgets e tela de atalhos
  lib/rich/
    editor.ts              editor TipTap (carregado sob demanda), listas, recuo e atalhos
    RichText.svelte        campo de texto rico usado pelos widgets
    convert.ts             limpeza de HTML, WhatsApp/Markdown nos dois sentidos, editor antigo
  lib/widgets/             um componente por tipo + index.ts com os registros
  lib/auth/                login e diálogos (backup, usuários, servidor)
  lib/ext/
    sandbox.ts             documento do iframe isolado, verificação e teste de carga
    watch.ts               vigia de travamento das extensões em execução
    exts.svelte.ts         extensões instaladas e chamadas ao servidor
    ExtWidget.svelte       widget que hospeda uma extensão
    ExtManager.svelte      tela Extensões (minhas, catálogo, avaliação, auditoria)
server/
  pb_migrations/           papéis, widgets, extensões, instalações e auditoria
  pb_hooks/
    papeis.pb.js           cadastro: primeira conta Administrador, convites, cadastro fechado
    admin.pb.js            configuração pública e geração de convites
    extensoes.pb.js        rotas /api/mesa/ext e limites dos widgets de extensão
    mesa.js                funções compartilhadas pelos hooks
kit-extensao/              projeto modelo para escrever uma extensão em Svelte
src-tauri/                 casca do app instalável
scripts/                   baixar o PocketBase; testar as regras do servidor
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
- Um app da fase 1 ainda aberto em outro computador não entende as notas e os cards
  convertidos para texto rico: atualize todos os dispositivos juntos.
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

## Licença

GPL v3. Veja `LICENSE`.
