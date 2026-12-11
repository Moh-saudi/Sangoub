import { formatEGP } from '../../utils/orderCalculations';
import { storeDeliveryFee } from '../../utils/deliveryPricing';
import type { Store } from '../../types';

/** Delivery text for a store card: the store's own delivery fee. */
export function useStoreDeliveryText(store: Store | null | undefined, withWord = true): string | null {
  if (!store) return null;
  const fee = storeDeliveryFee(store);
  if (fee === null) return null;
  if (fee === 0) return 'توصيل مجاني';
  return withWord ? `${formatEGP(fee)} توصيل` : formatEGP(fee);
}

export function StoreDeliveryText({ store }: { store: Store }) {
  return <>{useStoreDeliveryText(store)}</>;
}
