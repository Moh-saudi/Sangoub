// Same rules as the mobile app's LaunchPopupMemory: "once", "daily" and
// "every_open" hold per popup, and one popup is shown per visit.

export type WebLaunchPopup = {
  id: string;
  title?: string;
  imageUrl: string;
  targetType?: 'none' | 'offers' | 'store' | 'product' | string;
  targetId?: string;
  frequency?: 'once' | 'daily' | 'every_open' | string;
};

export type MemoryStorage = Pick<Storage, 'getItem' | 'setItem'>;

const KEY = 'sangoub_launch_popup_seen_v2';
const MAX_REMEMBERED = 50;

/** Popups shown since the page loaded; one per visit is enough. */
const shownThisVisit = new Set<string>();

export const launchPopupShownThisVisit = () => shownThisVisit.size > 0;

export function resetLaunchPopupVisit() {
  shownThisVisit.clear();
}

const day = (time: Date) =>
  `${time.getFullYear()}-${String(time.getMonth() + 1).padStart(2, '0')}-${String(time.getDate()).padStart(2, '0')}`;

function seen(storage: MemoryStorage | null): Record<string, string> {
  try {
    const stored = JSON.parse(storage?.getItem(KEY) || '{}');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      return Object.fromEntries(Object.entries(stored).map(([id, value]) => [id, String(value)]));
    }
  } catch {
    // A damaged value only means a popup may show once more.
  }
  return {};
}

export function shouldShowLaunchPopup(popup: WebLaunchPopup, storage: MemoryStorage | null, now = new Date()): boolean {
  const id = String(popup.id || '');
  if (!id || !popup.imageUrl || shownThisVisit.has(id)) return false;
  const seenDay = seen(storage)[id];
  switch (popup.frequency || 'once') {
    case 'every_open': return true;
    case 'daily': return seenDay !== day(now);
    default: return seenDay === undefined;
  }
}

export function markLaunchPopupShown(popup: WebLaunchPopup, storage: MemoryStorage | null, now = new Date()) {
  const id = String(popup.id || '');
  shownThisVisit.add(id);
  if (!storage) return;
  const entries = Object.entries(seen(storage)).filter(([key]) => key !== id);
  entries.push([id, day(now)]);
  try {
    storage.setItem(KEY, JSON.stringify(Object.fromEntries(entries.slice(-MAX_REMEMBERED))));
  } catch {
    // Private browsing may refuse storage; the popup still shows once per visit.
  }
}

/** The storefront path a tapped popup opens, or null when it opens nothing. */
export function launchPopupPath(popup: WebLaunchPopup): string | null {
  const target = String(popup.targetId || '').trim();
  switch (popup.targetType) {
    case 'offers': return '/offers';
    case 'store': return target ? `/stores/${encodeURIComponent(target)}` : '/stores';
    case 'product': return target ? `/products/${encodeURIComponent(target)}` : null;
    default: return null;
  }
}
