# slapps builder

slapps builder — открытый ИИ-конструктор статических веб-приложений и браузерных игр на основе [Open Builder v2.0.0](https://github.com/Amery2010/open-builder/tree/174bcf7341a65101f7cdc97ff6fd386dd50ade4c). [English](README.md) · [中文](README.zh-CN.md)

## Локальный запуск

Установите Node.js 24 или 25 и pnpm 11.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Откройте [Builder](http://localhost:53193). Команда также запускает Static Runtime на отдельном loopback-origin `http://127.0.0.1:53194`. Оба сервера останавливаются через Ctrl+C. Для изменения портов задайте `SLAPPS_BUILDER_PORT` и `SLAPPS_RUNTIME_PORT`. Браузерное хранилище привязано к адресу Builder, включая порт.

`pnpm build` собирает Builder в `dist/`. `pnpm preview` обслуживает эту сборку и одновременно запускает Runtime на настроенном порту.

В режимах `dev` и `preview` запускается локальный Storage API для приложений со slapps sdk 0.1.0. Builder уже содержит закреплённый браузерный SDK. Для проверки изоляции откройте приложение и переключитесь между Test User A и Test User B. SQLite сохраняет записи в `.slapps-data/storage.sqlite`. [Хранилище](docs/STORAGE.md) · [Подключение SDK](docs/SDK_INTEGRATION.md)

## Работа с проектами

Новый проект содержит `index.html`, `style.css` и `script.js`. Создавайте вложенные файлы, редактируйте их в CodeMirror и меняйте размеры предпросмотра. Проекты, сообщения и версии хранятся в браузере. В меню вложений можно импортировать ZIP или папку, а в режиме Code скачать ZIP исходников и ресурсов. Для ранее сохранённого framework-проекта доступны просмотр исходников и экспорт.

В настройках модели доступны OpenAI, Anthropic, Google Gemini и OpenAI-compatible API. Для LM Studio выберите OpenAI Compatible, укажите URL и идентификатор модели, а также ключ или непустое значение, если локальный сервер допускает его. Конечная точка должна разрешать запросы браузера с origin Builder.

## Проверки

В пределах одной задачи агент ограничивает запросы к модели, вызовы инструментов, время, повторы и ремонт. Static Runtime проверяет связность локальных файлов и синтаксис внешних классических JS-скриптов. ZIP включает использованные библиотеки с закреплёнными версиями и лицензиями. [Библиотеки и примеры](docs/LIBRARIES.md) · [Бенчмарк этапа 3](docs/reports/stage-03/BENCHMARK_PROMPTS.md)

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm build --sourcemap
pnpm build:check dist --sourcemaps
```

Для установленного Edge можно задать `PLAYWRIGHT_CHANNEL=msedge`. [Архитектура](docs/ARCHITECTURE.md) · [Модель безопасности](docs/SECURITY.md) · [Отчёт этапа 2](docs/reports/stage-02/SUMMARY.md)

Сохранены GPLv3 и авторство Open Builder. GitHub Actions остаются выключенными. Распространение готовых сборок требует отдельной проверки. [Лицензия](LICENSE) · [Уведомления о зависимостях](THIRD_PARTY_NOTICES.md) · [Отчёт этапа 4](docs/reports/stage-04/SUMMARY.md)
