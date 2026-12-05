import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export function observeAppForeground(refresh: () => void): () => void {
  const onVisible = () => { if (!document.hidden) refresh(); };
  window.addEventListener('focus', onVisible);
  document.addEventListener('visibilitychange', onVisible);
  const appListener = Capacitor.isNativePlatform()
    ? App.addListener('appStateChange', ({ isActive }) => { if (isActive) refresh(); })
    : undefined;

  return () => {
    window.removeEventListener('focus', onVisible);
    document.removeEventListener('visibilitychange', onVisible);
    void appListener?.then(listener => listener.remove()).catch(() => {});
  };
}
