# Como compilar

Comandos para compilar e testar a Mesa de Estudos localmente. Rode tudo na pasta do projeto.

```bash
cd ~/Projetos/Dashboard_Estudos
npm install              # na primeira vez e depois de puxar mudanças com dependências novas
```

Requisitos: Node.js 22 ou mais recente; para o app instalado, Rust e as dependências de
sistema do Tauri 2 (no Linux, entre outras, `webkit2gtk-4.1`;
veja https://tauri.app/start/prerequisites/).

## Versão web (servida pelo PocketBase)

```bash
npm run build            # gera a interface em dist/
npm run server:get       # só na primeira vez: baixa o PocketBase para server/pocketbase
npm run server           # sobe o servidor em http://127.0.0.1:8090, que também serve dist/
```

Para desenvolver com recarga automática, deixe `npm run server` aberto e rode, em outro
terminal:

```bash
npm run dev              # interface em http://localhost:5173 (encaminha /api ao servidor)
```

## App instalado (Tauri)

```bash
npm run tauri dev        # abre o app para testar, sem gerar instalador
npm run tauri build      # instaladores em src-tauri/target/release/bundle/
```

Com `"targets": "all"` em `src-tauri/tauri.conf.json`, o build gera de uma vez todos os
formatos do sistema (no Linux: .deb, .rpm e .AppImage). Cada sistema é compilado nele mesmo
(o instalador do Windows sai de um Windows).

## Conferências antes de uma versão

As mesmas do CI (`.github/workflows/ci.yml`):

```bash
npm run check            # tipos (svelte-check + tsc)
npm run test:bib         # leitor de BibTeX
npm run test:tts         # texto da leitura em voz alta
npm run test:calc        # calculadora
npm run test:server      # regras de acesso do servidor, num banco temporário
```

Tudo numa linha:

```bash
npm run check && npm run test:bib && npm run test:tts && npm run test:calc && npm run test:server
```

Antes de uma versão, vale abrir o app com `npm run tauri dev` e testar o leitor de PDF e a
leitura em voz alta (voz neural), que ainda não foram validados no WebKitGTK do Linux.

## Modelo de voz (opcional, para testar a voz neural)

O app baixa o modelo sozinho na primeira vez que a voz neural é usada. Para ter uma cópia
local (para testes ou para montar um espelho no servidor):

```bash
scripts/baixar-voz.sh                  # ~400 MB em .tts-model/ (ignorada pelo Git)
scripts/baixar-voz.sh pasta-do-espelho # ou noutra pasta, para publicar como espelho
```

## Lançar uma versão

O workflow `.github/workflows/release.yml` gera os instaladores de Linux e Windows e um
rascunho de release no GitHub quando uma tag `v*` chega ao repositório. A versão do app vem
de `package.json`.

```bash
npm version 0.5.0 --sign-git-tag   # atualiza package.json, cria o commit e a tag v0.5.0 assinados
git push --follow-tags
```

Para o commit da versão também sair assinado, deixe `commit.gpgsign` ligado no Git.
