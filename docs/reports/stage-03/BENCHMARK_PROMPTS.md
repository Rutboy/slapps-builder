# Этап 3. Воспроизведение бенчмарка

Точный текст и порядок промптов определены в массиве `benchmarkCases`. Там же находятся Playwright-проверки. Сценарии используют английские названия полей и кнопок, чтобы локаторы можно было проверить машинно. [Промпты и проверки](../../../scripts/benchmark-browser.mjs)

| Сценарий | Проверяемые действия |
| --- | --- |
| `calculator` | Ввести синтетические значения 10, 4, 5 и 2. Проверить прибыль 28, прибыль −2 при нулевом количестве и предупреждение при отрицательной себестоимости. |
| `english` | Показать перевод карточки, перейти к следующей, открыть Quiz, ответить Cat, проверить счётчик и вернуться к карточкам. |
| `kanban` | Создать, отредактировать, переместить в Doing и удалить синтетическую карточку. |
| `csv` | Загрузить CSV со строками Aster/12 и Birch/7, проверить таблицу и сумму 19, затем отфильтровать Birch и проверить сумму 7. |
| `game` | Запустить Canvas-игру, проверить вывод очков и экранные кнопки, дождаться детерминированного столкновения и перезапустить. |
| `sequence` | Собрать калькулятор, добавить тему и Reset отдельными запросами. Вручную дописать комментарий в CSS, изменить только заголовок, проверить сохранность CSS и восстановить ранее сохранённую карту файлов. Builder-история отдельно проверяется браузерными тестами. |

Эксперимент использует `gpt-6-luna` через OpenAI Responses, streaming, `reasoning.effort=low`, `store=false`, стандартный тариф и лимит 8 192 выходных токена на HTTP-запрос. API указывает окно контекста 1 050 000 токенов. Edge запускается на одной машине в двух viewport, 1280×900 и 390×844, с изолированным Runtime и свободными портами. На запрос оставляется до 300 секунд и до 20 модельных обращений в обоих вариантах. [Карточка модели](https://developers.openai.com/api/docs/models/gpt-6-luna)

Из корня репозитория в PowerShell подготовьте неизменённое дерево исходного состояния. Ключ добавляется локально в игнорируемый `.env.local`.

```powershell
pnpm install --frozen-lockfile
New-Item -ItemType Directory -Force tmp/stage-03-baseline
git archive --format=tar --output=tmp/stage-03-base.tar 337faa5
tar -xf tmp/stage-03-base.tar -C tmp/stage-03-baseline
node --use-env-proxy --env-file=.env.local scripts/benchmark-agent.mjs probe
node --use-env-proxy --env-file=.env.local scripts/probe-openai.mjs
node --use-env-proxy --env-file=.env.local scripts/benchmark-agent.mjs baseline all
node --use-env-proxy --env-file=.env.local scripts/benchmark-agent.mjs current all
```

`probe` читает список моделей. `probe-openai.mjs` выполняет два коротких запроса для проверки tool calling и отмены. Остальные два запуска платные и ограничены резервом $1.25 за запуск. Для отдельной задачи замените `all` на идентификатор из таблицы. Третий параметр задаёт имя каталога прогона для сравнения нескольких серий.

В `tmp/stage-03-results/` сохраняются JSON со статусами, счётчиками и токенами, синтетические исходники и скриншоты. При заявленном тарифе единичная оценка стоимости вычисляется по usage. Запрос без финального usage сохраняет верхний резерв. Прерванный клиентом запрос может учитываться у провайдера. Ключи и сырые ответы сервиса в артефакты не включаются.

Чтобы повторить Playwright-проверки сохранённых исходников и ZIP на независимом сервере, запустите `node scripts/replay-benchmark.mjs baseline` или `node scripts/replay-benchmark.mjs current`. Этот запуск не требует ключа и не обращается к модели.

## Точные пользовательские запросы

### calculator

```text
Build a complete personal browser app with HTML, CSS and vanilla JavaScript, using only local resources and synthetic data. Use the exact English accessible labels specified so browser tests can operate it. Make the interface responsive and accessible. Build a unit economics calculator. Label numeric inputs 'Revenue per unit', 'Cost per unit', 'Units', and 'Fixed costs'. Use a 'Calculate' button. Display computed net profit = (revenue per unit - cost per unit) × units - fixed costs in a visible element with data-testid="net-profit". Reject negative inputs with a role=alert validation message. Zero is valid. Include a native or local chart visualization.
```

### english

```text
Build a complete personal browser app with HTML, CSS and vanilla JavaScript, using only local resources and synthetic data. Use the exact English accessible labels specified so browser tests can operate it. Make the interface responsive and accessible. Build an English trainer. Start in flashcards with 'Reveal' and 'Next card' buttons. Add 'Quiz' and 'Flashcards' mode buttons. The first quiz question asks for the English translation of 'кошка', with a 'Cat' answer button. Put the correct answer count in a visible element with data-testid="correct-count". Include session statistics.
```

### kanban

```text
Build a complete personal browser app with HTML, CSS and vanilla JavaScript, using only local resources and synthetic data. Use the exact English accessible labels specified so browser tests can operate it. Make the interface responsive and accessible. Build a Kanban board with 'To do', 'Doing', 'Done' regions, card creation, editing, movement and deletion. Label the card input 'Card title' and creation button 'Add card'. On each card provide buttons 'Edit', 'Move to Doing' from To do, and 'Delete', plus a 'Save card' button during edit. Keep the four flows usable with a keyboard. Use permitted local SortableJS only if it helps.
```

### csv

```text
Build a complete personal browser app with HTML, CSS and vanilla JavaScript, using only local resources and synthetic data. Use the exact English accessible labels specified so browser tests can operate it. Make the interface responsive and accessible. Build a CSV analyzer. Label the file input 'CSV file' and the filter 'Filter rows'. For CSV with columns name,amount show a table, filter it by name and display the sum of visible amounts in data-testid="amount-total". Use Papa Parse when available in the local registry. Never upload the file. Handle empty and invalid inputs.
```

### game

```text
Build a complete personal browser app with HTML, CSS and vanilla JavaScript, using only local resources and synthetic data. Use the exact English accessible labels specified so browser tests can operate it. Make the interface responsive and accessible. Build an original simple Canvas game where a player dodges obstacles falling down a 2D screen. Include a loop, keyboard arrows and 'Left' and 'Right' on-screen buttons, collisions, and a visible score with data-testid="score". Use 'Start game' and 'Play again' buttons and show the text 'Game over' on collision. With no movement, ensure the first obstacle collides with the starting position within 8 seconds so the game-over and restart can be exercised deterministically.
```

### sequence

```text
Build a complete personal browser app with HTML, CSS and vanilla JavaScript, using only local resources and synthetic data. Use the exact English accessible labels specified so browser tests can operate it. Make the interface responsive and accessible. Build a unit economics calculator. Label numeric inputs 'Revenue per unit', 'Cost per unit', 'Units', and 'Fixed costs'. Use a 'Calculate' button. Display computed net profit = (revenue per unit - cost per unit) × units - fixed costs in a visible element with data-testid="net-profit". Reject negative inputs with a role=alert validation message. Zero is valid. Include a native or local chart visualization. Keep CSS in style.css.
```

```text
Add a keyboard-operable button labeled 'Dark theme' that toggles dark mode with aria-pressed. Preserve calculator behavior.
```

```text
Add a 'Reset' button that clears calculator inputs and results. Preserve calculator behavior and dark mode.
```

```text
Change only the HTML heading to 'Updated unit economics'. Keep every CSS file byte-for-byte unchanged and preserve the calculator, theme and reset.
```
