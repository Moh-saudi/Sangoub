import { placeAddress, uniqueAddress, usableDeliveryAddress } from '../../services/deliveryAddress';
import { searchOsm } from '../../services/osmClient';
import { OSM_CONFIG } from '../../services/osmRouting';
import { findMatchingServiceZone } from '../../utils/serviceZones';
import { getAccurateCurrentPosition } from '../../lib/browserGeolocation';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useStore, type ServiceArea } from '../context/StoreContext';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  MapPin,
  Search,
  Check,
  X,
  Navigation,
  Loader2,
  Building,
  Compass
} from 'lucide-react';

interface ServiceAreaModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface SearchResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  type?: string;
  address?: Record<string,string>;
}

export const ServiceAreaModal: React.FC<ServiceAreaModalProps> = ({ isOpen, onClose }) => {
  const { serviceArea, saveDeliveryLocation, user, serviceZonesConfig, serviceCoverageError, refreshDeliveryCoverage } = useStore();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  // Dynamic Location State
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number }>({
    lat: serviceArea.latitude ?? 30.025,
    lng: serviceArea.longitude ?? 31.725,
  });
  const [pointSelected, setPointSelected] = useState(serviceArea.latitude !== undefined && serviceArea.longitude !== undefined);
  const [resolvedAddress, setResolvedAddress] = useState<string>(
    serviceArea.id !== 'default_map' ? serviceArea.name : ''
  );
  const [detectedCity, setDetectedCity] = useState<string>(serviceArea.city || '');
  const [isResolving, setIsResolving] = useState<boolean>(false);
  const [extraBuildingDetails, setExtraBuildingDetails] = useState<string>(serviceArea.details || '');
  const [addressTitle, setAddressTitle] = useState<string>('المنزل');
  const [error, setError] = useState('');
  const [gpsNotice, setGpsNotice] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const selectedPlace = useRef<{lat:number;lng:number} | null>(null);
  const gpsAbortRef = useRef<AbortController | null>(null);
  const manualAddress = useRef(false);
  const reverseRequest = useRef(0);
  const searchRequest = useRef(0);
  const reverseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reverseAbort = useRef<AbortController | null>(null);
  const searchAbort = useRef<AbortController | null>(null);

  // Live Map Search State
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [showResultsDropdown, setShowResultsDropdown] = useState<boolean>(false);
  const [isLocatingUser, setIsLocatingUser] = useState<boolean>(false);
  const searchTimeoutRef = useRef<any>(null);

  const zoneMatch = useMemo(
    () => serviceZonesConfig ? findMatchingServiceZone(currentCoords.lat, currentCoords.lng, serviceZonesConfig) : null,
    [currentCoords.lat, currentCoords.lng, serviceZonesConfig]
  );

  const isOutsideZone = pointSelected && Boolean(zoneMatch && !zoneMatch.matchedZone);
  const outsideBlocked = isOutsideZone && serviceZonesConfig?.strictMode;

  useEffect(() => {
    if (!isOpen) return;
    void refreshDeliveryCoverage();
    const refresh = () => void refreshDeliveryCoverage();
    window.addEventListener('sangoub_coverage_updated', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('sangoub_coverage_updated', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [isOpen, refreshDeliveryCoverage]);

  const reverseGeocode = useCallback((lat: number, lng: number) => {
    const request = ++reverseRequest.current;
    clearTimeout(reverseTimer.current);
    reverseAbort.current?.abort();
    setResolvedAddress('');
    setDetectedCity('');
    setError('');
    setIsResolving(true);
    reverseTimer.current = setTimeout(async () => {
      const controller = new AbortController();
      reverseAbort.current = controller;
      try {
        const response = await searchOsm({coordinates:{latitude:lat,longitude:lng}}, { signal: controller.signal });
        if (request !== reverseRequest.current) return;
        const place = response.results?.[0];
        const address = place && placeAddress(place);
        if (!address) throw new Error('لم يُعثر على اسم الشارع؛ اكتب عنوان التوصيل يدويًا.');
        setResolvedAddress(address);
        setDetectedCity(place.address?.city || place.address?.town || place.address?.state || '');
      } catch (err: any) {
        if (request !== reverseRequest.current) return;
        const isAborted = err?.name === 'AbortError' || err?.message === 'Aborted';
        setError(
          isAborted
            ? 'تعذر قراءة اسم الشارع تلقائيًا؛ اكتب العنوان يدويًا.'
            : err instanceof Error
            ? err.message
            : 'تعذر قراءة العنوان؛ اكتبه يدويًا.'
        );
      } finally {
        if (request === reverseRequest.current) setIsResolving(false);
      }
    }, 1100);
  }, [user?.id]);

  useEffect(() => {
    if (!isOpen) return;
    setPointSelected(serviceArea.latitude !== undefined && serviceArea.longitude !== undefined);
    setCurrentCoords({lat: serviceArea.latitude ?? 30.025, lng: serviceArea.longitude ?? 31.725});
    const details = serviceArea.details?.trim() || '';
    const suffix = ' (' + details + ')';
    const savedStreet = details && serviceArea.name.endsWith(suffix)
      ? serviceArea.name.slice(0, -suffix.length)
      : serviceArea.name;
    setResolvedAddress(serviceArea.id === 'default_map' ? '' : savedStreet);
    setExtraBuildingDetails(details);
    setAddressTitle(serviceArea.title || 'المنزل');
    setDetectedCity(serviceArea.city || '');
    setError('');
    setGpsNotice('');
    manualAddress.current = false;
    setSearchQuery('');
    setSearchResults([]);
    setShowResultsDropdown(false);
    return () => {
      reverseRequest.current++; searchRequest.current++;
      clearTimeout(reverseTimer.current); clearTimeout(searchTimeoutRef.current);
      reverseAbort.current?.abort(); searchAbort.current?.abort();
      gpsAbortRef.current?.abort();
      setIsResolving(false); setIsSearching(false); setIsLocatingUser(false);
    };
  }, [isOpen, user?.id]);

  // Initialize Interactive Leaflet Map
  useEffect(() => {
    if (!isOpen) return;

    let sizeTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      if (!mapContainerRef.current) return;

      // Clean up previous instance if exists
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const initialLat = serviceArea.latitude ?? 30.025;
      const initialLng = serviceArea.longitude ?? 31.725;

      const map = L.map(mapContainerRef.current, {
        center: [initialLat, initialLng],
        zoom: 15,
        zoomControl: false,
      });

      L.tileLayer(OSM_CONFIG.tileUrl, {
      attribution: OSM_CONFIG.attribution,
        maxZoom: 19,
      }).addTo(map);

      // Add Zoom Control
      L.control.zoom({ position: 'bottomright' }).addTo(map);

      // Force size invalidation so tiles render fully
      map.invalidateSize({pan:false});
      sizeTimer = setTimeout(() => map.invalidateSize({pan:false}), 300);

      map.on('dragstart', () => setGpsNotice(''));

      // Listen to map pan/drag end
      let lastCenter = {lat: initialLat, lng: initialLng};
      map.on('moveend', () => {
        const center = map.getCenter();
        if (Math.abs(center.lat-lastCenter.lat) < 0.000001 && Math.abs(center.lng-lastCenter.lng) < 0.000001) return;
        lastCenter = {lat:center.lat,lng:center.lng};
        manualAddress.current = false;
        setPointSelected(true);
        setCurrentCoords({ lat: center.lat, lng: center.lng });
        if (selectedPlace.current && Math.abs(center.lat-selectedPlace.current.lat)<0.000001 && Math.abs(center.lng-selectedPlace.current.lng)<0.000001) { selectedPlace.current=null; return; }
        selectedPlace.current=null;
        reverseGeocode(center.lat, center.lng);
      });

      // Listen to direct map clicks
      map.on('click', (e: L.LeafletMouseEvent) => {
        map.panTo(e.latlng);
      });

      mapInstanceRef.current = map;

      // Initial reverse geocode if empty
      if (!manualAddress.current && (!resolvedAddress || serviceArea.id === 'default_map')) {
        reverseGeocode(initialLat, initialLng);
      }
    }, 100);

    return () => {
      clearTimeout(timer);
      clearTimeout(sizeTimer);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [isOpen, user?.id]);

  // Handle Search Input Change with Debounce
  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    const request = ++searchRequest.current;
    clearTimeout(searchTimeoutRef.current);
    searchAbort.current?.abort();
    setSearchResults([]); setShowResultsDropdown(false); setIsSearching(false);
    if (value.trim().length < 3) return;
    setIsSearching(true);
    searchTimeoutRef.current = setTimeout(async () => {
      const controller = new AbortController(); searchAbort.current = controller;
      try {
        const response = await searchOsm({query:value.trim()}, {signal:controller.signal});
        if (request !== searchRequest.current) return;
        const data: SearchResult[] = response.results || [];
        setSearchResults(data); setShowResultsDropdown(data.length > 0);
        setError(data.length ? '' : 'لا توجد نتائج داخل نطاق الخدمة؛ اكتب عنوانك يدويًا.');
      } catch (err) {
        if (request === searchRequest.current) setError(err instanceof Error ? err.message : 'تعذر البحث؛ اكتب العنوان يدويًا.');
      } finally { if (request === searchRequest.current) setIsSearching(false); }
    }, 1100);
  };

  // Select Search Result & Pan Map
  const handleSelectSearchResult = (result: SearchResult) => {
    const lat = parseFloat(result.lat);
    const lon = parseFloat(result.lon);

    setPointSelected(true);
    setCurrentCoords({ lat, lng: lon });
    setShowResultsDropdown(false);
    setSearchQuery('');

    reverseRequest.current++; clearTimeout(reverseTimer.current); reverseAbort.current?.abort();
    searchRequest.current++; clearTimeout(searchTimeoutRef.current); searchAbort.current?.abort();
    setIsResolving(false); setIsSearching(false);
    selectedPlace.current={lat,lng:lon};
    setResolvedAddress(placeAddress(result));
    setDetectedCity(result.address?.city || result.address?.town || result.address?.state || '');
    setError('');
    setGpsNotice('');

    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([lat, lon], 16, { duration: 1.2 });
      setTimeout(() => {
        mapInstanceRef.current?.invalidateSize({pan:false});
      }, 500);
    }
  };

  // Current GPS Location Finder (Direct Fly-to)
  const handleFlyToCurrentLocation = async () => {
    gpsAbortRef.current?.abort();
    const controller = new AbortController();
    gpsAbortRef.current = controller;
    setIsLocatingUser(true);
    setError('');
    setGpsNotice('');

    try {
      const fix = await getAccurateCurrentPosition({ signal: controller.signal });
      if (controller.signal.aborted) return;

      setPointSelected(true);
      setCurrentCoords({ lat: fix.latitude, lng: fix.longitude });

      if (mapInstanceRef.current) {
        mapInstanceRef.current.flyTo(
          [fix.latitude, fix.longitude],
          fix.isVeryApproximate ? 14 : 16,
          { duration: 1 }
        );
        setTimeout(() => {
          mapInstanceRef.current?.invalidateSize({ pan: false });
        }, 300);
      }

      reverseGeocode(fix.latitude, fix.longitude);

      if (fix.isVeryApproximate) {
        setGpsNotice(
          `المتصفح يحدد موقعًا تقريبيًا فقط (${fix.accuracyLabel}) لعدم توفر GPS دقيق على هذا الجهاز — حرّك الخريطة لوضع الدبوس على موقعك الصحيح أو ابحث باسم المكان.`
        );
      } else if (fix.isApproximate) {
        setGpsNotice(
          `تم تحديد موقعك بدقة تقريبية (${fix.accuracyLabel}) — يمكنك تحريك الخريطة لضبط النقطة بدقة.`
        );
      }
    } catch (err) {
      if (!controller.signal.aborted && (err as { name?: string })?.name !== 'AbortError') {
        setError(
          err instanceof Error
            ? err.message
            : 'تعذر الوصول إلى GPS؛ اسمح بالموقع أو حدد النقطة على الخريطة.'
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsLocatingUser(false);
      }
    }
  };

  // Confirm Location Submission
  const handleConfirmLocation = async () => {
    if (!serviceZonesConfig || outsideBlocked || isSaving || !usableDeliveryAddress(resolvedAddress)) return;
    setIsSaving(true); setError('');
    try {
      const baseAddr = uniqueAddress([resolvedAddress]);
      const details = extraBuildingDetails.trim();
      const finalAddress = details && !baseAddr.includes(details) ? `${baseAddr} (${details})` : baseAddr;
      await saveDeliveryLocation(
        {
          id: user ? `account_${user.id}` : 'guest_location',
          name: finalAddress,
          deliveryTime: '',
          active: true,
          ...(pointSelected ? { latitude: currentCoords.lat, longitude: currentCoords.lng } : {}),
          city: detectedCity,
          details,
          title: addressTitle,
        },
        { title: addressTitle }
      );
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : 'تعذر حفظ العنوان؛ حاول مجددًا.'); }
    finally { setIsSaving(false); }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-xs select-none"
      dir="rtl" role="dialog" aria-modal="true" aria-label="عنوان التوصيل"
    >
      <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-[#E7E9EE] relative animate-in fade-in zoom-in-95 duration-150 max-h-[94dvh] overflow-y-auto flex flex-col font-['Cairo',sans-serif] overflow-hidden">
        
        {/* Modal Top Bar */}
        <div className="p-3.5 sm:p-4 border-b border-[#E5E7EB] flex items-center justify-between bg-white shrink-0 z-20">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-2xl bg-[#FFF2EC] text-[#FF5900] flex items-center justify-center shrink-0 shadow-xs">
              <Compass size={20} />
            </div>
            <div>
              <h3 className="font-black text-sm sm:text-base text-[#111827]">
                حدد عنوان التوصيل
              </h3>
              <p className="text-[10px] text-[#6B7280]">
                اختر نقطة التوصيل وأكمل اسم الشارع ورقم المبنى
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-[#6B7280] hover:bg-[#F3F4F6] transition-colors cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        {/* Dynamic Search Input Floating on Top */}
        <div className="p-3 bg-[#F9FAFB] border-b border-[#E5E7EB] relative z-30 shrink-0">
          <div className="relative">
            <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="ابحث عن اسم الشارع، الحي، أو المدينة..."
              className="w-full pr-9 pl-8 py-2 text-xs bg-white border border-[#D1D5DB] rounded-xl focus:border-[#FF5900] focus:ring-1 focus:ring-[#FF5900] outline-none text-[#111827] font-bold shadow-2xs"
            />
            {isSearching && (
              <Loader2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#FF5900] animate-spin" />
            )}
          </div>

          {/* Search Autocomplete Dropdown */}
          {showResultsDropdown && searchResults.length > 0 && (
            <div className="absolute top-full inset-x-3 mt-1 bg-white rounded-2xl shadow-xl border border-[#E5E7EB] overflow-hidden z-50 max-h-56 overflow-y-auto divide-y divide-[#F3F4F6]">
              {searchResults.map((res) => (
                <button
                  key={res.place_id}
                  type="button"
                  onClick={() => handleSelectSearchResult(res)}
                  className="w-full p-2.5 text-right text-xs hover:bg-[#FFF2EC] flex items-center gap-2 text-[#374151] transition-colors cursor-pointer"
                >
                  <MapPin size={14} className="text-[#FF5900] shrink-0" />
                  <span className="font-bold truncate">{res.display_name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Interactive Map Canvas with Floating Center Pin */}
        <div className="relative flex-1 w-full bg-[#E5E7EB] overflow-hidden" style={{ minHeight: '220px' }}>
          
          {/* Explicitly Sized Map Container */}
          <div
            ref={mapContainerRef}
            id="sangoub-leaflet-map"
            style={{ width: '100%', height: '220px', zIndex: 10 }}
            className="w-full"
          />

          {/* Floating Center Pin */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-full pointer-events-none z-[400] flex flex-col items-center">
            <div aria-live="polite" className={`max-w-[220px] text-white text-[10px] font-black px-2.5 py-1 rounded-full shadow-lg mb-1 flex items-center gap-1 border border-white/20 ${isOutsideZone ? 'bg-red-600' : 'bg-[#111827]'}`}>
              <span className={`w-1.5 h-1.5 shrink-0 rounded-full animate-ping ${isOutsideZone ? 'bg-white' : 'bg-[#FF5900]'}`} />
              <span className="break-words [overflow-wrap:anywhere]">{isOutsideZone ? serviceZonesConfig?.outsideMessage : isResolving ? 'جاري قراءة العنوان...' : 'نقطة توصيل طلبك'}</span>
            </div>

            <svg
              className={`w-9 h-9 drop-shadow-md ${isOutsideZone ? 'text-red-600' : 'text-[#FF5900]'}`}
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path d="M12 0C7.58 0 4 3.58 4 8c0 5.25 7 13 8 13s8-7.75 8-13c0-4.42-3.58-8-8-8zm0 11c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3z" />
            </svg>
            <div className="w-2.5 h-1 bg-black/30 rounded-full blur-[1px] -mt-0.5" />
          </div>

          {/* Floating 'Fly to Current Location' Button */}
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              void handleFlyToCurrentLocation();
            }}
            disabled={isLocatingUser}
            className="absolute bottom-4 left-4 z-[400] p-2.5 rounded-2xl bg-white shadow-lg border border-[#E5E7EB] text-[#374151] hover:text-[#FF5900] active:scale-95 transition-all cursor-pointer flex items-center gap-1.5 text-xs font-bold"
            title="الانتقال إلى موقعي الحالي"
          >
            <Navigation size={16} className={`text-[#FF5900] ${isLocatingUser ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">موقعي الحالي</span>
          </button>
        </div>

        {/* Resolved Address & Building Details Bottom Form */}
        <div className="p-3.5 sm:p-4 bg-white border-t border-[#E5E7EB] shrink-0 space-y-2.5 z-20">
          
          {/* Resolved Dynamic Location Info */}
          <div className="bg-[#FFF8F5] border border-[#FFD4C2] rounded-2xl p-2.5 flex items-start gap-2.5">
            <div className="w-7 h-7 rounded-xl bg-[#FF5900] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
              <MapPin size={15} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-black text-[#9A3412]">
                  عنوان التوصيل:
                </p>
                {detectedCity && (
                  <span className="text-[9px] bg-white text-[#FF5900] font-black px-1.5 py-0.5 rounded-md border border-[#FFD4C2]">
                    {detectedCity}
                  </span>
                )}
              </div>
              <p className="text-xs font-black text-[#111827] mt-0.5 line-clamp-2 leading-snug">
                {isResolving ? (
                  <span className="text-[#6B7280] font-normal flex items-center gap-1.5">
                    <Loader2 size={12} className="animate-spin text-[#FF5900]" />
                    جاري قراءة الشارع والحي من الخريطة...
                  </span>
                ) : (
                  resolvedAddress || 'قم بتحريك الخريطة لتحديد عنوانك'
                )}
              </p>
            </div>
          </div>

          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
          {gpsNotice && (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">
              {gpsNotice}
            </p>
          )}
          {serviceCoverageError && <div className="flex items-center gap-2 text-xs text-red-700" role="alert">
            <span>{serviceCoverageError}</span>
            <button type="button" className="font-bold underline" onClick={() => void refreshDeliveryCoverage()}>إعادة المحاولة</button>
          </div>}
          <label className="block text-xs font-bold">
            الشارع والمنطقة أو أقرب علامة مميزة
            <input aria-label="الشارع والمنطقة أو أقرب علامة مميزة" value={resolvedAddress} maxLength={350}
              onChange={e => { manualAddress.current = true; reverseRequest.current++; clearTimeout(reverseTimer.current); reverseAbort.current?.abort(); setIsResolving(false); setResolvedAddress(e.target.value); }}
              className="w-full border rounded-xl p-2 mt-1" placeholder="اسم الشارع، المنطقة، وأقرب علامة مميزة" />
          </label>
          {/* Address Label Selector (المنزل / العمل / أخرى) */}
          <div className="flex items-center gap-1.5">
            {['المنزل', 'العمل', 'موقع آخر'].map((lbl) => (
              <button
                key={lbl}
                type="button"
                onClick={() => setAddressTitle(lbl)}
                className={`px-3 py-1 rounded-full text-[11px] font-black border transition-all cursor-pointer ${
                  addressTitle === lbl
                    ? 'bg-[#FF5900] text-white border-[#FF5900]'
                    : 'bg-[#F9FAFB] text-[#374151] border-[#E5E7EB] hover:border-[#FF5900]/50'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {/* Optional Extra Building Details Input */}
          <div className="relative">
            <Building size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              maxLength={100}
              value={extraBuildingDetails}
              onChange={(e) => setExtraBuildingDetails(e.target.value)}
              placeholder="رقم المبنى / الدور / رقم الشقة أو المكتب (اختياري)..."
              className="w-full pr-8 pl-3 py-2 text-xs bg-[#F9FAFB] border border-[#E5E7EB] rounded-xl focus:border-[#FF5900] focus:bg-white outline-none text-[#111827] font-bold"
            />
          </div>

          {/* Confirm Dynamic Location Button (Compact & Elegant) */}
          <button
            type="button"
            onClick={handleConfirmLocation}
            disabled={!serviceZonesConfig || isSaving || isResolving || outsideBlocked || !usableDeliveryAddress(resolvedAddress)}
            className="w-full h-11 bg-[#FF5900] hover:bg-[#E04E00] active:scale-98 disabled:opacity-50 text-white text-xs font-black rounded-xl sm:rounded-2xl transition-all shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Check size={15} strokeWidth={2.5} />
            <span>{isSaving ? 'جاري حفظ العنوان...' : 'تأكيد وحفظ عنوان التوصيل'}</span>
          </button>
        </div>

      </div>
    </div>
  );
};
