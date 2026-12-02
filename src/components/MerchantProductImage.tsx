import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { getCuratedProductImageSync } from '../utils/productImageFinder';

interface MerchantProductImageProps {
  src?: string;
  name: string;
  className?: string;
}

export function MerchantProductImage({ src, name, className }: MerchantProductImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  const cleanSrc = typeof src === 'string' ? src.trim() : '';
  const curatedFallback = getCuratedProductImageSync(name);

  useEffect(() => {
    setFailedSrc(null);
    setFallbackFailed(false);
  }, [cleanSrc, name]);

  const usingPrimary = Boolean(cleanSrc && failedSrc !== cleanSrc);
  const effectiveSrc = usingPrimary
    ? cleanSrc
    : (!fallbackFailed && curatedFallback ? curatedFallback : '');

  if (!effectiveSrc) {
    return (
      <div className="merchant-product-no-image w-full h-full flex flex-col items-center justify-center gap-1 text-slate-400 bg-slate-50 select-none p-2 text-center">
        <Package size={24} strokeWidth={1.6} aria-hidden="true" />
        <span className="text-[10px] font-bold leading-tight">لا توجد صورة</span>
      </div>
    );
  }

  return (
    <img
      src={effectiveSrc}
      alt={name}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (usingPrimary) {
          setFailedSrc(cleanSrc);
        } else {
          setFallbackFailed(true);
        }
      }}
      className={className || 'merchant-product-image w-full h-full object-contain'}
    />
  );
}
