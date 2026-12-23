import { escapeHtml, emailParagraph, renderSangoubEmail, SANGOUB_SIGNATURE } from './resendEmail.ts';

const FONT = "'Cairo','Segoe UI',Tahoma,Arial,sans-serif";

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'الدفع عند الاستلام',
  geidea: 'بطاقة بنكية',
  card: 'بطاقة بنكية',
  instapay: 'إنستاباي',
  vodafone_cash: 'فودافون كاش',
  wallet: 'رصيد المحفظة',
};

export type InvoiceOrder = {
  order_number?: string | null;
  id: string;
  created_at?: string | null;
  restaurant_name?: string | null;
  customer_name?: string | null;
  delivery_address?: string | null;
  payment_method?: string | null;
  subtotal?: number | string | null;
  delivery_fee?: number | string | null;
  discount?: number | string | null;
  coupon_code?: string | null;
  tip?: number | string | null;
  additional_tax?: number | string | null;
  total_amount?: number | string | null;
};

export type InvoiceItem = {
  product_name?: string | null;
  price?: number | string | null;
  extra_price?: number | string | null;
  original_price?: number | string | null;
  quantity?: number | string | null;
};

/** What the customer saved on items bought on offer (price before offer minus price paid). */
export function invoiceOfferSavings(items: InvoiceItem[]) {
  const saved = items.reduce((sum, item) => {
    const before = num(item.original_price);
    const paid = num(item.price);
    return before > paid ? sum + (before - paid) * Math.max(1, Math.round(num(item.quantity))) : sum;
  }, 0);
  return Math.round(saved * 100) / 100;
}

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const money = (value: number) => `${value.toFixed(2)} ج.م`;

export function invoiceDate(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(date);
}

/** Totals as the customer paid them. The service fee is what the total holds beyond the listed parts. */
export function invoiceLines(order: InvoiceOrder) {
  const subtotal = num(order.subtotal);
  const delivery = num(order.delivery_fee);
  const discount = num(order.discount);
  const tip = num(order.tip);
  const tax = num(order.additional_tax);
  const total = num(order.total_amount);
  const service = Math.round((total - (subtotal + delivery - discount + tip + tax)) * 100) / 100;
  const lines: Array<[string, number]> = [['قيمة المنتجات', subtotal], ['التوصيل', delivery]];
  if (service > 0.009) lines.push(['رسوم الخدمة', service]);
  if (tax > 0.009) lines.push(['ضريبة إضافية', tax]);
  if (tip > 0.009) lines.push(['إكرامية المندوب', tip]);
  const coupon = String(order.coupon_code || '').trim();
  if (discount > 0.009) lines.push([coupon ? `خصم الكوبون ${coupon}` : 'الخصم', -discount]);
  return { lines, total };
}

export function buildInvoiceEmail(order: InvoiceOrder, items: InvoiceItem[], origin: string) {
  const number = order.order_number || order.id.slice(0, 8).toUpperCase();
  const date = invoiceDate(order.created_at);
  const payment = PAYMENT_LABELS[order.payment_method || ''] || 'غير محدد';
  const { lines, total } = invoiceLines(order);
  const savings = invoiceOfferSavings(items);
  const cell = `font-family:${FONT};font-size:14px;line-height:1.6;color:#374151;padding:10px 0;border-bottom:1px solid #F3F4F6;`;

  const itemRows = items.map((item) => {
    const quantity = Math.max(1, Math.round(num(item.quantity)));
    const lineTotal = (num(item.price) + num(item.extra_price)) * quantity;
    return `<tr>
<td style="${cell}text-align:right;">${escapeHtml(item.product_name || 'صنف')}<span style="color:#9CA3AF;"> × ${quantity}</span></td>
<td style="${cell}text-align:left;white-space:nowrap;direction:ltr;">${money(lineTotal)}</td>
</tr>`;
  }).join('');

  const totalRows = lines.map(([label, value]) => `<tr>
<td style="font-family:${FONT};font-size:13px;line-height:1.6;color:#6B7280;padding:4px 0;text-align:right;">${escapeHtml(label)}</td>
<td style="font-family:${FONT};font-size:13px;line-height:1.6;color:#374151;padding:4px 0;text-align:left;white-space:nowrap;direction:ltr;">${money(value)}</td>
</tr>`).join('');

  const facts: Array<[string, string]> = [
    ['رقم الطلب', number],
    ['التاريخ', date],
    ['المتجر', order.restaurant_name || 'سنجوب'],
    ['طريقة الدفع', payment],
  ];
  if (order.delivery_address) facts.push(['عنوان التوصيل', order.delivery_address]);
  const factRows = facts.map(([label, value]) => `<tr>
<td style="font-family:${FONT};font-size:13px;line-height:1.7;color:#6B7280;padding:3px 0 3px 12px;text-align:right;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>
<td style="font-family:${FONT};font-size:13px;line-height:1.7;color:#111827;padding:3px 0;text-align:right;">${label === 'رقم الطلب' ? `<bdi dir="ltr">${escapeHtml(value)}</bdi>` : escapeHtml(value)}</td>
</tr>`).join('');

  const greeting = order.customer_name ? `أهلاً ${order.customer_name}، شكراً لطلبك من سنجوب. هذه فاتورة طلبك.` : 'شكراً لطلبك من سنجوب. هذه فاتورة طلبك.';
  const bodyHtml = `${emailParagraph(greeting)}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px;">${factRows}</table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px;border-top:1px solid #E5E7EB;">${itemRows}</table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:10px;">${totalRows}
<tr>
<td style="font-family:${FONT};font-size:16px;font-weight:bold;color:#111827;padding:12px 0 0;text-align:right;border-top:2px solid #111827;">الإجمالي</td>
<td style="font-family:${FONT};font-size:18px;font-weight:bold;color:#FF5900;padding:12px 0 0;text-align:left;white-space:nowrap;direction:ltr;border-top:2px solid #111827;">${money(total)}</td>
</tr></table>${savings > 0 ? emailParagraph(`وفّرت من العروض في هذا الطلب ${money(savings)}.`) : ''}`;

  const html = renderSangoubEmail({
    origin,
    title: `فاتورة طلبك ${number}`,
    preheader: `إجمالي طلبك ${money(total)}`,
    mascot: 'celebrate',
    label: 'فاتورة',
    bodyHtml,
    ctaLabel: 'تتبع طلباتك',
    ctaUrl: `${origin.replace(/\/+$/, '')}/orders`,
  });
  const text = [
    `فاتورة طلبك ${number}`,
    greeting,
    ...facts.map(([label, value]) => `${label}: ${value}`),
    '',
    ...items.map((item) => {
      const quantity = Math.max(1, Math.round(num(item.quantity)));
      return `${item.product_name || 'صنف'} × ${quantity}: ${money((num(item.price) + num(item.extra_price)) * quantity)}`;
    }),
    '',
    ...lines.map(([label, value]) => `${label}: ${money(value)}`),
    `الإجمالي: ${money(total)}`,
    ...(savings > 0 ? [`وفّرت من العروض: ${money(savings)}`] : []),
    '',
    'مع خالص التحية،',
    SANGOUB_SIGNATURE.name,
    SANGOUB_SIGNATURE.role,
  ].join('\n');
  return { subject: `فاتورة طلبك من سنجوب ${number}`, html, text };
}

export function buildWelcomeEmail(name: string | null | undefined, origin: string) {
  const first = (name || '').trim().split(/\s+/)[0] || '';
  const hello = first ? `أهلاً ${first}،` : 'أهلاً بك،';
  const body = `${hello}\nسعداء بانضمامك إلى سنجوب. نوصّل لك طلباتك من مطاعم ومتاجر وصيدليات العاصمة الإدارية إلى باب بيتك أو مكتبك.\nاختر متجرك، وأضف طلبك، وتابع المندوب لحظة بلحظة حتى يصلك.`;
  const html = renderSangoubEmail({
    origin,
    title: 'أهلاً بك في سنجوب',
    preheader: 'سعداء بانضمامك. اطلب الآن ونوصّل لك حتى بابك.',
    mascot: 'welcome',
    bodyHtml: emailParagraph(body),
    ctaLabel: 'ابدأ أول طلب',
    ctaUrl: origin,
  });
  const text = `أهلاً بك في سنجوب\n\n${body}\n\nابدأ أول طلب: ${origin}\n\nمع خالص التحية،\n${SANGOUB_SIGNATURE.name}\n${SANGOUB_SIGNATURE.role}`;
  return { subject: 'أهلاً بك في سنجوب', html, text };
}
