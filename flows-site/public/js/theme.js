// Applies a saved light/dark choice before the page paints (no flash).
// A classic script because the page's CSP forbids inline scripts.
(function () {
  try {
    var t = localStorage.getItem('tf-theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) {
    /* storage blocked: follow the system setting */
  }
})();
