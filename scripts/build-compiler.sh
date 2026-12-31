#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
(cd compiler-bridge && dart pub get --offline)
mkdir -p web/public
dart compile js -O2 --no-source-maps -o web/public/tunhub-compiler.js compiler-bridge/web/worker.dart
# Vite copies every public file, including dart2js's local dependency paths.
mv web/public/tunhub-compiler.js.deps compiler-bridge/.dart_tool/
