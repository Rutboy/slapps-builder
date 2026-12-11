# Архитектура slapps builder

React-интерфейс и CodeMirror работают на `http://localhost:53193`. Одна HTTP-служба Static Runtime слушает `http://127.0.0.1:53194`. `scripts/serve.mjs` запускает Builder и Runtime в одном процессе Node.js с двумя отдельными HTTP-серверами. `runtime-config.json` передаёт интерфейсу настроенный порт Runtime. Пользовательский JavaScript исполняется браузером в sandbox iframe.

```mermaid
flowchart LR
  Editor[Редактор CodeMirror] <--> Project[ProjectFiles и ProjectAssets]
  Agent[WebAppGenerator] <--> Project
  Project <--> Storage[IndexedDB, ветки, снимки, ZIP]
  Project --> Runtime[Static Runtime]
  Runtime --> Preview[Sandbox iframe]
  Preview --> Diagnostics[Диагностика JavaScript]
```

`StaticCodeViewer` использует общие файлы, дерево, просмотр ресурсов и устройство предпросмотра. Импорт ZIP или папки проверяет пути, размеры, входную точку и форматы. ZIP-экспорт включает исходники и бинарные ресурсы. Генерируемые модули ресурсов разрешают относительные URL через `import.meta.url`.

`useGenerator` связывает сообщения и файлы активной ветки с `WebAppGenerator`. Каталог публикует и авторизует только `list_files`, `read_files`, `search_in_files`, `write_file`, `patch_file`, `rename_file`, `move_file`, `delete_file`. Сохраняются потоковый вывод, повтор запросов, Stop, дополнения к выполняемому запросу, контекст, вложения, версии и подтверждение destructive-операций. Код модели исполняется как приложение только после публикации нового снимка Runtime.

Продолжают использоваться `open-builder-conversations`, `open-builder-snapshots`, `open-builder-settings` и Blob-хранилища. Builder определяет доступность preview по файлам. Исторические поля `template` и `previewMode` игнорируются при исполнении. Старые проекты с неподдерживаемыми файлами доступны в режиме просмотра и экспорта. Перенос проекта на новый origin выполняется через ZIP, а настройки провайдера задаются заново.

[Решение о переходе](decisions/0002-static-only-architecture.md) · [Границы доверия](SECURITY.md)
