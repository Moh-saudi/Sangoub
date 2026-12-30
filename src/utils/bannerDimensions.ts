export const SLIDER_BANNER_SPEC = {
  recommendedWidth: 1600,
  recommendedHeight: 800,
  altRecommendedWidth: 1200,
  altRecommendedHeight: 600,
  aspectRatio: 2,
  minWidth: 800,
  minHeight: 400,
  minAspectRatio: 1.85,
  maxAspectRatio: 2.15,
  maxFileSizeBytes: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
} as const;

export interface BannerMetadataValidationResult {
  valid: boolean;
  error?: string;
}

export interface BannerDimensionsValidationResult {
  valid: boolean;
  width: number;
  height: number;
  ratio: number;
  error?: string;
}

export function validateBannerFileMetadata(file: {
  type: string;
  size: number;
}): BannerMetadataValidationResult {
  const mimeType = (file.type || '').trim().toLowerCase();
  if (
    mimeType.length > 0 &&
    !(SLIDER_BANNER_SPEC.allowedMimeTypes as readonly string[]).includes(mimeType)
  ) {
    return {
      valid: false,
      error: 'صيغة الصورة غير مدعومة للبانر. الصيغ المقبولة فقط: JPG أو PNG أو WebP.',
    };
  }

  if (file.size > SLIDER_BANNER_SPEC.maxFileSizeBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      error: `حجم الصورة (${sizeMb} ميجا) يتجاوز الحد الأقصى المسموح به (5 ميجا).`,
    };
  }

  return { valid: true };
}

export function validateBannerDimensions(
  width: number,
  height: number,
): BannerDimensionsValidationResult {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return {
      valid: false,
      width,
      height,
      ratio: 0,
      error: 'تعذر قراءة أبعاد الصورة. تأكد من أن الملف صورة صالحة.',
    };
  }

  const ratio = width / height;
  const spec = SLIDER_BANNER_SPEC;

  if (width < spec.minWidth || height < spec.minHeight) {
    return {
      valid: false,
      width,
      height,
      ratio,
      error: `مقاس الصورة (${width}×${height}) أصغر من الحد الأدنى المطلوب (${spec.minWidth}×${spec.minHeight}). المقاس المثالي: ${spec.recommendedWidth}×${spec.recommendedHeight} أو ${spec.altRecommendedWidth}×${spec.altRecommendedHeight} (نسبة 2:1).`,
    };
  }

  if (ratio < spec.minAspectRatio || ratio > spec.maxAspectRatio) {
    return {
      valid: false,
      width,
      height,
      ratio,
      error: `أبعاد الصورة (${width}×${height} — نسبة ${ratio.toFixed(2)}:1) لا تطابق نسبة السلايدر الثابتة 2:1. يرجى رفع تصميم بمقاس ${spec.recommendedWidth}×${spec.recommendedHeight} أو ${spec.altRecommendedWidth}×${spec.altRecommendedHeight}.`,
    };
  }

  return { valid: true, width, height, ratio };
}

export function readImageFileDimensions(
  file: File,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('تعذر قراءة أبعاد الصورة. تأكد من أن الملف صورة صالحة وغير تالفة.'));
    };
    img.src = objectUrl;
  });
}

export function readImageUrlDimensions(
  url: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      reject(new Error('تعذر تحميل الصورة للتحقق من أبعادها.'));
    };
    img.src = url;
  });
}
