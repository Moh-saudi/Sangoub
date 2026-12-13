import React, { useEffect, useState } from 'react';
import { BellRing, CheckCircle2 } from 'lucide-react';
import { enableStaffPushNotifications } from '../lib/webPushNotifications';

const ENABLED_KEY = 'sangoub_staff_alerts_on';

type Status = 'off' | 'busy' | 'on' | 'blocked';

function permission(): NotificationPermission | 'unsupported' {
  return typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
}

/**
 * Asks once per device for order alerts that arrive with the browser closed.
 * Stores and couriers press it on the phone or tablet that receives orders.
 */
export const OrderAlertsSwitch: React.FC<{ audience: 'merchant' | 'courier'; className?: string }> = ({ audience, className = '' }) => {
  const [status, setStatus] = useState<Status>(() => {
    if (permission() === 'denied') return 'blocked';
    try { return permission() === 'granted' && localStorage.getItem(ENABLED_KEY) === 'yes' ? 'on' : 'off'; } catch { return 'off'; }
  });
  const [error, setError] = useState('');

  // An enabled device renews its registration each visit; tokens can change.
  useEffect(() => {
    if (status !== 'on') return;
    enableStaffPushNotifications().catch(() => setStatus('off'));
    // Only on first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function enable() {
    setStatus('busy');
    setError('');
    try {
      await enableStaffPushNotifications();
      try { localStorage.setItem(ENABLED_KEY, 'yes'); } catch {}
      setStatus('on');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'تعذر تفعيل التنبيهات.');
      setStatus(permission() === 'denied' ? 'blocked' : 'off');
    }
  }

  if (status === 'on') {
    return (
      <p className={`flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 ${className}`} role="status">
        <CheckCircle2 size={16} aria-hidden="true" />
        تنبيهات {audience === 'merchant' ? 'الطلبات' : 'المهام'} مفعّلة على هذا الجهاز، وتصل حتى والمتصفح مغلق.
      </p>
    );
  }

  const what = audience === 'merchant' ? 'الطلبات الجديدة' : 'مهام التوصيل الجديدة';
  return (
    <div className={`rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950 ${className}`} role="region" aria-label="تنبيهات الجهاز">
      <div className="flex flex-wrap items-center gap-3">
        <BellRing size={20} className="shrink-0 text-amber-600" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-xs font-bold leading-relaxed">
          {status === 'blocked'
            ? `التنبيهات محظورة في هذا المتصفح، فلن تصلك ${what} والمتصفح مغلق. اسمح بها من رمز القفل بجوار عنوان الموقع ثم اضغط «تفعيل».`
            : `فعّل التنبيهات على هذا الجهاز لتصلك ${what} حتى والمتصفح مغلق.`}
        </p>
        <button
          type="button"
          onClick={enable}
          disabled={status === 'busy'}
          className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
        >
          {status === 'busy' ? 'جارٍ التفعيل…' : 'تفعيل التنبيهات'}
        </button>
      </div>
      {error && <p className="mt-2 text-xs font-bold text-red-700" role="alert">{error}</p>}
    </div>
  );
};
