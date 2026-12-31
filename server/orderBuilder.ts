import {orderTaxSnapshots} from './orderTax.ts';
import { productCandidateIds } from './productIdentity.ts';
import { calculateServiceFee } from '../src/utils/orderCalculations.ts';
import {
  formatSelectedOptionValues,
  isMultiSelectGroup,
  parseSelectedOptionValues,
} from '../src/utils/productOptions.ts';
import { getOptionPriceValue, getOptionPricingMode } from '../src/utils/productVariants.ts';
import { quoteZoneDelivery } from '../src/utils/deliveryPricing.ts';
import type { ServiceZonesConfig } from '../src/utils/serviceZones.ts';
import type {
  Order,
  Product,
  Store,
  Coupon,
  CartItem,
} from "../src/types/index.ts";
export class OrderValidationError extends Error {}

export function buildOrder(
  input: any,
  uid: string,
  products: Map<string, Product>,
  stores: Map<string, Store>,
  coupon?: Coupon,
  coverage?: ServiceZonesConfig | null,
): Order & { storeIds: string[] } {
  if (
    !input ||
    !Array.isArray(input.items) ||
    input.items.length < 1 ||
    input.items.length > 50
  )
    throw new OrderValidationError("السلة غير صالحة.");
  const text = (key: string, max: number, required = true) => {
    const value = input[key];
    if (!required && value == null) return "";
    if (
      typeof value !== "string" ||
      value.trim().length > max ||
      (required && !value.trim())
    )
      throw new OrderValidationError(`بيانات غير صالحة: ${key}`);
    return value.trim();
  };
  const allowedPaymentMethods = ["cash", "geidea", "vodafone_cash", "instapay", "card", "wallet"];
  const paymentMethod = input.paymentMethod || "cash";
  if (!allowedPaymentMethods.includes(paymentMethod))
    throw new OrderValidationError("طريقة الدفع المختارة غير صالحة.");
  const items: CartItem[] = input.items.map((item: any, index: number) => {
    const rawId = item?.product?.id;
    const product = productCandidateIds(rawId).map(id => products.get(id)).find(Boolean);
    const isOut = product?.inStock === false;
    if (
      !product ||
      isOut ||
      product.archived ||
      !Number.isFinite(product.price) ||
      product.price < 0
    )
      throw new OrderValidationError("أحد الأصناف غير متاح. حدّث المنيو.");
    if (
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 50
    )
      throw new OrderValidationError("كمية الصنف غير صالحة.");
    const selectedOptions = item.selectedOptions ?? {};
    if (typeof selectedOptions !== "object" || Array.isArray(selectedOptions))
      throw new OrderValidationError("خيارات الصنف غير صالحة.");
    const groups = product.optionGroups || [];
    if (Object.keys(selectedOptions).some(key => !groups.some(group => group.title === key))) throw new OrderValidationError("خيارات الصنف غير صالحة.");
    const normalizedSelectedOptions: Record<string, string> = {};
    // Same combination price as the web and the app (productVariants):
    // a single choice in "override" mode replaces the base price, any other
    // single choice adds to it, and multi-select add-ons add on top.
    let effectiveBase = product.price;
    let addonsTotal = 0;
    for (const group of groups) {
      const raw = selectedOptions[group.title];
      const multi = isMultiSelectGroup(group);
      if (raw !== undefined) {
        if (multi) {
          if (Array.isArray(raw)) {
            if (raw.some((entry) => typeof entry !== "string" || !entry.trim()))
              throw new OrderValidationError("خيارات الصنف غير صالحة.");
          } else if (typeof raw !== "string") {
            throw new OrderValidationError("خيارات الصنف غير صالحة.");
          }
        } else if (typeof raw !== "string" || !raw.trim()) {
          throw new OrderValidationError("خيارات الصنف غير صالحة.");
        }
      }
      const chosen = parseSelectedOptionValues(group, raw);
      if (group.required && chosen.length === 0) throw new OrderValidationError(`اختر ${group.title}`);
      if (!multi && chosen.length > 1) throw new OrderValidationError("خيارات الصنف غير صالحة.");
      for (const name of chosen) {
        const option = group.options.find((o) => o.name === name);
        const value = option ? getOptionPriceValue(option) : NaN;
        if (!option || option.isAvailable === false || !Number.isFinite(value) || value < 0)
          throw new OrderValidationError("اختيار الصنف غير متاح.");
        if (multi) addonsTotal += value;
        else if (getOptionPricingMode(option, group) === 'override' && value > 0) effectiveBase = value;
        else effectiveBase += value;
      }
      if (chosen.length > 0) {
        normalizedSelectedOptions[group.title] = formatSelectedOptionValues(chosen);
      }
    }
    const extraPrice = Math.round((effectiveBase + addonsTotal - product.price) * 100) / 100;
    return {
      id: `item-${index}`,
      product,
      quantity: item.quantity,
      selectedOptions: normalizedSelectedOptions,
      extraPrice,
      notes: typeof item.notes === "string" ? item.notes.slice(0, 500) : "",
    };
  });
  const storeTotals = new Map<string, number>();
  for (const item of items) storeTotals.set(item.product.storeId, (storeTotals.get(item.product.storeId) || 0) + (item.product.price + item.extraPrice) * item.quantity);
  const storeIds = [...storeTotals.keys()];
  let deliveryFee = 0;
  for (const id of storeIds) {
    const store = stores.get(id);
    if (
      !store ||
      store.status !== "open" ||
      !Number.isFinite(store.deliveryFee) ||
      store.deliveryFee < 0
    )
      throw new OrderValidationError("أحد المتاجر لا يستقبل طلبات الآن.");
    const total = storeTotals.get(id)!;
    if (total < store.minOrder)
      throw new OrderValidationError(
        `الحد الأدنى للطلب من ${store.name}: ${store.minOrder} جنيه`,
      );
    deliveryFee += store.deliveryFee;
  }
  const coordinates = input.coordinates;
  if (
    coordinates &&
    (!Number.isFinite(coordinates.latitude) ||
      !Number.isFinite(coordinates.longitude) ||
      Math.abs(coordinates.latitude) > 90 ||
      Math.abs(coordinates.longitude) > 180)
  )
    throw new OrderValidationError("إحداثيات غير صالحة.");
  const hasZonePricing = Boolean(
    coverage?.zones.some((z) => z.active && z.deliveryFee),
  );
  if (hasZonePricing && !coordinates) {
    throw new OrderValidationError(
      "حدد موقع التوصيل على الخريطة لحساب رسوم التوصيل حسب المنطقة.",
    );
  }
  // Zone pricing replaces the per-store fees with one trip priced by the
  // customer's zone; stores outside any priced zone keep their own fees.
  const zoneDelivery = quoteZoneDelivery(
    coverage,
    storeIds.map((id) => {
      const store = stores.get(id)!;
      return Number.isFinite(store.latitude) && Number.isFinite(store.longitude)
        ? { latitude: store.latitude!, longitude: store.longitude! }
        : null;
    }),
    coordinates,
  );
  if (zoneDelivery) deliveryFee = zoneDelivery.fee;
  const round = (n: number) => Math.round(n * 100) / 100;
  const subtotal = round(
    items.reduce(
      (sum, i) => sum + (i.product.price + i.extraPrice) * i.quantity,
      0,
    ),
  );
  let discount = 0;
  if (input.couponCode) {
    if (
      !coupon ||
      coupon.code !== input.couponCode ||
      subtotal < coupon.minOrder ||
      !Number.isFinite(coupon.value) ||
      coupon.value < 0
    )
      throw new OrderValidationError("كود الخصم غير صالح لهذا الطلب.");
    discount =
      coupon.discountType === "percent"
        ? Math.min(subtotal, (subtotal * coupon.value) / 100)
        : Math.min(subtotal, coupon.value);
  }
  discount = round(discount);
  deliveryFee = round(deliveryFee);
  const requestedTip = input.tip ?? 0;
  if (!Number.isFinite(requestedTip) || requestedTip < 0 || requestedTip > 1000)
    throw new OrderValidationError("الإكرامية غير صالحة.");
  const tip = round(requestedTip);
  const taxes=orderTaxSnapshots(items,stores,discount);
  if (zoneDelivery) {
    // One trip, one fee: it sits on the first store's invoice, none on the rest.
    taxes.storeSnapshots = taxes.storeSnapshots.map((snapshot, index) => {
      const fee = index === 0 ? zoneDelivery.fee : 0;
      return { ...snapshot, deliveryFee: fee, total: round(snapshot.total - snapshot.deliveryFee + fee) };
    });
  }
  const serviceFee = calculateServiceFee(subtotal);
  // Each store's invoice carries its share of the service fee, by its share of the items.
  let serviceAllocated = 0;
  taxes.storeSnapshots.forEach((snapshot, index, all) => {
    const share = index === all.length - 1
      ? round(serviceFee - serviceAllocated)
      : round(subtotal ? (serviceFee * snapshot.subtotal) / subtotal : 0);
    serviceAllocated = round(serviceAllocated + share);
    snapshot.serviceFee = share;
    snapshot.total = round(snapshot.total + share);
  });
  const total = round(subtotal + deliveryFee + serviceFee - discount + tip + taxes.additionalTax);
  if (total > 100000) throw new OrderValidationError("قيمة الطلب تتجاوز الحد المسموح.");
  const phone = text("phone", 30);
  if (!/^(\+20|0)1[0125]\d{8}$/.test(phone))
    throw new OrderValidationError("أدخل رقم هاتف مصري صحيح.");
  return {
    id: input.id,
    orderNumber: `SNG-${input.id.slice(-12).toUpperCase()}`,
    profileId: uid,
    profileName: text("profileName", 120),
    phone,
    ministry: text("ministry", 120),
    floorNumber: text("floorNumber", 60, false),
    roomNumber: text("roomNumber", 80, false),
    items,
    storeIds,
    kitchenStatus: Object.fromEntries(storeIds.map((id) => [id, "received"])),
    itemsSummary: items.map((item) => `${item.product.name} (×${item.quantity})`).join("، "),
    restaurantName: storeIds.map((id) => stores.get(id)!.name).join("، "),
    subtotal,
    ...taxes,
    deliveryFee: round(deliveryFee),
    ...(zoneDelivery ? { deliveryZone: { id: zoneDelivery.zoneId, name: zoneDelivery.zoneName, extraStops: zoneDelivery.extraStops, extraStopFee: zoneDelivery.extraStopFee } } : {}),
    serviceFee,
    discount: round(discount),
    tip: round(tip),
    total,
    paymentMethod,
    paymentStatus: paymentMethod === "cash" ? "cash_on_delivery" : "pending",
    orderStatus: "received",
    createdAt: new Date().toISOString(),
    estimatedDelivery: "بانتظار تأكيد المتجر",
    ...(input.couponCode ? { couponCode: coupon!.code } : {}),
    ...(coordinates
      ? {
          coordinates: {
            latitude: coordinates.latitude,
            longitude: coordinates.longitude,
          },
        }
      : {}),
    ...(input.isScheduled
      ? {
          isScheduled: true,
          scheduledDeliveryTime: text("scheduledDeliveryTime", 100),
        }
      : {}),
    notes: typeof input.notes === "string" ? input.notes.slice(0, 1000) : "",
  };
}
