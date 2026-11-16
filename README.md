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
- Sete widgets: nota adesiva, cards de leitura rápida, mapa mental, caderno pautado,
  cronômetro/alarme, tarefas e progresso de leitura.
- Fechar perguntando se salva; widgets salvos reabrem pelo menu do seu tipo.
- Três modos de uso: sem conta (dados no dispositivo), com conta (dados no servidor) e
  app instalado apontando ou não para um servidor.
- Papéis no servidor: Leitor, Usuário, Avaliador e Administrador.

A etapa 2 traz as extensões (envio, isolamento, avaliação, catálogo, auditoria). O protótipo
e a documentação do formato de extensão servem de especificação.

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
npm run test:server    # 23 conferências das regras de acesso, num banco temporário
```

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
    session.svelte.ts      servidor, login, papel da conta
    seed.ts                widgets de exemplo da primeira abertura
  lib/desk/                barra, superfície e moldura dos widgets
  lib/widgets/             um componente por tipo + index.ts com os registros
  lib/auth/                login e diálogos (backup, usuários, servidor)
server/
  pb_migrations/           papéis e coleção de widgets, com as regras de acesso
  pb_hooks/                primeira conta vira Administrador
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
  component: MeuWidget
});
```

## Papéis

| Papel | Pode |
| --- | --- |
| Leitor | Usar a mesa só no próprio dispositivo; o servidor recusa gravações |
| Usuário | Guardar a própria mesa no servidor |
| Avaliador | Como Usuário; na etapa 2, avalia extensões |
| Administrador | Definir o papel das outras contas (Conta > Usuários e papéis) |

As regras ficam no servidor (`server/pb_migrations`): ninguém muda o próprio papel, e cada
conta só lê e altera os próprios widgets.

## Limites conhecidos da etapa 1

- Com conta, a mesa precisa de conexão: não há fila de alterações feitas sem rede.
- A mesma conta aberta em dois dispositivos ao mesmo tempo não se atualiza ao vivo;
  vale a última gravação de cada widget.
- O cadastro é aberto e não exige confirmação de e-mail. Para restringir, ajuste a regra
  de criação de `users` ou configure o envio de e-mails no painel do PocketBase.
- O identificador do app (`io.github.pacekiller.mesa-de-estudos`) e a ausência de licença
  no repositório são escolhas provisórias.
