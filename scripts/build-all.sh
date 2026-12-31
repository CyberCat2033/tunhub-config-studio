#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/build-compiler.sh
(cd web && npm run build)
rsync -a --delete --exclude='/.placeholder/' web/dist/ companion/embeddist/
mkdir -p bin
(cd companion && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" \
  -o ../bin/tunhub-config-studio ./cmd/tunhub-config-studio)
