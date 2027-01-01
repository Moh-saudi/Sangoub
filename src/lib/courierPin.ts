/** Shown for a courier without a photo of his own. */
export const DEFAULT_COURIER_PHOTO = '/assets/sangoub/courier-default.webp';

/** The photo to show for a courier on a map. */
export const courierPhotoOrDefault = (url?: string | null) =>
  url && url.startsWith('https://') ? url : DEFAULT_COURIER_PHOTO;

/**
 * A round map pin, with a photo over its icon when one is given. A photo that
 * does not load gives way to the default one, and that one to the icon. The
 * address is set as a property, never written into HTML: couriers choose it.
 */
export function courierPin(
  html: string,
  photo: string | null | undefined,
  ring: string,
  selected = false,
): HTMLElement {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  if (!photo) return holder;
  const pin = holder.firstElementChild as HTMLElement;
  const before = pin.getAttribute('style') || '';
  const image = document.createElement('img');
  image.alt = '';
  image.referrerPolicy = 'no-referrer';
  image.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;max-width:none;border-radius:9999px;object-fit:cover;';
  image.addEventListener('error', () => {
    if (photo !== DEFAULT_COURIER_PHOTO && image.getAttribute('src') === photo) {
      image.src = DEFAULT_COURIER_PHOTO;
      return;
    }
    image.remove();
    pin.setAttribute('style', before);
  });
  image.src = photo;
  pin.style.position = 'relative';
  // The photo covers the fill, so the colour that tells the state moves to the ring.
  pin.style.borderColor = ring;
  pin.style.boxShadow = `0 0 0 ${selected ? '3px #0F172A' : '2px #FFFFFF'}, 0 3px 8px rgba(15,23,42,0.28)`;
  pin.appendChild(image);
  return holder;
}
