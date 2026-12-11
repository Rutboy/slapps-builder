# Локальные библиотеки приложений

Подключайте нужную библиотеку обычным локальным `<script>` перед кодом приложения. Сохраняйте регистр и точную версию пути. Для вложенных HTML-страниц используйте относительный путь к корню проекта. Builder подставляет проверенные файлы в снимок Runtime, а ZIP включает только использованные скрипты и их лицензии. Установку пакетов и сборку для проекта выполнять не нужно.

Каталог ниже генерируется из [реестра](../src/lib/library-registry.json). В примерах разметка и скрипты расположены в корневом `index.html`.

## Chart.js 4.5.1

Canvas charts. MIT (Chart.js and bundled @kurkle/color). Размер скрипта 208 522 байт. [Документация](https://www.chartjs.org/docs/latest/) · [LICENSE.txt](../public/vendor/chart.js/4.5.1/LICENSE.txt), [LICENSE-kurkle-color.txt](../public/vendor/chart.js/4.5.1/LICENSE-kurkle-color.txt)

```html
<canvas role="img" aria-label="Units for A and B"></canvas>
<script crossorigin="anonymous" src="./vendor/chart.js/4.5.1/chart.umd.min.js"></script>
<script>
  new Chart(document.querySelector('canvas'), {type:'bar',data:{labels:['A','B'],datasets:[{label:'Units',data:[2,4]}]}});
</script>
```

Canvas 2D. Use number/category scales. Date adapters, plugins and worker integration are outside the bundle.

## Day.js 1.11.23

Parsing, formatting and manipulating dates. MIT. Размер скрипта 7 161 байт. [Документация](https://day.js.org/docs/en/installation/browser) · [LICENSE.txt](../public/vendor/dayjs/1.11.23/LICENSE.txt)

```html
<output></output>
<script crossorigin="anonymous" src="./vendor/dayjs/1.11.23/dayjs.min.js"></script>
<script>
  document.querySelector('output').textContent = dayjs('2026-03-01').add(7, 'day').format('YYYY-MM-DD');
</script>
```

Core with English locale. No separate plugins, locales or timezone adapter.

## SortableJS 1.15.6

Pointer and touch reordering of lists. MIT. Размер скрипта 45 092 байт. [Документация](https://github.com/SortableJS/Sortable/tree/1.15.6) · [LICENSE.txt](../public/vendor/sortablejs/1.15.6/LICENSE.txt)

```html
<ul><li>Aster</li><li>Birch</li></ul>
<script crossorigin="anonymous" src="./vendor/sortablejs/1.15.6/Sortable.min.js"></script>
<script>
  Sortable.create(document.querySelector('ul'), {animation:120,onEnd(event){ console.log(event.oldIndex, event.newIndex); }});
</script>
```

Keep keyboard-accessible move controls and update application state in onEnd.

## Papa Parse 5.5.3

Local CSV parsing and serialization. MIT. Размер скрипта 19 419 байт. [Документация](https://www.papaparse.com/docs) · [LICENSE.txt](../public/vendor/papaparse/5.5.3/LICENSE.txt)

```html
<output></output>
<script crossorigin="anonymous" src="./vendor/papaparse/5.5.3/papaparse.min.js"></script>
<script>
  const {data,errors}=Papa.parse('name,amount\nAster,12', {header:true,skipEmptyLines:true,worker:false}); document.querySelector('output').textContent = JSON.stringify({data,errors});
</script>
```

Use local File objects or strings. Keep worker and download disabled. Render values as text. Use escapeFormulae for spreadsheet export.

## Lucide 1.33.0

Inline SVG icons. ISC and MIT (Feather-derived icons). Размер скрипта 419 264 байт. [Документация](https://lucide.dev/guide/lucide) · [LICENSE.txt](../public/vendor/lucide/1.33.0/LICENSE.txt)

```html
<button type="button"><i data-lucide="check" aria-hidden="true"></i> Confirm</button>
<script crossorigin="anonymous" src="./vendor/lucide/1.33.0/lucide.min.js"></script>
<script>
  lucide.createIcons();
</script>
```

The global bundle includes all icons. Give icon-only buttons accessible names.

## slapps sdk 0.1.0

Managed JSON storage for data that must persist across runs. MIT. Размер скрипта 9 500 байт. [Документация](https://github.com/Rutboy/slapps-sdk/blob/fa89a511b84388798c2fca91022047dd18a77fd6/docs/API.md) · [LICENSE.txt](../public/vendor/slapps-sdk/0.1.0/LICENSE.txt)

```html
<button type="button" disabled>Add one</button><output aria-live="polite">Loading…</output>
<script crossorigin="anonymous" src="./vendor/slapps-sdk/0.1.0/slapps.js"></script>
<script>
  (async () => { const status = document.querySelector('output'); const save = document.querySelector('button'); try { let count = await slapps.storage.get('count'); if (count === undefined) count = 0; status.textContent = count; save.disabled = false; save.onclick = async () => { save.disabled = true; try { await slapps.storage.set('count', count + 1); status.textContent = ++count; } catch ({ code }) { status.textContent = 'Save error: ' + code; } finally { save.disabled = false; } }; } catch ({ code }) { status.textContent = 'Load error: ' + code; } })();
</script>
```

Use finite JSON values up to 256 KiB serialized UTF-8 per value. Keep existing keys and JSON shapes when editing. Surface SDK errors and wait for write acknowledgement. Calls require a compatible host. The host HTTP API is private.

## Добавление и версии

1. Выберите точную версию браузерной сборки и проверьте лицензию, встроенные зависимости, объём, источники ресурсов и требования к браузеру. Сверьте целостность исходного пакета.
2. Сохраните неизменённые байты скрипта и все уведомления в `public/vendor/<id>/<version>/`. Запишите метаданные, размеры и SHA-256 в реестр.
3. Проверьте запуск в существующем sandbox и CSP, импорт и ZIP на независимом статическом сервере. Обновите отчёт и выполните `node scripts/library-docs.mjs`.
4. Сохраняйте уже выпущенные пути и байты для открываемых проектов и истории. Добавляйте версии отдельными записями. Переход на новую версию выполняется явной правкой ссылок.

Объявляйте зависимости буквальными ссылками. Runtime публикует только выбранные ресурсы и сохраняет действующий CSP. Реестр проверяет свои ресурсы, происхождение произвольного JavaScript он определить не может.
