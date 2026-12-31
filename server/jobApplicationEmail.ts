import { escapeHtml } from './resendEmail.ts';

export const CEO_SIGNATURE = {
  name: 'محمد سعودي',
  role: 'المدير التنفيذي — تطبيق سنجوب لتكنولوجيا التوصيل الذكي',
} as const;

const EMAIL_FONT = "'Cairo','Segoe UI',Tahoma,Arial,sans-serif";

function vehicleArabicLabel(vehicleType?: string): string {
  if (vehicleType === 'car') return 'سيارة';
  if (vehicleType === 'bicycle') return 'عجلة (دراجة)';
  return 'موتوسيكل';
}

export interface JobApplicationEmailParams {
  id: string;
  applicantName: string;
  jobTitle: string;
  department: string;
  preferredArea: string;
  vehicleType?: string;
  hasThermalBox?: boolean;
  origin?: string;
}

export function buildJobApplicationEmail(params: JobApplicationEmailParams): {
  subject: string;
  html: string;
  text: string;
} {
  const origin = (params.origin || process.env.APP_URL || 'https://sangoub.el7lm.com').replace(
    /\/+$/,
    ''
  );
  const logoUrl = `${origin}/brand/sangoub-logo-256x256.png`;
  const subject = `تم استلام طلب التوظيف (${params.id}) — سنجوب`;

  const safeId = escapeHtml(params.id);
  const safeName = escapeHtml(params.applicantName);
  const safeRole = escapeHtml(params.jobTitle);
  const safeDept = escapeHtml(params.department || 'التشغيل الميداني');
  const safeAreas = escapeHtml(params.preferredArea);

  const summaryRows: Array<{ label: string; valueHtml: string; textValue: string }> = [
    {
      label: 'رقم الطلب',
      valueHtml: `<bdi dir="ltr" style="font-weight:bold;color:#FF5900;font-family:monospace;">${safeId}</bdi>`,
      textValue: params.id,
    },
    {
      label: 'الوظيفة المتقدّم لها',
      valueHtml: `${safeRole} (${safeDept})`,
      textValue: `${params.jobTitle} (${params.department || 'التشغيل الميداني'})`,
    },
    {
      label: 'مناطق العمل المختارة',
      valueHtml: safeAreas,
      textValue: params.preferredArea,
    },
  ];

  if (params.vehicleType) {
    const vLabel = vehicleArabicLabel(params.vehicleType);
    summaryRows.push({
      label: 'وسيلة التوصيل',
      valueHtml: escapeHtml(vLabel),
      textValue: vLabel,
    });
  }

  if (typeof params.hasThermalBox === 'boolean') {
    const boxLabel = params.hasThermalBox ? 'نعم، متوفر صندوق توصيل' : 'لا، بدون صندوق';
    summaryRows.push({
      label: 'صندوق التوصيل',
      valueHtml: escapeHtml(boxLabel),
      textValue: boxLabel,
    });
  }

  const rowsHtml = summaryRows
    .map(
      (row, idx) => `<tr>
<td style="font-family:${EMAIL_FONT};font-size:13px;line-height:1.7;color:#64748B;padding:9px 0 9px 12px;text-align:right;vertical-align:top;white-space:nowrap;${
        idx > 0 ? 'border-top:1px solid #E2E8F0;' : ''
      }">${escapeHtml(row.label)}</td>
<td style="font-family:${EMAIL_FONT};font-size:13px;line-height:1.7;color:#0F172A;font-weight:bold;padding:9px 0;text-align:right;${
        idx > 0 ? 'border-top:1px solid #E2E8F0;' : ''
      }">${row.valueHtml}</td>
</tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F3F4F6;direction:rtl;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">تم استلام طلب توظيفك رقم ${safeId} بنجاح وسيتم دراسته بعناية من قِبل فريق سنجوب.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F3F4F6;">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#FFFFFF;border-radius:24px;border:1px solid #E2E8F0;">
<tr><td align="center" style="padding:28px 28px 14px 28px;">
<img src="${escapeHtml(logoUrl)}" width="84" height="84" alt="شعار تطبيق سنجوب" style="display:block;width:84px;height:84px;border:0;border-radius:20px;">
<p style="margin:10px 0 0 0;font-family:${EMAIL_FONT};font-size:13px;font-weight:bold;color:#FF5900;">سنجوب لتكنولوجيا التوصيل الذكي</p>
</td></tr>
<tr><td style="padding:8px 32px 0 32px;text-align:right;">
<h1 style="margin:0;font-family:${EMAIL_FONT};font-size:20px;line-height:1.5;font-weight:bold;color:#0F172A;">أهلاً ${safeName}، تم استلام طلبك بنجاح</h1>
<p style="margin:14px 0 0 0;font-family:${EMAIL_FONT};font-size:14px;line-height:1.9;color:#334155;">نشكرك جزيل الشكر على اهتمامك بالانضمام إلى أسرة سنجوب لتكنولوجيا التوصيل الذكي. يسعدنا إبلاغك بأن طلب التوظيف الخاص بك قد وصل إلينا بنجاح وتم تسجيله في نظام التوظيف الرسمي.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:20px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:14px;">
<tr><td style="padding:6px 18px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
${rowsHtml}
</table>
</td></tr>
</table>
<p style="margin:20px 0 0 0;font-family:${EMAIL_FONT};font-size:14px;line-height:1.9;color:#334155;">سيقوم فريق التوظيف وإدارة العمليات بدراسة طلبك بعناية فائقة ومراجعة خبراتك ومناطق العمل المناسبة لك، وسنتواصل معك رسميًا عبر البريد الإلكتروني أو الهاتف والواتساب فور ترشيحك للخطوة التالية.</p>
<p style="margin:12px 0 0 0;font-family:${EMAIL_FONT};font-size:14px;line-height:1.9;color:#334155;">نقدّر وقتك وثقتك في سنجوب، ونتمنى لك كل التوفيق.</p>
</td></tr>
<tr><td style="padding:26px 32px 0 32px;text-align:right;">
<div style="height:1px;background-color:#E2E8F0;line-height:1px;font-size:1px;margin-bottom:18px;">&nbsp;</div>
<p style="margin:0;font-family:${EMAIL_FONT};font-size:13px;line-height:1.7;color:#64748B;">مع خالص التقدير والاحترام،</p>
<p style="margin:4px 0 0 0;font-family:${EMAIL_FONT};font-size:16px;line-height:1.5;font-weight:bold;color:#0F172A;">${escapeHtml(CEO_SIGNATURE.name)}</p>
<p style="margin:2px 0 0 0;font-family:${EMAIL_FONT};font-size:13px;line-height:1.6;color:#64748B;">${escapeHtml(CEO_SIGNATURE.role)}</p>
</td></tr>
<tr><td align="center" style="padding:22px 28px 24px 28px;">
<div style="height:1px;background-color:#F1F5F9;line-height:1px;font-size:1px;margin-bottom:14px;">&nbsp;</div>
<p style="margin:0;font-family:${EMAIL_FONT};font-size:12px;line-height:1.7;color:#64748B;" dir="ltr"><a href="mailto:sangoub@el7lm.com" style="color:#64748B;text-decoration:none;">sangoub@el7lm.com</a> · <a href="tel:+201029613338" style="color:#64748B;text-decoration:none;">01029613338</a> · <a href="tel:+201094974002" style="color:#64748B;text-decoration:none;">01094974002</a></p>
<p style="margin:4px 0 0 0;font-family:${EMAIL_FONT};font-size:12px;line-height:1.7;color:#94A3B8;"><a href="${escapeHtml(origin)}" style="color:#FF5900;font-weight:bold;text-decoration:none;">sangoub.el7lm.com</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const textSummary = summaryRows.map((row) => `- ${row.label}: ${row.textValue}`).join('\n');
  const text = [
    `أهلاً ${params.applicantName}، تم استلام طلبك بنجاح`,
    '',
    'نشكرك جزيل الشكر على اهتمامك بالانضمام إلى أسرة سنجوب لتكنولوجيا التوصيل الذكي. يسعدنا إبلاغك بأن طلب التوظيف الخاص بك قد وصل إلينا بنجاح وتم تسجيله في نظام التوظيف الرسمي.',
    '',
    textSummary,
    '',
    'سيقوم فريق التوظيف وإدارة العمليات بدراسة طلبك بعناية فائقة ومراجعة خبراتك ومناطق العمل المناسبة لك، وسنتواصل معك رسميًا عبر البريد الإلكتروني أو الهاتف والواتساب فور ترشيحك للخطوة التالية.',
    '',
    'نقدّر وقتك وثقتك في سنجوب، ونتمنى لك كل التوفيق.',
    '',
    'مع خالص التقدير والاحترام،',
    CEO_SIGNATURE.name,
    CEO_SIGNATURE.role,
    '',
    'sangoub@el7lm.com | 01029613338 / 01094974002',
    origin,
  ].join('\n');

  return { subject, html, text };
}
