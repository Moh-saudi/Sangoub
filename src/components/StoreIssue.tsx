import { useState } from 'react';
import { operationsApi } from '../lib/operationsApi';
import { appConfirm } from '../lib/appDialog';

/**
 * What a store said is not there. The administration takes it off the order,
 * and the total with it, or answers in words.
 */
export function StoreIssue({ ticket, disabled, onAnswer, onChanged }: {
  ticket: any; disabled: boolean; onAnswer: () => void; onChanged: () => void;
}) {
  // The items the store named are ticked to begin with.
  const named = ticket.issue.replace(/^مش موجود:\s*/, '').split('، ');
  const [picked, setPicked] = useState<string[]>(() => ticket.items
    .filter((item: any) => named.includes(`${item.quantity} ${item.product.name}`)).map((item: any) => item.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = picked.length === ticket.items.length;

  async function remove() {
    const request = { action: 'remove-missing-items', orderId: ticket.orderId, storeId: ticket.storeId, itemIds: picked };
    setBusy(true);
    setError('');
    try {
      const bill = await operationsApi('operations', { ...request, preview: true });
      const agreed = await appConfirm({
        tone: 'warning', eyebrow: `طلب #${ticket.orderNumber}`, title: 'تحذف الأصناف وتعدّل الإجمالي؟',
        description: `هيتحذف: ${bill.names}. الإجمالي هيبقى ${bill.total} ج.م بدل ${bill.oldTotal} ج.م، والعميل والمتجر هيوصلهم إشعار. الحذف ما بيرجعش.`,
        confirmLabel: 'احذف وعدّل الإجمالي',
      });
      if (!agreed) return;
      await operationsApi('operations', { ...request, expectedTotal: bill.total });
      onChanged();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ops-warning">
      <strong>{ticket.storeName}، طلب <bdi>#{ticket.orderNumber}</bdi></strong>
      <p>{ticket.issue}</p>
      <fieldset className="my-2 space-y-1" disabled={busy || disabled}>
        <legend className="text-xs font-bold">الأصناف اللي هتتحذف</legend>
        {ticket.items.map((item: any) => (
          <label key={item.id} className="flex items-center gap-2 min-h-9 text-sm cursor-pointer">
            <input type="checkbox" checked={picked.includes(item.id)}
              onChange={event => setPicked(list => event.target.checked ? [...list, item.id] : list.filter(id => id !== item.id))} />
            <span>{item.quantity} × {item.product.name}</span>
          </label>
        ))}
      </fieldset>
      {all && <p>كل الأصناف مختارة. لو مفيش حاجة موجودة، الغي الطلب.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || disabled || !picked.length || all} onClick={() => void remove()}
          className="h-10 px-4 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer">
          احذف وعدّل الإجمالي
        </button>
        <button type="button" disabled={busy || disabled} onClick={onAnswer}
          className="h-10 px-4 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-bold cursor-pointer">
          سجّل رد من غير حذف
        </button>
      </div>
    </div>
  );
}
