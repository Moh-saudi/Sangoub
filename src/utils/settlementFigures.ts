import { useEffect, useMemo, useState } from 'react';

/** One store's share of one delivered order, worked out by the server exactly as the settlement does (server/settlements.ts). */
export interface SettlementFigure {
  storeId: string;
  orderId: string;
  /** settled: paid to the store; due: ready to settle; unpaid: delivered but the payment is not confirmed; no-rate: the store has no agreed rate. */
  state: 'settled' | 'due' | 'unpaid' | 'no-rate';
  gross: number;
  /** Null while the store has no agreed rate. */
  commission: number | null;
  net: number | null;
  rate: number | null;
  reference?: string;
  settledAt?: string;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function sumFigures(figures: SettlementFigure[]) {
  const sum = (rows: SettlementFigure[], key: 'gross' | 'commission' | 'net') =>
    round(rows.reduce((total, row) => total + (row[key] ?? 0), 0));
  const of = (state: SettlementFigure['state']) => figures.filter(row => row.state === state);
  return {
    gross: sum(figures, 'gross'), commission: sum(figures, 'commission'), net: sum(figures, 'net'),
    settledNet: sum(of('settled'), 'net'), dueNet: sum(of('due'), 'net'), unpaidNet: sum(of('unpaid'), 'net'),
    withoutRate: of('no-rate').length,
  };
}

/** Reads the figures of these orders; `read` must be stable (defined outside the component or memoised). */
export function useSettlementFigures(
  orderIds: string[], read: ((orderIds: string[]) => Promise<{ figures: SettlementFigure[] }>) | null, revision = 0,
) {
  const key = useMemo(() => [...new Set(orderIds)].sort().join(','), [orderIds]);
  const [state, setState] = useState<{ figures: SettlementFigure[]; loading: boolean; error: string }>({ figures: [], loading: true, error: '' });
  useEffect(() => {
    if (!key || !read) { setState({ figures: [], loading: false, error: '' }); return; }
    let active = true;
    setState(previous => ({ ...previous, loading: true, error: '' }));
    const ids = key.split(',');
    const parts: string[][] = [];
    for (let i = 0; i < ids.length; i += 500) parts.push(ids.slice(i, i + 500));
    Promise.all(parts.map(read)).then(
      results => { if (active) setState({ figures: results.flatMap(result => result.figures), loading: false, error: '' }); },
      error => { if (active) setState({ figures: [], loading: false, error: error instanceof Error ? error.message : 'تعذر تحميل أرقام الحساب.' }); },
    );
    return () => { active = false; };
  }, [key, read, revision]);
  return state;
}
