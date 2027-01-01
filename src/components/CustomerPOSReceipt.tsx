import React, { useRef, useState } from 'react';
import { Printer, MapPin, Store as StoreIcon } from 'lucide-react';
import type { Order, Store } from '../types';
import { formatEGP } from '../utils/orderCalculations';
import { tafqeetEGP } from '../utils/tafqeet';
import { MULTI_OPTION_SEPARATOR } from '../utils/productOptions';
import { collectSheets, printAgent, printDocument } from '../lib/printAgent';

export interface CustomerPOSReceiptProps {
  order: Order;
  stores?: Store[];
  selectedStoreId?: string;
  onClose?: () => void;
  showTabs?: boolean;
  /** Merchant views: also offer the kitchen ticket (no prices, no customer details). */
  kitchenTicket?: boolean;
  /** The ticket printed before: say so, so the kitchen does not cook it twice. */
  reprint?: boolean;
}

type PrintTarget = 'both' | 'customer' | 'kitchen';
export const CUSTOMER_PAPER_ID = 'sangoub-pos-thermal-paper';
export const KITCHEN_PAPER_ID = 'sangoub-pos-kitchen-ticket';

export function CustomerPOSReceipt({
  order: givenOrder,
  stores = [],
  selectedStoreId: initialStoreId,
  onClose,
  showTabs = true,
  kitchenTicket = false,
  reprint = false,
}: CustomerPOSReceiptProps) {
  // A store's view of an order carries the customer's bill apart from the
  // store's own figures: the receipt shows what the customer pays.
  const bill = givenOrder.customerBill;
  const order: Order = bill
    ? { ...givenOrder, deliveryFee: bill.deliveryFee, serviceFee: bill.serviceFee, discount: bill.discount,
        tip: bill.tip, total: bill.total, couponCode: bill.couponCode ?? givenOrder.couponCode }
    : givenOrder;
  const [view, setView] = useState<'customer' | 'kitchen'>('customer');
  // Extract distinct store IDs from order items
  const storeIdsInOrder = Array.from(
    new Set(order.items.map((item) => item.product.storeId || '27d12743-8106-4ef0-ba3c-84abefdb75d6'))
  );

  const [activeStoreId, setActiveStoreId] = useState<string>(
    initialStoreId || (storeIdsInOrder.length > 1 ? 'all' : storeIdsInOrder[0] || '27d12743-8106-4ef0-ba3c-84abefdb75d6')
  );

  const [copiedLink, setCopiedLink] = useState(false);

  // Active Store Object with resilient fallback
  const fallbackStore = {
    id: activeStoreId || 'sangoub-main',
    name: (order.items?.[0]?.product as any)?.storeName || 'متجر سنجوب المعتمد',
    category: 'تسوق عام',
    imageUrl: '/brand/sangoub-market-logo.jpg',
    locationInDistrict: 'المنصة الرئيسية - سنجوب',
    isActive: true,
  } as unknown as Store;

  const currentStore: Store =
    stores.find((s) => s.id === activeStoreId) ||
    stores.find((s) => s.id === storeIdsInOrder[0]) ||
    stores[0] ||
    fallbackStore;

  // Filter items based on active store tab
  const displayItems = activeStoreId === 'all'
    ? order.items
    : order.items.filter((item) => (item.product.storeId || '27d12743-8106-4ef0-ba3c-84abefdb75d6') === activeStoreId);

  // Calculations for current receipt view
  const itemsSubtotal = displayItems.reduce(
    (sum, item) => sum + (item.product.price + (item.extraPrice || 0)) * item.quantity,
    0
  );

  const isMultiStore = storeIdsInOrder.length > 1;
  const storeCount = storeIdsInOrder.length || 1;

  // Exact matching total: If order.total is present, receipt MUST strictly match
  const hasExactOrderTotal = typeof order.total === 'number' && order.total > 0;

  // Proportional or store-specific delivery fee matching order exactly
  const actualDeliveryFee = typeof order.deliveryFee === 'number'
    ? order.deliveryFee
    : hasExactOrderTotal
      ? Math.max(0, order.total - itemsSubtotal)
      : 15;

  // Orders saved since the store shares are kept carry each store's own figures;
  // older ones fall back to an even split.
  const savedShare = isMultiStore && activeStoreId !== 'all'
    ? order.storeSnapshots?.find((snap) => snap.id === activeStoreId)
    : undefined;

  const deliveryShare = savedShare
    ? Number(savedShare.deliveryFee) || 0
    : isMultiStore && activeStoreId !== 'all'
      ? Math.round(actualDeliveryFee / storeCount)
      : actualDeliveryFee;

  const discountShare = savedShare
    ? Number(savedShare.discount) || 0
    : isMultiStore && activeStoreId !== 'all'
      ? Math.round((order.discount || 0) / storeCount)
      : (order.discount || 0);

  const round2 = (value: number) => Math.round(value * 100) / 100;
  const orderSubtotal = Number(order.subtotal) || order.items.reduce(
    (sum, item) => sum + (item.product.price + (item.extraPrice || 0)) * item.quantity,
    0
  );
  const orderTip = Math.max(0, Number(order.tip) || 0);
  const orderAdditionalTax = Math.max(0, Number(order.additionalTax) || 0);
  // The service fee is not stored on its own; it is what the saved total holds beyond the other parts.
  const orderServiceFee = Number(order.serviceFee) > 0
    ? Number(order.serviceFee)
    : hasExactOrderTotal
      ? Math.max(0, round2(order.total - (orderSubtotal - (order.discount || 0) + actualDeliveryFee + orderTip + orderAdditionalTax)))
      : 0;
  const perStore = isMultiStore && activeStoreId !== 'all';
  const serviceShare = savedShare && typeof savedShare.serviceFee === 'number'
    ? savedShare.serviceFee
    : perStore ? round2(orderServiceFee / storeCount) : orderServiceFee;
  const tipShare = perStore ? 0 : orderTip;
  const offerSavings = round2(displayItems.reduce((sum, item) => {
    const before = Number(item.product.originalPrice) || 0;
    return before > item.product.price ? sum + (before - item.product.price) * item.quantity : sum;
  }, 0));

  // Exact matching total between tracking and receipt
  const receiptTotal = hasExactOrderTotal && (activeStoreId === 'all' || !isMultiStore)
    ? order.total
    : savedShare && typeof savedShare.serviceFee === 'number'
      ? Number(savedShare.total) || 0
      : Math.max(0, itemsSubtotal + deliveryShare + serviceShare + tipShare - discountShare + (perStore ? 0 : orderAdditionalTax));

  const rootRef = useRef<HTMLDivElement>(null);
  const [agentNote, setAgentNote] = useState('');
  const printTitle = `فاتورة سنجوب #${order.orderNumber || order.id}`;

  // Clean 1-page printing isolating the receipt completely from background DOM
  const handlePrint = (target: PrintTarget = 'customer') => {
    const ids = target === 'both'
      ? [KITCHEN_PAPER_ID, CUSTOMER_PAPER_ID]
      : [target === 'kitchen' ? KITCHEN_PAPER_ID : CUSTOMER_PAPER_ID];
    const root: ParentNode = rootRef.current ?? document;

    // Inside the Sangoub print agent each sheet goes to its own printer.
    const agent = printAgent();
    if (agent) {
      const jobs = ids.map((id) => ({ id, sheets: collectSheets(root, [id]) })).filter((job) => job.sheets.length);
      setAgentNote('جارٍ الطباعة…');
      void Promise.all(jobs.map((job) => agent.print({
        html: printDocument(printTitle, job.sheets),
        role: job.id === KITCHEN_PAPER_ID ? 'kitchen' : 'customer',
        title: printTitle,
      }))).then((results) => {
        const failed = results.find((result) => !result.ok);
        setAgentNote(failed ? (failed.error || 'تعذرت الطباعة.') : 'اتبعت للطابعة.');
      }).catch(() => setAgentNote('تعذرت الطباعة.'));
      return;
    }

    const sheets = collectSheets(root, ids);
    if (!sheets.length) {
      window.print();
      return;
    }

    try {
      let iframe = document.getElementById('sangoub-pos-print-frame') as HTMLIFrameElement;
      if (!iframe) {
        iframe = document.createElement('iframe');
        iframe.id = 'sangoub-pos-print-frame';
        iframe.style.position = 'fixed';
        iframe.style.top = '-9999px';
        iframe.style.left = '-9999px';
        iframe.style.width = '80mm';
        iframe.style.height = '100%';
        iframe.style.border = 'none';
        document.body.appendChild(iframe);
      }

      const frameDoc = iframe.contentWindow?.document;
      if (frameDoc) {
        frameDoc.open();
        frameDoc.write(printDocument(printTitle, sheets));
        frameDoc.close();
        const links = Array.from(frameDoc.querySelectorAll('link[rel="stylesheet"]')) as HTMLLinkElement[];
        const loaded = links.map((link) => new Promise<void>((done) => {
          if (link.sheet) return done();
          link.addEventListener('load', () => done(), { once: true });
          link.addEventListener('error', () => done(), { once: true });
        }));
        const timeout = new Promise<void>((done) => setTimeout(done, 1500));
        Promise.race([Promise.all(loaded), timeout])
          .then(() => frameDoc.fonts?.ready)
          .then(() => {
            // Each sheet gets a page exactly as long as it is, so the printer
            // does not feed a full A4 length of blank paper after it.
            const pxToMm = 25.4 / 96;
            const rules = Array.from(frameDoc.querySelectorAll<HTMLElement>('.print-sheet'))
              .map((sheet, index) => {
                const height = Math.ceil(sheet.getBoundingClientRect().height * pxToMm) + 2;
                sheet.style.page = `sheet${index}`;
                return `@page sheet${index} { size: 80mm ${Math.max(height, 40)}mm; margin: 0; }`;
              })
              .join('\n');
            const pageSizes = frameDoc.createElement('style');
            pageSizes.textContent = rules;
            frameDoc.head.appendChild(pageSizes);
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          });
        return;
      }
    } catch {
      // Fallback to direct print
    }
    window.print();
  };

  const clean = (value?: string | null) => {
    const v = String(value ?? '').trim();
    return v && !/غير محدد|undefined|null/.test(v) ? v : '';
  };
  const num = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value || 0);

  const snapshot = activeStoreId !== 'all'
    ? order.storeSnapshots?.find((snap) => snap.id === activeStoreId) || (!isMultiStore ? order.storeSnapshots?.[0] : undefined)
    : undefined;
  const taxTotal = activeStoreId === 'all' ? Number(order.taxTotal || 0) : Number(snapshot?.taxTotal || 0);
  const additionalTax = activeStoreId === 'all' ? Number(order.additionalTax || 0) : Number(snapshot?.additionalTax || 0);
  const taxRate = Number(snapshot?.taxRate ?? currentStore?.taxRate ?? 0);
  const taxNumber = clean(snapshot?.taxRegistrationNumber || currentStore?.taxRegistrationNumber);
  const storeLogo = snapshot?.logoUrl || currentStore?.imageUrl;
  const storeName = snapshot?.name || currentStore?.name || 'متجر';

  const createdAt = new Date(order.createdAt || Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateText = `${pad(createdAt.getDate())}/${pad(createdAt.getMonth() + 1)}/${createdAt.getFullYear()}`;
  const hours = createdAt.getHours();
  const timeText = `${pad(hours % 12 || 12)}:${pad(createdAt.getMinutes())} ${hours < 12 ? 'ص' : 'م'}`;

  const paymentLabel = order.paymentMethod === 'cash'
    ? 'نقدًا عند الاستلام'
    : (order.paymentMethod === 'card' || order.paymentMethod === 'geidea')
      ? 'بطاقة بنكية'
      : order.paymentMethod === 'vodafone_cash'
        ? 'محفظة إلكترونية'
        : order.paymentMethod === 'instapay'
          ? 'تحويل إنستاباي'
          : 'دفع إلكتروني';
  const paymentState = order.paymentStatus === 'paid'
    ? { text: 'مدفوع', tone: 'text-emerald-800 bg-emerald-50 border-emerald-200' }
    : order.paymentMethod === 'cash'
      ? { text: 'يُدفع عند الاستلام', tone: 'text-amber-900 bg-amber-50 border-amber-200' }
      : order.receiptUrl
        ? { text: 'إيصال التحويل قيد المراجعة', tone: 'text-sky-900 bg-sky-50 border-sky-200' }
        : { text: 'بانتظار التحويل', tone: 'text-rose-800 bg-rose-50 border-rose-200' };

  const isGovMinistry = Boolean(clean(order.ministry) || clean(order.roomNumber));
  const addressMain = clean(order.deliveryAddress) || clean(order.address) || clean(order.ministry);
  const addressDetails = (isGovMinistry
    ? [clean(order.floorNumber) && `الدور ${clean(order.floorNumber)}`, clean(order.roomNumber) && `مكتب ${clean(order.roomNumber)}`]
    : [clean(order.buildingNumber) && `عمارة ${clean(order.buildingNumber)}`, clean(order.floorNumber) && `الدور ${clean(order.floorNumber)}`, clean((order as any).apartmentNumber) && `شقة ${clean((order as any).apartmentNumber)}`]
  ).filter(Boolean).join('، ');
  const invoiceNumber = order.orderNumber || order.id.slice(-6).toUpperCase();
  const kitchenPieces = displayItems.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const scheduledAt = order.scheduledDeliveryTime ? new Date(order.scheduledDeliveryTime) : null;
  const scheduledText = scheduledAt && !Number.isNaN(scheduledAt.getTime())
    ? <><bdi dir="ltr">{`${pad(scheduledAt.getDate())}/${pad(scheduledAt.getMonth() + 1)}`}</bdi> <bdi>{`${pad(scheduledAt.getHours() % 12 || 12)}:${pad(scheduledAt.getMinutes())} ${scheduledAt.getHours() < 12 ? 'ص' : 'م'}`}</bdi></>
    : clean(order.scheduledDeliveryTime);

  const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-slate-500 shrink-0">{label}</span>
      <span className="text-slate-900 font-semibold text-left min-w-0">{children}</span>
    </div>
  );

  return (
    <div ref={rootRef} className="pos-receipt-wrapper flex flex-col items-center justify-center p-2 sm:p-4 animate-in fade-in duration-200" dir="rtl">
      {/* 1. Header Toolbar (Hidden on Print - Only POS Print and Close) */}
      <div className="no-print w-full max-w-[360px] flex items-center justify-between gap-2 mb-3 bg-white p-2.5 rounded-2xl border border-slate-200/90 shadow-2xs">
        {kitchenTicket ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {([['kitchen', 'اطبع البون'], ['customer', 'اطبع الفاتورة']] as const).map(([target, label]) => (
              <button
                key={target}
                type="button"
                onClick={() => { setView(target); handlePrint(target); }}
                className="px-3 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95"
              >
                <Printer size={14} />
                <span>{label}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => handlePrint('both')}
              title="بون المطبخ ثم فاتورة العميل في ورقتين"
              className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer active:scale-95"
            >
              الاتنين
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => handlePrint('customer')}
            className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-xl text-xs font-black transition flex items-center gap-2 shadow-xs cursor-pointer active:scale-95"
          >
            <Printer size={15} />
            <span>طباعة الفاتورة</span>
          </button>
        )}

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1.5 text-slate-500 hover:text-slate-800 text-xs font-bold rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            إغلاق
          </button>
        )}
      </div>

      {agentNote && (
        <p role="status" className="no-print w-full max-w-[360px] mb-2 text-center text-xs font-bold text-slate-600">{agentNote}</p>
      )}

      {kitchenTicket && (
        <div className="no-print w-full max-w-[360px] grid grid-cols-2 gap-1 p-1 mb-3 bg-slate-100 rounded-xl" role="tablist">
          {([['customer', 'فاتورة العميل'], ['kitchen', 'بون المطبخ']] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              onClick={() => setView(key)}
              className={`h-8 rounded-lg text-xs font-bold transition cursor-pointer ${view === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* 2. Multi-Store Switcher Tabs (Hidden on Print) */}
      {showTabs && isMultiStore && (
        <div className="no-print w-full max-w-[360px] flex items-center gap-1.5 overflow-x-auto pb-2 mb-2 no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveStoreId('all')}
            className={`px-3 py-1 rounded-full text-xs font-bold transition shrink-0 cursor-pointer ${activeStoreId === 'all'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
          >
            كل المتاجر (مجمع)
          </button>
          {storeIdsInOrder.map((sid) => {
            const st = stores.find((s) => s.id === sid);
            const isCurrent = activeStoreId === sid;
            return (
              <button
                key={sid}
                type="button"
                onClick={() => setActiveStoreId(sid)}
                className={`px-3 py-1 rounded-full text-xs font-bold transition shrink-0 flex items-center gap-1.5 cursor-pointer ${isCurrent
                    ? 'bg-orange-600 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
              >
                {st?.imageUrl && (
                  <img src={st.imageUrl} alt="" className="w-4 h-4 rounded-full object-cover" />
                )}
                <span>{st?.name || 'متجر'}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 3. The 80mm thermal receipt */}
      <article
        id={CUSTOMER_PAPER_ID}
        dir="rtl"
        className={`${view === 'kitchen' ? 'hidden ' : ''}pos-receipt-paper w-full max-w-[80mm] min-w-[280px] bg-white text-slate-900 border border-slate-200 rounded-sm px-4 py-5 text-[11px] leading-relaxed select-text`}
        style={{ boxShadow: '0 4px 18px rgba(0,0,0,0.06)' }}
      >
        {/* Store */}
        <header className="text-center pb-3 border-b border-dashed border-slate-300">
          {activeStoreId === 'all' ? (
            <img src="/brand/sangoub-logo-256x256.png" alt="سنجوب" className="w-14 h-14 object-contain mx-auto mb-1.5" />
          ) : storeLogo ? (
            <img src={storeLogo} alt={storeName} className="w-14 h-14 rounded-full object-cover border border-slate-200 mx-auto mb-1.5" />
          ) : (
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center mx-auto mb-1.5">
              <StoreIcon size={22} />
            </div>
          )}
          <h2 className="text-[15px] font-extrabold text-slate-900">
            {activeStoreId === 'all' ? 'سنجوب لتكنولوجيا التوصيل' : storeName}
          </h2>
          {activeStoreId === 'all' ? (
            <p className="text-[10px] text-slate-500 mt-0.5">فاتورة طلب من أكثر من متجر</p>
          ) : clean(currentStore?.locationInDistrict) && (
            <p className="text-[10px] text-slate-500 mt-0.5">{clean(currentStore?.locationInDistrict)}</p>
          )}
          {taxNumber && (
            <p className="text-[10px] text-slate-500 mt-0.5">
              الرقم الضريبي: <span dir="ltr" className="tabular-nums">{taxNumber}</span>
            </p>
          )}
        </header>

        {/* Order details */}
        <section className="py-2.5 border-b border-dashed border-slate-300 space-y-1">
          <Row label="رقم الفاتورة"><span dir="ltr" className="tabular-nums">#{invoiceNumber}</span></Row>
          <Row label="التاريخ"><span className="tabular-nums"><bdi dir="ltr">{dateText}</bdi> · <bdi>{timeText}</bdi></span></Row>
          {clean(order.profileName) && <Row label="العميل">{clean(order.profileName)}</Row>}
          {clean(order.phone) && <Row label="الهاتف"><span dir="ltr" className="tabular-nums">{clean(order.phone)}</span></Row>}
          <Row label="الدفع">{paymentLabel}</Row>
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <span className="text-slate-500">حالة الدفع</span>
            <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${paymentState.tone}`}>{paymentState.text}</span>
          </div>
        </section>

        {/* Delivery address */}
        {(addressMain || addressDetails) && (
          <section className="py-2.5 border-b border-dashed border-slate-300 flex items-start gap-1.5">
            <MapPin size={12} className="text-orange-600 shrink-0 mt-1" />
            <div className="min-w-0">
              {addressMain && <p className="font-semibold text-slate-900">{addressMain}</p>}
              {addressDetails && <p className="text-slate-500 text-[10px]">{addressDetails}</p>}
            </div>
          </section>
        )}

        {/* Items */}
        <section className="py-2.5 border-b border-dashed border-slate-300">
          <div className="grid grid-cols-[1fr_1.75rem_2.75rem_3.25rem] gap-x-1.5 text-[10px] font-bold text-slate-500 pb-1.5 border-b border-slate-200">
            <span>الصنف</span>
            <span className="text-center">الكمية</span>
            <span className="text-left">السعر</span>
            <span className="text-left">الإجمالي</span>
          </div>
          <div className="divide-y divide-dotted divide-slate-200">
            {displayItems.map((item, idx) => {
              const unitPrice = item.product.price + (item.extraPrice || 0);
              const lineTotal = unitPrice * item.quantity;
              const options = Object.entries(item.selectedOptions || {})
                .map(([group, value]) => [group, Array.isArray(value) ? value.join('، ') : String(value ?? '').split(MULTI_OPTION_SEPARATOR).join('، ')] as const)
                .filter(([, value]) => value.trim());
              const extra = Number(item.extraPrice) || 0;
              return (
                <div key={item.id || idx} className="grid grid-cols-[1fr_1.75rem_2.75rem_3.25rem] gap-x-1.5 py-1.5 items-start">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 leading-snug">{item.product.name}</p>
                    {options.length > 0 && (
                      <p className="text-[10px] text-slate-500 leading-snug">{options.map(([, value]) => value).join('، ')}</p>
                    )}
                    {extra > 0 && (
                      <p className="text-[10px] text-slate-500 leading-snug tabular-nums">
                        الصنف {num(item.product.price)} + إضافات {num(extra)}
                      </p>
                    )}
                    {clean(item.notes) && <p className="text-[10px] text-amber-700 leading-snug">ملاحظة: {clean(item.notes)}</p>}
                  </div>
                  <span className="text-center tabular-nums">{item.quantity}</span>
                  <span className="text-left tabular-nums text-slate-600">
                    {num(unitPrice)}
                    {Number(item.product.originalPrice) > item.product.price && (
                      <s className="block text-[9px] text-slate-400">{num(Number(item.product.originalPrice) + extra)}</s>
                    )}
                  </span>
                  <span className="text-left tabular-nums font-bold">{num(lineTotal)}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Totals */}
        <section className="py-2.5 space-y-1">
          <Row label="إجمالي الأصناف"><span className="tabular-nums">{formatEGP(itemsSubtotal)}</span></Row>
          <Row label="التوصيل"><span className="tabular-nums">{formatEGP(deliveryShare)}</span></Row>
          {serviceShare > 0 && (
            <Row label="رسوم الخدمة"><span className="tabular-nums">{formatEGP(serviceShare)}</span></Row>
          )}
          {tipShare > 0 && (
            <Row label="إكرامية الكابتن"><span className="tabular-nums">{formatEGP(tipShare)}</span></Row>
          )}
          {discountShare > 0 && (
            <div className="flex items-baseline justify-between gap-3 text-rose-700">
              <span>{clean(order.couponCode) ? <>خصم الكوبون <bdi dir="ltr" className="font-semibold">{clean(order.couponCode)}</bdi></> : 'الخصم'}</span>
              <span className="font-semibold tabular-nums"><bdi dir="ltr">-{num(discountShare)}</bdi> ج.م</span>
            </div>
          )}
          {taxTotal > 0 && (
            <Row label={`ضريبة القيمة المضافة${taxRate > 0 ? ` ${num(taxRate)}%` : ''}${additionalTax > 0 ? '' : ' (مشمولة)'}`}>
              <span className="tabular-nums">{formatEGP(taxTotal)}</span>
            </Row>
          )}
        </section>

        <div className="flex items-baseline justify-between gap-3 pt-2 border-t-2 border-slate-900">
          <span className="text-[12px] font-bold">الإجمالي المستحق</span>
          <strong className="text-[13px] font-extrabold tabular-nums">{formatEGP(receiptTotal)}</strong>
        </div>
        <p className="text-[10px] text-slate-500 mt-1">{tafqeetEGP(receiptTotal)}</p>
        {offerSavings > 0 && (
          <p className="mt-1.5 text-[11px] font-bold text-emerald-700">
            وفّرت من العروض <span className="tabular-nums">{formatEGP(offerSavings)}</span>
          </p>
        )}

        {/* Footer */}
        <footer className="mt-4 pt-3 border-t border-dashed border-slate-300 text-center">
          <div className="flex items-center justify-center gap-1.5">
            <img src="/brand/sangoub-logo-128x128.png" alt="" className="w-4 h-4 object-contain" />
            <span className="text-[11px] font-bold text-slate-800">سنجوب لتكنولوجيا التوصيل</span>
          </div>
          <p className="text-[10px] text-slate-500 mt-0.5">شكرًا لطلبك</p>
          <p className="text-[9px] text-slate-400 mt-1 tabular-nums" dir="ltr">{order.id.slice(0, 18).toUpperCase()}</p>
        </footer>
      </article>

      {/* 4. Kitchen ticket: what to prepare, nothing else */}
      {kitchenTicket && (
        <article
          id={KITCHEN_PAPER_ID}
          dir="rtl"
          className={`${view === 'kitchen' ? '' : 'hidden '}w-full max-w-[80mm] min-w-[280px] bg-white text-black border border-slate-200 rounded-sm px-4 py-5 text-[12px] leading-snug select-text`}
          style={{ boxShadow: '0 4px 18px rgba(0,0,0,0.06)' }}
        >
          <header className="text-center pb-3 border-b-2 border-slate-900">
            <p className="text-[15px] font-extrabold">بون المطبخ</p>
            {reprint && (
              <p className="my-1 inline-block px-2 py-0.5 border-[3px] border-black rounded text-[14px] font-black">نسخة تانية من نفس الطلب</p>
            )}
            <p className="text-[13px] font-bold">{activeStoreId === 'all' ? 'كل المتاجر' : storeName}</p>
            <p className="text-[28px] font-black tabular-nums leading-tight mt-1" dir="ltr">#{invoiceNumber.replace(/^SNG-/, '')}</p>
            <p className="text-[13px] font-bold mt-0.5 tabular-nums">
              <bdi dir="ltr">{dateText}</bdi> · <bdi>{timeText}</bdi>
            </p>
            {order.isScheduled && scheduledText && (
              <p className="mt-1.5 inline-block px-2 py-0.5 border-2 border-slate-900 rounded text-[12px] font-extrabold">
                طلب مجدول: {scheduledText}
              </p>
            )}
          </header>

          <section className="divide-y-2 divide-dashed divide-black">
            {displayItems.map((item, idx) => {
              const values = Object.values(item.selectedOptions || {})
                .flatMap((value) => (Array.isArray(value) ? value : String(value ?? '').split(MULTI_OPTION_SEPARATOR)))
                .map((value) => String(value).trim())
                .filter(Boolean);
              return (
                <div key={item.id || idx} className="py-2.5 flex items-start gap-2.5">
                  <span className="shrink-0 min-w-10 h-10 px-1 rounded-md border-[3px] border-black flex items-center justify-center text-[20px] font-black tabular-nums" dir="ltr">
                    {item.quantity}×
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="text-[17px] font-black leading-snug">{item.product.name}</p>
                    {values.map((value) => (
                      <p key={value} className="text-[14px] font-bold mt-0.5">- {value}</p>
                    ))}
                    {clean(item.notes) && (
                      <p className="mt-1 px-1.5 py-0.5 border-2 border-black rounded text-[14px] font-extrabold">ملاحظة: {clean(item.notes)}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </section>

          {clean(order.notes) && (
            <section className="mt-2 p-2 border-[3px] border-black rounded">
              <p className="text-[13px] font-extrabold">ملاحظات الطلب</p>
              <p className="text-[15px] font-extrabold mt-0.5">{clean(order.notes)}</p>
            </section>
          )}

          <footer className="mt-3 pt-2 border-t-2 border-black">
            <div className="flex items-center justify-between text-[14px] font-extrabold">
              <span>عدد الأصناف</span>
              <span className="tabular-nums">{displayItems.length}</span>
            </div>
            <div className="flex items-center justify-between text-[14px] font-extrabold">
              <span>عدد القطع</span>
              <span className="tabular-nums text-[17px]">{kitchenPieces}</span>
            </div>
            <p className="mt-2 text-center text-[12px] font-bold">- - - نهاية البون - - -</p>
          </footer>
        </article>
      )}

      {/* Global Print Styles for POS 80mm and PDF Export (Strictly 1 Page) */}
      <style data-screen-print>{`
        @media print {
          @page {
            size: 80mm auto;
            margin: 0;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            height: 100% !important;
            max-height: 100% !important;
            overflow: hidden !important;
          }
          body * {
            visibility: hidden !important;
          }
          #sangoub-pos-thermal-paper,
          #sangoub-pos-thermal-paper * {
            visibility: visible !important;
          }
          #sangoub-pos-thermal-paper {
            position: fixed !important;
            left: 0 !important;
            right: 0 !important;
            top: 0 !important;
            width: 78mm !important;
            max-width: 78mm !important;
            min-width: 78mm !important;
            margin: 0 auto !important;
            padding: 3mm 2mm !important;
            border: none !important;
            box-shadow: none !important;
            page-break-inside: avoid !important;
            page-break-after: avoid !important;
            page-break-before: avoid !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}
