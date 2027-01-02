export type MinistryName =
  | "رئاسة مجلس الوزراء"
  | "وزارة المالية"
  | "وزارة الخارجية"
  | "وزارة النقل"
  | "وزارة الإسكان والمرافق"
  | "وزارة الاتصالات وتكنولوجيا المعلومات"
  | "وزارة الصحة والسكان"
  | "وزارة التربية والتعليم"
  | "وزارة التعليم العالي"
  | "وزارة الكهرباء والطاقة المتجددة"
  | "وزارة البترول والثروة المعدنية"
  | "وزارة العدل"
  | "وزارة التضامن الاجتماعي"
  | "وزارة التموين والتجارة الداخلية"
  | "وزارة التخطيط والتنمية الاقتصادية"
  | "وزارة التجارة والصناعة"
  | "وزارة التعاون الدولي"
  | "وزارة الزراعة واستصلاح الأراضي"
  | "وزارة الموارد المائية والري"
  | "وزارة العمل والقوى العاملة"
  | "وزارة السياحة والآثار"
  | "وزارة الثقافة"
  | "وزارة الأوقاف"
  | "وزارة الشباب والرياضة"
  | "وزارة البيئة"
  | "وزارة الطيران المدني"
  | "وزارة التنمية المحلية"
  | "وزارة شؤون المجالس النيابية"
  | "وزارة قطاع الأعمال العام"
  | "وزارة الهجرة وشؤون المصريين بالخارج"
  | "وزارة الإنتاج الحربي"
  | "وزارة الداخلية"
  | "الهيئة القومية للبريد بالحي الحكومي"
  | "الجهاز المركزي للتنظيم والإدارة";

export type UserRole = "employee" | "restaurant" | "courier" | "admin";
export type CourierVehicleType = "motorcycle" | "bicycle" | "car";
export type VerificationStatus = "passed" | "pending" | "failed" | "not_required";
export type CourierStatus = "active" | "pending" | "suspended";

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface CourierProfileData {
  nickname?: string;
  nationalId?: string;
  emergencyPhone?: string;
  currentAddress?: string;
  idCardAddress?: string;
  vehicleType?: CourierVehicleType | string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehiclePlate?: string;
  drivingLicenseNumber?: string;
  licenseExpiryDate?: string;
  drugTestStatus?: VerificationStatus;
  drugTestDate?: string;
  criminalRecordStatus?: VerificationStatus;
  criminalRecordDate?: string;
  hasThermalBox?: boolean;
  hasThermalBackpack?: boolean;
  courierStatus?: CourierStatus;
}

export interface Profile extends CourierProfileData {
  defaultAddress?: { fullAddress: string; city?: string; details?: string; coordinates?: Coordinates };
  coordinates?: Coordinates;
  id: string;
  fullName: string;
  phone: string;
  email: string;
  ministry?: MinistryName | string;
  floorNumber?: string; // e.g. "الدور الخامس" or "5"
  roomNumber?: string; // e.g. "مكتب 504"
  walletBalance: number;
  avatarUrl?: string;
  role: UserRole;
  isGuest?: boolean;
  authProvider?: "google" | "email" | "phone" | "guest";
  storeId?: string; // For restaurant role
  storeIds?: string[]; // For multi-store managers
  duty?: string;
  vehicleType?: string; // For courier role
  vehiclePlate?: string; // For courier role
}

export type StoreCategory =
  | "breakfast"
  | "sandwiches"
  | "supermarket"
  | "cafe"
  | "desserts"
  | "pharmacy"
  | "restaurant"
  | "seafood";

export interface Store {
  /** Enriched by authenticated APIs only; stored privately in merchantContracts. */
  storeTypeId?: string;
  storeSubtypeId?: string;
  commissionRate?: number;
  coordinates?: Coordinates;
  latitude?: number;
  longitude?: number;
  taxRate?: number;
  taxRegistrationNumber?: string;
  pricesIncludeTax?: boolean;
  id: string;
  name: string;
  nameEn: string;
  type: string; // e.g. 'مطعم فطور شعبي', 'سوبر ماركت', 'كافيه قهوة مختصة'
  category: StoreCategory;
  logo: string;
  banner: string;
  bannerUrl?: string;
  imageUrl?: string;
  logoUrl?: string;
  status: "open" | "busy" | "closed";
  rating: number;
  ratingCount: number;
  deliveryTime: string; // e.g. "15-20 دقيقة"
  minOrder: number;
  deliveryFee: number;
  locationInDistrict: string; // e.g. "فود كورت الحي الحكومي - مبنى C2"
  preciseAddress?: string;
  address?: string;
  description?: string;
  isActive?: boolean;
  archived?: boolean;
  commercialRegister?: string;
  taxNumber?: string;
  coverageRadiusKm?: number;
  preferredDeliveryMethod?: "bicycle" | "motorcycle" | "car" | "auto";
  ownerName?: string;
  ownerPhone?: string;
}

export type ProductOptionGroupType = 'bread' | 'size' | 'style' | 'custom';
export type OptionPricingMode = 'delta' | 'override';
export type OptionSelectionType = 'single' | 'multiple';

export interface ProductOption {
  id?: string;
  name: string;
  price: number;
  priceModifier?: number;
  pricingMode?: OptionPricingMode;
  priceValue?: number;
  skuSuffix?: string;
  isDefault?: boolean;
  isAvailable?: boolean;
  sortOrder?: number;
}

export interface ProductOptionGroup {
  id: string;
  title: string;
  groupType?: ProductOptionGroupType;
  selectionType?: OptionSelectionType;
  type?: 'radio' | 'checkbox';
  required?: boolean;
  multiple?: boolean;
  sortOrder?: number;
  isAddonGroup?: boolean;
  addonGroupCode?: string;
  allowedCategories?: string[];
  options: ProductOption[];
}

export interface AddonItem {
  id: string;
  groupId: string;
  storeId?: string;
  nameAr: string;
  nameEn?: string;
  price: number;
  skuSuffix?: string;
  isAvailable: boolean;
  sortOrder?: number;
}

export interface AddonGroup {
  id: string;
  storeId?: string;
  code: string;
  nameAr: string;
  nameEn?: string;
  selectionType: OptionSelectionType;
  isRequired: boolean;
  minSelect?: number;
  maxSelect?: number;
  sortOrder?: number;
  isActive: boolean;
  allowedCategories: string[];
  blockedCategories?: string[];
  items: AddonItem[];
}

export interface CategoryAddonGroupMap {
  id: string;
  storeId?: string;
  categoryId?: string;
  categoryName: string;
  addonGroupId: string;
  isAllowed: boolean;
}

export interface Category {
  id: string;
  vertical_id: string;
  parent_id?: string | null;
  name_ar: string;
  name_en?: string | null;
  slug: string;
  icon?: string | null;
  image_url?: string | null;
  display_order: number;
  is_active: boolean;
  children?: Category[];
  product_count?: number;
}

export interface Product {
  catalogProductId?: string;
  /** True when the product has no picture of its own and shows a placeholder. */
  imageMissing?: boolean;
  archived?: boolean;
  id: string;
  storeId: string;
  storeName: string;
  name: string;
  nameEn?: string;
  description: string;
  /** What the customer pays: the merchant price plus the store's percentage. */
  price: number;
  /** The merchant's own menu price; the database derives price from it. */
  merchantPrice?: number;
  originalPrice?: number;
  categoryId?: string;
  category: string;
  barcode?: string;
  merchantPosSku?: string;
  verticalId?: string;
  badge?: string;
  brand?: string;
  imageType?: string;
  imageUrl?: string;
  isPopular?: boolean;
  inStock: boolean;
  stockQuantity?: number;
  minStockAlert?: number;
  maxPerOrder?: number;
  rating?: number;
  ratingCount?: number;
  offerTitle?: string;
  isOccasion?: boolean;
  occasionName?: string;
  offerStartDate?: string;
  offerEndDate?: string;
  offerStatus?: 'pending_approval' | 'approved' | 'rejected';
  offerPlacement?: 'default' | 'global_top20' | 'store_top' | 'both_top';
  offerPriority?: number;
  offerSubmittedAt?: string;
  offerApprovedAt?: string;
  offerRejectedAt?: string;
  offerProposedPrice?: number;
  offerRejectionReason?: string;
  primaryOptionType?: ProductOptionGroupType | string;
  addonGroupCodes?: string[];
  optionGroups?: ProductOptionGroup[];
}

export interface CartItem {
  id: string; // unique item cart uuid
  product: Product;
  quantity: number;
  selectedOptions: Record<string, string>; // groupTitle -> optionName
  extraPrice: number;
  /** The merchant's own price for the chosen options; only the settlement reads it. */
  merchantExtra?: number;
  notes?: string;
}

export type PaymentMethod = "instapay" | "geidea" | "cash" | "vodafone_cash" | "card" | "wallet";

export type OrderStatus =
  | "pending"
  | "received"
  | "preparing"
  | "ready"
  | "assigned"
  | "picked_up"
  | "with_courier"
  | "delivered"
  | "cancelled";

export interface CourierChecklist {
  receivedAndCheckedAtRestaurant: boolean; // استلم الأوردر وراجعه من المطعم
  paidRestaurant: boolean; // دفع / سوّى المبالغ مع المطعم
  settledRestaurantAmount?: number; // المبلغ المسدد للمطعم
  onTheWayToMinistry: boolean; // في طريقه لمبنى الوزارة والدور
  arrivedAtCustomerOffice: boolean; // وصل لمكتب الموظف
  collectedPayment: boolean; // استلم الأموال (كاش أو إثبات إنستا باي)
  collectedAmount?: number; // المبلغ الفعلي المستلم
  notes?: string; // ملاحظات المندوب عند الاستلام والتسليم
  completedAt?: string; // وقت إغلاق وتأكيد الطلب
}

export interface StoreOrderSnapshot { id:string;name:string;logoUrl:string;taxRate:number;taxRegistrationNumber:string;pricesIncludeTax:boolean;subtotal:number;discount:number;deliveryFee:number;taxTotal:number;includedTax:number;additionalTax:number;total:number;serviceFee?:number; }

/** What the customer pays, sent to a store with its own view of the order. */
export interface CustomerBill { deliveryFee:number;serviceFee:number;discount:number;total:number;couponCode?:string; }

export interface Order {
  storeSnapshots?: StoreOrderSnapshot[];
  /** On a store's view of an order, whose own totals are the store's items only. */
  customerBill?: CustomerBill;
  /** Present when delivery was priced by the customer's zone. */
  deliveryZone?: { id: string; name: string; extraStops: number; extraStopFee: number };
  taxTotal?: number;
  includedTax?: number;
  additionalTax?: number;
  fulfillmentVersion?: 2;
  pickedUpStoreIds?: string[];
  departedAt?: string;
  itemsSummary?: string;
  restaurantName?: string;
  kitchenStatus?: Record<string, "received" | "preparing" | "ready">;
  readyAt?: string;
  deliveredAt?: string;
  updatedAt?: string;
  legacySummary?: string;
  legacyRecord?: boolean;
  coordinates?: Coordinates;
  storeId?: string;
  storeName?: string;
  storeIds?: string[];
  deliveryAddress?: string;
  address?: string;
  buildingNumber?: string;
  id: string;
  orderNumber: string;
  profileId: string;
  profileName: string;
  phone: string;
  ministry: string;
  floorNumber: string;
  roomNumber: string;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  discount: number;
  couponCode?: string;
  serviceFee?: number;
  tip: number;
  total: number;
  paymentMethod: PaymentMethod;
  paymentStatus: "pending" | "paid" | "cash_on_delivery";
  paymentConfirmedAt?: string;
  paymentReference?: string;
  receiptUrl?: string;
  orderStatus: OrderStatus;
  courierId?: string;
  courierName?: string;
  courierPhone?: string;
  courierChecklist?: CourierChecklist;
  restaurantStatus?: "pending" | "preparing" | "ready_for_pickup";
  createdAt: string;
  estimatedDelivery: string;
  isScheduled?: boolean;
  scheduledDeliveryTime?: string;
  notes?: string;
}

export interface Coupon {
  code: string;
  discountType: "fixed" | "percent";
  value: number; // e.g. 100 for 100 EGP or 20 for 20%
  minOrder: number;
  description: string;
  title: string;
  maxDiscount?: number;
  scope?: 'all' | 'store';
  storeId?: string;
  storeName?: string;
  active?: boolean;
  maxUses?: number;
  startsAt?: string;
  expiresAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  read: boolean;
  orderId?: string;
  type: "order_update" | "courier_assigned" | "promo" | "system";
}

export type ApplicationStatus =
  | "pending"
  | "contacted"
  | "approved"
  | "rejected";

export interface PartnerApplication {
  id: string;
  businessName: string;
  partnerType:
    | "مطعم فود كورت"
    | "كافيه ومشروبات"
    | "سوبر ماركت وتموين"
    | "مخبوزات وحلويات"
    | "خدمات لوجستية";
  contactName: string;
  phone: string;
  email: string;
  locationInCapital: string;
  branchesCount: string;
  notes?: string;
  status: ApplicationStatus;
  createdAt: string;
}

export interface JobApplication {
  id: string;
  jobTitle: string;
  department: string;
  applicantName: string;
  phone: string;
  email: string;
  experienceYears: string;
  residenceArea: string;
  preferredArea?: string;
  preferredAreas?: string[];
  vehicleType?: "motorcycle" | "car" | "bicycle";
  hasThermalBox?: boolean;
  cvFileName?: string;
  cvUrl?: string;
  summary: string;
  status: ApplicationStatus;
  createdAt: string;
}

export interface MerchantJournalEntry {
  id: string;
  orderId: string;
  orderNumber: string;
  date: string;
  debitAccount: string;
  creditAccount: string;
  amount: number;
  statement: string;
  paymentMethod: PaymentMethod;
}

export interface MerchantAccountingSummary {
  grossSales: number;
  /** Null until every order's share is known. */
  platformCommission: number | null;
  taxAmount: number;
  netPayout: number | null;
  ordersCount: number;
  byPaymentMethod: {
    cash: number;
    instapay: number;
    geidea: number;
  };
}

export interface TopSellingItem {
  productId: string;
  name: string;
  category: string;
  soldQuantity: number;
  totalRevenue: number;
  ordersCount: number;
  percentageShare: number;
}

export interface CourierRadarProfile {
  id: string;
  name: string;
  phone: string;
  rating: number;
  avgDeliveryMinutes: number;
  distanceKm: number;
  isFastest: boolean;
  status: "available" | "busy" | "offline";
  coordinates?: Coordinates;
}
