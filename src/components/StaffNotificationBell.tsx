import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Row = {
  id: string;
  title: string;
  body: string | null;
  is_read: boolean;
  created_at: string;
  target_screen: string | null;
  data: Record<string, unknown> | null;
};

function since(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return 'الآن';
  if (minutes < 60) return `منذ ${minutes} دقيقة`;
  return new Date(iso).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
}

function dayLabel(iso: string): string {
  const day = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return 'اليوم';
  if (day.toDateString() === yesterday.toDateString()) return 'أمس';
  return day.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
}

type Item = Row & { ids: string[] };

/** Newest first; the same message recorded twice within a minute shows once. */
function groupRows(rows: Row[]): Array<{ label: string; items: Item[] }> {
  const items: Item[] = [];
  for (const row of [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const last = items[items.length - 1];
    if (last && last.title === row.title && last.body === row.body
      && Math.abs(Date.parse(last.created_at) - Date.parse(row.created_at)) < 60000) {
      last.ids.push(row.id);
      last.is_read = last.is_read && row.is_read;
      continue;
    }
    items.push({ ...row, ids: [row.id] });
  }
  const groups: Array<{ label: string; items: Item[] }> = [];
  for (const item of items) {
    const label = dayLabel(item.created_at);
    if (groups[groups.length - 1]?.label !== label) groups.push({ label, items: [] });
    groups[groups.length - 1].items.push(item);
  }
  return groups;
}

/**
 * The bell in the store header: the account's latest notifications, newest
 * first. Opening one marks it read and goes to its page (an order opens the
 * orders board).
 */
export const StaffNotificationBell: React.FC<{ userId?: string; onOpen: (row: Row) => void }> = ({ userId, onOpen }) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const groups = groupRows(rows);
  const unread = groups.reduce((sum, group) => sum + group.items.filter(item => !item.is_read).length, 0);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from('notifications')
      .select('id,title,body,is_read,created_at,target_screen,data')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(30);
    setFailed(Boolean(error));
    if (!error) setRows((data || []) as Row[]);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let liveConnected = false;
    let lastLoadedAt = Date.now();
    const refreshBell = async () => {
      lastLoadedAt = Date.now();
      await load();
    };
    void refreshBell();
    const timer = setInterval(() => {
      if (!active || document.hidden) return;
      const minAge = liveConnected ? 180_000 : 60_000;
      if (Date.now() - lastLoadedAt >= minAge) void refreshBell();
    }, 60_000);
    const channel = supabase
      .channel(`staff-notifications-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => void refreshBell())
      .subscribe((status) => {
        liveConnected = status === 'SUBSCRIBED';
      });
    return () => {
      active = false;
      clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [userId, load]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === 'Escape') { setOpen(false); button.current?.focus(); }
        return;
      }
      if (!panel.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  async function markRead(ids: string[]) {
    if (!ids.length) return;
    setRows(prev => prev.map(row => ids.includes(row.id) ? { ...row, is_read: true } : row));
    await supabase.from('notifications').update({ is_read: true }).in('id', ids);
  }

  function choose(item: Item) {
    setOpen(false);
    void markRead(item.is_read ? [] : item.ids);
    onOpen(item);
  }

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={unread ? `الإشعارات، ${unread} غير مقروءة` : 'الإشعارات'}
        className="relative h-9 w-9 inline-flex items-center justify-center rounded-xl text-slate-200 hover:bg-slate-800 hover:text-white focus-visible:outline-2 focus-visible:outline-amber-400"
      >
        <Bell size={17} />
        {unread > 0 && (
          <span className="absolute -top-1 -left-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF5900] text-white text-[10px] font-black leading-[18px] text-center">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panel}
          dir="rtl"
          className="absolute left-0 top-11 z-[150] w-[min(92vw,360px)] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-extrabold">الإشعارات</h2>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void markRead(rows.filter(row => !row.is_read).map(row => row.id))}
                className="text-xs font-bold text-[#c64700] hover:underline"
              >
                تعليم الكل كمقروء
              </button>
            )}
          </div>
          <div className="max-h-[min(70vh,520px)] overflow-y-auto overscroll-contain">
            {failed && <p className="px-4 py-6 text-center text-xs text-rose-700">تعذر تحميل الإشعارات. أعد المحاولة بعد قليل.</p>}
            {!failed && rows.length === 0 && (
              <p className="px-4 py-8 text-center text-xs text-slate-500">لا توجد إشعارات بعد. ستظهر هنا الطلبات الجديدة وتحديثاتها.</p>
            )}
            {groups.map(group => (
              <section key={group.label} aria-label={group.label}>
                <h3 className="sticky top-0 z-10 bg-slate-50/95 px-4 py-1.5 text-[11px] font-bold text-slate-500 backdrop-blur">{group.label}</h3>
                <ul>
                  {group.items.map(item => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => choose(item)}
                        className={`flex w-full items-start gap-2.5 border-b border-slate-100 px-4 py-2.5 text-right hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none ${item.is_read ? '' : 'bg-orange-50/50'}`}
                      >
                        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.is_read ? 'bg-slate-200' : 'bg-[#FF5900]'}`} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className={`truncate text-xs leading-relaxed ${item.is_read ? 'font-bold text-slate-700' : 'font-extrabold text-slate-900'}`}>{item.title}</span>
                            <span className="shrink-0 text-[10px] text-slate-400">{since(item.created_at)}</span>
                          </span>
                          {item.body && <span className="mt-0.5 line-clamp-2 block text-[11px] leading-relaxed text-slate-500">{item.body}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
