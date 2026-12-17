import React, { useMemo } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  HelpCircle,
  MapPin,
  ShoppingBag,
  Sparkles,
  Store as StoreIcon,
  Truck,
} from 'lucide-react';
import {
  BRAND_SEO_NAME,
  SEO_AREA_PAGES,
  getSeoAreaBySlug,
} from '../../constants/seoAreas';
import { getStoreLogo, getStoreSlug } from '../../utils/storeAssets';
import { useStore } from '../context/StoreContext';

interface AreaLandingPageProps {
  slug: string;
  onBackToHome: () => void;
  onOpenAreaModal: () => void;
}

export const AreaLandingPage: React.FC<AreaLandingPageProps> = ({
  slug,
  onBackToHome,
  onOpenAreaModal,
}) => {
  const { stores, navigate } = useStore();
  const area = useMemo(() => getSeoAreaBySlug(slug) || SEO_AREA_PAGES[0], [slug]);

  const activeStores = useMemo(
    () => stores.filter((s) => !s.archived && s.id && s.name).slice(0, 8),
    [stores]
  );

  const otherAreas = useMemo(
    () => SEO_AREA_PAGES.filter((item) => item.slug !== area.slug),
    [area.slug]
  );

  const handleLinkClick = (path: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    navigate(path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-[#F7F7F8] text-[#111827] pb-16" dir="rtl">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 sm:pt-8 space-y-6">
        {/* Breadcrumb */}
        <nav aria-label="مسار الصفحة" className="flex items-center gap-2 text-xs text-[#6B7280] flex-wrap">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onBackToHome();
            }}
            className="inline-flex items-center gap-1 hover:text-[#FF5900] font-bold transition-colors"
          >
            <ArrowRight size={14} aria-hidden="true" />
            <span>{BRAND_SEO_NAME}</span>
          </a>
          <span>/</span>
          <a
            href="/stores"
            onClick={handleLinkClick('/stores')}
            className="hover:text-[#FF5900] font-medium transition-colors"
          >
            مناطق التوصيل
          </a>
          <span>/</span>
          <span className="font-black text-[#15323E]">{area.shortLabel}</span>
        </nav>

        {/* Hero Section */}
        <section className="rounded-3xl bg-gradient-to-br from-[#15323E] via-[#1B4252] to-[#0F2630] text-white p-6 sm:p-8 shadow-sm">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-[#FFD5BE] mb-4">
            <MapPin size={14} aria-hidden="true" />
            <span>تغطية مباشرة · {area.shortLabel}</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-black leading-snug mb-3">{area.h1}</h1>
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-3xl mb-6">
            {area.subtitle}
          </p>

          <div className="flex flex-wrap items-center gap-3 mb-6">
            <a
              href="/stores"
              onClick={handleLinkClick('/stores')}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#FF5900] hover:bg-[#E04E00] text-white px-5 py-3 text-sm font-black shadow-sm transition-colors"
            >
              <ShoppingBag size={17} aria-hidden="true" />
              <span>تصفح المتاجر واطلب الآن</span>
            </a>
            <button
              type="button"
              onClick={onOpenAreaModal}
              className="inline-flex items-center gap-2 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white px-5 py-3 text-sm font-bold transition-colors cursor-pointer"
            >
              <MapPin size={17} aria-hidden="true" />
              <span>تحديد موقعك على الخريطة</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-4 border-t border-white/15">
            {area.highlights.map((highlight) => (
              <div key={highlight} className="flex items-start gap-2 text-xs sm:text-sm text-slate-100">
                <CheckCircle2 size={16} className="text-[#FF8A4C] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{highlight}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Popular Requests & Target Audience */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2 bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-2xs">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles size={18} className="text-[#FF5900]" aria-hidden="true" />
              <h2 className="text-base sm:text-lg font-black text-[#111827]">
                الأكثر طلباً في {area.shortLabel}
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {area.popularRequests.map((req) => (
                <a
                  key={req}
                  href="/stores"
                  onClick={handleLinkClick('/stores')}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] hover:border-[#FF5900] hover:bg-[#FFF7F2] px-3.5 py-3 text-xs sm:text-sm font-bold text-[#1F2937] transition-colors"
                >
                  <span>{req}</span>
                  <ChevronLeft size={15} className="text-[#FF5900] shrink-0" aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-2xs flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Truck size={18} className="text-[#15323E]" aria-hidden="true" />
                <h2 className="text-base font-black text-[#111827]">لمن هذه الخدمة؟</h2>
              </div>
              <p className="text-xs sm:text-sm text-[#4B5563] leading-relaxed">
                {area.targetAudience}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {area.areaNames.map((name) => (
                <span
                  key={name}
                  className="rounded-lg bg-[#F3F4F6] text-[#374151] px-2.5 py-1 text-[11px] font-bold"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Active Stores */}
        {activeStores.length > 0 && (
          <section className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <StoreIcon size={18} className="text-[#FF5900]" aria-hidden="true" />
                <h2 className="text-base sm:text-lg font-black text-[#111827]">
                  المتاجر المتاحة للتوصيل إلى {area.shortLabel}
                </h2>
              </div>
              <a
                href="/stores"
                onClick={handleLinkClick('/stores')}
                className="text-xs font-black text-[#FF5900] hover:underline"
              >
                عرض الكل
              </a>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {activeStores.map((store) => {
                const storePath = `/stores/${encodeURIComponent(getStoreSlug(store))}`;
                return (
                  <a
                    key={store.id}
                    href={storePath}
                    onClick={handleLinkClick(storePath)}
                    className="flex items-center gap-3 rounded-xl border border-[#E5E7EB] p-3 hover:border-[#FF5900] hover:bg-[#FFF9F6] transition-colors"
                  >
                    <img
                      src={getStoreLogo(store)}
                      alt={store.name}
                      className="w-11 h-11 rounded-xl object-cover shrink-0 border border-[#F3F4F6]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-black text-[#111827] truncate">
                        {store.name}
                      </p>
                      <p className="text-[11px] text-[#6B7280] truncate">
                        {store.locationInDistrict || store.preciseAddress || 'توصيل سريع بالعاصمة'}
                      </p>
                    </div>
                  </a>
                );
              })}
            </div>
          </section>
        )}

        {/* FAQs */}
        <section className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-2xs">
          <div className="flex items-center gap-2 mb-4">
            <HelpCircle size={18} className="text-[#FF5900]" aria-hidden="true" />
            <h2 className="text-base sm:text-lg font-black text-[#111827]">
              الأسئلة الشائعة حول التوصيل في {area.shortLabel}
            </h2>
          </div>
          <div className="space-y-3">
            {area.faqs.map((faq) => (
              <div
                key={faq.question}
                className="rounded-xl border border-[#F3F4F6] bg-[#F9FAFB] p-4"
              >
                <h3 className="text-xs sm:text-sm font-black text-[#15323E] mb-1.5">
                  {faq.question}
                </h3>
                <p className="text-xs sm:text-sm text-[#4B5563] leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Cross-links to other areas */}
        <section className="bg-white rounded-2xl border border-[#E5E7EB] p-5 shadow-2xs">
          <h2 className="text-sm font-black text-[#111827] mb-3">
            مناطق أخرى يغطيها {BRAND_SEO_NAME}
          </h2>
          <div className="flex flex-wrap gap-2">
            {otherAreas.map((other) => (
              <a
                key={other.slug}
                href={other.path}
                onClick={handleLinkClick(other.path)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] hover:border-[#FF5900] hover:text-[#FF5900] px-3.5 py-2 text-xs font-bold text-[#374151] transition-colors"
              >
                <MapPin size={13} aria-hidden="true" />
                <span>{other.shortLabel}</span>
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
