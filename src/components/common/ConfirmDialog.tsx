import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  CreditCard,
  FileEdit,
  Info,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';

export interface ConfirmDialogInputConfig {
  label: string;
  placeholder?: string;
  defaultValue?: string;
  helperText?: string;
  multiline?: boolean;
  required?: boolean;
  requiredMessage?: string;
  dir?: 'rtl' | 'ltr' | 'auto';
}

export interface ConfirmDialogProps {
  open: boolean;
  tone?: 'danger' | 'warning' | 'success' | 'primary';
  icon?:
    | 'trash'
    | 'archive'
    | 'restore'
    | 'check'
    | 'alert'
    | 'info'
    | 'edit'
    | 'credit-card';
  eyebrow?: string;
  title: string;
  entityName?: string;
  description: string;
  bullets?: string[];
  input?: ConfirmDialogInputConfig;
  confirmLabel?: string;
  cancelLabel?: string;
  hideCancel?: boolean;
  busy?: boolean;
  onConfirm: (inputValue?: string) => void | Promise<void>;
  onCancel: () => void;
}

const defaultEyebrows: Record<NonNullable<ConfirmDialogProps['tone']>, string> = {
  danger: 'إجراء حساس',
  warning: 'تنبيه وتأكيد',
  success: 'تأكيد الإجراء',
  primary: 'تأكيد',
};

const toneStyles: Record<
  NonNullable<ConfirmDialogProps['tone']>,
  {
    hairline: string;
    headerGrad: string;
    iconMedallion: string;
    eyebrowPill: string;
    entityAccent: string;
    confirmBtn: string;
    bulletDot: string;
    inputFocus: string;
  }
> = {
  danger: {
    hairline: 'bg-gradient-to-l from-rose-500 via-rose-600 to-red-600',
    headerGrad: 'bg-gradient-to-b from-rose-50/90 via-rose-50/30 to-white',
    iconMedallion:
      'bg-rose-100/90 text-rose-600 border border-rose-200/90 ring-4 ring-rose-50',
    eyebrowPill: 'bg-rose-100/90 text-rose-700 border border-rose-200/80',
    entityAccent: 'bg-rose-500',
    confirmBtn:
      'bg-rose-600 hover:bg-rose-700 text-white shadow-sm shadow-rose-600/20 focus-visible:ring-rose-500',
    bulletDot: 'bg-rose-500',
    inputFocus: 'focus:border-rose-400 focus:ring-4 focus:ring-rose-500/12',
  },
  warning: {
    hairline: 'bg-gradient-to-l from-amber-400 via-amber-500 to-orange-500',
    headerGrad: 'bg-gradient-to-b from-amber-50/90 via-amber-50/30 to-white',
    iconMedallion:
      'bg-amber-100/90 text-amber-700 border border-amber-200/90 ring-4 ring-amber-50',
    eyebrowPill: 'bg-amber-100/90 text-amber-800 border border-amber-200/80',
    entityAccent: 'bg-amber-500',
    confirmBtn:
      'bg-amber-600 hover:bg-amber-700 text-white shadow-sm shadow-amber-600/20 focus-visible:ring-amber-500',
    bulletDot: 'bg-amber-500',
    inputFocus: 'focus:border-amber-400 focus:ring-4 focus:ring-amber-500/12',
  },
  success: {
    hairline: 'bg-gradient-to-l from-emerald-500 via-emerald-600 to-teal-600',
    headerGrad: 'bg-gradient-to-b from-emerald-50/90 via-emerald-50/30 to-white',
    iconMedallion:
      'bg-emerald-100/90 text-emerald-700 border border-emerald-200/90 ring-4 ring-emerald-50',
    eyebrowPill:
      'bg-emerald-100/90 text-emerald-800 border border-emerald-200/80',
    entityAccent: 'bg-emerald-500',
    confirmBtn:
      'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20 focus-visible:ring-emerald-500',
    bulletDot: 'bg-emerald-500',
    inputFocus:
      'focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/12',
  },
  primary: {
    hairline: 'bg-gradient-to-l from-orange-500 via-orange-600 to-amber-500',
    headerGrad: 'bg-gradient-to-b from-orange-50/90 via-orange-50/30 to-white',
    iconMedallion:
      'bg-orange-100/90 text-orange-600 border border-orange-200/90 ring-4 ring-orange-50',
    eyebrowPill: 'bg-orange-100/90 text-orange-800 border border-orange-200/80',
    entityAccent: 'bg-orange-500',
    confirmBtn:
      'bg-orange-600 hover:bg-orange-700 text-white shadow-sm shadow-orange-600/20 focus-visible:ring-orange-500',
    bulletDot: 'bg-orange-500',
    inputFocus: 'focus:border-orange-400 focus:ring-4 focus:ring-orange-500/12',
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
      return <Trash2 size={21} strokeWidth={2.2} />;
    case 'archive':
      return <Archive size={21} strokeWidth={2.2} />;
    case 'restore':
      return <RotateCcw size={21} strokeWidth={2.2} />;
    case 'check':
      return <CheckCircle2 size={21} strokeWidth={2.2} />;
    case 'info':
      return <Info size={21} strokeWidth={2.2} />;
    case 'edit':
      return <FileEdit size={21} strokeWidth={2.2} />;
    case 'credit-card':
      return <CreditCard size={21} strokeWidth={2.2} />;
    case 'alert':
    default:
      return <AlertTriangle size={21} strokeWidth={2.2} />;
  }
}

export function ConfirmDialog({
  open,
  tone = 'primary',
  icon,
  eyebrow,
  title,
  entityName,
  description,
  bullets,
  input,
  confirmLabel,
  cancelLabel = 'إلغاء',
  hideCancel = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [inputValue, setInputValue] = useState(input?.defaultValue ?? '');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (!open) return;
    setInputValue(input?.defaultValue ?? '');
    setValidationError('');
  }, [open, input?.defaultValue, input?.label, title]);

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
  const resolvedEyebrow = eyebrow || defaultEyebrows[tone];
  const resolvedConfirmLabel =
    confirmLabel || (hideCancel ? 'حسنًا، فهمت' : 'تأكيد');

  const handleConfirmClick = () => {
    if (busy) return;
    if (input) {
      const trimmed = inputValue.trim();
      if (input.required && !trimmed) {
        setValidationError(
          input.requiredMessage || 'يرجى إدخال البيانات المطلوبة قبل المتابعة.',
        );
        return;
      }
      setValidationError('');
      void onConfirm(inputValue);
      return;
    }
    void onConfirm();
  };

  return (
    <div
      role={hideCancel ? 'dialog' : 'alertdialog'}
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-description"
      dir="rtl"
      className="fixed inset-0 z-[9999] bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div className="bg-white rounded-[28px] max-w-[460px] w-full border border-slate-200/85 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.32)] ring-1 ring-slate-900/5 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className={`h-[3px] w-full ${styles.hairline}`} />

        <div className={`px-6 pt-5 pb-4 ${styles.headerGrad}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-xs ${styles.iconMedallion}`}
              >
                {renderToneIcon(tone, icon)}
              </div>
              <div className="min-w-0 pt-0.5 space-y-1">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold leading-tight ${styles.eyebrowPill}`}
                >
                  {resolvedEyebrow}
                </span>
                <h2
                  id="confirm-dialog-title"
                  className="text-[17px] font-black text-slate-900 leading-snug"
                >
                  {title}
                </h2>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              aria-label="إغلاق"
              className="w-9 h-9 rounded-full bg-white/90 hover:bg-slate-100 border border-slate-200/80 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors shrink-0 cursor-pointer disabled:opacity-50"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="px-6 pb-5 space-y-3.5">
          {entityName && (
            <div className="bg-slate-50 border border-slate-200/90 rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5">
              <span
                className={`w-1 h-4 rounded-full shrink-0 ${styles.entityAccent}`}
              />
              <span className="text-xs font-extrabold text-slate-900 truncate">
                {entityName}
              </span>
            </div>
          )}

          <p
            id="confirm-dialog-description"
            className="text-[13.5px] text-slate-600 leading-relaxed whitespace-pre-line"
          >
            {description}
          </p>

          {bullets && bullets.length > 0 && (
            <ul className="bg-slate-50/90 border border-slate-200/75 rounded-2xl p-3.5 space-y-2 text-xs text-slate-700">
              {bullets.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2.5 leading-relaxed"
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${styles.bulletDot}`}
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}

          {input && (
            <div className="space-y-1.5 pt-1">
              <label
                htmlFor="confirm-dialog-input"
                className="block text-xs font-extrabold text-slate-800"
              >
                {input.label}
                {input.required && (
                  <span className="text-rose-500 mr-1" aria-hidden="true">
                    *
                  </span>
                )}
              </label>
              {input.multiline ? (
                <textarea
                  id="confirm-dialog-input"
                  rows={3}
                  autoFocus
                  disabled={busy}
                  dir={input.dir ?? 'rtl'}
                  value={inputValue}
                  placeholder={input.placeholder}
                  onChange={(e) => {
                    setInputValue(e.target.value);
                    if (validationError) setValidationError('');
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      handleConfirmClick();
                    }
                  }}
                  className={`w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50/70 border rounded-2xl outline-none transition-all resize-none ${
                    validationError
                      ? 'border-rose-400 ring-4 ring-rose-500/12 bg-white'
                      : `border-slate-200 focus:bg-white ${styles.inputFocus}`
                  }`}
                />
              ) : (
                <input
                  id="confirm-dialog-input"
                  type="text"
                  autoFocus
                  disabled={busy}
                  dir={input.dir ?? 'rtl'}
                  value={inputValue}
                  placeholder={input.placeholder}
                  onChange={(e) => {
                    setInputValue(e.target.value);
                    if (validationError) setValidationError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleConfirmClick();
                    }
                  }}
                  className={`w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50/70 border rounded-2xl outline-none transition-all ${
                    validationError
                      ? 'border-rose-400 ring-4 ring-rose-500/12 bg-white'
                      : `border-slate-200 focus:bg-white ${styles.inputFocus}`
                  }`}
                />
              )}
              {validationError ? (
                <p role="alert" className="text-[11px] font-bold text-rose-600">
                  {validationError}
                </p>
              ) : input.helperText ? (
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {input.helperText}
                </p>
              ) : null}
            </div>
          )}
        </div>

        <div className="bg-slate-50/80 border-t border-slate-100 px-6 py-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          {!hideCancel && (
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-2xl text-xs font-extrabold transition-colors cursor-pointer disabled:opacity-50"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirmClick}
            className={`min-h-[44px] px-5 py-2.5 rounded-2xl text-xs font-extrabold transition-all cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 ${styles.confirmBtn}`}
          >
            {busy && <Loader2 size={15} className="animate-spin" />}
            <span>{busy ? 'جارٍ التنفيذ…' : resolvedConfirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
