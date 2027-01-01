# TunHub Config Studio

Visual `base.yml` configuration editor, traffic-lane designer, route tracer, and Mihomo/Concord THV1 validator for TunHub. Runs both as a static web app in any browser and as a single-binary Linux desktop companion launched directly from TunHub template settings.

- **Russian version:** [README.ru.md](README.ru.md)
- **Live Web Studio:** https://cybercat2033.github.io/tunhub-config-studio/
- **Plugins Hub:** https://cybercat2033.github.io/tunhub-config-studio/plugins.html

## Install in TunHub (via URL)

1. Open **TunHub → Settings → Plugins → Install from URL**.
2. Paste the version-pinned bundle URL:
   ```text
   https://github.com/CyberCat2033/tunhub-config-studio/releases/download/v0.1.0/tunhub-config-studio.bundle.json
   ```
3. Verify the Ed25519 signing identity before approving:
   - **Key ID:** `cybercat-studio-v1`
   - **Key SHA-256:** `84bed439039a56788b08f022ef0fbfe8986df01c37ba0a8591776f74477cbaef`

> **Existing local copy:** If `~/.local/share/tunhub/plugins/tunhub-config-studio/` already exists from a local build, either trust that local copy in TunHub via **Review permissions** or remove that directory before installing from URL.

## Local Build & Desktop Install

Requires Go `1.27+`, Node.js/npm, and Dart SDK `3.11+` (for compiling the vendored `compiler-bridge/` worker offline).

```sh
scripts/install-local.sh
```

This builds `web/dist/`, embeds it into the static Go binary `bin/tunhub-config-studio`, installs it to `~/.local/bin/tunhub-config-studio`, writes a desktop entry with an absolute `Exec=` path, registers the local plugin manifest (`--install-tunhub-plugin`), and adds the `user-hygiene-gc` rule.

To launch the standalone companion in an app-style window (falls back from `chromium` to `google-chrome`, `brave`, then `xdg-open`):

```sh
tunhub-config-studio --app
```

## CI/CD & Release Signing

- **CI (`.github/workflows/ci.yml`):** On pushes to `main` and pull requests, compiles `web/public/tunhub-compiler.js` with Dart, runs `go vet ./...` and `go test -race ./...` in `companion/`, and runs `npm ci`, `npm run typecheck`, `npm test`, and `npm run build` in `web/`.
- **Release (`.github/workflows/release.yml`):** On `v*` tags (or manual `workflow_dispatch`), builds the Linux x64 archive, computes `SHA256SUMS`, generates the v2 `tunhub-config-studio.bundle.json` and `plugins-index.json` via `scripts/package-release.py`, publishes the GitHub Release, and updates GitHub Pages (preserving existing `releases/` assets).
- **Signing:** Add the PKCS#8 PEM Ed25519 private key as the `TUNHUB_PLUGIN_SIGNING_KEY` repository secret to emit signed bundles. Without that secret, releases still succeed and emit an unsigned v2 bundle.
