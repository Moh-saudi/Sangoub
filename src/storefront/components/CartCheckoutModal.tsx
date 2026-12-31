import { responsiveImage } from '../../lib/responsiveImage';
import { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Minus,
  Plus,
  Trash2,
  Clock,
  Banknote,
  MapPin,
  User,
  Phone,
  ShoppingBag,
  ArrowRight,
  ShieldCheck,
  MessageSquare,
  Smartphone,
  CreditCard,
  Zap,
  Info,
  Pencil,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { apiUrl } from '../../lib/apiUrl';
import { usableDeliveryAddress } from '../../services/deliveryAddress';
import { formatEGP, applyCouponDiscount } from '../../utils/orderCalculations';
import { isCashPaymentAllowed, CASH_PAYMENT_LIMIT_MESSAGE } from '../../utils/paymentPolicy';
import { matchStoreId, getStoreLogo } from '../../utils/storeAssets';
import { authenticatedApi } from '../../lib/authenticatedApi';
import { supabase } from '../../lib/supabase';
import { getSavedCards, saveBankCard, type SavedBankCard } from '../../lib/savedCards';
import { openGeideaPayment, createGeideaPaymentSession, fetchGeideaOrderDetails } from '../../shop/geideaCheckout';
import type { TrackableOrder } from './OrderTrackingModal';


interface ServerQuote {
  hash: string;
  deliveryFee: number;
  serviceFee: number;
  discount: number;
  total: number;
  zoneName?: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onRequestRegister: () => void;
  onOpenAreaModal: () => void;
  onOrderPlaced?: (order: TrackableOrder) => void;
  voltLine?: React.ReactNode;
}

export function CartCheckoutModal({
  isOpen,
  onClose,
  onRequestRegister,
  onOpenAreaModal,
  onOrderPlaced,
  voltLine,
}: Props) {
  const {
    cartItems,
    updateQuantity,
    removeFromCart,
    clearCart,
    subtotal,
    deliveryFee: cartDeliveryFee,
    serviceFee: cartServiceFee,
    discount: cartDiscount,
    total: cartTotal,
    appliedCoupon,
    applyCoupon,
    stores,
    user,
    setUser,
    serviceArea,
    refreshNotifications,
    showToast,
  } = useStore();

  const [fullName, setFullName] = useState(
    user?.fullName && user.fullName !== 'زائر بدون تسجيل' ? user.fullName : ''
  );
  const [phone, setPhone] = useState(user?.phone || '');
  const [hasWhatsApp, setHasWhatsApp] = useState(true);
  const [customWhatsApp, setCustomWhatsApp] = useState('');
  const [activeFeeHint, setActiveFeeHint] = useState<'delivery' | 'service' | null>(null);

  // Sanitize Egyptian Phone Number: only digits, convert Arabic numbers ٠-٩ to 0-9, max 11 digits
  const sanitizePhone = (val: string) => {
    const arabicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    let converted = val;
    arabicDigits.forEach((d, idx) => {
      converted = converted.replaceAll(d, String(idx));
    });
    return converted.replace(/\D/g, '').slice(0, 11);
  };

  // User Authentication Requirement
  const isLoggedIn = Boolean(
    user && user.id && user.fullName && user.fullName !== 'زائر بدون تسجيل'
  );
  const effectivePhone = user?.phone || (phone && /^01[0125][0-9]{8}$/.test(phone) ? phone : '');
  const isUserAuthenticated = Boolean(isLoggedIn && effectivePhone);

  // Saved Bank Cards State (Geidea & Tokenization)
  const [savedCards, setSavedCards] = useState<SavedBankCard[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string>('new');
  const [saveCardForFuture, setSaveCardForFuture] = useState(true);

  useEffect(() => {
    if (isOpen && user?.id && !user.isGuest) {
      void getSavedCards(user.id).then((cards) => {
        setSavedCards(cards);
        const def = cards.find((c) => c.isDefault);
        if (def) setSelectedCardId(def.id);
        else if (cards.length > 0 && cards[0]) setSelectedCardId(cards[0].id);
        else setSelectedCardId('new');
      });
    }
  }, [isOpen, user?.id, user?.isGuest]);

  // Sync state whenever authenticated user profile changes
  useEffect(() => {
    if (user && user.fullName && user.fullName !== 'زائر بدون تسجيل') {
      setFullName(user.fullName);
      if (user.phone) setPhone(user.phone);
    }
  }, [user]);

  // Restore guest profile / last phone from localStorage
  useEffect(() => {
    if (!phone) {
      try {
        const lastPhone = localStorage.getItem('sangoub_last_phone');
        if (lastPhone && /^01[0125][0-9]{8}$/.test(lastPhone)) {
          setPhone(lastPhone);
        }
      } catch {}
    }
    if (!user || user.fullName === 'زائر بدون تسجيل' || !user.phone) {
      try {
        const saved = localStorage.getItem('sangoub_guest_profile');
        if (saved) {
          const p = JSON.parse(saved);
          if (p.fullName && !fullName) setFullName(p.fullName);
          if (p.phone && !phone) setPhone(p.phone);
          if (typeof p.hasWhatsApp === 'boolean') setHasWhatsApp(p.hasWhatsApp);
          if (p.customWhatsApp) setCustomWhatsApp(p.customWhatsApp);
        }
      } catch (e) {
        console.warn('Failed to parse sangoub_guest_profile', e);
      }
    }
  }, [user]);

  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<'cash' | 'vodafone_cash' | 'instapay' | 'card'>('cash');
  const [transferInfo, setTransferInfo] = useState<{ instapayHandle: string | null; instapayLink: string | null; walletPhone: string | null; accountName: string | null } | null>(null);
  const [transferLoading, setTransferLoading] = useState(false);
  const [copiedField, setCopiedField] = useState<'wallet' | 'instapay' | null>(null);
  const loadedTransferRef = useRef(false);
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);

  const walletEnabled = !transferLoading && Boolean(transferInfo?.walletPhone);
  const instapayEnabled =
    !transferLoading && Boolean(transferInfo?.instapayHandle || transferInfo?.instapayLink);

  useEffect(() => {
    if (!isOpen) {
      loadedTransferRef.current = false;
      return;
    }
    if (loadedTransferRef.current) return;
    let active = true;
    loadedTransferRef.current = true;
    setTransferLoading(true);
    setTransferInfo(null);
    fetch(`${apiUrl('/api/app-content')}?view=checkout`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const t = data?.transfer;
        if (t && typeof t === 'object') {
          setTransferInfo({
            instapayHandle: typeof t.instapayHandle === 'string' ? t.instapayHandle : null,
            instapayLink: typeof t.instapayLink === 'string' ? t.instapayLink : null,
            walletPhone: typeof t.walletPhone === 'string' ? t.walletPhone : null,
            accountName: typeof t.accountName === 'string' ? t.accountName : null,
          });
        } else {
          setTransferInfo({ instapayHandle: null, instapayLink: null, walletPhone: null, accountName: null });
        }
      })
      .catch(() => {
        if (!active) return;
        loadedTransferRef.current = false;
        setTransferInfo({ instapayHandle: null, instapayLink: null, walletPhone: null, accountName: null });
      })
      .finally(() => {
        if (active) setTransferLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (
      (selectedPaymentMethod === 'vodafone_cash' && !walletEnabled) ||
      (selectedPaymentMethod === 'instapay' && !instapayEnabled)
    ) {
      setSelectedPaymentMethod('cash');
    }
  }, [selectedPaymentMethod, walletEnabled, instapayEnabled]);

  const copyTransferValue = async (value: string, field: 'wallet' | 'instapay') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      // Clipboard may be blocked in non-secure contexts.
    }
  };

  // User Profile Phone State
  const [profilePhoneInput, setProfilePhoneInput] = useState(user?.phone || '');
  const [isEditingProfilePhone, setIsEditingProfilePhone] = useState(false);
  const [isSavingProfilePhone, setIsSavingProfilePhone] = useState(false);

  // Sync profile phone when user changes
  useEffect(() => {
    if (user?.phone) {
      setPhone(user.phone);
      setProfilePhoneInput(user.phone);
    }
  }, [user?.phone]);

  const savePhoneToUserProfile = async (rawVal: string) => {
    const clean = sanitizePhone(rawVal);
    if (!/^01[0125][0-9]{8}$/.test(clean)) return;
    setIsSavingProfilePhone(true);
    try {
      try { localStorage.setItem('sangoub_last_phone', clean); } catch {}
      if (user?.id) {
        await supabase.from('profiles').upsert({
          id: user.id,
          phone: clean,
          full_name: user.fullName || undefined,
          email: user.email || undefined,
        });
        await supabase.auth.updateUser({ data: { phone: clean } });
        setUser({ ...user, phone: clean });
      }
      setPhone(clean);
      setIsEditingProfilePhone(false);
    } catch (e) {
      console.warn('Failed to save phone to user profile:', e);
    } finally {
      setIsSavingProfilePhone(false);
    }
  };

  const streetAddress = serviceArea.name.trim();
  const hasExistingAddress = serviceArea.id !== 'default_map' && usableDeliveryAddress(streetAddress);
  const addressDetails = serviceArea.details?.trim();
  const additionalDetails = addressDetails && !streetAddress.includes(addressDetails) ? addressDetails : '';
  const legacyAddress = hasExistingAddress && !serviceArea.title && !addressDetails && streetAddress === user?.ministry?.trim();
  const floorNumber = (legacyAddress ? user?.floorNumber?.trim() : '') || '';
  const unitNumber = (legacyAddress ? user?.roomNumber?.trim() : '') || '';
  const coordinates = serviceArea.latitude != null && serviceArea.longitude != null
    ? { latitude: serviceArea.latitude, longitude: serviceArea.longitude }
    : undefined;

  // Coupon state
  const [couponCode, setCouponCode] = useState('');
  const [couponMessage, setCouponMessage] = useState<{ text: string; error: boolean } | null>(null);

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  // The server's price for this cart and address; replaces the estimate once known.
  const [serverQuote, setServerQuote] = useState<ServerQuote | null>(null);
  const quoteKey = JSON.stringify([
    cartItems.map((item) => [item.product.id, item.quantity, item.selectedOptions || {}]),
    coordinates?.latitude, coordinates?.longitude, selectedPaymentMethod, appliedCoupon?.code || '',
  ]);
  useEffect(() => setServerQuote(null), [quoteKey]);
  const deliveryFee = serverQuote?.deliveryFee ?? cartDeliveryFee;
  const serviceFee = serverQuote?.serviceFee ?? cartServiceFee;
  const discount = serverQuote?.discount ?? cartDiscount;
  const total = serverQuote?.total ?? cartTotal;

  // Identify the store of the current cart
  const currentStoreId = cartItems[0]?.product?.storeId || 'a0000000-0000-0000-0000-000000000001';
  const currentStore = useMemo(() => {
    const found = stores.find(
      (s) => matchStoreId(s.id, currentStoreId) || s.id === currentStoreId || (s as any).slug === currentStoreId
    );
    const name = found?.name || (currentStoreId.includes('falafel') || currentStoreId.includes('27d12743')
      ? 'فول وفلافل العاصمة'
      : currentStoreId.includes('pharmacy') || currentStoreId.includes('b1111111')
      ? 'صيدلية العاصمة المركزية - 24/7'
      : currentStoreId.includes('cafe') || currentStoreId.includes('55508f0e')
      ? 'كافيه العاصمة'
      : 'سنجوب ماركت');

    return {
      id: currentStoreId,
      name,
      logo: found ? getStoreLogo(found) : '/brand/sangoub-market-logo.jpg',
      deliveryTime: found?.deliveryTime || '15-25 دقيقة',
    };
  }, [currentStoreId, stores]);

  if (!isOpen) return null;

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;
    setIsApplyingCoupon(true);
    try {
      const res = await applyCoupon(couponCode.trim());
      setCouponMessage({
        text: res.message,
        error: !res.success,
      });
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!isLoggedIn) {
      setError('يرجى تسجيل الدخول أو إنشاء حساب جديد أولاً لإتمام وتأكيد طلبك.');
      onRequestRegister();
      return;
    }

    if (!effectivePhone) {
      setError('يرجى إدخال رقم هاتف صحيح (11 رقم يبدأ بـ 01) لتأكيد الطلب والتواصل مع المندوب.');
      document.querySelector<HTMLInputElement>('input[type="tel"]')?.focus();
      return;
    }

    if (user && user.id && !user.phone && effectivePhone) {
      void supabase.from('profiles').update({ phone: effectivePhone }).eq('id', user.id);
      setUser({ ...user, phone: effectivePhone });
    }

    if (!cartItems.length) {
      setError('السلة فارغة. يرجى اختيار الأصناف أولاً.');
      return;
    }

    const cleanName = (user?.fullName || fullName || 'عميل سنجوب').trim();
    const cleanPhone = sanitizePhone(effectivePhone || user?.phone || phone || '');
    const cleanAddress = [streetAddress, additionalDetails].filter(Boolean).join(' • ');

    if (!cleanName || cleanName.length < 2) {
      setError('يرجى التأكد من اسم الحساب.');
      return;
    }

    if (!cleanPhone || cleanPhone.length !== 11 || !cleanPhone.startsWith('01')) {
      setError('يرجى إدخال رقم هاتف مصري صحيح (11 رقماً يبدأ بـ 01) لتسجيله في حسابك.');
      setIsEditingProfilePhone(true);
      return;
    }

    if (!hasExistingAddress) {
      onOpenAreaModal();
      return;
    }

    setIsSubmitting(true);

    try {
      const fullNotes = [
        hasWhatsApp ? 'واتساب متاح على الرقم' : '',
        customWhatsApp.trim() ? `واتساب بديل: ${sanitizePhone(customWhatsApp)}` : '',
      ].filter(Boolean).join(' • ');

      const attemptKey = 'sangoub-mobile-checkout-attempt';
      let requestId = '';
      try { requestId = sessionStorage.getItem(attemptKey) || ''; } catch {}
      if (!/^ord-[a-f0-9-]{36}$/.test(requestId)) {
        requestId = `ord-${window.crypto.randomUUID()}`;
        try { sessionStorage.setItem(attemptKey, requestId); } catch {}
      }

      const destination = [cleanAddress, floorNumber && 'الدور ' + floorNumber, unitNumber && 'وحدة ' + unitNumber].filter(Boolean).join(' • ');
      const payload = {
        id: requestId,
        profileName: cleanName,
        phone: cleanPhone,
        ministry: cleanAddress,
        ...(coordinates ? { coordinates } : {}),
        floorNumber: floorNumber || 'غير محدد',
        roomNumber: unitNumber || 'غير محدد',
        notes: fullNotes,
        paymentMethod: selectedPaymentMethod,
        tip: 0,
        ...(appliedCoupon?.code ? { couponCode: appliedCoupon.code } : {}),
        items: cartItems.map((item) => ({
          product: { id: item.product.id },
          quantity: item.quantity,
          selectedOptions: item.selectedOptions || {},
          notes: item.notes || '',
        })),
      };

      // Prices, delivery and the saved order all come from the server, which
      // prices delivery by the customer's zone. The browser never writes orders.
      const quote = await authenticatedApi('/api/orders', { ...payload, action: 'quote' }) as any;
      if (!quote?.quote || typeof quote.quoteHash !== 'string') {
        throw new Error('تعذر حساب إجمالي الطلب الآن. حاول مرة أخرى بعد لحظات.');
      }
      const quoted: ServerQuote = {
        hash: quote.quoteHash,
        deliveryFee: Number(quote.quote.deliveryFee) || 0,
        serviceFee: Number(quote.quote.serviceFee) || 0,
        discount: Number(quote.quote.discount) || 0,
        total: Number(quote.quote.total) || 0,
        zoneName: typeof quote.quote.deliveryZone?.name === 'string' ? quote.quote.deliveryZone.name : undefined,
      };
      if (Math.abs(quoted.total - total) >= 0.01 && serverQuote?.hash !== quoted.hash) {
        // Show the customer the server's price before charging it.
        setServerQuote(quoted);
        setError(quoted.zoneName
          ? `تم تحديث رسوم التوصيل حسب منطقتك (${quoted.zoneName}). راجع الإجمالي ثم اضغط تأكيد الطلب.`
          : 'تم تحديث الإجمالي من الخادم. راجعه ثم اضغط تأكيد الطلب.');
        setIsSubmitting(false);
        return;
      }
      setServerQuote(quoted);
      const created = await authenticatedApi('/api/orders', { ...payload, quoteHash: quoted.hash }) as any;
      const saved: any = created?.order?.id ? created.order : null;

      if (!saved?.id) throw new Error('تعذر إتمام حفظ الطلب. يرجى المحاولة ثانية.');

      const currentTime = new Date(saved.createdAt || Date.now()).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
      const trackable: TrackableOrder = {
        orderId: saved.id,
        orderStatus: saved.orderStatus || 'received',
        itemsCount: (saved.items || []).reduce((count: number, item: any) => count + Number(item.quantity || 0), 0),
        subtotal: Number(saved.subtotal) || 0,
        deliveryFee: Number(saved.deliveryFee) || 0,
        discount: Number(saved.discount) || 0,
        total: Number(saved.total) || 0,
        destination,
        time: currentTime,
        paymentMethod: selectedPaymentMethod,
        notes: fullNotes || undefined,
        createdAt: saved.createdAt,
        items: (saved.items || []).map((item: any) => {
          const product = item.product || {};
          const store = stores.find((candidate) => matchStoreId(candidate.id, product.storeId) || candidate.id === product.storeId);
          return {
            name: product.name || 'صنف',
            quantity: Number(item.quantity) || 1,
            price: (Number(product.price) || 0) + (Number(item.extraPrice) || 0),
            imageUrl: product.imageUrl,
            storeId: product.storeId,
            storeName: store?.name || currentStore.name,
          };
        }),
      };

      // Synchronize phone to user profile in database
      if (user?.id && (!user.phone || user.phone !== cleanPhone)) {
        try {
          await supabase.from('profiles').upsert({
            id: user.id,
            phone: cleanPhone,
            full_name: user.fullName || cleanName,
            email: user.email || undefined,
          });
          await supabase.auth.updateUser({ data: { phone: cleanPhone } });
          setUser({ ...user, phone: cleanPhone });
        } catch (e) {
          console.warn('Could not sync phone during checkout submit:', e);
        }
      }

      const finalizeAndConfirmOrder = (orderToFinalize: TrackableOrder, isCardPaid = false) => {
        try {
          if (isCardPaid) {
            orderToFinalize.paymentStatus = 'paid';
            orderToFinalize.paymentMethod = 'card';
          }

          localStorage.setItem(
            'sangoub_guest_profile',
            JSON.stringify({
              fullName: cleanName,
              phone: cleanPhone,
              hasWhatsApp,
              customWhatsApp,
            })
          );
          localStorage.setItem('sangoub_last_order', JSON.stringify(orderToFinalize));
          sessionStorage.removeItem(attemptKey);

          // 🔔 Register order confirmed notification for customer
          const notifOrderNum =
            orderToFinalize.orderNumber ||
            (orderToFinalize.orderId.includes('-')
              ? `SG-${orderToFinalize.orderId.replace(/^(ord-|order-)/i, '').slice(0, 6).toUpperCase()}`
              : `${orderToFinalize.orderId.slice(0, 8).toUpperCase()}`);
          const newNotification = {
            id: `notif-${Date.now()}`,
            title: isCardPaid
              ? 'تم سداد وتأكيد طلبك بنجاح! 💳'
              : 'تم استلام وتأكيد طلبك بنجاح! 🎉',
            body: `طلبك رقم (${notifOrderNum}) قيد التجهيز الآن لدى ${currentStore.name}. سنوافيك بكل خطوة فوراً.`,
            type: 'order',
            targetScreen: 'orders',
            targetId: orderToFinalize.orderId,
            is_read: false,
            created_at: new Date().toISOString(),
          };

          if (!user?.id) {
            const existingNotifs = JSON.parse(
              localStorage.getItem('sangoub_guest_notifications') || '[]'
            );
            existingNotifs.unshift(newNotification);
            localStorage.setItem(
              'sangoub_guest_notifications',
              JSON.stringify(existingNotifs.slice(0, 30))
            );
          } else if (isCardPaid) {
            void Promise.resolve(supabase
              .from('notifications')
              .insert({
                user_id: user.id,
                title: newNotification.title,
                body: newNotification.body,
                type: 'order',
                data: {
                  orderId: orderToFinalize.orderId,
                  orderNumber: notifOrderNum,
                  screen: 'orders',
                },
                is_read: false,
              })).catch(() => {});
          }

          void refreshNotifications();
          showToast(
            isCardPaid
              ? `تم الدفع وتأكيد طلبك بنجاح! (${notifOrderNum})`
              : `تم استلام طلبك بنجاح! (${notifOrderNum})`,
            'info'
          );

          if (
            (!user?.id || isCardPaid) &&
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification('سنجوب - تأكيد الطلب! 🎉', {
                body: `طلبك رقم ${notifOrderNum} قيد التجهيز لدى ${currentStore.name}.`,
                icon: '/favicon.ico',
              });
            } catch {}
          }
        } catch {}

        // Clear cart and navigate to tracking
        clearCart();
        if (onOrderPlaced) {
          onOrderPlaced(orderToFinalize);
        }
        onClose();
      };

      // Launch live Geidea payment gateway if bank card is selected
      if (selectedPaymentMethod === 'card') {
        try {
          setIsSubmitting(true);
          trackable.paymentMethod = 'card';

          const session = await createGeideaPaymentSession({
            orderId: saved.id,
            amount: saved.total,
            customerName: cleanName,
            customerPhone: cleanPhone,
            customerEmail: user?.email,
          });

          if (!session?.sessionId) {
            throw new Error('تعذر بدء جلسة الدفع بالبطاقة البنكية. يرجى المحاولة ثانية.');
          }

          // Open Geidea Checkout with strict callback handlers
          await openGeideaPayment(session.sessionId, {
            onSuccess: async (geideaResult: any) => {
              // 🔍 التحقق وتأكيد العملية عبر Geidea Fetch API (https://docs.geidea.net/docs/fetch-1)
              const geideaOrderId = geideaResult?.orderId || geideaResult?.order?.orderId;
              if (geideaOrderId) {
                try {
                  const details = await fetchGeideaOrderDetails(geideaOrderId);
                  if (details) {
                    trackable.geideaTransaction = {
                      orderId: details.orderId,
                      status: details.status,
                      detailedStatus: details.detailedStatus,
                      reference: details.merchantReferenceId,
                    };
                  }
                } catch {}
              }

              // Payment is confirmed only by the server (Geidea callback);
              // the browser never writes payment_status itself.

              trackable.paymentStatus = 'paid';
              trackable.paymentMethod = 'card';
              finalizeAndConfirmOrder(trackable, true);
            },
            onError: () => {
              setError('لم تكتمل عملية الدفع بالبطاقة. يرجى مراجعة بيانات البطاقة أو المحاولة ثانية.');
              setIsSubmitting(false);
            },
            onCancel: () => {
              setError('تم إلغاء عملية الدفع بالبطاقة. سلتك محفوظة ويمكنك إعادة المحاولة متى شئت.');
              setIsSubmitting(false);
            },
          });

          // STRICT GATING: Halt execution here so onOrderPlaced NEVER triggers prematurely
          return;
        } catch (payErr: any) {
          setError(
            payErr?.message ||
              'تعذر تشغيل بوابة الدفع بالبطاقات حالياً. يمكنك اختيار الدفع نقداً عند الاستلام.'
          );
          setIsSubmitting(false);
          return;
        }
      }

      // For cash, instapay, and wallets: finalize directly
      finalizeAndConfirmOrder(trackable, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الطلب. يرجى المحاولة ثانية.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[125] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      dir="rtl"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-review-title"
        className="bg-white rounded-t-3xl sm:rounded-3xl w-full max-w-2xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden border border-slate-200 animate-in fade-in slide-in-from-bottom duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Main Header */}
        <header className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between bg-gradient-to-r from-orange-50/50 via-white to-amber-50/40 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-orange-600 text-white flex items-center justify-center font-black shadow-md shadow-orange-500/20">
              <ShoppingBag size={20} />
            </div>
            <div>
              <h2 id="cart-review-title" className="text-lg sm:text-xl font-black text-slate-900">
                سلة المشتريات
              </h2>
              <p className="text-xs text-slate-500 font-medium">
                {cartItems.length > 0 ? `${cartItems.length} ${cartItems.length === 1 ? 'صنف' : 'أصناف'} • ${currentStore.name}` : voltLine ? 'خدمة توصيل سنجوب' : 'سنجوب'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="إغلاق السلة"
            className="w-10 h-10 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors"
          >
            <X size={20} />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 pb-36 sm:pb-24 overscroll-contain">
          {voltLine}
          {!cartItems.length ? (
            voltLine ? null : (
            <div className="py-12 text-center space-y-4">
              <div className="w-20 h-20 mx-auto rounded-3xl bg-orange-100 text-orange-600 flex items-center justify-center text-4xl shadow-inner">
                🛒
              </div>
              <h3 className="text-lg font-black text-slate-800">السلة فارغة حالياً</h3>
              <p className="text-sm text-slate-500 max-w-sm mx-auto">
                تصفح أصناف ومتاجر منصة سنجوب وأضف المنتجات لتصلك في أسرع وقت.
              </p>
              <button
                onClick={onClose}
                className="mt-2 px-6 py-2.5 bg-orange-600 hover:bg-orange-700 text-white rounded-xl font-bold text-sm shadow-md transition-colors"
              >
                تصفح المنتجات الآن
              </button>
            </div>)
          ) : (
            <>
              {/* 🏷️ STORE HEADER & ITEMS CARD */}
              <div className="border-2 border-orange-200/90 rounded-2xl overflow-hidden bg-white shadow-xs">
                {/* Store Card Header */}
                <div className="px-4 py-3.5 bg-gradient-to-r from-orange-50/60 to-amber-50/40 border-b border-orange-100 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src={currentStore.logo || '/brand/sangoub-market-logo.jpg'}
                      alt={currentStore.name}
                      className="w-8 h-8 rounded-lg object-contain bg-white border border-slate-200 shrink-0 p-0.5 shadow-2xs"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src =
                          '/brand/sangoub-market-logo.jpg';
                      }}
                    />
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 truncate">
                        {currentStore.name}
                      </h4>
                      <span className="text-[10px] text-slate-500">
                        {cartItems.length} {cartItems.length === 1 ? 'صنف' : 'أصناف'}
                      </span>
                    </div>
                  </div>

                  {/* Delivery ETA Badge */}
                  <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-orange-200 text-orange-900 text-[10px] font-bold shrink-0 shadow-2xs">
                    <Clock size={11} className="text-orange-600" />
                    <span>توصيل: {currentStore.deliveryTime}</span>
                  </div>
                </div>

                {/* Items List */}
                <ul className="divide-y divide-slate-100">
                  {cartItems.map((item) => (
                    <li
                      key={item.id}
                      className="p-3 sm:p-4 flex items-center justify-between gap-3 hover:bg-slate-50/50 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.product.imageUrl && (
                          <img
                            {...responsiveImage(item.product.imageUrl, '40px')}
                            alt={item.product.name}
                            className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 bg-white shadow-2xs"
                            onError={(e) => {
                              const target = e.currentTarget as HTMLImageElement;
                              target.srcset = '';
                              target.src = '/brand/sangoub-market-logo.jpg';
                            }}
                          />
                        )}
                        <div className="min-w-0 space-y-0.5">
                          <h5 className="text-xs font-bold text-slate-900 truncate">
                            {item.product.name}
                          </h5>
                          {item.selectedOptions && Object.keys(item.selectedOptions).length > 0 && (
                            <p className="text-[10px] text-slate-500 truncate">
                              {Object.entries(item.selectedOptions)
                                .map(([k, v]) => `${k}: ${v}`)
                                .join(' • ')}
                            </p>
                          )}
                          <p className="text-[11px] font-black text-orange-700">
                            {formatEGP(
                              (item.product.price + (item.extraPrice || 0)) * item.quantity
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Quantity Controls */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          aria-label={`تقليل كمية ${item.product.name}`}
                          className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                          onClick={() => updateQuantity(item.id, -1)}
                        >
                          <Minus size={12} />
                        </button>
                        <span className="w-5 text-center font-bold text-xs text-slate-900">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`زيادة كمية ${item.product.name}`}
                          disabled={item.quantity >= 50}
                          className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors disabled:opacity-40 cursor-pointer"
                          onClick={() => updateQuantity(item.id, 1)}
                        >
                          <Plus size={12} />
                        </button>
                        <button
                          type="button"
                          aria-label={`حذف ${item.product.name}`}
                          className="w-7 h-7 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors mr-0.5 cursor-pointer"
                          onClick={() => removeFromCart(item.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {/* 👤 AUTHENTICATION STATUS & MANDATORY REGISTRATION BANNER */}
              {!isLoggedIn ? (
                <div className="bg-gradient-to-r from-orange-50 to-amber-50 border-2 border-orange-300 rounded-2xl p-4 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-orange-600 text-white flex items-center justify-center font-bold text-lg shrink-0 shadow-xs">
                        <User size={20} />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-black text-slate-900">
                          تسجيل الدخول مطلوب لإتمام وتأكيد الطلب
                        </h4>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          سجّل دخولك أو أنشئ حسابك الآن لحفظ طلبك في بروفايلك ومتابعته بالخريطة.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onRequestRegister}
                      className="px-4 py-2 bg-orange-600 hover:bg-orange-700 active:scale-95 text-white rounded-xl text-xs font-black shrink-0 shadow-sm transition-all cursor-pointer"
                    >
                      دخول / إنشاء حساب ➔
                    </button>
                  </div>
                </div>
              ) : (!user?.phone && !phone) || isEditingProfilePhone ? (
                <div className="bg-amber-50/90 border border-amber-300 rounded-2xl p-3.5 space-y-2.5 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-amber-500 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs">
                        !
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-xs sm:text-sm font-black text-slate-900">{user?.fullName}</h4>
                          <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                            رقم هاتف الحساب مطلوب
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-900 mt-0.5">
                          سجّل رقم هاتفك في بيانات حسابك الشخصي للتواصل معك ومتابعة طلباتك:
                        </p>
                      </div>
                    </div>
                    {isEditingProfilePhone && user?.phone && (
                      <button
                        type="button"
                        onClick={() => setIsEditingProfilePhone(false)}
                        className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Phone size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-orange-600" />
                      <input
                        type="tel"
                        value={profilePhoneInput}
                        onChange={(e) => {
                          const val = sanitizePhone(e.target.value);
                          setProfilePhoneInput(val);
                          if (val.length === 11 && /^01[0125][0-9]{8}$/.test(val)) {
                            savePhoneToUserProfile(val);
                          }
                        }}
                        placeholder="01xxxxxxxxx (11 رقم)"
                        maxLength={11}
                        className="w-full pr-8 pl-3 py-2 bg-white border-2 border-orange-400 focus:border-orange-500 rounded-xl text-xs font-bold text-slate-900 focus:outline-none font-mono dir-ltr shadow-2xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!/^01[0125][0-9]{8}$/.test(profilePhoneInput) || isSavingProfilePhone}
                      onClick={() => savePhoneToUserProfile(profilePhoneInput)}
                      className="px-3.5 py-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold shrink-0 transition-all cursor-pointer shadow-xs"
                    >
                      {isSavingProfilePhone ? 'جارٍ الحفظ...' : 'حفظ بالبروفايل ✓'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-2.5 flex items-center justify-between gap-2.5 shadow-2xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs">
                      ✓
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 truncate">{user?.fullName}</h4>
                      <p className="text-[11px] text-slate-600 font-mono font-bold" dir="ltr">
                        {user?.phone || phone}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfilePhoneInput(user?.phone || phone || '');
                      setIsEditingProfilePhone(true);
                    }}
                    className="w-7 h-7 flex items-center justify-center text-slate-500 hover:text-orange-600 bg-white border border-slate-200 hover:border-orange-300 rounded-lg shrink-0 shadow-2xs transition-colors cursor-pointer"
                    title="تعديل الهاتف"
                    aria-label="تعديل الهاتف"
                  >
                    <Pencil size={13} />
                  </button>
                </div>
              )}

              <section aria-labelledby="cart-delivery-title" className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 id="cart-delivery-title" className="flex items-center gap-2 text-xs font-bold text-slate-900 sm:text-sm">
                    <MapPin size={16} className="shrink-0 text-orange-600" aria-hidden="true" />
                    عنوان التوصيل
                  </h3>
                  <button type="button" onClick={onOpenAreaModal}
                    className="min-h-11 shrink-0 rounded-lg px-2 text-xs font-bold text-orange-800 hover:bg-orange-50">
                    {hasExistingAddress ? 'تغيير العنوان' : 'حدد العنوان على الخريطة'}
                  </button>
                </div>
                {hasExistingAddress ? (
                  <div className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed">
                    {serviceArea.title && <p className="font-bold text-orange-800">{serviceArea.title}</p>}
                    <p className="break-words font-bold text-slate-900">{streetAddress}</p>
                    {additionalDetails && <p className="break-words text-slate-600">{additionalDetails}</p>}
                    {(floorNumber || unitNumber) && (
                      <p className="text-slate-600">
                        {[floorNumber && 'الدور ' + floorNumber, unitNumber && 'وحدة ' + unitNumber].filter(Boolean).join(' • ')}
                      </p>
                    )}
                  </div>
                ) : <p className="text-xs text-slate-600">اختار عنوان التوصيل عشان تكمّل الطلب.</p>}
              </section>

              {/* 💳 PAYMENT METHOD SELECTION SECTION */}
              <div className="border border-slate-200 rounded-2xl p-3 sm:p-3.5 bg-white shadow-2xs space-y-2.5">
                <div className="flex items-center gap-2 text-slate-900 font-bold text-xs sm:text-sm">
                  <CreditCard size={16} className="text-orange-600 shrink-0" />
                  <span>طريقة الدفع</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {/* 1. Cash on Delivery */}
                  <div
                    onClick={() => setSelectedPaymentMethod('cash')}
                    className={`p-2.5 rounded-xl border-2 transition-all cursor-pointer flex items-center justify-between ${
                      selectedPaymentMethod === 'cash'
                        ? 'border-orange-500 bg-orange-50/50 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        selectedPaymentMethod === 'cash' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        <Banknote size={18} />
                      </div>
                      <span className="text-xs font-bold text-slate-900">نقدًا عند الاستلام (كاش)</span>
                    </div>
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selectedPaymentMethod === 'cash' ? 'border-orange-600 bg-orange-600' : 'border-slate-300'
                    }`}>
                      {selectedPaymentMethod === 'cash' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                  </div>

                  {/* 2. Vodafone Cash */}
                  <div
                    role="radio"
                    aria-checked={selectedPaymentMethod === 'vodafone_cash'}
                    aria-disabled={!walletEnabled}
                    onClick={() => walletEnabled && setSelectedPaymentMethod('vodafone_cash')}
                    className={`p-2.5 rounded-xl border-2 transition-all flex items-center justify-between ${
                      !walletEnabled
                        ? 'opacity-45 cursor-not-allowed border-slate-200 bg-slate-50'
                        : selectedPaymentMethod === 'vodafone_cash'
                        ? 'cursor-pointer border-orange-500 bg-orange-50/50 shadow-xs'
                        : 'cursor-pointer border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                        <img
                          src="/payments/vodafone-cash.png"
                          alt="فودافون كاش"
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <span className="text-xs font-bold text-slate-900">فودافون كاش ومحافظ</span>
                    </div>
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selectedPaymentMethod === 'vodafone_cash' ? 'border-orange-600 bg-orange-600' : 'border-slate-300'
                    }`}>
                      {selectedPaymentMethod === 'vodafone_cash' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                  </div>

                  {/* 3. InstaPay */}
                  <div
                    role="radio"
                    aria-checked={selectedPaymentMethod === 'instapay'}
                    aria-disabled={!instapayEnabled}
                    onClick={() => instapayEnabled && setSelectedPaymentMethod('instapay')}
                    className={`p-2.5 rounded-xl border-2 transition-all flex items-center justify-between ${
                      !instapayEnabled
                        ? 'opacity-45 cursor-not-allowed border-slate-200 bg-slate-50'
                        : selectedPaymentMethod === 'instapay'
                        ? 'cursor-pointer border-orange-500 bg-orange-50/50 shadow-xs'
                        : 'cursor-pointer border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-1 shrink-0 overflow-hidden">
                        <img
                          src="/payments/instapay.png"
                          alt="إنستاباي"
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <span className="text-xs font-bold text-slate-900">إنستاباي (InstaPay)</span>
                    </div>
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selectedPaymentMethod === 'instapay' ? 'border-orange-600 bg-orange-600' : 'border-slate-300'
                    }`}>
                      {selectedPaymentMethod === 'instapay' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                  </div>

                  {/* 4. Bank Card (Visa / MasterCard) */}
                  <div
                    onClick={() => setSelectedPaymentMethod('card')}
                    className={`p-2.5 rounded-xl border-2 transition-all cursor-pointer flex items-center justify-between ${
                      selectedPaymentMethod === 'card'
                        ? 'border-orange-500 bg-orange-50/50 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-8 px-1.5 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0 overflow-hidden">
                        <img
                          src="/payments/visa-mastercard.png"
                          alt="فيزا وماستركارد"
                          className="h-5 w-auto object-contain"
                        />
                      </div>
                      <span className="text-xs font-bold text-slate-900">بطاقة بنكية (فيزا / ماستر)</span>
                    </div>
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selectedPaymentMethod === 'card' ? 'border-orange-600 bg-orange-600' : 'border-slate-300'
                    }`}>
                      {selectedPaymentMethod === 'card' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                  </div>
                </div>

                {/* Subpanel for Vodafone Cash / Wallet transfer details */}
                {selectedPaymentMethod === 'vodafone_cash' && transferInfo?.walletPhone && (
                  <div className="mt-3 p-3 bg-slate-50 border border-orange-200 rounded-xl space-y-2 animate-fadeIn">
                    <div className="text-xs font-bold text-slate-900">رقم التحويل (فودافون كاش / محفظة)</div>
                    {transferInfo.accountName && (
                      <div className="text-[11px] text-slate-600">باسم: {transferInfo.accountName}</div>
                    )}
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                      <span dir="ltr" className="text-sm font-black font-mono text-slate-900 select-all">
                        {transferInfo.walletPhone}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyTransferValue(transferInfo.walletPhone!, 'wallet')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        {copiedField === 'wallet' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                        <span>{copiedField === 'wallet' ? 'تم النسخ' : 'نسخ'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      بعد تأكيد الطلب، ارفع صورة إيصال التحويل من صفحة متابعة الطلب.
                    </p>
                  </div>
                )}

                {/* Subpanel for InstaPay transfer details */}
                {selectedPaymentMethod === 'instapay' && (transferInfo?.instapayHandle || transferInfo?.instapayLink) && (
                  <div className="mt-3 p-3 bg-slate-50 border border-orange-200 rounded-xl space-y-2 animate-fadeIn">
                    <div className="text-xs font-bold text-slate-900">بيانات التحويل عبر إنستاباي (InstaPay)</div>
                    {transferInfo.accountName && (
                      <div className="text-[11px] text-slate-600">باسم: {transferInfo.accountName}</div>
                    )}
                    {transferInfo.instapayHandle && (
                      <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                        <span dir="ltr" className="text-sm font-black font-mono text-slate-900 select-all">
                          {transferInfo.instapayHandle}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyTransferValue(transferInfo.instapayHandle!, 'instapay')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
                        >
                          {copiedField === 'instapay' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                          <span>{copiedField === 'instapay' ? 'تم النسخ' : 'نسخ'}</span>
                        </button>
                      </div>
                    )}
                    {transferInfo.instapayLink && (
                      <a
                        href={transferInfo.instapayLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-600 hover:text-orange-700"
                      >
                        <ExternalLink size={13} />
                        <span>فتح رابط إنستاباي</span>
                      </a>
                    )}
                    <p className="text-[11px] text-slate-600">
                      بعد تأكيد الطلب، ارفع صورة إيصال التحويل من صفحة متابعة الطلب.
                    </p>
                  </div>
                )}

                {/* Subpanel for Bank Card details & saved cards selection */}
                {selectedPaymentMethod === 'card' && (
                  <div className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5 animate-fadeIn">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <CreditCard size={15} className="text-orange-600" />
                        <span>البطاقة البنكية المستخدمة للسداد</span>
                      </span>
                      <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Geidea Live Secure
                      </span>
                    </div>

                    {/* Saved Cards List if user has any */}
                    {savedCards.length > 0 && (
                      <div className="space-y-1.5">
                        {savedCards.map((card) => (
                          <label
                            key={card.id}
                            className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer transition-all ${
                              selectedCardId === card.id
                                ? 'bg-white border-orange-500 shadow-2xs'
                                : 'bg-white/60 border-slate-200 hover:bg-white'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="radio"
                                name="checkout_selected_card"
                                checked={selectedCardId === card.id}
                                onChange={() => setSelectedCardId(card.id)}
                                className="w-3.5 h-3.5 text-orange-600 focus:ring-orange-500"
                              />
                              <span className="text-xs font-bold text-slate-900 font-mono dir-ltr">
                                •••• {card.last4}
                              </span>
                              <span className="text-[10px] font-bold text-slate-500 uppercase">
                                ({card.brand})
                              </span>
                              {card.isDefault && (
                                <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                                  افتراضية
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-mono text-slate-500">
                              {card.expiryMonth}/{card.expiryYear}
                            </span>
                          </label>
                        ))}

                        <label
                          className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-all ${
                            selectedCardId === 'new'
                              ? 'bg-white border-orange-500 shadow-2xs'
                              : 'bg-white/60 border-slate-200 hover:bg-white'
                          }`}
                        >
                          <input
                            type="radio"
                            name="checkout_selected_card"
                            checked={selectedCardId === 'new'}
                            onChange={() => setSelectedCardId('new')}
                            className="w-3.5 h-3.5 text-orange-600 focus:ring-orange-500"
                          />
                          <span className="text-xs font-bold text-slate-800">
                            استخدام بطاقة بنكية أخرى
                          </span>
                        </label>
                      </div>
                    )}

                    {/* Security Badge Only - No unnecessary hints */}
                    <div className="pt-1 space-y-2">
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-emerald-900 text-xs font-bold">
                        <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
                        <span>طريقة دفع مؤمنة بالكامل ومرخصة بشهادات الأمان البنكي العالمية PCI-DSS.</span>
                      </div>
                      {user && !user.isGuest && selectedCardId === 'new' && (
                        <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={saveCardForFuture}
                            onChange={(e) => setSaveCardForFuture(e.target.checked)}
                            className="w-4 h-4 rounded text-orange-600 focus:ring-orange-500 cursor-pointer"
                          />
                          <span>حفظ هذه البطاقة في حسابي لتسريع الطلبات القادمة</span>
                        </label>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* COUPON INPUT (Compact Talabat-style with embedded button) */}
              <div className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-1.5 flex items-center gap-1.5">
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="أدخل كود الخصم (إن وجد)"
                  className="flex-1 h-full px-2 bg-transparent text-xs uppercase font-mono font-bold text-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isApplyingCoupon || !couponCode.trim()}
                  onClick={handleApplyCoupon}
                  className="h-7 px-3.5 bg-orange-600 hover:bg-orange-700 disabled:bg-slate-200 disabled:text-slate-500 text-white rounded-lg text-xs font-bold transition-colors shrink-0 flex items-center gap-1.5 cursor-pointer"
                >
                  {isApplyingCoupon && (
                    <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  )}
                  <span>تطبيق</span>
                </button>
              </div>
              {couponMessage && (
                <p
                  className={`text-xs font-bold ${
                    couponMessage.error ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  {couponMessage.text}
                </p>
              )}

              {/* FINANCIAL SUMMARY */}
              <div className="border border-slate-200 rounded-2xl p-3.5 bg-slate-50/60 space-y-2 text-xs select-none">
                <div className="flex justify-between text-slate-600">
                  <span>قيمة المنتجات</span>
                  <span className="font-bold text-slate-800">{formatEGP(subtotal)}</span>
                </div>

                <div className="flex justify-between items-center text-slate-600">
                  <div className="flex items-center gap-1.5">
                    {deliveryFee === 0 ? (
                      <span className="bg-[#E8F8EE] text-[#16A34A] font-bold px-2 py-0.5 rounded-md text-xs inline-flex items-center">
                        توصيل مجاني
                      </span>
                    ) : (
                      <span className="font-medium text-slate-700">رسوم التوصيل</span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setActiveFeeHint((prev) => (prev === 'delivery' ? null : 'delivery'));
                      }}
                      className="text-slate-400 hover:text-orange-600 transition-colors cursor-pointer p-0.5"
                      title="توضيح رسوم التوصيل"
                      aria-label="توضيح رسوم التوصيل"
                    >
                      <Info size={13} />
                    </button>
                  </div>
                  {deliveryFee === 0 ? (
                    <div className="flex items-center gap-1.5 font-bold">
                      <span className="text-slate-400 line-through text-xs font-semibold">25.00 ج.م</span>
                      <span className="text-[#16A34A] text-xs font-black">مجاناً</span>
                    </div>
                  ) : (
                    <span className="font-bold text-slate-800">{formatEGP(deliveryFee)}</span>
                  )}
                </div>

                {/* Inline Delivery Hint */}
                {activeFeeHint === 'delivery' && (
                  <div className="p-2.5 rounded-xl bg-orange-50/90 border border-orange-200/80 text-[11px] text-slate-700 leading-relaxed animate-in fade-in duration-150">
                    {serverQuote?.zoneName ? `رسوم التوصيل محسوبة حسب منطقتك (${serverQuote.zoneName}) والمسافة من المتجر لحد بابك.` : `رسوم التوصيل محددة من قِبل المتجر (${currentStore?.deliveryTime || '15-25 دقيقة'}) لحد بابك.`}
                  </div>
                )}

                <div className="flex justify-between items-center text-slate-600">
                  <div className="flex items-center gap-1">
                    <span>رسوم الخدمة</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setActiveFeeHint((prev) => (prev === 'service' ? null : 'service'));
                      }}
                      className="text-slate-400 hover:text-orange-600 transition-colors cursor-pointer p-0.5"
                      title="توضيح رسوم الخدمة"
                      aria-label="توضيح رسوم الخدمة"
                    >
                      <Info size={13} />
                    </button>
                  </div>
                  <span className="font-bold text-slate-800">{formatEGP(serviceFee)}</span>
                </div>

                {/* Inline Service Fee Hint */}
                {activeFeeHint === 'service' && (
                  <div className="p-2.5 rounded-xl bg-orange-50/90 border border-orange-200/80 text-[11px] text-slate-700 leading-relaxed animate-in fade-in duration-150">
                    رسوم الخدمة 4% بحد أقصى 16.5 ج.م لدعم استمرارية التطبيق وتأمين المعاملات وخدمة العملاء (التفاصيل الكاملة في الشروط والسياسة).
                  </div>
                )}

                {discount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>خصم الكوبون ({appliedCoupon?.code})</span>
                    <span>-{formatEGP(discount)}</span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline text-sm font-black text-slate-900">
                  <span>الإجمالي المستحق</span>
                  <span className="text-base text-orange-600">{formatEGP(total)}</span>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="min-w-0 flex-1">{error}</span>
                  {(error.includes('خريطة') || error.includes('موقع') || error.includes('عنوان')) ? (
                    <button
                      type="button"
                      onClick={onOpenAreaModal}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      تحديد الموقع
                    </button>
                  ) : error.includes('هاتف') ? (
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingProfilePhone(true);
                        setTimeout(() => {
                          document.querySelector<HTMLInputElement>('input[type="tel"]')?.focus();
                        }, 60);
                      }}
                      className="shrink-0 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      إضافة رقم الهاتف
                    </button>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        {cartItems.length > 0 && (
          <footer className="p-3.5 sm:p-5 border-t border-slate-200 bg-white shrink-0">
            <button
              type="button"
              onClick={
                !isLoggedIn
                  ? onRequestRegister
                  : !effectivePhone
                  ? () => {
                      setIsEditingProfilePhone(true);
                      setTimeout(() => {
                        document.querySelector<HTMLInputElement>('input[type="tel"]')?.focus();
                      }, 60);
                    }
                  : handleSubmitOrder
              }
              disabled={isSubmitting}
              className="w-full bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl sm:rounded-2xl py-3 px-4 font-bold text-sm sm:text-[15px] flex justify-between items-center shadow-md shadow-orange-500/20 transition-all cursor-pointer"
            >
              {isSubmitting ? (
                <div className="flex items-center justify-center gap-2 w-full py-0.5">
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>جارٍ تأكيد وإرسال الطلب...</span>
                </div>
              ) : !isLoggedIn ? (
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <User size={17} className="shrink-0" />
                    <span>تسجيل الدخول للمتابعة</span>
                  </div>
                  <span className="bg-black/20 px-2.5 py-1 rounded-lg text-xs font-bold shrink-0">
                    {formatEGP(total)}
                  </span>
                </div>
              ) : !effectivePhone ? (
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <Phone size={17} className="shrink-0" />
                    <span>أدخل رقم الهاتف لتأكيد الطلب</span>
                  </div>
                  <span className="bg-black/20 px-2.5 py-1 rounded-lg text-xs font-bold shrink-0">
                    {formatEGP(total)}
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between w-full">
                  <div className="flex items-center gap-2">
                    <ArrowRight size={17} className="rotate-180 shrink-0" />
                    <span>تأكيد وإرسال الطلب</span>
                  </div>
                  <span className="bg-black/20 px-3 py-1 rounded-lg text-xs sm:text-sm font-black shrink-0">
                    {formatEGP(total)}
                  </span>
                </div>
              )}
            </button>

            {/* Minimalist Cloudflare-style Terms & Security Note */}
            <div className="mt-2.5 pt-2 border-t border-slate-100 flex flex-col items-center gap-1 text-center select-none">
              <p className="text-[10px] sm:text-[11px] text-[#6B7280]">
                بتأكيد الطلب، أنت توافق على{' '}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#FF5900] hover:underline"
                >
                  الشروط والأحكام
                </a>
                {' '}و{' '}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-bold text-[#FF5900] hover:underline"
                >
                  سياسة الخصوصية
                </a>
              </p>
              <p className="text-[9.5px] sm:text-[10px] text-[#9CA3AF] flex items-center justify-center gap-1 font-medium">
                <ShieldCheck size={11} className="text-emerald-600 shrink-0" />
                <span>دفع إلكتروني مشفر بمعايير PCI-DSS عبر Geidea والبنك المركزي</span>
              </p>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}
