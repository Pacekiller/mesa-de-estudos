import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Gera UM arquivo .js autocontido (formato IIFE), com o Svelte e o CSS embutidos.
// A mesa não carrega nada da rede: tudo o que a extensão usa precisa estar neste arquivo.
export default defineConfig({
  plugins: [svelte({ compilerOptions: { css: 'injected' } })],
  build: {
    lib: { entry: 'src/main.js', formats: ['iife'], name: 'MesaExtensao', fileName: () => 'bundle.js' },
    minify: true,
    emptyOutDir: true
  }
});
