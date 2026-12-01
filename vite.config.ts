import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';

/**
 * Arquivos auxiliares do pdf.js (fontes padrão, CMaps, decodificadores WASM e perfis de cor),
 * servidos em /pdfjs/ no desenvolvimento e copiados para dist/pdfjs/ no build. Assim o leitor
 * de PDF funciona sem internet, na web e no app instalado.
 */
const PDFJS_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
function pdfjsAssets(): Plugin {
  const root = resolve('node_modules/pdfjs-dist');
  let outDir = 'dist';
  const types: Record<string, string> = { wasm: 'application/wasm', js: 'text/javascript', bcmap: 'application/octet-stream', icc: 'application/vnd.iccprofile' };
  return {
    name: 'mesa-pdfjs-assets',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs/', (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? '').split('?')[0])).replace(/^[/\\]+/, '');
        const file = join(root, rel);
        if (!file.startsWith(root) || !PDFJS_DIRS.includes(rel.split(/[/\\]/)[0]) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', types[file.split('.').pop() ?? ''] ?? 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      for (const d of PDFJS_DIRS) cpSync(join(root, d), join(outDir, 'pdfjs', d), { recursive: true });
    }
  };
}

// Em desenvolvimento, /api vai para o PocketBase local (npm run server).
export default defineConfig({
  plugins: [svelte(), pdfjsAssets()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8090' }
  },
  // Os pedaços grandes (pdf.js e pdf-lib, ~500 kB cada) só carregam ao abrir ou exportar um
  // PDF; o pacote principal deve ficar abaixo de 500 kB.
  build: { target: 'es2022', chunkSizeWarningLimit: 600 },
  // O worker da voz importa o ONNX Runtime (formato de módulo); o WASM dele (~29 MB) vai para
  // assets/ com hash no nome e só é baixado quando a voz neural é usada.
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web'] }
});
