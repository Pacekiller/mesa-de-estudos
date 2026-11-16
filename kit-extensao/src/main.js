import { mount } from 'svelte';
import Widget from './Widget.svelte';

// Ponto de entrada exigido pela Mesa de Estudos.
// create(): dados iniciais de um widget novo (JSON puro).
// mount(root, ctx): desenha o widget em root. ctx.data traz os dados salvos.
Mesa.widget({
  create: () => ({ termos: [] }),
  mount(root, ctx) {
    mount(Widget, { target: root, props: { ctx } });
  }
});
