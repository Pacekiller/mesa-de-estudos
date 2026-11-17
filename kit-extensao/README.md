# Kit de extensão da Mesa de Estudos (Svelte)

Gera o arquivo `.js` de uma extensão a partir de um componente Svelte.

## Requisitos

- Node.js 20 ou mais recente
- npm

## Uso

```bash
npm install
npm run build
```

O arquivo pronto sai em `dist/<nome-da-extensao>.js`. Envie-o pelo botão
**Extensões** da mesa. Para compartilhar com outros usuários, envie junto um
arquivo de licença (há um modelo MIT em `LICENSE.txt`; troque ano e nome).

## O que editar

| Arquivo | Para quê |
| --- | --- |
| `package.json`, campo `mesa` | Nome, versão, descrição e tamanho inicial do widget |
| `src/Widget.svelte` | A interface e a lógica do widget |
| `src/main.js` | Dados iniciais (`create`) e montagem; raramente muda |

## Regras do ambiente

- A extensão roda isolada: sem rede, sem `localStorage`, sem acesso à página da mesa.
- Guarde tudo com `ctx.save(dados)`; `dados` precisa ser JSON puro.
- Não use `<form>` com envio; use botões e eventos de teclado.
- Tudo o que a extensão usa (bibliotecas, imagens, fontes) precisa estar dentro do
  arquivo final. Imagens e fontes só como `data:`.
- Tamanho máximo do arquivo: 180 KB.
- Se a extensão ficar 5 segundos sem responder, a mesa fecha o widget à força.
- Exportar em PDF: a mesa não enxerga dentro da moldura isolada, então pede o conteúdo à
  extensão. Defina `export(dados)` em `Mesa.widget({...})` e devolva `{ svg: '<svg …>' }`
  (vetorial; `<text>` vira texto selecionável) ou `{ png: 'data:image/png;base64,…' }`.
  Sem `export`, o PDF leva um aviso no lugar do conteúdo. O `src/main.js` do kit tem um
  exemplo.

A documentação completa está em "Como criar uma extensão para a Mesa de Estudos".
