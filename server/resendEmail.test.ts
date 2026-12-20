import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSangoubNotificationEmailHtml,
  normalizeValidEmail,
  sendResendEmails,
} from './resendEmail.ts';

test('normalizeValidEmail validates, normalizes, and rejects placeholder domains', () => {
  assert.equal(normalizeValidEmail('  User@Sangoub.com '), 'user@sangoub.com');
  assert.equal(normalizeValidEmail('bad-email'), null);
  assert.equal(normalizeValidEmail('phone010@sangoub.local'), null);
  assert.equal(normalizeValidEmail('none@none.invalid'), null);
  assert.equal(normalizeValidEmail('test@domain.example'), null);
  assert.equal(normalizeValidEmail(''), null);
});

test('buildSangoubNotificationEmailHtml escapes HTML and renders RTL branded card', () => {
  const html = buildSangoubNotificationEmailHtml({
    title: 'تحديث <script>alert(1)</script> سنجوب 1.0.9',
    body: 'السطر الأول\nالسطر الثاني & "عرض"',
    ctaLabel: 'تحديث الآن',
    ctaUrl: 'https://play.google.com/store/apps/details?id=com.el7lm.sangoub',
    imageUrl: 'https://sangoub.el7lm.com/banner.jpg',
    audienceLabel: 'الجميع',
    typeLabel: 'تحديث',
  });

  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /السطر الأول<br \/>السطر الثاني &amp; &quot;عرض&quot;/);
  assert.match(html, /https:\/\/sangoub\.el7lm\.com\/banner\.jpg/);
  assert.match(html, /https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.el7lm\.sangoub/);
  assert.match(html, /sangoub@el7lm\.com/);
  assert.match(html, /01029613338/);
  assert.match(html, /01094974002/);
  assert.doesNotMatch(html, /محمد سعودي/);
});

test('sendResendEmails returns unconfigured status cleanly when RESEND_API_KEY is missing', async () => {
  const prev = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  try {
    const res = await sendResendEmails({
      recipients: ['user@example.com', 'invalid@sangoub.local'],
      subject: 'تحديث التطبيق',
      html: '<p>مرحباً</p>',
      text: 'مرحباً',
      apiKey: '',
    });
    assert.equal(res.configured, false);
    assert.equal(res.attempted, 1);
    assert.equal(res.sent, 0);
    assert.equal(res.failed, 0);
    assert.ok(res.error && res.error.includes('RESEND_API_KEY'));
  } finally {
    if (prev !== undefined) process.env.RESEND_API_KEY = prev;
  }
});

test('sendResendEmails sends single email to /emails endpoint and batches >100 via /emails/batch with isolated recipients', async () => {
  const calls: Array<{ url: string; body: any }> = [];
  const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body });
    if (url.endsWith('/emails/batch')) {
      return new Response(
        JSON.stringify({ data: (body as any[]).map((_, idx) => ({ id: `batch-${idx}` })) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ id: 'single-1' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const single = await sendResendEmails({
    recipients: ['User@Gmail.com', 'user@gmail.com', 'bad@sangoub.local'],
    subject: 'رسالة فردية',
    html: '<p>test</p>',
    text: 'test',
    apiKey: 're_test_123',
    fetchImpl: mockFetch,
  });
  assert.equal(single.configured, true);
  assert.equal(single.attempted, 1);
  assert.equal(single.sent, 1);
  assert.deepEqual(single.ids, ['single-1']);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.deepEqual(calls[0].body.to, ['user@gmail.com']);

  const many = Array.from({ length: 105 }, (_, i) => `member${i}@gmail.com`);
  const batched = await sendResendEmails({
    recipients: many,
    subject: 'إعلان جماعي',
    html: '<p>batch</p>',
    text: 'batch',
    apiKey: 're_test_123',
    fetchImpl: mockFetch,
  });
  assert.equal(batched.attempted, 105);
  assert.equal(batched.sent, 105);
  assert.equal(batched.failed, 0);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url, 'https://api.resend.com/emails/batch');
  assert.equal(calls[1].body.length, 100);
  assert.equal(calls[2].body.length, 5);
  assert.deepEqual(calls[1].body[0].to, ['member0@gmail.com']);
  assert.deepEqual(calls[2].body[4].to, ['member104@gmail.com']);
});

test('sendResendEmails reports Resend HTTP error without throwing', async () => {
  const failingFetch: typeof fetch = (async () =>
    new Response(JSON.stringify({ message: 'Invalid API key' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  const res = await sendResendEmails({
    recipients: ['tester@gmail.com'],
    subject: 'تجربة',
    html: '<p>hi</p>',
    text: 'hi',
    apiKey: 're_bad',
    fetchImpl: failingFetch,
  });
  assert.equal(res.configured, true);
  assert.equal(res.sent, 0);
  assert.equal(res.failed, 1);
  assert.equal(res.error, 'Invalid API key');
});
