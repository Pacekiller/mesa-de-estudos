// Baixa o PocketBase para server/pocketbase(.exe) em qualquer sistema.
// No Windows usa o PowerShell para descompactar; nos outros, o unzip.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const VERSION = process.env.POCKETBASE_VERSION || '0.40.6';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverDir = path.join(root, 'server');

const systems = { win32: 'windows', darwin: 'darwin', linux: 'linux' };
const osName = systems[process.platform];
const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
if (!osName || !arch) {
  console.error(`Sistema ou arquitetura não suportados: ${process.platform}/${process.arch}`);
  process.exit(1);
}

const url = `https://github.com/pocketbase/pocketbase/releases/download/v${VERSION}/pocketbase_${VERSION}_${osName}_${arch}.zip`;
const zip = path.join(serverDir, 'pocketbase.zip');
const bin = path.join(serverDir, process.platform === 'win32' ? 'pocketbase.exe' : 'pocketbase');

const psQuote = (s) => `'${s.replace(/'/g, "''")}'`;

try {
  console.log(`Baixando ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`download falhou: HTTP ${response.status}`);
  await writeFile(zip, Buffer.from(await response.arrayBuffer()));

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
