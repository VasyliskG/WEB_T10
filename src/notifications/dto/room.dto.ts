import { WsException } from '@nestjs/websockets';
import { ORDER_ROOM_PATTERN } from '../order-notification.util';

/**
 * Клієнт може надіслати як рядок 'order_<uuid>', так і об'єкт { roomId }.
 * Приймаються лише кімнати формату варіанта, щоб не можна було потрапити
 * у службові кімнати Socket.IO (кожен сокет має кімнату зі своїм id).
 */
export function parseRoomId(body: unknown): string {
  const raw =
    typeof body === 'string'
      ? body
      : typeof body === 'object' && body !== null && 'roomId' in body
        ? (body as { roomId: unknown }).roomId
        : undefined;
  if (typeof raw !== 'string' || !ORDER_ROOM_PATTERN.test(raw.trim())) {
    throw new WsException('roomId має мати формат order_<uuid замовлення>');
  }
  return raw.trim().toLowerCase();
}

export const MAX_ALERT_LENGTH = 500;

export function parseAlertMessage(body: unknown): string {
  const raw =
    typeof body === 'string'
      ? body
      : typeof body === 'object' && body !== null && 'message' in body
        ? (body as { message: unknown }).message
        : undefined;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new WsException('Повідомлення не може бути порожнім');
  }
  if (raw.length > MAX_ALERT_LENGTH) {
    throw new WsException(`Повідомлення довше за ${MAX_ALERT_LENGTH} символів`);
  }
  return raw.trim();
}
