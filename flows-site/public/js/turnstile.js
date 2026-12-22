// Loads Cloudflare Turnstile only when a submit form is opened: it is the one
// third-party script the site ever loads, and readers never load it.

import { h } from './dom.js';
import { lang, t } from './i18n.js';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TEST_KEYS = ['1x00000000000000000000AA', '1x00000000000000000000BB'];
// The token Cloudflare's always-pass test keys produce.
const TEST_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

let loading = null;

function load() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = SCRIPT;
      script.async = true;
      script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Turnstile missing')));
      script.onerror = () => {
        loading = null;
        script.remove();
        reject(new Error('Turnstile failed to load'));
      };
      document.head.append(script);
    });
  }
  return loading;
}

/**
 * Renders the widget into `container`. Returns { token(), reset() }.
 * With Cloudflare's always-pass test key and no network (local development),
 * it falls back to the test token so the form can still be exercised.
 */
export function mountTurnstile(container, siteKey) {
  let token = null;
  let widgetId = null;
  let api = null;
  const isTest = TEST_KEYS.includes(siteKey);

  if (!siteKey) {
    container.append(h('p', { class: 'hint warn', text: t('The spam check is not configured on this site yet, so submissions will be refused.') }));
    return { token: () => null, reset() {} };
  }

  load()
    .then((turnstile) => {
      api = turnstile;
      const dark = document.documentElement.dataset.theme === 'dark';
      widgetId = turnstile.render(container, {
        sitekey: siteKey,
        theme: dark ? 'dark' : 'light',
        language: lang,
        callback: (t) => (token = t),
        'expired-callback': () => (token = null),
        'error-callback': () => (token = null),
      });
    })
    .catch(() => {
      if (isTest) {
        token = TEST_TOKEN;
        container.append(h('p', { class: 'hint', text: t('Spam check in test mode (offline): using Cloudflare’s test token.') }));
      } else {
        container.append(
          h('p', {
            class: 'hint warn',
            text: t('The spam check (Cloudflare Turnstile) could not load. If an extension or strict privacy setting blocks challenges.cloudflare.com, allow it for this page and reopen the form.'),
          }),
        );
      }
    });

  return {
    token: () => token,
    reset() {
      if (api && widgetId !== null) {
        token = null;
        api.reset(widgetId);
      }
    },
  };
}
