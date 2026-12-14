import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { GadgetsService } from '../gadgets/gadgets.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import {
  ORDER_STATUS_TRANSITIONS,
  OrderEntity,
  OrderStatus,
} from './entities/order.entity';
import { NotificationsService } from '../notifications/notifications.service';
import type { AuthUser } from '../auth/interfaces/jwt-payload.interface';
import { Role } from '../users/enums/role.enum';

const isStaff = (user: AuthUser): boolean =>
  user.role === Role.ADMIN || user.role === Role.STORE_MANAGER;
import {
  EmailResult,
  NotificationReport,
} from '../notifications/interfaces/order-notification.interface';
import { FEE_CALCULATOR } from '../shared/config/fee-calculator.provider';
import type { FeeCalculator } from '../shared/config/fee-calculator.provider';
import { STORE_CONFIG } from '../shared/config/app-config.provider';
import type { StoreConfig } from '../shared/config/app-config.provider';

@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(OrderEntity)
    private readonly orderRepo: Repository<OrderEntity>,
    private readonly gadgetsService: GadgetsService,
    @Inject(FEE_CALCULATOR) private readonly feeCalculator: FeeCalculator,
    @Inject(STORE_CONFIG) private readonly storeConfig: StoreConfig,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.logger.log(
      'Сервіс замовлень успішно підключено до білінгу та каталогу.',
    );
  }

  /** Персонал бачить усі замовлення, покупець — лише власні */
  findAll(user: AuthUser): Promise<OrderEntity[]> {
    return this.orderRepo.find({
      where: isStaff(user) ? {} : { userId: user.id },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Чуже замовлення для покупця виглядає як неіснуюче (404, а не 403),
   * щоб не підтверджувати факт існування id.
   */
  async findOne(orderId: string, user?: AuthUser): Promise<OrderEntity> {
    const order = await this.orderRepo.findOneBy({ orderId });
    if (!order || (user && !isStaff(user) && order.userId !== user.id)) {
      throw new NotFoundException(`Замовлення ${orderId} не знайдено`);
    }
    return order;
  }

  async createOrder(
    dto: CreateOrderDto,
    user: AuthUser,
  ): Promise<{ order: OrderEntity; email: EmailResult }> {
    // Повний агрегат — щоб зафіксувати строк гарантії на момент покупки
    const product = await this.gadgetsService.findFullAggregate(dto.productId);
    if (!product.isAvailable) {
      throw new BadRequestException(
        `Товар "${product.title}" недоступний для замовлення`,
      );
    }
    if (dto.quantity > product.stock) {
      throw new BadRequestException(
        `Недостатньо товару на складі. Доступно: ${product.stock}`,
      );
    }

    const subtotal = Math.round(product.price * dto.quantity * 100) / 100;
    const taxAmount =
      Math.round(this.feeCalculator.calculateTax(subtotal) * 100) / 100;
    const order = this.orderRepo.create({
      productId: product.id,
      productTitle: product.title,
      productSlug: product.slug,
      unitPrice: product.price,
      quantity: dto.quantity,
      subtotal,
      taxAmount,
      total: subtotal + taxAmount,
      currency: this.storeConfig.defaultCurrency,
      status: OrderStatus.Confirmed,
      customerEmail: dto.customerEmail,
      userId: user.id,
      warrantyMonths: product.warranty?.durationMonths ?? 0,
    });
    const saved = await this.orderRepo.save(order);
    await this.gadgetsService.decreaseStock(product.id, dto.quantity);
    const email = await this.notifications.notifyOrderCreated(saved);
    return { order: saved, email };
  }

  /**
   * Рівень 3: зміна статусу. Спершу зберігаємо новий стан у БД, потім
   * сповіщаємо кімнату order_<id> і надсилаємо лист покупцю. Сповіщення
   * йдуть після commit, тож клієнт не отримає статус, якого немає в БД.
   */
  async updateStatus(
    orderId: string,
    dto: UpdateOrderStatusDto,
  ): Promise<{ order: OrderEntity; notifications: NotificationReport }> {
    const order = await this.findOne(orderId);
    const previousStatus = order.status;

    if (previousStatus === dto.status) {
      throw new ConflictException(`Замовлення вже має статус ${dto.status}`);
    }
    if (!ORDER_STATUS_TRANSITIONS[previousStatus].includes(dto.status)) {
      const allowed = ORDER_STATUS_TRANSITIONS[previousStatus];
      throw new ConflictException(
        `Недопустимий перехід ${previousStatus} -> ${dto.status}. ` +
          (allowed.length
            ? `Дозволено: ${allowed.join(', ')}`
            : 'Статус фінальний'),
      );
    }

    // Оптимістичне блокування: UPDATE спрацює, лише якщо статус у БД досі
    // той, який ми перевіряли. Два паралельні запити не пройдуть обидва.
    const result = await this.orderRepo.update(
      { orderId, status: previousStatus },
      {
        status: dto.status,
        ...(dto.status === OrderStatus.Delivered && {
          deliveredAt: new Date(),
        }),
      },
    );
    if (!result.affected) {
      throw new ConflictException(
        'Статус замовлення щойно змінив інший запит, повторіть спробу',
      );
    }
    const saved = await this.findOne(orderId);
    this.logger.log(
      `Замовлення ${orderId}: ${previousStatus} -> ${saved.status}`,
    );

    const notifications = await this.notifications.notifyStatusChanged(
      saved,
      previousStatus,
    );
    return { order: saved, notifications };
  }
}
