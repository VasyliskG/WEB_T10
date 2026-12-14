import { Module } from '@nestjs/common';
import { SharedModule } from '../shared/shared.module';
import { EventsGateway } from './events.gateway';
import { MailService } from './mail.service';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';

@Module({
  imports: [SharedModule],
  providers: [EventsGateway, MailService, NotificationsService],
  controllers: [NotificationsController],
  exports: [EventsGateway, MailService, NotificationsService],
})
export class NotificationsModule {}
