import { createHash } from 'node:crypto';
import { requireSameOriginJson } from '../publicRequest.ts';
import { AdminError, adminError } from '../adminRequest.ts';
import { supabaseAdminClient } from '../supabaseAdmin.ts';
import { getResendFromAddress, normalizeValidEmail, sendResendEmails } from '../resendEmail.ts';
import { buildJobApplicationEmail } from '../jobApplicationEmail.ts';

const ALLOWED_FIELDS = new Set([
  'id',
  'jobTitle',
  'department',
  'applicantName',
  'phone',
  'email',
  'experienceYears',
  'residenceArea',
  'preferredArea',
  'preferredAreas',
  'vehicleType',
  'hasThermalBox',
  'cvFileName',
  'cvUrl',
  'summary',
]);

const ALLOWED_VEHICLES = new Set(['motorcycle', 'car', 'bicycle']);
const JOB_ID_RE = /^(?:JOB-[0-9]{5,8}|job-(?:[0-9]{10,16}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))$/i;

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    requireSameOriginJson(req);
    const input = req.body;
    if (
      !input ||
      typeof input !== 'object' ||
      Object.keys(input).some((k) => !ALLOWED_FIELDS.has(k)) ||
      typeof input.id !== 'string' ||
      !JOB_ID_RE.test(input.id)
    ) {
      throw new AdminError(400, 'بيانات طلب التوظيف غير صالحة.');
    }

    const jobTitle = String(input.jobTitle || '').trim().slice(0, 100);
    const department = String(input.department || '').trim().slice(0, 100);
    const applicantName = String(input.applicantName || '').trim().slice(0, 120);
    const rawPhone = String(input.phone || '').trim();
    const email = normalizeValidEmail(input.email);
    if (!email) {
      throw new AdminError(400, 'يرجى إدخال بريد إلكتروني صحيح للتواصل الرسمي.');
    }
    const experienceYears = String(input.experienceYears || 'بدون خبرة').trim().slice(0, 60);
    const preferredAreasRaw = Array.isArray(input.preferredAreas)
      ? input.preferredAreas.map((a: unknown) => String(a || '').trim()).filter(Boolean).slice(0, 15)
      : [];
    const preferredArea = String(input.preferredArea || preferredAreasRaw.join('، ') || input.residenceArea || '').trim().slice(0, 400);
    const preferredAreas = preferredAreasRaw.length > 0 ? preferredAreasRaw : (preferredArea ? [preferredArea] : []);
    const residenceArea = String(input.residenceArea || preferredArea).trim().slice(0, 160);
    const cvFileName = String(input.cvFileName || '').trim().slice(0, 180);
    const cvUrl = typeof input.cvUrl === 'string' && input.cvUrl.length <= 2_200_000 ? input.cvUrl : '';
    const summary = String(input.summary || '').trim().slice(0, 1000);

    if (!jobTitle || !applicantName || !preferredArea) {
      throw new AdminError(400, 'يرجى استكمال الاسم والوظيفة والمنطقة المطلوبة.');
    }

    const phoneMatch = /^(?:\+20|0)?(1[0125][0-9]{8})$/.exec(rawPhone);
    if (!phoneMatch) {
      throw new AdminError(400, 'رقم الهاتف غير صالح (يجب أن يكون رقم موبايل مصري صحيح).');
    }
    const normalizedPhone = '0' + phoneMatch[1];

    const isCourier = jobTitle.includes('مندوب');
    let vehicleType: string | undefined;
    let hasThermalBox: boolean | undefined;
    if (isCourier) {
      const vt = String(input.vehicleType || '').trim();
      if (!ALLOWED_VEHICLES.has(vt)) {
        throw new AdminError(400, 'يرجى تحديد نوع وسيلة التوصيل (موتوسيكل أو سيارة أو عجلة).');
      }
      if (typeof input.hasThermalBox !== 'boolean') {
        throw new AdminError(400, 'يرجى تحديد هل يتوفر صندوق توصيل أم لا.');
      }
      vehicleType = vt;
      hasThermalBox = input.hasThermalBox;
    }

    const nowIso = new Date().toISOString();
    const payload: Record<string, any> = {
      id: input.id,
      jobTitle,
      department: department || 'التشغيل الميداني',
      applicantName,
      phone: normalizedPhone,
      email,
      experienceYears,
      residenceArea,
      preferredArea,
      preferredAreas,
      summary,
      ...(cvFileName ? { cvFileName } : {}),
      ...(cvUrl ? { cvUrl } : {}),
      ...(vehicleType ? { vehicleType } : {}),
      ...(typeof hasThermalBox === 'boolean' ? { hasThermalBox } : {}),
    };

    let { error } = await supabaseAdminClient()
      .from('job_applications')
      .insert({
        id: input.id,
        payload,
        status: 'pending',
        created_at: nowIso,
      });

    if (error && (error.code === '42703' || error.code === 'PGRST204' || String(error.message || '').includes('column'))) {
      const retry = await supabaseAdminClient()
        .from('job_applications')
        .insert({
          id: input.id,
          payload,
          status: 'pending',
        });
      error = retry.error;
    }

    if (error) {
      if (error.code === '23505') {
        return res.status(200).json({ ok: true, id: input.id, emailSent: false });
      }
      throw new AdminError(503, error.message || 'تعذر حفظ طلب التوظيف في قاعدة البيانات.');
    }

    let emailSent = false;
    let emailId: string | null = null;
    let emailError: string | null = null;
    try {
      const apiKey = String(req.env?.RESEND_API_KEY || process.env.RESEND_API_KEY || '').trim();
      const from = getResendFromAddress(
        String(req.env?.RESEND_FROM_EMAIL || process.env.RESEND_FROM_EMAIL || '')
      );
      const origin = String(
        req.env?.APP_URL || process.env.APP_URL || 'https://sangoub.el7lm.com'
      ).replace(/\/+$/, '');

      const confirmation = buildJobApplicationEmail({
        id: input.id,
        applicantName,
        jobTitle,
        department: department || 'التشغيل الميداني',
        preferredArea,
        vehicleType,
        hasThermalBox,
        origin,
      });
      const mailResult = await sendResendEmails({
        recipients: [email],
        subject: confirmation.subject,
        html: confirmation.html,
        text: confirmation.text,
        from,
        apiKey,
      });
      emailSent = mailResult.sent > 0;
      emailId = mailResult.ids[0] || null;
      emailError = emailSent ? null : mailResult.error || 'تعذر إرسال البريد التأكيدي.';
      if (!emailSent) {
        console.error('Job application confirmation email failed:', emailError);
      }
    } catch (err) {
      emailSent = false;
      emailError = err instanceof Error ? err.message : 'تعذر إرسال البريد التأكيدي.';
      console.error('Job application confirmation email failed:', emailError);
    }

    try {
      await supabaseAdminClient()
        .from('job_applications')
        .update({
          payload: {
            ...payload,
            confirmationEmailSent: emailSent,
            confirmationEmailId: emailId,
            confirmationEmailError: emailError,
          },
        })
        .eq('id', input.id);
    } catch {
      // Best-effort status audit; never fail a saved application.
    }

    return res.status(200).json({
      ok: true,
      id: input.id,
      emailSent,
      ...(emailSent ? {} : { emailError }),
    });
  } catch (error) {
    return adminError(res, error);
  }
}
