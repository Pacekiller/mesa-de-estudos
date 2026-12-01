#!/usr/bin/env bash
# Baixa a voz neural da leitura em voz alta: os modelos Phonon 40M de português e de inglês
# (Gradium, licença CC BY-NC 4.0: uso não comercial) e as vozes desses idiomas (catálogo
# gradium/phonon-voices, Apache 2.0).
#
# Os modelos são restritos no Hugging Face. Antes, com a sua conta:
#   1. aceite os termos em https://huggingface.co/gradium/phonon-40m-pt
#      e em https://huggingface.co/gradium/phonon-40m-en;
#   2. crie um token de leitura em https://huggingface.co/settings/tokens;
#   3. rode:  HF_TOKEN=hf_xxx scripts/baixar-voz.sh [pasta]
#      (ou faça "hf auth login" antes, e o script usa o token salvo).
#
# Pastas:
#   padrão .tts-model  para testar ou importar no app ("Voz…" → "Importar do disco");
#   server/voz         para o servidor da Mesa entregar a voz às contas (ver o README).
set -euo pipefail
DEST="${1:-.tts-model}/phonon"
TOKEN="${HF_TOKEN:-}"
[ -z "$TOKEN" ] && [ -s "${HF_HOME:-$HOME/.cache/huggingface}/token" ] && TOKEN="$(cat "${HF_HOME:-$HOME/.cache/huggingface}/token")"
if [ -z "$TOKEN" ]; then
  echo "Falta o token do Hugging Face: rode com HF_TOKEN=hf_xxx (veja o começo deste script)." >&2
  exit 1
fi

get() { # repo caminho destino
  if [ -s "$3" ]; then echo "já existe: ${3#"$DEST"/}"; return; fi
  echo "baixando: $1/$2"
  mkdir -p "$(dirname "$3")"
  if ! curl -fsSL --retry 3 -H "Authorization: Bearer $TOKEN" -o "$3.part" "https://huggingface.co/$1/resolve/main/$2"; then
    rm -f "$3.part"
    echo "Falhou: $1/$2. Você aceitou os termos em https://huggingface.co/$1 com a conta do token?" >&2
    exit 1
  fi
  mv "$3.part" "$3"
}

for L in pt en; do
  for f in config.json tokenizer.json model.q8.gguf default-voice.safetensors; do
    get "gradium/phonon-40m-$L" "$f" "$DEST/$L/$f"
  done
done

# Vozes: o índice do catálogo e os arquivos das vozes em pt-br, en-us e en-gb.
get gradium/phonon-voices voices.jsonl "$DEST/voices.jsonl"
python3 - "$DEST" <<'PY' > "$DEST/.lista"
import json, sys, os
dest = sys.argv[1]
out = []
for line in open(os.path.join(dest, "voices.jsonl"), encoding="utf-8"):
    line = line.strip()
    if not line:
        continue
    v = json.loads(line)
    loc = str(v.get("locale") or "").lower().replace("_", "-")
    lang = str(v.get("language") or loc.split("-")[0]).lower()[:2]
    f = v.get("file") or v.get("filename") or v.get("path") or ""
    vid = v.get("id") or v.get("voice_id") or os.path.splitext(os.path.basename(f))[0]
    if lang not in ("pt", "en") or not f or loc not in ("pt-br", "en-us", "en-gb"):
        continue
    out.append({"id": vid, "name": v.get("name") or vid, "lang": lang, "locale": loc,
                "gender": v.get("gender") or "", "file": f})
json.dump(out, open(os.path.join(dest, "vozes.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
for v in out:
    print(v["file"])
PY
while read -r f; do get gradium/phonon-voices "$f" "$DEST/$f"; done < "$DEST/.lista"
rm -f "$DEST/.lista"

echo "Pronto: $(du -sh "$DEST" | cut -f1) em $DEST ($(python3 -c "import json,sys;print(len(json.load(open(sys.argv[1]))))" "$DEST/vozes.json") vozes)."
