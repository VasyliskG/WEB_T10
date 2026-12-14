import {
  Controller,
  MessageEvent,
  ParseUUIDPipe,
  Query,
  Sse,
} from '@nestjs/common';
import { filter, interval, map, merge, Observable, startWith } from 'rxjs';
import { Public } from '../auth/decorators/public.decorator';
import { EventsGateway } from './events.gateway';
import { NotificationsService } from './notifications.service';
import { ORDER_STATUS_CHANGED_EVENT } from './order-notification.util';

const METRICS_INTERVAL_MS = 5000;

/**
 * EventSource у браузері не вміє надсилати заголовок Authorization,
 * тому SSE-ендпоінт публічний і не віддає персональних даних.
 */
@Public()
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly gateway: EventsGateway,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * GET /notifications/events/stream[?orderId=<uuid>]
   * - кожні 5 с подія `metrics` зі станом сервера;
   * - якщо передано orderId — ще й `orderStatusChanged` цього замовлення.
   */
  @Sse('events/stream')
  stream(
    @Query('orderId', new ParseUUIDPipe({ optional: true })) orderId?: string,
  ): Observable<MessageEvent> {
    const metrics$ = interval(METRICS_INTERVAL_MS).pipe(
      startWith(-1), // перша подія одразу після підключення
      map((tick): MessageEvent => {
        const memory = process.memoryUsage();
        return {
          id: `metrics-${tick + 1}`,
          type: 'metrics',
          retry: 3000,
          data: {
            tick: tick + 1,
            status: 'UP',
            serverTime: new Date().toISOString(),
            uptimeSec: Math.round(process.uptime()),
            ...this.gateway.getStats(),
            heapUsedMb: Math.round((memory.heapUsed / 1024 / 1024) * 10) / 10,
          },
        };
      }),
    );

    if (!orderId) {
      return metrics$;
    }

    const orderEvents$ = this.notifications.orderEvents$.pipe(
      filter((event) => event.orderId === orderId),
      map((event): MessageEvent => ({
        id: `${event.orderId}-${event.changedAt}`,
        type: ORDER_STATUS_CHANGED_EVENT,
        data: event,
      })),
    );

    return merge(metrics$, orderEvents$);
  }
}
