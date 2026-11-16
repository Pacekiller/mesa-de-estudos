// Junta o cabeçalho @mesa (lido de package.json) ao arquivo compilado.
// Resultado: dist/<nome>.js, o arquivo que você envia pelo botão "Extensões".
import { readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const m = pkg.mesa;
if (!m || !m.name) throw new Error('Preencha o campo "mesa" (name, version) em package.json.');

const code = readFileSync('dist/bundle.js', 'utf8');
const slug = m.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const out = `/* @mesa ${JSON.stringify(m)} */\n${code}`;
writeFileSync(`dist/${slug}.js`, out);

const kb = (out.length / 1000).toFixed(1);
console.log(`dist/${slug}.js  ${kb} KB`);
if (out.length > 180000) console.warn('ATENÇÃO: passa do limite de 180 KB aceito pela mesa.');
if (/<\/script/i.test(code)) console.warn('ATENÇÃO: o texto "</script" aparece no código; evite-o em strings.');
