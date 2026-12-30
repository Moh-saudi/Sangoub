import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIRING_STEPS,
  JOB_ROLES,
  SERVICE_AREAS,
  WHATSAPP_NUMBER,
  buildCareersWhatsappUrl,
  buildJobApplicationPayload,
  normalizeEgyptianMobile,
  validateJobApplicationInput,
} from './careersApplication.ts';

const SERVER_ALLOWED_FIELDS = new Set([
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

test('defines all 7 balanced job roles, 9 service areas, and 3 hiring steps', () => {
  assert.equal(JOB_ROLES.length, 7);
  assert.equal(SERVICE_AREAS.length, 9);
  assert.equal(HIRING_STEPS.length, 3);
  for (const role of JOB_ROLES) {
    assert.ok(role.title.trim().length > 0);
    assert.ok(role.department.trim().length > 0);
    assert.ok(role.summary.trim().length > 0);
    assert.equal(role.responsibilities.length, 2);
  }
  assert.equal(JOB_ROLES.filter((r) => r.isCourier).length, 1);
});

test('normalizeEgyptianMobile normalizes valid formats and rejects invalid numbers', () => {
  assert.equal(normalizeEgyptianMobile('01012345678'), '01012345678');
  assert.equal(normalizeEgyptianMobile('01198765432'), '01198765432');
  assert.equal(normalizeEgyptianMobile('+201234567890'), '01234567890');
  assert.equal(normalizeEgyptianMobile('1512345678'), '01512345678');
  assert.equal(normalizeEgyptianMobile('01312345678'), null);
  assert.equal(normalizeEgyptianMobile('010123'), null);
  assert.equal(normalizeEgyptianMobile('abc'), null);
});

test('validateJobApplicationInput flags missing name, invalid phone, and empty areas', () => {
  assert.deepEqual(
    validateJobApplicationInput({
      applicantName: '  ',
      phone: '01012345678',
      preferredAreas: ['بدر'],
    }),
    { ok: false, field: 'applicantName', error: 'يرجى كتابة الاسم بالكامل.' }
  );

  const badPhone = validateJobApplicationInput({
    applicantName: 'أحمد علي',
    phone: '01912345678',
    preferredAreas: ['بدر'],
  });
  assert.equal(badPhone.ok, false);
  if (!badPhone.ok) assert.equal(badPhone.field, 'phone');

  const noArea = validateJobApplicationInput({
    applicantName: 'أحمد علي',
    phone: '01012345678',
    preferredAreas: [],
  });
  assert.equal(noArea.ok, false);
  if (!noArea.ok) assert.equal(noArea.field, 'preferredAreas');

  const ok = validateJobApplicationInput({
    applicantName: 'أحمد علي',
    phone: '01012345678',
    preferredAreas: ['بدر', 'زهرة العاصمة'],
  });
  assert.deepEqual(ok, {
    ok: true,
    normalizedPhone: '01012345678',
    areasLabel: 'بدر، زهرة العاصمة',
  });
});

test('buildJobApplicationPayload matches server ALLOWED_FIELDS for courier and non-courier roles', () => {
  const courier = JOB_ROLES.find((r) => r.id === 'courier')!;
  const accountant = JOB_ROLES.find((r) => r.id === 'accountant')!;

  const courierPayload = buildJobApplicationPayload({
    id: 'job-123456789012',
    role: courier,
    applicantName: 'محمد حسن',
    normalizedPhone: '01012345678',
    email: 'm@example.com',
    experienceYears: 'أقل من سنة',
    residenceArea: '',
    preferredAreas: ['بدر', 'الحي الحكومي'],
    areasLabel: 'بدر، الحي الحكومي',
    summary: 'جاهز للعمل',
    vehicleType: 'car',
    hasThermalBox: false,
  });

  for (const key of Object.keys(courierPayload)) {
    assert.ok(SERVER_ALLOWED_FIELDS.has(key), `Unexpected field: ${key}`);
  }
  assert.equal(courierPayload.vehicleType, 'car');
  assert.equal(courierPayload.hasThermalBox, false);
  assert.equal(courierPayload.residenceArea, 'بدر، الحي الحكومي');

  const accountantPayload = buildJobApplicationPayload({
    id: 'job-123456789013',
    role: accountant,
    applicantName: 'سارة إبراهيم',
    normalizedPhone: '01212345678',
    email: '',
    experienceYears: '1 - 3 سنوات',
    residenceArea: 'حدائق العاصمة',
    preferredAreas: ['حدائق العاصمة'],
    areasLabel: 'حدائق العاصمة',
    summary: '',
    cvFileName: 'cv.pdf',
    cvUrl: 'data:application/pdf;base64,AAA',
    vehicleType: 'car',
    hasThermalBox: true,
  });

  for (const key of Object.keys(accountantPayload)) {
    assert.ok(SERVER_ALLOWED_FIELDS.has(key), `Unexpected field: ${key}`);
  }
  assert.equal('vehicleType' in accountantPayload, false);
  assert.equal('hasThermalBox' in accountantPayload, false);
  assert.equal(accountantPayload.cvFileName, 'cv.pdf');
});

test('buildCareersWhatsappUrl encodes job details and courier options accurately', () => {
  const courier = JOB_ROLES.find((r) => r.id === 'courier')!;
  const url = buildCareersWhatsappUrl({
    id: 'job-123456789012',
    role: courier,
    applicantName: 'أحمد محمد',
    normalizedPhone: '01012345678',
    email: '',
    experienceYears: 'أقل من سنة',
    residenceArea: 'بدر',
    preferredAreas: ['بدر'],
    areasLabel: 'بدر',
    summary: 'متاح يوميًا',
    cvFileName: 'ahmed-cv.pdf',
    vehicleType: 'motorcycle',
    hasThermalBox: true,
  });

  assert.ok(url.startsWith(`https://wa.me/${WHATSAPP_NUMBER}?text=`));
  const decoded = decodeURIComponent(url.split('?text=')[1]);
  assert.ok(decoded.includes('job-123456789012'));
  assert.ok(decoded.includes('مندوب توصيل'));
  assert.ok(decoded.includes('موتوسيكل'));
  assert.ok(decoded.includes('نعم، متوفر معي صندوق'));
  assert.ok(decoded.includes('ahmed-cv.pdf'));
});
