import { supabaseAdminClient } from './supabaseAdmin.ts';
import { notifyDispatchOffers, notifyUnansweredOrder, type DispatchOffer } from './dispatchNotices.ts';

type Client = ReturnType<typeof supabaseAdminClient>;

interface SweepResult {
  pushes: DispatchOffer[];
  alerts: Array<{ orderId: string; storeId: string; final: boolean }>;
  nextInMs: number | null;
}

/** The schedule runs once a minute; each run covers the minute after it. */
export const SWEEP_WINDOW_MS = 55_000;

interface SweepSteps {
  offer(offers: DispatchOffer[]): Promise<void>;
  alert(alert: SweepResult['alerts'][number]): Promise<void>;
  sleep(ms: number): Promise<void>;
  now(): number;
}

/**
 * Steps every search that is due, then waits for the next one due within this
 * minute, so an order is not late by up to a minute. Two runs at once are
 * harmless: the database hands each search to one of them.
 */
export async function runDispatchSweep(client: Client, overrides: Partial<SweepSteps> = {}): Promise<void> {
  const steps: SweepSteps = {
    offer: offers => notifyDispatchOffers(client, offers, { reminder: true }),
    alert: alert => notifyUnansweredOrder(client, alert),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    now: Date.now,
    ...overrides,
  };
  const end = steps.now() + SWEEP_WINDOW_MS;
  for (;;) {
    const { data, error } = await client.rpc('sangoub_dispatch_sweep', { p_limit: 50 });
    if (error) throw new Error(error.message);
    const result = data as SweepResult;
    await steps.offer(result.pushes).catch(cause => console.warn('Dispatch reminders failed:', cause));
    for (const alert of result.alerts) {
      await steps.alert(alert).catch(cause => console.warn('Dispatch alert failed:', cause));
    }
    if (result.nextInMs === null) return;
    // At least two seconds between passes: an order locked by an answer in
    // progress stays due and is looked at again.
    const wait = Math.max(2_000, result.nextInMs);
    if (steps.now() + wait > end) return;
    await steps.sleep(wait);
  }
}
