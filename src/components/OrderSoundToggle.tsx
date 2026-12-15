import { Volume2, VolumeX } from 'lucide-react';
import { ringOrderBell, setOrderBellEnabled, useOrderBellState } from '../utils/orderBell';

/** Header switch for the new-order sound; turning it on plays one ring so the browser lets it sound. */
export function OrderSoundToggle({ kind }: { kind: 'merchant' | 'courier' }) {
  const { enabled } = useOrderBellState();
  const label = enabled ? 'كتم صوت الطلبات' : 'تشغيل صوت الطلبات';
  return (
    <button
      type="button"
      onClick={() => {
        setOrderBellEnabled(!enabled);
        if (!enabled) window.setTimeout(() => ringOrderBell(kind), 150);
      }}
      aria-pressed={enabled}
      aria-label={label}
      title={label}
      className={`h-9 w-9 inline-flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
        enabled ? 'text-amber-300 hover:bg-slate-800' : 'text-slate-400 hover:text-white hover:bg-slate-800'
      }`}
    >
      {enabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
    </button>
  );
}
