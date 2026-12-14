import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { EmailResult } from './interfaces/order-notification.interface';

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private readonly from =
    process.env.MAIL_FROM ?? '"Gadget Store" <no-reply@gadget-store.local>';

  // Локальна SMTP-пастка Mailpit: без TLS і без автентифікації
  private readonly transporter: Transporter = nodemailer.createTransport({
    host: process.env.MAIL_HOST ?? 'localhost',
    port: Number(process.env.MAIL_PORT ?? 1025),
    secure: false,
    ignoreTLS: true,
    connectionTimeout: 5000,
  });

  /** Перевірка SMTP на старті: застосунок не падає, лише попереджає */
  async onModuleInit(): Promise<void> {
    try {
      await this.transporter.verify();
      this.logger.log(
        `SMTP-сервер доступний: ${process.env.MAIL_HOST ?? 'localhost'}:${process.env.MAIL_PORT ?? 1025}`,
      );
    } catch (error) {
      this.logger.warn(`SMTP-сервер недоступний: ${(error as Error).message}`);
    }
  }

  async sendNotificationEmail(
    to: string,
    subject: string,
    htmlContent: string,
    textContent?: string,
  ): Promise<string> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to,
      subject,
      html: htmlContent,
      text: textContent,
    });
    this.logger.log(
      `Лист успішно надіслано на адресу ${to} (Message ID: ${info.messageId})`,
    );
    return info.messageId;
  }

  /**
   * Варіант для бізнес-сценаріїв: збій пошти не скасовує вже збережену
   * зміну статусу, а повертається у звіті про доставку сповіщень.
   */
  async trySend(
    to: string,
    subject: string,
    htmlContent: string,
    textContent?: string,
  ): Promise<EmailResult> {
    try {
      const messageId = await this.sendNotificationEmail(
        to,
        subject,
        htmlContent,
        textContent,
      );
      return { sent: true, messageId };
    } catch (error) {
      const message = (error as Error).message;
      this.logger.error(`Не вдалося надіслати лист на ${to}: ${message}`);
      return { sent: false, error: 'SMTP-сервер недоступний' };
    }
  }
}
