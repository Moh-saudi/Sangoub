import test from 'node:test';
import assert from 'node:assert/strict';
import { courierPhotos, photoUrl, withCourierPhotos } from './courierPhotos.ts';

function client(rows: any[], error: unknown = null) {
  const asked: string[][] = [];
  return {
    asked,
    from: () => ({ select: () => ({ in: async (_: string, ids: string[]) => {
      asked.push(ids);
      return { data: error ? null : rows.filter(row => ids.includes(row.id)), error };
    } }) }),
  };
}

test('only a web address is a photo; inline and plain http images are left out', () => {
  assert.equal(photoUrl('https://x.test/a.jpg'), 'https://x.test/a.jpg');
  assert.equal(photoUrl('/api/catalog-images?key=avatars%2Fa.jpg'), 'https://sangoub.el7lm.com/api/catalog-images?key=avatars%2Fa.jpg');
  for (const value of ['//evil.test/a.jpg', '/admin', 'data:image/png;base64,AA', 'http://x.test/a.jpg', 'javascript:alert(1)', '', null, undefined, 5]) {
    assert.equal(photoUrl(value), null);
  }
});

test('the couriers to choose from and the assigned one carry their photos', async () => {
  const db = client([{ id: 'a', avatar_url: 'https://x.test/a.jpg' }, { id: 'b', avatar_url: null }, { id: 'c', avatar_url: 'https://x.test/c.jpg' }]);
  const result = await withCourierPhotos(db, {
    ready: true, couriers: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], assigned: { courierId: 'c', name: 'C' },
  });
  assert.deepEqual(result, {
    ready: true,
    couriers: [{ id: 'a', name: 'A', avatarUrl: 'https://x.test/a.jpg' }, { id: 'b', name: 'B' }],
    assigned: { courierId: 'c', name: 'C', avatarUrl: 'https://x.test/c.jpg' },
  });
  assert.deepEqual(db.asked, [['a', 'b', 'c']]);
});

test('no courier asks for nothing, and a failed read keeps the answer as it was', async () => {
  const empty = client([]);
  const none = { couriers: [], assigned: null };
  assert.equal(await withCourierPhotos(empty, none), none);
  assert.equal(empty.asked.length, 0);
  const data = { couriers: [{ id: 'a' }] };
  assert.equal(await withCourierPhotos(client([], new Error('down')), data), data);
  assert.equal((await courierPhotos(client([], new Error('down')), ['a'])).size, 0);
});
