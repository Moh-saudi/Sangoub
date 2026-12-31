import test from 'node:test';
import assert from 'node:assert/strict';
import { CEO_SIGNATURE, buildJobApplicationEmail } from './jobApplicationEmail.ts';

test('buildJobApplicationEmail renders logo, summary, careful review copy, and CEO signature', () => {
  const email = buildJobApplicationEmail({
    id: 'JOB-482913',
    applicantName: 'حسام عبدالناصر',
    jobTitle: 'علاقات تجار',
    department: 'الشراكات والتجار',
    preferredArea: 'زهرة العاصمة، الحي الحكومي',
    origin: 'https://sangoub.el7lm.com',
  });

  assert.ok(email.subject.includes('JOB-482913'));
  assert.ok(email.html.includes('https://sangoub.el7lm.com/brand/sangoub-logo-256x256.png'));
  assert.ok(email.html.includes('حسام عبدالناصر'));
  assert.ok(email.html.includes('علاقات تجار'));
  assert.ok(email.html.includes('زهرة العاصمة، الحي الحكومي'));
  assert.ok(email.html.includes('بدراسة طلبك بعناية'));
  assert.ok(email.html.includes(CEO_SIGNATURE.name));
  assert.ok(email.html.includes('المدير التنفيذي'));
  assert.ok(email.html.includes('01029613338'));
  assert.ok(email.html.includes('01094974002'));
  assert.equal(email.html.includes('href="tel:'), false);

  assert.ok(email.text.includes('JOB-482913'));
  assert.ok(email.text.includes('حسام عبدالناصر'));
  assert.ok(email.text.includes('بدراسة طلبك بعناية'));
  assert.ok(email.text.includes('محمد سعودي'));
  assert.ok(email.text.includes('المدير التنفيذي'));
});

test('buildJobApplicationEmail includes courier fields when provided and escapes HTML', () => {
  const email = buildJobApplicationEmail({
    id: 'JOB-901234',
    applicantName: '<script>alert(1)</script>',
    jobTitle: 'مندوب توصيل',
    department: 'التشغيل والتوصيل',
    preferredArea: 'بدر',
    vehicleType: 'motorcycle',
    hasThermalBox: true,
    origin: 'https://sangoub.el7lm.com',
  });

  assert.equal(email.html.includes('<script>alert(1)</script>'), false);
  assert.ok(email.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(email.html.includes('موتوسيكل'));
  assert.ok(email.html.includes('نعم، متوفر صندوق توصيل'));
  assert.ok(email.text.includes('موتوسيكل'));
  assert.ok(email.text.includes('نعم، متوفر صندوق توصيل'));
});
