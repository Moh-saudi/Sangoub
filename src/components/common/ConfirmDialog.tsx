import { useEffect } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';

export interface ConfirmDialogProps {
  open: boolean;
  tone?: 'danger' | 'warning' | 'success' | 'primary';
  icon?: 'trash' | 'archive' | 'restore' | 'check' | 'alert';
  title: string;
  entityName?: string;
  description: string;
  bullets?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

const toneStyles: Record<
  NonNullable<ConfirmDialogProps['tone']>,
  {
    strip: string;
    iconBox: string;
    confirmBtn: string;
    bulletDot: string;
  }
> = {
  danger: {
    strip: 'bg-rose-600',
    iconBox: 'bg-rose-50 text-rose-600 border border-rose-200/80',
    confirmBtn: 'bg-rose-600 hover:bg-rose-700 text-white focus-visible:ring-rose-500',
    bulletDot: 'bg-rose-500',
  },
  warning: {
    strip: 'bg-amber-500',
    iconBox: 'bg-amber-50 text-amber-700 border border-amber-200/80',
    confirmBtn: 'bg-amber-600 hover:bg-amber-700 text-white focus-visible:ring-amber-500',
    bulletDot: 'bg-amber-500',
  },
  success: {
    strip: 'bg-emerald-600',
    iconBox: 'bg-emerald-50 text-emerald-700 border border-emerald-200/80',
    confirmBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white focus-visible:ring-emerald-500',
    bulletDot: 'bg-emerald-500',
  },
  primary: {
    strip: 'bg-orange-600',
    iconBox: 'bg-orange-50 text-orange-600 border border-orange-200/80',
    confirmBtn: 'bg-orange-600 hover:bg-orange-700 text-white focus-visible:ring-orange-500',
    bulletDot: 'bg-orange-500',
  },
};

function renderToneIcon(
  tone: NonNullable<ConfirmDialogProps['tone']>,
  icon?: ConfirmDialogProps['icon'],
) {
  const kind =
    icon ??
    (tone === 'danger'
      ? 'trash'
      : tone === 'warning'
        ? 'archive'
        : tone === 'success'
          ? 'restore'
          : 'check');

  switch (kind) {
    case 'trash':
      return <Trash2 size={20} />;
    case 'archive':
      return <Archive size={20} />;
    case 'restore':
      return <RotateCcw size={20} />;
    case 'check':
      return <CheckCircle2 size={20} />;
    case 'alert':
    default:
      return <AlertTriangle size={20} />;
  }
}

export function ConfirmDialog({
  open,
  tone = 'primary',
  icon,
  title,
  entityName,
  description,
  bullets,
  confirmLabel,
  cancelLabel = 'إلغاء',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const styles = toneStyles[tone];

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-description"
      dir="rtl"
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div className="bg-white rounded-3xl max-w-md w-full border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className={`h-1.5 w-full ${styles.strip}`} />

        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${styles.iconBox}`}>
                {renderToneIcon(tone, icon)}
              </div>
              <h2
                id="confirm-dialog-title"
                className="text-base font-black text-slate-900 leading-snug"
              >
                {title}
              </h2>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-50"
            >
              <X size={16} />
            </button>
          </div>

          {entityName && (
            <div className="inline-flex items-center gap-2 bg-slate-100 border border-slate-200 text-slate-900 font-bold text-xs px-3 py-1.5 rounded-xl max-w-full">
              <span className="truncate">{entityName}</span>
            </div>
          )}

          <p id="confirm-dialog-description" className="text-sm text-slate-600 leading-relaxed">
            {description}
          </p>

          {bullets && bullets.length > 0 && (
            <ul className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-2 text-xs text-slate-700">
              {bullets.map((item) => (
                <li key={item} className="flex items-start gap-2.5 leading-relaxed">
                  <span className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${styles.bulletDot}`} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-slate-50/80 border-t border-slate-200/80 px-5 py-3.5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[40px] px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${styles.confirmBtn}`}
          >
            {busy ? 'جارٍ التنفيذ…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
