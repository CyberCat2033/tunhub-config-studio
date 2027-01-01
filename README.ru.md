# TunHub Config Studio

Визуальный редактор `base.yml`, конструктор полос трафика, трассировщик маршрутов и валидатор Mihomo/Concord THV1 для TunHub. Работает как статическое веб-приложение в браузере и как единый десктопный бинарник для Linux, запускаемый напрямую из настроек шаблона TunHub.

- **English version:** [README.md](README.md)
- **Онлайн Web Studio:** https://cybercat2033.github.io/tunhub-config-studio/
- **Каталог плагинов (Plugins Hub):** https://cybercat2033.github.io/tunhub-config-studio/plugins.html

## Установка в TunHub по URL

1. Открой **TunHub → Настройки → Плагины → Установить по URL**.
2. Вставь ссылку на бандл нужного релиза:
   ```text
   https://github.com/CyberCat2033/tunhub-config-studio/releases/download/v0.2.0/tunhub-config-studio.bundle.json
   ```
3. Сверь ключ подписи Ed25519 перед подтверждением:
   - **Key ID:** `cybercat-studio-v1`
   - **Key SHA-256:** `84bed439039a56788b08f022ef0fbfe8986df01c37ba0a8591776f74477cbaef`

> **Если уже стоит локальная копия:** Если существует каталог `~/.local/share/tunhub/plugins/tunhub-config-studio/` от локальной сборки, либо подтверди доверие к ней через **Review permissions**, либо удали этот каталог перед установкой по URL.

## Локальная сборка и установка

Нужны Go `1.27+`, Node.js/npm и Dart SDK `3.11+` (для офлайн-компиляции воркера `compiler-bridge/`).

```sh
scripts/install-local.sh
```

Скрипт собирает `web/dist/`, встраивает его в статический Go-бинарник `bin/tunhub-config-studio`, копирует его в `~/.local/bin/tunhub-config-studio`, создаёт `.desktop`-файл с абсолютным `Exec=`, регистрирует локальный манифест (`--install-tunhub-plugin`) и добавляет правило `user-hygiene-gc`.

Автономный запуск в отдельном окне (проверяет `chromium`, `google-chrome`, `brave`, затем `xdg-open`):

```sh
tunhub-config-studio --app
```

## CI/CD и подпись релизов

- **CI (`.github/workflows/ci.yml`):** При пуше в `main` и PR компилирует `web/public/tunhub-compiler.js` через Dart, запускает `go vet ./...` и `go test -race ./...` в `companion/`, а также `npm ci`, `npm run typecheck`, `npm test` и `npm run build` в `web/`.
- **Релизы (`.github/workflows/release.yml`):** По тегу `v*` (или ручному `workflow_dispatch`) собирает архив Linux x64, считает `SHA256SUMS`, генерирует v2-бандл `tunhub-config-studio.bundle.json` и `plugins-index.json` через `scripts/package-release.py`, публикует GitHub Release и обновляет GitHub Pages (сохраняя существующий каталог `releases/`).
- **Подпись:** Добавь приватный ключ Ed25519 (PKCS#8 PEM) в секрет репозитория `TUNHUB_PLUGIN_SIGNING_KEY`, чтобы релизы подписывались автоматически. Без секрета сборка создаст неподписанный v2-бандл.
