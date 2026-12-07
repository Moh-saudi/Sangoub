(function () {
  var recoveryKey = 'sangoub:module_recovery';
  function recover() {
    try {
      var last = parseInt(sessionStorage.getItem(recoveryKey) || '0', 10);
      var now = Date.now();
      if (now - last < 5000) return;
      sessionStorage.setItem(recoveryKey, String(now));
      if ('caches' in window) {
        caches.keys().then(function (keys) {
          keys.forEach(function (k) {
            caches.delete(k);
          });
        });
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          regs.forEach(function (r) {
            r.unregister();
          });
        });
      }
      var cleanUrl = window.location.href.split('?')[0];
      window.location.replace(cleanUrl + '?t=' + now);
    } catch (e) {
      window.location.reload();
    }
  }
  window.addEventListener(
    'error',
    function (e) {
      var msg = (e && (e.message || (e.target && e.target.src))) || '';
      if (
        typeof msg === 'string' &&
        (msg.indexOf('Failed to load module script') !== -1 ||
          msg.indexOf('text/html') !== -1 ||
          msg.indexOf('dynamically imported module') !== -1 ||
          msg.indexOf('Loading chunk') !== -1)
      ) {
        recover();
      }
    },
    true
  );
  window.addEventListener('vite:preloadError', function (e) {
    e.preventDefault();
    recover();
  });
})();

// Metricool Real-Time Tracking & Social Attribution Tag
(function () {
  function loadScript(a) {
    var b = document.getElementsByTagName('head')[0],
      c = document.createElement('script');
    c.type = 'text/javascript';
    c.src = 'https://tracker.metricool.com/resources/be.js';
    c.onreadystatechange = a;
    c.onload = a;
    b.appendChild(c);
  }
  loadScript(function () {
    if (window.beTracker && typeof window.beTracker.t === 'function') {
      window.beTracker.t({ hash: 'f014fb08af68be04eb17716b20e3f84f' });
    }
  });
})();

// Microsoft Clarity Heatmaps & Session Recordings Tag
(function (c, l, a, r, i, t, y) {
  if (l.currentScript?.dataset.mode === 'development') return;
  c[a] =
    c[a] ||
    function () {
      (c[a].q = c[a].q || []).push(arguments);
    };
  t = l.createElement(r);
  t.async = 1;
  t.src = 'https://www.clarity.ms/tag/' + i;
  y = l.getElementsByTagName(r)[0];
  y.parentNode.insertBefore(t, y);
})(window, document, 'clarity', 'script', 'ze870kzhmj');
