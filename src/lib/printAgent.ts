import type { Order } from '../types';
import { kitchenStage } from '../utils/orderIntegration';

/**
 * The Sangoub print agent is a small Windows program that opens the merchant
 * dashboard and gives it `window.sangoubPrinter`. With it, tickets go
 * straight to the printer chosen for each role (kitchen or customer) with no
 * print dialog. Without it, printing uses the browser dialog as before.
 */
export type PrintRole = 'kitchen' | 'customer';

export interface PrintAgentSettings {
  kitchenPrinter: string;
  customerPrinter: string;
  /** Print the kitchen ticket when an order is accepted. */
  autoKitchen: boolean;
  /** Print the customer invoice when an order is ready. */
  autoCustomer: boolean;
}

export interface PrintAgentBridge {
  version: string;
  settings(): Promise<PrintAgentSettings>;
  print(job: { html: string; role: PrintRole; title: string }): Promise<{ ok: boolean; error?: string }>;
}

export function printAgent(): PrintAgentBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { sangoubPrinter?: PrintAgentBridge }).sangoubPrinter;
  return bridge && typeof bridge.print === 'function' ? bridge : null;
}

/** The page's stylesheets, with absolute links so they load outside the page too. */
function pageStyles(): string {
  // The receipt's own on-screen print rules show one sheet on one page, so
  // they are left out: a document here may hold two.
  return Array.from(document.querySelectorAll('link[rel="stylesheet"], style:not([data-screen-print])'))
    .map((node) => {
      if (node instanceof HTMLLinkElement) return `<link rel="stylesheet" href="${node.href}">`;
      return node.outerHTML;
    })
    .join('\n');
}

/** The ticket sheets found in `root`, ready to print. */
export function collectSheets(root: ParentNode, ids: string[]): string[] {
  return ids
    .map((id) => root.querySelector<HTMLElement>(`#${id}`))
    .filter((el): el is HTMLElement => Boolean(el))
    .map((el) => {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.classList.remove('hidden');
      return `<div class="print-sheet">${copy.outerHTML}</div>`;
    });
}

/** A whole page for 80 mm paper holding the given sheets. */
export function printDocument(title: string, sheets: string[]): string {
  const escapedTitle = title.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c] as string);
  return `<!DOCTYPE html>
<html dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapedTitle}</title>
${pageStyles()}
<style>
  @page { size: 80mm auto; margin: 0; }
  html, body { background: #fff; margin: 0; height: auto !important; max-height: none !important; overflow: visible !important; }
  /* Many 80 mm printers print only 72 mm, from the left edge: keep the
     ticket in that width, against the left, with a clear edge on each side. */
  body { width: 72mm; box-sizing: border-box; margin: 0 auto 0 0; padding: 0 4mm 0 5mm; }
  body, body * { color: #000 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-sheet { padding: 2mm 0 6mm; }
  body * { visibility: visible !important; }
  #sangoub-pos-thermal-paper, #sangoub-pos-kitchen-ticket { position: static !important; margin: 0 !important; }
  .print-sheet + .print-sheet { break-before: page; page-break-before: always; }
  #sangoub-pos-thermal-paper, #sangoub-pos-kitchen-ticket { width: 100% !important; max-width: none !important; min-width: 0 !important; border: 0 !important; box-shadow: none !important; padding: 0 !important; }
</style>
</head>
<body>
${sheets.join('')}
</body>
</html>`;
}

/** Remembers which tickets were printed, so none prints twice on this computer. */
export class PrintedTickets {
  constructor(private readonly key = 'sangoub_print_agent_printed_v1', private readonly limit = 400) {}

  private read(): string[] {
    try {
      const value = JSON.parse(localStorage.getItem(this.key) || '[]');
      return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
    } catch {
      return [];
    }
  }

  has(id: string): boolean {
    return this.read().includes(id);
  }

  /** True on a computer that never printed a ticket here. */
  isNew(): boolean {
    try {
      return localStorage.getItem(this.key) === null;
    } catch {
      return true;
    }
  }

  add(ids: string[]): void {
    const next = [...this.read().filter((item) => !ids.includes(item)), ...ids].slice(-this.limit);
    try {
      localStorage.setItem(this.key, JSON.stringify(next));
    } catch {
      // Storage full or blocked: at worst a ticket prints again.
    }
  }
}

export type AutoPrintJob = { key: string; order: Order; role: PrintRole };

/**
 * The tickets that should print now: the kitchen ticket once an order is
 * accepted (preparing), and, when chosen, the customer invoice once ready.
 */
export function dueTickets(orders: Order[], storeId: string, settings: Pick<PrintAgentSettings, 'autoKitchen' | 'autoCustomer'>): AutoPrintJob[] {
  const jobs: AutoPrintJob[] = [];
  for (const order of orders) {
    if (!order?.id || order.orderStatus === 'cancelled' || order.orderStatus === 'delivered') continue;
    const stage = kitchenStage(order, storeId);
    if (settings.autoKitchen && (stage === 'preparing' || stage === 'ready')) {
      jobs.push({ key: `${order.id}:${storeId}:kitchen`, order, role: 'kitchen' });
    }
    if (settings.autoCustomer && stage === 'ready') {
      jobs.push({ key: `${order.id}:${storeId}:customer`, order, role: 'customer' });
    }
  }
  return jobs;
}

/**
 * Tickets already due when the dashboard opens that are too old to print now.
 * The others still print: an order accepted from the phone while the
 * dashboard was closed or reloading must reach the kitchen.
 */
export function staleTickets(jobs: AutoPrintJob[], firstUse: boolean, now = Date.now()): AutoPrintJob[] {
  const limit = (firstUse ? 10 : 180) * 60_000;
  return jobs.filter(({ order }) => {
    const moved = Date.parse(String((order as { updatedAt?: string }).updatedAt || order.createdAt || ''));
    return !Number.isFinite(moved) || now - moved > limit;
  });
}
