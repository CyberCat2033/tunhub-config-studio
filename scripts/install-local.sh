#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

scripts/build-all.sh
name=tunhub-config-studio
share="$HOME/.local/share"
exe="$HOME/.local/bin/$name"
install -Dm755 "bin/$name" "$exe"
install -Dm644 docs/tunhub_icon.svg "$share/icons/hicolor/scalable/apps/$name.svg"
install -Dm644 "packaging/$name.desktop" "$share/applications/$name.desktop"
"$exe" --install-tunhub-plugin
install -Dm644 "packaging/$name-gc.json" "$HOME/.config/user-hygiene-gc/rules.d/$name.json"
