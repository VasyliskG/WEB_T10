# Практична робота № 10

## Тема: Комунікація у реальному часі та система нотифікацій

## Варіант

**Варіант 1: гаджети та електроніка.** Проєкт продовжує практичну роботу № 9 (каталог гаджетів, гарантії, замовлення, JWT + RBAC) і додає три канали сповіщень:

| Параметр | Реалізація |
|---|---|
| Кімната (Room) | `order_<orderId>` (UUID замовлення) |
| WebSocket-подія | `orderStatusChanged` |
| Email | «Підтвердження покупки гаджета» після `POST /orders` і «зміна статусу + стан гарантії» після кожного `PATCH /orders/:id/status` |
| Бізнес-ендпоінт | `PATCH /orders/:id/status` (лише `STORE_MANAGER`, `ADMIN`) |
| SSE | `GET /notifications/events/stream[?orderId=]` (події `metrics` кожні 5 с і `orderStatusChanged`) |

## Стек

NestJS 11, `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io` 4, RxJS 7, `nodemailer`, Mailpit (Docker), TypeORM + PostgreSQL 16, JWT/RBAC з ПР № 9.

## Структура (нове та змінене)

```text
docker-compose.yml                    # postgres (порт 5435) + mailpit (1025 SMTP, 8025 UI)
.env.example                          # + APP_URL, CORS_ORIGINS, MAIL_HOST/PORT/FROM
public/client.html                    # тестовий клієнт: Socket.IO, кімнати, SSE, панель менеджера
scripts/realtime-demo.mjs             # наскрізний сценарій (2 сокети + SSE + PATCH + Mailpit API)
docs/logs/                            # логи старту, сервера та сценарію
docs/screenshots/                     # скриншоти
src/
├── main.ts                           # useStaticAssets('public'), enableCors(CORS_ORIGINS)
├── notifications/
│   ├── notifications.module.ts       # NotificationsModule (експортує gateway, MailService, NotificationsService)
│   ├── events.gateway.ts             # EventsGateway: lifecycle, ping, broadcast, joinRoom/leaveRoom, emitToRoom
│   ├── notifications.controller.ts   # @Sse('events/stream'): interval(5000) + map + merge з подіями замовлення
│   ├── notifications.service.ts      # фасад: кімната + SSE Subject + email
│   ├── mail.service.ts               # nodemailer -> localhost:1025, sendNotificationEmail()
│   ├── templates/order-email.template.ts  # адаптивний HTML-лист + plain-text версія
│   ├── order-notification.util.ts    # orderRoom(), ORDER_ROOM_PATTERN, warrantyOf(), підписи статусів
│   ├── dto/room.dto.ts               # перевірка roomId і тексту broadcast (WsException)
│   └── interfaces/order-notification.interface.ts
├── orders/
│   ├── entities/order.entity.ts      # + PROCESSING/SHIPPED/DELIVERED, ORDER_STATUS_TRANSITIONS,
│   │                                 #   warrantyMonths, deliveredAt, updatedAt, userId
│   ├── dto/update-order-status.dto.ts
│   ├── orders.service.ts             # updateStatus(): перевірка переходу, умовний UPDATE, сповіщення;
│   │                                 #   покупець бачить лише власні замовлення
│   └── orders.controller.ts          # GET /orders/:id, PATCH /orders/:id/status, @CurrentUser()
├── database/migrations/
│   ├── 1795900000000-OrderLifecycle.ts   # нові статуси, warrantyMonths, deliveredAt, updatedAt
│   └── 1795900100000-OrderOwner.ts       # orders.userId -> users.id (власник замовлення)
└── common/interceptors/timing.interceptor.ts  # пропускає WS і SSE
```

## Запуск

```bash
cp .env.example .env            # замінити JWT_*_SECRET: openssl rand -hex 32
docker compose up -d            # PostgreSQL :5435, Mailpit :1025 / http://localhost:8025
npm install
npm run migration:run           # у т.ч. OrderLifecycle
npm run seed:users              # admin@example.com / manager@example.com
npm run start:dev               # http://localhost:3000
```

- Клієнт: <http://localhost:3000/client.html>. Його роздає сам Nest, тому немає проблем з CORS чи `file://`. Сторінку можна відкрити і через Live Server (порт 5500), тоді вона звертається до `http://localhost:3000`. Інший локальний бекенд задається параметром `?server=http://localhost:3001` (приймаються лише `http://localhost` і `http://127.0.0.1`).
- Mailpit: <http://localhost:8025>.
- Наскрізний сценарій у терміналі: `node scripts/realtime-demo.mjs`, для іншого порту `API=http://localhost:3001 node scripts/realtime-demo.mjs`.
- REST Client: `requests.http`, запити 31–42.

> Логи й скриншоти знято із сервера на портах 3001/3003, бо порт 3000 на машині автора був зайнятий іншим проєктом. На код це не впливає, порт задається через `PORT`.

## Ендпоінти та події

| Канал | Маршрут / подія | Доступ | Опис |
|---|---|---|---|
| WS → сервер | `ping` | всі | відповідь `pong { timestamp }` |
| WS → сервер | `broadcastNotification` (`"текст"` або `{ message }`) | всі | `server.emit('globalAlert', { from, message, timestamp })` усім сокетам |
| WS → сервер | `joinRoom` / `leaveRoom` (`{ roomId }`) | всі | `client.join/leave`, ack + подія `joined` / `left` |
| сервер → WS | `orderStatusChanged` | кімната `order_<id>` | новий статус, стан гарантії |
| сервер → WS | `exception` | відправник | `{ status: 'error', message }` при невалідних даних |
| HTTP | `GET /client.html` | public | тестовий клієнт |
| SSE | `GET /notifications/events/stream?orderId=` | public | `metrics` кожні 5 с; з `orderId` також `orderStatusChanged` |
| HTTP | `GET /orders` | auth | персонал бачить усі замовлення, покупець лише власні |
| HTTP | `POST /orders` | auth | створення замовлення (власник = поточний користувач) + лист-підтвердження |
| HTTP | `GET /orders/:id` | auth | чуже замовлення для покупця дає 404 |
| HTTP | `PATCH /orders/:id/status` | `STORE_MANAGER`, `ADMIN` | 200 / 400 / 401 / 403 / 404 / 409 |

## Рівень 1. Gateway, ping/pong, broadcast, клієнт

- `EventsGateway` позначено `@WebSocketGateway({ cors: { origin: '*' } })`. Він працює на тому ж HTTP-сервері (порт 3000, шлях `/socket.io`).
- `afterInit`, `handleConnection` і `handleDisconnect` пишуть у лог `socket.id` і кількість активних сокетів (`server.sockets.sockets.size`).
- `ping` відповідає `client.emit('pong', …)` лише відправнику. `broadcastNotification` транслює повідомлення всім через `this.server.emit('globalAlert', data)`. Порожній рядок і текст довший за 500 символів відхиляються з `WsException`.
- `public/client.html` завантажує `socket.io-client` з `/socket.io/socket.io.js` (його роздає сам Socket.IO-сервер). На сторінці є поле, кнопка і `<ul>`, куди події додаються без перезавантаження. Усе, що прийшло з мережі, виводиться через `textContent`, тож HTML з чужого `globalAlert` не виконається (захист від XSS).

## Рівень 2. Кімнати та SSE

- `joinRoom` / `leaveRoom` приймають `{ roomId }` або рядок. Назва перевіряється регуляркою `^order_<uuid>$`. Інакше клієнт міг би зайти в службову кімнату іншого сокета (кожен сокет автоматично сидить у кімнаті зі своїм `id`) і читати адресовані йому повідомлення.
- `emitToRoom(roomId, event, data)` викликає `this.server.to(roomId).emit(...)` і повертає кількість отримувачів (`adapter.rooms.get(roomId).size`). Це число потрапляє у відповідь REST-ендпоінта як `socketsNotified`.
- Клієнт після перепідключення сам повторно входить у свої кімнати, бо членство живе тільки на сервері й зникає разом із сокетом.
- `NotificationsController`: `@Sse('events/stream')` повертає `interval(5000).pipe(startWith(-1), map(...))`. Перша подія приходить одразу, далі кожні 5 с. Подія `metrics` містить `status`, `serverTime`, `uptimeSec`, `activeConnections`, `activeOrderRooms` і `heapUsedMb`, а також поля SSE `id` та `retry: 3000`.
- Якщо передати `?orderId=`, потік зливається (`merge`) з `NotificationsService.orderEvents$` (RxJS `Subject`), відфільтрованим за цим замовленням. Без `orderId` чужі замовлення не транслюються. `orderId` перевіряє `ParseUUIDPipe`.
- Маршрут позначено `@Public()`, бо `EventSource` не вміє надсилати заголовок `Authorization`. Тому в payload немає email покупця.

## Рівень 3. Mailpit, MailService, бізнес-сценарій

- `docker-compose.yml` містить сервіс `mailpit` (`axllent/mailpit`, порти 1025 і 8025).
- `MailService` створює `nodemailer.createTransport({ host, port: 1025, secure: false, ignoreTLS: true })`. На старті він перевіряє SMTP через `verify()`. Якщо сервер недоступний, у лог іде лише попередження, застосунок не падає.
- `sendNotificationEmail(to, subject, htmlContent, text?)` повертає `messageId`. Обгортка `trySend()` перехоплює помилку SMTP: статус уже збережено, тому падіння пошти не повинно давати 500.
- Шаблон `renderOrderEmail()` зверстаний таблицями з inline-стилями, з `@media` для мобільних і прихованим preheader. Він містить логотип, таблицю параметрів (гаджет, кількість, ціна, ПДВ, разом, дата), картку гарантії і кнопку «Відстежити замовлення» з посиланням `client.html?orderId=…`, яке одразу підписує сторінку на кімнату. До листа додається plain-text версія. Усі значення екрануються. HTML Check у Mailpit: 94 %.

### Гарантія (тематика варіанта)

- Під час покупки строк гарантії гаджета (`warranties.durationMonths`) копіюється в `orders.warrantyMonths`. Подальша зміна гарантії в каталозі не змінює умов уже проданого товару.
- Стан гарантії залежить від статусу замовлення (`warrantyOf()`):

| Статус замовлення | Гарантія |
|---|---|
| `CONFIRMED`, `PROCESSING`, `SHIPPED` | `PENDING`: діятиме N міс. від дати доставки |
| `DELIVERED` | `ACTIVE`: з `deliveredAt` до `deliveredAt + N міс.` |
| `CANCELLED` | `VOID`: анульована |

### `PATCH /orders/:id/status`

1. `ParseUUIDPipe` перевіряє `id`, `@IsEnum(OrderStatus)` перевіряє тіло, `@Roles(STORE_MANAGER, ADMIN)` перевіряє доступ (покупець отримає 403).
2. Перехід звіряється з `ORDER_STATUS_TRANSITIONS`: `CONFIRMED → PROCESSING | CANCELLED`, `PROCESSING → SHIPPED | CANCELLED`, `SHIPPED → DELIVERED`. Повторний або недопустимий перехід дає 409.
3. Зміна виконується умовним `UPDATE … WHERE orderId = :id AND status = :previous` (оптимістичне блокування). З трьох паралельних однакових запитів проходить рівно один, решта отримують 409. Перевірено: `409 409 200`.
4. Після збереження `NotificationsService.notifyStatusChanged()` надсилає подію `orderStatusChanged` у кімнату `order_<id>` і в SSE-потік, а потім лист на `order.customerEmail`. Адреса береться з БД, а не з тіла запиту, тож менеджер не може надіслати лист від імені магазину на довільну адресу.
5. Відповідь:

```json
{
  "success": true,
  "message": "Статус замовлення оновлено, сповіщення надіслано в кімнату та на пошту",
  "order": { "orderId": "…", "status": "DELIVERED", "warrantyMonths": 24, "deliveredAt": "…" },
  "notifications": {
    "room": "order_9fc2e0ae-6a18-4911-9068-ed0accbe6d72",
    "event": "orderStatusChanged",
    "socketsNotified": 1,
    "email": { "sent": true, "messageId": "<812a1731-…@gadget-store.local>" }
  }
}
```

Якщо SMTP недоступний (перевірено з `MAIL_PORT=1099`), повертається 200 з `"email": { "sent": false, "error": "SMTP-сервер недоступний" }` і повідомленням «…лист не надіслано».

### Технічні нюанси

- **Власник замовлення (захист від IDOR).** У ПР № 9 `GET /orders` віддавав усі замовлення будь-якому автентифікованому користувачу, тобто покупець бачив email і покупки інших. Тепер `POST /orders` записує `userId` з JWT (міграція `OrderOwner`: FK на `users`, `ON DELETE SET NULL`, індекс). `GET /orders` і `GET /orders/:id` для `CUSTOMER` фільтруються за `userId`. Чуже замовлення повертає 404, а не 403, щоб не підтверджувати існування id. Старі замовлення без власника бачить лише персонал. Перевірено: власник отримує 200, інший покупець 404, менеджер 200.
- **Обмеження кімнат.** WebSocket-підключення анонімне. У кімнату `order_<uuid>` може зайти будь-хто, хто знає UUID замовлення (128 біт, на практиці не вгадати; посилання є лише в листі покупця). Тому в payload немає email і персональних даних. У продакшені варто передавати JWT у `handshake.auth` і перевіряти власника замовлення в `joinRoom`.
- **`?server=` у клієнті.** З цієї адреси сторінка завантажує `socket.io.js` і надсилає туди токен менеджера. Довільне значення означало б виконання чужого скрипта на нашому origin. Тому параметр приймається лише для `http://localhost` / `http://127.0.0.1`, решта ігнорується (перевірено з `https://evil.example` і `javascript:`).
- **Глобальні enhancers і шлюзи.** Глобальні гарди (`APP_GUARD`), пайпи й фільтри з `main.ts` на WebSocket-обробники не діють: `GuardsContextCreator` для WS створюється без `ApplicationConfig`. Тому на шлюзі явно стоїть `@UseFilters(new BaseWsExceptionFilter())`, а дані перевіряються в `dto/room.dto.ts`.
- **`TimingInterceptor`** пропускає не-HTTP контексти і `@Sse`-обробники. Інакше він писав би лог на кожен тік потоку.
- **Міграція `OrderLifecycle`.** `ALTER TYPE … ADD VALUE` для нових статусів і три нові колонки. `down()` перестворює enum, бо PostgreSQL не вміє видаляти значення enum.

## Перевірка

Повний прогін `scripts/realtime-demo.mjs` лежить у [`docs/logs/realtime-scenario.log`](docs/logs/realtime-scenario.log). Лог сервера за той самий прогін: [`docs/logs/server-notifications.log`](docs/logs/server-notifications.log). Лог старту: [`docs/logs/startup.log`](docs/logs/startup.log). Фрагмент логу сервера:

```text
LOG [EventsGateway] EventsGateway initialized on port 3003
LOG [MailService] SMTP-сервер доступний: localhost:1025
LOG [RoutesResolver] NotificationsController {/notifications}:
LOG [EventsGateway] Клієнт підключився: mh0tSjbWdbDZgtcyAAAA (активних: 1)
LOG [EventsGateway] Клієнт mh0tSjbWdbDZgtcyAAAA приєднався до кімнати: order_9fc2e0ae-6a18-4911-9068-ed0accbe6d72
LOG [HTTP] PATCH /orders/9fc2e0ae-…/status 403        # покупець
LOG [HTTP] PATCH /orders/9fc2e0ae-…/status 409        # CONFIRMED -> DELIVERED
LOG [OrdersService] Замовлення 9fc2e0ae-…: SHIPPED -> DELIVERED
LOG [EventsGateway] Сповіщення надіслано в кімнату order_9fc2e0ae-… (1 сокет.): {"event":"orderStatusChanged","status":"DELIVERED"}
LOG [MailService] Лист успішно надіслано на адресу client@example.com (Message ID: <812a1731-ccf7-e2fe-201a-1484b2b89a63@gadget-store.local>)
```

Фрагмент SSE-потоку:

```text
event: metrics
id: metrics-0
retry: 3000
data: {"tick":0,"status":"UP","serverTime":"2026-11-27T15:52:47.103Z","uptimeSec":2,"activeConnections":2,"activeOrderRooms":1,"heapUsedMb":37.9}

event: orderStatusChanged
id: 9fc2e0ae-6a18-4911-9068-ed0accbe6d72-2026-11-27T15:52:48.307Z
data: {"orderId":"9fc2e0ae-…","previousStatus":"SHIPPED","status":"DELIVERED","statusLabel":"Доставлено",…,"warranty":{"state":"ACTIVE","months":24,"startsAt":"…","expiresAt":"…"}}
```

## Скриншоти

### 1. Вкладка A: broadcast, ping/pong, кімната `order_<id>` з живим статусом і гарантією, SSE-метрики
![Вкладка A](docs/screenshots/01-client-tab-a-room.png)

### 2. Вкладка B: той самий `globalAlert`, панель менеджера та відповідь `PATCH /orders/:id/status`
![Вкладка B](docs/screenshots/02-client-tab-b-manager.png)

### 3. Mailpit: лист-підтвердження покупки і листи для кожної зміни статусу
![Mailpit](docs/screenshots/03-mailpit-inbox.png)

### 4. Лист «Доставлено. Гарантія: активна» (HTML Check 94 %)
![Лист DELIVERED](docs/screenshots/04-email-delivered-warranty.png)

### 5. Лист «Підтвердження покупки»
![Лист покупки](docs/screenshots/05-email-purchase.png)

### 6. Лист на мобільній ширині (390 px)
![Мобільний лист](docs/screenshots/06-email-mobile.png)

## Контрольні питання

1. **HTTP чи WebSocket.** HTTP працює за схемою «запит → відповідь»: ініціатор завжди клієнт, кожен запит несе повні заголовки, і сервер не може сам надіслати дані, тому оновлення доводиться опитувати (polling). WebSocket після одного HTTP-рукостискання (`Upgrade: websocket`, 101 Switching Protocols) тримає постійне TCP-з'єднання, яким обидві сторони можуть надсилати кадри будь-коли й одночасно (full-duplex). Накладні витрати на кадр становлять кілька байтів, затримка мінімальна, але сервер мусить зберігати стан з'єднання.
2. **Що дає Socket.IO понад чистий WebSocket.** Автоматичне перепідключення з backoff, heartbeat (ping/pong) для виявлення мертвих з'єднань, fallback на HTTP long-polling, іменовані події замість сирих рядків, acknowledgements (відповідь на `emit` як callback або `emitWithAck`), кімнати й простори імен, буферизація подій при розриві, серіалізація JSON і бінарних даних, адаптери (наприклад, Redis) для масштабування на кілька серверів. Варто пам'ятати, що це окремий протокол поверх WebSocket, тому чистий `new WebSocket()` до Socket.IO-сервера не підключиться.
3. **Broadcasting.** `server.emit()` надсилає подію всім підключеним сокетам простору імен, `client.broadcast.emit()` усім, крім відправника, `server.to(room).emit()` лише учасникам кімнати. Відправка конкретному сокету (`client.emit()`, як `pong`) адресна: подію отримує одне з'єднання. У проєкті `globalAlert` транслюється всім, `pong` іде лише запитувачу, `orderStatusChanged` надсилається в кімнату.
4. **Кімнати.** Кімната (room) — це серверна множина сокетів з певною назвою, яку адаптер зберігає як `Map<room, Set<socketId>>`. `server.to('order_X').emit()` обходить лише цю множину. Клієнт про кімнати нічого не знає і може лише попросити (`joinRoom`), а вирішує сервер. Так задумано з міркувань безпеки: сервер може перевірити право доступу (формат назви, власника замовлення, JWT) і не пустити клієнта в чужу кімнату. Кожен сокет до того ж автоматично перебуває в кімнаті зі своїм `id`, тому самостійний вхід у довільні кімнати дозволив би читати чужі адресні повідомлення.
5. **SSE і коли воно доречніше.** Server-Sent Events — це односторонній потік подій від сервера поверх звичайного HTTP-відповіді (`Content-Type: text/event-stream`), яку сервер не закриває. Браузер має вбудований `EventSource` з автоматичним перепідключенням і відновленням з `Last-Event-ID`. SSE доречніше, коли клієнту треба лише отримувати дані: стрічки новин, статуси, прогрес, метрики, нотифікації, стрімінг відповіді LLM. SSE працює через звичайні HTTP-проксі й балансувальники, використовує мультиплексування HTTP/2, не потребує окремого протоколу чи бібліотеки і легко кешує заголовки авторизації через cookie.
6. **Формат `text/event-stream`.** Текст UTF-8, кожне повідомлення складається з рядків `поле: значення` і закінчується порожнім рядком. `data:` містить корисне навантаження (кілька рядків `data` склеюються через `\n`). `event:` задає тип події: без нього спрацьовує `onmessage`, з ним потрібен `addEventListener('<type>')`, як для `metrics` у клієнті. `id:` — ідентифікатор останньої події: браузер надсилає його в заголовку `Last-Event-ID` при перепідключенні, щоб сервер міг дослати пропущене. `retry:` — інтервал перепідключення в мілісекундах (у нас 3000). Рядки, що починаються з `:`, є коментарями і використовуються як keep-alive.
7. **RxJS `Observable` у NestJS.** Обробник `@Sse()` повертає `Observable<MessageEvent>`, Nest підписується на нього і записує кожне значення як SSE-кадр, а при закритті з'єднання відписується, тож `interval` зупиняється і пам'ять не тече. Оператори дають змогу декларативно описати потік: `interval` генерує тіки, `map` перетворює їх на події, `startWith` віддає першу подію одразу, `merge` поєднує метрики з подіями замовлень, `filter` залишає лише потрібне замовлення. `Subject` у `NotificationsService` працює як шина: бізнес-код робить `next()`, усі SSE-підписники отримують подію. Інтерсептори Nest теж працюють з `Observable` (`next.handle().pipe(...)`).
8. **SMTP-пастка.** Це локальний SMTP-сервер (Mailpit, Mailtrap, MailHog), який приймає всі листи, нікуди їх не пересилає і показує у вебінтерфейсі або через API. Без неї тести можуть надіслати лист реальним людям, витратити ліміти й погіршити репутацію домену (спам-фільтри, blacklist), а також потребують справжніх облікових даних SMTP у dev-середовищі. Пастка дає змогу бачити HTML, заголовки, plain-text і сирий лист, перевіряти сумісність верстки (HTML Check), битість посилань, а в автотестах читати листи через REST API, як це робить `scripts/realtime-demo.mjs`.
9. **Навіщо поєднувати WebSocket і email.** WebSocket доставляє подію миттєво, але лише поки вкладка відкрита: якщо користувач офлайн, повідомлення втрачено (Socket.IO не зберігає їх для відсутніх). Email доходить завжди, зберігається, його можна знайти пізніше, і він має юридичну вагу (чек, гарантійний документ), але приходить із затримкою і не оновлює інтерфейс. Разом вони дають і живий інтерфейс (статус на сторінці змінюється без перезавантаження), і гарантоване довготривале сповіщення. Через це в проєкті подія йде в кімнату й SSE, а лист з датами гарантії лишається в пошті покупця.
