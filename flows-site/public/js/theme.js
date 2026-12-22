// Day and night follow the clock on the reader's device: day from 07:00 to
// 19:00 local time, night otherwise. The Day / Night button overrides that
// until the next switch, so a choice made at 15:00 lasts until 19:00 and the
// clock takes over again. Applied before the page paints (no flash); a classic
// script because the page's CSP forbids inline scripts.
//
// window.tfTheme = { current(), toggle(), DAY_START, DAY_END }; the page hears
// changes as a 'tf-themechange' event on window.
(function () {
  var DAY_START = 7 * 60; // minutes after midnight
  var DAY_END = 19 * 60;
  var KEY = 'tf-theme'; // { theme: 'light' | 'dark', until: ms }
  var root = document.documentElement;

  function minutes(d) {
    return d.getHours() * 60 + d.getMinutes();
  }
  function scheduled(now) {
    var m = minutes(now);
    return m >= DAY_START && m < DAY_END ? 'light' : 'dark';
  }
  /** The next 07:00 or 19:00 after `now`, local time. */
  function nextSwitch(now) {
    var m = minutes(now);
    var at = new Date(now.getTime());
    at.setSeconds(0, 0);
    if (m < DAY_START) at.setHours(DAY_START / 60, 0);
    else if (m < DAY_END) at.setHours(DAY_END / 60, 0);
    else {
      at.setDate(at.getDate() + 1);
      at.setHours(DAY_START / 60, 0);
    }
    return at.getTime();
  }
  function readOverride() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (o && (o.theme === 'light' || o.theme === 'dark') && typeof o.until === 'number') return o;
    } catch (e) {
      /* an older plain value, or storage blocked: the clock decides */
    }
    return null;
  }
  function writeOverride(o) {
    try {
      if (o) localStorage.setItem(KEY, JSON.stringify(o));
      else localStorage.removeItem(KEY);
    } catch (e) {
      /* storage blocked: the choice lasts for this page only */
    }
  }

  var override = readOverride();
  function current() {
    var now = new Date();
    if (override && now.getTime() < override.until) return override.theme;
    if (override) writeOverride((override = null));
    return scheduled(now);
  }
  function apply() {
    var theme = current();
    if (root.getAttribute('data-theme') === theme) return;
    root.setAttribute('data-theme', theme);
    try {
      window.dispatchEvent(new CustomEvent('tf-themechange', { detail: { theme: theme } }));
    } catch (e) {
      /* very old browser: the page still switches */
    }
  }
  function toggle() {
    var now = new Date();
    var next = current() === 'dark' ? 'light' : 'dark';
    // Back to what the clock says: no override needed.
    override = next === scheduled(now) ? null : { theme: next, until: nextSwitch(now) };
    writeOverride(override);
    apply();
    return next;
  }

  apply();
  // Switch at 07:00 / 19:00 while the page is open, and after the device wakes.
  setInterval(apply, 30 * 1000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) apply();
  });
  // A choice made in another tab applies here too.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    override = readOverride();
    apply();
  });
  window.tfTheme = { current: current, toggle: toggle, DAY_START: DAY_START, DAY_END: DAY_END };
})();
