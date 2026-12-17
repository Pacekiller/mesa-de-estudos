// Baixa o PocketBase para server/pocketbase(.exe) em qualquer sistema, conferindo o SHA-256.
// No Windows usa o PowerShell para descompactar; nos outros, o unzip.
//
// O binário não fica no Git (P3, item 21): cada pessoa baixa o da sua plataforma com
// `npm run server:get`. Para a versão padrão, os SHA-256 estão fixados aqui (copiados de
// checksums.txt do release oficial); com POCKETBASE_VERSION=outra, o script baixa o
// checksums.txt do mesmo release e confere por ele.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DEFAULT_VERSION = '0.40.6';
const VERSION = process.env.POCKETBASE_VERSION || DEFAULT_VERSION;
/** SHA-256 de https://github.com/pocketbase/pocketbase/releases/download/v0.40.6/checksums.txt */
const PINNED = {
  darwin_amd64: '970464cfdb8faf0ad57e0b6b806fd85e81f99cb78000a1c9f78cdcb1b36d4b7a',
  darwin_arm64: '7f2f7544e9ee5994ab69f84b22a4ab9a3bcfed58c1dad7206d05ebeb753f968b',
  linux_amd64: '0e1f609158ed945f809f8a02ae012aa0427129c66ebb63c1aee76f2c0309373f',
  linux_arm64: 'd22c66ceb67ca92b7d767f36d826e848a276bcfa3c197ead20bf87c42208984f',
  windows_amd64: '33a2a1d255cadded77346fc7f5de37dca21ba4bad0d9cae0235a50b3b703d6d9',
  windows_arm64: '7ca50a72b768965f0da194b907d2a1e8865e614cdbebb27fa64ca7ff1d7f5182'
};
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = path.join(root, 'server');

const systems = { win32: 'windows', darwin: 'darwin', linux: 'linux' };
const osName = systems[process.platform];
const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
if (!osName || !arch) {
  console.error(`Sistema ou arquitetura não suportados: ${process.platform}/${process.arch}`);
  process.exit(1);
}

const release = `https://github.com/pocketbase/pocketbase/releases/download/v${VERSION}`;
const asset = `pocketbase_${VERSION}_${osName}_${arch}.zip`;
const url = `${release}/${asset}`;
const zip = path.join(serverDir, 'pocketbase.zip');
const bin = path.join(serverDir, process.platform === 'win32' ? 'pocketbase.exe' : 'pocketbase');

const psQuote = (s) => `'${s.replace(/'/g, "''")}'`;

/** SHA-256 esperado do .zip: fixado para a versão padrão, ou lido do checksums.txt do release. */
async function expectedSha256() {
  if (VERSION === DEFAULT_VERSION) return PINNED[`${osName}_${arch}`];
  const r = await fetch(`${release}/checksums.txt`);
  if (!r.ok) throw new Error(`não consegui baixar checksums.txt: HTTP ${r.status}`);
  const line = (await r.text()).split('\n').find((l) => l.trim().endsWith(`  ${asset}`));
  if (!line) throw new Error(`${asset} não está em checksums.txt`);
  return line.trim().split(/\s+/)[0].toLowerCase();
}

try {
  console.log(`Baixando ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download falhou: HTTP ${response.status}`);
  const data = Buffer.from(await response.arrayBuffer());
  const want = await expectedSha256();
  const got = createHash('sha256').update(data).digest('hex');
  if (!want || got !== want) throw new Error(`SHA-256 não confere (obtido ${got}, esperado ${want}); o arquivo foi descartado`);
  console.log(`SHA-256 confere: ${got}`);
  await writeFile(zip, data);

  if (process.platform === 'win32') {
    // Extrai numa pasta temporária para não deixar o CHANGELOG/LICENSE do release em server/.
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'mesa-pb-'));
    try {
      execFileSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        `Expand-Archive -Force -LiteralPath ${psQuote(zip)} -DestinationPath ${psQuote(tmp)}`
      ], { stdio: 'inherit' });
      const extracted = path.join(tmp, 'pocketbase.exe');
      if (!existsSync(extracted)) throw new Error('pocketbase.exe não estava no .zip');
      await copyFile(extracted, bin);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  } else {
    execFileSync('unzip', ['-oq', zip, 'pocketbase', '-d', serverDir], { stdio: 'inherit' });
    await chmod(bin, 0o755);
  }
} catch (err) {
  console.error(`Não consegui instalar o PocketBase: ${err.message}`);
  process.exitCode = 1;
} finally {
  await rm(zip, { force: true });
}

if (!process.exitCode) {
  execFileSync(bin, ['--version'], { stdio: 'inherit' });
  console.log(`PocketBase instalado em ${path.relative(root, bin)}`);
}
