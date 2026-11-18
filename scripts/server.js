// Sobe o PocketBase com caminhos que funcionam no Windows, Linux e macOS.
// O npm no Windows roda os scripts com cmd.exe, que não entende "./server/pocketbase".
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const binName = process.platform === 'win32' ? 'pocketbase.exe' : 'pocketbase';
const bin = path.join(root, 'server', binName);

if (!existsSync(bin)) {
  console.error(`Não encontrei server/${binName}.`);
  console.error('Baixe o PocketBase primeiro com: npm run server:get');
  process.exit(1);
}

const child = spawn(
  bin,
  [
    'serve',
    '--dir', 'server/pb_data',
    '--migrationsDir', 'server/pb_migrations',
    '--hooksDir', 'server/pb_hooks',
    '--publicDir', 'dist'
  ],
  { cwd: root, stdio: 'inherit' }
);

child.on('error', (err) => {
  console.error(`Não consegui iniciar server/${binName}: ${err.message}`);
  process.exit(1);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}

child.on('exit', (code, signal) => {
  process.exit(signal ? 1 : (code ?? 0));
});
