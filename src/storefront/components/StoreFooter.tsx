import React from 'react';
import { useStore } from '../context/StoreContext';
import { BRAND } from '../../brand';
import { SEO_AREA_PAGES } from '../../constants/seoAreas';

export const StoreFooter: React.FC = () => {
  const { navigate } = useStore();

  const handleNav = (path: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    navigate(path);
  };

  return (
    <footer className="bg-white border-t border-[#E5E7EB] text-[#6B7280] text-[11px] py-4 select-none" dir="rtl">
      <div className="sg-container px-4 sm:px-6 space-y-2.5">
        {/* Crawl-friendly Delivery Zones Links */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap justify-center pb-2.5 border-b border-[#F3F4F6]">
          <span className="font-bold text-[#15323E]">مناطق التوصيل:</span>
          {SEO_AREA_PAGES.map((area, index) => (
            <React.Fragment key={area.slug}>
              {index > 0 && <span className="text-[#D1D5DB]">·</span>}
              <a
                href={area.path}
                onClick={handleNav(area.path)}
                className="text-[#6B7280] hover:text-[#FF5900] transition-colors font-medium"
              >
                {area.shortLabel}
              </a>
            </React.Fragment>
          ))}
          <span className="text-[#D1D5DB]">·</span>
          <a
            href="/stores"
            onClick={handleNav('/stores')}
            className="text-[#6B7280] hover:text-[#FF5900] transition-colors font-medium"
          >
            كل المتاجر
          </a>
          <span className="text-[#D1D5DB]">·</span>
          <a
            href="/offers"
            onClick={handleNav('/offers')}
            className="text-[#6B7280] hover:text-[#FF5900] transition-colors font-medium"
          >
            العروض
          </a>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          {/* Copyright & Entity */}
          <div className="text-[11px] text-[#9CA3AF] order-2 sm:order-1">
            © 2026 سنجوب توصيل العاصمة · شركة ميسك للتكنولوجيا
          </div>

          {/* Clean Footer Links */}
          <div className="flex items-center gap-2 sm:gap-3 text-[11px] flex-wrap justify-center order-1 sm:order-2">
            <a
              href={`tel:${BRAND.supportPhonePrimaryIntl}`}
              dir="ltr"
              className="text-[#6B7280] hover:text-[#FF5900] transition-colors font-mono"
            >
              {BRAND.supportPhonePrimary}
            </a>
            <span className="text-[#D1D5DB]">·</span>
            <a
              href={`tel:${BRAND.supportPhoneSecondaryIntl}`}
              dir="ltr"
              className="text-[#6B7280] hover:text-[#FF5900] transition-colors font-mono"
            >
              {BRAND.supportPhoneSecondary}
            </a>
            <span className="text-[#D1D5DB]">|</span>
            <a
              href={`mailto:${BRAND.supportEmail}`}
              className="text-[#6B7280] hover:text-[#FF5900] transition-colors font-mono"
            >
              {BRAND.supportEmail}
            </a>
            <span className="text-[#D1D5DB]">|</span>
            <a
              href={BRAND.supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#6B7280] hover:text-[#FF5900] transition-colors"
            >
              الدعم
            </a>
            <span className="text-[#D1D5DB]">|</span>
            <a
              href="/careers"
              onClick={handleNav('/careers')}
              className="text-[#6B7280] hover:text-[#FF5900] transition-colors"
            >
              الوظائف
            </a>
            <span className="text-[#D1D5DB]">|</span>
            <a
              href="/terms"
              onClick={handleNav('/terms')}
              className="text-[#6B7280] hover:text-[#FF5900] transition-colors"
            >
              الشروط والأحكام
            </a>
            <span className="text-[#D1D5DB]">|</span>
            <a
              href="/privacy"
              onClick={handleNav('/privacy')}
              className="text-[#6B7280] hover:text-[#FF5900] transition-colors"
            >
              سياسة الخصوصية
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};
