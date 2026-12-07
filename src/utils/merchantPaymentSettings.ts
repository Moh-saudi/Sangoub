import { authenticatedApi } from '../lib/authenticatedApi';
import { instapayPaymentLink } from '../lib/instapayPaymentLink';

export interface MerchantPaymentInfo {
  instapayHandle: string;
  walletPhone: string;
  instapayLink: string;
}

export const emptyMerchantPaymentSettings: MerchantPaymentInfo = {
  instapayHandle: '',
  walletPhone: '',
  instapayLink: '',
};

export async function loadMerchantPaymentSettings(storeId: string): Promise<{
  settings: MerchantPaymentInfo;
  restoredFromBrowser: boolean;
}> {
  const result = await authenticatedApi('/api/admin-data', { action: 'transfer-settings', storeId });
  if (result.settings) return { settings: result.settings, restoredFromBrowser: false };
  if (result.settings !== null) throw new Error('تعذر تحميل إعدادات التحويل.');

  // One-time prefill for a real link entered in the old dashboard.
  try {
    const legacy = JSON.parse(localStorage.getItem('sangoub_merchants_payment_settings_v1') || '{}')[storeId];
    const link = instapayPaymentLink(legacy?.instapayLink);
    if (link) {
      return {
        settings: { ...emptyMerchantPaymentSettings, instapayLink: link },
        restoredFromBrowser: true,
      };
    }
  } catch {
    // There may be no local settings on this browser.
  }
  return { settings: { ...emptyMerchantPaymentSettings }, restoredFromBrowser: false };
}

export async function getMerchantPaymentSettings(storeId: string): Promise<MerchantPaymentInfo> {
  return (await loadMerchantPaymentSettings(storeId)).settings;
}

export async function updateMerchantPaymentSettings(storeId: string, settings: MerchantPaymentInfo) {
  const result = await authenticatedApi('/api/admin-data', { action: 'transfer-settings', storeId, settings });
  if (result.ok !== true) throw new Error('تعذر تأكيد حفظ إعدادات التحويل.');
}
