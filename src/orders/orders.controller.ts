import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../users/enums/role.enum';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/interfaces/jwt-payload.interface';

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.ordersService.findAll(user);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ordersService.findOne(id, user);
  }

  @Post()
  async create(@Body() dto: CreateOrderDto, @CurrentUser() user: AuthUser) {
    const { order, email } = await this.ordersService.createOrder(dto, user);
    return { ...order, notifications: { email } };
  }

  /** Змінювати статус може лише персонал магазину */
  @Patch(':id/status')
  @Roles(Role.STORE_MANAGER, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderStatusDto,
  ) {
    const { order, notifications } = await this.ordersService.updateStatus(
      id,
      dto,
    );
    return {
      success: true,
      message: notifications.email.sent
        ? 'Статус замовлення оновлено, сповіщення надіслано в кімнату та на пошту'
        : 'Статус замовлення оновлено, сповіщення надіслано в кімнату; лист не надіслано',
      order,
      notifications,
    };
  }
}
