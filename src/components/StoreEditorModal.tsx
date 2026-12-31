import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Store as StoreIcon,
  X,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Image as ImageIcon,
  Save,
  Building2,
  MapPin,
  Truck,
  Percent,
  CreditCard,
  Compass,
  ExternalLink,
  UtensilsCrossed,
  Fish,
  ShoppingCart,
  Croissant,
  Coffee,
  CakeSlice,
  Pill,
  Sandwich,
  Search,
} from "lucide-react";
import type { Store, StoreCategory } from "../types";
import { storeCategories } from "../utils/catalogManagement";
import { uploadCatalogImage, validateCatalogImage } from "../lib/catalogImages";
import { emptyMerchantPaymentSettings, loadMerchantPaymentSettings, type MerchantPaymentInfo } from "../utils/merchantPaymentSettings";
import { StoreLocationPickerModal } from "./StoreLocationPickerModal";
import { filterActivityTypes } from "../utils/storeActivityTypes";

const categoryIcons: Record<StoreCategory, React.ComponentType<{ size?: number }>> = {
  restaurant: UtensilsCrossed,
  seafood: Fish,
  supermarket: ShoppingCart,
  breakfast: Croissant,
  sandwiches: Sandwich,
  cafe: Coffee,
  desserts: CakeSlice,
  pharmacy: Pill,
};

// The catalog filter list omits "sandwiches"; the editor offers every category
// the Store type accepts so the grid also fills evenly (8 choices).
const editorCategories: [StoreCategory, string][] = storeCategories.some(([id]) => id === "sandwiches")
  ? storeCategories
  : [...storeCategories, ["sandwiches", "سندوتشات وشاورما"]];

const statusOptions: { value: "open" | "busy" | "closed"; label: string; dotClass: string; activeClass: string }[] = [
  { value: "open", label: "مفتوح (يستقبل الطلبات)", dotClass: "bg-emerald-500", activeClass: "bg-emerald-50 border-emerald-500 text-emerald-800" },
  { value: "busy", label: "مشغول مؤقتاً", dotClass: "bg-amber-500", activeClass: "bg-amber-50 border-amber-500 text-amber-800" },
  { value: "closed", label: "مغلق", dotClass: "bg-slate-400", activeClass: "bg-slate-100 border-slate-400 text-slate-800" },
];

export interface StoreEditorModalProps {
  store?: Store | null;
  busy?: boolean;
  onClose: () => void;
  onSave: (payload: {
    id: string;
    name: string;
    nameEn: string;
    type: string;
    category: StoreCategory;
    status: "open" | "closed" | "busy";
    address: string;
    latitude?: number;
    longitude?: number;
    preciseAddress?: string;
    minOrder: number;
    deliveryFee: number;
    deliveryTime: string;
    commissionRate?: number;
    taxRate: number;
    taxRegistrationNumber: string;
    pricesIncludeTax: boolean;
    bannerUrl: string;
    logoUrl: string;
    paymentSettings?: MerchantPaymentInfo;
  }) => Promise<void>;
}

export function StoreEditorModal({
  store,
  busy = false,
  onClose,
  onSave,
}: StoreEditorModalProps) {
  // 1. Basic Information State
  const [name, setName] = useState(store?.name || "");
  const [nameEn, setNameEn] = useState(store?.nameEn || "");
  const [type, setType] = useState(store?.type || "سوبرماركت ومستلزمات البيت اليومية");
  const [category, setCategory] = useState<StoreCategory>(store?.category || "supermarket");
  const [status, setStatus] = useState<"open" | "closed" | "busy">(store?.status || "open");
  const [activityQuery, setActivityQuery] = useState("");
  const [activityListOpen, setActivityListOpen] = useState(false);
  const activityOptions = useMemo(
    () => filterActivityTypes(category, activityListOpen ? activityQuery : ""),
    [category, activityQuery, activityListOpen],
  );

  // 2. Location
  const [address, setAddress] = useState(store?.locationInDistrict || store?.preciseAddress || "");
  const [latitude, setLatitude] = useState<number | undefined>(
    (store as any)?.latitude ?? (store?.coordinates?.latitude ?? undefined)
  );
  const [longitude, setLongitude] = useState<number | undefined>(
    (store as any)?.longitude ?? (store?.coordinates?.longitude ?? undefined)
  );
  const [preciseAddress, setPreciseAddress] = useState<string>(store?.preciseAddress || "");
  const [showLocationPicker, setShowLocationPicker] = useState<boolean>(false);

  // 3. Delivery & Ordering Settings
  const [minOrder, setMinOrder] = useState<number>(store?.minOrder ?? 20);
  const [deliveryFee, setDeliveryFee] = useState<number>(store?.deliveryFee ?? 10);
  const [deliveryTime, setDeliveryTime] = useState(store?.deliveryTime || "15-25 دقيقة");

  // 4. Commission & Taxes
  const [commissionRate, setCommissionRate] = useState<string>(
    store?.commissionRate !== undefined && store?.commissionRate !== null ? String(store.commissionRate) : ""
  );
  const [taxRate, setTaxRate] = useState<number>(store?.taxRate ?? 0);
  const [taxRegistrationNumber, setTaxRegistrationNumber] = useState(store?.taxRegistrationNumber || "");
  const [pricesIncludeTax, setPricesIncludeTax] = useState<boolean>(store?.pricesIncludeTax !== false);

  // 5. Visual Identity (Images)
  const initialBanner = (store?.bannerUrl && store.bannerUrl.startsWith('http'))
    ? store.bannerUrl
    : (store?.banner && store.banner.startsWith('http'))
      ? store.banner
      : (store?.imageUrl && store.imageUrl.startsWith('http'))
        ? store.imageUrl
        : (store?.bannerUrl || store?.banner || store?.imageUrl || "");

  const initialLogo = (store?.logoUrl && store.logoUrl.startsWith('http'))
    ? store.logoUrl
    : (store?.logo && store.logo.startsWith('http'))
      ? store.logo
      : (store?.logoUrl || (typeof store?.logo === "string" && store.logo.length > 4 ? store.logo : "") || "");
  const [bannerUrl, setBannerUrl] = useState(initialBanner);
  const [logoUrl, setLogoUrl] = useState(initialLogo);

  // Upload States & Notices
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [bannerNotice, setBannerNotice] = useState("");
  const [logoNotice, setLogoNotice] = useState("");
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // 6. Payment Settings (InstaPay & Vodafone Cash)
  const [paymentSettings, setPaymentSettings] = useState<MerchantPaymentInfo>(emptyMerchantPaymentSettings);
  const [paymentSettingsReady, setPaymentSettingsReady] = useState(!store?.id);
  const [paymentSettingsError, setPaymentSettingsError] = useState("");
  const [paymentSettingsEdited, setPaymentSettingsEdited] = useState(false);
  const [paymentSettingsRestored, setPaymentSettingsRestored] = useState(false);

  // General States
  const [errorMsg, setErrorMsg] = useState("");
  const [saveSuccessMsg, setSaveSuccessMsg] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const storeId = store?.id;
    setPaymentSettings(emptyMerchantPaymentSettings);
    setPaymentSettingsReady(!storeId);
    setPaymentSettingsError("");
    setPaymentSettingsEdited(false);
    setPaymentSettingsRestored(false);
    if (!storeId) return;
    let cancelled = false;
    loadMerchantPaymentSettings(storeId).then(({ settings, restoredFromBrowser }) => {
      if (!cancelled) {
        setPaymentSettings(settings);
        setPaymentSettingsRestored(restoredFromBrowser);
        setPaymentSettingsReady(true);
      }
    }).catch(() => {
      if (!cancelled) setPaymentSettingsError("تعذر تحميل إعدادات التحويل. أعد فتح محرر المتجر.");
    });
    return () => { cancelled = true; };
  }, [store?.id]);

  function updatePaymentSetting(field: keyof MerchantPaymentInfo, value: string) {
    setPaymentSettingsEdited(true);
    setPaymentSettings(previous => ({ ...previous, [field]: value }));
  }

  // Close on Escape key
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy && !isSaving) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, isSaving, onClose]);

  // Unified Image Upload Handler
  async function handleImageUpload(field: "banner" | "logo", file: File) {
    try {
      validateCatalogImage(file);
      setErrorMsg("");

      if (field === "banner") {
        setIsUploadingBanner(true);
        setBannerNotice("");
      } else {
        setIsUploadingLogo(true);
        setLogoNotice("");
      }

      // Generate entity identifier for unified storage path
      const entityId = (store?.id || "store-" + Date.now()) + (field === "logo" ? "-logo" : "-banner");
      const res = await uploadCatalogImage("stores", entityId, file);

      if (res?.url) {
        if (field === "banner") {
          setBannerUrl(res.url);
          setBannerNotice("🎉 تم رفع واستبدال صورة الغلاف بنجاح!");
        } else {
          setLogoUrl(res.url);
          setLogoNotice("🎉 تم رفع واستبدال شعار المتجر بنجاح!");
        }
      }
    } catch (err: any) {
      console.error("Store image upload error:", err);
      setErrorMsg(err?.message || "تعذر رفع الصورة. تحقق من الاتصال وحجم الملف.");
    } finally {
      if (field === "banner") setIsUploadingBanner(false);
      else setIsUploadingLogo(false);
    }
  }

  // Submit Handler
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    const trimmedName = name.trim();
    const trimmedAddress = address.trim();

    if (!trimmedName) {
      setErrorMsg("يرجى إدخال اسم المتجر.");
      return;
    }
    if (!trimmedAddress) {
      setErrorMsg("يرجى إدخال عنوان المتجر داخل الحي.");
      return;
    }

    if (minOrder < 0 || minOrder > 100000) {
      setErrorMsg("الحد الأدنى للطلب يجب أن يكون بين 0 و 100,000 ج.م.");
      return;
    }
    if (deliveryFee < 0 || deliveryFee > 1000) {
      setErrorMsg("رسوم التوصيل يجب أن تكون بين 0 و 1,000 ج.م.");
      return;
    }

    let parsedComm: number | undefined = undefined;
    if (commissionRate.trim() !== "") {
      parsedComm = Number(commissionRate);
      if (!Number.isFinite(parsedComm) || parsedComm < 0 || parsedComm > 10) {
        setErrorMsg("نسبة سنجوب يجب أن تكون رقمًا بين 0 و 10 %.");
        return;
      }
    }

    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      setErrorMsg("نسبة الضريبة يجب أن تكون بين 0 و 100 %.");
      return;
    }

    if (taxRate > 0 && !taxRegistrationNumber.trim()) {
      setErrorMsg("يرجى إدخال رقم التسجيل الضريبي عند تحديد نسبة ضريبة أكبر من صفر.");
      return;
    }

    setIsSaving(true);
    setSaveSuccessMsg("");
    try {
      const storeId = store?.id || crypto.randomUUID();
      await onSave({
        id: storeId,
        name: trimmedName,
        nameEn: nameEn.trim() || trimmedName,
        type: type.trim(),
        category,
        status,
        address: trimmedAddress,
        latitude,
        longitude,
        preciseAddress: preciseAddress || trimmedAddress,
        minOrder,
        deliveryFee,
        deliveryTime: deliveryTime.trim() || "15-25 دقيقة",
        commissionRate: parsedComm,
        taxRate,
        taxRegistrationNumber: taxRegistrationNumber.trim(),
        pricesIncludeTax,
        bannerUrl: bannerUrl.trim(),
        logoUrl: logoUrl.trim(),
        paymentSettings: paymentSettingsReady && (paymentSettingsEdited || paymentSettingsRestored)
          ? paymentSettings : undefined,
      });
      setSaveSuccessMsg("🎉 تم حفظ وتحديث بيانات وشعار وغلاف المتجر بنجاح!");
      setTimeout(() => {
        onClose();
      }, 1200);
    } catch (err: any) {
      console.error("Save store error:", err);
      setErrorMsg(err?.message || "حدث خطأ أثناء حفظ بيانات المتجر.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="store-editor-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in"
      dir="rtl"
    >
      <div className="bg-white rounded-2xl max-w-4xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[94dvh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <header className="px-4 sm:px-5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
              <StoreIcon size={16} />
            </span>
            <div className="min-w-0">
              <h2 id="store-editor-title" className="text-[15px]! font-black! text-slate-900 truncate leading-tight">
                {store ? `تعديل متجر: ${store.name}` : "إضافة متجر جديد"}
              </h2>
              <p className="text-[12px]! text-slate-500 truncate leading-tight mt-0.5">البيانات، الموقع، التوصيل، العمولة، الصور والتحويل</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy || isSaving}
            aria-label="إغلاق"
            className="w-8 h-8 shrink-0 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
          >
            <X size={17} />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-5">
            {/* Basic information */}
            <EditorSection icon={Building2} title="البيانات الأساسية" id="store-basic-heading">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="store-name-ar" className={labelClass}>
                    اسم المتجر بالعربية <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="store-name-ar"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثال: سنجوب ماركت المركزي"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="store-name-en" className={labelClass}>
                    الاسم بالإنجليزية <span className="font-medium text-slate-400">(اختياري)</span>
                  </label>
                  <input
                    id="store-name-en"
                    type="text"
                    dir="ltr"
                    value={nameEn}
                    onChange={(e) => setNameEn(e.target.value)}
                    placeholder="e.g. Sangoub Central Market"
                    className={`${inputClass} text-right`}
                  />
                </div>
              </div>

              <fieldset>
                <legend className={labelClass}>
                  التصنيف الرئيسي <span className="text-red-500">*</span>
                  <span className="font-medium text-slate-400 mr-1.5">يحدد مكان ظهور المتجر في التطبيق</span>
                </legend>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="radiogroup" aria-label="التصنيف الرئيسي">
                  {editorCategories.map(([catId, label]) => {
                    const Icon = categoryIcons[catId] || StoreIcon;
                    const selected = category === catId;
                    return (
                      <button
                        key={catId}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setCategory(catId)}
                        className={`h-9 px-2.5 rounded-lg border text-right flex items-center gap-2 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                          selected
                            ? "bg-orange-50 border-orange-500 text-orange-900"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <span className={selected ? "text-orange-600" : "text-slate-400"}>
                          <Icon size={15} />
                        </span>
                        <span className="text-[12px]! font-bold! truncate">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div>
                <label htmlFor="store-activity-type" className={labelClass}>
                  نوع النشاط <span className="text-red-500">*</span>
                  <span className="font-medium text-slate-400 mr-1.5">اختر أو اكتب نشاطاً مخصصاً</span>
                </label>
                <div className="relative">
                  <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    id="store-activity-type"
                    type="text"
                    required
                    role="combobox"
                    aria-expanded={activityListOpen}
                    aria-controls="store-activity-options"
                    aria-autocomplete="list"
                    autoComplete="off"
                    value={type}
                    onChange={(e) => { setType(e.target.value); setActivityQuery(e.target.value); setActivityListOpen(true); }}
                    onFocus={() => setActivityListOpen(true)}
                    onBlur={() => window.setTimeout(() => setActivityListOpen(false), 120)}
                    onKeyDown={(e) => { if (e.key === "Escape" && activityListOpen) { e.stopPropagation(); setActivityListOpen(false); } }}
                    placeholder="ابحث: صيدلية، مخبز، كشري..."
                    className={`${inputClass} pr-9!`}
                  />
                </div>
                <div
                  id="store-activity-options"
                  role="listbox"
                  aria-label="أنواع النشاط المقترحة"
                  className="mt-1.5 flex flex-wrap gap-1"
                >
                  {activityOptions.map(option => {
                    const selected = option === type.trim();
                    return (
                      <button
                        key={option}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => { setType(option); setActivityQuery(""); setActivityListOpen(false); }}
                        className={`h-7 px-2.5 rounded-full border text-[12px]! font-bold! transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                          selected
                            ? "bg-slate-900 border-slate-900 text-white"
                            : "bg-white border-slate-200 text-slate-600 hover:border-orange-400 hover:text-orange-800"
                        }`}
                      >
                        {option}
                      </button>
                    );
                  })}
                  {activityOptions.length === 0 && (
                    <p className="text-[12px]! text-slate-600 py-1">
                      لا يوجد اقتراح مطابق. سيُحفظ «{type.trim()}» كنوع نشاط مخصص.
                    </p>
                  )}
                </div>
              </div>

              <fieldset>
                <legend className={labelClass}>حالة المتجر</legend>
                <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5 gap-0.5">
                  {statusOptions.map(option => {
                    const selected = status === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setStatus(option.value)}
                        className={`h-8 px-3 rounded-md text-[12px]! font-bold! flex items-center gap-1.5 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                          selected ? "bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.12)]" : "text-slate-500 hover:text-slate-800"
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${option.dotClass}`} />
                        <span>{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </EditorSection>

            {/* Address & location */}
            <EditorSection
              icon={MapPin}
              title="العنوان والموقع"
              action={
                <button
                  type="button"
                  onClick={() => setShowLocationPicker(true)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[12px]! font-bold! transition-colors cursor-pointer"
                >
                  <Compass size={14} />
                  <span>{latitude !== undefined && longitude !== undefined ? "تغيير على الخريطة" : "تحديد على الخريطة"}</span>
                </button>
              }
            >
              {latitude !== undefined && longitude !== undefined ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]!">
                  <span className="inline-flex items-center gap-1.5 font-bold! text-emerald-700">
                    <CheckCircle2 size={14} />
                    الموقع محدد
                  </span>
                  <span className="font-mono text-slate-500" dir="ltr">
                    {latitude.toFixed(5)}, {longitude.toFixed(5)}
                  </span>
                  <a
                    href={`https://maps.google.com/?q=${latitude},${longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold! text-slate-600 hover:text-orange-700 hover:underline"
                  >
                    <span>فتح في Google Maps</span>
                    <ExternalLink size={11} />
                  </a>
                </div>
              ) : (
                <p className="flex items-center gap-1.5 text-[12px]! font-bold! text-amber-700">
                  <AlertCircle size={14} className="shrink-0" />
                  لم يُحدَّد موقع المتجر على الخريطة بعد.
                </p>
              )}

              <div>
                <label htmlFor="store-address" className={labelClass}>
                  العنوان داخل الحي <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="store-address"
                  required
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="مثال: الحي الحكومي - مبنى سنترال سنجوب - أمام الميدان الرئيسي"
                  className={`${inputClass} h-auto py-2 leading-relaxed resize-none`}
                />
                <p className={hintClass}>يُملأ تلقائيًا من الخريطة، ويمكنك إضافة علامة مميزة أو رقم المبنى.</p>
              </div>
            </EditorSection>

            {/* Delivery + commission side by side on wide screens */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <EditorSection icon={Truck} title="الطلب والتوصيل">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="store-min-order" className={labelClass}>
                      أقل طلب (ج.م) <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="store-min-order"
                      type="number"
                      required
                      min="0"
                      max="100000"
                      step="0.5"
                      value={minOrder}
                      onChange={(e) => setMinOrder(Number(e.target.value))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="store-delivery-fee" className={labelClass}>
                      التوصيل (ج.م) <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="store-delivery-fee"
                      type="number"
                      required
                      min="0"
                      max="1000"
                      step="0.5"
                      value={deliveryFee}
                      onChange={(e) => setDeliveryFee(Number(e.target.value))}
                      className={inputClass}
                    />
                    <p className="mt-1 text-xs leading-5 text-[#64748B]">يُطبَّق فقط على العناوين خارج مناطق التغطية المسعّرة. داخلها يدفع العميل سعر منطقته من «مناطق التغطية».</p>
                  </div>
                  <div>
                    <label htmlFor="store-delivery-time" className={labelClass}>مدة التوصيل</label>
                    <input
                      id="store-delivery-time"
                      type="text"
                      value={deliveryTime}
                      onChange={(e) => setDeliveryTime(e.target.value)}
                      placeholder="15-25 دقيقة"
                      className={inputClass}
                    />
                  </div>
                </div>
              </EditorSection>

              <EditorSection icon={Percent} title="العمولة والضرائب">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="store-commission" className={labelClass}>عمولة سنجوب %</label>
                    <input
                      id="store-commission"
                      type="number"
                      min="0"
                      max="10"
                      step="0.1"
                      value={commissionRate}
                      onChange={(e) => setCommissionRate(e.target.value)}
                      placeholder="حتى 10"
                      aria-describedby="store-commission-hint"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="store-tax-rate" className={labelClass}>الضريبة %</label>
                    <input
                      id="store-tax-rate"
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={taxRate}
                      onChange={(e) => setTaxRate(Number(e.target.value))}
                      placeholder="0"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="store-tax-number" className={labelClass}>رقم التسجيل</label>
                    <input
                      id="store-tax-number"
                      type="text"
                      maxLength={60}
                      value={taxRegistrationNumber}
                      onChange={(e) => setTaxRegistrationNumber(e.target.value)}
                      placeholder="عند وجود ضريبة"
                      className={inputClass}
                    />
                  </div>
                </div>
                <p id="store-commission-hint" className={hintClass}>
                  العمولة تُضاف على سعر التاجر: صنف بـ45 جنيهًا بعمولة 10% يُباع بـ49.50. تغييرها يعيد تسعير كل أصناف المتجر.
                </p>
                <label className="flex items-start gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pricesIncludeTax}
                    onChange={(e) => setPricesIncludeTax(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-orange-600 focus:ring-orange-500 border-slate-300 cursor-pointer"
                  />
                  <span className="text-[12px]! leading-snug">
                    <span className="font-bold! text-slate-800">الأسعار تشمل ضريبة القيمة المضافة</span>
                    <span className="block text-slate-500">إن لم تُفعَّل تُحسب الضريبة فوق السعر عند الطلب.</span>
                  </span>
                </label>
              </EditorSection>
            </div>

            {/* Images */}
            <EditorSection icon={ImageIcon} title="صور المتجر">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ImageSlot
                  label="الغلاف"
                  shape="banner"
                  url={bannerUrl}
                  fallback="/brand/sangoub-market-logo.jpg"
                  uploading={isUploadingBanner}
                  notice={bannerNotice}
                  disabled={isUploadingBanner || busy || isSaving}
                  onPick={() => bannerInputRef.current?.click()}
                  onRemove={() => { setBannerUrl(""); setBannerNotice(""); }}
                />
                <ImageSlot
                  label="الشعار"
                  shape="logo"
                  url={logoUrl}
                  fallback="/brand/sangoub-mark-white-128.png"
                  uploading={isUploadingLogo}
                  notice={logoNotice}
                  disabled={isUploadingLogo || busy || isSaving}
                  onPick={() => logoInputRef.current?.click()}
                  onRemove={() => { setLogoUrl(""); setLogoNotice(""); }}
                />
              </div>
              <input
                type="file"
                ref={bannerInputRef}
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageUpload("banner", file);
                  e.target.value = "";
                }}
              />
              <input
                type="file"
                ref={logoInputRef}
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageUpload("logo", file);
                  e.target.value = "";
                }}
              />
            </EditorSection>

            {/* Transfer settings */}
            <EditorSection icon={CreditCard} title="إعدادات التحويل">
              {!paymentSettingsReady && (
                <p role={paymentSettingsError ? "alert" : "status"} className={paymentSettingsError ? "text-[12px]! text-red-700" : "text-[12px]! text-slate-500"}>
                  {paymentSettingsError || 'جارٍ تحميل إعدادات التحويل…'}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label htmlFor="store-instapay-handle" className={labelClass}>عنوان إنستاباي</label>
                  <input
                    id="store-instapay-handle"
                    type="text"
                    dir="ltr"
                    value={paymentSettings.instapayHandle}
                    disabled={!paymentSettingsReady}
                    onChange={(e) => updatePaymentSetting('instapayHandle', e.target.value)}
                    className={`${inputClass} text-right`}
                  />
                </div>
                <div>
                  <label htmlFor="store-transfer-wallet" className={labelClass}>رقم المحفظة</label>
                  <input
                    id="store-transfer-wallet"
                    type="tel"
                    dir="ltr"
                    value={paymentSettings.walletPhone}
                    disabled={!paymentSettingsReady}
                    onChange={(e) => updatePaymentSetting('walletPhone', e.target.value)}
                    className={`${inputClass} text-right`}
                  />
                </div>
                <div>
                  <label htmlFor="store-instapay-link" className={labelClass}>رابط الدفع</label>
                  <input
                    id="store-instapay-link"
                    type="url"
                    dir="ltr"
                    value={paymentSettings.instapayLink}
                    disabled={!paymentSettingsReady}
                    aria-describedby={paymentSettingsRestored ? "store-transfer-settings-restored" : undefined}
                    onChange={(e) => updatePaymentSetting('instapayLink', e.target.value)}
                    className={`${inputClass} text-right`}
                  />
                </div>
              </div>
              {paymentSettingsRestored && (
                <p id="store-transfer-settings-restored" className={hintClass}>
                  استُعيد الرابط من هذا المتصفح. احفظ تعديلات المتجر لإتاحته في التطبيق.
                </p>
              )}
            </EditorSection>
          </div>

          {/* Footer stays outside the scroll area so it never covers fields */}
          <div className="shrink-0 px-4 sm:px-5 py-2.5 bg-white border-t border-slate-200 space-y-2" aria-live="polite">
            {saveSuccessMsg && (
              <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 text-[12px]! font-bold! flex items-center gap-2">
                <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
                <span>{saveSuccessMsg}</span>
              </div>
            )}
            {errorMsg && (
              <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-red-700 text-[12px]! font-bold! flex items-center gap-2">
                <AlertCircle size={15} className="shrink-0 text-red-600" />
                <span>{errorMsg}</span>
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy || isSaving}
                onClick={onClose}
                className="h-9 px-4 hover:bg-slate-100 text-slate-600 rounded-lg text-[13px]! font-bold! transition-colors cursor-pointer disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy || isSaving || isUploadingBanner || isUploadingLogo}
                className="h-9 px-5 bg-orange-600 hover:bg-orange-700 active:scale-[0.97] text-white rounded-lg text-[13px]! font-black! flex items-center justify-center gap-1.5 transition-[background-color,transform] cursor-pointer disabled:opacity-50 motion-reduce:active:scale-100"
              >
                {isSaving ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>جارٍ الحفظ...</span>
                  </>
                ) : (
                  <>
                    <Save size={15} />
                    <span>{store ? "حفظ التعديلات" : "إضافة المتجر"}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>

      {showLocationPicker && (
        <StoreLocationPickerModal
          isOpen={showLocationPicker}
          initialLat={latitude}
          initialLng={longitude}
          initialAddress={address}
          onClose={() => setShowLocationPicker(false)}
          onConfirm={(loc) => {
            setLatitude(loc.lat);
            setLongitude(loc.lng);
            setAddress(loc.address);
            setPreciseAddress(loc.address);
            setShowLocationPicker(false);
          }}
        />
      )}
    </div>
  );
}

const labelClass = "block text-[12px]! font-bold! text-slate-700 mb-1";
const hintClass = "text-[11.5px]! leading-relaxed text-slate-500 mt-1";
const inputClass =
  "w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-[13px]! font-semibold! text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-50";

function EditorSection({
  icon: Icon,
  title,
  id,
  action,
  children,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title: string;
  id?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3" aria-labelledby={id}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
        <h3 id={id} className="flex items-center gap-1.5 text-[13px]! font-black! text-slate-800">
          <Icon size={15} className="text-orange-600" />
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function ImageSlot({
  label,
  shape,
  url,
  fallback,
  uploading,
  notice,
  disabled,
  onPick,
  onRemove,
}: {
  label: string;
  shape: "banner" | "logo";
  url: string;
  fallback: string;
  uploading: boolean;
  notice: string;
  disabled: boolean;
  onPick: () => void;
  onRemove: () => void;
}) {
  const box = shape === "banner" ? "w-28 h-16" : "w-16 h-16";
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 p-2.5">
      <div className={`${box} relative shrink-0 overflow-hidden rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center`}>
        {url ? (
          <img
            src={url}
            alt={label}
            className={`w-full h-full ${shape === "banner" ? "object-cover" : "object-contain p-1 bg-white"}`}
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = fallback;
            }}
          />
        ) : shape === "banner" ? (
          <ImageIcon size={18} className="text-slate-300" />
        ) : (
          <StoreIcon size={18} className="text-slate-300" />
        )}
        {uploading && (
          <div className="absolute inset-0 bg-slate-900/60 flex items-center justify-center">
            <Loader2 size={16} className="animate-spin text-white" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="text-[12px]! font-bold! text-slate-800">{label}</div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={onPick}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[12px]! font-bold! transition-colors cursor-pointer disabled:opacity-50"
          >
            {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
            <span>{uploading ? "جارٍ الرفع..." : url ? "استبدال" : "رفع صورة"}</span>
          </button>
          {url && (
            <button
              type="button"
              onClick={onRemove}
              className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-red-600 hover:bg-red-50 text-[12px]! font-bold! cursor-pointer"
            >
              <Trash2 size={12} />
              <span>إزالة</span>
            </button>
          )}
        </div>
        {notice && (
          <p className="flex items-center gap-1 text-[11.5px]! font-bold! text-emerald-700">
            <CheckCircle2 size={12} className="shrink-0" />
            <span className="truncate">{notice}</span>
          </p>
        )}
      </div>
    </div>
  );
}
