import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { Order, Store } from '../types';
import { CustomerPOSReceipt, CUSTOMER_PAPER_ID, KITCHEN_PAPER_ID } from '../components/CustomerPOSReceipt';
import { collectSheets, dueTickets, printAgent, printDocument, PrintedTickets, type PrintAgentSettings, type PrintRole } from './printAgent';

const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** Draws the ticket off screen, the same as the dashboard shows it, and returns its page. */
async function renderTicket(order: Order, stores: Store[], storeId: string, role: PrintRole): Promise<string | null> {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:420px;pointer-events:none;';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => {
      root.render(<CustomerPOSReceipt order={order} stores={stores} selectedStoreId={storeId} kitchenTicket showTabs={false} />);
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

/**
 * Inside the Sangoub print agent, prints tickets on their own as orders move
 * on. Tickets already due when the dashboard opens are not printed again.
 */
export function useAutoPrint(orders: Order[], storeId: string | undefined, stores: Store[], loaded: boolean) {
  const settings = useRef<PrintAgentSettings | null>(null);
  const seeded = useRef(false);
  const busy = useRef(false);
  const attempts = useRef(new Map<string, number>());
  const printed = useRef(new PrintedTickets());
  const latest = useRef({ orders, stores });
  latest.current = { orders, stores };

  useEffect(() => {
    const agent = printAgent();
    if (!agent) return;
    let active = true;
    const load = () => agent.settings().then((value) => { if (active) settings.current = value; }).catch(() => {});
    void load();
    const timer = setInterval(load, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  useEffect(() => {
    const agent = printAgent();
    if (!agent || !storeId || !loaded) return;
    const run = async () => {
      const current = settings.current ?? await agent.settings().catch(() => null);
      if (!current) return;
      settings.current = current;
      const due = dueTickets(latest.current.orders, storeId, { autoKitchen: true, autoCustomer: true });
      if (!seeded.current) {
        seeded.current = true;
        printed.current.add(due.map((job) => job.key));
        return;
      }
      if (busy.current) return;
      busy.current = true;
      try {
        for (const job of dueTickets(latest.current.orders, storeId, current)) {
          if (printed.current.has(job.key) || (attempts.current.get(job.key) ?? 0) >= 3) continue;
          attempts.current.set(job.key, (attempts.current.get(job.key) ?? 0) + 1);
          const html = await renderTicket(job.order, latest.current.stores, storeId, job.role);
          if (!html) continue;
          const result = await agent.print({ html, role: job.role, title: `طلب #${job.order.orderNumber || job.order.id}` }).catch(() => ({ ok: false }));
          if (result.ok) printed.current.add([job.key]);
        }
      } finally {
        busy.current = false;
      }
    };
    void run();
  }, [orders, storeId, loaded]);
}
