import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crosshair,
  ExternalLink,
  Globe,
  Info,
  MapPin,
  Move,
  RefreshCw,
  Save,
  ShieldCheck,
  Store as StoreIcon,
  Truck,
  Upload,
  AlertTriangle,
  Power,
  Sparkles,
} from 'lucide-react';
import { Store } from '../types';
import { supabase, resolveSupabaseStoreUuid } from '../lib/supabase';
import { authenticatedApi } from '../lib/authenticatedApi';
import { saveRecord } from '../lib/firebase';
import { validateCatalogImage } from '../lib/catalogImages';
import { operationsApi } from '../lib/operationsApi';
import { getStoreSlug } from '../utils/storeAssets';
import { formatEGP } from '../utils/orderCalculations';

interface MerchantSettingsProps {
  userStore: Store;
  activeBanner: string;
  activeLogo: string;
  onBannerChange: (url: string) => void;
  onLogoChange: (url: string) => void;
  syncStoreImages: (field: 'banner' | 'logo', file: File) => Promise<string>;
  stoppagesHistory: any[];
  onRefreshStore?: () => Promise<void> | void;
}

const STORE_CATEGORY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'supermarket', label: 'سوبر ماركت وبقالة' },
  { value: 'restaurant', label: 'مطعم ومأكولات' },
  { value: 'cafe', label: 'كافيه ومشروبات' },
  { value: 'pharmacy', label: 'صيدلية ومستلزمات طبية' },
  { value: 'bakery', label: 'مخبوزات وحلويات' },
  { value: 'butcher', label: 'لحوم ودواجن وأسماك' },
  { value: 'fruits', label: 'خضروات وفواكه' },
  { value: 'electronics', label: 'إلكترونيات وهواتف' },
  { value: 'stationery', label: 'مكتبة وأدوات مكتبية' },
  { value: 'other', label: 'نشاط تجاري آخر' },
];

const STATUS_OPTIONS: Array<{
  value: 'open' | 'busy' | 'closed';
  label: string;
  desc: string;
  activeClass: string;
  dotClass: string;
}> = [
  {
    value: 'open',
    label: 'مفتوح ويستقبل',
    desc: 'يظهر للعملاء ويستقبل الطلبات فوراً',
    activeClass: 'bg-emerald-50 border-emerald-500 text-emerald-900 ring-2 ring-emerald-500/20',
    dotClass: 'bg-emerald-500',
  },
  {
    value: 'busy',
    label: 'مشغول (ضغط طلبات)',
    desc: 'يظهر بتنبيه وقت تجهيز أطول للعملاء',
    activeClass: 'bg-amber-50 border-amber-500 text-amber-900 ring-2 ring-amber-500/20',
    dotClass: 'bg-amber-500',
  },
  {
    value: 'closed',
    label: 'مغلق مؤقتاً',
    desc: 'يتوقف استقبال الطلبات الجديدة مؤقتاً',
    activeClass: 'bg-rose-50 border-rose-500 text-rose-900 ring-2 ring-rose-500/20',
    dotClass: 'bg-rose-500',
  },
];

export const MerchantSettings: React.FC<MerchantSettingsProps> = ({
  userStore,
  activeBanner,
  activeLogo,
  onBannerChange,
  onLogoChange,
  syncStoreImages,
  stoppagesHistory,
  onRefreshStore,
}) => {
  const targetUuid = useMemo(() => resolveSupabaseStoreUuid(userStore.id), [userStore.id]);
  const storeSlug = useMemo(() => getStoreSlug(userStore), [userStore]);
  const webStorePath = `/stores/${storeSlug}`;
  const webStoreFullUrl = `https://sangoub.el7lm.com${webStorePath}`;

  const [form, setForm] = useState({
    name: userStore.name || '',
    nameEn: userStore.nameEn || '',
    category: (userStore.category as string) || 'supermarket',
    type: userStore.type || '',
    locationInDistrict: userStore.locationInDistrict || '',
    preciseAddress: userStore.preciseAddress || '',
    minOrder: String(userStore.minOrder ?? 0),
    deliveryFee: String(userStore.deliveryFee ?? 0),
    deliveryTime: userStore.deliveryTime || '20 - 30 دقيقة',
    latitude: userStore.latitude != null ? String(userStore.latitude) : '',
    longitude: userStore.longitude != null ? String(userStore.longitude) : '',
    status: (userStore.status || 'open') as 'open' | 'busy' | 'closed',
  });

  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingBannerFile, setPendingBannerFile] = useState<File | null>(null);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);

  const [isRepositioningCover, setIsRepositioningCover] = useState(false);
  const [isDraggingCover, setIsDraggingCover] = useState(false);
  const [dragStartY, setDragStartY] = useState(0);
  const [initialPosY, setInitialPosY] = useState(50);
  const [bannerPosY, setBannerPosY] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(`sangoub_banner_pos_${userStore.id}`);
      return saved ? Math.max(0, Math.min(100, Number(saved))) : 50;
    } catch {
      return 50;
    }
  });
  const [tempBannerPosY, setTempBannerPosY] = useState(50);

  const [saving, setSaving] = useState(false);
  const [syncingDb, setSyncingDb] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    if (type === 'success') {
      setTimeout(() => {
        setNotice((prev) => (prev?.text === text ? null : prev));
      }, 5000);
    }
  };

  // Sync form from userStore whenever store switches
  useEffect(() => {
    setForm({
      name: userStore.name || '',
      nameEn: userStore.nameEn || '',
      category: (userStore.category as string) || 'supermarket',
      type: userStore.type || '',
      locationInDistrict: userStore.locationInDistrict || '',
      preciseAddress: userStore.preciseAddress || '',
      minOrder: String(userStore.minOrder ?? 0),
      deliveryFee: String(userStore.deliveryFee ?? 0),
      deliveryTime: userStore.deliveryTime || '20 - 30 دقيقة',
      latitude: userStore.latitude != null ? String(userStore.latitude) : '',
      longitude: userStore.longitude != null ? String(userStore.longitude) : '',
      status: (userStore.status || 'open') as 'open' | 'busy' | 'closed',
    });
  }, [userStore.id]);

  // The sidebar switch and the 15-second refresh change the store's status
  // outside this page: follow them so both places always show the same state.
  useEffect(() => {
    if (statusBusy) return;
    const live = (userStore.status || 'open') as 'open' | 'busy' | 'closed';
    setForm((prev) => (prev.status === live ? prev : { ...prev, status: live }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userStore.status]);

  // Fetch authoritative live row from Supabase on mount / manual sync
  const fetchFromDatabase = async (showToast = false) => {
    setSyncingDb(true);
    try {
      const { data, error } = await supabase
        .from('stores')
        .select('*')
        .eq('id', targetUuid)
        .maybeSingle();

      if (error) {
        throw new Error('تعذر قراءة بيانات المتجر. أعد المحاولة بعد قليل.');
      }
      if (!data) {
        throw new Error('لم نجد بيانات هذا المتجر. تواصل مع دعم الشركاء.');
      }

      const dbLogo = data.logo || data.logo_url || activeLogo;
      const dbBanner = data.banner || data.banner_url || data.image_url || activeBanner;
      if (dbLogo) onLogoChange(dbLogo);
      if (dbBanner) onBannerChange(dbBanner);

      setForm({
        name: data.name || userStore.name || '',
        nameEn: data.name_en || '',
        category: data.category || (userStore.category as string) || 'supermarket',
        type: data.type || '',
        locationInDistrict: data.location_in_district || '',
        preciseAddress: data.precise_address || '',
        minOrder: String(data.min_order ?? 0),
        deliveryFee: String(data.delivery_fee ?? 0),
        deliveryTime: data.delivery_time || '20 - 30 دقيقة',
        latitude: data.latitude != null ? String(data.latitude) : '',
        longitude: data.longitude != null ? String(data.longitude) : '',
        status: (data.status || 'open') as 'open' | 'busy' | 'closed',
      });

      if (data.updated_at) {
        setLastSyncedAt(data.updated_at);
      }

      window.dispatchEvent(
        new CustomEvent('sangoub:store_updated', {
          detail: {
            storeId: userStore.id,
            targetUuid,
            patch: {
              name: data.name,
              nameEn: data.name_en || '',
              category: data.category,
              type: data.type || '',
              locationInDistrict: data.location_in_district || '',
              preciseAddress: data.precise_address || '',
              minOrder: Number(data.min_order) || 0,
              deliveryFee: Number(data.delivery_fee) || 0,
              deliveryTime: data.delivery_time || '20 - 30 دقيقة',
              latitude: data.latitude != null ? Number(data.latitude) : undefined,
              longitude: data.longitude != null ? Number(data.longitude) : undefined,
              status: data.status || 'open',
              logo: dbLogo,
              logoUrl: dbLogo,
              banner: dbBanner,
              bannerUrl: dbBanner,
              imageUrl: dbBanner,
            },
          },
        })
      );

      if (showToast) {
        showNotice('success', 'تم تحديث بيانات المتجر ✓');
      }
    } catch (err: any) {
      if (showToast) {
        showNotice('error', 'تعذر تحديث بيانات المتجر. أعد المحاولة بعد قليل.');
      }
    } finally {
      setSyncingDb(false);
    }
  };

  useEffect(() => {
    void fetchFromDatabase(false);
  }, [targetUuid]);

  const handleDirectCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingCover(true);
    try {
      const url = await syncStoreImages('banner', file);
      onBannerChange(url);
      showNotice('success', 'تم تحديث صورة الغلاف وربطها بصفحة المتجر على الويب ✓');
    } catch (err: any) {
      showNotice('error', err?.message || 'تعذر رفع صورة الغلاف.');
    } finally {
      setIsUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleDirectLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingLogo(true);
    try {
      const url = await syncStoreImages('logo', file);
      onLogoChange(url);
      showNotice('success', 'تم تحديث شعار المتجر وتطبيقه في كل أرجاء المنصة ✓');
    } catch (err: any) {
      showNotice('error', err?.message || 'تعذر رفع شعار المتجر.');
    } finally {
      setIsUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleStatusChange = async (nextStatus: 'open' | 'busy' | 'closed') => {
    if (nextStatus === form.status || statusBusy) return;
    setStatusBusy(true);
    const prevStatus = form.status;
    setForm((prev) => ({ ...prev, status: nextStatus }));

    try {
      const nowIso = new Date().toISOString();
      const { data: updatedRow, error } = await supabase
        .from('stores')
        .update({
          status: nextStatus,
          stopped_at: nextStatus === 'closed' ? nowIso : null,
          updated_at: nowIso,
        })
        .eq('id', targetUuid)
        .select('id, status')
        .maybeSingle();

      if (error || !updatedRow) {
        // Fallback through authenticated backend API (service role) if direct RLS blocks merchant update
        await authenticatedApi('/api/operations', {
          action: 'set-store-status',
          storeId: userStore.id,
          status: nextStatus,
        });
      } else {
        try {
          await operationsApi('operations', {
            action: 'set-store-status',
            storeId: userStore.id,
            status: nextStatus,
          });
        } catch {
          // Non-fatal on static web
        }
      }

      if (nextStatus === 'open') {
        try {
          localStorage.removeItem('sangoub_store_stoppage_' + userStore.id);
        } catch {}
      }

      // Update storefront local cache so opening sangoub.el7lm.com in the same browser reflects immediately
      try {
        const cachedRaw = localStorage.getItem('sangoub_cached_stores_v3');
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          if (Array.isArray(parsed)) {
            const updatedCache = parsed.map((s: any) =>
              s?.id === userStore.id || s?.id === targetUuid ? { ...s, status: nextStatus } : s
            );
            localStorage.setItem('sangoub_cached_stores_v3', JSON.stringify(updatedCache));
          }
        }
      } catch {}

      userStore.status = nextStatus;

      window.dispatchEvent(
        new CustomEvent('sangoub:store_updated', {
          detail: {
            storeId: userStore.id,
            targetUuid,
            patch: { status: nextStatus },
          },
        })
      );
      setLastSyncedAt(nowIso);
      const label = STATUS_OPTIONS.find((o) => o.value === nextStatus)?.label || nextStatus;
      showNotice('success', `تم تغيير حالة المتجر على الويب والتطبيق إلى: ${label} ✓`);
      if (onRefreshStore) void onRefreshStore();
    } catch (err: any) {
      setForm((prev) => ({ ...prev, status: prevStatus }));
      showNotice('error', err?.message || 'فشل تغيير حالة المتجر.');
    } finally {
      setStatusBusy(false);
    }
  };

  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      showNotice('error', 'المتصفح لا يدعم تحديد الموقع الجغرافي تلقائياً.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        setLocatingGps(false);
        showNotice('success', 'تم التقاط إحداثيات الموقع الحالية بنجاح — اضغط "حفظ الإعدادات" لتثبيتها.');
      },
      (err) => {
        setLocatingGps(false);
        showNotice('error', `تعذر تحديد الموقع: ${err.message}`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      showNotice('error', 'اسم المتجر بالعربية مطلوب.');
      return;
    }

    const minOrderNum = Number(form.minOrder);
    const deliveryFeeNum = Number(form.deliveryFee);
    if (!Number.isFinite(minOrderNum) || minOrderNum < 0) {
      showNotice('error', 'الحد الأدنى للطلب يجب أن يكون رقماً صحيحاً (0 أو أكثر).');
      return;
    }
    if (!Number.isFinite(deliveryFeeNum) || deliveryFeeNum < 0) {
      showNotice('error', 'رسوم التوصيل يجب أن تكون رقماً صحيحاً (0 أو أكثر).');
      return;
    }

    const latStr = form.latitude.trim();
    const lngStr = form.longitude.trim();
    let latVal: number | null = null;
    let lngVal: number | null = null;
    if (latStr || lngStr) {
      if (!latStr || !lngStr) {
        showNotice('error', 'يجب إدخال خط العرض (Latitude) وخط الطول (Longitude) معاً أو تركهما فارغين.');
        return;
      }
      latVal = Number(latStr);
      lngVal = Number(lngStr);
      if (
        !Number.isFinite(latVal) ||
        !Number.isFinite(lngVal) ||
        latVal < -90 ||
        latVal > 90 ||
        lngVal < -180 ||
        lngVal > 180
      ) {
        showNotice('error', 'إحداثيات الموقع الجغرافي غير صالحة.');
        return;
      }
    }

    setSaving(true);
    setNotice(null);
    try {
      let finalLogoUrl = activeLogo;
      let finalBannerUrl = activeBanner;

      if (pendingLogoFile) {
        finalLogoUrl = await syncStoreImages('logo', pendingLogoFile);
        onLogoChange(finalLogoUrl);
      }
      if (pendingBannerFile) {
        finalBannerUrl = await syncStoreImages('banner', pendingBannerFile);
        onBannerChange(finalBannerUrl);
      }

      const nowIso = new Date().toISOString();
      const payload: Record<string, any> = {
        name: trimmedName,
        name_en: form.nameEn.trim() || null,
        category: form.category || 'supermarket',
        type: form.type.trim() || 'متجر',
        location_in_district: form.locationInDistrict.trim() || null,
        precise_address: form.preciseAddress.trim() || null,
        min_order: minOrderNum,
        delivery_fee: deliveryFeeNum,
        delivery_time: form.deliveryTime.trim() || '20 - 30 دقيقة',
        status: form.status,
        latitude: latVal,
        longitude: lngVal,
        logo: finalLogoUrl || null,
        banner: finalBannerUrl || null,
        updated_at: nowIso,
      };

      const { data: updatedRow, error: sbError } = await supabase
        .from('stores')
        .update(payload)
        .eq('id', targetUuid)
        .select()
        .maybeSingle();

      if (sbError) {
        throw new Error('تعذر حفظ التعديلات. تأكد أن حسابك هو حساب مدير المتجر ثم أعد المحاولة.');
      }

      // Legacy Firestore mirror (non-blocking)
      try {
        await saveRecord('stores', userStore.id, {
          name: trimmedName,
          nameEn: form.nameEn.trim() || null,
          category: form.category,
          type: form.type.trim() || 'متجر',
          locationInDistrict: form.locationInDistrict.trim() || null,
          preciseAddress: form.preciseAddress.trim() || null,
          minOrder: minOrderNum,
          deliveryFee: deliveryFeeNum,
          deliveryTime: form.deliveryTime.trim() || '20 - 30 دقيقة',
          status: form.status,
          latitude: latVal ?? undefined,
          longitude: lngVal ?? undefined,
          logo: finalLogoUrl,
          logoUrl: finalLogoUrl,
          banner: finalBannerUrl,
          bannerUrl: finalBannerUrl,
          imageUrl: finalBannerUrl,
        });
      } catch (e) {
        console.warn('Firestore store sync notice:', e);
      }

      const patch: Partial<Store> = {
        name: trimmedName,
        nameEn: form.nameEn.trim(),
        category: form.category as any,
        type: form.type.trim() || 'متجر',
        locationInDistrict: form.locationInDistrict.trim(),
        preciseAddress: form.preciseAddress.trim(),
        minOrder: minOrderNum,
        deliveryFee: deliveryFeeNum,
        deliveryTime: form.deliveryTime.trim() || '20 - 30 دقيقة',
        status: form.status,
        latitude: latVal ?? undefined,
        longitude: lngVal ?? undefined,
        coordinates: latVal != null && lngVal != null ? { latitude: latVal, longitude: lngVal } : undefined,
        logo: finalLogoUrl,
        logoUrl: finalLogoUrl,
        banner: finalBannerUrl,
        bannerUrl: finalBannerUrl,
        imageUrl: finalBannerUrl,
      };

      Object.assign(userStore, patch);
      window.dispatchEvent(
        new CustomEvent('sangoub:store_updated', {
          detail: { storeId: userStore.id, targetUuid, patch },
        })
      );

      setPendingLogoFile(null);
      setPendingBannerFile(null);
      setLastSyncedAt(updatedRow?.updated_at || nowIso);
      showNotice('success', 'تم حفظ إعدادات المتجر، وستظهر على الموقع والتطبيق ✓');
      if (onRefreshStore) void onRefreshStore();
    } catch (err: any) {
      showNotice('error', err?.message || 'تعذر حفظ إعدادات المتجر.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyStoreUrl = async () => {
    try {
      await navigator.clipboard.writeText(webStoreFullUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {}
  };

  const currentStatusMeta = STATUS_OPTIONS.find((s) => s.value === form.status) || STATUS_OPTIONS[0];

  return (
    <section aria-label="إعدادات المتجر والفرع" className="space-y-5 animate-in fade-in duration-200">
      {/* Top Action & Web Sync Bar */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base sm:text-lg font-black text-slate-900">إعدادات المتجر</h2>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              متصل ومحدّث
            </span>
          </div>
          <p className="text-xs text-slate-500">
            أي تعديل تحفظه هنا ينعكس مباشرة على صفحة متجرك في موقع الويب وتطبيق العملاء ولوحة المناديب.
            {lastSyncedAt && (
              <span className="mr-2 text-[11px] text-slate-400">
                • آخر مزامنة: {new Date(lastSyncedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchFromDatabase(true)}
            disabled={syncingDb}
            className="h-9 px-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition disabled:opacity-50"
          >
            <RefreshCw size={13} className={syncingDb ? 'animate-spin text-orange-600' : 'text-slate-500'} />
            <span>{syncingDb ? 'جارٍ المزامنة…' : 'جلب أحدث البيانات'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyStoreUrl}
            className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
            title="نسخ رابط المتجر على الويب"
          >
            {copiedLink ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} className="text-slate-500" />}
            <span>{copiedLink ? 'تم نسخ الرابط' : 'نسخ رابط المتجر'}</span>
          </button>

          <a
            href={webStorePath}
            target="_blank"
            rel="noreferrer"
            className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition"
          >
            <Globe size={13} className="text-orange-400" />
            <span>معاينة المتجر على الويب</span>
            <ExternalLink size={12} className="opacity-75" />
          </a>
        </div>
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          role="alert"
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2.5 animate-in fade-in ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle size={16} className="text-rose-600 shrink-0" />
          )}
          <span className="flex-1">{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] opacity-60 hover:opacity-100 cursor-pointer px-1.5"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Hero Identity Card (Banner + Logo + Quick Status) */}
      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-2xs">
        <div
          className={`h-52 sm:h-60 w-full bg-slate-800 relative overflow-hidden select-none ${
            isRepositioningCover ? 'cursor-grab active:cursor-grabbing ring-2 ring-orange-500' : 'group'
          }`}
          onMouseDown={(e) => {
            if (!isRepositioningCover) return;
            setIsDraggingCover(true);
            setDragStartY(e.clientY);
            setInitialPosY(bannerPosY);
          }}
          onMouseMove={(e) => {
            if (!isRepositioningCover || !isDraggingCover) return;
            const delta = e.clientY - dragStartY;
            setBannerPosY(Math.max(0, Math.min(100, Math.round(initialPosY - delta * 0.45))));
          }}
          onMouseUp={() => setIsDraggingCover(false)}
          onMouseLeave={() => setIsDraggingCover(false)}
          onTouchStart={(e) => {
            if (!isRepositioningCover) return;
            const touch = e.touches[0];
            if (!touch) return;
            setIsDraggingCover(true);
            setDragStartY(touch.clientY);
            setInitialPosY(bannerPosY);
          }}
          onTouchMove={(e) => {
            if (!isRepositioningCover || !isDraggingCover) return;
            const touch = e.touches[0];
            if (!touch) return;
            const delta = touch.clientY - dragStartY;
            setBannerPosY(Math.max(0, Math.min(100, Math.round(initialPosY - delta * 0.45))));
          }}
          onTouchEnd={() => setIsDraggingCover(false)}
        >
          {activeBanner ? (
            <img
              src={activeBanner}
              alt={form.name || userStore.name}
              style={{ objectPosition: `center ${bannerPosY}%` }}
              className={`w-full h-full object-cover pointer-events-none transition-[object-position] ${
                isRepositioningCover ? 'duration-0' : 'duration-200'
              }`}
              draggable={false}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-r from-slate-900 via-orange-950 to-slate-900 flex items-center justify-center text-white/40">
              <StoreIcon size={48} />
            </div>
          )}

          {!isRepositioningCover && (
            <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-black/25 pointer-events-none" />
          )}

          {isRepositioningCover ? (
            <div className="absolute inset-x-0 top-0 bg-slate-950/90 backdrop-blur-md text-white py-2 px-3 sm:px-4 flex flex-wrap items-center justify-between gap-2 text-xs z-30 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Move size={15} className="text-orange-400 animate-pulse" />
                <span className="font-bold">اسحب الصورة للأعلى والأسفل لضبط الموضع ({bannerPosY}%)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBannerPosY((prev) => Math.max(0, prev - 10))}
                  className="px-2 py-1 bg-white/15 hover:bg-white/25 rounded-lg text-[11px] font-bold cursor-pointer"
                >
                  ▲ أعلى
                </button>
                <button
                  type="button"
                  onClick={() => setBannerPosY(50)}
                  className="px-2 py-1 bg-white/15 hover:bg-white/25 rounded-lg text-[11px] font-bold cursor-pointer"
                >
                  ◎ وسط
                </button>
                <button
                  type="button"
                  onClick={() => setBannerPosY((prev) => Math.min(100, prev + 10))}
                  className="px-2 py-1 bg-white/15 hover:bg-white/25 rounded-lg text-[11px] font-bold cursor-pointer"
                >
                  ▼ أسفل
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBannerPosY(tempBannerPosY);
                    setIsRepositioningCover(false);
                  }}
                  className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold cursor-pointer mr-1"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      localStorage.setItem(`sangoub_banner_pos_${userStore.id}`, String(bannerPosY));
                    } catch {}
                    setIsRepositioningCover(false);
                    showNotice('success', 'تم حفظ موضع الغلاف بنجاح ✓');
                  }}
                  className="px-3.5 py-1 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1"
                >
                  <Check size={13} />
                  <span>حفظ الموضع</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="absolute top-3 left-3 flex items-center gap-2">
              <label className="px-3 py-1.5 bg-black/65 hover:bg-black/85 backdrop-blur-md text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md border border-white/20">
                {isUploadingCover ? (
                  <RefreshCw size={13} className="animate-spin text-orange-400" />
                ) : (
                  <Camera size={13} className="text-orange-400" />
                )}
                <span>{isUploadingCover ? 'جارٍ رفع الغلاف…' : 'تغيير الغلاف'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={isUploadingCover}
                  onChange={handleDirectCoverUpload}
                  className="hidden"
                />
              </label>

              {activeBanner && (
                <button
                  type="button"
                  onClick={() => {
                    setTempBannerPosY(bannerPosY);
                    setIsRepositioningCover(true);
                  }}
                  className="px-3 py-1.5 bg-black/65 hover:bg-black/85 backdrop-blur-md text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-md border border-white/20"
                >
                  <Move size={13} className="text-orange-400" />
                  <span>تحريك الموضع</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="px-6 pb-6 pt-0 relative">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-14 mb-4">
            {/* Logo */}
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-white border-4 border-white shadow-xl overflow-hidden relative shrink-0 group">
              {activeLogo ? (
                <img src={activeLogo} alt={form.name || userStore.name} className="w-full h-full object-contain p-1.5" />
              ) : (
                <div className="w-full h-full bg-orange-50 text-orange-600 flex items-center justify-center font-black text-2xl">
                  {(form.name || userStore.name || 'س').slice(0, 2)}
                </div>
              )}

              <label
                title="تغيير شعار المتجر مباشرة"
                className="absolute inset-0 bg-black/65 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center text-white text-[10px] font-bold cursor-pointer transition-opacity duration-200"
              >
                {isUploadingLogo ? (
                  <RefreshCw size={18} className="animate-spin text-orange-400 mb-1" />
                ) : (
                  <Upload size={18} className="text-orange-400 mb-1" />
                )}
                <span>{isUploadingLogo ? 'جارٍ الرفع…' : 'رفع الشعار'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={isUploadingLogo}
                  onChange={handleDirectLogoUpload}
                  className="hidden"
                />
              </label>

              <label
                className="sm:hidden absolute bottom-0 right-0 w-7 h-7 rounded-tl-xl bg-orange-600 text-white flex items-center justify-center shadow-md cursor-pointer"
                title="تغيير الشعار"
              >
                <Camera size={13} />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={isUploadingLogo}
                  onChange={handleDirectLogoUpload}
                  className="hidden"
                />
              </label>
            </div>

            {/* Quick 3-State Store Status Switcher */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {STATUS_OPTIONS.map((opt) => {
                const isSelected = form.status === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={statusBusy}
                    onClick={() => void handleStatusChange(opt.value)}
                    title={opt.desc}
                    className={`h-9 px-3.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition disabled:opacity-60 ${
                      isSelected
                        ? opt.activeClass
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${isSelected ? opt.dotClass : 'bg-slate-300'}`} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                {form.name || userStore.name}
              </h3>
              <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${currentStatusMeta.activeClass}`}>
                {currentStatusMeta.label}
              </span>
              {form.type && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {form.type}
                </span>
              )}
            </div>
            {form.nameEn && <p className="text-xs text-slate-400 font-sans">{form.nameEn}</p>}
            <p className="text-xs text-slate-600 flex items-center gap-1.5 pt-0.5 font-medium">
              <MapPin size={13} className="text-orange-600 shrink-0" />
              <span>{form.locationInDistrict || form.preciseAddress || 'لم يُحدد عنوان الفرع بعد'}</span>
            </p>
          </div>
        </div>
      </div>

      {/* Main Editable Settings Form + Live Web Card Preview */}
      <form onSubmit={handleSaveAll} className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Left/Main 2 Columns: Editable Sections */}
        <div className="xl:col-span-2 space-y-5">
          {/* Section 1: Store Identity */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center">
                  <StoreIcon size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">الهوية والنشاط التجاري</h3>
                  <p className="text-[11px] text-slate-500">البيانات الأساسية التي تظهر للعملاء في البحث وصفحة المتجر</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">اسم المتجر (بالعربية) *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">الاسم بالإنجليزية</label>
                <input
                  type="text"
                  dir="ltr"
                  value={form.nameEn}
                  onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                  placeholder="Store English Name"
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white text-left transition"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">التصنيف الرئيسي على المنصة</label>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition cursor-pointer"
                >
                  {STORE_CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">وصف النشاط المختصر</label>
                <input
                  type="text"
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value })}
                  placeholder="مثال: سوبرماركت ومستلزمات البيت، مشويات، صيدلية..."
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Delivery, Operations & GPS Location */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-2xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
                  <Truck size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">إعدادات التوصيل والموقع الجغرافي</h3>
                  <p className="text-[11px] text-slate-500">شروط الطلب والتوصيل والإحداثيات المعتمدة لتوجيه المناديب</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">الحد الأدنى للطلب (ج.م)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.minOrder}
                  onChange={(e) => setForm({ ...form, minOrder: e.target.value })}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">رسوم التوصيل (ج.م)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.deliveryFee}
                  onChange={(e) => setForm({ ...form, deliveryFee: e.target.value })}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition"
                />
                <p className="mt-1 text-xs leading-5 text-[#64748B]">يُطبَّق فقط على العناوين خارج مناطق التغطية المسعّرة. داخلها يدفع العميل سعر منطقته من «مناطق التغطية».</p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">وقت التوصيل التقديري</label>
                <input
                  type="text"
                  value={form.deliveryTime}
                  onChange={(e) => setForm({ ...form, deliveryTime: e.target.value })}
                  placeholder="20 - 30 دقيقة"
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">المنطقة / الحي (يظهر للعملاء)</label>
                <input
                  type="text"
                  value={form.locationInDistrict}
                  onChange={(e) => setForm({ ...form, locationInDistrict: e.target.value })}
                  placeholder="مثال: الحي الحكومي - مول العاصمة، أو R3"
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">العنوان التفصيلي للمندوب</label>
                <input
                  type="text"
                  value={form.preciseAddress}
                  onChange={(e) => setForm({ ...form, preciseAddress: e.target.value })}
                  placeholder="رقم المبنى، الدور، أقرب علامة مميزة..."
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:border-orange-500 focus:bg-white transition"
                />
              </div>
            </div>

            {/* GPS Coordinates */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <MapPin size={14} className="text-orange-600" />
                  <span>إحداثيات موقع الفرع (GPS)</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={locatingGps}
                    className="h-8 px-3 rounded-lg bg-white hover:bg-orange-50 border border-slate-200 hover:border-orange-300 text-[11px] font-bold text-slate-700 hover:text-orange-700 flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Crosshair size={12} className={locatingGps ? 'animate-spin text-orange-600' : 'text-orange-600'} />
                    <span>{locatingGps ? 'جارٍ التحديد…' : 'التقاط موقعي الحالي'}</span>
                  </button>

                  {form.latitude && form.longitude && (
                    <a
                      href={`https://www.google.com/maps?q=${form.latitude},${form.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-sky-700 flex items-center gap-1 transition"
                    >
                      <span>عرض على الخريطة</span>
                      <ExternalLink size={11} />
                    </a>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">خط العرض (Latitude)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.latitude}
                    onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                    placeholder="30.013056"
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl font-mono text-slate-800 focus:outline-none focus:border-orange-500 text-left"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">خط الطول (Longitude)</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.longitude}
                    onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                    placeholder="31.732222"
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-xl font-mono text-slate-800 focus:outline-none focus:border-orange-500 text-left"
                  />
                </div>
              </div>
            </div>

            {/* Save Button Bar */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
              <span className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Info size={13} className="text-slate-400" />
                يتم حفظ البيانات مباشرة في جدول المتاجر ومزامنتها مع الويب.
              </span>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-6 bg-[#FF5900] hover:bg-[#d94b00] text-white rounded-xl text-xs font-black shadow-sm cursor-pointer flex items-center gap-2 transition disabled:opacity-50"
              >
                {saving ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />}
                <span>{saving ? 'جارٍ الحفظ والمزامنة…' : 'حفظ جميع الإعدادات'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Live Web Card Preview & Contract Info */}
        <div className="space-y-5">
          {/* Live Storefront Card Preview */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-black text-slate-900">
                <Sparkles size={14} className="text-orange-600" />
                <span>معاينة بطاقة المتجر للعملاء</span>
              </div>
              <span className="text-[10px] font-bold text-slate-400">مباشر</span>
            </div>

            <div className="rounded-2xl border border-slate-200 overflow-hidden bg-white shadow-xs">
              <div className="h-28 bg-slate-800 relative overflow-hidden">
                {activeBanner ? (
                  <img
                    src={activeBanner}
                    alt={form.name}
                    style={{ objectPosition: `center ${bannerPosY}%` }}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-r from-slate-900 to-orange-950 flex items-center justify-center text-white/30">
                    <StoreIcon size={28} />
                  </div>
                )}
                <span
                  className={`absolute top-2.5 right-2.5 text-[10px] font-black px-2 py-0.5 rounded-full border shadow-xs ${currentStatusMeta.activeClass}`}
                >
                  {currentStatusMeta.label}
                </span>
              </div>

              <div className="p-3.5 pt-0 relative">
                <div className="w-14 h-14 rounded-xl bg-white border-2 border-white shadow-md overflow-hidden -mt-7 mb-2">
                  {activeLogo ? (
                    <img src={activeLogo} alt={form.name} className="w-full h-full object-contain p-1" />
                  ) : (
                    <div className="w-full h-full bg-orange-50 text-orange-600 flex items-center justify-center font-black text-sm">
                      {(form.name || 'س').slice(0, 2)}
                    </div>
                  )}
                </div>

                <h4 className="font-black text-sm text-slate-900 truncate">{form.name || 'اسم المتجر'}</h4>
                <p className="text-[11px] text-slate-500 truncate">{form.type || 'متجر'}</p>

                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold text-slate-600">
                  <span className="flex items-center gap-1">
                    <Clock size={12} className="text-orange-600" />
                    {form.deliveryTime || '20 - 30 دقيقة'}
                  </span>
                  <span>التوصيل: {formatEGP(Number(form.deliveryFee) || 0)}</span>
                </div>
                <div className="mt-1 text-[10px] text-slate-400">
                  الحد الأدنى للطلب: {formatEGP(Number(form.minOrder) || 0)}
                </div>
              </div>
            </div>

            <a
              href={webStorePath}
              target="_blank"
              rel="noreferrer"
              className="w-full h-9 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-xs font-bold flex items-center justify-center gap-1.5 transition"
            >
              <span>فتح صفحة المتجر الحية على الويب</span>
              <ExternalLink size={12} />
            </a>
          </div>

          {/* Contract & Compliance (Read-Only) */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-3.5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <ShieldCheck size={16} />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">التعاقد والرسوم المعتمدة</h3>
                <p className="text-[11px] text-slate-500">تُدار مركزياً من إدارة سنجوب</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <span className="text-[10px] font-bold text-slate-400 block">نسبة العمولة</span>
                <span className="text-base font-black text-emerald-700 font-mono mt-0.5 block">
                  {userStore.commissionRate === undefined ? 'لم تُحدد' : `${userStore.commissionRate}%`}
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                <span className="text-[10px] font-bold text-slate-400 block">نسبة الضريبة</span>
                <span className="text-base font-black text-slate-900 font-mono mt-0.5 block">
                  {userStore.taxRate ?? 0}%
                </span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-bold">معرف المتجر:</span>
                <span className="font-mono text-slate-700 truncate max-w-[160px]" dir="ltr">
                  {targetUuid}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-bold">رابط الويب:</span>
                <span className="font-mono text-orange-700 truncate max-w-[160px]" dir="ltr">
                  {webStorePath}
                </span>
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Store Stoppages History */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-2xs space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
              <Power size={15} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">سجل فترات توقف المتجر عن العمل</h3>
              <p className="text-xs text-slate-500 mt-0.5">توثيق زمني لكل فترة توقف واستئناف تم تسجيلها لهذا الفرع</p>
            </div>
          </div>
          <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-xl">
            {stoppagesHistory.length} فترة مسجلة
          </span>
        </div>

        {stoppagesHistory.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-xs">
            لم تسجل أي فترات توقف سابقة لهذا المتجر؛ التشغيل منتظم ومستمر.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-400 text-[11px]">
                  <th className="py-2.5 font-bold">وقت التوقف</th>
                  <th className="py-2.5 font-bold">وقت الاستئناف</th>
                  <th className="py-2.5 font-bold">المدة الإجمالية</th>
                  <th className="py-2.5 font-bold">بواسطة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {stoppagesHistory.map((item: any) => (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 text-slate-700">
                      {new Date(item.stoppedAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
                    </td>
                    <td className="py-2.5 text-slate-700">
                      {item.resumedAt
                        ? new Date(item.resumedAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
                        : 'قيد التوقف'}
                    </td>
                    <td className="py-2.5">
                      <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-md font-bold text-[11px]">
                        {item.durationLabel || `${item.durationMinutes || 1} دقيقة`}
                      </span>
                    </td>
                    <td className="py-2.5 font-sans text-slate-600">{item.stoppedBy || 'مدير المتجر'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};

export default MerchantSettings;
