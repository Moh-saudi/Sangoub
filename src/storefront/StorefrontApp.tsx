import React, { useState, useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import './storefront.css';
import { StoreProvider, useStore } from './context/StoreContext';
import { StoreHeader } from './components/StoreHeader';
import { StoreFooter } from './components/StoreFooter';
import { ServiceAreaModal } from './components/ServiceAreaModal';
import { CartCheckoutModal } from './components/CartCheckoutModal';
import { VoltAssistant, VoltCartLine, type VoltScreen } from './components/VoltAssistant';
import { BRAND } from '../brand';
import { useVoltRequests } from '../lib/voltDelivery';
import { useVoltDraft, voltResumeScreen } from './voltDraft';
import { SwitchStoreModal } from './components/SwitchStoreModal';
import { SangoubAuthModal } from './components/SangoubAuthModal';
import { OrderTrackingModal, type TrackableOrder } from './components/OrderTrackingModal';
import { NotificationsModal } from './components/NotificationsModal';
import { LaunchPopup } from './components/LaunchPopup';
import { HomePage } from './pages/HomePage';
import { MobileStorefront } from './mobile/MobileStorefront';
import { StoresPage } from './pages/StoresPage';
import { StoreDetailsPage } from './pages/StoreDetailsPage';
import { ProductDetailsPage } from './pages/ProductDetailsPage';
import { OrdersPage } from './pages/OrdersPage';
import { AccountPage } from './pages/AccountPage';
import { LegalPolicyPage } from './pages/LegalPolicyPage';
import { CareersPage } from './pages/CareersPage';
import { AreaLandingPage } from './pages/AreaLandingPage';
import { BRAND_SEO_NAME, SEO_AREA_PAGES, getSeoAreaBySlug } from '../constants/seoAreas';
import { LAUNCH_CONFIG } from '../config/launchConfig';
import { enableWebPushNotifications } from '../lib/webPushNotifications';
import { supabase } from '../lib/supabase';
import { useVisitorCounter } from '../utils/useVisitorCounter';
import { getStoreSlug, resolveStoreSlug } from '../utils/storeAssets';
import { DEFAULT_SITE_ORIGIN } from '../../server/seo';

/**
 * Hook to detect viewport width changes in real time
 */
function useIsMobile() {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 768;
  });

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return isMobile;
}

const StorefrontRouter: React.FC = () => {
  // Automatically track real-time website visits for analytics dashboard
  useVisitorCounter();

  const { currentPath, navigate, cartItems, serviceArea, catalogError, user, stores, isNotificationsModalOpen, setIsNotificationsModalOpen } = useStore();
  const [areaModalOpen, setAreaModalOpen] = useState(false);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [voltScreen, setVoltScreen] = useState<VoltScreen | null>(null);
  const [voltHidden, setVoltHidden] = useState(false);
  const voltLauncher = useRef<HTMLButtonElement>(null);
  const { draft: voltDraft, updateDraft: updateVoltDraft } = useVoltDraft(user && !user.isGuest ? user.id : undefined);
  const voltResume = voltResumeScreen(voltDraft);
  const voltOnWeb = !Capacitor.isNativePlatform() && import.meta.env.MODE !== 'mobile';
  const voltReturnOrder = voltOnWeb && currentPath === '/checkout/success' ? new URLSearchParams(location.search).get('orderId') : null;
  const volt = useVoltRequests('customer', voltOnWeb && (voltScreen === 'courier' || cartModalOpen || voltReturnOrder) && !user?.isGuest && user?.role === 'employee' ? user?.id : undefined);
  const voltCartRequest = volt.requests.find(request => request.state === 'cart' || request.state === 'awaiting_payment');
  const [voltReturnHandled, setVoltReturnHandled] = useState<string>();
  useEffect(() => {
    if (voltReturnOrder && voltReturnOrder !== voltReturnHandled && volt.requests.some(request => request.orderId === voltReturnOrder)) {
      setVoltReturnHandled(voltReturnOrder);
      setVoltScreen('courier');
    }
  }, [voltReturnOrder, voltReturnHandled, volt.requests]);
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [trackingModalOpen, setTrackingModalOpen] = useState(false);
  const [activeOrder, setActiveOrder] = useState<TrackableOrder | null>(() => {
    try {
      const saved = localStorage.getItem('sangoub_last_order');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.orderStatus !== 'delivered' && parsed.orderStatus !== 'cancelled') {
          return parsed;
        }
      }
    } catch {}
    return null;
  });

  // Clear active order tracking bar immediately upon sign out or for guest visitors
  useEffect(() => {
    if (!user || user.isGuest) {
      setActiveOrder(null);
      setTrackingModalOpen(false);
      try {
        localStorage.removeItem('sangoub_last_order');
      } catch {}
    }
  }, [user?.id, user?.isGuest]);

  useEffect(() => {
    const handleLogoutEvent = () => {
      setActiveOrder(null);
      setTrackingModalOpen(false);
      try {
        localStorage.removeItem('sangoub_last_order');
      } catch {}
    };
    window.addEventListener('sangoub:logged_out', handleLogoutEvent);
    return () => window.removeEventListener('sangoub:logged_out', handleLogoutEvent);
  }, []);

  // Verify and sync live status of activeOrder with Supabase (dismisses banner if delivered/cancelled)
  useEffect(() => {
    if (!activeOrder?.orderId) return;
    const rawId = activeOrder.orderId.replace(/^(ord-|order-)/i, '').trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);

    const checkLiveStatus = async () => {
      try {
        let query = supabase.from('orders').select('id, status, payment_status, order_number');
        if (isUuid) {
          query = query.eq('id', rawId);
        } else {
          query = query.or(`order_number.eq.${rawId},client_request_id.eq.${rawId}`);
        }
        const { data } = await query.maybeSingle();
        if (data?.status) {
          if (data.status === 'delivered' || data.status === 'cancelled') {
            setActiveOrder((prev) => prev ? { ...prev, orderStatus: data.status as any } : null);
            try {
              const last = localStorage.getItem('sangoub_last_order');
              if (last) {
                const parsed = JSON.parse(last);
                parsed.orderStatus = data.status;
                localStorage.setItem('sangoub_last_order', JSON.stringify(parsed));
              }
            } catch {}
          } else if (data.status !== activeOrder.orderStatus) {
            setActiveOrder((prev) => prev ? { ...prev, orderStatus: data.status as any } : null);
          }
        }
      } catch {}
    };

    void checkLiveStatus();

    const handleOrderUpdated = (e: any) => {
      const detail = e.detail;
      if (detail && (detail.orderId === activeOrder.orderId || detail.orderId === rawId)) {
        if (detail.status === 'delivered' || detail.status === 'cancelled') {
          setActiveOrder((prev) => prev ? { ...prev, orderStatus: detail.status } : null);
        } else if (detail.status) {
          setActiveOrder((prev) => prev ? { ...prev, orderStatus: detail.status } : null);
        }
      }
    };

    window.addEventListener('sangoub:order_updated', handleOrderUpdated);
    return () => window.removeEventListener('sangoub:order_updated', handleOrderUpdated);
  }, [activeOrder?.orderId]);

  const isMobile = useIsMobile();
  const isStoresList = currentPath === '/stores';
  const isSingleStore = currentPath.startsWith('/stores/');
  const isSingleProduct = currentPath.startsWith('/products/') || currentPath.startsWith('/product/');
  const isOrdersPage = currentPath === '/my-orders' || currentPath === '/orders' || currentPath === '/track';
  const isAccountPage = currentPath === '/account' || currentPath === '/profile' || currentPath === '/settings' || currentPath === '/addresses';
  const isTermsPage = currentPath === '/terms' || currentPath === '/policies/terms';
  const isPrivacyPage = currentPath === '/privacy' || currentPath === '/policies/privacy';
  const isCareersPage = currentPath === '/careers';
  const isOffersPage = currentPath === '/offers';
  const isAreaLandingPage = currentPath === '/delivery' || currentPath.startsWith('/delivery/');
  const currentAreaSlug = isAreaLandingPage
    ? decodeURIComponent(currentPath.replace(/^\/delivery\/?/, '').replace(/\/$/, '')) || 'new-capital'
    : '';
  const isLegalPage = isTermsPage || isPrivacyPage || isCareersPage;
  const currentStoreId = isSingleStore ? decodeURIComponent(currentPath.replace(/^\/stores\//, '').replace(/\/$/, '')) : '';
  const currentProductId = isSingleProduct ? decodeURIComponent(currentPath.replace(/^\/(products|product)\//, '').replace(/\/$/, '')) : '';

  useEffect(() => {
    const cleanPath = currentPath === '/' ? '/' : currentPath.replace(/\/+$/, '') || '/';
    let title = 'سنجوب توصيل العاصمة | توصيل العاصمة الإدارية والحي الحكومي وزهرة العاصمة وبدر';
    let description =
      'سنجوب توصيل العاصمة الإدارية الجديدة — أسرع دليفري وتوصيل طلبات لموظفي الحي الحكومي والوزارات، وسكان زهرة العاصمة، R3، R5، مدينة بدر، وحدائق العاصمة.';
    let canonical = `${DEFAULT_SITE_ORIGIN}/`;

    if (isAreaLandingPage) {
      const area = getSeoAreaBySlug(currentAreaSlug) || SEO_AREA_PAGES[0];
      title = area.title;
      description = area.description;
      canonical = `${DEFAULT_SITE_ORIGIN}${area.path}`;
    } else if (isOffersPage) {
      title = `عروض وخصومات العاصمة الإدارية وزهرة العاصمة | ${BRAND_SEO_NAME}`;
      description =
        'أحدث عروض وخصومات السوبرماركت والمطاعم والصيدليات في العاصمة الإدارية الجديدة والحي الحكومي وزهرة العاصمة وبدر عبر سنجوب.';
      canonical = `${DEFAULT_SITE_ORIGIN}/offers`;
    } else if (isSingleStore && currentStoreId) {
      const canonicalId = resolveStoreSlug(currentStoreId);
      const matched = stores.find(
        (s) =>
          s.id === canonicalId ||
          s.id === currentStoreId ||
          getStoreSlug(s) === currentStoreId ||
          s.name === currentStoreId ||
          (currentStoreId.includes('sangoub') && (s.id === 'a0000000-0000-0000-0000-000000000001' || s.name.includes('سنجوب')))
      );
      if (matched) {
        const slug = getStoreSlug(matched);
        title = `${matched.name} - توصيل سريع في العاصمة الإدارية الجديدة | ${BRAND_SEO_NAME}`;
        description = `اطلب أونلاين من ${matched.name} مع توصيل سريع إلى باب منزلك أو مكتبك في العاصمة الإدارية الجديدة والحي الحكومي وR3 وR5 وزهرة العاصمة وبدر عبر ${BRAND_SEO_NAME}.`;
        canonical = `${DEFAULT_SITE_ORIGIN}/stores/${encodeURIComponent(slug)}`;
      } else {
        title = `متاجر ومطاعم وصيدليات العاصمة الإدارية والحي الحكومي | ${BRAND_SEO_NAME}`;
        canonical = `${DEFAULT_SITE_ORIGIN}/stores`;
      }
    } else if (isStoresList) {
      title = `متاجر ومطاعم وصيدليات العاصمة الإدارية والحي الحكومي | ${BRAND_SEO_NAME}`;
      description =
        'تصفح جميع السوبرماركت والمطاعم والصيدليات المتاحة للتوصيل الفوري عبر سنجوب توصيل العاصمة في العاصمة الإدارية الجديدة، الحي الحكومي، R3، R5، زهرة العاصمة، مدينة بدر، وحدائق العاصمة.';
      canonical = `${DEFAULT_SITE_ORIGIN}/stores`;
    } else if (isCareersPage) {
      title = `وظائف العاصمة الإدارية وبدر وزهرة العاصمة | ${BRAND_SEO_NAME}`;
      description =
        'انضم إلى فريق سنجوب توصيل العاصمة: مطلوب مناديب توصيل، محاسبين، مبيعات، علاقات تجار، مشرفي مناطق، وتحضير منتجات في العاصمة الإدارية الجديدة وبدر وزهرة العاصمة.';
      canonical = `${DEFAULT_SITE_ORIGIN}/careers`;
    } else if (isPrivacyPage) {
      title = `سياسة الخصوصية | ${BRAND_SEO_NAME}`;
      canonical = `${DEFAULT_SITE_ORIGIN}/privacy`;
    } else if (isTermsPage) {
      title = `الشروط والأحكام | ${BRAND_SEO_NAME}`;
      canonical = `${DEFAULT_SITE_ORIGIN}/terms`;
    } else if (isOrdersPage) {
      title = `طلباتي | ${BRAND_SEO_NAME}`;
      canonical = `${DEFAULT_SITE_ORIGIN}/my-orders`;
    } else if (isAccountPage) {
      title = `حسابي | ${BRAND_SEO_NAME}`;
      canonical = `${DEFAULT_SITE_ORIGIN}/account`;
    } else if (isSingleProduct) {
      title = `تفاصيل المنتج | ${BRAND_SEO_NAME}`;
      canonical = `${DEFAULT_SITE_ORIGIN}${cleanPath}`;
    }

    document.title = title;
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) {
      descMeta.setAttribute('content', description);
    }
    const canonicalLink = document.querySelector('link[rel="canonical"]');
    if (canonicalLink) {
      canonicalLink.setAttribute('href', canonical);
    }
  }, [currentPath, currentStoreId, currentAreaSlug, isStoresList, isSingleStore, isSingleProduct, isCareersPage, isOffersPage, isAreaLandingPage, isPrivacyPage, isTermsPage, isOrdersPage, isAccountPage, stores]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    let listener: { remove: () => Promise<void> } | undefined;
    let handledAuthUrl = '';
    const finishAuthRedirect = async (url: string) => {
      let callback: URL;
      try {
        callback = new URL(url);
        if (callback.protocol !== 'com.el7lm.sangoub:') return;
        if (handledAuthUrl === url) return;
        handledAuthUrl = url;
      } catch {
        return;
      }
      try {
        const code = callback.searchParams.get('code');
        if (code) {
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        } else {
          const params = new URLSearchParams(callback.hash.replace(/^#/, ''));
          const accessToken = params.get('access_token');
          const refreshToken = params.get('refresh_token');
          if (accessToken && refreshToken) {
            const { error } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });
            if (error) throw error;
          }
        }
      } catch (error) {
        console.warn('Could not finish native Supabase sign-in:', error);
      } finally {
        await Browser.close().catch(() => undefined);
      }
    };

    void CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      void finishAuthRedirect(url);
    }).then((handle) => {
      if (active) listener = handle;
      else void handle.remove();
    });
    void CapacitorApp.getLaunchUrl().then((launch) => {
      if (launch?.url) void finishAuthRedirect(launch.url);
    }).catch(() => undefined);

    return () => {
      active = false;
      void listener?.remove();
    };
  }, []);

  useEffect(() => {
    if (!user || user.isGuest) return;
    if (Capacitor.isNativePlatform()) {
      // The app asks once after sign-in (order updates are the point of the
      // app) unless the customer turned notifications off in their account.
      try {
        if (localStorage.getItem('sangoub_notifications_enabled') === 'false') return;
      } catch {
        return;
      }
      void enableWebPushNotifications()
        .then(() => { try { localStorage.setItem('sangoub_notifications_enabled', 'true'); } catch { } })
        .catch((error) => {
          console.debug('Native push token sync skipped:', error);
        });
      return;
    }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    void enableWebPushNotifications().catch((error) => {
      console.debug('Web push token sync skipped:', error);
    });
  }, [user?.id, user?.isGuest]);

  // React to URL route changes
  useEffect(() => {
    if (currentPath === '/cart') {
      setCartModalOpen(true);
    } else if (
      currentPath === '/login' ||
      currentPath === '/register'
    ) {
      setRegisterModalOpen(true);
    }
  }, [currentPath, activeOrder, serviceArea.name, serviceArea.latitude, serviceArea.longitude]);

  const handleOrderPlaced = (order: TrackableOrder) => {
    setActiveOrder(order);
    try {
      localStorage.setItem('sangoub_last_order', JSON.stringify(order));
    } catch {}
    setTrackingModalOpen(true);
  };

  const useMobileStorefront = isMobile && !isCareersPage && !isLegalPage && !isAreaLandingPage;
  const voltWidget = voltOnWeb && !isLegalPage && (
    <>
      {!voltHidden && !voltScreen && !cartModalOpen && !registerModalOpen && !areaModalOpen && !trackingModalOpen && !isNotificationsModalOpen && (
        <div className="pointer-events-auto grid w-fit justify-items-center self-start" dir="ltr">
          <button type="button" onClick={() => setVoltHidden(true)} aria-label="إخفاء سنجوب فولت" className="volt-icon-button">
            <span className="volt-close-mark"><X size={14} aria-hidden="true" /></span>
          </button>
          <button ref={voltLauncher} type="button" onClick={() => setVoltScreen(voltResume || 'menu')}
            aria-label={voltResume ? 'تابع اختياراتك في سنجوب فولت' : 'افتح سنجوب فولت'} aria-haspopup="dialog"
            className="volt-launcher relative rounded-xl">
            <img src={BRAND.mascot.voltScooter} alt="" width="100" height="100" className="size-[84px] object-contain sm:size-[100px]" />
            {voltResume && <span aria-hidden="true" className="absolute right-0 top-1 size-3 rounded-full border-2 border-white bg-[#c64700]" />}
          </button>
        </div>
      )}
      <VoltAssistant screen={voltScreen} onNavigate={setVoltScreen} onClose={() => {
        setVoltScreen(null);
        requestAnimationFrame(() => voltLauncher.current?.focus());
      }} authOpen={registerModalOpen} onSignIn={() => setRegisterModalOpen(true)}
        onCart={() => { setVoltScreen(null); setCartModalOpen(true); }} request={volt.requests[0]} refresh={volt.refresh}
        loadError={volt.error} draft={voltDraft} updateDraft={updateVoltDraft} />
    </>
  );

  return (
    <div className="sangoub-store min-h-screen bg-[#F7F7F8]" dir="rtl">
      {catalogError&&<div role="alert" className="p-3 bg-amber-50 text-amber-900 text-center">{catalogError}<button className="underline mx-2" onClick={()=>location.reload()}>إعادة المحاولة</button></div>}
      {/* 1. PURE MOBILE-FIRST EXPERIENCE (Dedicated for Mobile Screens < 768px, excluding /careers & legal pages) */}
      {useMobileStorefront ? (
        <MobileStorefront
          floatingAssistant={voltWidget}
          onOpenAreaModal={() => setAreaModalOpen(true)}
          onOpenCartModal={() => setCartModalOpen(true)}
          onOpenRegisterModal={() => setRegisterModalOpen(true)}
          onOpenTrackingModal={(ord) => {
            if (ord) {
              setActiveOrder(ord);
              setTrackingModalOpen(true);
            } else if (activeOrder) {
              setTrackingModalOpen(true);
            } else {
              navigate('/my-orders');
            }
          }}
          activeOrder={activeOrder}
        />
      ) : (
        /* 2. DESKTOP EXPERIENCE (For Tablets & Laptops >= 768px) */
        <div className="flex flex-col min-h-screen">
          <StoreHeader
            onOpenAreaModal={() => setAreaModalOpen(true)}
            onOpenTrackingModal={() => {
              if (activeOrder) {
                setTrackingModalOpen(true);
              } else {
                navigate('/my-orders');
              }
            }}
            hasActiveOrder={Boolean(user && !user.isGuest && activeOrder && activeOrder.orderStatus !== 'delivered' && activeOrder.orderStatus !== 'cancelled')}
          />
          <main className="flex-1">
            {isSingleProduct ? (
              <ProductDetailsPage
                productId={currentProductId}
                onBack={() => navigate('/')}
              />
            ) : isSingleStore ? (
              <StoreDetailsPage
                storeId={currentStoreId}
                onBackToStores={() => navigate('/stores')}
              />
            ) : isStoresList ? (
              <StoresPage onBackToHome={() => navigate('/')} />
            ) : isOrdersPage ? (
              <OrdersPage
                onBackToHome={() => navigate('/')}
                onTrackOrder={(ord) => {
                  setActiveOrder(ord);
                  setTrackingModalOpen(true);
                }}
              />
            ) : isAccountPage ? (
              <AccountPage
                onBackToHome={() => navigate('/')}
                onOpenAreaModal={() => setAreaModalOpen(true)}
              />
            ) : isCareersPage ? (
              <CareersPage onBackToHome={() => navigate('/')} />
            ) : isAreaLandingPage ? (
              <AreaLandingPage
                slug={currentAreaSlug}
                onBackToHome={() => navigate('/')}
                onOpenAreaModal={() => setAreaModalOpen(true)}
              />
            ) : isLegalPage ? (
              <LegalPolicyPage
                initialTab={isPrivacyPage ? 'privacy' : 'terms'}
                onBackToHome={() => navigate('/')}
              />
            ) : (
              <HomePage onOpenAreaModal={() => setAreaModalOpen(true)} />
            )}
          </main>
          <StoreFooter />
        </div>
      )}

      {/* Global Modals */}
      {!useMobileStorefront && voltWidget && <div className="pointer-events-none fixed bottom-4 left-5 z-[115] max-w-[calc(100%-2.5rem)]" dir="ltr">{voltWidget}</div>}

      <LaunchPopup blocked={Boolean(voltScreen) || cartModalOpen || registerModalOpen || areaModalOpen || trackingModalOpen || isNotificationsModalOpen} />

      {/* 1. Delivery Address Selector Modal */}
      <ServiceAreaModal
        isOpen={areaModalOpen}
        onClose={() => setAreaModalOpen(false)}
      />

      {/* 2. Cart & Order Checkout Modal */}
      <CartCheckoutModal
        isOpen={cartModalOpen && !areaModalOpen}
        onClose={() => {
          setCartModalOpen(false);
          if (currentPath === '/cart') navigate('/');
        }}
        onRequestRegister={() => {
          setCartModalOpen(false);
          setRegisterModalOpen(true);
        }}
        onOpenAreaModal={() => setAreaModalOpen(true)}
        onOrderPlaced={handleOrderPlaced}
        voltLine={voltCartRequest && <VoltCartLine key={voltCartRequest.id} request={voltCartRequest} refresh={volt.refresh} />}
      />

      {/* Switch Store Confirmation Dialog */}
      <SwitchStoreModal />

      {/* 3. Sangoub Authentication & Profile Modal */}
      <SangoubAuthModal
        isOpen={registerModalOpen}
        onClose={() => {
          setRegisterModalOpen(false);
          if (
            currentPath === '/login' ||
            currentPath === '/register' ||
            currentPath === '/account' ||
            currentPath === '/profile'
          ) {
            navigate('/');
          }
        }}
        onSuccess={() => {
          setRegisterModalOpen(false);
          if (!voltScreen && cartItems.length > 0) {
            setCartModalOpen(true);
          }
        }}
      />

      {/* 4. Live Talabat-Style Order Tracking Modal (With Leaflet Map & Motorcycle Mascot) */}
      <OrderTrackingModal
        isOpen={trackingModalOpen}
        onClose={() => {
          setTrackingModalOpen(false);
          if (currentPath === '/track' || currentPath.startsWith('/order-tracking')) {
            navigate('/');
          }
        }}
        order={activeOrder}
      />

      {/* 5. In-App Notifications & Alerts Modal */}
      <NotificationsModal
        isOpen={isNotificationsModalOpen}
        onClose={() => setIsNotificationsModalOpen(false)}
      />
    </div>
  );
};

export default function StorefrontApp() {
  return (
    <StoreProvider>
      <StorefrontRouter />
    </StoreProvider>
  );
}
