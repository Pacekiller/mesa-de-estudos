import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';
import { cpSync, createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import { fillLegal, mdToHtml, staticPage, type PageLink } from './src/lib/legal/md.ts';
import { LEGAL_DATE, LEGAL_VERSION } from './src/lib/legal/versao.ts';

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

/**
 * P3 (item 20, verificação do app no Google): páginas públicas e estáticas, sem JavaScript,
 * geradas no build a partir dos mesmos textos do app:
 *   /sobre/         página inicial pública (o que o app faz e como usa a conta Google)
 *   /privacidade/   Política de Privacidade
 *   /termos/        Termos de Uso
 * O PocketBase as serve de dist/ (--publicDir); no desenvolvimento, o Vite as serve também.
 * O Google pede uma página inicial pública (não só a tela de login) e a política hospedada
 * no mesmo domínio; as rotas /#privacidade e /#termos continuam abrindo o diálogo do app.
 */
function legalPages(): Plugin {
  const links: PageLink[] = [
    { href: '/sobre/', label: 'Sobre a Mesa' },
    { href: '/privacidade/', label: 'Política de Privacidade' },
    { href: '/termos/', label: 'Termos de Uso' },
    { href: '/', label: 'Entrar' }
  ];
  const md = (name: string) => fillLegal(readFileSync(resolve('src/lib/legal', name), 'utf8'), LEGAL_VERSION, LEGAL_DATE);
  const pages = (): Record<string, string> => ({
    sobre: staticPage('Sobre', mdToHtml(md('sobre.md')) + '\n<p><a href="/privacidade/">Política de Privacidade</a> · <a href="/termos/">Termos de Uso</a></p>', links),
    privacidade: staticPage('Política de Privacidade', mdToHtml(md('privacidade.md')), links),
    termos: staticPage('Termos de Uso', mdToHtml(md('termos.md')), links)
  });
  return {
    name: 'mesa-legal-pages',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/(sobre|privacidade|termos)\/?(index\.html)?$/.exec((req.url ?? '').split('?')[0]);
        if (!m) return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(pages()[m[1]]);
      });
    },
    generateBundle() {
      for (const [name, html] of Object.entries(pages())) this.emitFile({ type: 'asset', fileName: `${name}/index.html`, source: html });
    }
  };
}

// Em desenvolvimento, /api vai para o PocketBase local (npm run server).
export default defineConfig({
  plugins: [svelte(), pdfjsAssets(), legalPages()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8090' }
  },
  // Os pedaços grandes (pdf.js e pdf-lib, ~500 kB cada) só carregam ao abrir ou exportar um
  // PDF; o pacote principal deve ficar abaixo de 500 kB.
  build: { target: 'es2022', chunkSizeWarningLimit: 600 },
  // A voz neural (phonon-tts) roda num worker de módulo com o seu WASM (~4 MB), que vai para
  // assets/ com hash no nome e só é baixado quando a voz neural é usada.
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['phonon-tts'] }
});
