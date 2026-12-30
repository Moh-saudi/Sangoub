import { useStore } from '../context/StoreContext';
import { formatEGP } from '../../utils/orderCalculations';
import { storeDeliveryEstimate } from '../../utils/deliveryPricing';
import type { Store } from '../../types';

/**
 * Delivery text for a store card: the exact zone price for the customer's
 * address, "حسب منطقتك" before an address is chosen, or the store's own fee.
 */
export function useStoreDeliveryText(store: Store | null | undefined, withWord = true): string | null {
  const { serviceZonesConfig, serviceArea } = useStore();
  if (!store) return null;
  const estimate = storeDeliveryEstimate(serviceZonesConfig, store, serviceArea);
  if (!estimate) return null;
  if (estimate.kind === 'needs-area') return 'التوصيل حسب منطقتك';
  if (estimate.fee === 0) return 'توصيل مجاني';
  return withWord ? `${formatEGP(estimate.fee)} توصيل` : formatEGP(estimate.fee);
}

export function StoreDeliveryText({ store }: { store: Store }) {
  return <>{useStoreDeliveryText(store)}</>;
}
