import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTelUrl,
  buildWhatsAppUrl,
  computeCallCenterKpis,
  DEFAULT_CALL_CENTER_TEMPLATES,
  distributeOrdersRoundRobin,
  formatCleanOrderAddress,
  normalizeEgyptPhoneForWhatsApp,
  renderCallTemplate,
  type CallInteraction,
  type OrderCallTask,
} from '../src/utils/callCenter.ts';

test('normalizeEgyptPhoneForWhatsApp handles Arabic-Indic digits, spaces, and 01x / +20 formats', () => {
  assert.equal(normalizeEgyptPhoneForWhatsApp('01017799580'), '201017799580');
  assert.equal(normalizeEgyptPhoneForWhatsApp('٠١٠١٧٧٩٩٥٨٠'), '201017799580');
  assert.equal(normalizeEgyptPhoneForWhatsApp('+20 101-779-9580'), '201017799580');
  assert.equal(normalizeEgyptPhoneForWhatsApp('00201017799580'), '201017799580');
  assert.equal(normalizeEgyptPhoneForWhatsApp(''), '');
});

test('buildWhatsAppUrl and buildTelUrl construct valid action links with encoded templates', () => {
  const rendered = renderCallTemplate(DEFAULT_CALL_CENTER_TEMPLATES[0].body, {
    customerName: 'أحمد علي',
    orderNumber: 'SG-1024',
    amount: '185 ج.م',
    address: 'الحي الحكومي - وزارة المالية',
    storeName: 'كشري أبو طارق',
    courierName: 'كابتن كريم',
    paymentMethod: 'إنستاباي',
  });
  assert.ok(rendered.includes('أحمد علي'));
  assert.ok(rendered.includes('SG-1024'));
  assert.ok(rendered.includes('185 ج.م'));
  assert.ok(rendered.includes('الحي الحكومي - وزارة المالية'));
  assert.ok(rendered.includes('إنستاباي'));

  const wa = buildWhatsAppUrl('٠١٠١٢٣٤٥٦٧٨', rendered);
  assert.ok(wa.startsWith('https://wa.me/201012345678?text='));
  assert.equal(buildTelUrl('٠١٠١-٢٣٤-٥٦٧٨'), 'tel:01012345678');

  for (const tpl of DEFAULT_CALL_CENTER_TEMPLATES) {
    assert.ok(tpl.body.includes('سنجوب لتكنولوجيا التوصيل'), `missing brand phrase in ${tpl.key}`);
  }
  assert.equal(
    formatCleanOrderAddress({
      address: 'وزارة الصحة والسكان، ميدان 4',
      floor: 'غير محدد',
      room: 'غير محدد',
    }),
    'وزارة الصحة والسكان، ميدان 4'
  );
  assert.equal(
    formatCleanOrderAddress({
      address: 'الحي الحكومي',
      building: 'B2',
      floor: '3',
      room: '14',
    }),
    'الحي الحكومي - مبنى B2 - دور 3 - غرفة/شقة 14'
  );
});

test('distributeOrdersRoundRobin balances orders fairly by lowest current agent load', () => {
  const assignments = distributeOrdersRoundRobin(
    ['o1', 'o2', 'o3', 'o4', 'o5', 'o1'],
    [
      { id: 'a1', name: 'سارة', currentLoad: 3 },
      { id: 'a2', name: 'محمد', currentLoad: 0 },
      { id: 'a3', name: 'نور', currentLoad: 1 },
    ]
  );

  assert.equal(assignments.length, 5);
  assert.deepEqual(
    assignments.map((x) => `${x.orderId}->${x.agentId}`),
    ['o1->a2', 'o2->a2', 'o3->a3', 'o4->a2', 'o5->a3']
  );
});

test('computeCallCenterKpis accurately calculates queues, escalations, average ratings, and agent stats', () => {
  const orders = [
    { id: '1', orderStatus: 'preparing', paymentMethod: 'instapay', paymentStatus: 'pending' },
    { id: '2', orderStatus: 'received', paymentMethod: 'cash', paymentStatus: 'cash_on_delivery' },
    { id: '3', orderStatus: 'delivered', paymentMethod: 'cash', paymentStatus: 'paid' },
    { id: '4', orderStatus: 'delivered', paymentMethod: 'instapay', paymentStatus: 'paid' },
  ];

  const tasks = new Map<string, OrderCallTask>([
    [
      '1',
      {
        orderId: '1',
        assignedAgentId: 'agent-1',
        assignedAgentName: 'سارة',
        confirmStatus: 'confirmed',
        addressVerified: true,
        itemsVerified: true,
        amountVerified: true,
        paymentVerified: false,
        confirmAttempts: 1,
        confirmedBy: 'agent-1',
        confirmedByName: 'سارة',
        followupStatus: 'pending',
        needsEscalation: false,
        escalationResolved: false,
        followupAttempts: 0,
      },
    ],
    [
      '3',
      {
        orderId: '3',
        assignedAgentId: 'agent-2',
        assignedAgentName: 'أحمد',
        confirmStatus: 'confirmed',
        addressVerified: true,
        itemsVerified: true,
        amountVerified: true,
        paymentVerified: true,
        confirmAttempts: 1,
        confirmedBy: 'agent-2',
        confirmedByName: 'أحمد',
        followupStatus: 'completed',
        serviceRating: 5,
        courierRating: 4,
        orderRating: 5,
        needsEscalation: true,
        escalationResolved: false,
        followupAttempts: 1,
        followupBy: 'agent-2',
        followupByName: 'أحمد',
      },
    ],
  ]);

  const interactions: CallInteraction[] = [
    {
      id: 'int-1',
      orderId: '1',
      agentId: 'agent-1',
      agentName: 'سارة',
      targetType: 'customer',
      channel: 'phone_call',
      stage: 'confirmation',
      outcome: 'answered',
      createdAt: '2026-12-17T08:00:00.000Z',
    },
    {
      id: 'int-2',
      orderId: '3',
      agentId: 'agent-2',
      agentName: 'أحمد',
      targetType: 'courier',
      channel: 'whatsapp',
      stage: 'operations',
      outcome: 'whatsapp_sent',
      createdAt: '2026-12-17T08:30:00.000Z',
    },
  ];

  const kpis = computeCallCenterKpis(orders, tasks, interactions);
  assert.equal(kpis.pendingConfirmations, 1); // order 2
  assert.equal(kpis.pendingTransferReviews, 1); // order 1
  assert.equal(kpis.confirmedCount, 2); // orders 1 & 3
  assert.equal(kpis.pendingFollowups, 1); // order 4 delivered without followup task
  assert.equal(kpis.completedFollowups, 1); // order 3
  assert.equal(kpis.openEscalations, 1); // order 3
  assert.equal(kpis.avgServiceRating, 5);
  assert.equal(kpis.avgCourierRating, 4);
  assert.equal(kpis.avgOrderRating, 5);
  assert.equal(kpis.totalInteractions, 2);
  assert.equal(kpis.agentStats.length, 2);
});
