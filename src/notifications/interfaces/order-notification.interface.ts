import { OrderStatus } from '../../orders/entities/order.entity';

export enum WarrantyState {
  /** Гаджет ще не доставлено — гарантія почне діяти з дати доставки */
  Pending = 'PENDING',
  /** Гарантія діє */
  Active = 'ACTIVE',
  /** Замовлення скасовано — гарантійні зобов'язання не виникли */
  Void = 'VOID',
}

export interface WarrantyInfo {
  state: WarrantyState;
  months: number;
  startsAt: string | null;
  expiresAt: string | null;
}

/** Корисне навантаження події orderStatusChanged (WebSocket і SSE) */
export interface OrderStatusChangedPayload {
  orderId: string;
  room: string;
  previousStatus: OrderStatus;
  status: OrderStatus;
  statusLabel: string;
  productTitle: string;
  quantity: number;
  total: number;
  currency: string;
  warranty: WarrantyInfo;
  changedAt: string;
}

export interface EmailResult {
  sent: boolean;
  messageId?: string;
  error?: string;
}

export interface NotificationReport {
  room: string;
  event: string;
  socketsNotified: number;
  email: EmailResult;
}
