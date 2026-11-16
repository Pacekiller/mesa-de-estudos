#!/usr/bin/env bash
# Baixa o PocketBase para server/pocketbase (Linux e macOS; no Windows, baixe o .zip
# em https://github.com/pocketbase/pocketbase/releases e extraia pocketbase.exe em server/).
set -euo pipefail
VERSION="${POCKETBASE_VERSION:-0.40.6}"
case "$(uname -s)" in
  Linux) OS=linux ;;
  Darwin) OS=darwin ;;
  *) echo "Sistema não suportado por este script: $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) echo "Arquitetura não suportada: $(uname -m)" >&2; exit 1 ;;
esac
cd "$(dirname "$0")/../server"
URL="https://github.com/pocketbase/pocketbase/releases/download/v${VERSION}/pocketbase_${VERSION}_${OS}_${ARCH}.zip"
echo "Baixando $URL"
curl -fsSL -o pocketbase.zip "$URL"
unzip -oq pocketbase.zip pocketbase
rm pocketbase.zip
chmod +x pocketbase
./pocketbase --version
