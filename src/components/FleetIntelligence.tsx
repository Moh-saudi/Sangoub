import { useMemo, useState } from "react";
import {
  Banknote,
  Bike,
  Building2,
  Car,
  CheckCircle2,
  Clock,
  Compass,
  Gauge,
  MapPin,
  Package,
  Route,
  Search,
  ShieldCheck,
  Trophy,
  Users,
} from "lucide-react";
import type { Order, Store } from "../types";
import type { OperationsCourier } from "./OperationsDashboard";
import { calculateDistanceKm, formatEGP } from "../utils/orderCalculations";
import { cleanCourierName } from "../utils/sanitizeName";
import { cairoDay } from "../utils/orderIntegration";

interface CourierStats {
  id: string;
  name: string;
  phone: string;
  vehicleType: string;
  deliveredCount: number;
  cancelledCount: number;
  totalEarnings: number;
  totalTips: number;
  totalDeliveredGMV: number;
  estimatedDistanceKm: number;
  avgDeliveryMinutes: number | null;
  dedicatedStoreId?: string;
  dedicatedStoreName?: string;
  isFreelance: boolean;
  completionRate: number | null;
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
  const [datePeriod, setDatePeriod] = useState<"today" | "week" | "month" | "all">("month");
  const [activeTab, setActiveTab] = useState<"leaderboard" | "unit-economics" | "store-fleet">("leaderboard");
  const [leaderboardSort, setLeaderboardSort] = useState<"earnings" | "distance" | "gmv">("earnings");
  const [searchQuery, setSearchQuery] = useState("");

  const storeById = useMemo(() => new Map(stores.map((s) => [s.id, s])), [stores]);

  const periodOrders = useMemo(() => {
    const todayStr = cairoDay(new Date());
    const now = Date.now();
    const oneWeekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const oneMonthAgo = now - 30 * 24 * 60 * 60 * 1000;

    return orders.filter((o) => {
      if (datePeriod === "today") {
        const orderDay = cairoDay(o.deliveredAt || o.createdAt || "");
        if (orderDay !== todayStr) return false;
      } else if (datePeriod === "week") {
        const orderTime = new Date(o.deliveredAt || o.createdAt || 0).getTime();
        if (orderTime < oneWeekAgo) return false;
      } else if (datePeriod === "month") {
        const orderTime = new Date(o.deliveredAt || o.createdAt || 0).getTime();
        if (orderTime < oneMonthAgo) return false;
      }
      return true;
    });
  }, [orders, datePeriod]);

  const filteredOrders = useMemo(
    () => periodOrders.filter((o) => o.orderStatus === "delivered"),
    [periodOrders]
  );

  const cancelledWithCourierOrders = useMemo(
    () => periodOrders.filter((o) => o.orderStatus === "cancelled" && Boolean(o.courierId)),
    [periodOrders]
  );

  const courierMetrics = useMemo<CourierStats[]>(() => {
    const courierMap = new Map<
      string,
      {
        name: string;
        phone: string;
        storeId?: string;
        vehicleType: string;
        knownCourier: boolean;
        orders: Order[];
        cancelledCount: number;
      }
    >();

    for (const c of couriers) {
      courierMap.set(c.id, {
        name: cleanCourierName(c.name, c.phone),
        phone: c.phone || "",
        storeId: c.storeId || "",
        vehicleType: c.vehicleType || "motorcycle",
        knownCourier: true,
        orders: [],
        cancelledCount: 0,
      });
    }

    for (const o of filteredOrders) {
      const cId = o.courierId;
      if (!cId) continue;
      const existing = courierMap.get(cId);
      if (existing) {
        existing.orders.push(o);
      } else {
        courierMap.set(cId, {
          name: cleanCourierName(o.courierName, o.courierPhone),
          phone: o.courierPhone || "",
          storeId: "",
          vehicleType: "motorcycle",
          knownCourier: false,
          orders: [o],
          cancelledCount: 0,
        });
      }
    }

    for (const o of cancelledWithCourierOrders) {
      const cId = o.courierId;
      if (!cId) continue;
      const existing = courierMap.get(cId);
      if (existing) {
        existing.cancelledCount += 1;
      }
    }

    const results: CourierStats[] = [];

    courierMap.forEach((data, id) => {
      const deliveredCount = data.orders.length;

      let totalEarnings = 0;
      let totalTips = 0;
      let totalDeliveredGMV = 0;
      let totalDistanceKm = 0;
      let totalMinutes = 0;
      let timedCount = 0;
      const storeCounts = new Map<string, number>();

      for (const o of data.orders) {
        totalEarnings += (o.deliveryFee || 0) + (o.tip || 0);
        totalTips += o.tip || 0;
        totalDeliveredGMV += o.total || 0;

        const sId = o.storeIds?.[0] || o.items?.[0]?.product?.storeId;
        const store = sId ? storeById.get(sId) : undefined;
        if (
          store?.coordinates?.latitude != null &&
          store?.coordinates?.longitude != null &&
          o.coordinates?.latitude != null &&
          o.coordinates?.longitude != null
        ) {
          const dist = calculateDistanceKm(
            store.coordinates.latitude,
            store.coordinates.longitude,
            o.coordinates.latitude,
            o.coordinates.longitude
          );
          totalDistanceKm += Math.max(0.5, dist * 1.35);
        }

        if (o.deliveredAt && o.createdAt) {
          const diffMs = new Date(o.deliveredAt).getTime() - new Date(o.createdAt).getTime();
          if (diffMs > 0) {
            const mins = Math.max(2, Math.min(180, Math.round(diffMs / 60000)));
            totalMinutes += mins;
            timedCount += 1;
          }
        }

        if (sId) {
          storeCounts.set(sId, (storeCounts.get(sId) || 0) + 1);
        }
      }

      // Real storeId assignment takes precedence; fallback only for legacy unknown couriers
      let dedicatedStoreId: string | undefined;
      let dedicatedStoreName: string | undefined;
      let isFreelance = true;

      if (data.knownCourier) {
        if (data.storeId) {
          dedicatedStoreId = data.storeId;
          dedicatedStoreName = storeById.get(data.storeId)?.name || "متجر مخصص";
          isFreelance = false;
        }
      } else if (deliveredCount >= 3) {
        storeCounts.forEach((count, stId) => {
          if (count / deliveredCount >= 0.7) {
            const st = storeById.get(stId);
            if (st) {
              dedicatedStoreId = st.id;
              dedicatedStoreName = st.name;
              isFreelance = false;
            }
          }
        });
      }

      const attempts = deliveredCount + data.cancelledCount;
      const completionRate = attempts > 0 ? Math.round((deliveredCount / attempts) * 100) : null;

      results.push({
        id,
        name: data.name,
        phone: data.phone,
        vehicleType: data.vehicleType,
        deliveredCount,
        cancelledCount: data.cancelledCount,
        totalEarnings,
        totalTips,
        totalDeliveredGMV,
        estimatedDistanceKm: Number(totalDistanceKm.toFixed(1)),
        avgDeliveryMinutes: timedCount > 0 ? Math.round(totalMinutes / timedCount) : null,
        dedicatedStoreId,
        dedicatedStoreName,
        isFreelance,
        completionRate,
      });
    });

    return results;
  }, [couriers, filteredOrders, cancelledWithCourierOrders, storeById]);

  const fleetTotals = useMemo(() => {
    const totalRegistered = couriers.length || courierMetrics.length;
    const activeWorkingCouriers = courierMetrics.filter((c) => c.deliveredCount > 0).length;
    const totalDeliveries = filteredOrders.length;
    const totalCancelledWithCourier = cancelledWithCourierOrders.length;
    const totalAttempts = totalDeliveries + totalCancelledWithCourier;
    const completionRate =
      totalAttempts > 0 ? Number(((totalDeliveries / totalAttempts) * 100).toFixed(1)) : null;

    const totalDistance = courierMetrics.reduce((sum, c) => sum + c.estimatedDistanceKm, 0);
    const totalDeliveryFees = filteredOrders.reduce((sum, o) => sum + (o.deliveryFee || 0), 0);
    const totalCourierEarnings = courierMetrics.reduce((sum, c) => sum + c.totalEarnings, 0);
    const deliveryFees = filteredOrders
      .map((o) => Number(o.deliveryFee || 0))
      .filter((fee) => Number.isFinite(fee) && fee > 0);
    const minDeliveryFee = deliveryFees.length ? Math.min(...deliveryFees) : 0;

    const timedSamples = courierMetrics
      .map((c) => c.avgDeliveryMinutes)
      .filter((m): m is number => m !== null);
    const avgDeliveryMinutes =
      timedSamples.length > 0
        ? Math.round(timedSamples.reduce((a, b) => a + b, 0) / timedSamples.length)
        : null;

    const avgDistancePerTrip =
      totalDeliveries > 0 && totalDistance > 0
        ? Number((totalDistance / totalDeliveries).toFixed(1))
        : 0;
    const ratePerKm = totalDistance > 0 ? totalDeliveryFees / totalDistance : 0;
    const avgDeliveryFee = totalDeliveries > 0 ? totalDeliveryFees / totalDeliveries : 0;

    // Vehicle breakdown from registered couriers
    const vCounts = { motorcycle: 0, bicycle: 0, car: 0 };
    for (const c of couriers) {
      const v = String(c.vehicleType || "motorcycle").toLowerCase();
      if (v === "car" || v.includes("سيار")) vCounts.car += 1;
      else if (v === "bicycle" || v.includes("عجل") || v.includes("دراج")) vCounts.bicycle += 1;
      else vCounts.motorcycle += 1;
    }
    const vTotal = couriers.length;
    const vehicleBreakdown = {
      motorcycleCount: vCounts.motorcycle,
      bicycleCount: vCounts.bicycle,
      carCount: vCounts.car,
      motorcyclePct: vTotal > 0 ? Math.round((vCounts.motorcycle / vTotal) * 100) : 0,
      bicyclePct: vTotal > 0 ? Math.round((vCounts.bicycle / vTotal) * 100) : 0,
      carPct: vTotal > 0 ? Math.round((vCounts.car / vTotal) * 100) : 0,
    };

    return {
      totalRegistered,
      activeWorkingCouriers,
      totalDeliveries,
      completionRate,
      avgDeliveryMinutes,
      totalDistance: Number(totalDistance.toFixed(1)),
      avgDistancePerTrip,
      minDeliveryFee,
      ratePerKm: Number(ratePerKm.toFixed(2)),
      avgDeliveryFee: Number(avgDeliveryFee.toFixed(1)),
      totalCourierEarnings,
      vehicleBreakdown,
    };
  }, [couriers, courierMetrics, filteredOrders, cancelledWithCourierOrders]);

  const sortedLeaderboard = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const list = courierMetrics.filter((c) => {
      if (q) {
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.dedicatedStoreName || "").toLowerCase().includes(q)
        );
      }
      return c.deliveredCount > 0 || datePeriod === "all";
    });

    if (leaderboardSort === "earnings") {
      return list.sort((a, b) => b.totalEarnings - a.totalEarnings || b.deliveredCount - a.deliveredCount);
    }
    if (leaderboardSort === "distance") {
      return list.sort((a, b) => b.estimatedDistanceKm - a.estimatedDistanceKm || b.deliveredCount - a.deliveredCount);
    }
    return list.sort((a, b) => b.totalDeliveredGMV - a.totalDeliveredGMV || b.deliveredCount - a.deliveredCount);
  }, [courierMetrics, leaderboardSort, searchQuery, datePeriod]);

  const dedicatedCouriers = useMemo(
    () => courierMetrics.filter((c) => !c.isFreelance),
    [courierMetrics]
  );
  const freelanceCouriers = useMemo(
    () => courierMetrics.filter((c) => c.isFreelance),
    [courierMetrics]
  );

  return (
    <section
      dir="rtl"
      className="fleet-intelligence-section space-y-5 text-[#0F172A]"
      aria-label="مؤشرات الأسطول وتكلفة التوصيل"
    >
      {/* Top Header */}
      <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#fff0e7] text-[#FF5900] border border-orange-200">
            <Gauge size={22} />
          </span>
          <div>
            <h1 className="text-lg sm:text-xl font-black text-[#0F172A] m-0">
              مؤشرات تشغيل الأسطول وتكلفة التوصيل
            </h1>
            <p className="text-xs text-[#64748B] m-0 mt-0.5">
              تحليل الأداء الفعلي للمناديب، اقتصاديات الكيلومتر، وتوزيع الأسطول بين الحر والمخصص
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate("couriers-map")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
              >
                <MapPin size={14} className="text-[#FF5900]" />
                <span>خريطة المناديب الحية</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate("users")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#0F172A] hover:bg-slate-50 cursor-pointer"
              >
                <Users size={14} className="text-[#08766b]" />
                <span>إدارة وتخصيص المناديب</span>
              </button>
            </>
          )}

          {/* Period Selector */}
          <div className="flex bg-[#F8FAFC] border border-slate-200 p-1 rounded-xl text-xs font-bold">
            {(
              [
                ["today", "اليوم"],
                ["week", "آخر 7 أيام"],
                ["month", "هذا الشهر"],
                ["all", "كل الفترات"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDatePeriod(key)}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  datePeriod === key
                    ? "bg-[#0F172A] text-white font-black"
                    : "text-[#64748B] hover:text-[#0F172A]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Primary KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#64748B]">متوسط العائد لكل كيلومتر</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-700 border border-blue-100">
              <Compass size={16} />
            </span>
          </div>
          <strong className="block text-2xl font-black tabular-nums text-[#0F172A]">
            {formatEGP(fleetTotals.ratePerKm)} / كم
          </strong>
          <p className="text-[11px] text-[#64748B] m-0">
            متوسط رسوم الرحلة: <strong className="tabular-nums">{formatEGP(fleetTotals.avgDeliveryFee)}</strong>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#64748B]">إجمالي المسافات المقدرة</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#fff0e7] text-[#FF5900] border border-orange-100">
              <Route size={16} />
            </span>
          </div>
          <strong className="block text-2xl font-black tabular-nums text-[#0F172A]">
            {fleetTotals.totalDistance} كم
          </strong>
          <p className="text-[11px] text-[#64748B] m-0">
            عبر <strong className="tabular-nums">{fleetTotals.totalDeliveries}</strong> طلب مسلّم
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#64748B]">إجمالي أرباح المناديب</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-[#08766b] border border-emerald-100">
              <Banknote size={16} />
            </span>
          </div>
          <strong className="block text-2xl font-black tabular-nums text-[#08766b]">
            {formatEGP(fleetTotals.totalCourierEarnings)}
          </strong>
          <p className="text-[11px] text-[#64748B] m-0">رسوم التوصيل والإكراميات المسجلة</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#64748B]">المناديب النشطون في الفترة</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-[#0F172A] border border-slate-200">
              <Bike size={16} />
            </span>
          </div>
          <strong className="block text-2xl font-black tabular-nums text-[#0F172A]">
            {fleetTotals.activeWorkingCouriers} مندوب
          </strong>
          <p className="text-[11px] text-[#64748B] m-0">
            من إجمالي <strong className="tabular-nums">{fleetTotals.totalRegistered}</strong> مندوب مسجل
          </p>
        </div>
      </div>

      {/* Tabs Selector */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-[#F8FAFC] p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("leaderboard")}
          className={`flex-1 min-w-[180px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-black transition-colors cursor-pointer ${
            activeTab === "leaderboard"
              ? "bg-white text-[#0F172A] border border-slate-200"
              : "text-[#64748B] hover:text-[#0F172A]"
          }`}
        >
          <Trophy size={15} className={activeTab === "leaderboard" ? "text-[#FF5900]" : ""} />
          <span>لوحة المتصدرين والأداء</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("unit-economics")}
          className={`flex-1 min-w-[180px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-black transition-colors cursor-pointer ${
            activeTab === "unit-economics"
              ? "bg-white text-[#0F172A] border border-slate-200"
              : "text-[#64748B] hover:text-[#0F172A]"
          }`}
        >
          <Compass size={15} className={activeTab === "unit-economics" ? "text-blue-600" : ""} />
          <span>اقتصاديات الرحلة والمركبات</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("store-fleet")}
          className={`flex-1 min-w-[180px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-black transition-colors cursor-pointer ${
            activeTab === "store-fleet"
              ? "bg-white text-[#0F172A] border border-slate-200"
              : "text-[#64748B] hover:text-[#0F172A]"
          }`}
        >
          <Building2 size={15} className={activeTab === "store-fleet" ? "text-[#08766b]" : ""} />
          <span>توزيع المخصص والحر ({dedicatedCouriers.length} / {freelanceCouriers.length})</span>
        </button>
      </div>

      {/* TAB 1: LEADERBOARD */}
      {activeTab === "leaderboard" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="بحث باسم المندوب، الهاتف، أو المتجر المخصص…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-10 pr-9 pl-3 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs text-[#0F172A] focus:border-[#FF5900] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-[#F8FAFC] p-1 text-xs font-bold">
              <span className="text-[#64748B] text-[11px] px-2">ترتيب حسب:</span>
              <button
                type="button"
                onClick={() => setLeaderboardSort("earnings")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  leaderboardSort === "earnings"
                    ? "bg-white text-[#08766b] border border-slate-200 font-black"
                    : "text-[#64748B]"
                }`}
              >
                <Banknote size={13} />
                <span>أعلى دخلاً</span>
              </button>
              <button
                type="button"
                onClick={() => setLeaderboardSort("distance")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  leaderboardSort === "distance"
                    ? "bg-white text-[#FF5900] border border-slate-200 font-black"
                    : "text-[#64748B]"
                }`}
              >
                <Route size={13} />
                <span>أعلى مسافة</span>
              </button>
              <button
                type="button"
                onClick={() => setLeaderboardSort("gmv")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  leaderboardSort === "gmv"
                    ? "bg-white text-[#0F172A] border border-slate-200 font-black"
                    : "text-[#64748B]"
                }`}
              >
                <Package size={13} />
                <span>أعلى قيمة فواتير</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 bg-[#F8FAFC] border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-black text-[#0F172A] m-0 flex items-center gap-2">
                <Trophy size={16} className="text-[#FF5900]" />
                <span>ترتيب أداء مناديب سنجوب</span>
              </h2>
              <span className="text-xs text-[#64748B] font-bold tabular-nums">
                {sortedLeaderboard.length} مندوب
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-[#64748B] border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-bold text-center">الترتيب</th>
                    <th className="py-3 px-4 font-bold">المندوب</th>
                    <th className="py-3 px-4 font-bold text-center">الرحلات المسلمة</th>
                    <th className="py-3 px-4 font-bold">إجمالي الدخل</th>
                    <th className="py-3 px-4 font-bold">المسافة المقدرة</th>
                    <th className="py-3 px-4 font-bold">قيمة الطلبات المسلمة</th>
                    <th className="py-3 px-4 font-bold text-center">متوسط زمن التوصيل</th>
                    <th className="py-3 px-4 font-bold text-center">التبعية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedLeaderboard.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-[#64748B] font-bold">
                        لا توجد رحلات توصيل مسجلة في هذه الفترة — جرّب اختيار «كل الفترات» لعرض كل المناديب.
                      </td>
                    </tr>
                  ) : (
                    sortedLeaderboard.map((c, idx) => (
                      <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 text-center">
                          <span
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-full font-black tabular-nums text-xs border ${
                              idx === 0
                                ? "bg-amber-50 text-amber-800 border-amber-300"
                                : idx === 1
                                  ? "bg-slate-100 text-slate-700 border-slate-300"
                                  : idx === 2
                                    ? "bg-[#fff0e7] text-[#FF5900] border-orange-200"
                                    : "bg-white text-slate-500 border-slate-200"
                            }`}
                          >
                            {idx + 1}
                          </span>
                        </td>

                        <td className="py-3.5 px-4">
                          <strong className="text-[#0F172A] block font-bold text-sm">{c.name}</strong>
                          <span className="text-[11px] text-[#64748B] tabular-nums" dir="ltr">
                            {c.phone || "—"}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 text-[#0F172A] font-bold tabular-nums">
                            {c.deliveredCount} رحلة
                          </span>
                        </td>

                        <td className="py-3.5 px-4 font-black tabular-nums text-[#08766b] text-sm">
                          {formatEGP(c.totalEarnings)}
                          {c.totalTips > 0 && (
                            <span className="text-[10px] text-[#64748B] block font-normal">
                              منها {formatEGP(c.totalTips)} إكراميات
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 font-bold tabular-nums text-blue-700">
                          {c.estimatedDistanceKm} كم
                        </td>

                        <td className="py-3.5 px-4 font-bold tabular-nums text-[#0F172A]">
                          {formatEGP(c.totalDeliveredGMV)}
                        </td>

                        <td className="py-3.5 px-4 text-center tabular-nums">
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[#0F172A] text-[11px] font-bold">
                            {c.avgDeliveryMinutes !== null ? `${c.avgDeliveryMinutes} دقيقة` : "—"}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-center">
                          {c.dedicatedStoreName ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 font-bold text-[10px] border border-amber-200">
                              <Building2 size={10} />
                              <span>مخصص: {c.dedicatedStoreName}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-[#08766b] font-bold text-[10px] border border-emerald-200">
                              <Bike size={10} />
                              <span>أسطول سنجوب الحر</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: REAL COMPUTED UNIT ECONOMICS */}
      {activeTab === "unit-economics" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#0F172A] m-0">اقتصاديات رسوم التوصيل</h3>
              <Banknote size={18} className="text-[#FF5900]" />
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed m-0">
              أرقام محسوبة فعليًا من الطلبات المسلّمة في الفترة المحددة.
            </p>
            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-[#0F172A] space-y-2 tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[#64748B]">أقل رسوم توصيل مسجلة</span>
                <strong>{formatEGP(fleetTotals.minDeliveryFee)}</strong>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                <span className="text-[#64748B]">متوسط المسافة للرحلة</span>
                <strong>{fleetTotals.avgDistancePerTrip} كم</strong>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                <span className="text-[#64748B]">العائد لكل كيلومتر</span>
                <strong>{formatEGP(fleetTotals.ratePerKm)} / كم</strong>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#0F172A] m-0">الزمن ونسبة الإتمام</h3>
              <Clock size={18} className="text-[#08766b]" />
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed m-0">
              قياس متوسط زمن التسليم ومعدل إتمام الطلبات المسندة للمناديب.
            </p>
            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-[#0F172A] space-y-2 tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[#64748B]">متوسط زمن الرحلة الفعلي</span>
                <strong>
                  {fleetTotals.avgDeliveryMinutes !== null
                    ? `${fleetTotals.avgDeliveryMinutes} دقيقة`
                    : "لا توجد بيانات كافية"}
                </strong>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                <span className="text-[#64748B]">نسبة الإتمام الفعلية</span>
                <strong>
                  {fleetTotals.completionRate !== null ? `${fleetTotals.completionRate}%` : "—"}
                </strong>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                <span className="text-[#64748B]">نسبة نشاط الأسطول</span>
                <strong>
                  {fleetTotals.activeWorkingCouriers} من {fleetTotals.totalRegistered}
                </strong>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-[#0F172A] m-0">توزيع مركبات الأسطول</h3>
              <ShieldCheck size={18} className="text-blue-600" />
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed m-0">
              إحصاء فعلي لمركبات المناديب المسجلين حاليًا في المنصة.
            </p>
            <div className="p-3.5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-xs text-[#0F172A] space-y-2 tabular-nums">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <Bike size={13} /> دراجات نارية (موتوسيكل)
                </span>
                <strong>
                  {fleetTotals.vehicleBreakdown.motorcycleCount} ({fleetTotals.vehicleBreakdown.motorcyclePct}%)
                </strong>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <Bike size={13} /> دراجات هوائية
                </span>
                <strong>
                  {fleetTotals.vehicleBreakdown.bicycleCount} ({fleetTotals.vehicleBreakdown.bicyclePct}%)
                </strong>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                  <Car size={13} /> سيارات توصيل
                </span>
                <strong>
                  {fleetTotals.vehicleBreakdown.carCount} ({fleetTotals.vehicleBreakdown.carPct}%)
                </strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: STORE DEDICATED vs FREELANCE FLEET */}
      {activeTab === "store-fleet" && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-[#0F172A] m-0 flex items-center gap-2">
                <Building2 size={16} className="text-[#FF5900]" />
                <span>تصنيف المناديب حسب التبعية (مخصص لمتجر مقابل الأسطول الحر)</span>
              </h2>
              <p className="text-xs text-[#64748B] m-0 mt-0.5">
                لتغيير تبعية أي مندوب، افتح «إدارة وتخصيص المناديب» وعدّل خيار تبعية المندوب.
              </p>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate("users")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#FF5900] hover:bg-[#b83f00] px-3 text-xs font-bold text-white cursor-pointer"
              >
                <Users size={14} />
                <span>تعديل تبعية المناديب</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-amber-50/40 border border-amber-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-amber-950 m-0 flex items-center gap-1.5">
                  <Building2 size={14} className="text-amber-700" />
                  <span>مناديب مخصصون لمتاجر ({dedicatedCouriers.length})</span>
                </h3>
              </div>
              <p className="text-[11px] text-amber-900/80 m-0 leading-relaxed">
                مربوطون بمتجر محدد داخل جدول الصلاحيات ولا يظهرون لطلبات المتاجر الأخرى أو فولت العام.
              </p>
              <div className="space-y-1.5 pt-1 max-h-80 overflow-y-auto">
                {dedicatedCouriers.map((c) => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-xl bg-white border border-amber-200 flex items-center justify-between text-xs"
                  >
                    <div>
                      <strong className="text-[#0F172A] block">{c.name}</strong>
                      <span className="text-[10px] text-amber-800 font-bold">
                        مخصص لـ: {c.dedicatedStoreName}
                      </span>
                    </div>
                    <span className="tabular-nums font-bold text-[#0F172A]">{c.deliveredCount} طلب</span>
                  </div>
                ))}
                {dedicatedCouriers.length === 0 && (
                  <p className="text-xs text-[#64748B] py-4 text-center">
                    لا يوجد مناديب مخصصون حاليًا؛ جميع المناديب ضمن الأسطول الحر.
                  </p>
                )}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-emerald-50/40 border border-emerald-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-emerald-950 m-0 flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-[#08766b]" />
                  <span>أسطول سنجوب الحر المركزي ({freelanceCouriers.length})</span>
                </h3>
              </div>
              <p className="text-[11px] text-emerald-900/80 m-0 leading-relaxed">
                مناديب غير مقيدين بمتجر؛ متاحون لطلبات «الإسناد القريب» وخدمة «اطلب مندوب سنجوب (فولت)».
              </p>
              <div className="space-y-1.5 pt-1 max-h-80 overflow-y-auto">
                {freelanceCouriers.map((c) => (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-xl bg-white border border-emerald-200 flex items-center justify-between text-xs"
                  >
                    <div>
                      <strong className="text-[#0F172A] block">{c.name}</strong>
                      <span className="text-[10px] text-[#08766b] font-bold">
                        أسطول حر · فولت والإسناد القريب
                      </span>
                    </div>
                    <span className="tabular-nums font-bold text-[#0F172A]">{c.deliveredCount} طلب</span>
                  </div>
                ))}
                {freelanceCouriers.length === 0 && (
                  <p className="text-xs text-[#64748B] py-4 text-center">
                    لا يوجد مناديب في الأسطول الحر حاليًا.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
