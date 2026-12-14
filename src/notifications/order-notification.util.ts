import { OrderEntity, OrderStatus } from '../orders/entities/order.entity';
import {
  WarrantyInfo,
  WarrantyState,
} from './interfaces/order-notification.interface';

export const ORDER_STATUS_CHANGED_EVENT = 'orderStatusChanged';

/** Назва кімнати за варіантом 1: order_<orderId> */
export const orderRoom = (orderId: string): string => `order_${orderId}`;

const UUID =
  '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
export const ORDER_ROOM_PATTERN = new RegExp(`^order_${UUID}$`, 'i');

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  [OrderStatus.Confirmed]: 'Підтверджено',
  [OrderStatus.Processing]: 'Комплектується',
  [OrderStatus.Shipped]: 'Відправлено',
  [OrderStatus.Delivered]: 'Доставлено',
  [OrderStatus.Cancelled]: 'Скасовано',
};

export const WARRANTY_STATE_LABELS: Record<WarrantyState, string> = {
  [WarrantyState.Pending]: 'Очікує активації (з дати доставки)',
  [WarrantyState.Active]: 'Активна',
  [WarrantyState.Void]: 'Анульована (замовлення скасовано)',
};

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

/** Стан гарантії похідний від статусу замовлення та дати доставки */
export function warrantyOf(order: OrderEntity): WarrantyInfo {
  if (order.status === OrderStatus.Cancelled) {
    return {
      state: WarrantyState.Void,
      months: order.warrantyMonths,
      startsAt: null,
      expiresAt: null,
    };
  }
  if (order.status === OrderStatus.Delivered && order.deliveredAt) {
    return {
      state: WarrantyState.Active,
      months: order.warrantyMonths,
      startsAt: order.deliveredAt.toISOString(),
      expiresAt: addMonths(
        order.deliveredAt,
        order.warrantyMonths,
      ).toISOString(),
    };
  }
  return {
    state: WarrantyState.Pending,
    months: order.warrantyMonths,
    startsAt: null,
    expiresAt: null,
  };
}
