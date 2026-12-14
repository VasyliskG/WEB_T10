// Наскрізний сценарій ПР № 10 (варіант 1): WebSocket + кімнати + SSE + email.
// Запуск (сервер, Postgres і Mailpit мають працювати, seed:users виконано):
//   node scripts/realtime-demo.mjs            # http://localhost:3000
//   API=http://localhost:3001 node scripts/realtime-demo.mjs
import { io } from 'socket.io-client';
import 'dotenv/config';

const API = process.env.API ?? 'http://localhost:3000';
const MAILPIT = process.env.MAILPIT ?? 'http://localhost:8025';
const MANAGER = {
  email: process.env.SEED_MANAGER_EMAIL ?? 'manager@example.com',
  password: process.env.SEED_MANAGER_PASSWORD ?? 'Manager12345',
};
const CUSTOMER = { email: 'buyer.t10@example.com', password: 'strongPassword123' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const title = (text) => console.log(`\n=== ${text} ===`);

async function http(method, path, body, token) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  console.log(`> ${method} ${path} -> ${res.status}`);
  return { status: res.status, data };
}

function connect(name) {
  return new Promise((resolve, reject) => {
    const socket = io(API, { transports: ['websocket'] });
    socket.once('connect', () => {
      console.log(`[${name}] connect, socket.id = ${socket.id}`);
      resolve(socket);
    });
    socket.once('connect_error', reject);
    for (const event of ['pong', 'globalAlert', 'joined', 'left', 'orderStatusChanged', 'exception']) {
      socket.on(event, (data) =>
        console.log(`[${name}] <- ${event}`, JSON.stringify(data)),
      );
    }
  });
}

/** Мінімальний SSE-клієнт на fetch (у Node немає EventSource) */
async function openSse(path, onEvent) {
  const controller = new AbortController();
  const res = await fetch(`${API}${path}`, {
    headers: { Accept: 'text/event-stream' },
    signal: controller.signal,
  });
  console.log(`> GET ${path} -> ${res.status} ${res.headers.get('content-type')}`);
  (async () => {
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let index;
        while ((index = buffer.indexOf('\n\n')) >= 0) {
          const raw = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          onEvent(raw);
        }
      }
    } catch {
      /* abort */
    }
  })();
  return () => controller.abort();
}

// --------------------------------------------------------------------------
title('ПІДГОТОВКА: менеджер, гаджет з гарантією, покупець, замовлення');
const manager = (await http('POST', '/auth/login', MANAGER)).data.accessToken;
const gadget = (
  await http(
    'POST',
    '/gadgets/transactional',
    {
      title: `Pixel Phone 10 Pro #${Date.now().toString().slice(-5)}`,
      price: 38999,
      cpu: 'Tensor G6',
      ramGb: 16,
      stock: 10,
      brand: 'Google',
      features: ['5G', 'NFC'],
      warranty: { durationMonths: 24, conditions: 'Офіційна гарантія виробника' },
    },
    manager,
  )
).data;
console.log(`гаджет ${gadget.id}, гарантія ${gadget.warranty?.durationMonths} міс.`);

await http('POST', '/auth/register', CUSTOMER);
const customer = (await http('POST', '/auth/login', CUSTOMER)).data.accessToken;
const created = await http(
  'POST',
  '/orders',
  { productId: gadget.id, quantity: 1, customerEmail: 'client@example.com' },
  customer,
);
const orderId = created.data.orderId;
console.log(
  `замовлення ${orderId}: ${created.data.status}, warrantyMonths=${created.data.warrantyMonths}, email=${JSON.stringify(created.data.notifications.email)}`,
);
const room = `order_${orderId}`;

// --------------------------------------------------------------------------
title('РІВЕНЬ 1: ping/pong та broadcast між двома клієнтами');
const tabA = await connect('A');
const tabB = await connect('B');
tabA.emit('ping');
await sleep(200);
tabA.emit('broadcastNotification', { message: 'Привіт з вкладки A!' });
await sleep(200);
tabB.emit('broadcastNotification', '');
await sleep(200);

// --------------------------------------------------------------------------
title('РІВЕНЬ 2: кімнати');
const ack = await tabA.emitWithAck('joinRoom', { roomId: room });
console.log('[A] ack joinRoom', JSON.stringify(ack));
tabB.emit('joinRoom', { roomId: 'admin_secret' });
await sleep(200);

title('РІВЕНЬ 2: SSE (metrics + orderStatusChanged для цього замовлення)');
const sseEvents = [];
const closeSse = await openSse(`/notifications/events/stream?orderId=${orderId}`, (raw) => {
  sseEvents.push(raw);
  console.log(`[SSE] ${raw.replace(/\n/g, ' | ')}`);
});
await sleep(500);

// --------------------------------------------------------------------------
title('РІВЕНЬ 3: зміна статусу -> WebSocket у кімнату + SSE + email');
await http('PATCH', `/orders/${orderId}/status`, { status: 'SHIPPED' }, customer);
const invalid = await http('PATCH', `/orders/${orderId}/status`, { status: 'DELIVERED' }, manager);
console.log(JSON.stringify(invalid.data.message));

for (const status of ['PROCESSING', 'SHIPPED', 'DELIVERED']) {
  const res = await http('PATCH', `/orders/${orderId}/status`, { status }, manager);
  console.log(
    JSON.stringify({
      success: res.data.success,
      message: res.data.message,
      status: res.data.order.status,
      notifications: res.data.notifications,
    }),
  );
  await sleep(300);
}
const final = await http('PATCH', `/orders/${orderId}/status`, { status: 'CANCELLED' }, manager);
console.log(JSON.stringify(final.data.message));

await sleep(5500); // ще один тік metrics
closeSse();

title('ВИХІД З КІМНАТИ');
await tabA.emitWithAck('leaveRoom', { roomId: room });
await sleep(200);

title('MAILPIT: листи для client@example.com');
const mail = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:client@example.com')}&limit=10`)).json();
for (const m of mail.messages ?? []) {
  console.log(`- ${m.Subject}  (Message-ID: ${m.MessageID})`);
}

console.log(
  `\nSSE подій отримано: ${sseEvents.length} (orderStatusChanged: ${sseEvents.filter((e) => e.includes('event: orderStatusChanged')).length})`,
);
tabA.disconnect();
tabB.disconnect();
