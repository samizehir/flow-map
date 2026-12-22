// English or Turkish: the same site in two languages, switched at the top
// right. English is the default; a reader's choice is remembered in this
// browser (localStorage 'tf-lang'). Loaded first in the <head>, so the page's
// language (<html lang>) is set before anything is drawn. Switching reloads
// the page on the same address, so the piece being read stays open.
(() => {
  const KEY = 'tf-lang';
  const LANGS = ['en', 'tr'];
  // A link may carry ?lang=tr (and a browser that blocks storage keeps the
  // choice that way); otherwise the saved choice; otherwise English.
  const asked = new URLSearchParams(location.search).get('lang');
  let lang = 'en';
  let stored = true;
  try {
    const saved = localStorage.getItem(KEY);
    if (LANGS.includes(saved)) lang = saved;
    if (LANGS.includes(asked) && asked !== saved) localStorage.setItem(KEY, asked);
  } catch {
    stored = false;
  }
  if (LANGS.includes(asked)) lang = asked;
  document.documentElement.lang = lang;

  function switchTo(next) {
    if (!LANGS.includes(next) || next === lang) return;
    try {
      localStorage.setItem(KEY, next);
      stored = true;
    } catch {
      stored = false;
    }
    const url = new URL(location.href);
    if (stored) url.searchParams.delete('lang');
    else url.searchParams.set('lang', next);
    if (url.href === location.href) location.reload();
    else location.assign(url.href);
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-lang-switch]');
    if (!el || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    // "other": the button flips between the two.
    const wanted = el.dataset.langSwitch;
    switchTo(wanted === 'other' ? (lang === 'en' ? 'tr' : 'en') : wanted);
  });

  window.tfLang = { current: lang, switchTo };
})();
