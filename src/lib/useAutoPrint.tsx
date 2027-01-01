import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { Order, Store } from '../types';
import { operationsApi } from './operationsApi';
import { supabase } from './supabase';
import { CustomerPOSReceipt, CUSTOMER_PAPER_ID, KITCHEN_PAPER_ID } from '../components/CustomerPOSReceipt';
import { collectSheets, dueTickets, printAgent, printDocument, PrintedTickets, staleTickets, type PrintAgentSettings, type PrintRole } from './printAgent';

/** The next drawn frame, or a moment later in a window that draws none. */
const nextFrame = () => new Promise<void>((done) => {
  const late = setTimeout(done, 300);
  requestAnimationFrame(() => { clearTimeout(late); done(); });
});

/** Draws the ticket off screen, the same as the dashboard shows it, and returns its page. */
async function renderTicket(order: Order, stores: Store[], storeId: string, role: PrintRole, reprint: boolean): Promise<string | null> {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:420px;pointer-events:none;';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => {
      root.render(<CustomerPOSReceipt order={order} stores={stores} selectedStoreId={storeId} kitchenTicket reprint={reprint} showTabs={false} />);
    });
    await nextFrame();
    await nextFrame();
    await document.fonts?.ready;
    const sheets = collectSheets(host, [role === 'kitchen' ? KITCHEN_PAPER_ID : CUSTOMER_PAPER_ID]);
    return sheets.length ? printDocument(`طلب #${order.orderNumber || order.id}`, sheets) : null;
  } finally {
    root.unmount();
    host.remove();
  }
}

const ticketName = (role: PrintRole) => (role === 'kitchen' ? 'بون المطبخ' : 'الفاتورة');
const TRIES = 3;

export type PrintProblem = { key: string; text: string };

/**
 * Inside the Sangoub print agent, prints tickets on their own as orders move
 * on (the kitchen ticket when accepted, the invoice when ready), and those
 * asked for from the cashier's phone. What did not print is returned, so the
 * store sees it and can print again.
 */
export function useAutoPrint(orders: Order[], storeId: string | undefined, stores: Store[], loaded: boolean) {
  const settings = useRef<PrintAgentSettings | null>(null);
  const opened = useRef('');
  const busy = useRef(false);
  const again = useRef(false);
  const attempts = useRef(new Map<string, number>());
  const printed = useRef(new PrintedTickets());
  const asked = useRef<{ id: string; orderId: string; ticket: PrintRole }[]>([]);
  const latest = useRef({ orders, stores, storeId, loaded });
  latest.current = { orders, stores, storeId, loaded };
  const [problems, setProblems] = useState<PrintProblem[]>([]);

  const run = useCallback(async () => {
    const agent = printAgent();
    const { storeId: store } = latest.current;
    if (!agent || !store || !latest.current.loaded) return;
    if (busy.current) {
      // An order moved on while a ticket was printing: look again after it.
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      const current = await agent.settings().catch(() => settings.current);
      if (!current) return;
      settings.current = current;
      const due = dueTickets(latest.current.orders, store, { autoKitchen: true, autoCustomer: true });
      const wanted = (role: PrintRole) => (role === 'kitchen' ? current.autoKitchen : current.autoCustomer);
      const skip = due.filter((job) => !wanted(job.role));
      if (opened.current !== store) {
        opened.current = store;
        skip.push(...staleTickets(due, printed.current.isNew()));
      }
      const unknown = skip.map((job) => job.key).filter((key) => !printed.current.has(key));
      if (unknown.length || printed.current.isNew()) printed.current.add(unknown);

      const send = async (order: Order, role: PrintRole, reprint: boolean) => {
        const html = await renderTicket(order, latest.current.stores, store, role, reprint);
        if (!html) return { ok: false, error: 'تعذر تجهيز الورقة.' };
        return agent.print({ html, role, title: `طلب #${order.orderNumber || order.id}` })
          .catch(() => ({ ok: false, error: 'برنامج الطابعة ما ردّش.' })) as Promise<{ ok: boolean; error?: string }>;
      };
      const tell = (body: Record<string, unknown>) =>
        void operationsApi('operations', { action: 'print-result', storeId: store, ...body }).catch(() => {});

      for (const job of due) {
        const tries = attempts.current.get(job.key) ?? 0;
        if (!wanted(job.role) || printed.current.has(job.key) || tries >= TRIES) continue;
        attempts.current.set(job.key, tries + 1);
        const result = await send(job.order, job.role, false);
        if (result.ok) {
          printed.current.add([job.key]);
          setProblems((list) => list.filter((item) => item.key !== job.key));
          tell({ orderId: job.order.id, ticket: job.role, ok: true });
        } else if (tries + 1 >= TRIES) {
          const text = `${ticketName(job.role)} للطلب #${job.order.orderNumber || job.order.id} ${job.role === 'kitchen' ? 'ما اتطبعش' : 'ما اتطبعتش'}. ${result.error || ''}`.trim();
          setProblems((list) => [...list.filter((item) => item.key !== job.key), { key: job.key, text }]);
          tell({ orderId: job.order.id, ticket: job.role, ok: false, error: result.error });
        }
      }

      while (asked.current.length) {
        const request = asked.current.shift()!;
        const order = latest.current.orders.find((item) => item.id === request.orderId);
        const key = `${request.orderId}:${store}:${request.ticket}`;
        const result = order
          ? await send(order, request.ticket, printed.current.has(key))
          : { ok: false, error: 'الطلب مش ظاهر على كمبيوتر المتجر.' };
        if (result.ok) {
          printed.current.add([key]);
          setProblems((list) => list.filter((item) => item.key !== key));
        }
        tell({ id: request.id, ok: result.ok, error: result.error });
      }
    } finally {
      busy.current = false;
      if (again.current) {
        again.current = false;
        void run();
      }
    }
  }, []);

  useEffect(() => { void run(); }, [orders, storeId, loaded, run]);

  useEffect(() => {
    if (!printAgent() || !storeId || !loaded) return;
    let active = true;
    const take = async () => {
      const result = await operationsApi('operations', { action: 'print-queue', storeId }).catch(() => null);
      if (!active || !Array.isArray(result?.jobs) || !result.jobs.length) return;
      asked.current.push(...result.jobs);
      await run();
    };
    void take();
    const channel = supabase.channel(`print-jobs-${storeId}-${Date.now()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'store_print_jobs', filter: `store_id=eq.${storeId}` },
        (change: any) => { if (!change?.new?.claimed_at) void take(); })
      .subscribe();
    const queue = setInterval(() => void take(), 30_000);
    // A printer that was off or out of paper is tried again shortly.
    const retry = setInterval(() => void run(), 10_000);
    return () => {
      active = false;
      clearInterval(queue);
      clearInterval(retry);
      void supabase.removeChannel(channel);
    };
  }, [storeId, loaded, run]);

  const retryAll = useCallback(() => {
    attempts.current.clear();
    setProblems([]);
    void run();
  }, [run]);

  return { problems, retry: retryAll };
}
