# slapps

slapps — локальный AI Builder для простых персональных веб-приложений и браузерных игр на HTML, CSS и Vanilla JavaScript. Статический профиль включает редактор CodeMirror, собственный Static Runtime, импорт и экспорт исходников, локальное сохранение и историю версий.

Проект основан на [Open Builder v2.0.0](https://github.com/Amery2010/open-builder/tree/174bcf7341a65101f7cdc97ff6fd386dd50ade4c). [GPLv3 и исходный copyright Open Builder, Inc.](LICENSE)

## Локальный запуск на Windows

Требуются Node.js 24 и pnpm 11. Выполните в корне репозитория `Rutboy/slapps`.

```powershell
pnpm install --frozen-lockfile
pnpm runtime:static
```

Во втором терминале в том же каталоге выполните следующее.

```powershell
pnpm dev:static
```

Откройте [http://localhost:53193](http://localhost:53193). Runtime слушает `127.0.0.1:53194` и принимает снимки с точного origin интерфейса. Для проверки собранного варианта выполните `pnpm build:static`, затем запустите `pnpm preview:static` вместо `pnpm dev:static`.

- В **Code** открывайте и правьте файлы. **Preview → Reload preview** перезапускает приложение.
- Через **Add attachment → Upload project** импортируйте ZIP или папку с корневым `index.html`. Для CSS, JS, JSON и ресурсов используйте относительные пути.
- Команда **Code → Download project → Download source** скачивает ZIP. Сессии и история локально сохраняются в браузере.
- Редактор, импорт, предпросмотр и экспорт работают без модели. Файловый агент использует настроенного API-провайдера. Условия проверки и ограничения изоляции описаны в [модели безопасности](docs/SECURITY.md). Используйте синтетические данные.

## Проверки

```powershell
pnpm typecheck
pnpm build:static
pnpm build:check
pnpm test:frontend
pnpm test:static
```

Для `pnpm test:static` установите Microsoft Edge и освободите порты 53193 и 53194, чтобы Playwright запустил сервисы сам. Агентный сценарий перехватывает вызовы модели и использует тестовый SSE. `pnpm build` собирает обычный upstream-профиль. Полный `pnpm test` дополнительно требует Rust и окружение Tauri.

## Документация

- [Инструкции для разработки](AGENTS.md)
- [Концепция продукта](docs/PRODUCT_VISION.md)
- [Архитектура и состояние сборки](docs/ARCHITECTURE.md)
- [Дорожная карта](docs/ROADMAP.md)
- [Модель безопасности](docs/SECURITY.md)
- [Выбор Open Builder и результаты проверок](docs/decisions/0001-open-builder-foundation.md)
- [Оригинальные отчёты этапа 1](docs/reports/stage-01/SUMMARY.md)
- [Проверка консолидации этапа 1.1](docs/reports/stage-01.1.md)

Унаследованные возможности описаны в [руководстве Open Builder](docs/user-guide.md), [истории изменений upstream](CHANGELOG.md) и [инструкциях для контрибьюторов](CONTRIBUTING.md). [简体中文](README.zh-CN.md)
