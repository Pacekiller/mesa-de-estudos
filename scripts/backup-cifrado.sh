#!/usr/bin/env bash
# Cópia de segurança cifrada do servidor da Mesa, guardada fora do servidor.
#
# O PocketBase faz um .zip por dia às 3h (pb_data/backups, 7 últimos), SEM criptografia.
# Este script pega o .zip mais novo, cifra com a CHAVE PÚBLICA de quem guarda as cópias
# (age ou gpg) e envia para fora do servidor. A chave privada nunca fica no servidor: quem
# invade o servidor não abre as cópias antigas, e quem guarda as cópias não lê os dados.
#
#   scripts/backup-cifrado.sh enviar            cifra o .zip mais novo e envia
#   scripts/backup-cifrado.sh testar ARQUIVO    decifra uma cópia e confere se ela restaura
#   scripts/backup-cifrado.sh restaurar         mostra os passos da restauração
#   scripts/backup-cifrado.sh excluidas         contas excluídas nos últimos 14 dias (pelos logs),
#                                               para excluir de novo depois de uma restauração
#
# Configuração (variáveis de ambiente; nada disto vai para o repositório):
#   MESA_DATA               pasta de dados do PocketBase (padrão: server/pb_data)
#   MESA_BACKUP_RECIPIENT   chave pública: "age1..." (age) ou e-mail/id de uma chave gpg
#   MESA_BACKUP_DEST        destino: uma pasta local montada (/mnt/cofre/mesa),
#                           "rclone:REMOTO:caminho" (S3, B2, Drive... configurados no rclone)
#                           ou "scp:usuario@host:caminho"
#   MESA_BACKUP_KEEP_DAYS   dias que as cópias ficam no destino (padrão 7, como diz a política);
#                           com scp, configure a limpeza no outro lado
#   MESA_BACKUP_IDENTITY    (só no testar, com age) arquivo da chave privada age
#   MESA_POCKETBASE         binário do PocketBase para o teste (padrão: server/pocketbase)
#
# Agendamento sugerido (crontab do usuário do servidor), depois do backup das 3h:
#   30 3 * * *  cd /srv/mesa && MESA_BACKUP_RECIPIENT=age1... MESA_BACKUP_DEST=rclone:cofre:mesa scripts/backup-cifrado.sh enviar
set -euo pipefail

cd "$(dirname "$0")/.."
DATA="${MESA_DATA:-server/pb_data}"
PB="${MESA_POCKETBASE:-server/pocketbase}"

die() { echo "backup-cifrado: $*" >&2; exit 1; }

cifrar() { # entrada saída
  local r="${MESA_BACKUP_RECIPIENT:-}"
  [ -n "$r" ] || die "defina MESA_BACKUP_RECIPIENT (chave pública age1... ou chave gpg)"
  if [[ "$r" == age1* ]]; then
    command -v age >/dev/null || die "instale o age (https://age-encryption.org) ou use uma chave gpg"
    age -r "$r" -o "$2" "$1"
  else
    command -v gpg >/dev/null || die "gpg não encontrado"
    gpg --batch --yes --trust-model always -r "$r" -o "$2" --encrypt "$1"
  fi
}

decifrar() { # entrada saída
  case "$1" in
    *.age)
      command -v age >/dev/null || die "instale o age para decifrar"
      [ -n "${MESA_BACKUP_IDENTITY:-}" ] || die "defina MESA_BACKUP_IDENTITY (arquivo da chave privada age)"
      age -d -i "$MESA_BACKUP_IDENTITY" -o "$2" "$1" ;;
    *.gpg) gpg --batch --yes -o "$2" --decrypt "$1" ;;
    *) die "esperado um arquivo .age ou .gpg: $1" ;;
  esac
}

enviar_para() { # arquivo
  local d="${MESA_BACKUP_DEST:-}"
  [ -n "$d" ] || die "defina MESA_BACKUP_DEST (pasta, rclone:REMOTO:caminho ou scp:usuario@host:caminho)"
  case "$d" in
    rclone:*) rclone copy "$1" "${d#rclone:}" ;;
    scp:*) scp -q "$1" "${d#scp:}/" ;;
    *) [ -d "$d" ] || die "a pasta de destino não existe: $d"; cp "$1" "$d/" ;;
  esac
}

cmd_enviar() {
  local zip
  zip="$(ls -1t "$DATA"/backups/*.zip 2>/dev/null | head -n1 || true)"
  [ -n "$zip" ] || die "nenhum .zip em $DATA/backups (o backup diário está ligado em /_/ > Settings > Backups?)"
  local ext=gpg; [[ "${MESA_BACKUP_RECIPIENT:-}" == age1* ]] && ext=age
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  local out="$tmp/mesa-$(date -u +%Y%m%dT%H%M%SZ).zip.$ext"
  cifrar "$zip" "$out"
  enviar_para "$out"
  echo "enviado: $(basename "$out") (de $(basename "$zip"), $(du -h "$out" | cut -f1))"
  limpar_destino
}

limpar_destino() { # cópias mais velhas que o prazo saem do destino (a política promete 7 dias)
  local n="${MESA_BACKUP_KEEP_DAYS:-7}" d="${MESA_BACKUP_DEST}"
  case "$d" in
    rclone:*) rclone delete --min-age "${n}d" --include 'mesa-*.zip.*' "${d#rclone:}" ;;
    scp:*) ;;
    *) find "$d" -maxdepth 1 -name 'mesa-*.zip.*' -mtime +"$((n - 1))" -delete ;;
  esac
}

cmd_excluidas() {
  [ -f "$DATA/auxiliary.db" ] || die "sem $DATA/auxiliary.db (logs)"
  python3 - "$DATA/auxiliary.db" <<'PY'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
rows = db.execute("""SELECT created, json_extract(data,'$.accountId') FROM _logs
  WHERE message = 'Conta excluída' ORDER BY created""").fetchall()
for c, a in rows: print(c, a)
if not rows: print("nenhuma exclusão de conta nos logs")
PY
}

cmd_testar() {
  local arq="${1:-}"
  [ -f "$arq" ] || die "uso: $0 testar ARQUIVO.zip.age|.zip.gpg"
  [ -x "$PB" ] || die "binário do PocketBase não encontrado em $PB (MESA_POCKETBASE)"
  tmp="$(mktemp -d)"; trap 'kill "${pid:-0}" 2>/dev/null || true; rm -rf "$tmp"' EXIT
  decifrar "$arq" "$tmp/b.zip"
  mkdir "$tmp/pb_data"
  python3 -c 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$tmp/b.zip" "$tmp/pb_data"
  [ -f "$tmp/pb_data/data.db" ] || die "a cópia não tem data.db"
  python3 - "$tmp/pb_data/data.db" <<'PY'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
ok = db.execute("PRAGMA integrity_check").fetchone()[0]
if ok != "ok": sys.exit("integridade do banco: " + ok)
n = db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
w = db.execute("SELECT COUNT(*) FROM widgets").fetchone()[0]
print(f"banco íntegro: {n} contas, {w} widgets")
PY
  local port=$((20000 + RANDOM % 20000))
  "$PB" serve --http "127.0.0.1:$port" --dir "$tmp/pb_data" \
    --migrationsDir server/pb_migrations --hooksDir server/pb_hooks >"$tmp/log" 2>&1 &
  pid=$!
  for _ in $(seq 1 40); do curl -fs "http://127.0.0.1:$port/api/health" >/dev/null 2>&1 && break; sleep 0.25; done
  curl -fs "http://127.0.0.1:$port/api/health" >/dev/null || { cat "$tmp/log" >&2; die "o servidor não subiu com a cópia"; }
  curl -fs "http://127.0.0.1:$port/api/mesa/config" >/dev/null || die "o servidor subiu, mas as rotas da Mesa falharam"
  echo "restauração testada: o servidor subiu com a cópia e respondeu (nada foi alterado no servidor real)"
}

cmd_restaurar() {
  cat <<'EOF'
Restaurar uma cópia cifrada (o servidor fica fora do ar durante a troca):

 1. Num computador com a chave privada, teste a cópia:
      MESA_BACKUP_IDENTITY=chave.txt scripts/backup-cifrado.sh testar mesa-AAAAMMDD.zip.age
 2. Decifre:   age -d -i chave.txt -o mesa.zip mesa-AAAAMMDD.zip.age
               (ou: gpg -o mesa.zip --decrypt mesa-AAAAMMDD.zip.gpg)
 3. ANTES de restaurar, guarde a lista das contas excluídas depois da cópia (a restauração
    troca também os logs):   scripts/backup-cifrado.sh excluidas > excluidas.txt
 3b. Pelo painel: /_/ > Settings > Backups > "Upload backup" com mesa.zip e depois "Restore".
    Ou à mão: pare o servidor, mova server/pb_data para server/pb_data.antes-AAAAMMDD,
    crie server/pb_data e extraia mesa.zip dentro dela; suba o servidor.
 4. Confira o login e algumas mesas. Só apague pb_data.antes-* depois de conferir.
 5. Contas excluídas depois da data da cópia voltam com ela: exclua de novo as de
    excluidas.txt (/_/ > users, ou pela API como superusuário) antes de reabrir o
    servidor ao público (LGPD art. 18 / GDPR art. 17). Depois apague excluidas.txt.
EOF
}

case "${1:-}" in
  enviar) cmd_enviar ;;
  testar) shift; cmd_testar "$@" ;;
  restaurar) cmd_restaurar ;;
  excluidas) cmd_excluidas ;;
  *) sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
