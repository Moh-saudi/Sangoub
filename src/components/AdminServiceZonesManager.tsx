import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin,
  Plus,
  Save,
  Trash2,
  RotateCcw,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Crosshair,
  Loader2,
  Eye,
  EyeOff,
  Compass,
  Pentagon,
  Circle as CircleIcon,
} from 'lucide-react';
import { authenticatedApi } from '../lib/authenticatedApi';
import { loadDeliveryCoverage } from '../lib/deliveryCoverage';
import { OSM_CONFIG } from '../services/osmRouting';
import {
  DEFAULT_SERVICE_ZONES_CONFIG,
  findMatchingServiceZone,
  readServiceZonesConfig,
  DEFAULT_DELIVERY_PRICING,
  type ServiceZone,
  type ZoneDeliveryFee,
  type ServiceZonesConfig,
  type ZoneMatchResult,
} from '../utils/serviceZones';

type MapClickMode = 'test' | 'pick-center' | 'draw-polygon';

export const AdminServiceZonesManager: React.FC = () => {
  const [config, setConfig] = useState<ServiceZonesConfig>(DEFAULT_SERVICE_ZONES_CONFIG);
  const [selectedZoneId, setSelectedZoneId] = useState<string>(DEFAULT_SERVICE_ZONES_CONFIG.zones[0].id);
  const [mapMode, setMapMode] = useState<MapClickMode>('test');
  const [testResult, setTestResult] = useState<{ lat: number; lng: number; result: ZoneMatchResult } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [updatedAt, setUpdatedAt] = useState('');
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const testMarkerRef = useRef<L.CircleMarker | null>(null);

  const mapModeRef = useRef<MapClickMode>(mapMode);
  const selectedZoneIdRef = useRef<string>(selectedZoneId);
  const configRef = useRef<ServiceZonesConfig>(config);

  useEffect(() => {
    mapModeRef.current = mapMode;
  }, [mapMode]);

  useEffect(() => {
    selectedZoneIdRef.current = selectedZoneId;
  }, [selectedZoneId]);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    let active = true;
    (async () => {
      setIsLoading(true);
      try {
        const saved = await loadDeliveryCoverage();
        if (active) {
          setConfig(saved.config);
          setUpdatedAt(saved.updatedAt);
          setSelectedZoneId(saved.config.zones[0]?.id || '');
        }
      } catch {
        if (active) setStatusMessage({ type: 'err', text: 'تعذر تحميل التغطية. أعد فتح الصفحة.' });
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Initialize Leaflet Map
  useEffect(() => {
    if (isLoading || !mapContainerRef.current) return;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const map = L.map(mapContainerRef.current, {
      center: [30.055, 31.725],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer(OSM_CONFIG.tileUrl, {
      attribution: OSM_CONFIG.attribution,
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    layersRef.current = group;

    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      const mode = mapModeRef.current;
      const activeId = selectedZoneIdRef.current;

      if (mode === 'test') {
        const match = findMatchingServiceZone(lat, lng, configRef.current);
        setTestResult({ lat, lng, result: match });
        if (testMarkerRef.current) {
          testMarkerRef.current.remove();
        }
        testMarkerRef.current = L.circleMarker([lat, lng], {
          radius: 8,
          color: match.allowed ? '#059669' : '#DC2626',
          fillColor: match.allowed ? '#10B981' : '#EF4444',
          fillOpacity: 0.9,
          weight: 2,
        })
          .bindPopup(
            match.allowed
              ? `✅ داخل النطاق: ${match.matchedZone?.name || 'مسموح'}`
              : `⛔ خارج النطاق (أقرب منطقة: ${match.nearestZone?.name || '-'})`
          )
          .addTo(map)
          .openPopup();
      } else if (mode === 'pick-center' && activeId) {
        const roundedLat = Number(lat.toFixed(5));
        const roundedLng = Number(lng.toFixed(5));
        setConfig((prev) => ({
          ...prev,
          zones: prev.zones.map((z) =>
            z.id === activeId ? { ...z, center: [roundedLat, roundedLng] } : z
          ),
        }));
        setStatusMessage({ type: 'ok', text: `تم تحديث مركز المنطقة إلى (${roundedLat}, ${roundedLng}) — اضغط حفظ لتطبيق التعديل.` });
      } else if (mode === 'draw-polygon' && activeId) {
        const pt: [number, number] = [Number(lat.toFixed(5)), Number(lng.toFixed(5))];
        setConfig((prev) => ({
          ...prev,
          zones: prev.zones.map((z) =>
            z.id === activeId
              ? {
                  ...z,
                  type: 'polygon',
                  polygon: [...(z.polygon || []), pt],
                }
              : z
          ),
        }));
      }
    });

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 250);

    return () => {
      map.remove();
      mapRef.current = null;
      layersRef.current = null;
      testMarkerRef.current = null;
    };
  }, [isLoading]);

  // Redraw zone overlays whenever config or selectedZoneId changes
  useEffect(() => {
    const group = layersRef.current;
    if (!group) return;
    group.clearLayers();

    for (const z of config.zones) {
      const isSelected = z.id === selectedZoneId;
      const color = z.active ? z.color || '#FF5900' : '#94A3B8';
      const style: L.PathOptions = {
        color,
        weight: isSelected ? 3 : 1.5,
        dashArray: z.active ? undefined : '6 6',
        fillColor: color,
        fillOpacity: z.active ? (isSelected ? 0.25 : 0.14) : 0.05,
      };

      let layer: L.Layer;
      if (z.type === 'polygon' && Array.isArray(z.polygon) && z.polygon.length >= 3) {
        layer = L.polygon(z.polygon, style);
      } else {
        layer = L.circle(z.center, { ...style, radius: z.radiusMeters });
      }

      if ('bindTooltip' in layer) {
        (layer as L.Path).bindTooltip(
          `${z.name} ${z.active ? '✅' : '⏸️ موقوفة'}`,
          { sticky: true }
        );
      }
      layer.on('click', () => {
        if (mapModeRef.current === 'test') return;
        setSelectedZoneId(z.id);
      });
      layer.addTo(group);

      // Show vertices when drawing polygon on selected zone
      if (isSelected && z.type === 'polygon' && Array.isArray(z.polygon)) {
        z.polygon.forEach((pt, idx) => {
          L.circleMarker(pt, {
            radius: 5,
            color: '#111827',
            fillColor: '#F59E0B',
            fillOpacity: 1,
            weight: 1.5,
          })
            .bindTooltip(`نقطة ${idx + 1}`)
            .addTo(group);
        });
      }
    }
  }, [config, selectedZoneId]);

  const selectedZone = config.zones.find((z) => z.id === selectedZoneId) || null;

  const focusZone = (zone: ServiceZone) => {
    setSelectedZoneId(zone.id);
    if (mapRef.current) {
      mapRef.current.flyTo(zone.center, 13, { duration: 0.7 });
    }
  };

  const updateSelectedZone = (patch: Partial<ServiceZone>) => {
    if (!selectedZoneId) return;
    setConfig((prev) => ({
      ...prev,
      zones: prev.zones.map((z) => (z.id === selectedZoneId ? { ...z, ...patch } : z)),
    }));
  };

  const handleAddZone = () => {
    const mapCenter = mapRef.current?.getCenter();
    const lat = mapCenter ? Number(mapCenter.lat.toFixed(5)) : 30.05;
    const lng = mapCenter ? Number(mapCenter.lng.toFixed(5)) : 31.72;
    const newZone: ServiceZone = {
      id: `zone-${Date.now()}`,
      name: 'منطقة تغطية جديدة',
      city: 'العاصمة الإدارية الجديدة',
      type: 'circle',
      center: [lat, lng],
      radiusMeters: 2000,
      active: true,
      color: '#FF5900',
    };
    setConfig((prev) => ({ ...prev, zones: [newZone, ...prev.zones] }));
    setSelectedZoneId(newZone.id);
    setMapMode('pick-center');
  };

  const handleDeleteZone = (id: string) => {
    setConfig((prev) => {
      const next = prev.zones.filter((z) => z.id !== id);
      if (selectedZoneId === id && next.length > 0) setSelectedZoneId(next[0].id);
      return { ...prev, zones: next };
    });
  };

  const handleResetDefaults = () => {
    setConfig(structuredClone(DEFAULT_SERVICE_ZONES_CONFIG));
    setSelectedZoneId(DEFAULT_SERVICE_ZONES_CONFIG.zones[0].id);
    setStatusMessage({ type: 'ok', text: 'تمت استعادة المناطق الافتراضية (بدر، حدائق العاصمة، زهرة العاصمة، الحي الحكومي، R1–R8). اضغط حفظ للاعتماد.' });
  };

  const priceError = config.zones.find((z) => z.deliveryFee && !(z.deliveryFee.min >= 0 && z.deliveryFee.max >= z.deliveryFee.min && z.deliveryFee.max <= 1000));
  const pricing = config.pricing ?? DEFAULT_DELIVERY_PRICING;
  const commission = pricing.courierCommissionPercent ?? 0;
  const cashLimit = pricing.courierCashLimit ?? 0;
  const pricePerKm = pricing.pricePerKm ?? 0;
  const pricingError = !(pricing.nearMeters >= 0 && pricing.farMeters > pricing.nearMeters && pricing.extraStopRatio >= 0 && pricing.extraStopRatio <= 2)
    || !(pricePerKm >= 0 && pricePerKm <= 200)
    || !(commission >= 0 && commission <= 50) || !(cashLimit >= 0 && cashLimit <= 100000);
  const updatePricing = (patch: Partial<typeof pricing>) =>
    setConfig((prev) => ({ ...prev, pricing: { ...(prev.pricing ?? DEFAULT_DELIVERY_PRICING), ...patch } }));

  const handleSave = async () => {
    if (!updatedAt || isSaving) return;
    if (priceError) {
      setStatusMessage({ type: 'err', text: `راجع سعر التوصيل في «${priceError.name}»: الحد الأقصى يجب أن يكون أكبر من أو يساوي الحد الأدنى.` });
      return;
    }
    if (pricingError) {
      setStatusMessage({ type: 'err', text: 'راجع إعدادات التسعير: مسافة الحد الأقصى أكبر من الأدنى، وعمولة سنجوب بين 0 و50%.' });
      return;
    }
    setIsSaving(true);
    setStatusMessage(null);
    try {
      const saved = await authenticatedApi('/api/admin-data', { action: 'save-service-coverage', config, expectedUpdatedAt: updatedAt });
      const updated = readServiceZonesConfig(saved.config);
      if (!updated || typeof saved.updatedAt !== 'string') throw new Error('تعذر تأكيد حفظ التغطية.');
      setConfig((current) => current === config ? updated : current);
      setUpdatedAt(saved.updatedAt);
      window.dispatchEvent(new Event('sangoub_coverage_updated'));
      setStatusMessage({ type: 'ok', text: 'تم حفظ مناطق التغطية.' });
    } catch (err: any) {
      setStatusMessage({ type: 'err', text: err?.message || 'تعذر حفظ الإعدادات. تأكد من صلاحيات الأدمن.' });
    } finally {
      setIsSaving(false);
    }
  };

  const activeCount = config.zones.filter((z) => z.active).length;

  return (
    <div className="space-y-5" dir="rtl">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div>
          <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
            <MapPin className="text-[#FF5900]" size={22} />
            إدارة مناطق التغطية الجغرافية (Geofencing)
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            تحكم دقيق في المناطق المسموح بالطلب والتوصيل إليها على الخريطة ({activeCount} منطقة نشطة من أصل {config.zones.length}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConfig((prev) => ({ ...prev, strictMode: !prev.strictMode }))}
            className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-2 border transition-all cursor-pointer ${
              config.strictMode
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}
          >
            {config.strictMode ? <ShieldCheck size={16} /> : <ShieldAlert size={16} />}
            <span>{config.strictMode ? 'التقييد الصارم: مفعّل (يمنع الحفظ خارج النطاق)' : 'التقييد الصارم: معطّل (تحذير فقط)'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={14} />
            <span>استعادة الافتراضي</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || !updatedAt}
            className="px-4 py-2 rounded-xl text-xs font-black bg-[#FF5900] hover:bg-[#E04D00] text-white flex items-center gap-2 shadow-sm disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            <span>حفظ واعتماد التغييرات</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-bold flex items-center gap-2 border ${
            statusMessage.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-800 border-red-200'
          }`}
        >
          {statusMessage.type === 'ok' ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Main Grid: Map + Zone Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Interactive Map */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMapMode('test')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  mapMode === 'test' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Compass size={14} />
                <span>اختبار نقطة على الخريطة</span>
              </button>
              <button
                type="button"
                onClick={() => setMapMode('pick-center')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  mapMode === 'pick-center' ? 'bg-[#FF5900] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Crosshair size={14} />
                <span>نقل مركز المنطقة بالنقر</span>
              </button>
              <button
                type="button"
                onClick={() => setMapMode('draw-polygon')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  mapMode === 'draw-polygon' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                <Pentagon size={14} />
                <span>رسم مضلّع دقيق بالنقر</span>
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="h-[460px] flex items-center justify-center bg-slate-50 rounded-xl text-slate-400 text-sm font-bold gap-2">
              <Loader2 className="animate-spin" size={18} />
              <span>جاري تحميل الخريطة...</span>
            </div>
          ) : (
            <div ref={mapContainerRef} className="w-full h-[460px] rounded-xl border border-slate-200 overflow-hidden z-0" />
          )}

          {testResult && (
            <div
              className={`rounded-xl p-3 text-xs font-bold border flex items-center justify-between gap-2 ${
                testResult.result.allowed
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {testResult.result.allowed ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                <span>
                  {testResult.result.allowed
                    ? `النقطة (${testResult.lat.toFixed(4)}, ${testResult.lng.toFixed(4)}) مسموحة — ضمن: ${testResult.result.matchedZone?.name || 'النطاق العام'}${testResult.result.matchedZone?.deliveryFee ? ` · التوصيل ${testResult.result.matchedZone.deliveryFee.min}–${testResult.result.matchedZone.deliveryFee.max} ج` : ''}`
                    : `النقطة (${testResult.lat.toFixed(4)}, ${testResult.lng.toFixed(4)}) محظورة (خارج النطاق) — أقرب منطقة: ${testResult.result.nearestZone?.name || '-'} (${(testResult.result.distanceToNearestMeters / 1000).toFixed(1)} كم)`}
                </span>
              </div>
            </div>
          )}

          {/* Outside Message Editor */}
          <div className="pt-2 border-t border-slate-100">
            <label className="block text-xs font-bold text-slate-700 mb-1">رسالة الرفض للعميل عند اختيار موقع خارج النطاق</label>
            <input
              type="text"
              value={config.outsideMessage}
              onChange={(e) => setConfig((prev) => ({ ...prev, outsideMessage: e.target.value }))}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 bg-slate-50 focus:bg-white focus:border-[#FF5900] outline-none"
            />
          </div>

          {/* Delivery pricing by distance */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div>
              <h4 className="text-xs font-black text-slate-900">تسعير التوصيل بالمسافة</h4>
              <p className="text-[11px] text-slate-500 mt-0.5 leading-5">
                كل منطقة لها حد أدنى وأقصى. المشوار القصير يدفع الحد الأدنى، ويزيد السعر مع المسافة حتى الحد الأقصى. المتجر بدون موقع محفوظ يدفع منتصف المدى.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="block">
                <span className="block text-[11px] font-bold text-slate-500 mb-1">الحد الأدنى حتى (كم)</span>
                <input
                  type="number" min={0} step={0.5} dir="ltr"
                  value={pricing.nearMeters / 1000}
                  onChange={(e) => updatePricing({ nearMeters: Math.round(Number(e.target.value) * 1000) })}
                  className="w-full border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-bold text-slate-500 mb-1">الحد الأقصى من (كم)</span>
                <input
                  type="number" min={0} step={0.5} dir="ltr"
                  value={pricing.farMeters / 1000}
                  onChange={(e) => updatePricing({ farMeters: Math.round(Number(e.target.value) * 1000) })}
                  className="w-full border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-bold text-slate-500 mb-1">سعر الكيلو الإضافي (ج.م / كم)</span>
                <input
                  type="number" min={0} max={200} step={0.5} dir="ltr"
                  value={pricePerKm}
                  onChange={(e) => updatePricing({ pricePerKm: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] font-bold text-slate-500 mb-1">المحطة الإضافية (% من الأدنى)</span>
                <input
                  type="number" min={0} max={200} step={5} dir="ltr"
                  value={Math.round(pricing.extraStopRatio * 100)}
                  onChange={(e) => updatePricing({ extraStopRatio: Number(e.target.value) / 100 })}
                  className="w-full border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono"
                />
              </label>
            </div>
            {pricePerKm > 0 && (
              <p className="text-[11px] font-bold text-emerald-700 m-0 tabular-nums">
                مثال لمسافة 5 كم (أساس 25 ج.م): {Math.ceil(25 + Math.max(0, 5 - pricing.nearMeters / 1000) * pricePerKm)} ج.م
              </p>
            )}
            {pricingError && <p className="text-[11px] font-bold text-red-600">تحقق من قيم المسافة وسعر الكيلو (0–200 ج.م).</p>}
          </div>

          <CourierTermsFields
            commissionPercent={pricing.courierCommissionPercent ?? 0}
            cashLimit={pricing.courierCashLimit ?? 0}
            onChange={updatePricing}
          />
        </div>

        {/* Right: Zones List & Selected Zone Controls */}
        <div className="lg:col-span-5 space-y-4">
          {/* Selected Zone Editor */}
          {selectedZone && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900">تعديل المنطقة المحددة</h3>
                <button
                  type="button"
                  onClick={() => updateSelectedZone({ active: !selectedZone.active })}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer ${
                    selectedZone.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {selectedZone.active ? <Eye size={13} /> : <EyeOff size={13} />}
                  <span>{selectedZone.active ? 'مفعّلة' : 'موقوفة'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">اسم المنطقة</label>
                  <input
                    type="text"
                    value={selectedZone.name}
                    onChange={(e) => updateSelectedZone({ name: e.target.value })}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">المدينة / القطاع</label>
                  <input
                    type="text"
                    value={selectedZone.city}
                    onChange={(e) => updateSelectedZone({ city: e.target.value })}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
                  />
                </div>
              </div>

              {/* Shape Mode: Circle vs Polygon */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateSelectedZone({ type: 'circle' })}
                  className={`flex-1 py-1.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                    selectedZone.type === 'circle'
                      ? 'bg-orange-50 border-[#FF5900] text-[#FF5900]'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <CircleIcon size={13} />
                  <span>دائرة بنصف قطر</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateSelectedZone({ type: 'polygon' });
                    setMapMode('draw-polygon');
                  }}
                  className={`flex-1 py-1.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                    selectedZone.type === 'polygon'
                      ? 'bg-indigo-50 border-indigo-500 text-indigo-700'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <Pentagon size={13} />
                  <span>مضلّع حر ({selectedZone.polygon?.length || 0} نقطة)</span>
                </button>
              </div>

              {selectedZone.type === 'circle' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>نصف قطر التغطية (متر)</span>
                    <span className="text-[#FF5900]">{selectedZone.radiusMeters} م ({(selectedZone.radiusMeters / 1000).toFixed(2)} كم)</span>
                  </div>
                  <input
                    type="range"
                    min={300}
                    max={10000}
                    step={100}
                    value={selectedZone.radiusMeters}
                    onChange={(e) => updateSelectedZone({ radiusMeters: Number(e.target.value) })}
                    className="w-full accent-[#FF5900]"
                  />
                </div>
              ) : (
                <div className="flex items-center justify-between bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2 text-xs">
                  <span className="font-bold text-indigo-900">انقر على الخريطة لإضافة زوايا المضلّع</span>
                  <button
                    type="button"
                    onClick={() => updateSelectedZone({ polygon: [] })}
                    className="text-red-600 font-black hover:underline cursor-pointer"
                  >
                    مسح النقاط
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">خط العرض (Lat)</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={selectedZone.center[0]}
                    onChange={(e) =>
                      updateSelectedZone({ center: [Number(e.target.value), selectedZone.center[1]] })
                    }
                    className="w-full border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">خط الطول (Lng)</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={selectedZone.center[1]}
                    onChange={(e) =>
                      updateSelectedZone({ center: [selectedZone.center[0], Number(e.target.value)] })
                    }
                    className="w-full border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-mono"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <ZonePriceEditor zone={selectedZone} onChange={(deliveryFee) => updateSelectedZone({ deliveryFee })} />
              </div>
            </div>
          )}

          {/* Zones List */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">قائمة المناطق ({config.zones.length})</h3>
              <button
                type="button"
                onClick={handleAddZone}
                className="px-3 py-1.5 rounded-xl text-xs font-black bg-slate-900 text-white hover:bg-slate-800 flex items-center gap-1 cursor-pointer"
              >
                <Plus size={14} />
                <span>إضافة منطقة</span>
              </button>
            </div>

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {config.zones.map((z) => {
                const isSelected = z.id === selectedZoneId;
                return (
                  <div
                    key={z.id}
                    onClick={() => focusZone(z)}
                    className={`p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                      isSelected
                        ? 'border-[#FF5900] bg-orange-50/50'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: z.active ? z.color || '#FF5900' : '#94A3B8' }}
                        />
                        <span className="text-xs font-black text-slate-900 truncate">{z.name}</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {z.city} · {z.type === 'polygon' ? `مضلّع (${z.polygon?.length || 0} نقطة)` : `نطاق ${(z.radiusMeters / 1000).toFixed(1)} كم`}
                        {z.deliveryFee && <span className="font-black text-[#08766b]"> · توصيل {formatZonePrice(z.deliveryFee)}</span>}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            zones: prev.zones.map((item) =>
                              item.id === z.id ? { ...item, active: !item.active } : item
                            ),
                          }))
                        }
                        className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                          z.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {z.active ? 'نشطة' : 'موقوفة'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteZone(z.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                        title="حذف المنطقة"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <ZonePriceTable
        zones={config.zones}
        selectedZoneId={selectedZoneId}
        onSelect={focusZone}
        onChange={(id, patch) =>
          setConfig((prev) => ({ ...prev, zones: prev.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)) }))
        }
      />
    </div>
  );
};

/** "25 ج", or "25–40 ج" when the price rises with distance. */
function formatZonePrice(fee: ZoneDeliveryFee): string {
  return fee.max > fee.min ? `${fee.min}–${fee.max} ج` : `${fee.min} ج`;
}

const priceInput =
  'w-20 border border-slate-200 rounded-xl px-2.5 py-1.5 text-sm font-bold tabular-nums text-center focus:outline-none focus:ring-2 focus:ring-[#007d92] focus:border-transparent';

/** The selected zone's price: one figure, or a range that rises with distance. */
const ZonePriceEditor: React.FC<{
  zone: ServiceZone;
  onChange: (fee: ZoneDeliveryFee | undefined) => void;
}> = ({ zone, onChange }) => {
  const fee = zone.deliveryFee;
  const rises = !!fee && fee.max > fee.min;
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-black text-slate-900">سعر التوصيل للعميل</span>
        <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={!!fee}
            onChange={(e) => onChange(e.target.checked ? { min: 25, max: 25 } : undefined)}
            className="w-4 h-4 accent-[#FF5900]"
          />
          <span>مسعّرة</span>
        </label>
      </div>
      {fee ? (
        <>
          <label className="flex items-center gap-2">
            <input
              type="number" min={0} max={1000} step={1} dir="ltr"
              value={fee.min}
              onChange={(e) => {
                const min = Number(e.target.value);
                onChange({ min, max: rises ? Math.max(fee.max, min) : min });
              }}
              className={priceInput}
              aria-label={`سعر التوصيل في ${zone.name}`}
            />
            <span className="text-xs font-bold text-slate-600">جنيه للمشوار</span>
          </label>
          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={rises}
              onChange={(e) => onChange({ min: fee.min, max: e.target.checked ? fee.min + 10 : fee.min })}
              className="w-4 h-4 accent-[#FF5900]"
            />
            <span>يزيد مع المسافة للمشاوير البعيدة</span>
          </label>
          {rises && (
            <label className="flex items-center gap-2 ps-6">
              <span className="text-xs font-bold text-slate-500">حتى</span>
              <input
                type="number" min={fee.min} max={1000} step={1} dir="ltr"
                value={fee.max}
                onChange={(e) => onChange({ min: fee.min, max: Number(e.target.value) })}
                className={priceInput}
                aria-label={`أقصى سعر في ${zone.name}`}
              />
              <span className="text-xs font-bold text-slate-500">جنيه</span>
            </label>
          )}
          {fee.max < fee.min && <p className="text-xs font-bold text-red-600">أقصى سعر أقل من السعر الأساسي.</p>}
          <p className="text-xs text-slate-500 leading-relaxed">
            يدفعه العميل عند الطلب لعنوان داخل المنطقة، مهما كان المتجر. كل متجر زيادة في نفس الطلب يضيف جزءًا من السعر.
          </p>
        </>
      ) : (
        <p className="text-xs text-slate-500">غير مسعّرة: يدفع العميل سعر التوصيل المسجل في بيانات كل متجر.</p>
      )}
    </div>
  );
};

/** Every zone's price on one sheet, for changing prices without opening each zone. */
const ZonePriceTable: React.FC<{
  zones: ServiceZone[];
  selectedZoneId: string;
  onSelect: (zone: ServiceZone) => void;
  onChange: (id: string, patch: Partial<ServiceZone>) => void;
}> = ({ zones, selectedZoneId, onSelect, onChange }) => {
  const priced = zones.filter((z) => z.active && z.deliveryFee).length;
  return (
    <section className="bg-white border border-slate-200 rounded-2xl" aria-labelledby="zone-prices-title">
      <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 pb-3 border-b border-slate-100">
        <h3 id="zone-prices-title" className="text-sm font-black text-slate-900">أسعار التوصيل حسب المنطقة</h3>
        <p className="text-xs text-slate-500">
          {priced} من {zones.length} منطقة مسعّرة ونشطة. التعديلات تُعتمد بزر «حفظ» أعلى الصفحة.
        </p>
      </header>
      {zones.length === 0 ? (
        <p className="px-4 py-6 text-xs text-slate-500">لا توجد مناطق بعد. أضف منطقة من القائمة ثم حدّد سعرها هنا.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-xs text-slate-500 text-start">
                <th scope="col" className="px-4 py-2 text-start font-bold">المنطقة</th>
                <th scope="col" className="px-2 py-2 text-start font-bold">الحالة</th>
                <th scope="col" className="px-2 py-2 text-start font-bold">السعر (جنيه)</th>
                <th scope="col" className="px-2 py-2 text-start font-bold">حتى، للمشاوير البعيدة</th>
              </tr>
            </thead>
            <tbody>
              {zones.map((z) => {
                const fee = z.deliveryFee;
                const selected = z.id === selectedZoneId;
                return (
                  <tr key={z.id} className={`border-t border-slate-100 ${selected ? 'bg-[#fff0e7]' : ''} ${z.active ? '' : 'text-slate-400'}`}>
                    <td className="px-4 py-2">
                      <button
                        type="button"
                        onClick={() => onSelect(z)}
                        className="flex items-center gap-2 font-black text-slate-900 hover:text-[#b83f00] text-start cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-[#007d92]"
                      >
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: z.active ? z.color || '#FF5900' : '#64748B' }} />
                        <span className={z.active ? '' : 'text-slate-400'}>{z.name}</span>
                      </button>
                    </td>
                    <td className="px-2 py-2">
                      <button
                        type="button"
                        onClick={() => onChange(z.id, { active: !z.active })}
                        className={`px-2 py-1 rounded-lg text-xs font-black cursor-pointer ${z.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}
                        aria-pressed={z.active}
                      >
                        {z.active ? 'نشطة' : 'موقوفة'}
                      </button>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number" min={0} max={1000} step={1} dir="ltr"
                        placeholder="سعر المتجر"
                        value={fee ? fee.min : ''}
                        onChange={(e) => {
                          if (e.target.value === '') return onChange(z.id, { deliveryFee: undefined });
                          const min = Number(e.target.value);
                          onChange(z.id, { deliveryFee: { min, max: fee && fee.max > fee.min ? Math.max(fee.max, min) : min } });
                        }}
                        className={`${priceInput} w-24 placeholder:text-xs placeholder:font-normal`}
                        aria-label={`سعر التوصيل في ${z.name}`}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        type="number" min={fee?.min ?? 0} max={1000} step={1} dir="ltr"
                        disabled={!fee}
                        placeholder="—"
                        value={fee && fee.max > fee.min ? fee.max : ''}
                        onChange={(e) => fee && onChange(z.id, { deliveryFee: { min: fee.min, max: e.target.value === '' ? fee.min : Number(e.target.value) } })}
                        className={`${priceInput} w-24 disabled:bg-slate-50 disabled:text-slate-300`}
                        aria-label={`أقصى سعر في ${z.name}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

/** Sangoub's cut of the delivery fee and the cash a courier may hold, for independent couriers. */
const CourierTermsFields: React.FC<{
  commissionPercent: number;
  cashLimit: number;
  onChange: (patch: { courierCommissionPercent?: number; courierCashLimit?: number }) => void;
}> = ({ commissionPercent, cashLimit, onChange }) => {
  const example = 25;
  const cut = Math.round(example * commissionPercent) / 100;
  return (
    <div className="pt-3 border-t border-slate-100 space-y-2">
      <div>
        <h4 className="text-xs font-black text-slate-900">حساب المناديب المستقلين</h4>
        <p className="text-xs text-slate-500 mt-0.5 leading-5">
          لا يسري على مناديب المتاجر. الإكرامية تذهب كاملة للمندوب. تقدر تحدد نسبة خاصة لأي مندوب من صفحة حسابات المناديب.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="block text-xs font-bold text-slate-500 mb-1">النسبة العامة لسنجوب من التوصيل (%)</span>
          <input
            type="number" min={0} max={50} step={1} dir="ltr"
            value={commissionPercent}
            onChange={(e) => onChange({ courierCommissionPercent: Number(e.target.value) })}
            className="w-full border border-slate-200 rounded-xl px-2.5 py-1.5 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007d92]"
          />
        </label>
        <label className="block">
          <span className="block text-xs font-bold text-slate-500 mb-1">أقصى كاش مع المندوب (جنيه)</span>
          <input
            type="number" min={0} max={100000} step={50} dir="ltr"
            value={cashLimit}
            onChange={(e) => onChange({ courierCashLimit: Number(e.target.value) })}
            className="w-full border border-slate-200 rounded-xl px-2.5 py-1.5 text-sm font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007d92]"
          />
        </label>
      </div>
      <p className="text-xs text-slate-600 leading-5 tabular-nums">
        مشوار بـ {example} ج: سنجوب {cut} ج، والمندوب {Math.round((example - cut) * 100) / 100} ج.
        {cashLimit > 0
          ? ` لو الكاش اللي معاه لسنجوب زاد عن ${cashLimit} ج، الطلبات الجديدة توقف عنه لحد ما يسدّد.`
          : ' بدون حد للكاش: الطلبات لا توقف عن المندوب مهما كان معه.'}
      </p>
      {!(commissionPercent >= 0 && commissionPercent <= 50) && <p className="text-xs font-bold text-red-600">العمولة بين 0 و50%.</p>}
    </div>
  );
};
