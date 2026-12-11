import { readFile, writeFile } from "node:fs/promises";
import { libraries, libraryPath } from "../src/lib/library-registry.mjs";

const target = new URL("../docs/LIBRARIES.md", import.meta.url);
const fence = "```";
const intro =
  `# Локальные библиотеки приложений

Подключайте нужную библиотеку обычным локальным ` +
  "`<script>`" +
  ` перед кодом приложения. Сохраняйте регистр и точную версию пути. Для вложенных HTML-страниц используйте относительный путь к корню проекта. Builder подставляет проверенные файлы в снимок Runtime, а ZIP включает только использованные скрипты и их лицензии. Установку пакетов и сборку для проекта выполнять не нужно.

Каталог ниже генерируется из [реестра](../src/lib/library-registry.json). В примерах разметка и скрипты расположены в корневом ` +
  "`index.html`" +
  `.

`;

const catalog = libraries
  .map((lib) => {
    const notices = lib.notices
      .map((file) => `[${file.name}](../public/${libraryPath(lib, file)})`)
      .join(", ");
    return `## ${lib.name} ${lib.version}

${lib.purpose}. ${lib.license}. Размер скрипта ${lib.script.bytes.toLocaleString("ru-RU")} байт. [Документация](${lib.upstream}) · ${notices}

${fence}html
${lib.exampleMarkup}
<script crossorigin="anonymous" src="./${libraryPath(lib)}"></script>
<script>
  ${lib.example}
</script>
${fence}

${lib.limitations}
`;
  })
  .join("\n");

const maintenance =
  `
## Добавление и версии

1. Выберите точную версию браузерной сборки и проверьте лицензию, встроенные зависимости, объём, источники ресурсов и требования к браузеру. Сверьте целостность исходного пакета.
2. Сохраните неизменённые байты скрипта и все уведомления в ` +
  "`public/vendor/<id>/<version>/`" +
  `. Запишите метаданные, размеры и SHA-256 в реестр.
3. Проверьте запуск в существующем sandbox и CSP, импорт и ZIP на независимом статическом сервере. Обновите отчёт и выполните ` +
  "`node scripts/library-docs.mjs`" +
  `.
4. Сохраняйте уже выпущенные пути и байты для открываемых проектов и истории. Добавляйте версии отдельными записями. Переход на новую версию выполняется явной правкой ссылок.

Объявляйте зависимости буквальными ссылками. Runtime публикует только выбранные ресурсы и сохраняет действующий CSP. Реестр проверяет свои ресурсы, происхождение произвольного JavaScript он определить не может.
`;
const contents = intro + catalog + maintenance;

if (process.argv.includes("--check")) {
  if ((await readFile(target, "utf8")).replaceAll("\r\n", "\n") !== contents)
    throw new Error(
      "Library documentation is out of sync. Run node scripts/library-docs.mjs.",
    );
} else {
  await writeFile(target, contents);
}
