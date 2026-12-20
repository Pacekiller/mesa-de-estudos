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
# confere o SHA-256 com o checksums.txt do release oficial
EXPECTED="$(curl -fsSL "https://github.com/pocketbase/pocketbase/releases/download/v${VERSION}/checksums.txt" | awk -v f="pocketbase_${VERSION}_${OS}_${ARCH}.zip" '$2 == f { print $1 }')"
GOT="$( (sha256sum pocketbase.zip 2>/dev/null || shasum -a 256 pocketbase.zip) | cut -d' ' -f1)"
if [ -z "$EXPECTED" ] || [ "$GOT" != "$EXPECTED" ]; then
  rm -f pocketbase.zip
  echo "SHA-256 não confere (obtido $GOT, esperado ${EXPECTED:-?})" >&2
  exit 1
fi
echo "SHA-256 confere: $GOT"
unzip -oq pocketbase.zip pocketbase
rm pocketbase.zip
chmod +x pocketbase
./pocketbase --version
