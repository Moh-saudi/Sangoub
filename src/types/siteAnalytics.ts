export const visitorSources = ['facebook', 'whatsapp', 'instagram', 'search', 'other', 'direct'] as const;
export type VisitorSource = typeof visitorSources[number];

export const visitorPlatforms = ['web', 'android', 'ios'] as const;
export type VisitorPlatform = typeof visitorPlatforms[number];

export const extendedCampaignSources = [
  'facebook',
  'whatsapp',
  'instagram',
  'tiktok',
  'telegram',
  'youtube',
  'qr',
  'search',
  'direct',
  'other',
] as const;
export type ExtendedCampaignSource = typeof extendedCampaignSources[number];

export const extendedSourceLabels: Record<ExtendedCampaignSource, string> = {
  facebook: 'فيسبوك',
  whatsapp: 'واتساب',
  instagram: 'إنستغرام',
  tiktok: 'تيك توك',
  telegram: 'تليجرام',
  youtube: 'يوتيوب',
  qr: 'مطبوعات وQR',
  search: 'محركات البحث',
  direct: 'مباشر / مصدر غير معروف',
  other: 'مواقع أخرى',
};

export const visitorEvents = [
  'mascot_open',
  'breakfast',
  'supermarket',
  'review_breakfast',
  'review_supermarket',
  'whatsapp_breakfast',
  'whatsapp_supermarket',
  'whatsapp_support',
] as const;
export type VisitorEvent = typeof visitorEvents[number];

export const sourceLabels: Record<VisitorSource, string> = {
  facebook: 'فيسبوك',
  whatsapp: 'واتساب',
  instagram: 'إنستغرام',
  search: 'محركات البحث',
  other: 'مواقع أخرى',
  direct: 'مباشر / مصدر غير معروف',
};

export const eventLabels: Record<VisitorEvent, string> = {
  mascot_open: 'فتح سنجوب',
  breakfast: 'اختيار الفطار',
  supermarket: 'اختيار السوبرماركت',
  review_breakfast: 'مراجعة طلب فطار',
  review_supermarket: 'مراجعة طلب سوبرماركت',
  whatsapp_breakfast: 'واتساب الفطار',
  whatsapp_supermarket: 'واتساب السوبرماركت',
  whatsapp_support: 'واتساب الدعم',
};

export type VisitorDay = {
  day: string;
  visitors: number;
  sources: Partial<Record<VisitorSource, number>>;
  events: Partial<Record<string, number>>;
};

export type PlatformAnalyticsSummary = {
  rangeDays: number;
  ordersInRange: number;
  ordersToday: number;
  deliveredOrdersInRange: number;
  cancelledOrdersInRange: number;
  revenueInRange: number;
  uniqueOrderingCustomers: number;
  newCustomersInRange: number;
  totalCustomers: number;
  voltRequestsInRange: number;
  devices: {
    android: number;
    ios: number;
    web: number;
    totalEnabled: number;
    activeLast7Days: number;
  };
  visitsByPlatform: {
    web: number;
    android: number;
    ios: number;
  };
  popupStats: {
    views: number;
    taps: number;
  };
  topStores: Array<{
    storeId: string;
    storeName: string;
    orders: number;
    revenue: number;
  }>;
  extendedSources: Partial<Record<ExtendedCampaignSource, number>>;
};

export type VisitorStatsData = {
  total: number;
  today: number;
  day: string;
  startedAt: string | null;
  analyticsStartedAt: string | null;
  days: VisitorDay[];
  platform?: PlatformAnalyticsSummary;
};
