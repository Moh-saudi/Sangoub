import { createPortal } from "react-dom";
import { AdminQuickSearch } from "./AdminQuickSearch";
import { UserManagement } from "./UserManagement";
import { AuditLog } from "./AuditLog";
import { useEffect, useState, useRef, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import type { Order, Store, Product, Coupon } from "../types";
import { OperationsDashboard, type OperationsCourier } from "./OperationsDashboard";
import { PreparationMonitor } from "./PreparationMonitor";
import { SangoubRequests } from "./SangoubRequests";
import { VisitorStats } from "./VisitorStats";
import { AppContentManager } from "./AppContentManager";
import { CouponManager } from "./CouponManager";
import type { AdminTabType } from "./AdminDashboard";
import type { AdminStaff } from "../types/admin";
import { CatalogManager } from "./CatalogManager";
import { OffersManager } from "./OffersManager";
import { CategoryManager } from "./CategoryManager";
import { CouriersLiveMap } from "./CouriersLiveMap";
import { FinancialReports } from "./FinancialReports";
import { FleetIntelligence } from "./FleetIntelligence";
import { AdminNearbyDispatchSettings } from './NearbyCourierDispatch';
import { VoltAdminOperations } from './VoltOperations';
import { CustomerAndPriceIntelligence } from "./CustomerAndPriceIntelligence";
import { NotificationCenter } from "./NotificationCenter";
import { AdminProductGalleryManager } from "./AdminProductGalleryManager";
import { AdminServiceZonesManager } from "./AdminServiceZonesManager";
import { AdminCourierAccounts } from "./AdminCourierAccounts";
import { CallCenterWorkspace } from "./CallCenterWorkspace";
import { LayoutDashboard, ChefHat, ClipboardList, ChevronLeft, Menu, X, ArrowUpRight, Radio, MapPin, ScrollText, UserRoundCog, PanelRightClose, PanelRightOpen, Store as StoreIcon, Package, Tag, TicketPercent, Handshake, Briefcase, PanelsTopLeft, Bike, Banknote, Bell, FolderTree, Gauge, Users, Image as ImageIcon, Headset, HandCoins, ShoppingBasket, ChartNoAxesColumn } from "lucide-react";
import { PortalNav, type PortalNavGroup } from "./PortalNav";

// What is opened all day comes first; the rest waits folded under its title.
const navigation: PortalNavGroup[] = [
  { title: "التشغيل اليومي", items: [
    { id: "operations", label: "مركز العمليات", icon: LayoutDashboard },
    { id: "orders", label: "الطلبات", icon: ClipboardList },
    { id: "sangoub", label: "طلبات سنجوب", icon: ShoppingBasket },
    { id: "kitchen", label: "متابعة التحضير", icon: ChefHat },
    { id: "call-center", label: "الكول سنتر", icon: Headset },
  ] },
  { title: "المناديب والتوصيل", items: [
    { id: "couriers-map", label: "خريطة المناديب", icon: Bike },
    { id: "courier-accounts", label: "حسابات المناديب", icon: HandCoins },
    { id: "fleet-intelligence", label: "أداء المناديب", icon: Gauge },
    { id: "service-zones", label: "مناطق التوصيل", icon: MapPin },
  ] },
  { title: "المتاجر والمنتجات", items: [
    { id: "stores", label: "المتاجر", icon: StoreIcon },
    { id: "products", label: "المنتجات", icon: Package },
    { id: "categories", label: "الأقسام والتصنيفات", icon: FolderTree },
    { id: "product-gallery", label: "معرض الصور", icon: ImageIcon },
    { id: "partners", label: "طلبات الشراكة", icon: Handshake },
  ] },
  { title: "التسويق", items: [
    { id: "offers", label: "عروض المنتجات", icon: Tag },
    { id: "coupons", label: "أكواد الخصم", icon: TicketPercent },
    { id: "notifications", label: "الإشعارات", icon: Bell },
    { id: "content", label: "واجهة التطبيق والحملات", icon: PanelsTopLeft },
  ] },
  { title: "المالية والتحليلات", items: [
    { id: "finance", label: "التقارير المالية", icon: Banknote },
    { id: "customer-intelligence", label: "تحليلات العملاء والأسعار", icon: Users },
    { id: "visitors", label: "زوار الموقع", icon: ChartNoAxesColumn },
  ] },
  { title: "الإدارة", items: [
    { id: "users", label: "الحسابات", icon: UserRoundCog },
    { id: "jobs", label: "طلبات التوظيف", icon: Briefcase },
    { id: "audit", label: "سجل التدقيق", icon: ScrollText },
  ] },
];
const sections = navigation.flatMap(group => group.items);

const legacySections: Record<string, string> = { management: "orders", catalog: "products", settings: "users" };

function resolveSection(id: string) {
  const target = legacySections[id] || id;
  return sections.some(section => section.id === target) ? target : "operations";
}

function getInitialSection(staffDuty?: string): string {
  if (typeof window === "undefined") return "operations";
  const path = window.location.pathname;
  const match = path.match(/^\/admin\/([a-zA-Z0-9_-]+)/);
  if (match) return resolveSection(match[1]);
  if (path === "/kitchen") return "kitchen";
  if (/^\/(call|callcenter|call-center)(\/.*)?$/.test(path)) return "call-center";
  if (/^\/finance(\/.*)?$/.test(path)) return "finance";

  // Always clean up any hash immediately so "#" never stays in URL
  if (window.location.hash) {
    const rawHash = window.location.hash.replace(/^#/, "");
    const hashTarget = legacySections[rawHash] || (sections.some(s => s.id === rawHash) ? rawHash : null);
    if (hashTarget) {
      const cleanPath = hashTarget === "operations" ? "/admin" : `/admin/${hashTarget}`;
      if (window.history.replaceState) {
        window.history.replaceState(null, "", cleanPath);
      }
      return hashTarget;
    } else {
      if (window.history.replaceState) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    }
  }

  if (staffDuty === "call_center") return "call-center";
  if (staffDuty === "accountant") return "finance";
  return "operations";
}

export function AdminWorkspace({ orders, stores, products, couriers, staff, coupons, currentUser, pendingJobsCount = 0, initialManagementTab, connected, onError, onProductUpdate, onProductDelete, onStoreUpdate, onProductsRefresh, children }: {
  orders: Order[]; stores: Store[]; products: Product[]; couriers: OperationsCourier[]; connected: boolean;
  staff: AdminStaff[]; coupons: Coupon[]; currentUser?: { id: string; name: string; role: string; staffDuty?: string }; pendingJobsCount?: number; initialManagementTab?: string;
  onError: (error: unknown) => void; children: ReactNode;
  onProductUpdate?: (product: Product) => void;
  onProductDelete?: (id: string) => void;
  onStoreUpdate?: (store: Store) => void;
  onProductsRefresh?: () => void;
}) {
  const [tab, setTab] = useState(() => getInitialSection(currentUser?.staffDuty));

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    const sync = () => {
      setTab(getInitialSection(currentUser?.staffDuty));
      setMenuOpen(false);
      if (window.location.hash) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    };
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('capital-admin-sidebar') === 'collapsed');
  const [orderRequest, setOrderRequest] = useState<{ term: string; key: number } | undefined>();
  const [catalogRequest, setCatalogRequest] = useState<{ term: string; kind: 'products' | 'stores'; key: number } | undefined>();

  function toggleSidebar() {
    setCollapsed(value => {
      const next = !value;
      localStorage.setItem('capital-admin-sidebar', next ? 'collapsed' : 'expanded');
      return next;
    });
  }

  const [menuOpen, setMenuOpen] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);

  function navigate(id: string) {
    const target = resolveSection(id);
    setTab(target);
    setMenuOpen(false);
    const newPath = target === "operations" ? "/admin" : `/admin/${target}`;
    if (window.location.pathname !== newPath || window.location.hash) {
      window.history.pushState(null, "", newPath);
    }
    window.scrollTo({ top: 0 });
  }

  useEffect(() => {
    if (!menuOpen) return;
    const focusable = () => Array.from(sidebar.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') || []).filter(element => element.getClientRects().length > 0);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setMenuOpen(false); }
      if (event.key === "Tab") {
        const elements = focusable(), first = elements[0], last = elements.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    const background = Array.from(document.querySelectorAll<HTMLElement>('.admin-global-header, .admin-mobile-bar, #admin-content'));
    const inertState = background.map(element => element.inert);
    background.forEach(element => { element.inert = true; });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    focusable()[0]?.focus();
    window.addEventListener("keydown", keydown);
    return () => {
      window.removeEventListener("keydown", keydown);
      background.forEach((element, index) => { element.inert = inertState[index]; });
      document.body.style.overflow = previousOverflow;
      menuTrigger.current?.focus();
    };
  }, [menuOpen]);

  const current = sections.find(section => section.id === tab)!;
  const pending = orders.filter(order => order.orderStatus === "received").length;
  const pendingOffersCount = products.filter(product => product.offerStatus === "pending_approval").length;
  const waiting: Record<string, number> = { orders: pending, offers: pendingOffersCount, jobs: pendingJobsCount };

  useEffect(() => {
    if (currentUser?.staffDuty && window.location.pathname === "/admin") {
      if (currentUser.staffDuty === "call_center") setTab("call-center");
      else if (currentUser.staffDuty === "accountant") setTab("finance");
    }
  }, [currentUser?.staffDuty]);

  useEffect(() => {
    const onNavigate = (e: Event) => {
      const next = (e as CustomEvent<string>).detail;
      if (typeof next === 'string' && next) {
        navigate(next as any);
      }
    };
    window.addEventListener('sangoub:admin-navigate', onNavigate);
    return () => window.removeEventListener('sangoub:admin-navigate', onNavigate);
  }, []);

  useEffect(() => {
    if (initialManagementTab && initialManagementTab !== "orders") {
      navigate(initialManagementTab);
    }
  }, [initialManagementTab]);

  return (
    <div className={`admin-layout compact-workspace ${collapsed ? "sidebar-collapsed" : ""}`} dir="rtl">
      {document.getElementById('admin-header-search') && createPortal(
        <AdminQuickSearch
          orders={orders}
          products={products}
          stores={stores}
          sections={sections}
          onSelect={(kind, id, label) => {
            if (kind === 'section') navigate(id);
            else if (kind === 'order') { setOrderRequest({ term: label, key: Date.now() }); navigate('orders'); }
            else { setCatalogRequest({ term: label, kind: kind === 'store' ? 'stores' : 'products', key: Date.now() }); navigate(kind === 'store' ? 'stores' : 'products'); }
          }}
        />,
        document.getElementById('admin-header-search')!
      )}
      <div className="admin-mobile-bar">
        <button ref={menuTrigger} aria-expanded={menuOpen} aria-controls="admin-navigation" onClick={() => setMenuOpen(!menuOpen)}>
          <Menu size={20} />أقسام الإدارة
        </button>
        <span>{current.label}</span>
      </div>
      {menuOpen && <button className="admin-menu-backdrop" aria-label="إغلاق قائمة الإدارة" onClick={() => setMenuOpen(false)} />}
      <aside ref={sidebar} role={menuOpen ? "dialog" : undefined} aria-modal={menuOpen || undefined} className={`admin-sidebar ${menuOpen ? "is-open" : ""}`} id="admin-navigation" aria-label="قائمة الإدارة">
        <div className="admin-sidebar-heading">
          <span>إدارة سنجوب</span>
          <button className="admin-collapse-toggle" aria-label={collapsed ? "توسيع القائمة الجانبية" : "طي القائمة الجانبية"} aria-expanded={!collapsed} onClick={toggleSidebar}>
            {collapsed ? <PanelRightOpen size={18} /> : <PanelRightClose size={18} />}
          </button>
          <button className="admin-menu-close" aria-label="إغلاق القائمة" onClick={() => setMenuOpen(false)}>
            <X size={18} />
          </button>
        </div>
        <div className="admin-sidebar-scroll">
          <PortalNav
            label="أقسام إدارة التشغيل"
            storageKey="sangoub-admin-nav-folded"
            groups={navigation.map(group => ({ ...group, items: group.items.map(item => ({ ...item, count: waiting[item.id] })) }))}
            startFolded={navigation.slice(3).map(group => group.title)}
            current={tab}
            iconsOnly={collapsed && !menuOpen}
            onSelect={navigate}
          />
        </div>
        <div className="admin-sidebar-foot">
          <div className={`admin-connection ${connected ? "is-connected" : ""}`} role="status" title={connected ? "متصل بالطلبات الحية" : "جارٍ تأكيد اتصال الطلبات"}>
            <Radio size={18} aria-hidden="true" />
            <span>{connected ? "متصل بالطلبات الحية" : "جارٍ تأكيد اتصال الطلبات"}</span>
          </div>
          <a className="admin-public-link" href="/" title="عرض الموقع"><ArrowUpRight size={18} aria-hidden="true" /><span>عرض الموقع</span></a>
        </div>
      </aside>
      <main className="admin-content" id="admin-content" tabIndex={-1}>
        <nav className="admin-breadcrumb breadcrumb" aria-label="مسار الصفحة">
          <button onClick={() => navigate("operations")}>لوحة الإدارة</button>
          <ChevronLeft size={13} />
          <strong>{current.label}</strong>
          <span className="admin-cairo-date">
            {new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", weekday: "long", day: "numeric", month: "long" }).format(new Date())}
          </span>
        </nav>
        {tab === "operations" && <>
          <OperationsDashboard orders={orders} stores={stores} couriers={couriers} connected={connected} onNavigate={navigate} />
          <AdminNearbyDispatchSettings />
          <VoltAdminOperations onCoverage={() => navigate("service-zones")} />
        </>}
        {tab === "call-center" && (
          <CallCenterWorkspace
            orders={orders}
            stores={stores}
            couriers={couriers}
            staff={staff}
            currentUser={currentUser}
            onOrderRefresh={onProductsRefresh}
          />
        )}
        {tab === "couriers-map" && <CouriersLiveMap orders={orders} stores={stores} couriers={couriers} connected={connected} onNavigate={navigate} />}
        {tab === "fleet-intelligence" && (
          <FleetIntelligence orders={orders} stores={stores} couriers={couriers} onNavigate={navigate} />
        )}
        {tab === "finance" && <FinancialReports orders={orders} stores={stores} products={products} />}
        {tab === "kitchen" && <PreparationMonitor orders={orders} stores={stores} connected={connected} />}
        {tab === "categories" && <CategoryManager stores={stores} products={products} />}
        {["stores", "products"].includes(tab) && (
          <CatalogManager
            key={tab}
            mode={tab as "stores" | "products"}
            stores={stores}
            products={products}
            orders={orders}
            searchRequest={catalogRequest?.kind === tab ? catalogRequest : undefined}
            onProductUpdate={onProductUpdate}
            onProductDelete={onProductDelete}
            onStoreUpdate={onStoreUpdate}
            onProductsRefresh={onProductsRefresh}
          />
        )}
        {tab === "offers" && (
          <OffersManager
            stores={stores}
            products={products}
            orders={orders}
            onProductUpdate={onProductUpdate}
          />
        )}
        {tab === "product-gallery" && <AdminProductGalleryManager />}
        {tab === "sangoub" && <SangoubRequests />}
        {tab === "visitors" && <VisitorStats />}
        {tab === "notifications" && <NotificationCenter stores={stores} />}
        {tab === "content" && <AppContentManager stores={stores} products={products} />}
        {tab === "service-zones" && <AdminServiceZonesManager />}
        {tab === "courier-accounts" && <AdminCourierAccounts />}
        {tab === "coupons" && <CouponManager coupons={coupons} orders={orders} stores={stores} />}
        {["orders", "partners", "jobs"].includes(tab) && (
          isValidElement(children)
            ? cloneElement(children as ReactElement<{ initialAdminTab: AdminTabType; orderSearchRequest?: { term: string; key: number } }>, {
                initialAdminTab: tab as AdminTabType,
                orderSearchRequest: tab === "orders" ? orderRequest : undefined,
              })
            : children
        )}
        <div className={tab === "users" ? "" : "hidden"}>
          <UserManagement stores={stores} orders={orders} />
        </div>
        {tab === "customer-intelligence" && <CustomerAndPriceIntelligence orders={orders} stores={stores} products={products} />}
        {tab === "audit" && <AuditLog />}
        <footer className="admin-footer">
          © 2026 جميع الحقوق محفوظة لشركة ميسك للتكنولوجيا. <span className="admin-build-label" dir="ltr">{String(import.meta.env.VITE_BUILD_ID || "local").slice(0, 8)}</span>
        </footer>
      </main>
    </div>
  );
}
