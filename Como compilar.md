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

No Linux, o ícone na bandeja (0.7.0, para esconder a mesa) usa a libayatana-appindicator:
para compilar, `libayatana-appindicator3-dev` (já está no workflow de lançamento). Sem ela no
sistema, o app abre normalmente, só não oferece esconder a mesa.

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

## Widgets em janela própria (roteiro manual)

As janelas de widget (`src-tauri/src/janelas.rs`, `src/lib/float/`) dependem do sistema de
janelas e não dá para testá-las no navegador; `cargo test` cobre só as partes puras (rótulo,
título, monitor, script do KWin e edição do `kwinrulesrc`). Antes de uma versão, com
`npm run tauri dev`, em Windows 11, KDE Plasma 6 (Wayland e X11) e, se der, GNOME:

1. "Abrir em janela" num PDF: a janela abre sem moldura, com a barra do widget. Arrastar pela
   barra, redimensionar pela alça do canto, minimizar.
2. Levar a janela para o segundo monitor e anotar na mesa, no outro, com a voz lendo na janela.
3. Menção ao widget na mesa: Ctrl+clique foca a janela.
4. "Por cima": no Windows e no X11 a janela fica por cima na hora. No KDE Wayland o script do
   KWin liga "manter acima"; se não confirmar, o app oferece a regra de janela (confira em
   Configurações do sistema → Regras de janelas que as suas outras regras continuam lá).
   Desligar "Por cima" tira a regra. No GNOME aparece a instrução (Alt+Espaço).
5. "Abrir em janela e esconder a mesa": a mesa some e o ícone da Mesa aparece na bandeja;
   clicar no ícone, ou "Mesa" na barra da janela, traz a mesa. Fechar a última janela com a
   mesa escondida também a traz.
6. Fechar o app com janelas abertas e abrir de novo: as janelas voltam (no Wayland, com o
   tamanho; a posição é o KDE quem decide). Desconectar o segundo monitor: a janela abre no
   principal.
7. Alt+F4 na janela: o widget volta à mesa com o que foi escrito.

## Voz neural (Phonon 40M)

Os modelos são restritos no Hugging Face e de uso não comercial (CC BY-NC 4.0). Com a sua
conta, aceite os termos em https://huggingface.co/gradium/phonon-40m-pt e
https://huggingface.co/gradium/phonon-40m-en, crie um token de leitura e rode:

```bash
HF_TOKEN=hf_xxx scripts/baixar-voz.sh             # ~160 MB em .tts-model/phonon (ignorada pelo Git)
HF_TOKEN=hf_xxx scripts/baixar-voz.sh server/voz  # para o servidor entregar a voz às contas
```

Com a pasta em `.tts-model/phonon`, use "Ouvir" → "Importar do disco…" no app. Com ela em
`server/voz`, o "Baixar a voz" de cada dispositivo copia do servidor.

## Lançar uma versão

O workflow `.github/workflows/release.yml` gera os instaladores de Linux e Windows e um
rascunho de release no GitHub quando uma tag `v*` chega ao repositório. A versão do app vem
de `package.json`.

```bash
npm version 0.5.0 --sign-git-tag   # atualiza package.json, cria o commit e a tag v0.5.0 assinados
git push --follow-tags
```

Para o commit da versão também sair assinado, deixe `commit.gpgsign` ligado no Git.
