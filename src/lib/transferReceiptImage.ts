const maxReceiptBytes = 1024 * 1024;
const maxReceiptDataUrlLength = 4 * Math.ceil(maxReceiptBytes / 3) + 'data:image/jpeg;base64,'.length;

export async function compressTransferReceipt(file: File): Promise<string> {
  if (file.size > 20 * maxReceiptBytes) throw new Error('اختر صورة بحجم 20 ميغابايت أو أقل.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('اختر صورة إيصال صالحة.'); });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('تعذر تجهيز الصورة.');

    for (const maxSide of [2000, 1600, 1200]) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.88, 0.76]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.startsWith('data:image/jpeg;base64,') && dataUrl.length <= maxReceiptDataUrlLength) {
          const encoded = dataUrl.slice('data:image/jpeg;base64,'.length);
          const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
          if ((encoded.length / 4) * 3 - padding <= maxReceiptBytes) return dataUrl;
        }
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error('تعذر ضغط الصورة. اختر لقطة أوضح وأصغر.');
}
