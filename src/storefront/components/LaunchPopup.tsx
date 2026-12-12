import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useStore } from '../context/StoreContext';
import {
  launchPopupPath,
  launchPopupShownThisVisit,
  markLaunchPopupShown,
  shouldShowLaunchPopup,
  type WebLaunchPopup,
} from '../launchPopupMemory';

const storage = (): Storage | null => {
  try { return window.localStorage; } catch { return null; }
};

/** The browser's location, only when the customer already allowed it; never asks. */
async function locationIfAllowed(): Promise<{ latitude: number; longitude: number } | null> {
  try {
    if (!navigator.geolocation || !navigator.permissions) return null;
    const permission = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    if (permission.state !== 'granted') return null;
    return await new Promise(resolve => {
      navigator.geolocation.getCurrentPosition(
        position => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
        () => resolve(null),
        { timeout: 6000, maximumAge: 300000 },
      );
    });
  } catch {
    return null;
  }
}

function recordEvent(id: string, event: 'view' | 'tap') {
  void supabase.rpc('record_launch_popup_event', { p_popup_id: id, p_event: event }).then(
    ({ error }) => { if (error) console.debug('Launch popup event skipped:', error.message); },
    () => undefined,
  );
}

/**
 * The opening promotion from the dashboard, as in the mobile app: the
 * database picks the popups whose audience matches this customer, and one
 * is shown per visit on the home page.
 */
export const LaunchPopup: React.FC<{ blocked: boolean }> = ({ blocked }) => {
  const { currentPath, navigate, user, serviceArea } = useStore();
  const [popup, setPopup] = useState<WebLaunchPopup | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const onHome = currentPath === '/' || currentPath === '';
  const userId = user && !user.isGuest ? user.id : '';
  const chosenArea = serviceArea.id !== 'default_map';

  useEffect(() => {
    if (!onHome || blocked || popup || launchPopupShownThisVisit()) return;
    let cancelled = false;
    void (async () => {
      const here = await locationIfAllowed();
      const latitude = here?.latitude ?? (chosenArea ? serviceArea.latitude : undefined);
      const longitude = here?.longitude ?? (chosenArea ? serviceArea.longitude : undefined);
      const place = chosenArea ? (serviceArea.title || serviceArea.name || '').trim() : '';
      const { data, error } = await supabase.rpc('launch_popups_for_me', {
        p_lat: Number.isFinite(latitude) ? latitude : null,
        p_lng: Number.isFinite(longitude) ? longitude : null,
        p_location: place || null,
      });
      if (cancelled || error || !Array.isArray(data) || launchPopupShownThisVisit()) return;
      const next = (data as WebLaunchPopup[]).find(item => shouldShowLaunchPopup(item, storage()));
      if (!next) return;
      markLaunchPopupShown(next, storage());
      recordEvent(next.id, 'view');
      setPopup(next);
    })().catch(error => console.debug('Launch popups skipped:', error));
    return () => { cancelled = true; };
  }, [onHome, blocked, popup, userId, chosenArea, serviceArea.latitude, serviceArea.longitude, serviceArea.name, serviceArea.title]);

  useEffect(() => {
    if (!popup) return;
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setPopup(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popup]);

  if (!popup) return null;
  const path = launchPopupPath(popup);
  const open = () => {
    if (!path) return;
    recordEvent(popup.id, 'tap');
    setPopup(null);
    navigate(path);
  };
  const image = (
    <img src={popup.imageUrl} alt={popup.title || 'عرض سنجوب'}
      className="block max-h-[78vh] w-full rounded-[20px] object-contain" />
  );

  return (
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={popup.title || 'عرض سنجوب'} dir="rtl"
      className="fixed inset-0 z-[1000] outline-none flex items-center justify-center bg-slate-900/70 px-7 py-6"
      onClick={event => { if (event.target === event.currentTarget) setPopup(null); }}>
      <div className="relative w-full max-w-[420px]">
        {path
          ? <button type="button" onClick={open} aria-label="افتح العرض" className="block w-full cursor-pointer rounded-[20px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">{image}</button>
          : image}
        <button type="button" onClick={() => setPopup(null)} aria-label="إغلاق العرض"
          className="absolute -top-2.5 grid size-10 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-white"
          style={{ insetInlineEnd: '-10px' }}>
          <span className="grid size-[26px] place-items-center rounded-full bg-white/90 text-slate-800 shadow">
            <X size={14} aria-hidden="true" />
          </span>
        </button>
      </div>
    </div>
  );
};
