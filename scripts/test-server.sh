#!/usr/bin/env bash
# Confere as regras de acesso do servidor num banco temporário.
# Uso: npm run test:server   (precisa de server/pocketbase; veja npm run server:get)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PB="${POCKETBASE_BIN:-$ROOT/server/pocketbase}"
# Windows (Git Bash): o binário é pocketbase.exe, e o Python e o PocketBase nativos não
# entendem caminhos /tmp/...; cygpath -m os converte para C:/...
[ -z "${POCKETBASE_BIN:-}" ] && [ ! -e "$PB" ] && [ -e "$PB.exe" ] && PB="$PB.exe"
PORT=8099
TMP="$(mktemp -d)"
command -v cygpath >/dev/null 2>&1 && TMP="$(cygpath -m "$TMP")"
DIRS=(--dir "$TMP/data" --migrationsDir "$ROOT/server/pb_migrations" --hooksDir "$ROOT/server/pb_hooks")
# Superusuário do banco de teste (o painel /_/ e a API de configurações).
"$PB" superuser upsert root@ex.org senhaRoot12345 --dir "$TMP/data" >/dev/null 2>&1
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
LV="$(sed -n 's/^const LEGAL_VERSION = "\(.*\)";/\1/p' "$ROOT/server/pb_hooks/mesa.js")"
signup() { code -X POST "$B/collections/users/records" -d "{\"email\":\"$1\",\"password\":\"senha12345\",\"passwordConfirm\":\"senha12345\",\"name\":\"$2\",\"role\":\"${3:-user}\",\"termsVersion\":\"$LV\"}"; }
login() { code -X POST "$B/collections/users/auth-with-password" -d "{\"identity\":\"$1\",\"password\":\"senha12345\"}" >/dev/null; }
widget() { echo "{\"id\":\"$1\",\"key\":\"${3:-$1}\",\"owner\":\"$2\",\"type\":\"sticky\",\"title\":\"n\",\"x\":1,\"y\":2,\"w\":3,\"h\":4,\"z\":1,\"closed\":false,\"data\":{\"text\":\"oi\"},\"clientUpdated\":5}"; }

code -X POST "$B/collections/_superusers/auth-with-password" -d '{"identity":"root@ex.org","password":"senhaRoot12345"}' >/dev/null
TS="$(field 'd["token"]')"
S="$B/collections/mesa_settings/records/mesasettings000"

code "$B/mesa/config" >/dev/null
expect "servidor novo: cadastro só por convite" "$(field 'd["signup"]')" invite
expect "servidor novo: avisa que não há Administrador" "$(field 'd["firstRun"]')" True
expect "servidor novo: cadastro sem convite é recusado" "$(signup zed@ex.org Zed)" 400
code "$B/mesa/config" >/dev/null
expect "servidor novo: exige e-mail confirmado" "$(field 'd["requireVerified"]')" True
code "$B/settings" -H "Authorization: $TS" >/dev/null
expect "limite de requisições ligado" "$(field 'd["rateLimits"]["enabled"]')" True
expect "limite de tentativas de senha configurado" "$(field '[r["maxRequests"] for r in d["rateLimits"]["rules"] if r["label"]=="*:authWithPassword"][0]')" 10
expect "logs guardados por 14 dias" "$(field 'd["logs"]["maxDays"]')" 14
expect "logs sem o IP" "$(field 'd["logs"]["logIP"]')" False
for _ in $(seq 1 10); do login zed@ex.org; done
expect "11ª tentativa de senha em 1 minuto é barrada" "$(code -X POST "$B/collections/users/auth-with-password" -d '{"identity":"zed@ex.org","password":"errada123"}')" 429
# A bateria faz centenas de pedidos seguidos do mesmo IP: desliga o limite daqui em diante.
code -X PATCH "$B/settings" -H "Authorization: $TS" -d '{"rateLimits":{"enabled":false}}' >/dev/null
expect "limite desligado só para a bateria" "$(field 'd["rateLimits"]["enabled"]')" False
# O resto da bateria usa o cadastro aberto e sem confirmação (o Administrador pode escolher).
code -X PATCH "$S" -H "Authorization: $TS" -d '{"signup":"open","requireVerified":false}' >/dev/null

expect "primeira conta é criada" "$(signup ana@ex.org Ana)" 200
expect "primeira conta NÃO vira admin" "$(field 'd["role"]')" user
expect "comando mesa-admin promove uma conta existente" "$("$PB" mesa-admin ana@ex.org "${DIRS[@]}" >/dev/null 2>&1; echo $?)" 0
code "$B/collections/users/records?filter=(email='ana@ex.org')" -H "Authorization: $TS" >/dev/null
expect "conta promovida é admin" "$(field 'd["items"][0]["role"]')" admin
expect "mesa-admin sem senha não cria conta nova" "$("$PB" mesa-admin novo@ex.org "${DIRS[@]}" >/dev/null 2>&1; echo $?)" 1
expect "mesa-admin cria conta nova com MESA_ADMIN_SENHA" "$(MESA_ADMIN_SENHA=senha12345 "$PB" mesa-admin root2@ex.org "${DIRS[@]}" >/dev/null 2>&1; echo $?)" 0
code "$B/collections/users/records?filter=(email='root2@ex.org')" -H "Authorization: $TS" >/dev/null
expect "conta criada pelo comando é admin e confirmada" "$(field 'd["items"][0]["role"] + str(d["items"][0]["verified"])')" adminTrue
code -X DELETE "$B/collections/users/records/$(field 'd["items"][0]["id"]')" -H "Authorization: $TS" >/dev/null
expect "segunda conta é criada" "$(signup bia@ex.org Bia)" 200
expect "segunda conta é user" "$(field 'd["role"]')" user
expect "versão dos termos igual no app e no servidor" "$LV" "$(sed -n "s/^export const LEGAL_VERSION = '\(.*\)';/\1/p" "$ROOT/src/lib/legal/versao.ts")"
expect "cadastro sem aceite dos termos é recusado" "$(code -X POST "$B/collections/users/records" -d '{"email":"semaceite@ex.org","password":"senha12345","passwordConfirm":"senha12345","name":"S"}')" 400
expect "cadastro com versão antiga dos termos é recusado" "$(code -X POST "$B/collections/users/records" -d '{"email":"semaceite@ex.org","password":"senha12345","passwordConfirm":"senha12345","name":"S","termsVersion":"2000-01-01"}')" 400
expect "cadastro grava a versão aceita" "$(signup gil@ex.org Gil >/dev/null; field 'd["termsVersion"]')" "$LV"
expect "cadastro grava a data do aceite" "$(field 'len(d["termsAcceptedAt"]) > 0')" True
login gil@ex.org; TG="$(field 'd["token"]')"; GI="$(field 'd["record"]["id"]')"
expect "a pessoa não altera a versão aceita direto" "$(code -X PATCH "$B/collections/users/records/$GI" -H "Authorization: $TG" -d '{"termsVersion":"x"}')" 404
expect "aceite de versão errada é recusado" "$(code -X POST "$B/mesa/terms/accept" -H "Authorization: $TG" -d '{"version":"x"}')" 400
expect "aceite da versão atual é gravado" "$(code -X POST "$B/mesa/terms/accept" -H "Authorization: $TG" -d "{\"version\":\"$LV\"}")" 200
expect "sem login não aceita termos" "$(code -X POST "$B/mesa/terms/accept" -d "{\"version\":\"$LV\"}")" 401
code "$B/mesa/config" >/dev/null
expect "configuração informa a versão dos termos" "$(field 'd["legalVersion"]')" "$LV"
code -X DELETE "$B/collections/users/records/$GI" -H "Authorization: $TS" >/dev/null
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


# ------------------------------- extensões --------------------------------
expect "terceira conta é criada" "$(signup caio@ex.org Caio)" 200
login caio@ex.org; TC="$(field 'd["token"]')"
E="$B/collections/extensions/records"; X="$B/mesa/ext"
payload() { python3 -c 'import json,sys;print(json.dumps({"code":"/* @mesa {\"name\":\"Teste\",\"version\":\"1.0.0\"} */ Mesa.widget({mount:function(){}});"+sys.argv[1],"share":sys.argv[2]=="1","licenseName":"LICENSE.txt","licenseText":sys.argv[3]}))' "$@"; }
big() { python3 -c 'import json,sys;print(json.dumps({"id":sys.argv[1],"key":sys.argv[1],"owner":sys.argv[2],"type":"ext:"+sys.argv[3],"title":"e","x":0,"y":0,"w":300,"h":200,"z":1,"closed":False,"data":{"t":"x"*int(sys.argv[4])},"clientUpdated":1}))' "$@"; }

expect "arquivo sem cabeçalho é recusado" "$(code -X POST "$X" -H "Authorization: $TB" -d '{"code":"alert(1)"}')" 400
expect "sem login não envia extensão" "$(code -X POST "$X" -d "$(payload '' 0 '')")" 401
expect "envio sem licença pedindo compartilhar é aceito" "$(code -X POST "$X" -H "Authorization: $TB" -d "$(payload '' 1 '')")" 200
EX="$(field 'd["id"]')"
expect "sem licença o compartilhamento fica bloqueado" "$(field 'd["share"]')" False
expect "todo envio entra como pendente" "$(field 'd["status"]')" pending
expect "mesmo arquivo de novo é recusado" "$(code -X POST "$X" -H "Authorization: $TB" -d "$(payload '' 0 '')")" 400
expect "arquivo com laço infinito recebe aviso" "$(code -X POST "$X" -H "Authorization: $TB" -d "$(payload 'while(true){}' 0 '')")" 200
expect "aviso da verificação fica registrado" "$(field 'len(d["warnings"])')" 1
expect "outra conta não vê extensão pendente" "$(code "$E/$EX" -H "Authorization: $TC")" 404
expect "avaliador/admin vê extensão pendente" "$(code "$E/$EX" -H "Authorization: $TA")" 200
expect "dono não altera a situação pela API" "$(code -X PATCH "$E/$EX" -H "Authorization: $TB" -d '{"status":"approved","public":true}')" 403
expect "em avaliação: 16 KB por widget, acima é recusado" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(big bbbbbbbbbbbbbb1 "$BI" "$EX" 20000)")" 400
expect "em avaliação: widget pequeno é aceito" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(big bbbbbbbbbbbbbb1 "$BI" "$EX" 100)")" 200
expect "em avaliação: segundo widget aberto é aceito" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(big bbbbbbbbbbbbbb2 "$BI" "$EX" 100)")" 200
expect "em avaliação: terceiro widget aberto é recusado" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(big bbbbbbbbbbbbbb3 "$BI" "$EX" 100)")" 400
expect "compartilhar depois sem licença é recusado" "$(code -X POST "$X/$EX/share" -H "Authorization: $TB" -d '{}')" 400
expect "compartilhar depois com licença é aceito" "$(code -X POST "$X/$EX/share" -H "Authorization: $TB" -d '{"licenseName":"LICENSE.txt","licenseText":"MIT"}')" 200
expect "outra conta não compartilha a extensão alheia" "$(code -X POST "$X/$EX/share" -H "Authorization: $TC" -d '{"licenseText":"x"}')" 404
expect "usuário comum não aprova" "$(code -X POST "$X/$EX/decide" -H "Authorization: $TC" -d '{"approve":true}')" 403
expect "dono não aprova a própria extensão" "$(code -X POST "$X/$EX/decide" -H "Authorization: $TB" -d '{"approve":true}')" 403
expect "ainda não aprovada não instala" "$(code -X POST "$X/$EX/install" -H "Authorization: $TC")" 404
expect "admin aprova" "$(code -X POST "$X/$EX/decide" -H "Authorization: $TA" -d '{"approve":true}')" 200
expect "aprovada com licença e permissão vai ao catálogo" "$(field 'd["public"]')" True
expect "aprovada: 100 KB por widget é aceito" "$(code -X PATCH "$R/bbbbbbbbbbbbbb1" -H "Authorization: $TB" -d "$(big bbbbbbbbbbbbbb1 "$BI" "$EX" 100000)")" 200
code "$E?filter=(public=true)" -H "Authorization: $TC" >/dev/null
expect "outra conta vê a extensão no catálogo" "$(field 'd["totalItems"]')" 1
expect "outra conta instala do catálogo" "$(code -X POST "$X/$EX/install" -H "Authorization: $TC")" 200
expect "dono retira do catálogo sem depender do avaliador" "$(code -X POST "$X/$EX/unshare" -H "Authorization: $TB")" 200
code "$E?filter=(public=true)" -H "Authorization: $TC" >/dev/null
expect "retirada some do catálogo" "$(field 'd["totalItems"]')" 0
code "$B/collections/installs/records" -H "Authorization: $TC" >/dev/null
expect "quem instalou antes continua com a cópia" "$(field 'd["totalItems"]')" 1
expect "depois da retirada ninguém novo instala" "$(code -X POST "$X/$EX/install" -H "Authorization: $TA")" 404
expect "quem instalou grava 100 KB mesmo após a retirada" "$(code -X POST "$R" -H "Authorization: $TC" -d "$(big cccccccccccccc1 "$(python3 -c "import json,base64,sys;t=sys.argv[1].split('.')[1];t+='='*(-len(t)%4);print(json.loads(base64.urlsafe_b64decode(t))['id'])" "$TC")" "$EX" 100000)")" 200
expect "dono volta a compartilhar" "$(code -X POST "$X/$EX/share" -H "Authorization: $TB" -d '{}')" 200
code "$E?filter=(public=true)" -H "Authorization: $TC" >/dev/null
expect "extensão volta ao catálogo" "$(field 'd["totalItems"]')" 1
expect "fechamento à força é registrado" "$(code -X POST "$X/$EX/strike" -H "Authorization: $TC")" 200
AU="$B/collections/ext_audit/records?perPage=100"
code "$AU&filter=(ext='$EX')" -H "Authorization: $TB" >/dev/null
expect "dono vê o histórico da própria extensão" "$(field '",".join(sorted(set(i["event"] for i in d["items"])))')" "approved_public,forced_close,reshare,share_later,upload,withdraw"
code "$AU" -H "Authorization: $TC" >/dev/null
expect "outra conta não vê histórico alheio" "$(field 'd["totalItems"]')" 0
code "$AU" -H "Authorization: $TA" >/dev/null
expect "admin vê o histórico de todas" "$(field 'd["totalItems"] >= 7')" True
expect "ninguém escreve na auditoria pela API" "$(code -X POST "$B/collections/ext_audit/records" -H "Authorization: $TA" -d "{\"ext\":\"$EX\",\"event\":\"approved\"}")" 403
expect "avaliador retira do catálogo" "$(code -X POST "$X/$EX/unshare" -H "Authorization: $TA")" 200
expect "admin recusa outra extensão" "$(code -X POST "$X" -H "Authorization: $TB" -d "$(payload '//v2' 0 '')" >/dev/null; code -X POST "$X/$(field 'd["id"]')/decide" -H "Authorization: $TA" -d '{"approve":false}')" 200
EJ="$(field 'd["id"]')"
expect "recusada: widget é bloqueado" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(big bbbbbbbbbbbbbb9 "$BI" "$EJ" 10)")" 403
expect "dono remove a extensão" "$(code -X POST "$X/$EX/remove" -H "Authorization: $TB")" 200
code "$E/$EX" -H "Authorization: $TB" >/dev/null
expect "removida: o código sai do servidor" "$(field 'd["code"]')" ""
code "$AU&filter=(ext='$EX')" -H "Authorization: $TB" >/dev/null
expect "removida: o histórico permanece" "$(field 'd["totalItems"] >= 8')" True


# ------------------------------ administração ------------------------------
S="$B/collections/mesa_settings/records/mesasettings000"
code "$B/mesa/config" >/dev/null
expect "configuração pública informa o modo de cadastro" "$(field 'd["signup"]')" open
expect "usuária não lê as opções do servidor" "$(code "$S" -H "Authorization: $TB")" 404
expect "usuária não altera as opções do servidor" "$(code -X PATCH "$S" -H "Authorization: $TB" -d '{"signup":"open"}')" 404
expect "usuária não gera convite" "$(code -X POST "$B/mesa/invites" -H "Authorization: $TB" -d '{}')" 403
expect "admin fecha o cadastro" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"signup":"closed"}')" 200
expect "cadastro fechado recusa conta nova" "$(signup dani@ex.org Dani)" 403
expect "admin muda para cadastro por convite" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"signup":"invite"}')" 200
expect "sem convite o cadastro é recusado" "$(signup dani@ex.org Dani)" 400
expect "admin gera convite" "$(code -X POST "$B/mesa/invites" -H "Authorization: $TA" -d '{"note":"Dani","days":3}')" 200
INV="$(field 'd["code"]')"
inv() { code -X POST "$U" -d "{\"email\":\"$1\",\"password\":\"senha12345\",\"passwordConfirm\":\"senha12345\",\"name\":\"x\",\"role\":\"user\",\"invite\":\"$2\",\"termsVersion\":\"$LV\"}"; }
expect "convite inválido é recusado" "$(inv dani@ex.org errado)" 400
expect "convite válido cria a conta" "$(inv dani@ex.org "$INV")" 200
expect "convite usado não vale de novo" "$(inv eva@ex.org "$INV")" 400
expect "admin exige e-mail confirmado" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"signup":"open","requireVerified":true}')" 200
expect "sem e-mail confirmado não grava widget" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(widget ${W}5 "$BI")")" 403
expect "sem e-mail confirmado não envia extensão" "$(code -X POST "$X" -H "Authorization: $TB" -d "$(payload '//v9' 0 '')")" 403
expect "admin grava mesmo sem confirmar" "$(code -X POST "$R" -H "Authorization: $TA" -d "$(widget ${W}6 "$A")")" 200
expect "admin reduz a cota para 1 widget" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"requireVerified":false,"maxWidgets":1}')" 200
expect "acima da cota de widgets é recusado" "$(code -X POST "$R" -H "Authorization: $TA" -d "$(widget ${W}7 "$A")")" 400
expect "dentro da cota, atualizar continua valendo" "$(code -X PATCH "$R/${W}6" -H "Authorization: $TA" -d '{"title":"ok"}')" 200


# --------------------- etapa 4, fase 1: chave na conta e preferências ---------------------
expect "admin devolve a cota de widgets" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"maxWidgets":300}')" 200
expect "widget novo com chave própria é aceito" "$(code -X POST "$R" -H "Authorization: $TC" -d "$(widget dddddddddddddd1 "$(python3 -c "import json,base64,sys;t=sys.argv[1].split('.')[1];t+='='*(-len(t)%4);print(json.loads(base64.urlsafe_b64decode(t))['id'])" "$TC")" chavecaio001)")" 200
CI="$(field 'd["owner"]')"
expect "a chave volta no registro" "$(field 'd["key"]')" chavecaio001
expect "mesma chave na mesma conta é recusada" "$(code -X POST "$R" -H "Authorization: $TC" -d "$(widget dddddddddddddd2 "$CI" chavecaio001)")" 400
expect "mesma chave em outra conta é aceita" "$(code -X POST "$R" -H "Authorization: $TA" -d "$(widget dddddddddddddd3 "$A" chavecaio001)")" 200
expect "chave fora do formato é recusada" "$(code -X POST "$R" -H "Authorization: $TC" -d "$(widget dddddddddddddd4 "$CI" 'Chave Ruim')")" 400
expect "a chave não pode mudar depois de criada" "$(code -X PATCH "$R/dddddddddddddd1" -H "Authorization: $TC" -d '{"key":"outrachave01"}')" 404
expect "o campo guardado é gravado" "$(code -X PATCH "$R/dddddddddddddd1" -H "Authorization: $TC" -d '{"kept":true}')" 200
expect "guardado volta como verdadeiro" "$(field 'd["kept"]')" True
expect "cada um grava as próprias preferências" "$(code -X PATCH "$U/$CI" -H "Authorization: $TC" -d '{"prefs":{"appearance":{"bg":"#223344","grid":false}}}')" 200
expect "preferências voltam gravadas" "$(field 'd["prefs"]["appearance"]["bg"]')" "#223344"
expect "ninguém grava as preferências de outra conta" "$(code -X PATCH "$U/$CI" -H "Authorization: $TB" -d '{"prefs":{}}')" 404

# ------------------------------ etapa 4, fase 3: imagens ------------------------------
F="$B/collections/files/records"
python3 - "$TMP" <<'PY'
import zlib, struct, sys, os
def png(w, h, noise=False):
    row = lambda: os.urandom(w * 3) if noise else b'\x20\x60\xa0' * w
    raw = b''.join(b'\x00' + row() for _ in range(h))
    c = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(raw)) + c(b'IEND', b'')
open(sys.argv[1] + '/a.png', 'wb').write(png(40, 30))
open(sys.argv[1] + '/grande.png', 'wb').write(png(640, 640, True))
open(sys.argv[1] + '/nota.txt', 'w').write('não sou imagem')
PY
up() { # token, dono, chave, arquivo
  curl -sS -o "$TMP/out" -w '%{http_code}' -H "Authorization: $1" -F "owner=$2" -F "key=$3" -F "size=1" -F "file=@$4" "$F"
}
expect "dona envia uma imagem" "$(up "$TC" "$CI" imgcaio0001 "$TMP/a.png")" 200
FID="$(field 'd["id"]')"; FNAME="$(field 'd["file"]')"
expect "o tamanho vem do arquivo, não do declarado" "$(field 'd["size"]')" "$(wc -c < "$TMP/a.png" | tr -d ' ')"
expect "o tipo vem do arquivo" "$(field 'd["mime"]')" image/png
expect "mesma chave de imagem na conta é recusada" "$(up "$TC" "$CI" imgcaio0001 "$TMP/a.png")" 400
expect "arquivo que não é imagem é recusado" "$(up "$TC" "$CI" imgcaio0002 "$TMP/nota.txt")" 400
expect "não envia imagem em nome de outra conta" "$(up "$TC" "$A" imgcaio0003 "$TMP/a.png")" 400
expect "outra conta não vê a imagem" "$(code "$F/$FID" -H "Authorization: $TA")" 404
code "$F" -H "Authorization: $TA" >/dev/null
expect "outra conta não a vê na lista" "$(field 'd["totalItems"]')" 0
expect "imagem não pode ser alterada" "$(code -X PATCH "$F/$FID" -H "Authorization: $TC" -d '{"key":"outra00001"}')" 403
FURL="$B/files/files/$FID/$FNAME"
expect "sem token o arquivo protegido não sai" "$(curl -sS -o /dev/null -w '%{http_code}' "$FURL")" 404
code -X POST "$B/files/token" -H "Authorization: $TC" >/dev/null; FT="$(field 'd["token"]')"
expect "com o token da dona o arquivo sai" "$(curl -sS -o /dev/null -w '%{http_code}' "$FURL?token=$FT")" 200
expect "a versão de tela também sai" "$(curl -sS -o /dev/null -w '%{http_code}' "$FURL?token=$FT&thumb=1600x0")" 200
code -X POST "$B/files/token" -H "Authorization: $TA" >/dev/null; FTA="$(field 'd["token"]')"
expect "com o token de outra conta não sai" "$(curl -sS -o /dev/null -w '%{http_code}' "$FURL?token=$FTA")" 404
code "$B/mesa/usage" -H "Authorization: $TC" >/dev/null
expect "o uso conta os bytes das imagens" "$(field 'd["files"]')" "$(wc -c < "$TMP/a.png" | tr -d ' ')"
expect "admin torna a usuária leitora" "$(code -X PATCH "$U/$BI" -H "Authorization: $TA" -d '{"role":"reader"}')" 200
expect "leitora não envia imagem" "$(up "$TB" "$BI" imgbia00001 "$TMP/a.png")" 400
expect "admin devolve o papel" "$(code -X PATCH "$U/$BI" -H "Authorization: $TA" -d '{"role":"user"}')" 200
expect "admin reduz a cota para 1 MB" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"maxDataMB":1}')" 200
expect "imagem acima da cota é recusada" "$(up "$TC" "$CI" imgcaio0004 "$TMP/grande.png")" 400
expect "admin devolve a cota de dados" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"maxDataMB":50}')" 200
expect "segunda imagem, que nenhum widget cita" "$(up "$TC" "$CI" imgsolta001 "$TMP/a.png")" 200
FSOLTA="$(field 'd["id"]')"
expect "widget que cita a primeira imagem" "$(code -X POST "$R" -H "Authorization: $TC" -d "{\"key\":\"comimagem01\",\"owner\":\"$CI\",\"type\":\"image\",\"title\":\"i\",\"x\":0,\"y\":0,\"w\":1,\"h\":1,\"z\":1,\"closed\":false,\"data\":{\"file\":\"imgcaio0001\"},\"clientUpdated\":1}")" 200
expect "usuária não roda a limpeza" "$(code -X POST "$B/mesa/files/cleanup" -H "Authorization: $TC" -d '{"days":0}')" 403
expect "admin roda a limpeza" "$(code -X POST "$B/mesa/files/cleanup" -H "Authorization: $TA" -d '{"days":0}')" 200
expect "a limpeza apaga só a imagem sem uso" "$(field 'd["removed"]')" 1
expect "a imagem citada continua" "$(code "$F/$FID" -H "Authorization: $TC")" 200
expect "a imagem sem uso foi apagada" "$(code "$F/$FSOLTA" -H "Authorization: $TC")" 404

# Mesas (etapa 4, fase 4)
D="$B/collections/desks/records"
desk() { echo "{\"key\":\"$1\",\"owner\":\"$2\",\"name\":\"${3:-Mesa}\",\"order\":1,\"clientUpdated\":1}"; }
expect "usuária cria a mesa principal" "$(code -X POST "$D" -H "Authorization: $TB" -d "$(desk principal "$BI" Principal)")" 200
DP="$(field 'd["id"]')"
expect "usuária cria outra mesa" "$(code -X POST "$D" -H "Authorization: $TB" -d "$(desk provas01 "$BI" Provas)")" 200
DX="$(field 'd["id"]')"
expect "chave de mesa repetida é recusada" "$(code -X POST "$D" -H "Authorization: $TB" -d "$(desk provas01 "$BI")")" 400
expect "não cria mesa em nome de outra conta" "$(code -X POST "$D" -H "Authorization: $TB" -d "$(desk alheia01 "$A")")" 400
expect "mesa sem nome é recusada" "$(code -X POST "$D" -H "Authorization: $TB" -d "{\"key\":\"semnome1\",\"owner\":\"$BI\",\"name\":\"\"}")" 400
expect "outra conta não vê a mesa" "$(code "$D/$DX" -H "Authorization: $TA")" 404
code "$D" -H "Authorization: $TA" >/dev/null
expect "outra conta não a vê na lista" "$(field 'd["totalItems"]')" 0
expect "outra conta não renomeia a mesa" "$(code -X PATCH "$D/$DX" -H "Authorization: $TA" -d '{"name":"x"}')" 404
expect "dona renomeia a mesa" "$(code -X PATCH "$D/$DX" -H "Authorization: $TB" -d '{"name":"Provas finais"}')" 200
expect "dona não troca a chave da mesa" "$(code -X PATCH "$D/$DX" -H "Authorization: $TB" -d '{"key":"outra001"}')" 404
expect "dona não transfere a mesa" "$(code -X PATCH "$D/$DX" -H "Authorization: $TB" -d "{\"owner\":\"$A\"}")" 404
expect "widget permanente com ajuste por mesa" "$(code -X PATCH "$R/dddddddddddddd1" -H "Authorization: $TC" -d '{"desk":"provas01","permanent":true,"hiddenIn":["principal"],"places":{"principal":{"x":1,"y":2,"w":3,"h":4,"z":5}}}')" 200
expect "o ajuste por mesa fica guardado" "$(field 'd["places"]["principal"]["z"]')" 5
expect "chave de mesa inválida no widget é recusada" "$(code -X PATCH "$R/dddddddddddddd1" -H "Authorization: $TC" -d '{"desk":"Mesa X"}')" 400
expect "a mesa principal não pode ser excluída" "$(code -X DELETE "$D/$DP" -H "Authorization: $TB")" 404
expect "outra conta não exclui a mesa" "$(code -X DELETE "$D/$DX" -H "Authorization: $TA")" 404
expect "admin torna a usuária leitora" "$(code -X PATCH "$U/$BI" -H "Authorization: $TA" -d '{"role":"reader"}')" 200
expect "leitora não cria mesa" "$(code -X POST "$D" -H "Authorization: $TB" -d "$(desk leitora1 "$BI")")" 400
expect "leitora não exclui mesa" "$(code -X DELETE "$D/$DX" -H "Authorization: $TB")" 404
expect "admin devolve o papel" "$(code -X PATCH "$U/$BI" -H "Authorization: $TA" -d '{"role":"user"}')" 200
expect "dona exclui outra mesa" "$(code -X DELETE "$D/$DX" -H "Authorization: $TB")" 204
OK=1; for i in $(seq 1 49); do c="$(code -X POST "$D" -H "Authorization: $TC" -d "$(desk "lim$(printf %05d $i)" "$CI")")"; [ "$c" = 200 ] || OK=0; done
expect "cabem 49 mesas além da principal" "$OK" 1
code -X POST "$D" -H "Authorization: $TC" -d "$(desk lim00050 "$CI")" >/dev/null
expect "a 51ª mesa é recusada" "$(code -X POST "$D" -H "Authorization: $TC" -d "$(desk lim00051 "$CI")")" 400

# Menções (etapa 4, fase 4)
mw() { echo "{\"key\":\"$1\",\"owner\":\"$BI\",\"type\":\"${3:-sticky}\",\"title\":\"m\",\"x\":0,\"y\":0,\"w\":1,\"h\":1,\"z\":1,\"closed\":true,\"data\":{},\"clientUpdated\":1,\"mentions\":$2}"; }
expect "widget citado é criado" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(mw menc0002 '[]')")" 200
expect "widget com menções é criado" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(mw menc0001 '["menc0002","menc0002","Inválida","menc0001",7]')")" 200
M1="$(field 'd["id"]')"
expect "o servidor limpa a lista de menções" "$(field '",".join(d["mentions"])')" menc0002
code -X POST "$X" -H "Authorization: $TB" -d "$(payload '//menções' 0 '')" >/dev/null; EP="$(field 'd["id"]')"
expect "widget de extensão em avaliação é aceito" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(mw menc0003 '["menc0002"]' "ext:$EP")")" 200
expect "extensão em avaliação não cita ninguém" "$(field 'len(d["mentions"])')" 0
expect "citar widget de extensão em avaliação é ignorado" "$(code -X PATCH "$R/$M1" -H "Authorization: $TB" -d '{"mentions":["menc0002","menc0003"]}' >/dev/null; field '",".join(d["mentions"])')" menc0002
expect "removido com herdeiro inválido é recusado" "$(code -X PATCH "$R/$M1" -H "Authorization: $TB" -d '{"gone":true,"heir":"Outro!"}')" 400
expect "removido com herdeiro é gravado" "$(code -X PATCH "$R/$M1" -H "Authorization: $TB" -d '{"gone":true,"heir":"menc0002"}')" 200
expect "o herdeiro fica guardado" "$(field 'd["heir"]')" menc0002
expect "outra conta não vê as menções" "$(code "$R/$M1" -H "Authorization: $TA")" 404

# Gaveta de ideias e mapa global (etapa 4, fase 4)
C="$B/collections"
expect "usuária cria uma tag da Gaveta" "$(code -X POST "$C/tags/records" -H "Authorization: $TB" -d "{\"key\":\"tagideia1\",\"owner\":\"$BI\",\"name\":\"Prova\",\"scope\":\"gaveta\"}")" 200
expect "tag com escopo inválido é recusada" "$(code -X POST "$C/tags/records" -H "Authorization: $TB" -d "{\"key\":\"tagideia2\",\"owner\":\"$BI\",\"name\":\"X\",\"scope\":\"outro\"}")" 400
expect "tag fixa é criada" "$(code -X POST "$C/tags/records" -H "Authorization: $TB" -d "{\"key\":\"tagfixa01\",\"owner\":\"$BI\",\"name\":\"Fixa\",\"scope\":\"mapa\",\"fixed\":true}")" 200
TF="$(field 'd["id"]')"
expect "tag fixa não é apagada" "$(code -X DELETE "$C/tags/records/$TF" -H "Authorization: $TB")" 400
expect "tag fixa não deixa de ser fixa" "$(code -X PATCH "$C/tags/records/$TF" -H "Authorization: $TB" -d '{"fixed":false}')" 400
expect "ideia com tags é criada" "$(code -X POST "$C/ideas/records" -H "Authorization: $TB" -d "{\"key\":\"ideia0001\",\"owner\":\"$BI\",\"text\":\"Estudar @[w:menc0002]\",\"tags\":[\"tagideia1\",\"tagideia1\",\"Ruim!\"],\"desk\":\"principal\",\"deskName\":\"Principal\"}")" 200
ID1="$(field 'd["id"]')"
expect "o servidor limpa as tags da ideia" "$(field '",".join(d["tags"])')" tagideia1
expect "outra conta não vê a ideia" "$(code "$C/ideas/records/$ID1" -H "Authorization: $TA")" 404
expect "outra conta não altera a ideia" "$(code -X PATCH "$C/ideas/records/$ID1" -H "Authorization: $TA" -d '{"text":"x"}')" 404
expect "item do mapa global é criado" "$(code -X POST "$C/map_items/records" -H "Authorization: $TB" -d "{\"key\":\"item00001\",\"owner\":\"$BI\",\"widget\":\"menc0002\",\"x\":10,\"y\":20}")" 200
expect "item sem widget é recusado" "$(code -X POST "$C/map_items/records" -H "Authorization: $TB" -d "{\"key\":\"item00002\",\"owner\":\"$BI\",\"x\":1,\"y\":2}")" 400
expect "ligação manual é criada" "$(code -X POST "$C/map_links/records" -H "Authorization: $TB" -d "{\"key\":\"liga00001\",\"owner\":\"$BI\",\"a\":\"item00001\",\"b\":\"item00003\"}")" 200
expect "ligação de um item com ele mesmo é recusada" "$(code -X POST "$C/map_links/records" -H "Authorization: $TB" -d "{\"key\":\"liga00002\",\"owner\":\"$BI\",\"a\":\"item00001\",\"b\":\"item00001\"}")" 400
code "$C/map_links/records" -H "Authorization: $TA" >/dev/null
expect "outra conta não vê as ligações" "$(field 'd["totalItems"]')" 0
expect "admin torna a usuária leitora" "$(code -X PATCH "$U/$BI" -H "Authorization: $TA" -d '{"role":"reader"}')" 200
expect "leitora não cria ideia" "$(code -X POST "$C/ideas/records" -H "Authorization: $TB" -d "{\"key\":\"ideia0002\",\"owner\":\"$BI\",\"text\":\"x\"}")" 400
expect "admin devolve o papel" "$(code -X PATCH "$U/$BI" -H "Authorization: $TA" -d '{"role":"user"}')" 200

# ------------------- amigos e mesas compartilhadas (fase 5) -------------------
FR="$B/mesa/friends"; SH="$B/mesa/shares"
expect "pedido de amizade pelo e-mail" "$(code -X POST "$FR" -H "Authorization: $TB" -d '{"email":"Caio@ex.org"}')" 200
RESP_COM="$(cat "$TMP/out")"
expect "resposta genérica: não revela o id do pedido" "$(field '"id" in d')" False
expect "pedido repetido tem a mesma resposta" "$(code -X POST "$FR" -H "Authorization: $TB" -d '{"email":"caio@ex.org"}')" 200
expect "e-mail sem conta tem a mesma resposta (código)" "$(code -X POST "$FR" -H "Authorization: $TB" -d '{"email":"ninguem@ex.org"}')" 200
expect "e-mail sem conta tem a mesma resposta (corpo)" "$(cat "$TMP/out")" "$RESP_COM"
code "$FR" -H "Authorization: $TB" >/dev/null
expect "quem pediu não vê o pedido pendente na lista" "$(field 'len(d)')" 0
code "$C/friendships/records" -H "Authorization: $TB" >/dev/null
expect "nem pela API de registros" "$(field 'd["totalItems"]')" 0
code "$FR" -H "Authorization: $TC" >/dev/null
FBC="$(field 'd[0]["id"]')"
expect "o pedido fica pendente para quem recebe" "$(field 'd[0]["status"]')" pending
expect "pedir amizade a si mesma é recusado" "$(code -X POST "$FR" -H "Authorization: $TB" -d '{"email":"bia@ex.org"}')" 400
expect "ninguém cria amizade direto pela API" "$(code -X POST "$C/friendships/records" -H "Authorization: $TB" -d "{\"from\":\"$BI\",\"to\":\"$CI\",\"status\":\"accepted\"}")" 403
expect "ninguém aceita pela API de registros" "$(code -X PATCH "$C/friendships/records/$FBC" -H "Authorization: $TC" -d '{"status":"accepted"}')" 403
code "$FR" -H "Authorization: $TC" >/dev/null
expect "quem recebe vê o pedido com o nome" "$(field 'd[0]["name"]+"/"+str(d[0]["outgoing"])')" "Bia B/False"
expect "terceira pessoa não aceita o pedido" "$(code -X POST "$FR/$FBC/accept" -H "Authorization: $TA")" 404
expect "quem pediu não aceita o próprio pedido" "$(code -X POST "$FR/$FBC/accept" -H "Authorization: $TB")" 404
SW() { echo "{\"key\":\"$1\",\"owner\":\"$BI\",\"type\":\"${4:-sticky}\",\"title\":\"$1\",\"x\":1,\"y\":2,\"w\":3,\"h\":4,\"z\":1,\"closed\":${3:-false},\"desk\":\"${2:-compart1}\",\"data\":${5:-{\"html\":\"oi\"}},\"clientUpdated\":1}"; }
expect "mesa para compartilhar" "$(code -X POST "$D" -H "Authorization: $TB" -d "$(desk compart1 "$BI" Compartilhada)")" 200
expect "imagem citada na mesa" "$(up "$TB" "$BI" imgshr0001 "$TMP/a.png")" 200
expect "imagem não citada" "$(up "$TB" "$BI" imgshr0002 "$TMP/a.png")" 200
code -X POST "$R" -H "Authorization: $TB" -d "$(SW sh000001 compart1 false sticky '{"html":"<img data-file=\"imgshr0001\">"}')" >/dev/null
expect "widget aberto da mesa" "$(field 'd["key"]')" sh000001
expect "widget salvo da mesa" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(SW sh000002 compart1 true)")" 200
expect "permanente de outra mesa" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(SW sh000003 principal)" >/dev/null; code -X PATCH "$R/$(field 'd["id"]')" -H "Authorization: $TB" -d '{"permanent":true}')" 200
expect "permanente da mesa, oculto nela" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(SW sh000004)" >/dev/null; code -X PATCH "$R/$(field 'd["id"]')" -H "Authorization: $TB" -d '{"permanent":true,"hiddenIn":["compart1"]}')" 200
expect "extensão em avaliação aberta na mesa" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(SW sh000005 compart1 false "ext:$EP" '{}')")" 200
expect "removido ainda citado na mesa" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(SW sh000006)" >/dev/null; code -X PATCH "$R/$(field 'd["id"]')" -H "Authorization: $TB" -d '{"gone":true,"closed":true,"data":{}}')" 200
expect "não compartilha antes de aceitar a amizade" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"compart1\",\"friend\":\"$CI\",\"days\":7}")" 400
expect "quem recebeu aceita" "$(code -X POST "$FR/$FBC/accept" -H "Authorization: $TC")" 200
code "$FR" -H "Authorization: $TB" >/dev/null
expect "depois de aceito, quem pediu vê a amizade" "$(field 'len(d) == 1 and d[0]["status"] == "accepted"')" True
expect "aceitar de novo é recusado" "$(code -X POST "$FR/$FBC/accept" -H "Authorization: $TC")" 400
expect "não compartilha mesa que não existe" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"naoexiste\",\"friend\":\"$CI\",\"days\":7}")" 404
expect "não compartilha com quem não é amigo" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"compart1\",\"friend\":\"$A\",\"days\":7}")" 400
expect "validade no passado é recusada" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"compart1\",\"friend\":\"$CI\",\"until\":\"2020-01-01T00:00:00Z\"}")" 400
expect "ninguém cria compartilhamento direto pela API" "$(code -X POST "$C/desk_shares/records" -H "Authorization: $TB" -d "{\"owner\":\"$BI\",\"friend\":\"$CI\",\"desk\":\"compart1\"}")" 403
expect "dona compartilha com o amigo por 7 dias" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"compart1\",\"friend\":\"$CI\",\"days\":7}")" 200
SID="$(field 'd["id"]')"
expect "o compartilhamento tem validade" "$(field 'd["expires"] > ""')" True
expect "amigo lê a mesa compartilhada" "$(code "$B/mesa/shared/$SID" -H "Authorization: $TC")" 200
expect "só os abertos da própria mesa; sem extensão em avaliação" "$(field '",".join(sorted(w["id"] for w in d["widgets"]))')" "sh000001,sh000006"
expect "o removido vem só com o nome" "$(field '[w for w in d["widgets"] if w["id"]=="sh000006"][0]["data"]')" "{}"
expect "vem o nome da mesa e da dona" "$(field 'd["deskName"]+"/"+d["ownerName"]')" "Compartilhada/Bia B"
expect "terceira pessoa não lê a mesa" "$(code "$B/mesa/shared/$SID" -H "Authorization: $TA")" 404
expect "nem a dona lê pela rota do amigo" "$(code "$B/mesa/shared/$SID" -H "Authorization: $TB")" 404
WID="$(code "$R?filter=(key='sh000001')" -H "Authorization: $TB" >/dev/null; field 'd["items"][0]["id"]')"
expect "as regras dos widgets não mudam para o amigo" "$(code "$R/$WID" -H "Authorization: $TC")" 404
expect "amigo baixa a imagem citada" "$(code "$B/mesa/shared/$SID/file/imgshr0001" -H "Authorization: $TC")" 200
expect "amigo não baixa imagem não citada" "$(code "$B/mesa/shared/$SID/file/imgshr0002" -H "Authorization: $TC")" 404
expect "terceira pessoa não baixa a imagem" "$(code "$B/mesa/shared/$SID/file/imgshr0001" -H "Authorization: $TA")" 404
expect "calendário com a Google Agenda ligada" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(SW sh000007 compart1 false calendar '{"events":[{"id":"e1","date":"2026-12-01","text":"prova","kind":"prova"}],"google":{"on":true,"cals":["bia@gmail.com"],"hidden":[{"id":"x","t":"Médico"}],"series":[]}}')")" 200
WCAL="$(field 'd["id"]')"
code "$B/mesa/shared/$SID" -H "Authorization: $TC" >/dev/null
expect "mesa compartilhada não leva a configuração da Agenda" "$(field '(lambda c: "google" not in c and len(c["events"])==1)([w for w in d["widgets"] if w["id"]=="sh000007"][0]["data"])')" True
code -X PATCH "$R/$WCAL" -H "Authorization: $TB" -d '{"closed":true}' >/dev/null
# 0.7.0: widget destacado (global) saído desta mesa não vai para o amigo
expect "PDF destacado da mesa compartilhada" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(SW sh000008 compart1 false pdf '{"file":null,"name":"","size":0,"globalAt":{"x":10,"y":10,"w":300,"h":200}}')" >/dev/null; code -X PATCH "$R/$(field 'd["id"]')" -H "Authorization: $TB" -d '{"global":true}')" 200
WGL="$(field 'd["id"]')"
expect "o campo global fica gravado" "$(field 'd["global"]')" True
code "$B/mesa/shared/$SID" -H "Authorization: $TC" >/dev/null
expect "mesa compartilhada não leva os destacados" "$(field '"sh000008" in [w["id"] for w in d["widgets"]]')" False
expect "o amigo não lê o destacado pela API" "$(code "$R/$WGL" -H "Authorization: $TC")" 404
expect "o amigo não altera o destacado" "$(code -X PATCH "$R/$WGL" -H "Authorization: $TC" -d '{"global":false}')" 404
code -X DELETE "$R/$WGL" -H "Authorization: $TB" >/dev/null
code "$C/desk_shares/records" -H "Authorization: $TC" >/dev/null
expect "amigo vê o compartilhamento na lista" "$(field 'd["totalItems"]')" 1
code "$SH" -H "Authorization: $TC" >/dev/null
expect "a lista do amigo traz mesa e dona" "$(field 'd["withMe"][0]["deskName"]+"/"+d["withMe"][0]["ownerName"]+"/"+str(len(d["mine"]))')" "Compartilhada/Bia B/0"
code "$SH" -H "Authorization: $TB" >/dev/null
expect "a lista da dona traz o amigo" "$(field 'd["mine"][0]["friendName"]+"/"+str(len(d["withMe"]))')" "Caio/0"
expect "compartilhar de novo muda a validade" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"compart1\",\"friend\":\"$CI\",\"permanent\":true}" >/dev/null; field 'd["event"]+"/"+d["expires"]')" "extended/"
expect "mesa principal por 1 dia" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"principal\",\"friend\":\"$CI\",\"days\":1}")" 200
SP="$(field 'd["id"]')"
expect "usuária não roda a expiração" "$(code -X POST "$SH/expire" -H "Authorization: $TB" -d '{}')" 403
expect "dois dias depois, o de 1 dia vence" "$(code -X POST "$SH/expire" -H "Authorization: $TA" -d "{\"at\":\"$(python3 -c 'import datetime;print((datetime.datetime.utcnow()+datetime.timedelta(days=2)).isoformat()+"Z")')\"}" >/dev/null; field 'd["expired"]')" 1
expect "o vencido não se lê mais" "$(code "$B/mesa/shared/$SP" -H "Authorization: $TC")" 404
expect "o permanente continua" "$(code "$B/mesa/shared/$SID" -H "Authorization: $TC")" 200
expect "amigo sai do compartilhamento" "$(code -X DELETE "$C/desk_shares/records/$SID" -H "Authorization: $TC")" 204
expect "dona compartilha de novo" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"compart1\",\"friend\":\"$CI\",\"days\":3}")" 200
SID="$(field 'd["id"]')"
expect "terceira pessoa não revoga" "$(code -X DELETE "$C/desk_shares/records/$SID" -H "Authorization: $TA")" 404
expect "dona revoga" "$(code -X DELETE "$C/desk_shares/records/$SID" -H "Authorization: $TB")" 204
expect "revogado não se lê mais" "$(code "$B/mesa/shared/$SID" -H "Authorization: $TC")" 404
expect "compartilha de novo para desfazer a amizade" "$(code -X POST "$SH" -H "Authorization: $TB" -d "{\"desk\":\"compart1\",\"friend\":\"$CI\",\"days\":3}")" 200
SID="$(field 'd["id"]')"
expect "terceira pessoa não desfaz a amizade" "$(code -X DELETE "$C/friendships/records/$FBC" -H "Authorization: $TA")" 404
expect "qualquer um dos dois desfaz a amizade" "$(code -X DELETE "$C/friendships/records/$FBC" -H "Authorization: $TC")" 204
code "$C/desk_shares/records" -H "Authorization: $TB" >/dev/null
expect "desfazer a amizade revoga os compartilhamentos" "$(field 'd["totalItems"]')" 0
expect "e a mesa não se lê mais" "$(code "$B/mesa/shared/$SID" -H "Authorization: $TC")" 404
code "$C/share_audit/records?perPage=100" -H "Authorization: $TB" >/dev/null
expect "a dona vê o histórico completo" "$(field '",".join(sorted(set(i["event"] for i in d["items"])))')" "created,expired,extended,left,revoked,unfriended"
code "$C/share_audit/records?perPage=100" -H "Authorization: $TA" >/dev/null
expect "admin vê o histórico" "$(field 'd["totalItems"] >= 7')" True
expect "ninguém escreve no histórico pela API" "$(code -X POST "$C/share_audit/records" -H "Authorization: $TA" -d '{"event":"created"}')" 403
expect "pedido pendente para a admin" "$(code -X POST "$FR" -H "Authorization: $TB" -d '{"email":"ana@ex.org"}')" 200
expect "pedido cruzado vira amizade aceita" "$(code -X POST "$FR" -H "Authorization: $TA" -d '{"email":"bia@ex.org"}' >/dev/null; field 'd["status"]')" accepted


# ------------------------------- bibliografia (fase 5.4) -------------------------------
RF="$C/refs/records"
expect "cria a própria referência" "$(code -X POST "$RF" -H "Authorization: $TB" -d "{\"owner\":\"$BI\",\"key\":\"refbia0001\",\"citekey\":\"Silva2020\",\"type\":\"article\",\"fields\":{\"title\":\"T\"},\"tags\":[]}")" 200
RID="$(field 'd["id"]')"
expect "campos que não são objeto viram {}" "$(code -X POST "$RF" -H "Authorization: $TB" -d "{\"owner\":\"$BI\",\"key\":\"refbia0002\",\"fields\":[1,2]}" >/dev/null; field 'd["fields"]')" "{}"
expect "não cria referência em nome de outra conta" "$(code -X POST "$RF" -H "Authorization: $TB" -d "{\"owner\":\"$A\",\"key\":\"refbia0003\"}")" 400
expect "outra conta não lê a referência" "$(code "$RF/$RID" -H "Authorization: $TA")" 404
expect "outra conta não altera a referência" "$(code -X PATCH "$RF/$RID" -H "Authorization: $TA" -d '{"citekey":"x"}')" 404
expect "arquivo com chave inválida é recusado" "$(code -X PATCH "$RF/$RID" -H "Authorization: $TB" -d '{"file":"../x"}')" 400
expect "grupo da bibliografia (tag bib)" "$(code -X POST "$C/tags/records" -H "Authorization: $TB" -d "{\"owner\":\"$BI\",\"key\":\"grupobib01\",\"name\":\"Tese\",\"scope\":\"bib\"}")" 200
expect "dona apaga a referência" "$(code -X DELETE "$RF/$RID" -H "Authorization: $TB")" 204
# 0.7.0: menção ref@ ("r:<chave>" em mentions) só de referência da própria conta
expect "outra conta cria a própria referência" "$(code -X POST "$RF" -H "Authorization: $TA" -d "{\"owner\":\"$A\",\"key\":\"refana0001\",\"citekey\":\"Ana2020\",\"type\":\"book\",\"fields\":{},\"tags\":[]}")" 200
expect "widget cita referências com ref@" "$(code -X POST "$R" -H "Authorization: $TB" -d "$(mw mencref01 '["r:refbia0002","r:refana0001","r:naoexiste01","r:../x","r:refbia0002"]')")" 200
expect "fica só a referência da própria conta" "$(field '",".join(d["mentions"])')" "r:refbia0002"
MR="$(field 'd["id"]')"
expect "ref@ ao lado de menção a widget" "$(code -X PATCH "$R/$MR" -H "Authorization: $TB" -d '{"mentions":["menc0002","r:refana0001","r:refbia0002"]}' >/dev/null; field '",".join(d["mentions"])')" "menc0002,r:refbia0002"
code -X DELETE "$R/$MR" -H "Authorization: $TB" >/dev/null


# ------------------------------- leitor de PDF (fase 5.5) ------------------------------
AN="$C/annots/records"
expect "cria a própria anotação" "$(code -X POST "$AN" -H "Authorization: $TB" -d "{\"owner\":\"$BI\",\"key\":\"anotbia001\",\"doc\":\"refbia0002\",\"page\":1,\"kind\":\"highlight\",\"color\":\"#F2C94C\",\"data\":{\"rects\":[[0.1,0.1,0.3,0.02]]},\"text\":\"trecho\"}")" 200
ANID="$(field 'd["id"]')"
expect "correção da voz (kind skip, 0.7.0)" "$(code -X POST "$AN" -H "Authorization: $TB" -d "{\"owner\":\"$BI\",\"key\":\"anotskip01\",\"doc\":\"refbia0002\",\"page\":2,\"kind\":\"skip\",\"color\":\"#888888\",\"data\":{\"read\":[3,4]}}")" 200
expect "outra conta não lê a correção" "$(code "$AN/$(field 'd["id"]')" -H "Authorization: $TA")" 404
expect "tipo de anotação inválido é recusado" "$(code -X POST "$AN" -H "Authorization: $TB" -d "{\"owner\":\"$BI\",\"key\":\"anotbia002\",\"doc\":\"refbia0002\",\"page\":1,\"kind\":\"script\"}")" 400
expect "outra conta não lê a anotação" "$(code "$AN/$ANID" -H "Authorization: $TA")" 404
expect "outra conta não altera a anotação" "$(code -X PATCH "$AN/$ANID" -H "Authorization: $TA" -d '{"text":"x"}')" 404
expect "progresso de leitura na referência" "$(code -X PATCH "$RF/$(code "$RF?filter=key='refbia0002'" -H "Authorization: $TB" >/dev/null; field 'd["items"][0]["id"]')" -H "Authorization: $TB" -d '{"progress":{"page":3,"total":10,"at":1}}' >/dev/null; field 'd["progress"]["page"]')" 3
expect "dona apaga a anotação" "$(code -X DELETE "$AN/$ANID" -H "Authorization: $TB")" 204

# ------------------------------- leitura em voz alta (fase 7) ------------------------------
expect "usuária não define o espelho do modelo de voz" "$(code -X PATCH "$S" -H "Authorization: $TB" -d '{"ttsModelUrl":"https://x.org/voz/"}')" 404
expect "espelho do modelo de voz só aceita http(s)" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"ttsModelUrl":"javascript:alert(1)"}')" 400
expect "admin define o espelho do modelo de voz" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"ttsModelUrl":"https://espelho.example.org/voz/"}')" 200
code "$B/mesa/config" >/dev/null
expect "configuração pública informa o espelho" "$(field 'd["ttsModelUrl"]')" "https://espelho.example.org/voz/"
# voz neural entregue pelo servidor: só para contas, só os arquivos conhecidos
VOZ_FAKE=""
if [ ! -e server/voz/phonon/vozes.json ]; then mkdir -p server/voz/phonon && echo '[]' > server/voz/phonon/vozes.json && VOZ_FAKE=1; fi
expect "voz neural: sem conta não baixa" "$(code "$B/mesa/voz/phonon/vozes.json")" 401
expect "voz neural: conta baixa o índice" "$(code "$B/mesa/voz/phonon/vozes.json" -H "Authorization: $TB")" 200
expect "voz neural: arquivo que falta" "$(code "$B/mesa/voz/phonon/voices/naoexiste0000.safetensors" -H "Authorization: $TB")" 404
expect "voz neural: caminho fora da pasta" "$(code "$B/mesa/voz/phonon/..%2F..%2Fpb_data%2Fdata.db" -H "Authorization: $TB")" 404
expect "voz neural: arquivo desconhecido" "$(code "$B/mesa/voz/phonon/pt/outro.txt" -H "Authorization: $TB")" 404
# licença da voz (P3, item 19): servidor comercial não entrega a voz Phonon (CC BY-NC 4.0)
code "$B/mesa/config" >/dev/null
expect "servidor novo não é comercial" "$(field 'd["commercial"]')" False
expect "usuária não marca o servidor como comercial" "$(code -X PATCH "$S" -H "Authorization: $TB" -d '{"commercial":true}')" 404
expect "admin marca o servidor como comercial" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"commercial":true}')" 200
code "$B/mesa/config" >/dev/null
expect "configuração pública informa o uso comercial" "$(field 'd["commercial"]')" True
expect "servidor comercial: voz neural recusada" "$(code "$B/mesa/voz/phonon/vozes.json" -H "Authorization: $TB")" 403
expect "servidor comercial: sem conta continua 401" "$(code "$B/mesa/voz/phonon/vozes.json")" 401
expect "admin desmarca o uso comercial" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"commercial":false}')" 200
expect "voz neural volta para as contas" "$(code "$B/mesa/voz/phonon/vozes.json" -H "Authorization: $TB")" 200
[ -n "$VOZ_FAKE" ] && rm -rf server/voz
expect "admin tira o espelho" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"ttsModelUrl":""}')" 200


# ------------------------- credenciais do Google (P0) -------------------------
G="$B/mesa/google"
expect "admin grava as credenciais do Google" "$(code -X PATCH "$S" -H "Authorization: $TA" -d '{"googleWebClientId":"web-id","googleDesktopClientId":"desk-id","googleDesktopSecret":"desk-secreto","googleApiKey":"chave-api","googleAppId":"123"}')" 200
expect "sem login não recebe as credenciais" "$(code "$G")" 401
code "$G" -H "Authorization: $TB" >/dev/null
expect "web recebe o id de cliente web e a chave de API" "$(field 'd["webClientId"] + "|" + d["apiKey"]')" "web-id|chave-api"
expect "web não recebe a chave secreta do cliente de computador" "$(field 'd["desktopSecret"]')" ""
code "$G?client=desktop" -H "Authorization: $TB" >/dev/null
expect "pedir como desktop sem a origem do app não basta" "$(field 'd["desktopSecret"]')" ""
code "$G?client=desktop" -H "Authorization: $TB" -H "Origin: https://site-qualquer.example" >/dev/null
expect "outra origem não recebe a chave secreta" "$(field 'd["desktopSecret"]')" ""
code "$G?client=desktop" -H "Authorization: $TB" -H "Origin: tauri://localhost" >/dev/null
expect "app instalado recebe a chave secreta" "$(field 'd["desktopSecret"]')" desk-secreto
code -X PATCH "$S" -H "Authorization: $TA" -d '{"googleWebClientId":"","googleDesktopClientId":"","googleDesktopSecret":"","googleApiKey":"","googleAppId":""}' >/dev/null

# ------------------------- cabeçalhos de segurança (P0) -------------------------
H="$(curl -sS -D - -o /dev/null "http://127.0.0.1:$PORT/api/health")"
hdr() { printf '%s' "$H" | tr -d '\r' | grep -i "^$1:" | head -1 | cut -d' ' -f2-; }
expect "CSP com frame-ancestors 'none'" "$(hdr Content-Security-Policy | grep -c "frame-ancestors 'none'")" 1
expect "CSP sem origens genéricas (http: / https:)" "$(hdr Content-Security-Policy | grep -cE "(^| )https?:( |;|$)")" 0
expect "X-Content-Type-Options" "$(hdr X-Content-Type-Options)" nosniff
expect "X-Frame-Options" "$(hdr X-Frame-Options)" DENY
expect "Referrer-Policy" "$(hdr Referrer-Policy)" strict-origin
expect "Permissions-Policy desliga microfone e câmera" "$(hdr Permissions-Policy | grep -c 'microphone=()')" 1
expect "sem HTTPS não manda HSTS" "$(hdr Strict-Transport-Security)" ""
H="$(curl -sS -D - -o /dev/null -H 'X-Forwarded-Proto: https' "http://127.0.0.1:$PORT/api/health")"
expect "atrás de proxy HTTPS manda HSTS" "$(hdr Strict-Transport-Security | grep -c max-age=31536000)" 1
code -X PATCH "$S" -H "Authorization: $TA" -d '{"ttsModelUrl":"https://espelho.example.org/voz/"}' >/dev/null
H="$(curl -sS -D - -o /dev/null "http://127.0.0.1:$PORT/api/health")"
expect "CSP libera a origem do espelho da voz" "$(hdr Content-Security-Policy | grep -c 'https://espelho.example.org')" 1
code -X PATCH "$S" -H "Authorization: $TA" -d '{"ttsModelUrl":""}' >/dev/null

# ------------------------- logs sem IP (P2) -------------------------
# o PocketBase grava os logs em lote; espera o lote atual
for _ in 1 2 3 4 5 6 7 8 9 10; do code "$B/logs?perPage=500&filter=$(python3 -c 'import urllib.parse;print(urllib.parse.quote("data.type=\"request\""))')" -H "Authorization: $TS" >/dev/null; [ "$(field 'd["totalItems"] > 0')" = True ] && break; sleep 1; done
expect "há registros de requisições" "$(field 'd["totalItems"] > 0')" True
expect "nenhum registro guarda IP" "$(field 'sum(1 for i in d["items"] if i["data"].get("remoteIP") or i["data"].get("userIP"))')" 0

# ------------------------- e-mails e lista de contas (P1) -------------------------
code "$U/$CI" -H "Authorization: $TA" >/dev/null
expect "admin não vê o e-mail pela API de coleções" "$(field 'd.get("email","")')" ""
code "$B/mesa/accounts" -H "Authorization: $TA" >/dev/null
expect "admin vê os e-mails pela rota da Mesa" "$(field 'any(a["email"]=="caio@ex.org" for a in d)')" True
expect "usuária não lista as contas" "$(code "$B/mesa/accounts" -H "Authorization: $TC")" 403
code "$U/$CI" -H "Authorization: $TC" >/dev/null
expect "cada um vê o próprio e-mail" "$(field 'd["email"]')" caio@ex.org
code "$FR" -H "Authorization: $TC" >/dev/null
code -X POST "$FR" -H "Authorization: $TC" -d '{"email":"ana@ex.org"}' >/dev/null
code "$FR" -H "Authorization: $TA" >/dev/null
expect "quem recebe o pedido vê o e-mail de quem pediu" "$(field '[f["email"] for f in d if not f["outgoing"]][0]')" caio@ex.org

# ------------------------- nome e e-mail (P1) -------------------------
expect "cada um troca o próprio nome" "$(code -X PATCH "$U/$CI" -H "Authorization: $TC" -d '{"name":"Caio C"}')" 200
expect "ninguém troca o e-mail direto, sem confirmação" "$(code -X PATCH "$U/$CI" -H "Authorization: $TC" -d '{"email":"outro@ex.org"}')" 404
expect "ninguém se marca como confirmado" "$(code -X PATCH "$U/$CI" -H "Authorization: $TC" -d '{"verified":true}')" 404
# Sem SMTP no teste, o envio do link falha (400 "Failed to request email change."); com SMTP, 204.
expect "pedido de troca de e-mail passa pelas regras" "$(code -X POST "$B/collections/users/request-email-change" -H "Authorization: $TC" -d '{"newEmail":"caio2@ex.org"}' | sed 's/^204$/ok/;s/^400$/ok/')" ok
expect "e-mail de outra conta não é aceito como novo" "$(code -X POST "$B/collections/users/request-email-change" -H "Authorization: $TC" -d '{"newEmail":"ana@ex.org"}' >/dev/null; field '"newEmail" in d["data"]')" True
code "$U/$CI" -H "Authorization: $TC" >/dev/null
expect "o e-mail só muda depois de confirmado" "$(field 'd["email"]')" caio@ex.org

# ------------------------- exclusão de conta (P1) -------------------------
DEL="$B/mesa/account/delete"
expect "sem login não exclui conta" "$(code -X POST "$DEL" -d '{"password":"senha12345"}')" 401
expect "senha errada não exclui a conta" "$(code -X POST "$DEL" -H "Authorization: $TB" -d '{"password":"errada000"}')" 400
expect "a pessoa não exclui a conta direto pela API" "$(code -X DELETE "$U/$BI" -H "Authorization: $TB")" 403
expect "admin não exclui outra conta direto pela API" "$(code -X DELETE "$U/$BI" -H "Authorization: $TA")" 403
expect "o único admin não se exclui" "$(code -X POST "$DEL" -H "Authorization: $TA" -d '{"password":"senha12345"}')" 400
sq() { python3 - "$TMP/data/data.db" "$1" <<'PYQ'
import sqlite3,sys
print(sqlite3.connect(sys.argv[1]).execute(sys.argv[2]).fetchone()[0])
PYQ
}
expect "antes: a conta tem widgets" "$(sq "SELECT COUNT(*) > 0 FROM widgets WHERE owner='$BI'")" 1
expect "antes: a conta aparece nos históricos" "$(sq "SELECT COUNT(*) > 0 FROM share_audit WHERE owner='$BI' OR friend='$BI'")" 1
FIDS="$(sq "SELECT COALESCE(group_concat(id,' '),'') FROM files WHERE owner='$BI' AND storage='server'")"
expect "antes: a conta tem arquivos no disco" "$(for f in $FIDS; do find "$TMP/data/storage" -type d -name "$f"; done | wc -l | tr -d ' ' | sed 's/^0$/nenhum/;s/^[1-9][0-9]*$/sim/')" sim
expect "a pessoa exclui a própria conta com a senha" "$(code -X POST "$DEL" -H "Authorization: $TB" -d '{"password":"senha12345"}')" 200
expect "a conta sumiu" "$(sq "SELECT COUNT(*) FROM users WHERE id='$BI'")" 0
for _ in 1 2 3 4 5 6 7 8 9 10; do [ "$(python3 -c 'import sqlite3,sys;print(sqlite3.connect(sys.argv[1]).execute("SELECT COUNT(*) FROM _logs WHERE message=? AND json_extract(data,\"$.accountId\")=?",("Conta excluída",sys.argv[2])).fetchone()[0])' "$TMP/data/auxiliary.db" "$BI")" = 1 ] && break; sleep 1; done
expect "a exclusão fica nos logs só com o id (para refazer após restaurar)" "$(python3 -c 'import sqlite3,sys;print(sqlite3.connect(sys.argv[1]).execute("SELECT COUNT(*) FROM _logs WHERE message=? AND data=?",("Conta excluída","{\"accountId\":\""+sys.argv[2]+"\"}")).fetchone()[0])' "$TMP/data/auxiliary.db" "$BI")" 1
expect "widgets, mesas, arquivos e listas sumiram" "$(sq "SELECT (SELECT COUNT(*) FROM widgets WHERE owner='$BI')+(SELECT COUNT(*) FROM desks WHERE owner='$BI')+(SELECT COUNT(*) FROM files WHERE owner='$BI')+(SELECT COUNT(*) FROM ideas WHERE owner='$BI')+(SELECT COUNT(*) FROM refs WHERE owner='$BI')+(SELECT COUNT(*) FROM annots WHERE owner='$BI')")" 0
expect "extensões da conta sumiram" "$(sq "SELECT COUNT(*) FROM extensions WHERE owner='$BI'")" 0
expect "amizades e compartilhamentos sumiram" "$(sq "SELECT (SELECT COUNT(*) FROM friendships WHERE \"from\"='$BI' OR \"to\"='$BI')+(SELECT COUNT(*) FROM desk_shares WHERE owner='$BI' OR friend='$BI')")" 0
expect "históricos sem o id da conta" "$(sq "SELECT (SELECT COUNT(*) FROM ext_audit WHERE owner='$BI' OR actor='$BI')+(SELECT COUNT(*) FROM share_audit WHERE owner='$BI' OR friend='$BI' OR actor='$BI')+(SELECT COUNT(*) FROM invites WHERE usedBy='$BI' OR createdBy='$BI')")" 0
expect "históricos sem o nome da conta" "$(sq "SELECT COUNT(*) FROM share_audit WHERE ownerName LIKE 'Bia%' OR friendName LIKE 'Bia%'")" 0
expect "históricos mostram conta excluída" "$(sq "SELECT COUNT(*) > 0 FROM share_audit WHERE ownerName='conta excluída' OR friendName='conta excluída'")" 1
expect "a outra pessoa continua vendo o histórico" "$(code "$C/share_audit/records" -H "Authorization: $TC" >/dev/null; field 'd["totalItems"] > 0')" True
expect "conta excluída não entra mais" "$(code -X POST "$B/collections/users/auth-with-password" -d '{"identity":"bia@ex.org","password":"senha12345"}')" 400
expect "os arquivos da conta saíram do disco" "$(for f in $FIDS; do find "$TMP/data/storage" -type d -name "$f"; done | wc -l | tr -d ' ')" 0

# ------------------------- revogar sessões (P2, incidente) -------------------------
kill $PID; wait $PID 2>/dev/null
"$PB" mesa-revogar-sessoes superusuarios "${DIRS[@]}" >"$TMP/rev" 2>&1
expect "comando de revogar sessões roda" "$(grep -c 'revogados' "$TMP/rev")" 2
"$PB" serve --http "127.0.0.1:$PORT" "${DIRS[@]}" >>"$TMP/log" 2>&1 &
PID=$!
for _ in $(seq 1 40); do curl -fs "$B/health" >/dev/null 2>&1 && break; sleep 0.25; done
expect "depois de revogar, o token antigo não vale" "$(code "$B/mesa/friends" -H "Authorization: $TC")" 401
expect "depois de revogar, o token antigo de superusuário não vale" "$(code "$B/settings" -H "Authorization: $TS")" 401
expect "depois de revogar, entra de novo com a senha" "$(code -X POST "$B/collections/users/auth-with-password" -d '{"identity":"caio@ex.org","password":"senha12345"}')" 200

[ $FAIL = 0 ] && echo "Todas as regras conferem." || echo "Há regras que não conferem."
exit $FAIL
