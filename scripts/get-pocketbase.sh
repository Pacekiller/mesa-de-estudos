#!/usr/bin/env bash
# Baixa o PocketBase para server/pocketbase (alternativa para Unix).
# O script do npm usa scripts/get-pocketbase.js, que também funciona no Windows.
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
