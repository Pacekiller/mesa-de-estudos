import { mount } from 'svelte';
import Widget from './Widget.svelte';

// Ponto de entrada exigido pela Mesa de Estudos.
// create(): dados iniciais de um widget novo (JSON puro).
// mount(root, ctx): desenha o widget em root. ctx.data traz os dados salvos.
// export(dados): opcional. Chamado quando alguém exporta o widget em PDF; devolva
//   { svg: '<svg …>' } (vetorial, o texto continua selecionável) ou { png: 'data:image/png;base64,…' }.
//   Sem export, o PDF leva um aviso no lugar do conteúdo.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

Mesa.widget({
  create: () => ({ termos: [] }),
  mount(root, ctx) {
    mount(Widget, { target: root, props: { ctx } });
  },
  export(dados) {
    const termos = dados.termos ?? [];
    const linhas = termos.flatMap((x, i) => [
      `<text x="0" y="${i * 44 + 16}" font-size="15" font-weight="600" fill="#1B292D">${esc(x.t)}</text>`,
      `<text x="0" y="${i * 44 + 34}" font-size="13" fill="#586a6f">${esc(x.s)}</text>`
    ]);
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="${Math.max(30, termos.length * 44)}">${linhas.join('')}</svg>` };
  }
});
