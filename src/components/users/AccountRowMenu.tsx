import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';

export interface AccountRowMenuItem {
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
}

/**
 * Overflow menu for one account row. The list is positioned with `fixed`
 * so the scrolling table around it never clips it.
 */
export function AccountRowMenu({ items, label }: { items: AccountRowMenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const menuHeight = items.length * 38 + 12;
    const up = rect.bottom + menuHeight + 8 > window.innerHeight && rect.top > menuHeight;
    setPosition({ top: up ? rect.top - 6 : rect.bottom + 6, left: rect.left, up });
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title="إجراءات أخرى"
        onClick={() => setOpen((value) => !value)}
        className={`h-8 w-8 rounded-lg border flex items-center justify-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/40 ${
          open ? 'bg-slate-100 border-slate-300 text-slate-900' : 'bg-white border-slate-200 text-slate-500 hover:text-slate-900 hover:border-slate-300'
        }`}
      >
        <MoreHorizontal size={16} />
      </button>
      {open && position && (
        <div
          ref={menuRef}
          role="menu"
          dir="rtl"
          style={{
            position: 'fixed',
            top: position.top,
            left: position.left,
            transform: position.up ? 'translateY(-100%)' : undefined,
          }}
          className="z-[60] min-w-[190px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg shadow-slate-900/10"
        >
          {items.map((item, index) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                event.preventDefault();
                const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
                const current = buttons.indexOf(event.currentTarget);
                const next = event.key === 'ArrowDown' ? current + 1 : current - 1;
                buttons[(next + buttons.length) % buttons.length]?.focus();
              }}
              className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-right text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none ${
                item.tone === 'danger'
                  ? 'text-rose-700 hover:bg-rose-50 focus:bg-rose-50'
                  : 'text-slate-700 hover:bg-slate-50 focus:bg-slate-50'
              } ${item.tone === 'danger' && index > 0 ? 'mt-1 border-t border-slate-100 rounded-t-none pt-2.5' : ''}`}
            >
              {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
