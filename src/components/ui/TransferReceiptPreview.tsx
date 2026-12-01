import { useState } from 'react';
import { authenticatedApi } from '../../lib/authenticatedApi';

export function TransferReceiptPreview({ orderId, admin = false }: { orderId: string; admin?: boolean }) {
  const [preview, setPreview] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function open() {
    if (loading) return;
    if (preview) {
      setPreview('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await authenticatedApi(admin ? '/api/admin-data' : '/api/orders', { action: 'view-transfer-receipt', orderId });
      if (typeof result.receipt !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(result.receipt)) {
        throw new Error('إيصال التحويل غير متاح.');
      }
      setPreview(result.receipt);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'تعذر تحميل الإيصال.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="border-t border-slate-100 pt-2">
      <button type="button" onClick={() => void open()} disabled={loading} aria-expanded={Boolean(preview)} className="text-xs font-bold text-purple-700 disabled:opacity-60">
        {loading ? 'جارٍ تحميل الإيصال…' : preview ? 'إخفاء الإيصال' : 'عرض إيصال التحويل'}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error}</p>}
      {preview && <img src={preview} alt="إيصال التحويل" className="mt-2 max-h-96 max-w-full rounded-lg object-contain" />}
    </div>
  );
}
