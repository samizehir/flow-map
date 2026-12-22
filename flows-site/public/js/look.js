// Classic or 8-bit: the same site in two looks, switched like Night / Day.
// The classic look lives at /, the 8-bit one at /8bit/; the switch keeps you on
// the same page (the piece you are reading, the form, About) and remembers the
// choice in this browser (localStorage 'tf-look'). Loaded first in the <head>
// of the map and About pages, so a classic address opens straight in 8-bit for
// a reader who chose it, before anything is drawn. Links people copy still use
// the classic addresses (/a/<id>), and open in each reader's own look.
(() => {
  const KEY = 'tf-look';
  const get = () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  };
  const set = (value) => {
    try {
      localStorage.setItem(KEY, value);
    } catch {
      /* private mode: the switch still works for this visit */
    }
  };
  const on8bit = () => /^\/8bit(\/|$)/.test(location.pathname);
  const pathFor = (look) => {
    const path = location.pathname;
    if (look === '8bit') return on8bit() ? path : `/8bit${path}`;
    return on8bit() ? path.replace(/^\/8bit/, '') || '/' : path;
  };
  const target = (look) => pathFor(look) + location.search + location.hash;

  // A classic page, for a reader who chose 8-bit: go there at once.
  if (!on8bit() && get() === '8bit') location.replace(target('8bit'));

  function switchTo(look) {
    set(look);
    location.assign(target(look));
  }

  // Any link marked data-look="classic" or data-look="8bit" is the switch.
  document.addEventListener('click', (e) => {
    const link = e.target.closest?.('[data-look]');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    switchTo(link.dataset.look);
  });

  window.tfLook = { current: () => (on8bit() ? '8bit' : 'classic'), switchTo };
})();
