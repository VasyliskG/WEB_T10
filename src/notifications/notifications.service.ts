import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { OrderEntity, OrderStatus } from '../orders/entities/order.entity';
import { STORE_CONFIG } from '../shared/config/app-config.provider';
import type { StoreConfig } from '../shared/config/app-config.provider';
import { EventsGateway } from './events.gateway';
import { MailService } from './mail.service';
import {
  EmailResult,
  NotificationReport,
  OrderStatusChangedPayload,
} from './interfaces/order-notification.interface';
import {
  ORDER_STATUS_CHANGED_EVENT,
  ORDER_STATUS_LABELS,
  orderRoom,
  warrantyOf,
} from './order-notification.util';
import { renderOrderEmail } from './templates/order-email.template';

/**
 * Фасад над каналами доставки: WebSocket-кімната, SSE-потік та email.
 * OrdersService не знає, як саме доставляються сповіщення.
 */
@Injectable()
export class NotificationsService implements OnModuleDestroy {
  private readonly appUrl = process.env.APP_URL ?? 'http://localhost:3000';
  private readonly orderEvents = new Subject<OrderStatusChangedPayload>();

  /** Гарячий потік змін статусів для SSE-підписників */
  readonly orderEvents$: Observable<OrderStatusChangedPayload> =
    this.orderEvents.asObservable();

  constructor(
    private readonly gateway: EventsGateway,
    private readonly mailService: MailService,
    @Inject(STORE_CONFIG) private readonly storeConfig: StoreConfig,
  ) {}

  /** Лист «Підтвердження покупки гаджета» одразу після створення замовлення */
  notifyOrderCreated(order: OrderEntity): Promise<EmailResult> {
    const email = renderOrderEmail({
      kind: 'purchase',
      order,
      warranty: warrantyOf(order),
      storeName: this.storeConfig.storeName,
      appUrl: this.appUrl,
    });
    return this.mailService.trySend(
      order.customerEmail,
      email.subject,
      email.html,
      email.text,
    );
  }

  /** Зміна статусу: подія в кімнату order_<id>, у SSE-потік і лист покупцю */
  async notifyStatusChanged(
    order: OrderEntity,
    previousStatus: OrderStatus,
  ): Promise<NotificationReport> {
    const room = orderRoom(order.orderId);
    const warranty = warrantyOf(order);
    // customerEmail свідомо не потрапляє в payload: кімнати й SSE не захищені JWT
    const payload: OrderStatusChangedPayload = {
      orderId: order.orderId,
      room,
      previousStatus,
      status: order.status,
      statusLabel: ORDER_STATUS_LABELS[order.status],
      productTitle: order.productTitle,
      quantity: order.quantity,
      total: order.total,
      currency: order.currency,
      warranty,
      changedAt: order.updatedAt.toISOString(),
    };

    const socketsNotified = this.gateway.emitToRoom(
      room,
      ORDER_STATUS_CHANGED_EVENT,
      payload,
    );
    this.orderEvents.next(payload);

    const email = renderOrderEmail({
      kind: 'status',
      order,
      warranty,
      previousStatus,
      storeName: this.storeConfig.storeName,
      appUrl: this.appUrl,
    });
    const emailResult = await this.mailService.trySend(
      order.customerEmail,
      email.subject,
      email.html,
      email.text,
    );

    return {
      room,
      event: ORDER_STATUS_CHANGED_EVENT,
      socketsNotified,
      email: emailResult,
    };
  }

  onModuleDestroy(): void {
    this.orderEvents.complete();
  }
}
