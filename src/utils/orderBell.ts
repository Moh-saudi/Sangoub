import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * The order bell for the merchant and courier screens: an electric school
 * bell, synthesized with Web Audio so it needs no download. Browsers only
 * allow sound after the person touches the page once, so the first tap or
 * key press anywhere unlocks it.
 */

export type BellKind = 'merchant' | 'courier';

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
 * Rings when a new id appears in `ids` (not for those already there when the
 * screen opened). With `repeatEveryMs`, keeps ringing while any id remains,
 * like a store tablet that rings until the order is taken.
 */
export function useOrderBell(ids: string[], kind: BellKind, repeatEveryMs?: number) {
  const { enabled: on, unlocked } = useOrderBellState();
  const previous = useRef<Set<string> | null>(null);
  const [waiting, setWaiting] = useState(false);
  const key = [...ids].sort().join('|');

  useEffect(() => {
    const current = new Set(key ? key.split('|') : []);
    const known = previous.current;
    previous.current = current;
    if (!known) {
      setWaiting(current.size > 0);
      return;
    }
    const arrived = [...current].some(id => !known.has(id));
    if (arrived) ringOrderBell(kind);
    setWaiting(current.size > 0);
  }, [key, kind]);

  useEffect(() => {
    if (!repeatEveryMs || !waiting || !on) return;
    const timer = setInterval(() => ringOrderBell(kind), repeatEveryMs);
    return () => clearInterval(timer);
  }, [repeatEveryMs, waiting, on, kind]);

  return { enabled: on, unlocked };
}
