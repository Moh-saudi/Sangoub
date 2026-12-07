import { useLayoutEffect, useRef, useState } from 'react';

export type VoltDraftPoint = { address: string; latitude: number; longitude: number };
export type VoltShoppingDraft = { text: string; reviewing: boolean; choices: Record<number, string> };
export type VoltCourierDraft = {
  pickup?: VoltDraftPoint;
  destination?: VoltDraftPoint;
  description: string;
  requestId?: string;
  dismissedRequestId?: string;
};
export type VoltDraft = { shopping: VoltShoppingDraft; courier: VoltCourierDraft; last?: 'shopping' | 'courier' };
export const emptyVoltDraft: VoltDraft = {
  shopping: { text: '', reviewing: false, choices: {} },
  courier: { description: '' },
};

export function voltResumeScreen(draft: VoltDraft): 'shopping' | 'courier' | undefined {
  const shopping = draft.shopping.text.trim() ? 'shopping' : undefined;
  const { pickup, destination, description, requestId } = draft.courier;
  const courier = pickup || destination || description.trim() || requestId ? 'courier' : undefined;
  return draft.last === 'courier' ? courier || shopping : shopping || courier;
}

function readDraft(key: string): VoltDraft | undefined {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) || 'null') as VoltDraft | null;
    if (typeof draft?.shopping?.text === 'string' && typeof draft.courier?.description === 'string') return draft;
  } catch {}
}

export function useVoltDraft(userId?: string) {
  const key = `sangoub_volt_draft_v1:${userId || 'guest'}`;
  const [snapshot, setSnapshot] = useState(() => ({ key, draft: readDraft(key) ?? emptyVoltDraft }));
  const current = useRef(snapshot);
  const draft = snapshot.key === key ? snapshot.draft : readDraft(key) ?? emptyVoltDraft;

  useLayoutEffect(() => {
    if (current.current.key === key) return;
    const previous = current.current;
    const guest = previous.key.endsWith(':guest');
    const next = readDraft(key) ?? (guest ? previous.draft : emptyVoltDraft);
    current.current = { key, draft: next };
    setSnapshot(current.current);
    try {
      if (guest) {
        sessionStorage.setItem(key, JSON.stringify(next));
        sessionStorage.removeItem(previous.key);
      }
    } catch {}
  }, [key]);

  function updateDraft(update: (draft: VoltDraft) => VoltDraft) {
    if (current.current.key !== key) return;
    const next = update(current.current.draft);
    current.current = { key, draft: next };
    setSnapshot(current.current);
    try {
      if (voltResumeScreen(next)) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {}
  }

  return { draft, updateDraft };
}
