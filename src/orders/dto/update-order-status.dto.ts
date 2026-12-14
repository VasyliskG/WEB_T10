import { IsEnum } from 'class-validator';
import { OrderStatus } from '../entities/order.entity';

export class UpdateOrderStatusDto {
  @IsEnum(OrderStatus, {
    message: `status має бути одним із: ${Object.values(OrderStatus).join(', ')}`,
  })
  readonly status: OrderStatus;
}
