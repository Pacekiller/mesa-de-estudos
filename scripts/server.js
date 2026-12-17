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

// CORS: origens que podem chamar a API de outra origem, separadas por vírgula (ex.:
// MESA_ORIGINS="https://mesa.exemplo.org,tauri://localhost,http://tauri.localhost,https://tauri.localhost").
// Sem a variável, vale o padrão do PocketBase (qualquer origem), cômodo só no desenvolvimento.
const origins = (process.env.MESA_ORIGINS ?? '').trim();
// MESA_HTTP: endereço ou domínio do serve (ex.: "mesa.exemplo.org" para HTTPS automático).
const http = (process.env.MESA_HTTP ?? '').trim();

const child = spawn(
  bin,
  [
    'serve',
    ...(http ? [http] : []),
    '--dir', 'server/pb_data',
    '--migrationsDir', 'server/pb_migrations',
    '--hooksDir', 'server/pb_hooks',
    '--publicDir', 'dist',
    ...(origins ? ['--origins', origins] : [])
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
