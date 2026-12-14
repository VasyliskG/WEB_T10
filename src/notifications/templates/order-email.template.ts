import { OrderEntity, OrderStatus } from '../../orders/entities/order.entity';
import {
  WarrantyInfo,
  WarrantyState,
} from '../interfaces/order-notification.interface';
import {
  ORDER_STATUS_LABELS,
  WARRANTY_STATE_LABELS,
} from '../order-notification.util';

export type OrderEmailKind = 'purchase' | 'status';

export interface OrderEmailContext {
  kind: OrderEmailKind;
  order: OrderEntity;
  warranty: WarrantyInfo;
  previousStatus?: OrderStatus;
  storeName: string;
  appUrl: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const escapeHtml = (value: unknown): string =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatMoney = (amount: number, currency: string): string =>
  `${new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} ${currency}`;

const formatDate = (iso: string | Date | null): string =>
  iso
    ? new Intl.DateTimeFormat('uk-UA', {
        dateStyle: 'long',
        timeZone: 'Europe/Kyiv',
      }).format(new Date(iso))
    : '—';

const STATUS_COLORS: Record<OrderStatus, string> = {
  [OrderStatus.Confirmed]: '#2563eb',
  [OrderStatus.Processing]: '#d97706',
  [OrderStatus.Shipped]: '#7c3aed',
  [OrderStatus.Delivered]: '#059669',
  [OrderStatus.Cancelled]: '#dc2626',
};

const WARRANTY_COLORS: Record<WarrantyState, string> = {
  [WarrantyState.Pending]: '#d97706',
  [WarrantyState.Active]: '#059669',
  [WarrantyState.Void]: '#6b7280',
};

const STATUS_MESSAGES: Record<OrderStatus, string> = {
  [OrderStatus.Confirmed]:
    'Ми отримали ваше замовлення та резервуємо гаджет на складі.',
  [OrderStatus.Processing]:
    'Гаджет пройшов передпродажну перевірку й зараз пакується.',
  [OrderStatus.Shipped]:
    'Посилку передано службі доставки. Очікуйте на неї найближчим часом.',
  [OrderStatus.Delivered]:
    'Гаджет доставлено. З цього моменту діє гарантія виробника.',
  [OrderStatus.Cancelled]:
    'Замовлення скасовано. Якщо оплата вже пройшла, кошти буде повернуто.',
};

/** Підтвердження покупки гаджета / зміна статусу замовлення та гарантії */
export function renderOrderEmail(ctx: OrderEmailContext): RenderedEmail {
  const { order, warranty, storeName, appUrl } = ctx;
  const shortId = order.orderId.slice(0, 8).toUpperCase();
  const statusLabel = ORDER_STATUS_LABELS[order.status];
  const trackUrl = `${appUrl}/client.html?orderId=${encodeURIComponent(order.orderId)}`;

  const subject =
    ctx.kind === 'purchase'
      ? `Підтвердження покупки: ${order.productTitle} (№ ${shortId})`
      : `Замовлення № ${shortId}: ${statusLabel}. Гарантія: ${WARRANTY_STATE_LABELS[warranty.state].split(' (')[0].toLowerCase()}`;

  const heading =
    ctx.kind === 'purchase'
      ? 'Дякуємо за покупку!'
      : 'Статус замовлення змінено';

  const statusChange =
    ctx.kind === 'status' && ctx.previousStatus
      ? `${escapeHtml(ORDER_STATUS_LABELS[ctx.previousStatus])} &rarr; <strong style="color:${STATUS_COLORS[order.status]}">${escapeHtml(statusLabel)}</strong>`
      : `<strong style="color:${STATUS_COLORS[order.status]}">${escapeHtml(statusLabel)}</strong>`;

  const row = (label: string, value: string, last = false) => `
              <tr>
                <td style="padding:10px 0;color:#6b7280;font-size:14px;${last ? '' : 'border-bottom:1px solid #e5e7eb;'}">${label}</td>
                <td align="right" style="padding:10px 0;color:#111827;font-size:14px;${last ? '' : 'border-bottom:1px solid #e5e7eb;'}">${value}</td>
              </tr>`;

  const warrantyRows =
    warranty.state === WarrantyState.Active
      ? row('Діє з', escapeHtml(formatDate(warranty.startsAt))) +
        row(
          'Діє до',
          `<strong>${escapeHtml(formatDate(warranty.expiresAt))}</strong>`,
          true,
        )
      : row(
          'Строк',
          `${warranty.months} міс.${warranty.state === WarrantyState.Pending ? ' від дати доставки' : ''}`,
          true,
        );

  const html = `<!DOCTYPE html>
<html lang="uk">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .container { width: 100% !important; }
      .px { padding-left: 20px !important; padding-right: 20px !important; }
      .btn a { display: block !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(STATUS_MESSAGES[order.status])}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
          <tr>
            <td class="px" style="background:#111827;padding:24px 32px;">
              <table role="presentation" cellpadding="0" cellspacing="0"><tr>
                <td style="width:40px;height:40px;background:#2563eb;border-radius:10px;color:#fff;font-size:22px;font-weight:700;text-align:center;line-height:40px;">G</td>
                <td style="padding-left:12px;color:#ffffff;font-size:20px;font-weight:700;">${escapeHtml(storeName)}</td>
              </tr></table>
            </td>
          </tr>
          <tr>
            <td class="px" style="padding:32px 32px 8px;">
              <h1 style="margin:0 0 8px;font-size:24px;color:#111827;">${heading}</h1>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">${escapeHtml(STATUS_MESSAGES[order.status])}</p>
              <p style="margin:0;font-size:15px;color:#374151;">Статус: ${statusChange}</p>
            </td>
          </tr>
          <tr>
            <td class="px" style="padding:24px 32px 8px;">
              <h2 style="margin:0 0 4px;font-size:16px;color:#111827;">Замовлення № ${shortId}</h2>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                ${row('Гаджет', `<strong>${escapeHtml(order.productTitle)}</strong>`)}
                ${row('Кількість', `${order.quantity} шт.`)}
                ${row('Ціна за одиницю', escapeHtml(formatMoney(order.unitPrice, order.currency)))}
                ${row('ПДВ', escapeHtml(formatMoney(order.taxAmount, order.currency)))}
                ${row('Разом', `<strong style="font-size:16px;">${escapeHtml(formatMoney(order.total, order.currency))}</strong>`)}
                ${row('Дата покупки', escapeHtml(formatDate(order.createdAt)), true)}
              </table>
            </td>
          </tr>
          <tr>
            <td class="px" style="padding:16px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-left:4px solid ${WARRANTY_COLORS[warranty.state]};border-radius:8px;">
                <tr><td style="padding:16px 20px;">
                  <p style="margin:0 0 4px;font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:.04em;">Гарантія</p>
                  <p style="margin:0 0 8px;font-size:16px;font-weight:700;color:${WARRANTY_COLORS[warranty.state]};">${escapeHtml(WARRANTY_STATE_LABELS[warranty.state])}</p>
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${warrantyRows}
                  </table>
                </td></tr>
              </table>
            </td>
          </tr>
          <tr>
            <td class="px btn" align="center" style="padding:16px 32px 32px;">
              <a href="${escapeHtml(trackUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:14px 28px;border-radius:8px;">Відстежити замовлення</a>
            </td>
          </tr>
          <tr>
            <td class="px" style="background:#f9fafb;padding:20px 32px;font-size:12px;line-height:1.6;color:#9ca3af;">
              Лист надіслано автоматично, відповідати на нього не потрібно.<br>
              Для гарантійного звернення збережіть цей лист і номер замовлення.<br>
              &copy; ${new Date().getFullYear()} ${escapeHtml(storeName)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${storeName}: ${heading}`,
    STATUS_MESSAGES[order.status],
    '',
    `Замовлення № ${shortId}`,
    `Статус: ${ctx.previousStatus ? `${ORDER_STATUS_LABELS[ctx.previousStatus]} -> ` : ''}${statusLabel}`,
    `Гаджет: ${order.productTitle} x ${order.quantity}`,
    `Разом: ${formatMoney(order.total, order.currency)}`,
    `Гарантія: ${WARRANTY_STATE_LABELS[warranty.state]}, ${warranty.months} міс.` +
      (warranty.expiresAt ? `, до ${formatDate(warranty.expiresAt)}` : ''),
    '',
    `Відстежити: ${trackUrl}`,
  ].join('\n');

  return { subject, html, text };
}
