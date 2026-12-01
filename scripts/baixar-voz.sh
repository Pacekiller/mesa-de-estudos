#!/usr/bin/env bash
# Baixa o modelo de voz Supertonic 3 (Open RAIL-M; ~400 MB) do arquivo no Hugging Face, na
# revisão fixada que o app usa. Serve para montar um espelho próprio (ver README, fase 7) ou
# para testar. Uso: scripts/baixar-voz.sh [pasta]   (padrão: .tts-model, ignorada pelo Git)
set -euo pipefail
DEST="${1:-.tts-model}"
REPO="supertone-oss-archive/supertonic-3"
REV="aafc6e32416a594460b32413efc49d7fe4ce6d46"
BASE="https://huggingface.co/$REPO/resolve/$REV"
FILES="onnx/tts.json onnx/unicode_indexer.json onnx/duration_predictor.onnx onnx/text_encoder.onnx onnx/vocoder.onnx onnx/vector_estimator.onnx LICENSE"
for v in M1 M2 M3 M4 M5 F1 F2 F3 F4 F5; do FILES="$FILES voice_styles/$v.json"; done
for f in $FILES; do
  mkdir -p "$DEST/$(dirname "$f")"
  if [ -s "$DEST/$f" ]; then echo "já existe: $f"; continue; fi
  echo "baixando: $f"
  curl -fL --retry 3 -o "$DEST/$f.part" "$BASE/$f" && mv "$DEST/$f.part" "$DEST/$f"
done
echo "Pronto: $(du -sh "$DEST" | cut -f1) em $DEST"
