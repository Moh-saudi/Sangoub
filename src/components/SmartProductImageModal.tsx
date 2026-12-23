import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Sparkles,
  Loader2,
  Search,
  ExternalLink,
  Upload,
  Database,
  Globe,
  Check,
} from 'lucide-react';
import type { Product } from '../types';
import { searchImagesForProduct, resolveProductCategory, type ImageCandidate } from '../utils/productImageFinder';
import { ProductGalleryModal } from './ProductGalleryModal';
import { MerchantModal } from './ui/MerchantModal';
import { uploadCatalogImage, validateCatalogImage } from '../lib/catalogImages';

interface SmartProductImageModalProps {
  product: Product | null;
  onClose: () => void;
  onSelectImage: (productId: string, imageUrl: string) => Promise<void>;
}

export function SmartProductImageModal({
  product,
  onClose,
  onSelectImage,
}: SmartProductImageModalProps) {
  const [candidates, setCandidates] = useState<ImageCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [savingUrl, setSavingUrl] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [directUrl, setDirectUrl] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!product) return;
    setSearchTerm(product.name);
    performSearch(product.name);
  }, [product?.id, product?.name]);

  async function performSearch(query: string) {
    if (!query.trim()) return;
    setLoading(true);
    setUploadError('');
    try {
      const results = await searchImagesForProduct(query.trim());
      setCandidates(results);
    } catch (err) {
      console.warn('Failed searching images:', err);
    } finally {
      setLoading(false);
    }
  }

  if (!product) return null;

  async function handleApply(url: string) {
    const cleanUrl = url.trim();
    if (!cleanUrl || !product) return;
    setSavingUrl(cleanUrl);
    try {
      await onSelectImage(product.id, cleanUrl);
      onClose();
    } catch (err) {
      console.error('Failed applying image:', err);
      setUploadError('تعذر حفظ الصورة، يرجى المحاولة مرة أخرى.');
    } finally {
      setSavingUrl(null);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      validateCatalogImage(file);
    } catch (err: any) {
      setUploadError(err.message);
      return;
    }

    setUploading(true);
    setUploadError('');
    try {
      // Stored in R2 and linked by address, never saved as text in the
      // product row, which would slow every menu that lists it.
      const { url } = await uploadCatalogImage('products', product!.id, file);
      await handleApply(url);
    } catch (err: any) {
      setUploadError(err?.message || 'تعذر رفع الصورة، حاول مرة أخرى.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  const googleImagesUrl = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(
    searchTerm.trim() || product.name
  )}`;

  return (
    <>
      <MerchantModal
        onClose={onClose}
        title="البحث عن صورة للمنتج"
        subtitle={product.name}
        icon={<Sparkles size={16} />}
        size="4xl"
        busy={savingUrl !== null || uploading}
        footer={
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            إغلاق
          </button>
        }
      >
          {/* Search */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              performSearch(searchTerm);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="اكتب اسم الصنف للبحث عنه"
                aria-label="اسم الصنف للبحث"
                className="w-full h-9 pr-9 pl-8 bg-white border border-slate-200 rounded-xl text-[13px] font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="مسح"
                  aria-label="مسح"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={loading || !searchTerm.trim()}
              className="h-9 px-4 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-50 shrink-0 flex items-center gap-1.5 active:scale-[0.97]"
            >
              {loading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
              <span>بحث</span>
            </button>
          </form>

          {/* Other ways to set the image */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsGalleryOpen(true)}
              className="h-8 px-3 bg-white hover:bg-orange-50 border border-slate-200 rounded-lg text-xs text-slate-700 font-bold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Sparkles size={13} className="text-[#FF5900]" />
              <span>معرض الأصناف</span>
            </button>
            <a
              href={googleImagesUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3 bg-white hover:bg-sky-50 border border-slate-200 rounded-lg text-xs text-slate-700 font-bold transition-colors flex items-center gap-1.5"
              title="يفتح بحث صور جوجل في نافذة جديدة"
            >
              <Globe size={13} className="text-sky-600" />
              <span>صور Google</span>
              <ExternalLink size={11} className="text-slate-400" />
            </a>
            <input
              type="file"
              ref={fileInputRef}
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="h-8 px-3 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 font-bold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-wait"
            >
              {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} className="text-slate-500" />}
              <span>{uploading ? 'جارٍ الرفع…' : 'رفع من جهازك'}</span>
            </button>
            <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
              <input
                type="url"
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                placeholder="أو الصق رابط صورة"
                aria-label="رابط صورة"
                dir={directUrl ? 'ltr' : 'rtl'}
                className="flex-1 min-w-0 h-8 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 text-right placeholder:text-slate-400 focus:outline-none focus:border-amber-500 transition-colors"
              />
              <button
                type="button"
                disabled={!directUrl.trim() || savingUrl !== null}
                onClick={() => handleApply(directUrl)}
                className="h-8 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-colors disabled:opacity-30 cursor-pointer shrink-0"
              >
                تطبيق
              </button>
            </div>
          </div>

          {uploadError && (
            <p className="text-xs text-rose-700 bg-rose-50 px-3 py-2 rounded-lg border border-rose-200 font-bold">
              {uploadError}
            </p>
          )}

          {/* Results */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700">صور مقترحة</span>
              {!loading && candidates.length > 0 && (
                <span className="text-[11px] text-slate-500">{candidates.length} صورة · اضغط على الصورة لاختيارها</span>
              )}
            </div>

            {loading ? (
              <div className="py-10 flex flex-col items-center justify-center text-slate-500 gap-2">
                <Loader2 size={22} className="animate-spin text-amber-600" />
                <span className="text-xs font-bold">جارٍ البحث عن صور مطابقة…</span>
              </div>
            ) : candidates.length === 0 ? (
              <div className="py-8 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/60">
                <p className="text-xs font-bold text-slate-700">لم نجد صورة مطابقة لهذا الاسم.</p>
                <p className="text-[11px] text-slate-500 mt-1">جرّب اسمًا أقصر، أو ارفع صورة من جهازك، أو ابحث في صور Google.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
                {candidates.map((cand, idx) => {
                  let sourceTag = '';
                  let cleanName = cand.label;
                  if (cand.label.startsWith('من الأصناف المعتمدة:')) {
                    sourceTag = 'معتمد';
                    cleanName = cand.label.replace(/^من الأصناف المعتمدة:\s*/, '');
                  } else if (cand.label.startsWith('من الأصناف المشابهة:')) {
                    sourceTag = 'مشابه';
                    cleanName = cand.label.replace(/^من الأصناف المشابهة:\s*/, '');
                  } else if (cand.label.startsWith('الكتالوج العام:')) {
                    sourceTag = 'كتالوج';
                    cleanName = cand.label.replace(/^الكتالوج العام:\s*/, '');
                  } else if (cand.label.startsWith('كتالوج مركزي:')) {
                    sourceTag = 'مركزي';
                    cleanName = cand.label.replace(/^كتالوج مركزي:\s*/, '');
                  }
                  const isCurrent = Boolean(product.imageUrl) && product.imageUrl === cand.url;

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={savingUrl !== null}
                      onClick={() => handleApply(cand.url)}
                      title={`اختيار: ${cleanName}`}
                      className={`group rounded-xl overflow-hidden bg-white border text-right flex flex-col cursor-pointer transition-[border-color,box-shadow] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 hover:border-amber-500 hover:shadow-sm active:scale-[0.98] ${isCurrent ? 'border-amber-500 ring-1 ring-amber-500' : 'border-slate-200'}`}
                    >
                      <div className="relative aspect-square w-full bg-slate-50 overflow-hidden">
                        <img
                          src={cand.url}
                          alt={cleanName}
                          className="w-full h-full object-cover"
                          loading="lazy"
                          onError={(e) => {
                            const imgEl = e.currentTarget;
                            imgEl.style.display = 'none';
                            const parent = imgEl.parentElement;
                            if (parent && !parent.querySelector('.img-broken-badge')) {
                              const fallback = document.createElement('span');
                              fallback.className = 'img-broken-badge absolute inset-0 flex items-center justify-center text-[10px] font-bold text-slate-400';
                              fallback.textContent = 'تعذر تحميل الصورة';
                              parent.appendChild(fallback);
                            }
                          }}
                        />
                        <span className="absolute inset-x-0 bottom-0 py-1.5 bg-amber-500/95 text-white text-[11px] font-bold text-center flex items-center justify-center gap-1 translate-y-full group-hover:translate-y-0 group-focus-visible:translate-y-0 transition-transform duration-150">
                          <Check size={12} />
                          اختيار
                        </span>
                        {isCurrent && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-amber-500 text-white text-[9px] font-bold">الحالية</span>
                        )}
                        {savingUrl === cand.url && (
                          <div className="absolute inset-0 bg-slate-900/60 flex items-center justify-center text-white text-[11px] font-bold gap-1">
                            <Loader2 size={14} className="animate-spin" />
                            <span>جارٍ الحفظ…</span>
                          </div>
                        )}
                      </div>
                      <div className="px-2 py-1.5 border-t border-slate-100">
                        <p className="text-[11px] font-bold text-slate-800 truncate">{cleanName}</p>
                        <p className="text-[10px] text-slate-400 flex items-center gap-1">
                          {cand.source === 'master_spu' && <Database size={9} />}
                          {sourceTag || 'اقتراح'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
      </MerchantModal>

      {isGalleryOpen && (
        <ProductGalleryModal
          isOpen={isGalleryOpen}
          onClose={() => setIsGalleryOpen(false)}
          onSelectImage={async (url) => {
            await handleApply(url);
          }}
          currentImageUrl={product.imageUrl}
          title={`معرض صور الأصناف - اختيار صورة لـ "${product.name}"`}
          initialSearch={searchTerm.trim() ? searchTerm.trim().split(' ')[0] : product.name.trim().split(' ')[0]}
          initialCategory={resolveProductCategory(product.category, product.name)}
        />
      )}
    </>
  );
}
