import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bike,
  Building2,
  Car,
  Download,
  MapPin,
  RefreshCw,
  Search,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { authenticatedApi } from "../lib/authenticatedApi";
import type { Order, Store } from "../types";
import { cairoDay } from "../utils/orderIntegration";
import {
  buildFleetCsv,
  computeFleetIntelligence,
  filterAndSortCouriers,
  fmtCairoDateLabel,
  fmtFleetDecimal,
  fmtFleetEgp,
  fmtFleetInt,
  fmtFleetPct,
  vehicleLabel,
  type CourierStats,
  type FleetDatePeriod,
  type FleetScopeFilter,
  type FleetSortKey,
  type FleetVehicleType,
} from "../utils/fleetIntelligence";
import type { OperationsCourier } from "./OperationsDashboard";

type LivePresenceBadgeState =
  | "in_trip"
  | "available"
  | "gps_off"
  | "lost"
  | "offline";

type LiveCourierSnapshot = {
  id: string;
  isAvailableNearby?: boolean;
  isTrackingLive?: boolean;
  isOnline?: boolean;
  presence?: string;
  locationStatus?: string | null;
};

type LiveStateInfo = {
  state: LivePresenceBadgeState;
  label: string;
  dotClass: string;
  chipClass: string;
};

const ACTIVE_TRIP_STATUSES = new Set([
  "accepted",
  "picked_up",
  "with_courier",
  "on_the_way",
]);

const PERIOD_OPTIONS: ReadonlyArray<{ key: FleetDatePeriod; label: string }> = [
  { key: "today", label: "اليوم" },
  { key: "week", label: "7 أيام" },
  { key: "month", label: "30 يومًا" },
  { key: "all", label: "الكل" },
];

const SORT_OPTIONS: ReadonlyArray<{ key: FleetSortKey; label: string }> = [
  { key: "earnings", label: "الأعلى دخلاً" },
  { key: "deliveries", label: "الأكثر رحلات" },
  { key: "distance", label: "الأطول مسافة" },
  { key: "speed", label: "الأسرع توصيلاً" },
  { key: "gmv", label: "الأعلى قيمة فواتير" },
  { key: "completion", label: "الأعلى إتماماً" },
];

function VehicleIcon({
  type,
  size = 13,
  className = "",
}: {
  type: FleetVehicleType;
  size?: number;
  className?: string;
}) {
  if (type === "car") return <Car size={size} className={className} />;
  return <Bike size={size} className={className} />;
}

function classifyLiveState(
  snapshot: LiveCourierSnapshot | undefined,
  inActiveTrip: boolean
): LiveStateInfo {
  if (inActiveTrip) {
    return {
      state: "in_trip",
      label: "في توصيلة",
      dotClass: "bg-[#FF5900]",
      chipClass: "bg-[#fff0e7] text-[#b83f00] border-orange-200",
    };
  }
  if (!snapshot) {
    return {
      state: "offline",
      label: "غير متصل",
      dotClass: "bg-slate-300",
      chipClass: "bg-slate-100 text-slate-600 border-slate-200",
    };
  }
  if (
    snapshot.presence === "gps_off" ||
    snapshot.locationStatus === "gps_off" ||
    snapshot.locationStatus === "permission_denied"
  ) {
    return {
      state: "gps_off",
      label:
        snapshot.locationStatus === "permission_denied"
          ? "إذن الموقع مرفوض"
          : "اللوكيشن مقفول",
      dotClass: "bg-[#DC2626]",
      chipClass: "bg-rose-50 text-rose-800 border-rose-200",
    };
  }
  if (snapshot.presence === "lost") {
    return {
      state: "lost",
      label: "انقطع الاتصال",
      dotClass: "bg-[#BE123C]",
      chipClass: "bg-rose-50 text-rose-700 border-rose-200",
    };
  }
  if (
    snapshot.presence === "moving" ||
    snapshot.presence === "stopped" ||
    snapshot.isAvailableNearby ||
    snapshot.isTrackingLive
  ) {
    return {
      state: "available",
      label: "متاح الآن",
      dotClass: "bg-[#08766b]",
      chipClass: "bg-emerald-50 text-[#08766b] border-emerald-200",
    };
  }
  return {
    state: "offline",
    label: snapshot.presence === "off" ? "الاستقبال مقفول" : "غير متصل",
    dotClass: "bg-slate-300",
    chipClass: "bg-slate-100 text-slate-600 border-slate-200",
  };
}

function niceChartCeiling(maxVal: number): number {
  if (maxVal <= 0) return 4;
  if (maxVal <= 4) return 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const normalized = maxVal / magnitude;
  const step = normalized <= 1.5 ? 1.5 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return Math.ceil(step * magnitude);
}

export function FleetIntelligence({
  orders,
  stores,
  couriers,
  onNavigate,
}: {
  orders: Order[];
  stores: Store[];
  couriers: OperationsCourier[];
  onNavigate?: (tab: string) => void;
}) {
  const [datePeriod, setDatePeriod] = useState<FleetDatePeriod>("month");
  const [activeView, setActiveView] = useState<"performance" | "analytics">("performance");
  const [scope, setScope] = useState<FleetScopeFilter>("all");
  const [sortBy, setSortBy] = useState<FleetSortKey>("earnings");
  const [searchQuery, setSearchQuery] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [selectedCourierId, setSelectedCourierId] = useState<string>("");
  const [trendMetric, setTrendMetric] = useState<"deliveries" | "earnings">("deliveries");
  const [selectedBucketIdx, setSelectedBucketIdx] = useState<number | null>(null);
  const [allocationFilter, setAllocationFilter] = useState<"all" | "dedicated" | "freelance">("all");

  const [liveMap, setLiveMap] = useState<Map<string, LiveCourierSnapshot> | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState(false);

  const fetchLivePresence = useCallback(async () => {
    setLiveLoading(true);
    try {
      const res = await authenticatedApi("/api/operations", {
        action: "admin-couriers-live",
      });
      if (Array.isArray(res?.couriers)) {
        const next = new Map<string, LiveCourierSnapshot>();
        for (const item of res.couriers) {
          if (item && typeof item.id === "string") {
            next.set(item.id, item as LiveCourierSnapshot);
          }
        }
        setLiveMap(next);
        setLiveError(false);
      }
    } catch {
      setLiveError(true);
    } finally {
      setLiveLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLivePresence();
  }, [fetchLivePresence]);

  useEffect(() => {
    setSelectedBucketIdx(null);
  }, [datePeriod, trendMetric]);

  const activeTripCourierIds = useMemo(() => {
    const ids = new Set<string>();
    for (const o of orders) {
      if (o.courierId && ACTIVE_TRIP_STATUSES.has(String(o.orderStatus))) {
        ids.add(o.courierId);
      }
    }
    return ids;
  }, [orders]);

  const intelligence = useMemo(
    () =>
      computeFleetIntelligence({
        orders,
        stores,
        couriers,
        period: datePeriod,
      }),
    [orders, stores, couriers, datePeriod]
  );

  const { courierMetrics, fleetTotals, vehiclePerformance, trend, trendMode } = intelligence;

  const liveByCourierId = useMemo(() => {
    const map = new Map<string, LiveStateInfo>();
    const ids = new Set<string>();
    for (const c of courierMetrics) ids.add(c.id);
    if (liveMap) {
      liveMap.forEach((_val, id) => ids.add(id));
    }
    ids.forEach((id) => {
      map.set(id, classifyLiveState(liveMap?.get(id), activeTripCourierIds.has(id)));
    });
    return map;
  }, [courierMetrics, liveMap, activeTripCourierIds]);

  const liveSummary = useMemo(() => {
    let available = 0;
    let inTrip = 0;
    let gpsOff = 0;
    const onlineIds = new Set<string>();

    liveByCourierId.forEach((info, id) => {
      if (info.state === "in_trip") {
        inTrip += 1;
        onlineIds.add(id);
      } else if (info.state === "available") {
        available += 1;
        onlineIds.add(id);
      } else if (info.state === "gps_off") {
        gpsOff += 1;
      }
    });
    return { available, inTrip, gpsOff, onlineIds };
  }, [liveByCourierId]);

  const filteredCouriers = useMemo(
    () =>
      filterAndSortCouriers(courierMetrics, {
        searchQuery,
        scope,
        includeInactive,
        sortBy,
        period: datePeriod,
        liveOnlineIds: liveSummary.onlineIds,
      }),
    [courierMetrics, searchQuery, scope, includeInactive, sortBy, datePeriod, liveSummary.onlineIds]
  );

  const topPerformers = useMemo(() => {
    if (searchQuery.trim()) return [];
    return filteredCouriers.filter((c) => c.deliveredCount > 0).slice(0, 3);
  }, [filteredCouriers, searchQuery]);

  const selectedCourier = useMemo<CourierStats | null>(
    () => courierMetrics.find((c) => c.id === selectedCourierId) || null,
    [courierMetrics, selectedCourierId]
  );

  const allocationList = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return [...courierMetrics]
      .filter((c) => {
        if (allocationFilter === "dedicated" && c.isFreelance) return false;
        if (allocationFilter === "freelance" && !c.isFreelance) return false;
        if (q) {
          return (
            c.name.toLowerCase().includes(q) ||
            c.phone.toLowerCase().includes(q) ||
            (c.dedicatedStoreName || "").toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.deliveredCount - a.deliveredCount || b.totalEarnings - a.totalEarnings);
  }, [courierMetrics, allocationFilter, searchQuery]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || scope !== "all" || includeInactive;

  function handleResetFilters() {
    setSearchQuery("");
    setScope("all");
    setIncludeInactive(false);
  }

  function handleExportCsv() {
    const csv = buildFleetCsv(filteredCouriers);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sangoub-fleet-${datePeriod}-${cairoDay(new Date())}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function toggleCourierSelection(id: string) {
    setSelectedCourierId((prev) => (prev === id ? "" : id));
  }

  const todayDisplay = fmtCairoDateLabel();

  // Trend chart geometry (fixed coordinate space, responsive via viewBox)
  const svgW = 640;
  const svgH = 216;
  const padLeft = 44;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 28;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const chartValues = trend.map((b) =>
    trendMetric === "deliveries" ? b.deliveries : Math.round(b.earnings)
  );
  const rawMax = Math.max(0, ...chartValues);
  const chartCeiling = niceChartCeiling(rawMax);
  const hasTrendData = chartValues.some((v) => v > 0);
  const stepX = trend.length > 0 ? plotW / trend.length : plotW;
  const barW = Math.max(
    6,
    Math.min(34, stepX * (trend.length <= 7 ? 0.5 : trend.length <= 14 ? 0.58 : 0.68))
  );
  const tickEvery = trend.length <= 12 ? 1 : trend.length <= 16 ? 2 : 5;
  const gridValues = [0, Math.round(chartCeiling / 2), chartCeiling];
  const activeBucket =
    selectedBucketIdx !== null && trend[selectedBucketIdx]
      ? trend[selectedBucketIdx]
      : null;

  const freelancePct =
    fleetTotals.totalRegistered > 0
      ? Math.round((fleetTotals.freelanceCount / fleetTotals.totalRegistered) * 100)
      : 0;
  const dedicatedPct =
    fleetTotals.totalRegistered > 0 ? Math.max(0, 100 - freelancePct) : 0;

  return (
    <section
      dir="rtl"
      className="fleet-intelligence-section space-y-4 font-['Tajawal'] text-[#0F172A]"
      aria-labelledby="fleet-intelligence-title"
    >
      {/* 1. Borderless Command Header */}
      <header className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div className="space-y-1.5">
          <h1
            id="fleet-intelligence-title"
            className="text-xl font-black text-[#0F172A] font-['Cairo'] leading-tight tracking-tight m-0"
          >
            مؤشرات الأسطول والمناديب
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
            <span>توقيت القاهرة: {todayDisplay}</span>
            {liveMap !== null && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-[#08766b] tabular-nums">
                <span className="h-1.5 w-1.5 rounded-full bg-[#08766b]" />
                <span>
                  متصل الآن: {fmtFleetInt(liveSummary.available)} متاح ·{" "}
                  {fmtFleetInt(liveSummary.inTrip)} في توصيلة
                </span>
              </span>
            )}
            {liveMap !== null && liveSummary.gpsOff > 0 && (
              <button
                type="button"
                onClick={() => onNavigate?.("couriers-map")}
                className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-[11px] font-bold text-rose-800 hover:bg-rose-100 transition-colors cursor-pointer tabular-nums"
              >
                <AlertTriangle size={11} />
                <span>{fmtFleetInt(liveSummary.gpsOff)} اللوكيشن مقفول</span>
              </button>
            )}
            {liveError && liveMap === null && (
              <span className="text-[11px] text-[#64748B]">
                · بيانات التواجد المباشر غير متاحة حالياً
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 gap-0.5"
            role="group"
            aria-label="الفترة الزمنية"
          >
            {PERIOD_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setDatePeriod(option.key)}
                className={`h-7 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer tabular-nums ${
                  datePeriod === option.key
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredCouriers.length === 0}
            className="h-9 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Download size={14} />
            <span>تصدير CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchLivePresence()}
            disabled={liveLoading}
            className="h-9 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            aria-label="تحديث حالة التواجد المباشر"
          >
            <RefreshCw size={14} className={liveLoading ? "animate-spin" : ""} />
            <span className="hidden sm:inline">تحديث</span>
          </button>

          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate("couriers-map")}
                className="h-9 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#0F172A] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <MapPin size={14} className="text-[#FF5900]" />
                <span>خريطة المناديب</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate("users")}
                className="h-9 px-3 rounded-xl bg-[#FF5900] hover:bg-[#d94c00] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Users size={14} />
                <span>إدارة المناديب</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* 2. Unified Executive KPI Ledger Band */}
      <section
        aria-label="المؤشرات الرئيسية للأسطول"
        aria-live="polite"
        className="bg-white rounded-2xl border border-slate-200 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200 overflow-hidden"
      >
        <div className="p-4">
          <p className="text-xs font-bold text-[#64748B] m-0">الرحلات المسلمة</p>
          <p className="text-2xl font-black text-[#0F172A] tabular-nums mt-1.5 mb-0 font-['Cairo']">
            {fmtFleetInt(fleetTotals.totalDeliveries)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1.5 mb-0 tabular-nums">
            إتمام{" "}
            <strong className="text-[#08766b]">
              {fmtFleetPct(fleetTotals.completionRate)}
            </strong>
            <span className="mx-1.5 text-slate-300">·</span>
            ملغى <strong>{fmtFleetInt(fleetTotals.totalCancelledWithCourier)}</strong>
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-bold text-[#64748B] m-0">مستحقات المناديب</p>
          <p className="text-2xl font-black text-[#08766b] tabular-nums mt-1.5 mb-0 font-['Cairo']">
            {fmtFleetEgp(fleetTotals.totalCourierEarnings)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1.5 mb-0 tabular-nums">
            متوسط <strong>{fmtFleetEgp(fleetTotals.earningsPerOrder)}</strong>/رحلة
            <span className="mx-1.5 text-slate-300">·</span>
            إكراميات <strong>{fmtFleetEgp(fleetTotals.totalTips)}</strong>
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-bold text-[#64748B] m-0">العائد لكل كيلومتر</p>
          <p className="text-2xl font-black text-[#0F172A] tabular-nums mt-1.5 mb-0 font-['Cairo']">
            {fleetTotals.totalDistance > 0
              ? `${fmtFleetEgp(fleetTotals.ratePerKm)} / كم`
              : "—"}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1.5 mb-0 tabular-nums">
            إجمالي <strong>{fmtFleetDecimal(fleetTotals.totalDistance)} كم</strong>
            <span className="mx-1.5 text-slate-300">·</span>
            {fleetTotals.avgDistancePerTrip !== null
              ? `متوسط ${fmtFleetDecimal(fleetTotals.avgDistancePerTrip)} كم`
              : "بدون إحداثيات"}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-bold text-[#64748B] m-0">متوسط زمن التوصيل</p>
          <p className="text-2xl font-black text-[#0F172A] tabular-nums mt-1.5 mb-0 font-['Cairo']">
            {fleetTotals.avgDeliveryMinutes !== null
              ? `${fmtFleetInt(fleetTotals.avgDeliveryMinutes)} دقيقة`
              : "—"}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1.5 mb-0 tabular-nums">
            مقاس على <strong>{fmtFleetInt(fleetTotals.totalTimedOrders)}</strong> رحلة
            <span className="mx-1.5 text-slate-300">·</span>
            GMV <strong>{fmtFleetEgp(fleetTotals.totalDeliveredGMV)}</strong>
          </p>
        </div>

        <div className="p-4 col-span-2 md:col-span-1">
          <p className="text-xs font-bold text-[#64748B] m-0">نشاط الأسطول</p>
          <p className="text-2xl font-black text-[#0F172A] tabular-nums mt-1.5 mb-0 font-['Cairo']">
            {fmtFleetInt(fleetTotals.activeWorkingCouriers)} /{" "}
            {fmtFleetInt(fleetTotals.totalRegistered)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1.5 mb-0 tabular-nums">
            حر <strong>{fmtFleetInt(fleetTotals.freelanceCount)}</strong>
            <span className="mx-1.5 text-slate-300">·</span>
            مخصص <strong>{fmtFleetInt(fleetTotals.dedicatedCount)}</strong>
          </p>
        </div>
      </section>

      {/* 3. Focused 2-View Switcher */}
      <div
        className="inline-flex items-center bg-[#F8FAFC] border border-slate-200 rounded-xl p-1 gap-1"
        role="tablist"
        aria-label="طرق عرض مؤشرات الأسطول"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeView === "performance"}
          onClick={() => setActiveView("performance")}
          className={`h-9 px-4 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            activeView === "performance"
              ? "bg-white text-[#0F172A] border border-slate-200 font-black"
              : "text-[#64748B] hover:text-[#0F172A]"
          }`}
        >
          أداء المناديب والترتيب
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeView === "analytics"}
          onClick={() => setActiveView("analytics")}
          className={`h-9 px-4 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            activeView === "analytics"
              ? "bg-white text-[#0F172A] border border-slate-200 font-black"
              : "text-[#64748B] hover:text-[#0F172A]"
          }`}
        >
          الاقتصاديات وتوزيع الأسطول
        </button>
      </div>

      {/* VIEW A: COURIER PERFORMANCE & LEADERBOARD */}
      {activeView === "performance" && (
        <div className="space-y-4">
          {/* Compact Filter & Sort Toolbar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[210px]">
              <Search
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالاسم، الهاتف، أو المتجر…"
                className="w-full h-9 pr-9 pl-8 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-[#0F172A] placeholder:text-slate-400 focus:border-[#FF5900] focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="مسح البحث"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="تصفية التبعية">
              {(
                [
                  { key: "all", label: "الكل" },
                  { key: "freelance", label: "أسطول حر" },
                  { key: "dedicated", label: "مخصص لمتجر" },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setScope(item.key)}
                  className={`h-8 px-3 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    scope === item.key
                      ? "bg-slate-900 border-slate-900 text-white"
                      : "bg-white border-slate-200 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-50"
                  }`}
                >
                  {item.label}
                </button>
              ))}
              {liveMap !== null && (
                <button
                  type="button"
                  onClick={() => setScope(scope === "live" ? "all" : "live")}
                  className={`h-8 px-3 rounded-lg text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 tabular-nums ${
                    scope === "live"
                      ? "bg-[#08766b] border-[#08766b] text-white"
                      : "bg-white border-slate-200 text-[#08766b] hover:bg-emerald-50"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      scope === "live" ? "bg-white" : "bg-[#08766b]"
                    }`}
                  />
                  <span>
                    متصل الآن ({fmtFleetInt(liveSummary.onlineIds.size)})
                  </span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 mr-auto">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B] font-bold">
                <span>ترتيب:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as FleetSortKey)}
                  className="h-8 rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 text-xs font-bold text-[#0F172A] focus:border-[#FF5900] focus:bg-white focus:outline-none cursor-pointer"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-bold select-none ${
                  datePeriod === "all"
                    ? "border-slate-100 bg-slate-50 text-slate-400 cursor-not-allowed"
                    : includeInactive
                      ? "border-slate-900 bg-slate-900 text-white cursor-pointer"
                      : "border-slate-200 bg-white text-[#64748B] hover:bg-slate-50 cursor-pointer"
                }`}
              >
                <input
                  type="checkbox"
                  checked={datePeriod === "all" ? true : includeInactive}
                  disabled={datePeriod === "all"}
                  onChange={(e) => setIncludeInactive(e.target.checked)}
                  className="sr-only"
                />
                <span>عرض غير النشطين</span>
              </label>
            </div>
          </div>

          {/* Top 3 Performers Strip */}
          {topPerformers.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {topPerformers.map((c, idx) => {
                const isSelected = selectedCourierId === c.id;
                const live = liveByCourierId.get(c.id);
                const rankClass =
                  idx === 0
                    ? "bg-amber-50 text-amber-800 border-amber-300"
                    : idx === 1
                      ? "bg-slate-100 text-slate-700 border-slate-300"
                      : "bg-[#fff0e7] text-[#FF5900] border-orange-200";
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleCourierSelection(c.id)}
                    className={`text-right rounded-2xl border p-4 transition-colors cursor-pointer space-y-3 ${
                      isSelected
                        ? "bg-[#fff0e7]/40 border-[#FF5900]"
                        : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-black tabular-nums ${rankClass}`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <strong className="block text-sm font-black text-[#0F172A] truncate font-['Cairo']">
                            {c.name}
                          </strong>
                          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#64748B]">
                            {c.dedicatedStoreName ? (
                              <span className="text-amber-800 font-bold truncate max-w-[140px]">
                                {c.dedicatedStoreName}
                              </span>
                            ) : (
                              <span className="text-[#08766b] font-bold">أسطول حر</span>
                            )}
                            {live && live.state !== "offline" && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="inline-flex items-center gap-1 font-bold text-[#0F172A]">
                                  <span className={`h-1.5 w-1.5 rounded-full ${live.dotClass}`} />
                                  <span>{live.label}</span>
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                      <VehicleIcon type={c.vehicleType} size={15} className="text-slate-400 shrink-0 mt-1" />
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 text-xs tabular-nums">
                      <div>
                        <span className="block text-[10px] text-[#64748B]">الرحلات</span>
                        <strong className="font-black text-[#0F172A]">
                          {fmtFleetInt(c.deliveredCount)}
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#64748B]">الدخل</span>
                        <strong className="font-black text-[#08766b]">
                          {fmtFleetEgp(c.totalEarnings)}
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-[#64748B]">الزمن</span>
                        <strong className="font-black text-[#0F172A]">
                          {c.avgDeliveryMinutes !== null
                            ? `${fmtFleetInt(c.avgDeliveryMinutes)} د`
                            : "—"}
                        </strong>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Inline Selected-Courier Inspector (Progressive Disclosure) */}
          {selectedCourier && (
            <aside
              aria-label="تفاصيل المندوب المحدد"
              className="bg-white rounded-2xl border border-[#FF5900]/45 p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-black text-[#0F172A] font-['Cairo'] m-0">
                      {selectedCourier.name}
                    </h2>
                    {selectedCourier.dedicatedStoreName ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                        <Building2 size={11} />
                        <span>مخصص: {selectedCourier.dedicatedStoreName}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[#08766b] text-[11px] font-bold">
                        <span>أسطول حر</span>
                      </span>
                    )}
                    {(() => {
                      const info = liveByCourierId.get(selectedCourier.id);
                      if (!info) return null;
                      return (
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-bold ${info.chipClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${info.dotClass}`} />
                          <span>{info.label}</span>
                        </span>
                      );
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B]">
                    <span dir="ltr" className="tabular-nums font-bold">
                      {selectedCourier.phone || "بدون هاتف"}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1">
                      <VehicleIcon type={selectedCourier.vehicleType} size={13} />
                      <span>{vehicleLabel(selectedCourier.vehicleType)}</span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onNavigate && (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigate("couriers-map")}
                        className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MapPin size={13} className="text-[#FF5900]" />
                        <span>تتبّع على الخريطة</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate("users")}
                        className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-[#0F172A] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Users size={13} className="text-[#08766b]" />
                        <span>تعديل التبعية</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedCourierId("")}
                    aria-label="إغلاق تفاصيل المندوب"
                    className="h-8 w-8 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-slate-100 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                  <span className="text-[#64748B] block">الرحلات والإتمام</span>
                  <strong className="text-base font-black text-[#0F172A] block mt-1 font-['Cairo']">
                    {fmtFleetInt(selectedCourier.deliveredCount)} رحلة
                  </strong>
                  <span className="text-[11px] text-[#64748B]">
                    إتمام {fmtFleetPct(selectedCourier.completionRate)} · ملغى{" "}
                    {fmtFleetInt(selectedCourier.cancelledCount)}
                  </span>
                </div>

                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                  <span className="text-[#64748B] block">الدخل والإكراميات</span>
                  <strong className="text-base font-black text-[#08766b] block mt-1 font-['Cairo']">
                    {fmtFleetEgp(selectedCourier.totalEarnings)}
                  </strong>
                  <span className="text-[11px] text-[#64748B]">
                    متوسط {fmtFleetEgp(selectedCourier.earningsPerTrip)}/رحلة · إكراميات{" "}
                    {fmtFleetEgp(selectedCourier.totalTips)}
                  </span>
                </div>

                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                  <span className="text-[#64748B] block">المسافة ومعدل الكيلومتر</span>
                  <strong className="text-base font-black text-[#0F172A] block mt-1 font-['Cairo']">
                    {fmtFleetDecimal(selectedCourier.estimatedDistanceKm)} كم
                  </strong>
                  <span className="text-[11px] text-[#64748B]">
                    {selectedCourier.ratePerKm !== null
                      ? `${fmtFleetEgp(selectedCourier.ratePerKm)} / كم`
                      : "بدون إحداثيات"}
                  </span>
                </div>

                <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3">
                  <span className="text-[#64748B] block">متوسط الزمن وGMV</span>
                  <strong className="text-base font-black text-[#0F172A] block mt-1 font-['Cairo']">
                    {selectedCourier.avgDeliveryMinutes !== null
                      ? `${fmtFleetInt(selectedCourier.avgDeliveryMinutes)} دقيقة`
                      : "—"}
                  </strong>
                  <span className="text-[11px] text-[#64748B]">
                    GMV {fmtFleetEgp(selectedCourier.totalDeliveredGMV)}
                  </span>
                </div>
              </div>

              {selectedCourier.topStores.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[#64748B] font-bold">أكثر المتاجر توصيلاً:</span>
                  {selectedCourier.topStores.map((st) => (
                    <span
                      key={st.storeId}
                      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-bold text-[#0F172A] tabular-nums"
                    >
                      <span>{st.storeName}</span>
                      <span className="text-[#64748B]">
                        ({fmtFleetInt(st.count)})
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </aside>
          )}

          {/* Structured Leaderboard Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="text-sm font-black text-[#0F172A] m-0 flex items-center gap-2 font-['Cairo']">
                <Trophy size={15} className="text-[#FF5900]" />
                <span>جدول ترتيب وأداء المناديب</span>
              </h2>
              <span className="text-xs text-[#64748B] font-bold tabular-nums">
                {fmtFleetInt(filteredCouriers.length)} مندوب
                {selectedCourierId ? " · اضغط على الصف لإخفاء التفاصيل" : " · اضغط على أي مندوب لعرض التفاصيل"}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-[#64748B] border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 font-bold text-center w-12">#</th>
                    <th className="py-2.5 px-3 font-bold">المندوب</th>
                    <th className="py-2.5 px-3 font-bold">التبعية</th>
                    <th className="py-2.5 px-3 font-bold text-center">الرحلات والإتمام</th>
                    <th className="py-2.5 px-3 font-bold">إجمالي الدخل</th>
                    <th className="py-2.5 px-3 font-bold">المسافة والعائد/كم</th>
                    <th className="py-2.5 px-3 font-bold text-center">متوسط الزمن</th>
                    <th className="py-2.5 px-3 font-bold">قيمة الفواتير</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCouriers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center space-y-3">
                        <p className="text-sm font-bold text-[#0F172A] m-0">
                          لا يوجد مناديب مطابقون للفترة أو عوامل التصفية الحالية.
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {hasActiveFilters && (
                            <button
                              type="button"
                              onClick={handleResetFilters}
                              className="h-8 px-3 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer"
                            >
                              مسح الفلاتر
                            </button>
                          )}
                          {datePeriod !== "all" && (
                            <button
                              type="button"
                              onClick={() => setDatePeriod("all")}
                              className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[#0F172A] text-xs font-bold cursor-pointer"
                            >
                              عرض كل الفترات
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredCouriers.map((c, idx) => {
                      const isSelected = selectedCourierId === c.id;
                      const live = liveByCourierId.get(c.id);
                      const completionTone =
                        c.completionRate === null
                          ? "bg-slate-100 text-slate-600"
                          : c.completionRate >= 90
                            ? "bg-emerald-50 text-[#08766b]"
                            : c.completionRate >= 75
                              ? "bg-amber-50 text-amber-800"
                              : "bg-rose-50 text-rose-800";

                      return (
                        <tr
                          key={c.id}
                          onClick={() => toggleCourierSelection(c.id)}
                          aria-selected={isSelected}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? "bg-[#fff0e7]/50" : "hover:bg-slate-50/80"
                          }`}
                        >
                          <td className="py-3 px-3 text-center">
                            <span
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-black tabular-nums text-[11px] border ${
                                idx === 0
                                  ? "bg-amber-50 text-amber-800 border-amber-300"
                                  : idx === 1
                                    ? "bg-slate-100 text-slate-700 border-slate-300"
                                    : idx === 2
                                      ? "bg-[#fff0e7] text-[#FF5900] border-orange-200"
                                      : "bg-white text-slate-500 border-slate-200"
                              }`}
                            >
                              {fmtFleetInt(idx + 1)}
                            </span>
                          </td>

                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5">
                              <strong className="text-[#0F172A] font-bold text-sm">
                                {c.name}
                              </strong>
                              {live && live.state !== "offline" && (
                                <span
                                  className={`h-2 w-2 rounded-full shrink-0 ${live.dotClass}`}
                                  title={live.label}
                                />
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B] mt-0.5">
                              <span dir="ltr" className="tabular-nums">
                                {c.phone || "—"}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="inline-flex items-center gap-1">
                                <VehicleIcon type={c.vehicleType} size={11} />
                                <span>{vehicleLabel(c.vehicleType)}</span>
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            {c.dedicatedStoreName ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 font-bold text-[10px] border border-amber-200">
                                <Building2 size={10} />
                                <span>{c.dedicatedStoreName}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-[#08766b] font-bold text-[10px] border border-emerald-200">
                                <span>أسطول حر</span>
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-center tabular-nums">
                            <div className="inline-flex items-center gap-1.5">
                              <strong className="text-[#0F172A] font-black">
                                {fmtFleetInt(c.deliveredCount)}
                              </strong>
                              {c.completionRate !== null && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${completionTone}`}
                                >
                                  {fmtFleetInt(c.completionRate)}%
                                </span>
                              )}
                            </div>
                            {c.cancelledCount > 0 && (
                              <span className="block text-[10px] text-rose-700 mt-0.5">
                                {fmtFleetInt(c.cancelledCount)} ملغى
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 tabular-nums">
                            <strong className="text-[#08766b] font-black text-sm block">
                              {fmtFleetEgp(c.totalEarnings)}
                            </strong>
                            {c.totalTips > 0 && (
                              <span className="text-[10px] text-[#64748B]">
                                إكراميات {fmtFleetEgp(c.totalTips)}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 tabular-nums">
                            <strong className="text-[#0F172A] font-bold block">
                              {fmtFleetDecimal(c.estimatedDistanceKm)} كم
                            </strong>
                            <span className="text-[10px] text-[#64748B]">
                              {c.ratePerKm !== null
                                ? `${fmtFleetEgp(c.ratePerKm)} / كم`
                                : "—"}
                            </span>
                          </td>

                          <td className="py-3 px-3 text-center tabular-nums">
                            <span className="inline-block px-2 py-0.5 rounded-full bg-slate-100 text-[#0F172A] text-[11px] font-bold">
                              {c.avgDeliveryMinutes !== null
                                ? `${fmtFleetInt(c.avgDeliveryMinutes)} د`
                                : "—"}
                            </span>
                          </td>

                          <td className="py-3 px-3 font-bold tabular-nums text-[#0F172A]">
                            {fmtFleetEgp(c.totalDeliveredGMV)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW B: UNIT ECONOMICS & FLEET ALLOCATION */}
      {activeView === "analytics" && (
        <div className="space-y-4">
          {/* Row 1: Trend Chart + Unit Economics Ledger */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Trend Chart */}
            <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-[#0F172A] font-['Cairo'] m-0">
                    {trendMode === "hours"
                      ? "توزيع الرحلات خلال اليوم (توقيت القاهرة)"
                      : trendMode === "months"
                        ? "اتجاه الأداء الشهري (آخر 12 شهراً)"
                        : "اتجاه الأداء اليومي"}
                  </h2>
                  <p className="text-[11px] text-[#64748B] m-0 mt-0.5">
                    {activeBucket
                      ? `${activeBucket.fullLabel}: ${fmtFleetInt(activeBucket.deliveries)} رحلة · دخل ${fmtFleetEgp(activeBucket.earnings)} · GMV ${fmtFleetEgp(activeBucket.gmv)}`
                      : "اضغط أو مرّر على أي عمود لعرض تفاصيل الفترة."}
                  </p>
                </div>

                <div className="inline-flex bg-[#F8FAFC] border border-slate-200 rounded-lg p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setTrendMetric("deliveries")}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      trendMetric === "deliveries"
                        ? "bg-white text-[#0F172A] border border-slate-200"
                        : "text-[#64748B]"
                    }`}
                  >
                    الرحلات
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrendMetric("earnings")}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      trendMetric === "earnings"
                        ? "bg-white text-[#08766b] border border-slate-200"
                        : "text-[#64748B]"
                    }`}
                  >
                    الدخل
                  </button>
                </div>
              </div>

              {!hasTrendData ? (
                <div className="flex-1 min-h-[200px] rounded-xl bg-[#F8FAFC] border border-dashed border-slate-200 flex items-center justify-center p-6 text-center text-xs text-[#64748B] font-bold">
                  لا توجد رحلات مسلمة لعرض الرسم البياني في هذه الفترة.
                </div>
              ) : (
                <div className="w-full overflow-x-auto" dir="ltr">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    className="w-full h-auto min-w-[360px]"
                    role="img"
                    aria-label={
                      trendMetric === "deliveries"
                        ? "مخطط عدد الرحلات المسلمة"
                        : "مخطط مستحقات المناديب"
                    }
                  >
                    {gridValues.map((val) => {
                      const y = padTop + plotH - (val / chartCeiling) * plotH;
                      return (
                        <g key={val}>
                          <line
                            x1={padLeft}
                            x2={svgW - padRight}
                            y1={y}
                            y2={y}
                            stroke="#E2E8F0"
                            strokeWidth="1"
                            strokeDasharray={val === 0 ? undefined : "3 3"}
                          />
                          <text
                            x={padLeft - 8}
                            y={y + 4}
                            textAnchor="end"
                            fontSize="10"
                            fill="#64748B"
                            fontFamily="Tajawal, sans-serif"
                          >
                            {fmtFleetInt(val)}
                          </text>
                        </g>
                      );
                    })}

                    {trend.map((bucket, idx) => {
                      const value = chartValues[idx];
                      const barH = value > 0 ? Math.max(3, (value / chartCeiling) * plotH) : 0;
                      const cx = padLeft + idx * stepX + stepX / 2;
                      const x = cx - barW / 2;
                      const y = padTop + plotH - barH;
                      const isActive = selectedBucketIdx === idx;
                      const barColor =
                        trendMetric === "earnings"
                          ? isActive
                            ? "#065f56"
                            : "#08766b"
                          : isActive
                            ? "#d94c00"
                            : "#FF5900";

                      return (
                        <g
                          key={bucket.key}
                          className="cursor-pointer"
                          onMouseEnter={() => setSelectedBucketIdx(idx)}
                          onClick={() =>
                            setSelectedBucketIdx((prev) => (prev === idx ? null : idx))
                          }
                        >
                          <rect
                            x={cx - stepX / 2}
                            y={padTop}
                            width={stepX}
                            height={plotH}
                            fill={isActive ? "#F1F5F9" : "transparent"}
                          />
                          {barH > 0 && (
                            <rect
                              x={x}
                              y={y}
                              width={barW}
                              height={barH}
                              rx="4"
                              fill={barColor}
                            />
                          )}
                          {idx % tickEvery === 0 && (
                            <text
                              x={cx}
                              y={svgH - 8}
                              textAnchor="middle"
                              fontSize="10"
                              fill={isActive ? "#0F172A" : "#64748B"}
                              fontWeight={isActive ? "700" : "400"}
                              fontFamily="Tajawal, sans-serif"
                            >
                              {bucket.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </section>

            {/* Unit Economics Ledger */}
            <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
              <div>
                <h2 className="text-sm font-black text-[#0F172A] font-['Cairo'] m-0">
                  دفتر اقتصاديات الرحلة والرسوم
                </h2>
                <p className="text-[11px] text-[#64748B] m-0 mt-0.5">
                  أرقام مرجّحة محسوبة فعلياً من الطلبات المسلمة في الفترة.
                </p>
              </div>

              <dl className="m-0 divide-y divide-slate-100 text-xs tabular-nums">
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[#64748B]">متوسط رسوم التوصيل للرحلة</dt>
                  <dd className="font-black text-[#0F172A] m-0">
                    {fmtFleetEgp(fleetTotals.avgDeliveryFee)}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[#64748B]">أقل / أعلى رسوم توصيل</dt>
                  <dd className="font-bold text-[#0F172A] m-0">
                    {fmtFleetEgp(fleetTotals.minDeliveryFee)} /{" "}
                    {fmtFleetEgp(fleetTotals.maxDeliveryFee)}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[#64748B]">إجمالي الإكراميات</dt>
                  <dd className="font-bold text-[#08766b] m-0">
                    {fmtFleetEgp(fleetTotals.totalTips)}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[#64748B]">
                    متوسط المسافة للرحلة
                    <span className="block text-[10px] text-slate-400">
                      مقاسة على {fmtFleetInt(fleetTotals.totalDistanceMeasuredOrders)} من{" "}
                      {fmtFleetInt(fleetTotals.totalDeliveries)} رحلة
                    </span>
                  </dt>
                  <dd className="font-bold text-[#0F172A] m-0">
                    {fleetTotals.avgDistancePerTrip !== null
                      ? `${fmtFleetDecimal(fleetTotals.avgDistancePerTrip)} كم`
                      : "—"}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[#64748B]">العائد لكل كيلومتر</dt>
                  <dd className="font-black text-[#0F172A] m-0">
                    {fleetTotals.totalDistance > 0
                      ? `${fmtFleetEgp(fleetTotals.ratePerKm)} / كم`
                      : "—"}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[#64748B]">إجمالي قيمة الطلبات (GMV)</dt>
                  <dd className="font-black text-[#0F172A] m-0">
                    {fmtFleetEgp(fleetTotals.totalDeliveredGMV)}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[#64748B]">متوسط الزمن المرجّح ونسبة الإتمام</dt>
                  <dd className="font-bold text-[#0F172A] m-0">
                    {fleetTotals.avgDeliveryMinutes !== null
                      ? `${fmtFleetInt(fleetTotals.avgDeliveryMinutes)} د`
                      : "—"}{" "}
                    ·{" "}
                    <span className="text-[#08766b]">
                      {fmtFleetPct(fleetTotals.completionRate)}
                    </span>
                  </dd>
                </div>
              </dl>
            </section>
          </div>

          {/* Row 2: Vehicle Mix + Allocation */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Vehicle Mix & Performance */}
            <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="text-sm font-black text-[#0F172A] font-['Cairo'] m-0">
                  توزيع المركبات والأداء
                </h2>
                <p className="text-[11px] text-[#64748B] m-0 mt-0.5">
                  عدد المركبات المسجلة وأداؤها الفعلي في الفترة المحددة.
                </p>
              </div>

              <div className="space-y-4">
                {vehiclePerformance.map((row) => {
                  const barColor =
                    row.type === "car"
                      ? "bg-slate-800"
                      : row.type === "bicycle"
                        ? "bg-[#08766b]"
                        : "bg-[#FF5900]";
                  return (
                    <div key={row.type} className="space-y-1.5 text-xs tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-bold text-[#0F172A]">
                          <VehicleIcon type={row.type} size={14} className="text-slate-500" />
                          <span>{row.label}</span>
                        </span>
                        <span className="text-[#64748B]">
                          <strong className="text-[#0F172A]">
                            {fmtFleetInt(row.registeredCount)}
                          </strong>{" "}
                          ({fmtFleetInt(row.sharePct)}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${barColor} transition-all duration-200`}
                          style={{ width: `${row.sharePct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                        <span>
                          {fmtFleetInt(row.deliveries)} رحلة ({fmtFleetInt(row.activeCount)} نشط)
                        </span>
                        <span>
                          {fmtFleetEgp(row.earnings)}
                          {row.avgDeliveryMinutes !== null
                            ? ` · متوسط ${fmtFleetInt(row.avgDeliveryMinutes)} د`
                            : ""}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Fleet Allocation: Freelance vs Dedicated */}
            <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-[#0F172A] font-['Cairo'] m-0">
                    توزيع الأسطول: حر مقابل مخصص لمتاجر
                  </h2>
                  <p className="text-[11px] text-[#64748B] m-0 mt-0.5">
                    لتغيير تبعية أي مندوب، افتح إدارة المناديب وعدّل خيار المتجر المخصص.
                  </p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate("users")}
                    className="h-8 px-3 rounded-lg bg-[#FF5900] hover:bg-[#d94c00] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Users size={13} />
                    <span>تعديل تبعية المناديب</span>
                  </button>
                )}
              </div>

              {/* 2-Column Comparison Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 rounded-xl border border-slate-200 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200 overflow-hidden bg-[#F8FAFC] tabular-nums">
                <div className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#08766b]">أسطول سنجوب الحر</span>
                    <span className="text-[#64748B] font-bold">
                      {fmtFleetInt(fleetTotals.freelanceCount)} ({fmtFleetInt(freelancePct)}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] m-0">
                    <strong className="text-[#0F172A]">
                      {fmtFleetInt(fleetTotals.freelanceSummary.deliveries)}
                    </strong>{" "}
                    رحلة ·{" "}
                    <strong className="text-[#08766b]">
                      {fmtFleetEgp(fleetTotals.freelanceSummary.earnings)}
                    </strong>{" "}
                    · {fmtFleetDecimal(fleetTotals.freelanceSummary.distanceKm)} كم
                  </p>
                </div>
                <div className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-800">مخصصون لمتاجر</span>
                    <span className="text-[#64748B] font-bold">
                      {fmtFleetInt(fleetTotals.dedicatedCount)} ({fmtFleetInt(dedicatedPct)}%)
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] m-0">
                    <strong className="text-[#0F172A]">
                      {fmtFleetInt(fleetTotals.dedicatedSummary.deliveries)}
                    </strong>{" "}
                    رحلة ·{" "}
                    <strong className="text-amber-800">
                      {fmtFleetEgp(fleetTotals.dedicatedSummary.earnings)}
                    </strong>{" "}
                    · {fmtFleetDecimal(fleetTotals.dedicatedSummary.distanceKm)} كم
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {(
                    [
                      { key: "all", label: `الكل (${fmtFleetInt(courierMetrics.length)})` },
                      {
                        key: "freelance",
                        label: `حر (${fmtFleetInt(fleetTotals.freelanceCount)})`,
                      },
                      {
                        key: "dedicated",
                        label: `مخصص (${fmtFleetInt(fleetTotals.dedicatedCount)})`,
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setAllocationFilter(item.key)}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer tabular-nums ${
                        allocationFilter === item.key
                          ? "bg-slate-900 border-slate-900 text-white"
                          : "bg-white border-slate-200 text-[#64748B] hover:bg-slate-50"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                {searchQuery.trim() && (
                  <span className="text-[11px] text-[#64748B]">
                    مصّفى بـ: «{searchQuery.trim()}»
                  </span>
                )}
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                {allocationList.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[#64748B] font-bold m-0">
                    لا يوجد مناديب مطابقون في هذا التصنيف.
                  </p>
                ) : (
                  allocationList.map((c) => {
                    const live = liveByCourierId.get(c.id);
                    return (
                      <div
                        key={c.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${live?.dotClass || "bg-slate-300"}`}
                              title={live?.label}
                            />
                            <strong className="text-[#0F172A] truncate">{c.name}</strong>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B] mt-0.5">
                            {c.dedicatedStoreName ? (
                              <span className="text-amber-800 font-bold">
                                مخصص لـ: {c.dedicatedStoreName}
                              </span>
                            ) : (
                              <span className="text-[#08766b] font-bold">أسطول حر</span>
                            )}
                            <span className="text-slate-300">·</span>
                            <span>{vehicleLabel(c.vehicleType)}</span>
                          </div>
                        </div>

                        <div className="text-left shrink-0 tabular-nums">
                          <strong className="block text-[#0F172A]">
                            {fmtFleetInt(c.deliveredCount)} رحلة
                          </strong>
                          <span className="text-[11px] text-[#08766b] font-bold">
                            {fmtFleetEgp(c.totalEarnings)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </div>
      )}
    </section>
  );
}
