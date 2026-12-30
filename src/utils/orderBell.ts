import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * The order bell for the merchant and courier screens: an electric school
 * bell, synthesized with Web Audio so it needs no download. Browsers only
 * allow sound after the person touches the page once, so the first tap or
 * key press anywhere unlocks it.
 */

export type BellKind = 'merchant' | 'courier';

export interface OrderBellState {
  scopeKey: string;
  initialized: boolean;
  seenIds: Set<string>;
  arrivedIds: Set<string>;
}

export interface OrderBellReconcileResult {
  state: OrderBellState;
  shouldRingNow: boolean;
  shouldRepeat: boolean;
}

export interface UseOrderBellOptions {
  repeatEveryMs?: number;
  ready?: boolean;
  scopeKey?: string;
}

export function createOrderBellState(scopeKey = ''): OrderBellState {
  return {
    scopeKey,
    initialized: false,
    seenIds: new Set<string>(),
    arrivedIds: new Set<string>(),
  };
}

/**
 * Pure transition helper for new-order bell detection:
 * - Resets when `scopeKey` changes (e.g. switching stores or accounts).
 * - Waits until `ready` is true so initial empty loading state never causes
 *   pre-existing orders to look newly arrived.
 * - Treats the first ready snapshot for a scope as the baseline (no ring, no repeat).
 * - Tracks `seenIds` monotonically within a scope so transient reloads never re-ring old ids.
 * - Only repeats while at least one id that genuinely arrived after init remains active.
 */
export function reconcileOrderBellState(
  state: OrderBellState,
  currentIds: string[],
  ready: boolean,
  scopeKey: string,
): OrderBellReconcileResult {
  const base = state.scopeKey !== scopeKey ? createOrderBellState(scopeKey) : state;

  if (!ready) {
    return {
      state: {
        scopeKey,
        initialized: false,
        seenIds: new Set<string>(),
        arrivedIds: new Set<string>(),
      },
      shouldRingNow: false,
      shouldRepeat: false,
    };
  }

  const currentSet = new Set(currentIds);

  if (!base.initialized) {
    return {
      state: {
        scopeKey,
        initialized: true,
        seenIds: currentSet,
        arrivedIds: new Set<string>(),
      },
      shouldRingNow: false,
      shouldRepeat: false,
    };
  }

  const newlyArrived = currentIds.filter(id => !base.seenIds.has(id));
  const nextSeen = new Set(base.seenIds);
  for (const id of currentSet) nextSeen.add(id);

  const nextArrived = new Set<string>();
  for (const id of base.arrivedIds) {
    if (currentSet.has(id)) nextArrived.add(id);
  }
  for (const id of newlyArrived) nextArrived.add(id);

  return {
    state: {
      scopeKey,
      initialized: true,
      seenIds: nextSeen,
      arrivedIds: nextArrived,
    },
    shouldRingNow: newlyArrived.length > 0,
    shouldRepeat: nextArrived.size > 0,
  };
}

const SETTING_KEY = 'sangoub_order_bell_enabled';
let context: AudioContext | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Context = window.AudioContext || (window as any).webkitAudioContext;
  if (!Context) return null;
  if (!context || context.state === 'closed') {
    try {
      context = new Context();
      context.onstatechange = notify;
    } catch {
      return null;
    }
  }
  return context;
}

/** Call from a tap or key press: browsers start audio only from one. */
export function unlockOrderBell() {
  const ctx = audioContext();
  if (ctx && ctx.state !== 'running') void ctx.resume().then(notify, () => undefined);
}

if (typeof window !== 'undefined') {
  for (const event of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(event, unlockOrderBell, { passive: true });
  }
}

export const orderBellUnlocked = () => context?.state === 'running';

function readEnabled(): boolean {
  try { return localStorage.getItem(SETTING_KEY) !== 'off'; } catch { return true; }
}
let enabled = typeof window === 'undefined' ? true : readEnabled();

export function setOrderBellEnabled(next: boolean) {
  enabled = next;
  try { localStorage.setItem(SETTING_KEY, next ? 'on' : 'off'); } catch { /* the choice lasts this visit */ }
  if (next) unlockOrderBell();
  notify();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** Whether the bell is switched on, and whether the browser lets it sound yet. */
export function useOrderBellState() {
  const on = useSyncExternalStore(subscribe, () => enabled, () => true);
  const unlocked = useSyncExternalStore(subscribe, orderBellUnlocked, () => false);
  return { enabled: on, unlocked };
}

// Bell partials: a metal gong rings at inharmonic ratios of its fundamental.
const PARTIALS: Array<[ratio: number, level: number]> = [[1, 1], [2.32, 0.55], [4.25, 0.32], [6.63, 0.18]];

/** One burst of the bell's hammer striking the gong `rate` times a second. */
function ring(ctx: BaseAudioContext, output: AudioNode, start: number, seconds: number, pitch: number, rate: number) {
  const step = 1 / rate;
  for (const [ratio, level] of PARTIALS) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = pitch * ratio;
    gain.gain.setValueAtTime(0.0001, start);
    for (let time = start; time < start + seconds; time += step) {
      gain.gain.setValueAtTime(level, time);
      gain.gain.exponentialRampToValueAtTime(level * 0.12, time + step * 0.95);
    }
    // The gong keeps ringing briefly after the hammer stops.
    gain.gain.setValueAtTime(level * 0.6, start + seconds);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds + 0.45 / ratio + 0.1);
    oscillator.connect(gain);
    gain.connect(output);
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.7);
  }
}

/** Schedules one bell pattern on any audio context, live or offline. */
export function scheduleOrderBell(ctx: BaseAudioContext, output: AudioNode, kind: BellKind, now: number) {
  if (kind === 'merchant') {
    // A long school bell, a short pause, then a second ring.
    ring(ctx, output, now, 2.2, 880, 22);
    ring(ctx, output, now + 2.8, 1.4, 880, 22);
  } else {
    // Higher and shorter: three quick rings, easy to tell from the store's bell.
    for (const offset of [0, 0.75, 1.5]) ring(ctx, output, now + offset, 0.5, 1320, 26);
  }
}

/** Rings the bell once. Returns false when the browser has not allowed sound yet. */
export function ringOrderBell(kind: BellKind): boolean {
  const ctx = context;
  if (!enabled || !ctx || ctx.state !== 'running') return false;
  const output = ctx.createGain();
  output.gain.value = 0.35;
  const limiter = ctx.createDynamicsCompressor();
  output.connect(limiter);
  limiter.connect(ctx.destination);
  scheduleOrderBell(ctx, output, kind, ctx.currentTime + 0.02);
  return true;
}

/**
 * Rings when a genuinely new id appears in `ids` after the feed is ready
 * (never for ids already present on initial load). With `repeatEveryMs`, keeps
 * ringing only while a newly arrived id remains active.
 */
export function useOrderBell(
  ids: string[],
  kind: BellKind,
  options?: number | UseOrderBellOptions,
) {
  const normalized = typeof options === 'number'
    ? { repeatEveryMs: options, ready: true, scopeKey: '' }
    : {
        repeatEveryMs: options?.repeatEveryMs,
        ready: options?.ready ?? true,
        scopeKey: options?.scopeKey ?? '',
      };
  const { repeatEveryMs, ready, scopeKey } = normalized;
  const { enabled: on, unlocked } = useOrderBellState();
  const stateRef = useRef<OrderBellState>(createOrderBellState(scopeKey));
  const [repeating, setRepeating] = useState(false);
  const key = [...ids].sort().join('|');

  useEffect(() => {
    const currentIds = key ? key.split('|') : [];
    const result = reconcileOrderBellState(stateRef.current, currentIds, ready, scopeKey);
    stateRef.current = result.state;
    if (result.shouldRingNow) ringOrderBell(kind);
    setRepeating(result.shouldRepeat);
  }, [key, kind, ready, scopeKey]);

  useEffect(() => {
    if (!repeatEveryMs || !repeating || !on) return;
    const timer = setInterval(() => ringOrderBell(kind), repeatEveryMs);
    return () => clearInterval(timer);
  }, [repeatEveryMs, repeating, on, kind]);

  return { enabled: on, unlocked };
}
