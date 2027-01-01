import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { billWithout } from './missingItems.ts';

const id = (number: number) => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;
const ORDER = id(1), STORE = id(2), OTHER = id(3), ADMIN = id(4), CASHIER = id(5);
const snap = (storeId: string, subtotal: number, more = {}) => ({
  id: storeId, name: 'محل', subtotal, discount: 0, deliveryFee: 25, serviceFee: 8, taxRate: 0, taxTotal: 0,
  includedTax: 0, additionalTax: 0, pricesIncludeTax: true, taxRegistrationNumber: '', total: subtotal + 33, ...more,
});
const order = (more = {}) => ({
  subtotal: 200, discount: 0, delivery_fee: 25, tip: 5, additional_tax: 0, total_amount: 238, store_snapshots: [snap(STORE, 200)], ...more,
});

test('the total follows the items; delivery and tip stay', () => {
  const bill = billWithout(order(), STORE, 50, false);
  assert.deepEqual([bill.subtotal, bill.serviceFee, bill.total], [150, 6, 186]);
  assert.equal(bill.storeSnapshots[0].total, 181);
});

test('a percentage coupon follows the items and a fixed one stays', () => {
  const coupon = order({ discount: 20, total_amount: 218 });
  assert.equal(billWithout(coupon, STORE, 100, true).discount, 10);
  assert.equal(billWithout(coupon, STORE, 100, false).discount, 20);
  assert.equal(billWithout(coupon, STORE, 190, false).discount, 10);
});

test('the service fee never goes up and tax is worked out again', () => {
  const taxed = order({
    additional_tax: 28, total_amount: 260,
    store_snapshots: [snap(STORE, 200, { serviceFee: 2, taxRate: 14, pricesIncludeTax: false, taxRegistrationNumber: '123456789' })],
  });
  const bill = billWithout(taxed, STORE, 100, false);
  assert.deepEqual([bill.serviceFee, bill.additionalTax, bill.total], [2, 14, 146]);
});

test('another store keeps its items and the shares add up', () => {
  const two = order({ subtotal: 300, total_amount: 346, store_snapshots: [snap(STORE, 200), snap(OTHER, 100, { deliveryFee: 0 })] });
  const bill = billWithout(two, STORE, 50, false);
  assert.equal(bill.storeSnapshots[1].subtotal, 100);
  assert.equal(Math.round((bill.storeSnapshots.reduce((sum, item) => sum + item.total, 0) + 5) * 100), Math.round(bill.total * 100));
});

test('a saved bill that does not add up is left to a person', () => {
  assert.throws(() => billWithout(order({ total_amount: 500 }), STORE, 50, false), /مراجعة/);
});

const line = (key: string, name: string, price: number, notes = '') => ({
  id: key, quantity: 1, extraPrice: 0, selectedOptions: {}, notes, product: { id: id(9), name, price, storeId: STORE },
});

test('the items, the ticket, the bill and the answer change together or not at all', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create table roles (id int, name_en text, name_ar text);
    create table user_roles (user_id uuid, role_id int);
    create table orders (id uuid primary key, status text, subtotal numeric, discount numeric, tax_total numeric, included_tax numeric,
      additional_tax numeric, total_amount numeric, store_snapshots jsonb, payment_method text, payment_status text,
      payment_confirmed_at timestamptz, receipt_url text, updated_at timestamptz);
    create table order_items (id uuid primary key default gen_random_uuid(), order_id uuid, store_id uuid, product_name text, price numeric,
      extra_price numeric, quantity int, selected_options jsonb, notes text);
    create table order_fulfillments (order_id uuid, store_id uuid, status text, items jsonb, issue_open boolean, resolution text, updated_at timestamptz);
    create table audit_logs (actor_id uuid, action text, entity_type text, entity_id text, before_state jsonb, after_state jsonb, source text);
    insert into roles values (1,'Super Admin',null),(2,'Store Owner',null);
    insert into user_roles values ('${ADMIN}',1),('${CASHIER}',2);
    insert into orders values ('${ORDER}','received',200,0,0,0,0,238,'[]','cash','cash_on_delivery',null,null,now());
    insert into order_items(order_id,store_id,product_name,price,extra_price,quantity,selected_options,notes) values
      ('${ORDER}','${STORE}','أرز',50,0,1,'{}',null),('${ORDER}','${STORE}','أرز',50,0,1,'{}','من غير بصل'),('${ORDER}','${STORE}','فرخة',100,0,1,'{}',null);
  `);
  await db.query('insert into order_fulfillments values ($1,$2,$3,$4,true,null,now())',
    [ORDER, STORE, 'received', JSON.stringify([line('item-0', 'أرز', 50), line('item-1', 'أرز', 50, 'من غير بصل'), line('item-2', 'فرخة', 100)])]);
  await db.exec(readFileSync(new URL('../supabase/migrations/20270103090000_remove_missing_items.sql', import.meta.url), 'utf8'));
  const bill = billWithout(order(), STORE, 50, false);
  const run = (items = ['item-1'], { actor = ADMIN, expected = 238, next = bill as any } = {}) => db.query(
    'select public.remove_sangoub_missing_items($1,$2,$3,$4,$5,$6,$7)',
    [ORDER, STORE, actor, items, expected, JSON.stringify(next), 'اتحذف 1 أرز']);

  await assert.rejects(run(undefined, { actor: CASHIER }), /ADMIN_REQUIRED/);
  await assert.rejects(run(undefined, { expected: 200 }), /ORDER_CHANGED/);
  await assert.rejects(run(undefined, { next: { ...bill, subtotal: 120 } }), /INVALID_BILL/);
  await assert.rejects(run(undefined, { next: { ...bill, total: 900 } }), /INVALID_BILL/);
  await assert.rejects(run(['item-0', 'item-1', 'item-2']), /INVALID_ITEMS/);
  await assert.rejects(run(['item-1', 'nope']), /INVALID_ITEMS/);
  await db.exec(`update orders set payment_status = 'paid'`);
  await assert.rejects(run(), /ORDER_PAID/);
  await db.exec(`update orders set payment_status = 'cash_on_delivery', status = 'with_courier'`);
  await assert.rejects(run(), /ORDER_LEFT/);
  await db.exec(`update orders set status = 'received'`);
  // Every refusal left the order as it was.
  assert.equal((await db.query('select 1 from order_items')).rows.length, 3);

  await run();
  const saved: any = (await db.query('select subtotal, total_amount from orders')).rows[0];
  assert.deepEqual([Number(saved.subtotal), Number(saved.total_amount)], [150, 186]);
  // The line with the same note went, not its twin.
  assert.deepEqual((await db.query('select product_name, notes from order_items order by price')).rows,
    [{ product_name: 'أرز', notes: null }, { product_name: 'فرخة', notes: null }]);
  const ticket: any = (await db.query('select items, issue_open, resolution from order_fulfillments')).rows[0];
  assert.deepEqual([ticket.items.map((item: any) => item.id), ticket.issue_open, ticket.resolution], [['item-0', 'item-2'], false, 'اتحذف 1 أرز']);
  assert.equal((await db.query('select 1 from audit_logs')).rows.length, 1);
  await assert.rejects(run(), /ORDER_CHANGED/);
});
