import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const owner = '10000000-0000-4000-8000-000000000001';
const courier = '10000000-0000-4000-8000-000000000002';
const stranger = '10000000-0000-4000-8000-000000000003';
const admin = '10000000-0000-4000-8000-000000000004';
const merchant = '10000000-0000-4000-8000-000000000005';
const store = '20000000-0000-4000-8000-000000000001';
const active = '30000000-0000-4000-8000-000000000001';
const delivered = '30000000-0000-4000-8000-000000000002';

test('customer records are isolated and operational roles still work', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE TABLE profiles (id uuid PRIMARY KEY, full_name text, phone text, avatar_url text,
        ministry text, floor_number text, room_number text,
        role text DEFAULT 'employee', store_id uuid, wallet_balance numeric DEFAULT 0, courier_status text DEFAULT 'pending');
      CREATE TABLE orders (id uuid PRIMARY KEY, customer_id uuid, courier_id uuid, status text, store_id uuid, store_ids uuid[]);
      CREATE TABLE order_items (order_id uuid, product_name text);
      CREATE TABLE notifications (user_id uuid, title text, is_read boolean DEFAULT false);
      CREATE TABLE stores (id uuid PRIMARY KEY, owner_id uuid);
      CREATE TABLE roles (id integer PRIMARY KEY, name_en text, name_ar text);
      CREATE TABLE user_roles (user_id uuid, role_id integer, store_id uuid);
      INSERT INTO roles VALUES (1, 'super admin', 'مدير النظام');
      INSERT INTO user_roles VALUES ('${admin}', 1, NULL);
      INSERT INTO stores VALUES ('${store}', '${merchant}');
      INSERT INTO auth.users VALUES ('${owner}'), ('${stranger}');
      INSERT INTO profiles(id, full_name) VALUES ('${owner}', 'عميل'), ('${stranger}', 'عميل آخر'), ('${admin}', 'مدير');
      INSERT INTO profiles(id, full_name, phone, role, store_id) VALUES ('${courier}', 'مندوب', '01000000000', 'courier', '${store}');
      INSERT INTO orders VALUES ('${active}', '${owner}', '${courier}', 'assigned', NULL, ARRAY['${store}']::uuid[]),
        ('${delivered}', '${owner}', '${courier}', 'delivered', '${store}', '{}');
      INSERT INTO order_items VALUES ('${active}', 'صنف العميل');
      INSERT INTO notifications(user_id, title) VALUES ('${owner}', 'خاص بالعميل'), ('${stranger}', 'خاص بحساب آخر');
    `);
    const addresses = await readFile(new URL('../scripts/supabase_customer_addresses.sql', import.meta.url), 'utf8');
    await db.exec(addresses);
    await db.exec('GRANT SELECT, INSERT, UPDATE, DELETE ON customer_addresses TO authenticated');
    for (const file of [
      '20261202103155_isolate_customer_notifications.sql',
      '20261202103257_isolate_customer_profiles.sql',
      '20261202103800_manage_customer_address_book.sql',
      '20261202134720_restrict_order_history_reads.sql',
      '20261202135039_preserve_legacy_delivery_address.sql',
    ]) {
      const sql = await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8');
      await db.exec(sql);
    }
    await db.exec('SET ROLE anon');
    await assert.rejects(db.query('SELECT id FROM profiles'), { code: '42501' });
    await assert.rejects(db.query('SELECT title FROM notifications'), { code: '42501' });
    await assert.rejects(db.query('SELECT id FROM orders'), { code: '42501' });
    await assert.rejects(db.query('SELECT * FROM customer_order_courier_contact($1)', [active]), { code: '42501' });

    async function actAs(userId) {
      await db.exec('SET ROLE authenticated');
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
    }

    await actAs(owner);
    assert.deepEqual((await db.query('SELECT id FROM profiles')).rows, [{ id: owner }]);
    assert.equal((await db.query("UPDATE profiles SET full_name = 'اسم جديد' RETURNING id")).rows.length, 1);
    await assert.rejects(db.query("UPDATE profiles SET role = 'admin'"), { code: '42501' });
    assert.deepEqual((await db.query('SELECT user_id FROM notifications')).rows, [{ user_id: owner }]);
    assert.equal((await db.query('SELECT id FROM orders')).rows.length, 2);
    assert.deepEqual((await db.query('SELECT order_id FROM order_items')).rows, [{ order_id: active }]);
    assert.deepEqual((await db.query('UPDATE notifications SET is_read = true RETURNING user_id')).rows, [{ user_id: owner }]);
    await assert.rejects(db.query("UPDATE notifications SET title = ''"), { code: '42501' });
    assert.equal((await db.query('SELECT * FROM customer_order_courier_contact($1)', [active])).rows[0].courier_id, courier);
    assert.deepEqual((await db.query('SELECT * FROM customer_order_courier_contact($1)', [delivered])).rows, []);

    const add = async (fullAddress) => (await db.query(
      "SELECT id, is_default FROM manage_customer_address('add', NULL, $1)", [{ fullAddress }],
    )).rows[0];
    const first = await add('عنوان أول');
    const second = await add('عنوان ثان');
    assert.equal(first.is_default, true);
    assert.equal(second.is_default, false);
    const manage = (action, id, address = null) => db.query(
      'SELECT id, is_default FROM manage_customer_address($1, $2, $3)', [action, id, address],
    );
    assert.deepEqual((await manage('select', second.id)).rows, [{ id: second.id, is_default: true }]);
    await manage('edit', second.id, { fullAddress: 'عنوان ثان بعد التعديل' });
    assert.deepEqual((await db.query('SELECT ministry FROM profiles')).rows, [{ ministry: 'عنوان ثان بعد التعديل' }]);
    assert.deepEqual((await manage('delete', second.id)).rows, [first]);
    assert.deepEqual((await db.query('SELECT ministry FROM profiles')).rows, [{ ministry: 'عنوان أول' }]);
    await manage('delete', first.id);
    await db.query("UPDATE profiles SET ministry = 'عنوان محفوظ قبل دفتر العناوين'");
    const newAddress = await add('عنوان إضافي جديد');
    assert.equal(newAddress.is_default, false);
    assert.deepEqual((await db.query('SELECT full_address FROM customer_addresses WHERE is_default')).rows,
      [{ full_address: 'عنوان محفوظ قبل دفتر العناوين' }]);

    await actAs(stranger);
    assert.deepEqual((await db.query('SELECT * FROM customer_order_courier_contact($1)', [active])).rows, []);
    assert.deepEqual((await db.query('SELECT id FROM orders')).rows, []);
    assert.deepEqual((await db.query('SELECT order_id FROM order_items')).rows, []);
    await assert.rejects(manage('delete', newAddress.id), { code: 'P0002' });
    await actAs(merchant);
    assert.deepEqual((await db.query('SELECT id FROM profiles')).rows, [{ id: courier }]);
    assert.equal((await db.query('SELECT id FROM orders')).rows.length, 2);
    await actAs(courier);
    assert.equal((await db.query('SELECT id FROM orders')).rows.length, 2);
    await actAs(admin);
    assert.equal((await db.query('SELECT id FROM orders')).rows.length, 2);
    assert.equal((await db.query("UPDATE profiles SET courier_status = 'active' WHERE id = $1 RETURNING id", [courier])).rows.length, 1);
    await db.exec('SET ROLE service_role');
    await db.query('INSERT INTO notifications(user_id, title) VALUES ($1, $2)', [owner, 'إشعار خادم']);
  } finally {
    await db.close();
  }
});
