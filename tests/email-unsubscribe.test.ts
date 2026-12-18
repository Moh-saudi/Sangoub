import assert from 'node:assert/strict';
import test from 'node:test';
import {
  handleUnsubscribe,
  unsubscribeHeaders,
  unsubscribeUrl,
  withoutUnsubscribed,
} from '../server/emailUnsubscribe.ts';
import { sendResendEmails } from '../server/resendEmail.ts';

const secret = 'unit-test-secret';
const origin = 'https://sangoub.el7lm.com';

test('a signed unsubscribe link records the address only after the button', async () => {
  const link = unsubscribeUrl(origin, ' Person@Example.com ', secret)!;
  assert.match(link, /^https:\/\/sangoub\.el7lm\.com\/api\/email\/unsubscribe\?e=person%40example\.com&t=[0-9a-f]{40}$/);
  const recorded: string[] = [];
  const deps = { secret, record: async (email: string) => { recorded.push(email); } };

  const view = await handleUnsubscribe(new Request(link), deps);
  assert.match(await view.text(), /<form method="post"/);
  assert.deepEqual(recorded, []);

  const done = await handleUnsubscribe(new Request(link, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), deps);
  assert.match(await done.text(), /تم إلغاء الاشتراك/);
  assert.deepEqual(recorded, ['person@example.com']);

  const forged = link.replace(/t=[0-9a-f]+/, 't=' + '0'.repeat(40));
  const refused = await handleUnsubscribe(new Request(forged, { method: 'POST' }), deps);
  assert.match(await refused.text(), /الرابط غير صالح/);
  const otherPerson = link.replace('person%40example.com', 'other%40example.com');
  await handleUnsubscribe(new Request(otherPerson, { method: 'POST' }), deps);
  assert.deepEqual(recorded, ['person@example.com']);

  assert.deepEqual(unsubscribeHeaders(link), {
    'List-Unsubscribe': `<${link}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });
  assert.equal(unsubscribeUrl(origin, 'a@b.com', null), null);
});

test('campaign recipients skip opted-out addresses and each gets a personal link', async () => {
  const kept = await withoutUnsubscribed(['a@x.com', 'b@x.com', 'c@x.com'], async () => ['B@x.com']);
  assert.deepEqual(kept, ['a@x.com', 'c@x.com']);

  const sentBodies: any[] = [];
  const result = await sendResendEmails({
    recipients: kept,
    subject: 'عرض',
    html: 'shared',
    text: 'shared',
    apiKey: 'unit-key',
    fetchImpl: (async (_url: string, init: any) => {
      sentBodies.push(JSON.parse(init.body));
      return Response.json({ data: [{ id: '1' }, { id: '2' }] });
    }) as any,
    personalize: (email) => ({ html: 'html-' + email, headers: { 'List-Unsubscribe': '<x-' + email + '>' } }),
  });
  assert.equal(result.sent, 2);
  assert.deepEqual(sentBodies[0].map((m: any) => m.html), ['html-a@x.com', 'html-c@x.com']);
  assert.equal(sentBodies[0][1].headers['List-Unsubscribe'], '<x-c@x.com>');
});
