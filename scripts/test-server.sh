#!/usr/bin/env bash
# Confere as regras de acesso do servidor num banco temporário.
# Uso: npm run test:server   (precisa de server/pocketbase; veja npm run server:get)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PB="${POCKETBASE_BIN:-$ROOT/server/pocketbase}"
PORT=8099
TMP="$(mktemp -d)"
"$PB" serve --http "127.0.0.1:$PORT" --dir "$TMP/data" \
  --migrationsDir "$ROOT/server/pb_migrations" --hooksDir "$ROOT/server/pb_hooks" >"$TMP/log" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null' EXIT
B="http://127.0.0.1:$PORT/api"
for _ in $(seq 1 40); do curl -fsS "$B/health" >/dev/null 2>&1 && break; sleep 0.25; done

FAIL=0
code() { curl -sS -o "$TMP/out" -w '%{http_code}' -H 'Content-Type: application/json' "$@"; }
field() { python3 -c "import json,sys;d=json.load(open('$TMP/out'));print(eval(sys.argv[1]))" "$1"; }
expect() { # descrição, obtido, esperado
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FALHA $1 (obtido $2, esperado $3)"; FAIL=1; fi
}
signup() { code -X POST "$B/collections/users/records" -d "{\"email\":\"$1\",\"password\":\"senha12345\",\"passwordConfirm\":\"senha12345\",\"name\":\"$2\",\"role\":\"${3:-user}\"}"; }
login() { code -X POST "$B/collections/users/auth-with-password" -d "{\"identity\":\"$1\",\"password\":\"senha12345\"}" >/dev/null; }
widget() { echo "{\"id\":\"$1\",\"owner\":\"$2\",\"type\":\"sticky\",\"title\":\"n\",\"x\":1,\"y\":2,\"w\":3,\"h\":4,\"z\":1,\"closed\":false,\"data\":{\"text\":\"oi\"},\"clientUpdated\":5}"; }

expect "primeira conta é criada" "$(signup ana@ex.org Ana)" 200
expect "primeira conta vira admin" "$(field 'd["role"]')" admin
expect "segunda conta é criada" "$(signup bia@ex.org Bia)" 200
expect "segunda conta é user" "$(field 'd["role"]')" user
expect "cadastro pedindo admin é recusado" "$(signup mal@ex.org Mal admin)" 400
login ana@ex.org; TA="$(field 'd["token"]')"; A="$(field 'd["record"]["id"]')"
login bia@ex.org; TB="$(field 'd["token"]')"; BI="$(field 'd["record"]["id"]')"
W=aaaaaaaaaaaaaa
R="$B/collections/widgets/records"; U="$B/collections/users/records"
expect "usuária cria o próprio widget" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(widget ${W}1 "$BI")")" 200
expect "não cria widget em nome de outra conta" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(widget ${W}2 "$A")")" 400
expect "sem login não cria widget" "$(code -X POST "$R" -d "$(widget ${W}3 "$BI")")" 400
expect "outra conta não lê o widget" "$(code "$R/${W}1" -H "Authorization: $TA")" 404
code "$R" -H "Authorization: $TA" >/dev/null
expect "outra conta não o vê na lista" "$(field 'd["totalItems"]')" 0
expect "outra conta não altera o widget" "$(code -X PATCH "$R/${W}1" -H "Authorization: $TA" -d '{"title":"x"}')" 404
expect "dona atualiza o próprio widget" "$(code -X PATCH "$R/${W}1" -H "Authorization: $TB" -d '{"title":"novo"}')" 200
expect "dona não transfere o widget" "$(code -X PATCH "$R/${W}1" -H "Authorization: $TB" -d "{\"owner\":\"$A\"}")" 404
expect "ninguém muda o próprio papel" "$(code -X PATCH "$U/$BI" -H "Authorization: $TB" -d '{"role":"admin"}')" 404
expect "cada um altera o próprio nome" "$(code -X PATCH "$U/$BI" -H "Authorization: $TB" -d '{"name":"Bia B"}')" 200
code "$U" -H "Authorization: $TB" >/dev/null
expect "usuária só enxerga a própria conta" "$(field 'd["totalItems"]')" 1
code "$U" -H "Authorization: $TA" >/dev/null
expect "admin enxerga todas as contas" "$(field 'd["totalItems"]')" 2
expect "admin muda o papel de outra conta" "$(code -X PATCH "$U/$BI" -H "Authorization: $TA" -d '{"role":"reader"}')" 200
expect "leitora não cria widget" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(widget ${W}4 "$BI")")" 400
expect "leitora não altera widget" "$(code -X PATCH "$R/${W}1" -H "Authorization: $TB" -d '{"title":"y"}')" 404
expect "leitora ainda lê o que já tinha" "$(code "$R/${W}1" -H "Authorization: $TB")" 200
expect "admin devolve o papel" "$(code -X PATCH "$U/$BI" -H "Authorization: $TA" -d '{"role":"user"}')" 200
expect "dona apaga o próprio widget" "$(code -X DELETE "$R/${W}1" -H "Authorization: $TB")" 204

[ $FAIL = 0 ] && echo "Todas as regras conferem." || echo "Há regras que não conferem."
exit $FAIL
