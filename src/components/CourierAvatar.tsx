import { useState } from 'react';
import { DEFAULT_COURIER_PHOTO } from '../lib/courierPin';

/** The courier's own photo, or the Sangoub courier when there is none or it does not load. */
export function CourierAvatar({ url, className }: { url?: string | null; className: string }) {
  const [failed, setFailed] = useState<string>();
  const src = url && url !== failed ? url : DEFAULT_COURIER_PHOTO;
  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => { if (url) setFailed(url); }}
      className={`shrink-0 rounded-full object-cover ${className}`}
    />
  );
}
