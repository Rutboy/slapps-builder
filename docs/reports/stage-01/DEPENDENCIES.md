# Этап 1. Зависимости и веб-сборка

Upstream — Open Builder `v2.0.0`, `174bcf7341a65101f7cdc97ff6fd386dd50ade4c`. Ревизия и лицензия зафиксированы в README. [Upstream](https://github.com/Amery2010/open-builder/tree/174bcf7341a65101f7cdc97ff6fd386dd50ade4c)

| Компонент | Статический путь | Остальные связи |
| --- | --- | --- |
| Sandpack React 2.20.0 | Редактор и iframe работают без provider и preview. | Обычные `CodeViewer`, `MobilePreview`, каталог шаблонов в `fs-tools`, шаблоны для Design Preview Bridge. Прямая зависимость. |
| Sandpack Client 2.19.8 | Локальные снимки раздаёт HTTP-служба на стандартном API Node.js. | Прямая зависимость `SandpackRuntimeSync` и транзитивная зависимость Sandpack React. |
| Nodebox 0.1.8 | Нет генерации файлов сборки и запуска команд для приложений. | Прямая динамическая зависимость `project-build/index.ts`, также транзитивная зависимость Sandpack Client. |
| CodeMirror 6 | `EditorState`, `EditorView`, команды, подсветка HTML, CSS и JavaScript подключены напрямую. | Сохранены версии пакетов из исходного lockfile. Обычный редактор получает CodeMirror через Sandpack React. |
| ConsoleListener | Статическая панель получает только ошибку выполнения скрипта, отказ загрузки скрипта или необработанный rejection. | В upstream `SandpackListener` использует `useSandpackConsole` и синхронизирует консоль и активный файл. |
| Design Preview Bridge | Статический iframe получает небольшой скрипт диагностики от локальной службы. | Upstream-мост нужен для Design capture, визуальной инспекции, диагностики и доказательств предпросмотра. |

## Что попало в артефакт

Локальный прогон `node node_modules/vite/bin/vite.js build --mode static --sourcemap` обработал 3 154 модуля. Проверка `sources` во всех `dist/assets/*.js.map` показала следующее.

- `StaticCodeViewer-B3V4zsXN.js` содержит статическую рабочую область и предпросмотр. Модулей обычных `CodeViewer.tsx`, `MobilePreview.tsx` и `SandpackListener.tsx` в итоговых картах нет.
- `vendor-sandpack-Bf9UGXjy.js` занимает 121 571 байт. Карта содержит `@codesandbox/sandpack-react/dist/index.mjs` и `@codesandbox/nodebox/build/index.mjs`. Sandpack React и Nodebox **присутствуют в итоговом JavaScript**. Путей `@codesandbox/sandpack-client` в итоговых картах нет. Пакет остаётся в lockfile и обычном веб-режиме.
- Код `src/lib/design/preview-bridge.ts` остаётся в `preview-evidence-CXkOhD1L.js` через смежные возможности Builder. Браузерные fixture-проверки не зафиксировали запросов к CodeSandbox или Nodebox.
- В собранном Builder при холодном открытии стартового проекта и переходе в редактор Edge запросил `StaticCodeViewer-B3V4zsXN.js`. Чанки `vendor-sandpack` и `preview-evidence` в этом сценарии не запрашивались.

Для исключения из артефакта нужны два отдельных стыка. Каталог шаблонов в файловом агенте и Design evidence должны загружать Sandpack только в обычном режиме. Общие диалоги архива и `project-build/index.ts` должны отделить исходный ZIP от сборки через Nodebox. Эти связи остаются в общей веб-сборке; удаление пакетов из lockfile затронуло бы сохранённые upstream-режимы.

## Лицензии

- Open Builder лицензирован под GPLv3. Сохранены оригинальный LICENSE и copyright Open Builder, Inc.
- Манифесты Sandpack React и Sandpack Client указывают Apache-2.0. Прямые пакеты CodeMirror указывают MIT.
- Nodebox поставляется с собственной Sustainable Use License 1.0, которая ограничивает использование и распространение. Перед внешней передачей сборки отдельно проверить применимость лицензий Nodebox, GPLv3 и транзитивных зависимостей. Проверенный артефакт использован локально.
