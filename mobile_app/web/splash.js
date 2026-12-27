// Hides the loading logo once the app has drawn its first screen.
window.addEventListener('flutter-first-frame', function () {
  var splash = document.getElementById('splash');
  if (!splash) return;
  splash.style.opacity = '0';
  setTimeout(function () { splash.remove(); }, 300);
});
