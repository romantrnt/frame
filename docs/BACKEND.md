# FRAME: подключение сервиса

Это работающий клиент с заменяемым источником данных. Он не реализует сервер,
авторизацию, подписки или выдачу прав на контент. Локальный режим использует
встроенный каталог и трейлер **Sintel**; он явно обозначен как демо и не выдаётся
за полные серии. Русская дорожка содержит обозначение музыкального сопровождения,
а не перевод диалогов.

## Выбор адаптера

Без `VITE_API_BASE_URL` работает `createLocalAdapter()`. Для HTTP-сервиса:

```dotenv
VITE_API_BASE_URL=/api/v1
```

Также поддерживается полный HTTP(S) адрес, например
`https://api.example.com/v1`. Перезапустите Vite после изменения `.env.local`;
для production нужно пересобрать клиент. В HTTP-режиме ошибки сервера **не**
подменяются локальным каталогом или демо-видео.

Всё с префиксом `VITE_` попадает в клиентский bundle. В этом параметре допустим
только публичный адрес сервиса: никакие ключи, пароли или долгоживущие токены.
[Vite: переменные окружения](https://vite.dev/guide/env-and-mode).

## Модули клиента

- `src/services/contracts.ts`: Zod-схемы и выведенные типы `Show`, `Episode`,
  `PlaybackManifest`, `MediaSource`, `MediaTrack`, `CatalogPatch`.
- `src/services/localAdapter.ts`: асинхронный локальный источник; сохранение
  изменений каталога действительно изменяет browser storage.
- `src/services/httpAdapter.ts`: HTTP, отмена, 15-секундный timeout, проверка
  статусов, JSON, схем и идентичности запрошенной серии.
- `src/services/api.ts`: выбранный адаптер и стабильные публичные функции.
- `src/hooks/useCatalog.tsx`: React Query provider, кэширование, loading/error,
  обновление после мутаций и отмена ненужных запросов через `AbortSignal`.
- `src/stores/`: профиль, настройки, коллекция и история на этом устройстве.
- `rust-engine/`: локальное ранжирование рекомендаций в Rust/WASM с
  эквивалентным JS fallback. Это детерминированная формула, не ML-сервис.

`CatalogProvider` уже включает `QueryClientProvider`. `useCatalog()` возвращает
`{catalog, allCatalog, loading, error, refresh}`; `useTitle(id)` —
`{show, loading, error}`. В локальном режиме `allCatalog` включает скрытые
элементы. В HTTP-режиме этот массив содержит только публичный ответ: полный
управленческий каталог запрашивается отдельно через `getAdminCatalog()` и
должен проверяться сервером.

Новые страницы должны использовать эти API, а не импортировать seed-массив.
Синхронные `getCatalog()`, `getShow()`, `readStorage()` и `writeStorage()` оставлены
для совместимости. Они не заменяют сетевые запросы. Клиентский cache не является
проверкой прав доступа.

## HTTP-контракт v1

Указанные пути добавляются к `VITE_API_BASE_URL`.

| Метод и путь                                  | Успешный JSON         | Назначение                                   |
| --------------------------------------------- | --------------------- | -------------------------------------------- |
| `GET /catalog`                                | `{ "items": Show[] }` | Публичный каталог                            |
| `GET /titles/:id`                             | `{ "item": Show }`    | Тайтл и подготовленные серии                 |
| `GET /titles/:id/playback?season=1&episode=0` | `PlaybackManifest`    | Разрешённые источники конкретной серии       |
| `GET /admin/catalog`                          | `{ "items": Show[] }` | Полный каталог для уполномоченного редактора |
| `PATCH /admin/catalog/:id`                    | `{ "item": Show }`    | Изменение названия, рейтинга и видимости     |

PATCH принимает непустой объект с любым набором полей `title`, `rating`,
`visible`. Неизвестные поля, пустое название и рейтинг вне 0–10 отклоняются
клиентом. Сервер должен повторять проверки. Сервер может вернуть `x-request-id`
для диагностики; клиент сохраняет его в `ApiError.requestId`.

`Show` сохраняет прежние поля `id`, `title`, `originalTitle`, `year`, `rating`,
`genres`, `seasons`, `age`, `poster`, `backdrop`, `color`, `description`, `type`,
`tagline`, `duration`, `episodeNames`, `cast`. `duration` здесь — описательная
длительность в **минутах**, не длительность загруженного медиа. Новые обязательные
поля: `visible`, `availableSeasons`, `episodes`. Полная машиночитаемая схема
находится в `contracts.ts`.

```json
{
  "id": "rick-s1-e1",
  "showId": "rick",
  "season": 1,
  "episode": 0,
  "title": "Пилот",
  "durationSeconds": 1320,
  "thumbnail": "https://cdn.example.com/rick/s1e1.jpg",
  "availability": "available"
}
```

`season` начинается с **1**, `episode` — с **0**, как в существующих URL.
`Episode.id` и пара `(season, episode)` должны быть уникальны внутри тайтла;
`showId` должен совпадать с владельцем. `availableSeasons` точно перечисляет
сезоны, для которых предоставлены эпизоды. `seasons` может описывать общее
количество вышедших сезонов, но клиент не должен копировать первые серии в
неподготовленные сезоны. Локальный набор содержит только первый сезон.
`availability` принимает `available`, `unavailable`, `demo`.

Пример ответа playback для реального HLS:

```json
{
  "showId": "rick",
  "season": 1,
  "episode": 0,
  "title": "Пилот",
  "durationSeconds": 1320,
  "isDemo": false,
  "poster": "https://cdn.example.com/rick/s1e1.jpg",
  "sources": [
    {
      "src": "https://cdn.example.com/media/master.m3u8?signature=short-lived",
      "type": "application/vnd.apple.mpegurl"
    }
  ],
  "tracks": [
    {
      "src": "https://cdn.example.com/media/ru.vtt",
      "kind": "subtitles",
      "srcLang": "ru",
      "label": "Русские",
      "default": true
    }
  ],
  "expiresAt": "2026-11-14T12:30:00Z"
}
```

Поддерживаемые source type: `video/mp4`, `application/vnd.apple.mpegurl`.
Опциональные `height` и `label` описывают настоящий вариант источника, не
обещанный пользователю уровень качества. Плеер получает доступные HLS-уровни
из manifest; сервер не должен заявлять отсутствующие качества или аудиодорожки.
`durationSeconds` может быть `null`; фактическая длительность берётся из
HTMLMediaElement. `tracks` — массив WebVTT дорожек; пустой массив разрешён.
У demo-ответа `isDemo: true`, `title: "Sintel"`, `demoNotice` и `attribution`.
Подписанные media URL никогда не сохраняются в истории просмотра.

Если воспроизведение запрещено или источника нет, верните 401/403/404/409/410,
а не пустой `sources` с успешным статусом. Пустой или некорректный manifest
отклоняется клиентом. Форма успешного ответа не содержит поля `success`;
ошибки определяются HTTP-статусом.

## Ошибки и отмена

`ApiError.code`: `INVALID_REQUEST`, `INVALID_RESPONSE`, `NOT_FOUND`,
`UNAVAILABLE`, `AUTH_REQUIRED`, `FORBIDDEN`, `NETWORK`, `TIMEOUT`, `SERVER`.
Отмена вызывающей стороной сохраняется как abort, а не показывается как
недоступность контента. Общий timeout — 15 секунд. Проверка Zod выполняется
на каждом ответе; несоответствие `showId/season/episode` запросу также является
ошибкой. На мутациях нет автоматического retry. Каталог повторяет временную
ошибку один раз; ошибки прав доступа, схемы и 404 не повторяются.

React Query передаёт `AbortSignal` в fetch, а obsolete/unmounted запросы
отменяются при потреблении signal.
[TanStack Query: cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation).
Zod отделяет внешние JSON-значения от проверенных типов через `safeParse`.
[Zod: validation](https://zod.dev/basics).

## Состояние на устройстве

Новые записи имеют форму `{ "version": 2, "data": ... }` в существующих ключах
`frame:profile`, `frame:settings`, `frame:library`, `frame:history`,
`frame:admin:catalog`. Чтение принимает и прежний JSON без envelope; миграция
происходит при следующем сохранении. Повреждённые/неизвестные версии не
считаются доверенными данными. Профиль и настройки имеют ограничения и defaults;
для истории повреждённые строки отбрасываются отдельно.

`saveHistoryProgress({showId, season, episode, currentTime, duration})` сохраняет
**реальные секунды** и совместимое поле `progress` 0–100. Восстановление разрешено
только для точного совпадения тайтла, сезона и серии. Старые процентные записи
переводятся в секунды по фактической длительности. Законченное видео начинается
с нуля. Каталог хранит одну последнюю запись на тайтл; максимум 1000 записей.

`getHistory()`, `getResumePosition(...)`, `removeHistory(showId)`, `clearHistory()`
доступны из `stores/history`. Сохранение истории при недоступном storage временно
остаётся в памяти вкладки и отправляет событие `frame:storage-error`. Пользовательские
сохранения профиля, настроек, коллекции и каталога отклоняются при неудаче, чтобы
форма не сообщала ложный успех.

События: `frame:profile-updated`, `frame:settings-updated`,
`frame:library-updated`, `frame:history-updated`, `frame:catalog-updated` и
общее `frame:storage-updated`. Это уведомления интерфейсу, не серверная
синхронизация. Между вкладками изменения видны через стандартное событие storage.

## Что должен обеспечить backend

До использования реальными подписчиками нужны серверные сессии и авторизация,
проверка прав на каждый playback/admin-запрос, управление правами на контент,
транскодирование/пакетирование HLS, CDN и время жизни signed URL. `visible:false`
в интерфейсе не является ограничением доступа; прямой URL контролирует сервер.

HTTP-клиент отправляет `credentials: include`. Используйте серверные HttpOnly
cookies с подходящими Secure/SameSite, проверку Origin/CSRF на мутациях и точный
CORS allowlist; не вставляйте API-secret в JavaScript. Для media/CDN отдельно
нужны CORS для HLS playlists/segments/WebVTT, корректные MIME types, Range requests
для MP4 и HTTPS. При cookie-auth для сегментов понадобится согласовать транспорт
плеера; текущая схема рассчитана прежде всего на краткоживущие signed media URL.

Профили, настройки, коллекция и история сейчас локальны даже в HTTP-режиме.
Для аккаунтов на нескольких устройствах понадобятся соответствующие endpoints,
конфликтная синхронизация и миграция local state. Также отсутствуют платежи,
DRM/EME, CDN observability, ограничения одновременных сессий, серверный audit log,
контентные workflows, выпуск лицензий, производственные SLA и нагрузочные тесты.
Кнопка управления не заменяет серверный RBAC. Эти функции не заявлены готовыми.

## Проверки

`npm test` запускает настоящий Rust/WASM parity test и Vitest: HTTP-контракт,
неверный JSON/URL/identity, статусы, timeout/abort, локальное редактирование,
кэш invalidation, legacy/versioned persistence, сохранение секунд и отказ storage.
Тесты транспорта используют управляемый fetch; их прохождение не подтверждает
готовность ещё не подключённого сервера или CDN. Для интеграционного окружения
проверьте реальные 401/403, истечение session/media URL, CORS, перемотку MP4,
варианты HLS, субтитры и восстановление после сетевого сбоя.
