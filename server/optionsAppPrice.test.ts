import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { buildOrder } from './orderBuilder.ts';
import { storeShare } from './settlements.ts';
import { withPrivateTerms } from '../src/utils/privateTerms.ts';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const STORE = id(1), MERCHANT = id(3), ADMIN = id(4), P1 = id(11), OWN = id(12), P2 = id(13);
const sql = (name: string) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');

const SIZES = { id: 's', title: 'الحجم', required: true, selectionType: 'single', groupType: 'size', options: [
  { name: 'وسط', price: 0, priceValue: 175, pricingMode: 'override', isDefault: true, skuSuffix: 'MD' },
  { name: 'كبير', price: 30, priceValue: 205, pricingMode: 'override' }] };
const STYLE = { id: 't', title: 'النوع', type: 'radio', options: [{ name: 'عادي', price: 0 }, { name: 'سبايسي', price: 7.5 }] };
const ADDONS = { id: 'a', title: 'إضافات', isAddonGroup: true, selectionType: 'multiple', options: [
  { name: 'كاتشب', price: 3, priceValue: 3, pricingMode: 'delta' }, { name: 'جبنة + مشروم', price: 12, priceValue: 12 }, { name: 'مايونيز', price: 3.35 }] };
const MENU = [SIZES, STYLE, ADDONS];
const marked = (rate: number) => MENU.map(group => ({ ...group, options: group.options.map((option: any) => ({ ...option,
  price: Math.round(option.price * (100 + rate)) / 100,
  ...(option.priceValue === undefined ? {} : { priceValue: Math.round(option.priceValue * (100 + rate)) / 100 }) })) }));

async function database() {
  const db = new PGlite();
  const q = (value: unknown) => `'${JSON.stringify(value)}'::jsonb`;
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema sangoub_private;
    grant usage on schema public, auth, sangoub_private to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table public.stores (id uuid primary key, owner_id uuid, name text, commission_rate numeric, tax_rate numeric,
      tax_number text, tax_registration_number text, commercial_register text);
    create table public.products (id uuid primary key default gen_random_uuid(), store_id uuid references public.stores(id) on delete cascade,
      name text, price numeric, options jsonb default '[]');
    create table public.order_items (id uuid primary key default gen_random_uuid(), product_id uuid, price numeric, extra_price numeric, selected_options jsonb);
    create table public.addon_items (id int, store_id uuid, price numeric);
    alter table public.addon_items enable row level security;
    create policy "Public can view addon items" on public.addon_items for select using (true);
    create function public.link_sangoub_catalog_product(target uuid) returns void language plpgsql as
      $$ declare v_catalog record; begin select '[]'::jsonb as option_groups into v_catalog;
        update public.products set name='linked',options=v_catalog.option_groups where id=target; end $$;
    create function sangoub_private.is_system_admin() returns boolean language sql stable security definer as
      $$ select coalesce(auth.uid() = '${ADMIN}'::uuid, false) $$;
    create function sangoub_private.can_manage_store(target uuid) returns boolean language sql stable security definer as
      $$ select exists (select 1 from public.stores where id = target and owner_id = auth.uid()) $$;
    create function sangoub_private.can_read_store_order(a uuid, b uuid[]) returns boolean language sql stable as $$ select false $$;
    create function sangoub_private.managed_store_ids() returns uuid[] language sql stable security definer as
      $$ select coalesce(array_agg(id), '{}') from public.stores where owner_id = auth.uid() $$;
    grant all on all tables in schema public to anon, authenticated, service_role;
  `);
  await db.exec(sql('20261213120000_merchant_price_markup'));
  await db.exec(`
    insert into public.stores values ('${STORE}', '${MERCHANT}', 'store', 7);
    insert into public.products (id, store_id, name, options, merchant_price, price)
      values ('${P1}', '${STORE}', 'p1', ${q(MENU)}, 175, 0), ('${OWN}', '${STORE}', 'own', ${q(MENU)}, null, 50);
    insert into public.addon_items values (1, '${STORE}', 3);`);
  for (const name of ['20270106090000_commission_by_admin_only', '20270108090000_store_terms_by_admin_only', '20270109090000_private_terms_tables',
    '20270110090000_private_terms_only', '20270112090000_options_at_app_price']) await db.exec(sql(name));
  const all = async (query: string) => (await db.query<any>(query)).rows;
  const as = async (role: string, uid: string, query: string) => {
    await db.exec(`set role ${role}; set test.uid = '${uid}';`);
    try { return (await db.query<any>(query)).rows; }
    finally { await db.exec('reset role; reset test.uid;'); }
  };
  const product = async (key: string) => (await all(`select p.price::float8 price, p.options, p.merchant_options pending, t.options own
    from public.products p left join public.product_terms t on t.product_id = p.id where p.id = '${key}'`))[0];
  return { q, all, as, product, merchant: (query: string) => as('authenticated', MERCHANT, query), admin: (query: string) => as('authenticated', ADMIN, query), close: () => db.close() };
}

test('the menu that is there gets the percentage on sizes and add-ons, the merchant keeps their own prices', async () => {
  const db = await database();
  assert.deepEqual(await db.product(P1), { price: 187.25, options: marked(7), pending: null, own: MENU });
  // Sold at Sangoub's own price: untouched.
  assert.deepEqual(await db.product(OWN), { price: 50, options: MENU, pending: null, own: null });
  // Nobody outside the store sees the merchant's prices.
  for (const [role, uid, seen] of [['anon', '', 0], ['authenticated', id(9), 0], ['authenticated', MERCHANT, 1]] as const) {
    assert.equal((await db.as(role, uid, 'select * from public.product_terms')).length, seen);
    assert.equal((await db.as(role, uid, 'select * from public.addon_items')).length, seen);
  }
  // A dashboard reads the merchant's ones, a customer the public ones.
  assert.deepEqual(withPrivateTerms({ options: marked(7), product_terms: { merchant_price: 175, options: MENU } }), { options: MENU, merchant_price: 175 });
  assert.deepEqual(withPrivateTerms({ options: marked(7), product_terms: null }).options, marked(7));
  await db.close();
});

test('every way of saving keeps one percentage, never two', async () => {
  const db = await database();
  await db.merchant(`update public.products set merchant_options = ${db.q([ADDONS])} where id = '${P1}'`);
  assert.deepEqual(await db.product(P1), { price: 187.25, options: [marked(7)[2]], pending: null, own: [ADDONS] });
  await db.merchant(`update public.products set name = 'x', options = options, merchant_price = 100 where id = '${P1}'`);
  assert.deepEqual(await db.product(P1), { price: 107, options: [marked(7)[2]], pending: null, own: [ADDONS] });
  // A page opened before the change.
  await assert.rejects(db.merchant(`update public.products set options = ${db.q(marked(7))} where id = '${P1}'`), /حدّث الصفحة/);
  // The sheet import: insert or update in one statement.
  const save = (key: string) => `insert into public.products (id, store_id, name, price, merchant_price, merchant_options)
    values ('${key}', '${STORE}', 'x', 175, 175, ${db.q(MENU)})
    on conflict (id) do update set name = excluded.name, price = excluded.price, merchant_price = excluded.merchant_price, merchant_options = excluded.merchant_options`;
  for (const key of [P1, P2, P2]) {
    await db.merchant(save(key));
    assert.deepEqual(await db.product(key), { price: 187.25, options: marked(7), pending: null, own: MENU });
  }
  // The rate.
  await db.admin('update public.stores set commission_rate = 10');
  assert.deepEqual((await db.product(P1)).options, marked(10));
  await db.admin('update public.stores set commission_rate = 0');
  assert.deepEqual(await db.product(P1), { price: 175, options: MENU, pending: null, own: MENU });
  await db.admin('update public.stores set commission_rate = 7');
  assert.deepEqual((await db.product(P1)).options, marked(7));
  // Sangoub's own price, and back.
  await db.admin(`update public.products set merchant_price = null, price = 200 where id = '${P1}'`);
  assert.deepEqual(await db.product(P1), { price: 200, options: MENU, pending: null, own: null });
  await db.admin(`update public.products set merchant_options = ${db.q([ADDONS])} where id = '${P1}'`);
  assert.deepEqual((await db.product(P1)).options, [ADDONS]);
  await db.admin(`update public.products set merchant_price = 175 where id = '${P1}'`);
  assert.deepEqual(await db.product(P1), { price: 187.25, options: [marked(7)[2]], pending: null, own: [ADDONS] });
  await db.all(`select public.link_sangoub_catalog_product('${P1}')`);
  assert.deepEqual((await db.product(P1)).own, []);
  await db.close();
});

test('the customer pays the percentage once and the merchant gets exactly their menu price', async () => {
  const db = await database();
  const store: any = { id: STORE, name: 'store', status: 'open', minOrder: 0, deliveryFee: 0, taxRate: 0 };
  const cases: Array<[Record<string, string>, number]> = [
    [{ 'الحجم': 'وسط' }, 175], [{ 'الحجم': 'كبير' }, 205], [{ 'الحجم': 'كبير', 'النوع': 'سبايسي' }, 212.5],
    [{ 'الحجم': 'وسط', 'إضافات': 'كاتشب + مايونيز' }, 181.35], [{ 'الحجم': 'وسط', 'إضافات': 'جبنة + مشروم' }, 187],
    [{ 'الحجم': 'كبير', 'النوع': 'عادي', 'إضافات': 'كاتشب، مايونيز' }, 211.35],
  ];
  const { price, options } = await db.product(P1);
  for (const [selectedOptions, own] of cases) {
    const order = buildOrder({ id: 'ord-1', items: [{ product: { id: P1 }, quantity: 2, selectedOptions }], phone: '01000000000', profileName: 'x', ministry: 'x' },
      'u', new Map([[P1, { id: P1, storeId: STORE, name: 'p', price, optionGroups: options } as any]]), new Map([[STORE, store]]));
    const item = order.items[0];
    await db.all('truncate public.order_items cascade');
    await db.all(`insert into public.order_items (product_id, price, extra_price, selected_options) values ('${P1}', ${price}, ${item.extraPrice}, ${db.q(item.selectedOptions)})`);
    const [terms] = await db.all('select merchant_price::float8 price, merchant_extra::float8 extra from public.order_item_terms');
    assert.equal(Math.round((terms.price + terms.extra) * 100) / 100, own, JSON.stringify(selectedOptions));
    item.product.merchantPrice = terms.price;
    item.merchantExtra = terms.extra;
    const share = storeShare(order, STORE, 7);
    assert.equal(share.net, own * 2);
    assert.ok(Math.abs(share.gross - own * 2 * 1.07) <= 0.05, 'the percentage once');
  }
  // An extra that is not today's menu: the merchant price only, as before.
  await db.all('truncate public.order_items cascade');
  await db.all(`insert into public.order_items (product_id, price, extra_price, selected_options) values ('${P1}', ${price}, -12.25, '{"الحجم":"وسط"}')`);
  assert.deepEqual(await db.all('select merchant_price::float8 price, merchant_extra extra from public.order_item_terms'), [{ price: 175, extra: null }]);
  await db.close();
});
