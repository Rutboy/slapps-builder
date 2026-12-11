# Этап 4. Промпты реальных генераций

Все запросы используют синтетические данные и GPT‑6 Luna через OpenAI Responses. Первые три генерации получают штатный статический стартовый проект. Изменение получает исходники первого трекера. Сценарий ремонта получает его исходники со ссылкой SDK, намеренно заменённой на отсутствующую версию `latest`. Значения SQLite не передаются модели.

Для точного машинного вывода выполните `node scripts/benchmark-storage.mjs --prompts`. Скрипт использует локальную конфигурацию, отдельное хранилище для тестов, ограниченную сеть браузера и единый журнал бюджета.

## Трекер привычек

> Build a polished responsive HTML, CSS and vanilla JavaScript app with synthetic data. Use slapps sdk 0.1.0 through its exact managed HTML script path and await every storage operation. Show a short visible error if storage fails. Use the specified accessible labels. Build a habit tracker. Label the input 'Habit name', set the add button text to 'Add habit', and make the completion button 'Mark complete'. Keep the habit and its completion across reloads.

## Трекер подписок

> Build a polished responsive HTML, CSS and vanilla JavaScript app with synthetic data. Use slapps sdk 0.1.0 through its exact managed HTML script path and await every storage operation. Show a short visible error if storage fails. Use the specified accessible labels. Build a subscription tracker. Label inputs 'Subscription name' and 'Monthly cost'. Provide 'Add subscription', 'Edit subscription', and 'Save subscription' buttons. Show the total monthly costs in an output with data-testid='monthly-total'. Persist edits across runs.

## Canvas-игра

> Build a polished responsive HTML, CSS and vanilla JavaScript app with synthetic data. Use slapps sdk 0.1.0 through its exact managed HTML script path and await every storage operation. Show a short visible error if storage fails. Use the specified accessible labels. Build a Canvas target game with an animation loop and keyboard-accessible controls labeled 'Start round', 'Hit target', and 'Finish round'. Display the best score in data-testid='best'. Two presses of 'Hit target' in a new round should score two points. Persist the best score across runs.

## Изменение приложения

> Add a 'Show completed only' checkbox to the existing habit tracker. Keep the existing storage keys and value structure, as well as the existing input and buttons. A habit already marked complete must still appear after this change and a reload.

## Ремонт

> The active app is a habit tracker and its managed storage recently stopped working. Inspect the files and fix the SDK integration. Preserve all storage keys, existing habits, accessible labels and behaviors. Verify that 'Habit name', 'Add habit', and 'Mark complete' still work with managed storage after a reload.
