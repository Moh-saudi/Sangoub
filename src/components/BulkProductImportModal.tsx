import { getBestAutoImageUrl } from '../utils/productImageFinder';
import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { resolveSupabaseStoreUuid, supabase } from '../lib/supabase';
import { saveRecord } from '../lib/firebase';
import type { Store, Category, AddonGroup, ProductOptionGroup } from '../types';
import { SUPERMARKET_CATEGORY_TEMPLATES, STORE_TYPES } from '../constants/taxonomy';
import { parseProductsWorkbook, type VariantSheetErrorItem } from '../utils/productExcel';
import { DEFAULT_ADDON_GROUPS } from '../utils/productVariants';
import { MerchantModal } from './ui/MerchantModal';
import {
  X,
  FileSpreadsheet,
  Sparkles,
  Download,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Info,
  FileDown,
  Check,
  Loader2,
  RefreshCw,
} from 'lucide-react';

export interface ImportErrorItem {
  rowIndex: number;
  productName: string;
  errorReason: string;
  suggestedFix: string;
}

interface BulkProductImportModalProps {
  stores: Store[];
  categories?: Category[];
  selectedStoreId?: string;
  onClose: () => void;
  onSuccess: (count: number) => void;
}

interface ParsedProductRow {
  excelRowNumber?: number;
  index: number;
  name: string;
  nameEn?: string;
  storeId?: string;
  storeName?: string;
  category?: string;
  categoryId?: string;
  price: number;
  originalPrice?: number;
  barcode?: string;
  merchantPosSku?: string;
  description?: string;
  stockQuantity?: number;
  minStockAlert?: number;
  maxPerOrder?: number;
  catalogProductId?: string;
  inStock: boolean;
  isPopular: boolean;
  imageUrl?: string;
  primaryOptionType?: string;
  addonGroupCodes?: string[];
  optionGroups?: ProductOptionGroup[];
  isValid: boolean;
  error?: string;
  suggestedFix?: string;
}

function normalizeTextKey(str?: string | null): string {
  if (!str) return '';
  return str
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/\s+/g, ' ');
}

export function BulkProductImportModal({
  stores,
  categories = [],
  selectedStoreId,
  onClose,
  onSuccess,
}: BulkProductImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedProductRow[]>([]);
  const [parsedAddonGroups, setParsedAddonGroups] = useState<AddonGroup[]>([]);
  const [variantSheetErrors, setVariantSheetErrors] = useState<VariantSheetErrorItem[]>([]);
  const [workbookMeta, setWorkbookMeta] = useState<{
    sheetName: string;
    hasExtendedColumns: boolean;
    hasOptionsSheet: boolean;
    optionsSheetName?: string;
    parsedOptionsCount: number;
    hasAddonGroupsSheet: boolean;
  } | null>(null);
  const targetStore = (selectedStoreId && stores.find(s => s.id === selectedStoreId)) || stores[0];
  const [defaultStoreId, setDefaultStoreId] = useState<string>(targetStore?.id || '');
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ current: number; total: number }>({ current: 0, total: 0 });
  const [errorMessage, setErrorMessage] = useState('');
  const [filterOnlyErrors, setFilterOnlyErrors] = useState(false);
  const [importResult, setImportResult] = useState<{
    completed: boolean;
    successCount: number;
    addedCount: number;
    updatedCount: number;
    failedCount: number;
    errors: ImportErrorItem[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 1. Download Sample / Empty Excel Template with Official 24 Categories
  function handleDownloadTemplate(asEmpty = false) {
    const sampleStore = targetStore?.name || 'سنجوب ماركت - الفرع الرئيسي';
    
    // Sample rows using the official new 24 Supermarket Categories
    const sampleData = asEmpty ? [
      {
        'اسم_المنتج_بالعربية': '',
        'اسم_المنتج_بالانجليزية': '',
        'المتجر': sampleStore,
        'التصنيف': 'الفطار',
        'سعر_التاجر': '',
        'السعر_قبل_الخصم': '',
        'الباركود': '',
        'كود_POS': '',
        'الوصف': '',
        'الكمية_المتوفرة': 50,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'لا',
      }
    ] : [
      {
        'اسم_المنتج_بالعربية': 'شاي ليبتون ناعم أحمر 250 جم',
        'اسم_المنتج_بالانجليزية': 'Lipton Red Label Black Tea 250g',
        'المتجر': sampleStore,
        'التصنيف': 'المشروبات',
        'سعر_التاجر': 75,
        'السعر_قبل_الخصم': 85,
        'الباركود': '6221155010012',
        'كود_POS': 'TEA-LIP-250',
        'الوصف': 'شاي أسود ناعم عالي الجودة منتقى من أفضل المزارع',
        'الكمية_المتوفرة': 100,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'نعم',
      },
      {
        'اسم_المنتج_بالعربية': 'حليب جهينة كامل الدسم 1 لتر',
        'اسم_المنتج_بالانجليزية': 'Juhayna Full Cream Milk 1L',
        'المتجر': sampleStore,
        'التصنيف': 'الألبان والبيض',
        'سعر_التاجر': 44,
        'السعر_قبل_الخصم': 48,
        'الباركود': '6221003001010',
        'كود_POS': 'MLK-JUH-1L',
        'الوصف': 'حليب بقري طبيعي مبستر ومعقم 100%',
        'الكمية_المتوفرة': 80,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'نعم',
      },
      {
        'اسم_المنتج_بالعربية': 'فول مدمس سادة حدائق كاليفورنيا 400 جم',
        'اسم_المنتج_بالانجليزية': 'California Garden Plain Fava Beans 400g',
        'المتجر': sampleStore,
        'التصنيف': 'الفطار',
        'سعر_التاجر': 26,
        'السعر_قبل_الخصم': '',
        'الباركود': '6223000511112',
        'كود_POS': 'FUL-CG-400',
        'الوصف': 'فول مدمس درجة أولى حبوب كاملة جاهز للتقديم',
        'الكمية_المتوفرة': 120,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'لا',
      },
      {
        'اسم_المنتج_بالعربية': 'جبنة دومتي فيتا بلس بطعم الزيتون 500 جم',
        'اسم_المنتج_بالانجليزية': 'Domty Feta Cheese with Olives 500g',
        'المتجر': sampleStore,
        'التصنيف': 'الجبن واللانشون',
        'سعر_التاجر': 42,
        'السعر_قبل_الخصم': 46,
        'الباركود': '6221054010115',
        'كود_POS': 'CHS-DOM-500',
        'الوصف': 'جبنة بيضاء فيتا كريمية سهلة الفرد للسندوتشات',
        'الكمية_المتوفرة': 60,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'لا',
      },
      {
        'اسم_المنتج_بالعربية': 'طماطم طازجة بلدي درجة أولى 1 كجم',
        'اسم_المنتج_بالانجليزية': 'Fresh Local Tomatoes 1kg',
        'المتجر': sampleStore,
        'التصنيف': 'الخضروات والفواكه',
        'سعر_التاجر': 20,
        'السعر_قبل_الخصم': '',
        'الباركود': '6220000001011',
        'كود_POS': 'VEG-TOM-1K',
        'الوصف': 'طماطم حمراء طازجة ونقية مفرزة بعناية يومياً',
        'الكمية_المتوفرة': 50,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'نعم',
      },
      {
        'اسم_المنتج_بالعربية': 'خبز فينو ممتاز كيس 5 أرغفة',
        'اسم_المنتج_بالانجليزية': 'Fresh Fino Bread Pack 5 Loaves',
        'المتجر': sampleStore,
        'التصنيف': 'المخبوزات والخبز',
        'سعر_التاجر': 15,
        'السعر_قبل_الخصم': '',
        'الباركود': '6220000002022',
        'كود_POS': 'BKR-FIN-5P',
        'الوصف': 'خبز فينو طازج وهش للسندوتشات والوجبات اليومية',
        'الكمية_المتوفرة': 90,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'نعم',
      },
      {
        'اسم_المنتج_بالعربية': 'أرز مصري المطبخ درجة أولى 1 كجم',
        'اسم_المنتج_بالانجليزية': 'Al Matbakh Egyptian Rice 1kg',
        'المتجر': sampleStore,
        'التصنيف': 'البقالة والمواد الغذائية',
        'سعر_التاجر': 35,
        'السعر_قبل_الخصم': 38,
        'الباركود': '6221122334455',
        'كود_POS': 'GRO-RIC-1K',
        'الوصف': 'أرز مصري أبيض حبة عريضة منقى ومغسول آلياً',
        'الكمية_المتوفرة': 150,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'نعم',
      },
      {
        'اسم_المنتج_بالعربية': 'صدور دجاج بانيه متبلة طازجة 1 كجم',
        'اسم_المنتج_بالانجليزية': 'Fresh Seasoned Chicken Pane 1kg',
        'المتجر': sampleStore,
        'التصنيف': 'اللحوم والدواجن',
        'سعر_التاجر': 220,
        'السعر_قبل_الخصم': 240,
        'الباركود': '6220000003033',
        'كود_POS': 'MET-PAN-1K',
        'الوصف': 'صدور دجاج مخلية متبلة جاهزة للقلي والشوي',
        'الكمية_المتوفرة': 30,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'نعم',
      },
      {
        'اسم_المنتج_بالعربية': 'مسحوق غسيل أوتوماتيك أريال لافندر 2.5 كجم',
        'اسم_المنتج_بالانجليزية': 'Ariel Automatic Powder Lavender 2.5kg',
        'المتجر': sampleStore,
        'التصنيف': 'المنظفات ومستلزمات الغسيل',
        'سعر_التاجر': 175,
        'السعر_قبل_الخصم': 195,
        'الباركود': '6221010055221',
        'كود_POS': 'CLN-ARI-25',
        'الوصف': 'مسحوق مركز للغسالات الأوتوماتيك مع عطر اللافندر المنعش',
        'الكمية_المتوفرة': 45,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'لا',
      },
      {
        'اسم_المنتج_بالعربية': 'مناديل فاين كلاسيك معقمة عبوة 550 منديل',
        'اسم_المنتج_بالانجليزية': 'Fine Classic Facial Tissues 550 Sheets',
        'المتجر': sampleStore,
        'التصنيف': 'الورقيات والمنتجات الاستهلاكية',
        'سعر_التاجر': 38,
        'السعر_قبل_الخصم': '',
        'الباركود': '6221088010444',
        'كود_POS': 'PAP-FIN-550',
        'الوصف': 'مناديل وجه ناعمة ثلاثية الطبقات معقمة بتقنية ستيري برو',
        'الكمية_المتوفرة': 70,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'لا',
      },
      {
        'اسم_المنتج_بالعربية': 'ساندوتش فول',
        'اسم_المنتج_بالانجليزية': 'Ful Sandwich',
        'المتجر': sampleStore,
        'التصنيف': 'سندوتشات',
        'سعر_التاجر': 12,
        'السعر_قبل_الخصم': '',
        'الباركود': '',
        'كود_POS': 'FUL-001',
        'الوصف': 'ساندوتش فول طازج بالزيت والليمون متوفر بعدة أنواع خبز',
        'الكمية_المتوفرة': 100,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'نعم',
        'مجموعات_الإضافات': 'إضافات الفول والفلافل',
      },
      {
        'اسم_المنتج_بالعربية': 'بطاطس مقلية',
        'اسم_المنتج_بالانجليزية': 'French Fries',
        'المتجر': sampleStore,
        'التصنيف': 'بطاطس',
        'سعر_التاجر': 20,
        'السعر_قبل_الخصم': '',
        'الباركود': '',
        'كود_POS': 'FRS-001',
        'الوصف': 'بطاطس مقرمشة مع خيار الصوصات',
        'الكمية_المتوفرة': 80,
        'متاح_للطلب': 'نعم',
        'صنف_مميز': 'لا',
        'مجموعات_الإضافات': 'كاتشب ومايونيز',
      },
    ];

    // Sheet 1: Main Products Sheet (clean, no pipe-delimited option strings!)
    const worksheet = XLSX.utils.json_to_sheet(sampleData);
    worksheet['!cols'] = [
      { wch: 32 }, // اسم بالعربي
      { wch: 32 }, // اسم بالانجليزي
      { wch: 25 }, // متجر
      { wch: 25 }, // تصنيف
      { wch: 12 }, // سعر
      { wch: 15 }, // سعر قبل الخصم
      { wch: 18 }, // باركود
      { wch: 16 }, // كود POS
      { wch: 45 }, // وصف
      { wch: 15 }, // الكمية المتوفرة
      { wch: 12 }, // متاح
      { wch: 12 }, // مميز
      { wch: 28 }, // مجموعات الإضافات
    ];

    // Sheet 2: Clean Product Options Sheet (1 row per option value!)
    const optionSheetRows = asEmpty
      ? [
          {
            'كود_POS': '',
            'اسم_المنتج_بالعربية': '',
            'نوع_الخيار': 'bread',
            'عنوان_المجموعة': 'نوع الخبز',
            'اسم_الخيار': '',
            'السعر': '',
            'نمط_التسعير': 'سعر_كامل',
            'لاحقة_SKU': '',
            'افتراضي': 'نعم',
            'متاح': 'نعم',
          },
        ]
      : [
          { 'كود_POS': 'FUL-001', 'اسم_المنتج_بالعربية': 'ساندوتش فول', 'نوع_الخيار': 'bread', 'عنوان_المجموعة': 'نوع الخبز', 'اسم_الخيار': 'بلدي', 'السعر': 12, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'BLD', 'افتراضي': 'نعم', 'متاح': 'نعم' },
          { 'كود_POS': 'FUL-001', 'اسم_المنتج_بالعربية': 'ساندوتش فول', 'نوع_الخيار': 'bread', 'عنوان_المجموعة': 'نوع الخبز', 'اسم_الخيار': 'شامي', 'السعر': 14, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'SHM', 'افتراضي': 'لا', 'متاح': 'نعم' },
          { 'كود_POS': 'FUL-001', 'اسم_المنتج_بالعربية': 'ساندوتش فول', 'نوع_الخيار': 'bread', 'عنوان_المجموعة': 'نوع الخبز', 'اسم_الخيار': 'سوري', 'السعر': 20, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'SYR', 'افتراضي': 'لا', 'متاح': 'نعم' },
          { 'كود_POS': 'FRS-001', 'اسم_المنتج_بالعربية': 'بطاطس مقلية', 'نوع_الخيار': 'size', 'عنوان_المجموعة': 'المقاس / الحجم', 'اسم_الخيار': 'صغير', 'السعر': 20, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'SM', 'افتراضي': 'نعم', 'متاح': 'نعم' },
          { 'كود_POS': 'FRS-001', 'اسم_المنتج_بالعربية': 'بطاطس مقلية', 'نوع_الخيار': 'size', 'عنوان_المجموعة': 'المقاس / الحجم', 'اسم_الخيار': 'وسط', 'السعر': 30, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'MD', 'افتراضي': 'لا', 'متاح': 'نعم' },
          { 'كود_POS': 'FRS-001', 'اسم_المنتج_بالعربية': 'بطاطس مقلية', 'نوع_الخيار': 'size', 'عنوان_المجموعة': 'المقاس / الحجم', 'اسم_الخيار': 'كبير', 'السعر': 40, 'نمط_التسعير': 'سعر_كامل', 'لاحقة_SKU': 'LG', 'افتراضي': 'لا', 'متاح': 'نعم' },
        ];
    const optionsWorksheet = XLSX.utils.json_to_sheet(optionSheetRows);
    optionsWorksheet['!cols'] = [
      { wch: 16 }, // كود_POS
      { wch: 28 }, // اسم_المنتج_بالعربية
      { wch: 14 }, // نوع_الخيار
      { wch: 20 }, // عنوان_المجموعة
      { wch: 18 }, // اسم_الخيار
      { wch: 12 }, // السعر
      { wch: 14 }, // نمط_التسعير
      { wch: 12 }, // لاحقة_SKU
      { wch: 10 }, // افتراضي
      { wch: 10 }, // متاح
    ];

    // Sheet 4: Sample Addon Groups Reference Sheet
    const addonSheetRows = DEFAULT_ADDON_GROUPS.flatMap((grp) =>
      grp.items.map((item) => ({
        'كود_المجموعة': grp.code,
        'اسم_المجموعة': grp.nameAr,
        'نوع_الاختيار': grp.selectionType === 'single' ? 'واحد' : 'متعدد',
        'اسم_الإضافة': item.nameAr,
        'سعر_الإضافة': item.price,
        'لاحقة_SKU': item.skuSuffix || '',
        'التصنيفات_المسموحة': grp.allowedCategories.join('، '),
        'التصنيفات_المحظورة': (grp.blockedCategories || []).join('، '),
      }))
    );
    const addonWorksheet = XLSX.utils.json_to_sheet(addonSheetRows);
    addonWorksheet['!cols'] = [
      { wch: 24 },
      { wch: 26 },
      { wch: 12 },
      { wch: 22 },
      { wch: 14 },
      { wch: 12 },
      { wch: 40 },
      { wch: 40 },
    ];

    // Sheet 2: Official Approved Categories Reference Sheet (24 Supermarket Categories)
    const officialCategoriesList = SUPERMARKET_CATEGORY_TEMPLATES.map((cat, idx) => ({
      'الرقم': idx + 1,
      'كود_القسم': cat.code,
      'اسم_القسم_بالعربية': cat.name_ar,
      'اسم_القسم_بالانجليزية': cat.name_en,
      'نوع_المتجر': 'السوبر ماركت والبقالة (GROC)',
      'الحالة': cat.status === 'active' ? 'نشط ومعتمد' : 'مؤجل',
    }));
    const refWorksheet = XLSX.utils.json_to_sheet(officialCategoriesList);
    refWorksheet['!cols'] = [
      { wch: 8 },  // الرقم
      { wch: 18 }, // كود
      { wch: 28 }, // اسم عربي
      { wch: 28 }, // اسم انجليزي
      { wch: 28 }, // نوع المتجر
      { wch: 15 }, // الحالة
    ];

    // Sheet 3: Official Store Types Reference Sheet (16 Store Types)
    const officialStoreTypesList = STORE_TYPES.map((st, idx) => ({
      'الرقم': idx + 1,
      'كود_نوع_المتجر': st.code,
      'نوع_المتجر_بالعربية': st.name_ar,
      'نوع_المتجر_بالانجليزية': st.name_en,
      'حالة_الإطلاق': st.status === 'active' ? 'متاح للإطلاق الأول' : 'مؤجل ومحجوب',
    }));
    const storeTypesWorksheet = XLSX.utils.json_to_sheet(officialStoreTypesList);
    storeTypesWorksheet['!cols'] = [
      { wch: 8 },  // الرقم
      { wch: 18 }, // كود
      { wch: 28 }, // اسم عربي
      { wch: 28 }, // اسم انجليزي
      { wch: 20 }, // الحالة
    ];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'بيانات_الأصناف');
    XLSX.utils.book_append_sheet(workbook, optionsWorksheet, 'خيارات_الأصناف');
    XLSX.utils.book_append_sheet(workbook, addonWorksheet, 'مجموعات_الإضافات');
    XLSX.utils.book_append_sheet(workbook, refWorksheet, 'قائمة_الأقسام_المعتمدة');
    XLSX.utils.book_append_sheet(workbook, storeTypesWorksheet, 'أنواع_المتاجر_المعتمدة');

    const fileName = asEmpty
      ? 'نموذج_أصناف_سنجوب_فارغ_معتمد.xlsx'
      : 'نموذج_أصناف_سنجوب_مع_أمثلة_معتمد.xlsx';

    XLSX.writeFile(workbook, fileName);
  }

  // 2. Parse Uploaded Excel / CSV
  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    setFile(selectedFile);
    setParsing(true);
    setErrorMessage('');
    setParsedRows([]);
    setParsedAddonGroups([]);
    setVariantSheetErrors([]);
    setWorkbookMeta(null);

    try {
      const buffer = await selectedFile.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const parsed = parseProductsWorkbook(workbook, {
        stores,
        categories,
        selectedStoreId,
        defaultStoreId,
      });

      setParsedAddonGroups(parsed.addonGroups);
      setVariantSheetErrors(parsed.variantSheetErrors || []);
      setWorkbookMeta({
        sheetName: parsed.sheetName,
        hasExtendedColumns: parsed.hasExtendedColumns,
        hasOptionsSheet: parsed.hasOptionsSheet,
        optionsSheetName: parsed.optionsSheetName,
        parsedOptionsCount: parsed.parsedOptionsCount,
        hasAddonGroupsSheet: parsed.hasAddonGroupsSheet,
      });

      setParsedRows(
        parsed.rows.map((r) => ({
          excelRowNumber: r.excelRowNumber,
          index: r.index,
          name: r.name,
          nameEn: r.nameEn,
          storeId: r.storeId,
          storeName: r.storeName,
          category: r.category,
          categoryId: r.categoryId,
          price: r.price,
          originalPrice: r.originalPrice,
          barcode: r.barcode,
          merchantPosSku: r.merchantPosSku,
          description: r.description,
          stockQuantity: r.stockQuantity,
          minStockAlert: r.minStockAlert,
          maxPerOrder: r.maxPerOrder,
          inStock: r.inStock,
          isPopular: r.isPopular,
          imageUrl: r.imageUrl,
          primaryOptionType: r.primaryOptionType,
          addonGroupCodes: r.addonGroupCodes,
          optionGroups: r.optionGroups,
          isValid: r.isValid,
          error: r.error,
          suggestedFix: r.suggestedFix,
        }))
      );
    } catch (err: any) {
      console.error('Error parsing excel:', err);
      setErrorMessage(err.message || 'فشل في قراءة ملف الإكسيل. تأكد من سلامة تنسيق الملف.');
    } finally {
      setParsing(false);
    }
  }

  // 3. Execute Bulk Import
  async function handleStartImport() {
    const validRows = parsedRows.filter(r => r.isValid);
    if (validRows.length === 0) {
      setErrorMessage('لا توجد صفوف صالحة للاستيراد في الملف.');
      return;
    }

    setImporting(true);
    setErrorMessage('');
    setImportProgress({ current: 0, total: validRows.length });

    let successCount = 0;
    let addedCount = 0;
    let updatedCount = 0;
    const failedItems: ImportErrorItem[] = [];
    let canDirectWriteSb = true;

    // ── Pre-fetch existing store products to prevent duplicate entries ───────
    const targetStoreUuid = resolveSupabaseStoreUuid(selectedStoreId || validRows[0]?.storeId);

    interface ExistingLookupItem {
      id: string;
      name: string;
      imageUrl?: string;
      price?: number;
    }
    const existingByBarcode = new Map<string, ExistingLookupItem>();
    const existingBySku = new Map<string, ExistingLookupItem>();
    const existingByName = new Map<string, ExistingLookupItem>();

    try {
      const { data: dbProducts } = await supabase
        .from('products')
        .select('id, name, barcode, merchant_pos_sku, image_url, price, archived')
        .eq('store_id', targetStoreUuid);

      if (Array.isArray(dbProducts)) {
        for (const item of dbProducts) {
          const entry: ExistingLookupItem = {
            id: item.id,
            name: item.name,
            imageUrl: item.image_url || undefined,
            price: Number(item.price),
          };
          if (item.barcode && String(item.barcode).trim()) {
            existingByBarcode.set(String(item.barcode).trim().toLowerCase(), entry);
          }
          if (item.merchant_pos_sku && String(item.merchant_pos_sku).trim()) {
            existingBySku.set(String(item.merchant_pos_sku).trim().toLowerCase(), entry);
          }
          if (item.name && item.name.trim()) {
            existingByName.set(normalizeTextKey(item.name), entry);
          }
        }
      }
    } catch (fetchErr) {
      console.warn('Could not preload existing products for deduplication:', fetchErr);
    }

    // ── Sync optional addon_groups sheet into Supabase when migration is active ──
    if (parsedAddonGroups.length > 0 && targetStoreUuid) {
      for (const grp of parsedAddonGroups) {
        try {
          const { data: upsertedGroup, error: grpErr } = await supabase
            .from('addon_groups')
            .upsert(
              {
                store_id: targetStoreUuid,
                code: grp.code,
                name_ar: grp.nameAr,
                selection_type: grp.selectionType,
                is_required: grp.isRequired,
                is_active: true,
              },
              { onConflict: 'store_id,code' }
            )
            .select('id')
            .maybeSingle();

          if (grpErr || !upsertedGroup?.id) continue;

          if (grp.items.length > 0) {
            await supabase.from('addon_items').insert(
              grp.items.map((item, idx) => ({
                group_id: upsertedGroup.id,
                store_id: targetStoreUuid,
                name_ar: item.nameAr,
                price: item.price,
                sku_suffix: item.skuSuffix || null,
                is_available: true,
                sort_order: idx,
              }))
            );
          }

          if (grp.allowedCategories.length > 0) {
            await supabase.from('category_addon_group_map').insert(
              grp.allowedCategories.map((catName) => ({
                store_id: targetStoreUuid,
                category_name: catName,
                addon_group_id: upsertedGroup.id,
                is_allowed: true,
              }))
            );
          }
        } catch {
          // Non-blocking: products.options still holds full snapshot
        }
      }
    }

    for (let i = 0; i < validRows.length; i++) {
      const row = validRows[i];

      // Smart Deduplication: Check if product already exists by barcode, POS SKU, or name
      let matchedExisting: ExistingLookupItem | undefined;

      if (row.barcode && String(row.barcode).trim()) {
        matchedExisting = existingByBarcode.get(String(row.barcode).trim().toLowerCase());
      }
      if (!matchedExisting && row.merchantPosSku && String(row.merchantPosSku).trim()) {
        matchedExisting = existingBySku.get(String(row.merchantPosSku).trim().toLowerCase());
      }
      if (!matchedExisting && row.name && row.name.trim()) {
        matchedExisting = existingByName.get(normalizeTextKey(row.name));
      }

      const isUpdate = Boolean(matchedExisting);
      // If product exists: reuse existing ID so it updates instead of duplicating!
      const prodId = matchedExisting ? matchedExisting.id : crypto.randomUUID();

      try {
        // Keep existing image if row doesn't specify one
        let finalImageUrl = row.imageUrl || matchedExisting?.imageUrl || '';
        let finalName = row.name;
        let finalNameEn = row.nameEn || '';
        let catalogProductId: string | null = null;

        // Smart Master Catalog Match by Barcode (EAN-13)
        if (row.barcode) {
          try {
            const { data: matchedSpu } = await supabase
              .from('master_spu')
              .select('id, name_ar, name_en, images, brand_name, category_id')
              .eq('primary_barcode', row.barcode)
              .maybeSingle();

            if (matchedSpu) {
              catalogProductId = matchedSpu.id;
              if (!finalImageUrl && Array.isArray(matchedSpu.images) && matchedSpu.images.length > 0) {
                finalImageUrl = matchedSpu.images[0];
              }
              if (!finalName && matchedSpu.name_ar) finalName = matchedSpu.name_ar;
              if (!finalNameEn && matchedSpu.name_en) finalNameEn = matchedSpu.name_en;
            }
          } catch {
            // Non-blocking catalog lookup fallback
          }
        }

        // 1. Primary: Save/Upsert to Supabase products table (Single Source of Truth)
        const safeOrigPrice = (row.originalPrice && Number(row.originalPrice) > Number(row.price)) ? Number(row.originalPrice) : undefined;
        let sbSaved = false;

        if (canDirectWriteSb) {
          try {
            const { error: sbError } = await supabase.from('products').upsert({
              id: prodId,
              store_id: targetStoreUuid,
              name: finalName,
              name_en: finalNameEn || null,
              description: row.description || '',
              price: row.price,
              // The sheet holds the merchant's menu price; the database adds
              // the store's percentage to make the app price.
              merchant_price: row.price,
              original_price: safeOrigPrice || null,
              category: row.category || 'عام',
              category_id: row.categoryId || null,
              barcode: row.barcode || null,
              merchant_pos_sku: row.merchantPosSku || null,
              is_available: row.inStock,
              archived: false,
              image_url: finalImageUrl || null,
              ...(row.optionGroups ? { options: row.optionGroups } : {}),
            });

            if (!sbError) {
              sbSaved = true;
            } else {
              if (sbError.code === '42501' || sbError.code === 'PGRST303') {
                canDirectWriteSb = false;
              }
            }
          } catch (sbEx) {
            canDirectWriteSb = false;
          }
        }

        // 2. Server-side API Sync via /api/admin-data (Persistent Store Catalog)
        try {
          await saveRecord('products', prodId, {
            id: prodId,
            name: finalName,
            nameEn: finalNameEn,
            storeId: row.storeId,
            storeName: row.storeName,
            category: row.category || 'عام',
            categoryId: row.categoryId || null,
            price: row.price,
            merchantPrice: row.price,
            ...(safeOrigPrice ? { originalPrice: safeOrigPrice } : {}),
            barcode: row.barcode || '',
            merchantPosSku: row.merchantPosSku || '',
            description: row.description || '',
            inStock: row.inStock,
            stockQuantity: row.stockQuantity ?? 50,
            minStockAlert: row.minStockAlert ?? 5,
            maxPerOrder: row.maxPerOrder ?? 6,
            catalogProductId: catalogProductId || undefined,
            isPopular: row.isPopular,
            imageUrl: finalImageUrl,
            ...(row.optionGroups ? { optionGroups: row.optionGroups } : {}),
            ...(row.primaryOptionType ? { primaryOptionType: row.primaryOptionType } : {}),
            ...(row.addonGroupCodes?.length ? { addonGroupCodes: row.addonGroupCodes } : {}),
            archived: false,
            imageType: 'croissant',
          });
          if (isUpdate) {
            updatedCount++;
          } else {
            addedCount++;
          }
          successCount++;

          // Register in index maps to prevent duplicate rows within the same file
          const registeredEntry: ExistingLookupItem = {
            id: prodId,
            name: finalName,
            imageUrl: finalImageUrl,
            price: Number(row.price),
          };
          if (row.barcode && String(row.barcode).trim()) {
            existingByBarcode.set(String(row.barcode).trim().toLowerCase(), registeredEntry);
          }
          if (row.merchantPosSku && String(row.merchantPosSku).trim()) {
            existingBySku.set(String(row.merchantPosSku).trim().toLowerCase(), registeredEntry);
          }
          if (finalName && finalName.trim()) {
            existingByName.set(normalizeTextKey(finalName), registeredEntry);
          }
        } catch (backendErr: any) {
          if (sbSaved) {
            if (isUpdate) {
              updatedCount++;
            } else {
              addedCount++;
            }
            successCount++;

            const registeredEntry: ExistingLookupItem = {
              id: prodId,
              name: finalName,
              imageUrl: finalImageUrl,
              price: Number(row.price),
            };
            if (row.barcode && String(row.barcode).trim()) {
              existingByBarcode.set(String(row.barcode).trim().toLowerCase(), registeredEntry);
            }
            if (row.merchantPosSku && String(row.merchantPosSku).trim()) {
              existingBySku.set(String(row.merchantPosSku).trim().toLowerCase(), registeredEntry);
            }
            if (finalName && finalName.trim()) {
              existingByName.set(normalizeTextKey(finalName), registeredEntry);
            }
          } else {
            console.error(`Failed to import row ${row.index}:`, backendErr);
            let reason = backendErr?.message || 'تعذر حفظ الصنف';
            let fix = 'راجع بيانات هذا الصف في ملف الإكسيل.';
            if (reason.includes('السعر قبل الخصم')) {
              reason = 'السعر قبل الخصم مساوٍ لسعر التاجر أو أصغر منه.';
              fix = 'اجعل خانة السعر قبل الخصم فارغة، أو اكتب سعراً أكبر من سعر التاجر.';
            } else if (reason.includes('المتجر غير موجود')) {
              reason = 'المتجر المحدد غير مسجل في النظام.';
              fix = 'اختر متجرك من القائمة بالأعلى أو تأكد من كتابة اسم المتجر الصحيح.';
            } else if (reason.includes('JWT') || reason.includes('PGRST303') || reason.includes('Unauthorized')) {
              reason = 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.';
              fix = 'أعد تحميل الصفحة أو قم بتسجيل الدخول مجدداً.';
            }
            failedItems.push({
              rowIndex: row.index,
              productName: row.name || 'صنف بدون اسم',
              errorReason: reason,
              suggestedFix: fix,
            });
          }
        }
      } catch (err: any) {
        console.error(`Failed to import row ${row.index}:`, err);
        let reason = err?.message || 'خطأ غير متوقع أثناء الحفظ';
        let fix = 'راجع بيانات هذا الصف في ملف الإكسيل.';
        if (reason.includes('السعر قبل الخصم')) {
          reason = 'السعر قبل الخصم مساوٍ لسعر التاجر أو أصغر منه.';
          fix = 'اجعل خانة السعر قبل الخصم فارغة، أو اكتب سعراً أكبر من سعر التاجر.';
        }
        failedItems.push({
          rowIndex: row.index,
          productName: row.name || 'صنف بدون اسم',
          errorReason: reason,
          suggestedFix: fix,
        });
      }

      setImportProgress({ current: i + 1, total: validRows.length });
    }

    setImporting(false);

    // Set detailed result with added vs updated statistics
    setImportResult({
      completed: true,
      successCount,
      addedCount,
      updatedCount,
      failedCount: failedItems.length,
      errors: failedItems,
    });
    onSuccess(successCount);
  }

  const handleExportErrorRows = () => {
    if (!importResult || importResult.errors.length === 0) return;
    const errorData = importResult.errors.map((err: ImportErrorItem) => ({
      'رقم_الصف_في_الملف': err.rowIndex + 1,
      'اسم_المنتج': err.productName,
      'سبب_الخطأ': err.errorReason,
      'طريقة_التصحيح': err.suggestedFix,
    }));
    const worksheet = XLSX.utils.json_to_sheet(errorData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'أخطاء_الاستيراد');
    XLSX.writeFile(workbook, `أخطاء_استيراد_منتجات_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const handleExportValidationErrors = () => {
    const invalidRows = parsedRows.filter((r) => !r.isValid);
    if (invalidRows.length === 0 && variantSheetErrors.length === 0) return;
    const errorData = [
      ...invalidRows.map((row) => ({
        'الشيت': workbookMeta?.sheetName || 'بيانات_الأصناف',
        'رقم_الصف_في_الملف': row.excelRowNumber ?? row.index + 1,
        'المرجع_أو_المنتج': row.name || '—',
        'التصنيف': row.category || '—',
        'سعر_التاجر': row.price || '',
        'سبب_الخطأ': row.error || 'خطأ في التحقق من البيانات',
        'طريقة_التصحيح': row.suggestedFix || 'راجع بيانات هذا الصف في ملف الإكسيل.',
      })),
      ...variantSheetErrors.map((err) => ({
        'الشيت': err.sheetName,
        'رقم_الصف_في_الملف': err.excelRowNumber > 0 ? err.excelRowNumber : '—',
        'المرجع_أو_المنتج': err.productRef || '—',
        'التصنيف': '—',
        'سعر_التاجر': '',
        'سبب_الخطأ': err.errorReason,
        'طريقة_التصحيح': err.suggestedFix,
      })),
    ];
    const worksheet = XLSX.utils.json_to_sheet(errorData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'تقرير_أخطاء_التحقق');
    XLSX.writeFile(workbook, `تقرير_أخطاء_استيراد_سنجوب_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const validCount = parsedRows.filter(r => r.isValid).length;
  const invalidCount = parsedRows.length - validCount;

  return (
    <MerchantModal
      onClose={onClose}
      title="استيراد الأصناف عبر ملف إكسيل"
      subtitle="إضافة وتحديث المنتجات دفعة واحدة بملف Excel أو CSV"
      icon={<FileSpreadsheet size={18} />}
      size="xl"
      busy={importing}
      bodyClassName="p-4 sm:p-5 space-y-3.5"
      footer={
        importResult?.completed ? (
          <div className="w-full flex items-center justify-between gap-2">
            {importResult.failedCount > 0 ? (
              <button
                type="button"
                onClick={handleExportErrorRows}
                className="h-9 px-4 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer"
              >
                <FileDown size={15} />
                <span>تحميل ملف الأصناف الخاطئة (.xlsx)</span>
              </button>
            ) : <div />}

            <button
              type="button"
              onClick={() => {
                onSuccess(importResult.successCount);
                onClose();
              }}
              className="h-9 px-5 bg-emerald-700 hover:bg-emerald-800 text-white font-black rounded-xl text-xs transition-colors cursor-pointer flex items-center gap-2"
            >
              <Check size={15} />
              <span>إغلاق وعرض الأصناف ({importResult.successCount} صنف)</span>
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className="h-9 px-4 border border-slate-200 bg-white rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40"
            >
              إلغاء
            </button>

            <button
              type="button"
              onClick={handleStartImport}
              disabled={importing || validCount === 0}
              className="h-9 px-5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-40"
            >
              {importing ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />}
              <span>{importing ? 'جارٍ الاستيراد…' : `بدء استيراد ${validCount} صنف`}</span>
            </button>
          </>
        )
      }
    >
          {importResult?.completed ? (
            <div className="py-5 px-4 flex flex-col items-center justify-center text-center space-y-3 animate-in fade-in zoom-in-95 duration-200">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 size={26} />
              </div>

              <div className="space-y-2 max-w-sm w-full">
                <h3 className="text-base font-black text-slate-900">تم استيراد وتحديث الأصناف بنجاح!</h3>
                
                {/* الإحصائية الذكية لمنع التكرار */}
                <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-2xl text-xs space-y-1.5 text-slate-700 text-right">
                  <div className="flex items-center justify-between font-bold">
                    <span>أصناف جديدة تمت إضافتها:</span>
                    <span className="font-mono text-emerald-800 font-black bg-white px-2 py-0.5 rounded-lg border border-emerald-200">
                      {importResult.addedCount} صنف جديد
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-bold">
                    <span>أصناف محدثة مسبقاً (دون تكرار):</span>
                    <span className="font-mono text-sky-800 font-black bg-white px-2 py-0.5 rounded-lg border border-sky-200">
                      {importResult.updatedCount} تم تحديثها
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-bold pt-1.5 border-t border-emerald-200/80 text-slate-900">
                    <span>إجمالي الأصناف المعالجة:</span>
                    <span className="font-mono font-black text-emerald-900 text-sm">
                      {importResult.successCount} صنف
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500">
                  تم التعرف على الأصناف الموجودة مسبقاً وتحديث أسعارها وبياناتها آلياً دون إنشاء أي نسخ مكررة.
                </p>
              </div>

              {importResult.failedCount > 0 && (
                <div className="w-full max-w-md p-4 bg-amber-50 border border-amber-200 rounded-2xl text-right space-y-2">
                  <div className="flex items-center justify-between text-amber-900 font-bold text-xs">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle size={16} className="text-amber-600 shrink-0" />
                      يوجد {importResult.failedCount} صنف به أخطاء في ملف الإكسيل
                    </span>
                    <button
                      type="button"
                      onClick={handleExportErrorRows}
                      className="text-amber-800 underline hover:text-amber-950 font-bold text-xs cursor-pointer flex items-center gap-1"
                    >
                      <FileDown size={14} />
                      <span>تحميل ملف الأخطاء (.xlsx)</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-amber-700">
                    يمكنك تصحيح هذه الصفوف وإعادة رفعها دون التأثير على الأصناف التي تم استيرادها بنجاح.
                  </p>
                </div>
              )}

              <div className="pt-1 w-full max-w-xs">
                <button
                  type="button"
                  onClick={() => {
                    onSuccess(importResult.successCount);
                    onClose();
                  }}
                  className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-black rounded-xl text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <Check size={18} />
                  <span>عرض المنتجات في القائمة ({importResult.successCount} صنف)</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
          {/* Single Template Download Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <FileSpreadsheet size={18} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 mb-0.5">
                  <h4 className="text-xs font-black text-slate-900 truncate">نموذج Excel متعدد الشيتات المعتمد</h4>
                  <span className="text-[9px] bg-emerald-200/70 text-emerald-900 px-1.5 py-0.2 rounded font-bold">بدون دمج الأعمدة</span>
                </div>
                <p className="text-[10px] text-slate-500">
                  شيت منفصل لـ <strong>بيانات_الأصناف</strong> + شيت <strong>خيارات_الأصناف</strong> (صف لكل خيار وسعر) + شيت <strong>مجموعات_الإضافات</strong>، مع توافق كامل مع الملفات القديمة.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleDownloadTemplate(false)}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all active:scale-95 cursor-pointer"
                title="تحميل ملف إكسيل معبأ بأمثلة للأقسام"
              >
                <Download size={13} />
                <span>نموذج بأمثلة (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadTemplate(true)}
                className="px-3 py-1.5 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-all active:scale-95 cursor-pointer"
                title="تحميل ملف إكسيل فارغ"
              >
                <FileDown size={13} />
                <span>نموذج فارغ (.xlsx)</span>
              </button>
            </div>
          </div>

          {/* Store Indicator */}
          {selectedStoreId ? (
            <div className="flex items-center justify-between px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
              <span className="text-[11px] font-bold text-slate-500">الفرع المستهدف:</span>
              <span className="font-bold text-slate-800 text-xs">{targetStore?.name || "المتجر الحالي"}</span>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                المتجر المستهدف للاستيراد:
              </label>
              <select
                value={defaultStoreId}
                onChange={e => setDefaultStoreId(e.target.value)}
                disabled={importing}
                className="w-full p-2 border border-slate-200 rounded-xl text-xs bg-white font-bold focus:outline-none focus:border-emerald-600"
              >
                {stores.map(store => (
                  <option key={store.id} value={store.id}>
                    {store.name} ({store.locationInDistrict || 'الحي الحكومي'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Step 2: Upload Dropzone */}
          <div className="p-4 sm:p-5 bg-slate-50/70 border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-2xl text-center space-y-2 transition-colors">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
              <UploadCloud size={20} />
            </div>
            <div>
              <h4 className="font-bold text-xs text-slate-800">
                {file ? file.name : 'اختر ملف إكسيل (.xlsx, .xls) أو CSV'}
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5">
                {file ? `${(file.size / 1024).toFixed(1)} كيلوبايت` : 'اسحب الملف هنا أو اضغط للاختيار من جهازك'}
              </p>
            </div>

            <input
              type="file"
              ref={fileInputRef}
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              disabled={parsing || importing}
              className="hidden"
              id="excel-file-upload-input"
            />

            <label
              htmlFor="excel-file-upload-input"
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-xs cursor-pointer shadow-2xs transition-all ${
                parsing || importing
                  ? 'bg-slate-200 text-slate-500 pointer-events-none'
                  : 'bg-emerald-700 hover:bg-emerald-800 text-white'
              }`}
            >
              {parsing ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />}
              <span>{parsing ? 'جارٍ قراءة الملف…' : file ? 'تغيير الملف' : 'اختيار ملف الإكسيل'}</span>
            </label>
          </div>

          {/* Error Message */}
          {errorMessage && (
            <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-2xl flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Step 3: Parsed Rows Preview */}
          {parsedRows.length > 0 && (
            <div className="space-y-3">
              {workbookMeta && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-700">
                  <span>الشيت المقروء: <strong className="text-slate-950">{workbookMeta.sheetName}</strong></span>
                  <span className={`px-2 py-0.5 rounded-md ${workbookMeta.hasOptionsSheet ? 'bg-emerald-100 text-emerald-800' : workbookMeta.hasExtendedColumns ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-200 text-slate-700'}`}>
                    {workbookMeta.hasOptionsSheet
                      ? `وضع متعدد الشيتات النظيف (${workbookMeta.parsedOptionsCount} خيار في ${workbookMeta.optionsSheetName || 'خيارات_الأصناف'})`
                      : workbookMeta.hasExtendedColumns
                        ? 'توافق عكسي مع عمود الخيارات المدمج (يُنصح بشيت خيارات_الأصناف)'
                        : 'توافق عكسي (القالب القياسي 12 عموداً)'}
                  </span>
                  {workbookMeta.hasAddonGroupsSheet && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                      تمت قراءة شيت مجموعات_الإضافات ({parsedAddonGroups.length} مجموعة)
                    </span>
                  )}
                </div>
              )}

              {variantSheetErrors.length > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl text-right space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-black text-amber-900">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle size={14} className="shrink-0 text-amber-600" />
                      تنبيهات في شيت خيارات_الأصناف ({variantSheetErrors.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleExportValidationErrors}
                      className="text-[11px] font-bold text-amber-800 underline hover:text-amber-950 cursor-pointer"
                    >
                      تصدير ضمن تقرير الأخطاء
                    </button>
                  </div>
                  <ul className="list-disc pr-5 text-[11px] font-bold text-amber-800 space-y-0.5 max-h-24 overflow-y-auto">
                    {variantSheetErrors.slice(0, 10).map((err, i) => (
                      <li key={i}>
                        {err.excelRowNumber > 0 ? `صف ${err.excelRowNumber} · ` : ''}
                        {err.productRef ? `${err.productRef}: ` : ''}
                        {err.errorReason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    تمت قراءة <strong className="text-slate-950 font-black">{parsedRows.length}</strong> صف في الملف:
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-800">
                    {validCount} صالح للاستيراد [نجاح]
                  </span>
                  {invalidCount > 0 && (
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-100 text-red-800">
                      {invalidCount} به أخطاء [خطأ]
                    </span>
                  )}
                </div>

                {(invalidCount > 0 || variantSheetErrors.length > 0) && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExportValidationErrors}
                      className="px-3 py-1 rounded-lg text-[11px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 flex items-center gap-1 cursor-pointer"
                    >
                      <FileDown size={13} />
                      <span>تصدير تقرير الأخطاء</span>
                    </button>
                    {invalidCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setFilterOnlyErrors(!filterOnlyErrors)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          filterOnlyErrors
                            ? 'bg-red-600 text-white'
                            : 'bg-red-50 text-red-700 hover:bg-red-100 border border-red-200'
                        }`}
                      >
                        {filterOnlyErrors ? 'عرض جميع الصفوف' : `عرض الأخطاء فقط (${invalidCount})`}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Table Preview */}
              <div className="border border-slate-200 rounded-2xl overflow-x-auto overflow-y-auto max-h-72">
                <table className="w-full min-w-[760px] text-right text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0 z-10">
                    <tr>
                      <th className="p-2.5 whitespace-nowrap">#</th>
                      <th className="p-2.5 min-w-[160px]">اسم الصنف</th>
                      <th className="p-2.5 whitespace-nowrap">المتجر</th>
                      <th className="p-2.5 whitespace-nowrap">التصنيف</th>
                      <th className="p-2.5 whitespace-nowrap">سعر التاجر</th>
                      <th className="p-2.5 whitespace-nowrap">الباركود</th>
                      <th className="p-2.5 min-w-[230px]">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(filterOnlyErrors ? parsedRows.filter(r => !r.isValid) : parsedRows).map(row => (
                      <tr key={row.index} className={row.isValid ? 'hover:bg-slate-50 align-top' : 'bg-red-50/50 align-top'}>
                        <td className="p-2.5 text-slate-500 font-mono whitespace-nowrap">صف {row.excelRowNumber ?? row.index + 1}</td>
                        <td className="p-2.5 font-bold text-slate-900 min-w-[160px]">{row.name || '—'}</td>
                        <td className="p-2.5 text-slate-600 whitespace-nowrap">{row.storeName || '—'}</td>
                        <td className="p-2.5 text-slate-600 whitespace-nowrap">{row.category || 'عام'}</td>
                        <td className="p-2.5 font-bold text-slate-900 whitespace-nowrap tabular-nums">{Number.isFinite(row.price) && row.price > 0 ? `${row.price} ج.م` : '—'}</td>
                        <td className="p-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">{row.barcode || '—'}</td>
                        <td className="p-2.5 min-w-[230px]">
                          {row.isValid ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-bold whitespace-nowrap">
                              <CheckCircle2 size={13} className="shrink-0" /> جاهز {row.optionGroups?.length ? `(${row.optionGroups.length} مجموعات)` : ''}
                            </span>
                          ) : (
                            <div className="text-[11px] text-red-700 font-bold leading-relaxed">
                              <span className="inline-flex items-start gap-1">
                                <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                                <span>{row.error}</span>
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Import Progress Bar */}
              {importing && (
                <div className="space-y-1.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200 animate-in fade-in">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span className="flex items-center gap-2">
                      <RefreshCw size={14} className="animate-spin text-emerald-600" />
                      جارٍ استيراد المنتجات وحفظها…
                    </span>
                    <span>
                      {importProgress.current} من {importProgress.total}
                    </span>
                  </div>
                  <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-emerald-600 h-full transition-all duration-150"
                      style={{
                        width: `${Math.round((importProgress.current / (importProgress.total || 1)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </MerchantModal>
  );
}

