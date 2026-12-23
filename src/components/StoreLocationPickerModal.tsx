import React, { useState, useEffect, useRef, useCallback } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  MapPin,
  Search,
  Check,
  X,
  Navigation,
  Loader2,
  ExternalLink,
  Compass,
} from "lucide-react";
import { searchOsm } from "../services/osmClient";
import { placeAddress } from "../services/deliveryAddress";
import { OSM_CONFIG } from "../services/osmRouting";

export interface StoreLocationPickerModalProps {
  isOpen: boolean;
  initialLat?: number;
  initialLng?: number;
  initialAddress?: string;
  onClose: () => void;
  onConfirm: (location: {
    lat: number;
    lng: number;
    address: string;
    city?: string;
  }) => void;
}

interface SearchResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  type?: string;
  address?: Record<string, string>;
}

export function StoreLocationPickerModal({
  isOpen,
  initialLat,
  initialLng,
  initialAddress = "",
  onClose,
  onConfirm,
}: StoreLocationPickerModalProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  // Default coordinates centered on New Administrative Capital / Cairo
  const defaultLat = initialLat && !Number.isNaN(initialLat) ? initialLat : 30.013056;
  const defaultLng = initialLng && !Number.isNaN(initialLng) ? initialLng : 31.743056;

  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number }>({
    lat: defaultLat,
    lng: defaultLng,
  });

  const [resolvedAddress, setResolvedAddress] = useState<string>(initialAddress);
  const [detectedCity, setDetectedCity] = useState<string>("");
  const [isResolving, setIsResolving] = useState<boolean>(false);
  const [error, setError] = useState<string>("");

  // Search state
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [showResultsDropdown, setShowResultsDropdown] = useState<boolean>(false);
  const [isLocatingUser, setIsLocatingUser] = useState<boolean>(false);

  const reverseRequest = useRef(0);
  const searchRequest = useRef(0);
  const reverseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reverseAbort = useRef<AbortController | null>(null);
  const searchAbort = useRef<AbortController | null>(null);
  const searchTimeoutRef = useRef<any>(null);

  // Reverse Geocoding Callback
  const reverseGeocode = useCallback((lat: number, lng: number) => {
    const request = ++reverseRequest.current;
    clearTimeout(reverseTimer.current);
    reverseAbort.current?.abort();
    setIsResolving(true);
    setError("");

    reverseTimer.current = setTimeout(async () => {
      const controller = new AbortController();
      reverseAbort.current = controller;
      try {
        const response = await searchOsm(
          { coordinates: { latitude: lat, longitude: lng } },
          { signal: controller.signal }
        );
        if (request !== reverseRequest.current) return;
        const place = response.results?.[0];
        const addr = place && placeAddress(place);
        if (addr) {
          setResolvedAddress(addr);
          setDetectedCity(
            place.address?.city || place.address?.town || place.address?.state || ""
          );
        }
      } catch (err: any) {
        if (request === reverseRequest.current) {
          setError(err?.message || "تعذر قراءة اسم الموقع من الخريطة؛ يمكنك كتابته يدويًا.");
        }
      } finally {
        if (request === reverseRequest.current) setIsResolving(false);
      }
    }, 700);
  }, []);

  // Reset state on open
  useEffect(() => {
    if (!isOpen) return;

    const lat = initialLat && !Number.isNaN(initialLat) ? initialLat : 30.013056;
    const lng = initialLng && !Number.isNaN(initialLng) ? initialLng : 31.743056;

    setCurrentCoords({ lat, lng });
    setResolvedAddress(initialAddress || "");
    setDetectedCity("");
    setError("");
    setSearchQuery("");
    setSearchResults([]);
    setShowResultsDropdown(false);

    return () => {
      reverseRequest.current++;
      searchRequest.current++;
      clearTimeout(reverseTimer.current);
      clearTimeout(searchTimeoutRef.current);
      reverseAbort.current?.abort();
      searchAbort.current?.abort();
      setIsResolving(false);
      setIsSearching(false);
    };
  }, [isOpen, initialLat, initialLng, initialAddress]);

  // Leaflet Map Initialization
  useEffect(() => {
    if (!isOpen) return;

    const timer = setTimeout(() => {
      if (!mapContainerRef.current) return;

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const map = L.map(mapContainerRef.current, {
        center: [currentCoords.lat, currentCoords.lng],
        zoom: 16,
        zoomControl: false,
      });

      L.tileLayer(OSM_CONFIG.tileUrl, {
        attribution: OSM_CONFIG.attribution,
        maxZoom: 19,
      }).addTo(map);

      L.control.zoom({ position: "bottomright" }).addTo(map);

      map.invalidateSize({ pan: false });
      setTimeout(() => map.invalidateSize({ pan: false }), 250);

      let lastCenter = { lat: currentCoords.lat, lng: currentCoords.lng };
      map.on("moveend", () => {
        const center = map.getCenter();
        if (
          Math.abs(center.lat - lastCenter.lat) < 0.000001 &&
          Math.abs(center.lng - lastCenter.lng) < 0.000001
        )
          return;
        lastCenter = { lat: center.lat, lng: center.lng };
        setCurrentCoords({ lat: center.lat, lng: center.lng });
        reverseGeocode(center.lat, center.lng);
      });

      map.on("click", (e: L.LeafletMouseEvent) => {
        map.panTo(e.latlng);
      });

      mapInstanceRef.current = map;

      // If no initial address was passed, run initial reverse geocode
      if (!initialAddress) {
        reverseGeocode(currentCoords.lat, currentCoords.lng);
      }
    }, 120);

    return () => {
      clearTimeout(timer);
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [isOpen]);

  // Handle Search Input Change with Debounce
  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    const request = ++searchRequest.current;
    clearTimeout(searchTimeoutRef.current);
    searchAbort.current?.abort();
    setSearchResults([]);
    setShowResultsDropdown(false);
    setIsSearching(false);
    if (value.trim().length < 3) return;

    setIsSearching(true);
    searchTimeoutRef.current = setTimeout(async () => {
      const controller = new AbortController();
      searchAbort.current = controller;
      try {
        const response = await searchOsm(
          { query: value.trim() },
          { signal: controller.signal }
        );
        if (request !== searchRequest.current) return;
        const data: SearchResult[] = response.results || [];
        setSearchResults(data);
        setShowResultsDropdown(data.length > 0);
        if (data.length === 0) {
          setError("لم يتم العثور على نتائج للبحث؛ يمكنك تحريك الخريطة مباشرة.");
        } else {
          setError("");
        }
      } catch (err: any) {
        if (request === searchRequest.current) {
          setError(err?.message || "تعذر إتمام البحث؛ استخدم الخريطة مباشرة.");
        }
      } finally {
        if (request === searchRequest.current) setIsSearching(false);
      }
    }, 600);
  };

  // Select Search Result
  const handleSelectSearchResult = (result: SearchResult) => {
    const lat = parseFloat(result.lat);
    const lon = parseFloat(result.lon);

    setCurrentCoords({ lat, lng: lon });
    setShowResultsDropdown(false);
    setSearchQuery("");

    const addr = placeAddress(result);
    if (addr) setResolvedAddress(addr);
    setDetectedCity(result.address?.city || result.address?.town || result.address?.state || "");
    setError("");

    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([lat, lon], 17, { duration: 1 });
      setTimeout(() => {
        mapInstanceRef.current?.invalidateSize({ pan: false });
      }, 400);
    }
  };

  // GPS Fly to Current Location
  const handleFlyToCurrentLocation = () => {
    if (!navigator.geolocation) {
      setError("متصفحك لا يدعم تحديد الموقع عبر GPS.");
      return;
    }
    setIsLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocatingUser(false);
        const { latitude, longitude } = pos.coords;
        setCurrentCoords({ lat: latitude, lng: longitude });

        if (mapInstanceRef.current) {
          mapInstanceRef.current.flyTo([latitude, longitude], 17, { duration: 1 });
          setTimeout(() => {
            mapInstanceRef.current?.invalidateSize({ pan: false });
          }, 350);
        }
        reverseGeocode(latitude, longitude);
      },
      (err) => {
        setIsLocatingUser(false);
        setError("تعذر تحديد موقعك الحالي. يرجى تفعيل إذن الموقع أو تحريك الخريطة.");
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  const handleConfirm = () => {
    onConfirm({
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      address: resolvedAddress.trim() || `موقع المتجر (${currentCoords.lat.toFixed(5)}, ${currentCoords.lng.toFixed(5)})`,
      city: detectedCity,
    });
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="store-location-title"
      className="fixed inset-0 z-60 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in"
      dir="rtl"
    >
      <div className="bg-white rounded-2xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col h-[min(680px,94dvh)] animate-in zoom-in-95 duration-150">
        {/* Header */}
        <header className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-orange-600 text-white flex items-center justify-center shrink-0">
              <Compass size={16} />
            </span>
            <div className="min-w-0">
              <h3 id="store-location-title" className="text-[15px]! font-black! text-slate-900 leading-tight">
                موقع المتجر على الخريطة
              </h3>
              <p className="text-[12px]! text-slate-500 truncate leading-tight mt-0.5">حرّك الخريطة حتى يقف الدبوس على باب المتجر</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-8 h-8 shrink-0 rounded-lg hover:bg-slate-100 text-slate-500 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X size={17} />
          </button>
        </header>

        {/* Map fills the remaining height; search floats on top of it */}
        <div className="relative flex-1 min-h-[220px] w-full bg-slate-100 overflow-hidden">
          <div
            ref={mapContainerRef}
            style={{ width: "100%", height: "100%", zIndex: 10 }}
            className="absolute inset-0"
          />

          <div className="absolute top-2.5 inset-x-2.5 z-[500]">
            <div className="relative">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 z-10 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="ابحث عن شارع أو حي أو معلم..."
                aria-label="بحث في الخريطة"
                className="w-full h-10 pr-9! pl-9! text-[13px]! bg-white/95 backdrop-blur border border-slate-200 rounded-xl shadow-md focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 outline-none text-slate-900 font-semibold!"
              />
              {isSearching && (
                <Loader2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-orange-600 animate-spin" />
              )}
            </div>

            {showResultsDropdown && searchResults.length > 0 && (
              <div className="mt-1 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden max-h-52 overflow-y-auto divide-y divide-slate-100">
                {searchResults.map((res) => (
                  <button
                    key={res.place_id}
                    type="button"
                    onClick={() => handleSelectSearchResult(res)}
                    className="w-full px-3 py-2 text-right text-[12px]! hover:bg-orange-50 flex items-center gap-2 text-slate-800 transition-colors cursor-pointer"
                  >
                    <MapPin size={13} className="text-orange-600 shrink-0" />
                    <span className="font-bold! truncate">{res.display_name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Center pin */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-full pointer-events-none z-[400] flex flex-col items-center">
            {isResolving && (
              <div className="bg-slate-900 text-white text-[11px]! font-bold! px-2.5 py-0.5 rounded-full shadow-lg whitespace-nowrap mb-1">
                جارٍ قراءة العنوان...
              </div>
            )}
            <svg className="w-9 h-9 text-orange-600 drop-shadow-md" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d="M12 0C7.58 0 4 3.58 4 8c0 5.25 7 13 8 13s8-7.75 8-13c0-4.42-3.58-8-8-8zm0 11c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3z" />
            </svg>
            <div className="w-2.5 h-1 bg-black/30 rounded-full blur-[1px] -mt-0.5" />
          </div>

          <button
            type="button"
            onClick={handleFlyToCurrentLocation}
            disabled={isLocatingUser}
            className="absolute bottom-3 left-3 z-[400] h-9 px-3 rounded-lg bg-white shadow-md border border-slate-200 text-slate-700 hover:text-orange-600 active:scale-95 transition-all cursor-pointer flex items-center gap-1.5 text-[12px]! font-bold!"
            title="الانتقال إلى موقعي الحالي"
          >
            <Navigation size={14} className={`text-orange-600 ${isLocatingUser ? "animate-spin" : ""}`} />
            <span>موقعي الحالي</span>
          </button>
        </div>

        {/* Address + actions */}
        <div className="px-4 py-3 bg-white border-t border-slate-200 shrink-0 space-y-2.5">
          <div>
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <label htmlFor="store-location-address" className="text-[12px]! font-bold! text-slate-700">
                العنوان
              </label>
              <span className="text-[11px]! font-mono text-slate-400" dir="ltr">
                {currentCoords.lat.toFixed(5)}, {currentCoords.lng.toFixed(5)}
              </span>
            </div>
            <input
              id="store-location-address"
              type="text"
              value={resolvedAddress}
              onChange={(e) => setResolvedAddress(e.target.value)}
              placeholder={isResolving ? "جارٍ قراءة الشارع والحي..." : "مثال: شارع مجلس النواب، الحي الحكومي"}
              className="w-full h-9 px-3 bg-white border border-slate-300 rounded-lg text-[13px]! font-semibold! text-slate-900 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
            />
            <p className="text-[11.5px]! text-slate-500 mt-1">يُقرأ من الخريطة تلقائيًا، ويمكنك تعديله أو إضافة رقم المبنى.</p>
          </div>

          {error && <p className="text-[12px]! text-red-600 font-bold!">{error}</p>}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-lg text-[13px]! font-bold! text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="h-9 px-5 rounded-lg bg-orange-600 hover:bg-orange-700 active:scale-[0.97] text-white text-[13px]! font-black! transition-[background-color,transform] flex items-center gap-1.5 cursor-pointer motion-reduce:active:scale-100"
            >
              <Check size={15} />
              <span>اعتماد هذا الموقع</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
