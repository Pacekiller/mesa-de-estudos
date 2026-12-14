# Como criar uma extensão para a Mesa de Estudos

Este kit gera uma **extensão**: um tipo novo de widget para a Mesa de Estudos, escrito em
[Svelte](https://svelte.dev) e entregue como um único arquivo `.js`. Este guia explica o que
uma extensão é, como criar a sua e, principalmente, **o que ela pode fazer, o que tem limite
e o que não pode fazer**, com o motivo de cada regra.

Vale para a Mesa de Estudos 0.8.1. As capacidades listadas foram testadas na moldura isolada
real da mesa, no Chrome, em 14/12/2026. No app instalado (WebKitGTK no Linux, WebView2 no
Windows) as regras são as mesmas; detalhes de cada navegador podem variar.

**Sumário**

1. [O que é uma extensão](#1-o-que-é-uma-extensão)
2. [Sua primeira extensão em 10 minutos](#2-sua-primeira-extensão-em-10-minutos)
3. [Como a extensão conversa com a mesa](#3-como-a-extensão-conversa-com-a-mesa)
4. [O que uma extensão pode fazer](#4-o-que-uma-extensão-pode-fazer)
5. [O que uma extensão não pode fazer](#5-o-que-uma-extensão-não-pode-fazer)
6. [Limites em números](#6-limites-em-números)
7. [Como a extensão se encaixa no resto da mesa](#7-como-a-extensão-se-encaixa-no-resto-da-mesa)
8. [Do envio ao catálogo](#8-do-envio-ao-catálogo)
9. [Proteção contra travamento](#9-proteção-contra-travamento)
10. [Receitas](#10-receitas)
11. [Problemas comuns](#11-problemas-comuns)
12. [Antes de enviar](#12-antes-de-enviar)

---

## 1. O que é uma extensão

Pense na extensão como **um aplicativo pequeno dentro de uma caixa lacrada**. A caixa é uma
moldura (um `iframe` isolado) com uma abertura só: uma "janelinha de recados" por onde a
extensão recebe os dados guardados do widget e devolve os dados novos para a mesa gravar.

```
┌──────────────────────── Mesa de Estudos ────────────────────────┐
│                                                                 │
│   ┌─ widget da extensão ───────────────┐                        │
│   │ ┌─ moldura isolada ──────────────┐ │   ctx.data  ──►        │
│   │ │  seu componente Svelte         │ │   ◄── ctx.save(dados)  │
│   │ │  (sem rede, sem acesso à mesa) │ │   ◄── export(dados)    │
│   │ └────────────────────────────────┘ │      (só para o PDF)   │
│   └────────────────────────────────────┘                        │
└─────────────────────────────────────────────────────────────────┘
```

Por que lacrada? Porque uma extensão é código escrito por outra pessoa. O isolamento garante
que, mesmo com um erro ou má intenção, ela **não lê suas notas, não envia nada para a
internet e não mexe nos outros widgets**. Isso vale sempre, antes e depois da aprovação.

Três ideias para guardar:

- **Cada widget aberto tem a própria moldura e os próprios dados.** Dois widgets da mesma
  extensão não se enxergam.
- **Tudo o que a extensão usa vai dentro do arquivo `.js`**: bibliotecas, imagens, fontes.
  Nada é baixado depois.
- **Os dados ficam com a mesa, não com a extensão.** A mesa guarda, sincroniza entre
  dispositivos, faz backup e exporta. A extensão só desenha e edita.

---

## 2. Sua primeira extensão em 10 minutos

**Você precisa de:** Node.js 20 ou mais recente e npm. O kit usa Svelte 5 e Vite 8.

1. Na pasta `kit-extensao`, instale as dependências:

   ```bash
   npm install
   ```

2. Em `package.json`, no campo `mesa`, dê nome, versão, descrição e tamanho inicial:

   ```json
   "mesa": {
     "name": "Glossário",
     "version": "1.0.0",
     "description": "Termos e definições da matéria, com busca.",
     "size": { "w": 324, "h": 300 }
   }
   ```

3. Escreva o widget em `src/Widget.svelte` (o kit já traz um glossário de exemplo).
4. Se precisar, ajuste os dados iniciais em `src/main.js` (função `create`).
5. Gere o arquivo:

   ```bash
   npm run build
   ```

   O resultado sai em `dist/<nome-da-extensao>.js`, já com o cabeçalho que a mesa exige. O
   comando avisa se o arquivo passar de 180 KB.

6. Na mesa, clique no botão **Extensões** (ícone de peça de quebra-cabeça, na barra de
   cima) e envie o arquivo. Se quiser compartilhar com outras pessoas, envie junto um arquivo
   de licença (há um modelo MIT em `LICENSE.txt`; troque o ano e o nome).
7. **Recarregue a página.** A extensão aparece na barra de widgets (☰), no grupo
   **Extensões**, com o ícone de tomada.

| Arquivo do kit | Para quê |
| --- | --- |
| `package.json`, campo `mesa` | Nome, versão, descrição e tamanho inicial do widget |
| `src/Widget.svelte` | A interface e a lógica do widget (é aqui que você mais trabalha) |
| `src/main.js` | Dados iniciais (`create`), montagem e exportação para PDF (`export`) |
| `vite.config.js` | Gera um arquivo só, com o Svelte e o CSS dentro; raramente muda |
| `scripts/pack.js` | Põe o cabeçalho `@mesa` no arquivo final e confere o tamanho |
| `LICENSE.txt` | Modelo de licença, obrigatório só para compartilhar |

---

## 3. Como a extensão conversa com a mesa

O contrato tem duas partes: o **cabeçalho**, que descreve a extensão, e o objeto passado a
**`Mesa.widget({...})`**, que a executa.

### 3.1 O cabeçalho

Um comentário com JSON, no começo do arquivo. O kit o gera a partir do `package.json`:

```js
/* @mesa {"name":"Glossário","version":"1.0.0","description":"Termos da matéria.","size":{"w":324,"h":300}} */
```

| Campo | Obrigatório | Limite |
| --- | --- | --- |
| `name` | Sim | 40 caracteres |
| `version` | Não (padrão `0.1.0`) | 20 caracteres |
| `description` | Não | 200 caracteres |
| `size.w`, `size.h` | Não (padrão 300 × 240) | 180 a 900 px de largura, 120 a 800 px de altura |

### 3.2 O objeto `Mesa.widget`

```js
import { mount } from 'svelte';
import Widget from './Widget.svelte';

Mesa.widget({
  create: () => ({ termos: [] }),           // dados de um widget novo
  mount(root, ctx) {                        // desenha o widget
    mount(Widget, { target: root, props: { ctx } });
  },
  export(dados) {                           // opcional: conteúdo para o PDF
    return { svg: '<svg xmlns="http://www.w3.org/2000/svg" …>…</svg>' };
  }
});
```

| Membro | O que faz |
| --- | --- |
| `create()` | Opcional. Devolve os dados de um widget **novo** (um objeto JSON). |
| `mount(root, ctx)` | Obrigatório. Desenha o widget em `root`, que é o `<body>` da moldura. |
| `export(dados)` | Opcional. Chamado quando alguém exporta o widget em PDF. Veja a receita 10.3. |

### 3.3 O objeto `ctx`

É tudo o que a extensão recebe da mesa:

| Membro | O que é |
| --- | --- |
| `ctx.data` | Os dados salvos deste widget (objeto JSON). Num widget novo, o que `create()` devolveu. |
| `ctx.save(dados)` | Grava `dados` como o novo estado do widget. Sem argumento, regrava o último estado. |
| `ctx.limited` | `true` enquanto a extensão não foi aprovada (limites menores; veja a seção 6). |

No componente, o padrão é ler de `ctx.data` ao começar e chamar `ctx.save` a cada mudança:

```svelte
<script>
  let { ctx } = $props();
  let termos = $state(ctx.data.termos ?? []);

  function salvar() {
    ctx.save({ termos: $state.snapshot(termos) });
  }
</script>
```

**Regras do `ctx.save`, que pegam muita gente:**

- **Os dados precisam ser um objeto** `{ ... }`. Um array solto (`ctx.save([1, 2])`) é
  **ignorado sem aviso**. Guarde listas dentro de um objeto: `ctx.save({ itens: [1, 2] })`.
- **Só JSON puro.** A mesa converte com `JSON.stringify`: datas viram texto, funções e
  `undefined` somem. Guarde datas como texto ISO ou como número (`Date.now()`).
- **Use `$state.snapshot(...)`** ao gravar um estado do Svelte, para mandar uma cópia simples.
- **Passou do limite** (16 KB em avaliação, 200 KB aprovada): a mesa não grava e mostra um
  aviso no rodapé do widget. O estado anterior continua salvo.
- Não há "salvar automático": **o que não passa por `ctx.save` se perde** ao fechar o widget
  ou recarregar a página.

---

## 4. O que uma extensão pode fazer

Tudo o que acontece **dentro da própria moldura** funciona normalmente:

| Pode | Detalhes |
| --- | --- |
| Interface completa com Svelte, HTML e CSS | Botões, campos, listas, abas, animações, o `<style>` do componente. |
| Teclado e mouse | Atalhos próprios, arrastar dentro do widget, foco. PgUp e PgDown rolam só a extensão. |
| Guardar dados | Com `ctx.save`, sincronizados entre dispositivos e incluídos no backup. |
| Usar as cores do tema | 10 variáveis CSS (lista abaixo), com o tema da mesa onde o widget abriu. |
| Desenhar | `<canvas>` (inclusive `toDataURL`), SVG, gráficos feitos em código. |
| Imagens e fontes embutidas | Como `data:` ou `blob:` criados no próprio código. |
| Ler um arquivo que a pessoa escolher | `<input type="file">` abre o seletor do sistema e o arquivo escolhido pode ser lido (por exemplo, importar um CSV). |
| Som gerado em código | `AudioContext` (Web Audio), depois de um clique da pessoa. |
| Datas e números em português | `Intl` com `pt-BR` funciona. |
| Números aleatórios | `Math.random` e `crypto.getRandomValues`. |
| Bibliotecas JavaScript | Desde que entrem no arquivo final e não usem nada da seção 5 (rede, `eval`, workers). |
| Conteúdo no PDF | Com `export(dados)`, em SVG (vetorial) ou PNG. |

**As variáveis de cor** que chegam à moldura: `--panel`, `--panel-2`, `--ink`, `--muted`,
`--line`, `--accent`, `--accent-ink`, `--paper`, `--ok` e `--warn`. O `<body>` já vem com fundo
`var(--panel)`, texto `var(--ink)`, fonte `14px system-ui` e 10 px de margem interna. Usando as
variáveis, o widget fica legível em todos os temas (Claro, Escuro, Sépia, Azul noite, Alto
contraste e os temas próprios de cada pessoa).

---

## 5. O que uma extensão não pode fazer

Tudo o que sairia da moldura é bloqueado, **antes e depois da aprovação**. A tabela diz o que
acontece se você tentar e o que fazer no lugar.

| Não pode | O que acontece | Faça assim |
| --- | --- | --- |
| Acessar a internet (`fetch`, `XMLHttpRequest`, WebSocket, scripts, imagens ou fontes de fora) | Erro de rede (bloqueio pela política de segurança) | Embuta tudo no arquivo; imagens e fontes como `data:` |
| `localStorage`, `sessionStorage`, cookies, IndexedDB | Erro `SecurityError` | `ctx.save` |
| Ler a página da mesa, outros widgets, `parent` ou `top` | Erro `SecurityError` | Não há substituto: é o isolamento |
| `eval` e `new Function` | Erro `EvalError` | Escreva o código direto (o Svelte não precisa deles) |
| Web Workers e WebAssembly | Bloqueados | Faça o cálculo no código principal, em partes pequenas |
| `alert`, `confirm`, `prompt`, `print` | Ignorados (`confirm` devolve `false`) | Mensagens e confirmações dentro do próprio widget (receita 10.6) |
| Abrir janelas ou links (`window.open`, `target="_blank"`) | Ignorado (`window.open` devolve `null`) | Mostre o endereço como texto para a pessoa copiar |
| Baixar arquivos (`<a download>`) | Nada acontece | Exportação em PDF pela mesa (`export`), ou mostre o texto para copiar |
| Copiar para a área de transferência por código | `navigator.clipboard` indisponível; `execCommand('copy')` falha | A pessoa seleciona e copia com Ctrl+C (isso funciona) |
| Enviar `<form>` | O envio é bloqueado | Botões e eventos de teclado (`onkeydown`) |
| Tocar arquivo de áudio ou vídeo (`<audio>`, `<video>`) | Bloqueado | Som gerado com `AudioContext` |
| Microfone, câmera, localização, notificações | Negados | Não há substituto |
| `crypto.randomUUID()` | Indisponível (a moldura não é um "contexto seguro") | `crypto.getRandomValues`, ou `Date.now().toString(36) + Math.random().toString(36).slice(2)` |
| Usar as fontes e as fórmulas (KaTeX) da mesa | A moldura não as recebe | Embuta a fonte como `data:` (receita 10.4); o KaTeX não cabe no limite de 180 KB |
| Citar outros widgets com @ ou ler a Bibliografia | A extensão não recebe essas listas | Não há substituto nesta versão |
| Saber que está numa mesa compartilhada (somente leitura) | Não há aviso no `ctx` | O que a pessoa mudar ali não é gravado (seção 7) |
| Texto `</script` dentro do código | Quebraria o arquivo; a mesa o escapa, e o kit avisa | Evite em strings (escreva `'<' + '/script'`) |

---

## 6. Limites em números

| Limite | Em avaliação (ou sem conta) | Aprovada |
| --- | --- | --- |
| Tamanho do arquivo `.js` | 180 KB | 180 KB |
| Arquivo de licença | 30 KB | 30 KB |
| Dados por widget (JSON) | 16 KB | 200 KB |
| Widgets abertos ao mesmo tempo | 2 | Sem limite |
| Tempo para ficar pronta no teste de carga | 4 segundos | 4 segundos |
| Tempo sem sinal de vida antes de fechar à força | 5 segundos | 5 segundos |
| Tempo para responder ao `export` (PDF) | 2,5 segundos | 2,5 segundos |
| Tamanho do SVG / PNG devolvido pelo `export` | 2 MB / 8 MB | 2 MB / 8 MB |

Em avaliação, o widget mostra a faixa **"Extensão em avaliação: uso limitado"** e
`ctx.limited` vale `true`. Use isso para avisar a pessoa quando os dados chegarem perto de
16 KB. Com conta, o servidor confere os limites de dados e de widgets a cada gravação.

---

## 7. Como a extensão se encaixa no resto da mesa

| Recurso da mesa | Com um widget de extensão |
| --- | --- |
| **Barra de widgets (☰)** | A extensão aparece no grupo **Extensões**, com o ícone de tomada. Os widgets salvos dela também. |
| **Temas** | As cores chegam **quando a moldura abre**, com o tema da mesa onde o widget está. Mudando o tema com o widget aberto, as cores só se atualizam ao fechar e reabrir o widget, trocar de mesa ou recarregar. |
| **Janela própria (app instalado)** | Widgets de extensão **não** podem ser destacados para uma janela própria; ficam na mesa. |
| **Exportar em PDF** | Funciona se a extensão tiver `export(dados)`. Sem ele, o PDF leva um aviso no lugar do conteúdo. |
| **Copiar como WhatsApp ou Markdown** | Não disponível: a mesa não consegue ler o conteúdo de dentro da moldura. |
| **Menções (@)** | Depois de aprovada, outros widgets podem citar o widget da extensão. A extensão não cita ninguém. Em avaliação, ela não cita nem é citada. |
| **Mapa global** | O widget aparece como um item, com o nome da extensão. |
| **Mesa compartilhada** | Quem recebe a mesa e tem a extensão instalada vê o widget; quem não tem vê o aviso "Widget de uma extensão que você não tem instalada". Extensões em avaliação ficam de fora. A extensão **não sabe** que está em modo somente leitura: o que a pessoa mudar ali não é gravado. |
| **Vários dispositivos** | Os dados sincronizam, mas um widget aberto em dois dispositivos não se atualiza ao vivo: a mudança do outro aparece ao reabrir. |
| **Backup (.zip)** | Leva os dados dos widgets da extensão, **não a extensão**. Em outro app, instale a extensão de novo. |
| **Sem conta, ou papel Leitor** | A extensão fica só no dispositivo, sempre em uso limitado, sem avaliação nem catálogo. |

---

## 8. Do envio ao catálogo

1. **Envio.** A mesa confere o cabeçalho e o tamanho, procura padrões de risco no código
   (laço sem fim, `eval`, rede, armazenamento) e faz um **teste de carga**: monta a extensão
   fora da tela e espera que ela fique pronta em até 4 segundos. Se travar ou der erro, o
   envio é recusado. Os padrões de risco viram avisos para o dono e para o Avaliador; eles não
   provam que o código termina.
2. **Uso limitado.** Depois de recarregar a página, a extensão já funciona para o dono, com os
   limites da seção 6.
3. **Avaliação.** Todo envio entra na fila do **Avaliador**, que lê o código e aprova ou
   recusa. Aprovada, os limites aumentam ao recarregar a página (o isolamento continua igual).
4. **Compartilhamento (opcional).** A extensão só entra no catálogo se o dono permitir e
   houver arquivo de licença. O pedido pode ser feito no envio ou depois, pelo botão
   **Compartilhar**, e também passa pelo Avaliador.
5. **Retirada.** O dono retira a extensão do catálogo quando quiser. Quem instalou antes
   continua com a própria cópia; a mesa avisa isso antes de confirmar.

| Situação | Quem usa | Limites |
| --- | --- | --- |
| Em avaliação | Só o dono | 2 widgets abertos, 16 KB por widget |
| Aprovada, uso próprio | Só o dono | 200 KB por widget |
| Aprovada, no catálogo | Todos os que instalarem | 200 KB por widget |
| Retirada do catálogo | O dono e quem instalou antes | 200 KB por widget |
| Recusada | Ninguém | Bloqueada |
| Em quarentena (travou duas vezes) | Ninguém, até o dono clicar em **Reativar** em **Extensões** | Bloqueada |

- **Nova versão:** qualquer mudança no arquivo é um envio novo e volta para a fila. A
  aprovação vale para o arquivo exato que foi avaliado.
- **Auditoria:** envio, pedidos de compartilhamento, retiradas, decisões e fechamentos por
  travamento ficam num histórico gravado só pelo servidor. O dono vê o da própria extensão; o
  Administrador vê o de todas.

| Papel | O que pode fazer com extensões |
| --- | --- |
| Leitor | Usar extensões só no próprio dispositivo; não envia ao servidor |
| Usuário | Enviar, instalar do catálogo, pedir e retirar o compartilhamento das próprias |
| Avaliador | Tudo do Usuário, mais ler a fila e o código, aprovar, recusar e retirar do catálogo |
| Administrador | Tudo do Avaliador, mais ver a auditoria de todas e definir papéis |

---

## 9. Proteção contra travamento

Um erro comum, como um laço que nunca termina, pode congelar a extensão. A mesa se protege
assim:

- **Sinal de vida.** Cada extensão aberta manda um sinal por segundo. Com a aba visível,
  **5 segundos sem sinal** fecham o widget à força. O que já foi gravado fica salvo.
- **Quarentena.** No segundo travamento, a extensão fica bloqueada até o dono reativá-la em
  **Extensões**.
- **Várias congeladas juntas.** Molduras podem dividir o mesmo processo do navegador. A mesa
  pune a extensão que estava abrindo ou a que recebeu o último clique e reinicia as outras sem
  perder dados. Se não der para saber qual foi, fecha todas sem punir nenhuma.
- **Página inteira travada.** Onde o navegador não separa a moldura em outro processo, um laço
  infinito congela a aba. Ao recarregar, a mesa fecha e salva os widgets de extensão que
  estavam abertos e põe em quarentena a que travou ao abrir. Um arquivo que travou no teste de
  carga fica bloqueado neste dispositivo até você enviar uma versão corrigida.

**O que isso não cobre:** uso alto de memória ou de processador sem travar, e conteúdo
enganoso dentro do widget. Esses casos dependem da leitura do código pelo Avaliador.

**Para não travar:** evite laços que dependem de uma condição que pode nunca acontecer. Em
cálculos longos, divida o trabalho em partes com `setTimeout(…, 0)`, para o sinal de vida
continuar saindo.

---

## 10. Receitas

### 10.1 Cores que seguem o tema

```svelte
<style>
  .cartao { background: var(--panel-2); color: var(--ink); border: 1px solid var(--line); }
  .dica   { color: var(--muted); }
  button  { background: var(--accent); color: var(--accent-ink); border: 0; }
  .erro   { color: var(--warn); }
</style>
```

Não use cores fixas para texto e fundo: o que é legível no tema Claro some no Escuro.

### 10.2 Listas e datas nos dados

```js
// certo: a lista dentro de um objeto, a data como número
ctx.save({ itens: $state.snapshot(itens), atualizado: Date.now() });

// errado: array solto (ignorado) e objeto Date (vira texto)
ctx.save(itens);
```

### 10.3 Exportar para o PDF

Quando alguém exporta o widget em PDF, a mesa pede o conteúdo à extensão. Devolva um SVG
(vetorial; o `<text>` continua selecionável no PDF) ou um PNG em `data:`:

```js
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

Mesa.widget({
  // …
  export(dados) {
    const linhas = (dados.termos ?? []).map((t, i) =>
      `<text x="0" y="${i * 20 + 14}" font-size="13" fill="#1B292D">${esc(t.t)}</text>`);
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="${linhas.length * 20 + 10}">${linhas.join('')}</svg>` };
  }
});
```

- O PDF sai no tema claro, sobre fundo branco: use cores escuras fixas no SVG, não as
  variáveis do tema.
- A mesa limpa o SVG: `<script>`, `<foreignObject>`, `<style>`, links e imagens que não sejam
  `data:image/…` são removidos. Use atributos (`fill`, `font-size`) em vez de `<style>`.
- Sem resposta em 2,5 segundos, o PDF leva um aviso no lugar.
- Para um `<canvas>`, devolva `{ png: canvas.toDataURL('image/png') }`.

### 10.4 Uma fonte própria

A moldura usa `system-ui`. Para outra fonte, embuta o arquivo (de preferência um `.woff2`
pequeno, só com os caracteres latinos):

```js
import fonte from './minha-fonte.woff2?inline'; // o Vite transforma em data:
new FontFace('MinhaFonte', `url(${fonte})`).load().then((f) => document.fonts.add(f));
```

As fontes contam no limite de 180 KB do arquivo.

### 10.5 Importar um arquivo escolhido pela pessoa

```svelte
<input type="file" accept=".csv,.txt" onchange={async (e) => {
  const texto = await e.currentTarget.files[0].text();
  linhas = texto.split('\n');
  ctx.save({ linhas });
}} />
```

A extensão só lê o arquivo que a pessoa escolher, nunca outros. Lembre do limite de dados
(16 KB em avaliação).

### 10.6 Confirmar uma ação sem `confirm()`

```svelte
{#if confirmando}
  Apagar tudo?
  <button onclick={apagar}>Apagar</button>
  <button onclick={() => (confirmando = false)}>Cancelar</button>
{:else}
  <button onclick={() => (confirmando = true)}>Apagar tudo</button>
{/if}
```

---

## 11. Problemas comuns

| Sintoma | Causa provável |
| --- | --- |
| "O arquivo não tem o cabeçalho @mesa" | Enviou `dist/bundle.js` em vez de `dist/<nome>.js`, ou o campo `mesa` do `package.json` está vazio. |
| "A extensão não respondeu em 4 segundos no teste de carga" | O código não chama `Mesa.widget(…)`, ou trava ao montar (laço, cálculo pesado no início). |
| O que eu digito some ao recarregar | Faltou `ctx.save`, ou os dados foram gravados como array solto. |
| "A extensão tentou gravar mais que o limite" | Os dados passaram de 16 KB (em avaliação) ou de 200 KB. |
| As cores não mudaram com o tema novo | A moldura recebe as cores ao abrir: feche e reabra o widget. |
| `alert`, `window.open` ou download não fazem nada | Bloqueados pelo isolamento (seção 5). |
| "Esta mesma extensão já está instalada" | O arquivo é idêntico a um já enviado; mude a versão e gere de novo. |
| A extensão sumiu da barra de widgets | Foi recusada ou está em quarentena; veja em **Extensões**. |
| Mudanças no código não aparecem | As extensões valem a partir do próximo carregamento: recarregue a página. |

---

## 12. Antes de enviar

- [ ] `npm run build` termina sem o aviso de tamanho (180 KB)
- [ ] O campo `mesa` em `package.json` tem nome e versão corretos (versão nova a cada envio)
- [ ] O widget abre bem com dados vazios, como um widget novo
- [ ] Toda mudança que deve persistir passa por `ctx.save`, com um objeto
- [ ] Nenhum laço depende de uma condição que pode nunca acontecer
- [ ] Os dados de um widget cheio cabem em 16 KB, para funcionar ainda em avaliação
- [ ] As cores usam as variáveis da mesa, e o widget é legível nos temas claro e escuro
- [ ] O código não usa rede, `eval`, `localStorage`, `alert` nem downloads
- [ ] Se o conteúdo importa no PDF, `export(dados)` devolve um SVG ou PNG
- [ ] Para compartilhar: o arquivo de licença está preenchido com ano e nome
