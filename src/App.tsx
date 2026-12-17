import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import StorefrontApp from "./storefront/StorefrontApp";
import { AppDialogHost } from "./components/common/AppDialogHost";
const AdminApp = lazy(() => import("./AdminApp"));
const CourierApp = lazy(() => import("./CourierApp"));
const MerchantApp = lazy(() => import("./MerchantApp"));

export default function App() {
  const [path, setPath] = useState(() => {
    const currentPath = location.pathname;
    const isNative = Capacitor.isNativePlatform();
    const isOperationsPortal = /^\/(courier|merchant|admin|kitchen|call|callcenter|call-center|finance)(\/.*)?$/.test(currentPath);
    if (isNative && isOperationsPortal) {
      window.history.replaceState({}, "", "/");
      return "/";
    }
    return currentPath;
  });

  useEffect(() => {
    const change = () => setPath(location.pathname);
    window.addEventListener("popstate", change);
    return () => window.removeEventListener("popstate", change);
  }, []);

  let content: ReactNode;

  // The native store app is customer-only. Operational portals remain web-only.
  if (Capacitor.isNativePlatform()) {
    content = <StorefrontApp />;
  } else if (/^\/courier(\/.*)?$/.test(path)) {
    content = (
      <Suspense fallback={<p role="status" className="p-8" dir="rtl">جارٍ تحميل بوابة المندوب…</p>}>
        <CourierApp />
      </Suspense>
    );
  } else if (/^\/merchant(\/.*)?$/.test(path) || location.hash.startsWith("#merchant") || new URLSearchParams(location.search).get("tab") === "restaurant") {
    content = (
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center p-4 text-center font-cairo" dir="rtl">
            <p role="status" className="text-white text-sm font-bold">
              جارٍ تحميل بوابة شركاء سنجوب…
            </p>
          </div>
        }
      >
        <MerchantApp />
      </Suspense>
    );
  } else if (/^\/(admin|kitchen|call|callcenter|call-center|finance)(\/.*)?$/.test(path)) {
    content = (
      <Suspense fallback={<p role="status" className="p-12 text-center" dir="rtl">جارٍ تحميل بوابة الإدارة…</p>}>
        <AdminApp />
      </Suspense>
    );
  } else {
    content = <StorefrontApp />;
  }

  return (
    <>
      {content}
      <AppDialogHost />
    </>
  );
}
