import React, { useEffect } from 'react';
import { X } from 'lucide-react';

type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl';

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
  '5xl': 'max-w-5xl',
};

export interface MerchantModalProps {
  open?: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  headerExtra?: React.ReactNode;
  footer?: React.ReactNode;
  size?: ModalSize;
  zIndexClass?: string;
  bodyClassName?: string;
  busy?: boolean;
  children: React.ReactNode;
}

export function MerchantModal({
  open = true,
  onClose,
  title,
  subtitle,
  icon,
  headerExtra,
  footer,
  size = 'lg',
  zIndexClass = 'z-50',
  bodyClassName = 'p-4 sm:p-5 space-y-4',
  busy = false,
  children,
}: MerchantModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className={`fixed inset-0 ${zIndexClass} bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 font-['Tajawal',sans-serif]`}
    >
      <div
        className={`bg-white rounded-2xl ${SIZE_CLASSES[size]} w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]`}
      >
        <header className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {icon && (
              <div className="w-9 h-9 rounded-xl bg-[#FF5900] text-white flex items-center justify-center shrink-0">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-900 font-['Cairo'] truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-500 truncate mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerExtra}
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="إغلاق النافذة"
              className="w-9 h-9 rounded-xl bg-slate-200/80 hover:bg-slate-300 text-slate-700 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className={`flex-1 min-h-0 overflow-y-auto text-xs ${bodyClassName}`}>
          {children}
        </div>

        {footer && (
          <footer className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

export interface MerchantDrawerProps {
  open?: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  headerExtra?: React.ReactNode;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  zIndexClass?: string;
  bodyClassName?: string;
  busy?: boolean;
  /** On phones, open as a sheet from the bottom edge instead of a centred card. */
  mobileSheet?: boolean;
  children: React.ReactNode;
}

export function MerchantDrawer({
  open = true,
  onClose,
  title,
  subtitle,
  icon,
  headerExtra,
  footer,
  maxWidthClass = 'max-w-2xl',
  zIndexClass = 'z-50',
  bodyClassName = 'p-4 sm:p-5 space-y-4',
  busy = false,
  mobileSheet = false,
  children,
}: MerchantDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className={`fixed inset-0 ${zIndexClass} bg-slate-950/60 backdrop-blur-xs flex justify-center font-['Tajawal',sans-serif] ${
        mobileSheet ? 'items-end sm:items-center p-0 sm:p-5' : 'items-center p-3 sm:p-5'
      }`}
    >
      <div
        className={`relative w-full ${maxWidthClass} bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col z-10 ${
          mobileSheet ? 'rounded-t-3xl sm:rounded-2xl max-h-[92dvh] sm:max-h-[90dvh]' : 'rounded-2xl max-h-[90dvh]'
        }`}
      >
        <header className={`${mobileSheet ? 'px-4 py-3 bg-white' : 'px-5 py-3.5 bg-slate-50'} border-b border-slate-200 flex items-center justify-between gap-3 shrink-0`}>
          <div className="flex items-center gap-3 min-w-0">
            {icon && (
              <div className="w-9 h-9 rounded-xl bg-[#FF5900] text-white flex items-center justify-center shrink-0">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-900 font-['Cairo'] truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-500 truncate mt-0.5">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerExtra}
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="إغلاق"
              className="w-9 h-9 rounded-xl bg-slate-200/80 hover:bg-slate-300 text-slate-700 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className={`flex-1 min-h-0 overflow-y-auto text-xs bg-[#F8FAFC] ${bodyClassName}`}>
          {children}
        </div>

        {footer && (
          <footer className={`${mobileSheet ? 'px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white' : 'px-5 py-3 bg-slate-50'} border-t border-slate-200 flex items-center justify-end gap-2 shrink-0`}>
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
