import React, { useState, useEffect } from 'react';
import { 
  FileText, 
  ShieldCheck, 
  Briefcase, 
  ArrowRight, 
  Bike, 
  ChefHat, 
  Headset, 
  ArrowLeft
} from 'lucide-react';
import {
  LEGAL_COMPANY,
  LEGAL_DOCUMENTS,
  type LegalBlock,
  type LegalDocument,
  type LegalItem,
} from '../../legal/legalContent';

/** Links the official email address and phone numbers inside legal text. */
const linkify = (text: string): React.ReactNode[] => {
  const tokens = [LEGAL_COMPANY.email, ...LEGAL_COMPANY.phones];
  const pattern = new RegExp(`(${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
  return text.split(pattern).map((part, index) => {
    if (part === LEGAL_COMPANY.email) {
      return <a key={index} href={`mailto:${part}`} className="font-mono underline">{part}</a>;
    }
    if ((LEGAL_COMPANY.phones as readonly string[]).includes(part)) {
      return <a key={index} href={`tel:+2${part}`} className="font-mono underline" dir="ltr">{part}</a>;
    }
    return part;
  });
};

const LegalItemView: React.FC<{ item: LegalItem }> = ({ item }) =>
  typeof item === 'string' ? (
    <li>{linkify(item)}</li>
  ) : (
    <li>
      <strong className="text-[#111827]">{item.lead}</strong> {linkify(item.text)}
    </li>
  );

const LegalBlockView: React.FC<{ block: LegalBlock }> = ({ block }) => {
  if (typeof block === 'string') return <p>{linkify(block)}</p>;
  if ('list' in block) {
    return (
      <ul className="list-disc pr-5 space-y-1.5">
        {block.list.map((item, index) => <LegalItemView key={index} item={item} />)}
      </ul>
    );
  }
  if ('note' in block) {
    return (
      <p className="p-4 rounded-xl bg-orange-50/60 border border-orange-100 text-slate-700">
        {linkify(block.note)}
      </p>
    );
  }
  return (
    <a href={block.link.href} className="inline-flex text-[#FF5900] font-bold underline">
      {block.link.text}
    </a>
  );
};

const LegalDocumentView: React.FC<{ doc: LegalDocument }> = ({ doc }) => (
  <div className="bg-white rounded-2xl border border-[#E5E7EB] p-5 sm:p-8 space-y-6 shadow-xs animate-in fade-in duration-150">
    <div className="border-b border-[#E5E7EB] pb-4 space-y-2">
      <div className={`flex items-center gap-1.5 text-xs font-bold ${doc.key === 'terms' ? 'text-[#FF5900]' : 'text-emerald-600'}`}>
        {doc.key === 'terms' ? <FileText size={15} /> : <ShieldCheck size={16} />}
        <span>آخر تحديث: {doc.updated}</span>
      </div>
      <h1 className="text-xl sm:text-2xl font-black text-[#111827]">{doc.title}</h1>
      {doc.intro.map((paragraph, index) => (
        <p key={index} className="text-xs sm:text-sm text-[#4B5563] leading-relaxed">{linkify(paragraph)}</p>
      ))}
    </div>
    <div className="space-y-6 text-xs sm:text-sm text-[#4B5563] leading-relaxed">
      {doc.sections.map((section) => (
        <section key={section.title} id={section.id} className="space-y-2 scroll-mt-24">
          <h2 className="text-sm sm:text-base font-bold text-[#111827]">{section.title}</h2>
          {section.blocks.map((block, index) => <LegalBlockView key={index} block={block} />)}
        </section>
      ))}
    </div>
  </div>
);

interface LegalPolicyPageProps {
  initialTab?: 'terms' | 'privacy' | 'careers';
  onBackToHome: () => void;
}

export const LegalPolicyPage: React.FC<LegalPolicyPageProps> = ({ 
  initialTab = 'terms', 
  onBackToHome 
}) => {
  const [activeTab, setActiveTab] = useState<'terms' | 'privacy' | 'careers'>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [initialTab]);

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 sm:py-10" dir="rtl">
      {/* Back to Home & Tab Navigation Bar */}
      <div className="flex items-center justify-between gap-3 mb-6 flex-wrap">
        <button
          onClick={onBackToHome}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#6B7280] hover:text-[#111827] bg-white border border-[#E5E7EB] rounded-xl hover:bg-gray-50 transition-colors shadow-2xs"
        >
          <ArrowRight size={15} />
          <span>العودة للمتجر</span>
        </button>

        {/* Minimal Navigation Tabs */}
        <div className="inline-flex p-1 bg-[#F3F4F6] rounded-xl border border-[#E5E7EB] text-xs font-bold">
          <button
            onClick={() => setActiveTab('terms')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              activeTab === 'terms'
                ? 'bg-white text-[#FF5900] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            الشروط والأحكام
          </button>
          <button
            onClick={() => setActiveTab('privacy')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              activeTab === 'privacy'
                ? 'bg-white text-[#FF5900] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            سياسة الخصوصية
          </button>
          <button
            onClick={() => setActiveTab('careers')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              activeTab === 'careers'
                ? 'bg-white text-[#FF5900] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            الوظائف
          </button>
        </div>
      </div>

      {(activeTab === 'terms' || activeTab === 'privacy') && (
        <LegalDocumentView doc={LEGAL_DOCUMENTS[activeTab]} />
      )}

      {/* 3. CAREERS */}
      {activeTab === 'careers' && (
        <div className="bg-white rounded-2xl border border-[#E5E7EB] p-5 sm:p-8 space-y-6 shadow-xs animate-in fade-in duration-150">
          <div className="border-b border-[#E5E7EB] pb-4 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#FF5900]">
              <Briefcase size={16} />
              <span>فرص العمل والانضمام</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-[#111827]">
              انضم إلى فريق سنجوب
            </h1>
            <p className="text-xs text-[#6B7280]">
              فرص عمل مستمرة في التوصيل، التشغيل، وخدمة العملاء لعام 2026.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-[#FFF2EC] text-[#FF5900] flex items-center justify-center mb-2.5">
                  <Bike size={18} />
                </div>
                <h3 className="text-sm font-bold text-[#111827]">فريق كباتن التوصيل</h3>
                <p className="text-xs text-[#6B7280] mt-1">توصيل الطلبات باحترافية وسرعة داخل نطاق الخدمة.</p>
              </div>
              <a
                href="https://wa.me/201029613338?text=%D9%85%D8%B1%D8%AD%D8%A8%D9%8B%D8%A7%D8%8C%20%D8%A3%D9%88%D8%AF%20%D8%A7%D9%84%D8%A7%D9%86%D8%B6%D9%85%D8%A7%D9%85%20%D9%84%D9%81%D8%B1%D9%8A%D9%82%20%D9%83%D8%A8%D8%A7%D8%AA%D9%86%20%D8%A7%D9%84%D8%AA%D9%88%D8%B5%D9%8A%D9%84%20%D9%81%D9%8A%20%D8%B3%D9%86%D8%AC%D9%88%D8%A8"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center justify-between text-xs font-bold text-[#FF5900] hover:underline"
              >
                <span>تقديم عبر واتساب</span>
                <ArrowLeft size={14} />
              </a>
            </div>

            <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-[#ECFDF5] text-[#059669] flex items-center justify-center mb-2.5">
                  <ChefHat size={18} />
                </div>
                <h3 className="text-sm font-bold text-[#111827]">فريق المطبخ والتجهيز</h3>
                <p className="text-xs text-[#6B7280] mt-1">تنسيق وتجهيز طلبات المطاعم والشركاء المعتمدين.</p>
              </div>
              <a
                href="https://wa.me/201029613338?text=%D9%85%D8%B1%D8%AD%D8%A8%D9%8B%D8%A7%D8%8C%20%D8%A3%D9%88%D8%AF%20%D8%A7%D9%84%D8%A7%D9%86%D8%B6%D9%85%D8%A7%D9%85%20%D9%84%D9%81%D8%B1%D9%8A%D9%82%20%D8%A7%D9%84%D8%AA%D8%AC%D9%87%D9%8A%D8%B2%20%D9%81%D9%8A%20%D8%B3%D9%86%D8%AC%D9%88%D8%A8"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center justify-between text-xs font-bold text-[#059669] hover:underline"
              >
                <span>تقديم عبر واتساب</span>
                <ArrowLeft size={14} />
              </a>
            </div>

            <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center mb-2.5">
                  <Headset size={18} />
                </div>
                <h3 className="text-sm font-bold text-[#111827]">فريق التشغيل والدعم</h3>
                <p className="text-xs text-[#6B7280] mt-1">متابعة العمليات الميدانية وخدمة العملاء والشركاء.</p>
              </div>
              <a
                href="https://wa.me/201029613338?text=%D9%85%D8%B1%D8%AD%D8%A8%D9%8B%D8%A7%D8%8C%20%D8%A3%D9%88%D8%AF%20%D8%A7%D9%84%D8%A7%D9%86%D8%B6%D9%85%D8%A7%D9%85%20%D9%84%D9%81%D8%B1%D9%8A%D9%82%20%D8%A7%D9%84%D8%AA%D8%B4%D8%BA%D9%8A%D9%84%20%D9%81%D9%8A%20%D8%B3%D9%86%D8%AC%D9%88%D8%A8"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center justify-between text-xs font-bold text-[#2563EB] hover:underline"
              >
                <span>تقديم عبر واتساب</span>
                <ArrowLeft size={14} />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
