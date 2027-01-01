const SITE = 'https://sangoub.el7lm.com';

/**
 * A photo address a screen may load: never an inline image, which would be
 * resent on every poll. A photo uploaded from the site is saved as a path, and
 * the phone app needs the whole address.
 */
export function photoUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  if (value.startsWith('/api/catalog-images?key=')) return SITE + value;
  return value.startsWith('https://') ? value : null;
}

/**
 * The couriers' own photos, by courier id. A courier without one is left out,
 * and a failed read returns none: the screens show an icon instead.
 */
export async function courierPhotos(client: any, courierIds: unknown[]): Promise<Map<string, string>> {
  const photos = new Map<string, string>();
  const ids = [...new Set(courierIds.filter((id): id is string => typeof id === 'string' && id !== ''))];
  if (!ids.length) return photos;
  try {
    const { data, error } = await client.from('profiles').select('id,avatar_url').in('id', ids);
    if (error) throw error;
    for (const row of data || []) {
      const photo = photoUrl(row.avatar_url);
      if (photo) photos.set(String(row.id), photo);
    }
  } catch (cause) {
    console.warn('Courier photos are unavailable:', cause);
  }
  return photos;
}

/** Adds `avatarUrl` to the couriers of a dispatch answer, the assigned one included. */
export async function withCourierPhotos(client: any, data: any): Promise<any> {
  const couriers: any[] = Array.isArray(data?.couriers) ? data.couriers : [];
  const assigned = data?.assigned && typeof data.assigned === 'object' ? data.assigned : null;
  const photos = await courierPhotos(client, [...couriers.map(courier => courier?.id), assigned?.courierId]);
  if (!photos.size) return data;
  const add = (row: any, id: string) => photos.has(id) ? { ...row, avatarUrl: photos.get(id) } : row;
  return {
    ...data,
    ...(couriers.length ? { couriers: couriers.map(courier => add(courier, courier?.id)) } : {}),
    ...(assigned ? { assigned: add(assigned, assigned.courierId) } : {}),
  };
}
