// The shepherd panel, top right of the map: who you are, your herd, and your
// shepherd's hat and clothes. Guests can create a shepherd (a username and
// passphrase) or log in to one, so their herd and outfit follow them to any
// device.

import { h, s, clear, append } from './dom.js';
import { t } from '/js/i18n.js';
import { COLOURS, HATS, PARTS, colourHex } from './outfit.js';
import { shepherdAvatar, shepherdGlyph, wearColours } from './shepherd.js';
import { ANIMALS } from './herd.js';
import { animalGlyph } from './plateau.js';

export const PASS_HINT = 'Use the same passphrase each time in order to edit or withdraw your pieces later. Please note it down somewhere.';

/** "1 cow", "3 cows", "2 sheep", "4 animals", in the reader's language. */
const COUNTS = {
  animal: ['{n} animal', '{n} animals'],
  sheep: ['{n} sheep', '{n} sheep'],
  cow: ['{n} cow', '{n} cows'],
  goat: ['{n} goat', '{n} goats'],
};
const plural = (n, word) => t(COUNTS[word][n === 1 ? 0 : 1], { n });
/** An animal's name: "sheep" / "koyun". */
export const animalName = (kind) => t({ sheep: 'sheep', cow: 'cow', goat: 'goat' }[kind] || kind);

/**
 *   root: the #shepherd element (holds #shepherd-button, #shepherd-card, .sp-plus, #herd-announce)
 *   herd: from createHerd()
 *   config: the site config (config.signing: whether accounts work here)
 *   onLogin(): after logging in or creating a shepherd (the herd may have grown)
 *   onLogout(): after logging out or deleting the shepherd
 *   onReset(): after a guest starts a new herd
 */
export function createShepherdPanel({ root, herd, config, onLogin = () => {}, onLogout = () => {}, onReset = () => {} }) {
  const button = root.querySelector('#shepherd-button');
  const card = root.querySelector('#shepherd-card');
  const plus = root.querySelector('.sp-plus');
  const announce = root.querySelector('#herd-announce');
  let tab = 'create';
  let status = '';

  function renderChip() {
    const account = herd.account;
    const n = herd.count;
    clear(button);
    append(
      button,
      shepherdAvatar(herd.outfit, { size: 22 }),
      h('span', { class: ['sp-name', !account && 'is-guest'], text: account ? account.username : t('Shepherd') }),
      h(
        'span',
        { class: 'sp-count' },
        sheepIcon(),
        h('span', { id: 'herd-count', text: String(n) }),
      ),
    );
    button.setAttribute('aria-label', t('{who}: {count} in the herd', { who: account ? t('Shepherd {name}', { name: account.username }) : t('Your shepherd'), count: plural(n, 'animal') }));
    button.classList.toggle('is-logged-in', Boolean(account));
    document.documentElement.style.setProperty('--shepherd-room', `${button.offsetWidth + 10}px`);
  }


  /** Every kind of animal with how many of it the herd has: a picture, then ×n. */
  function herdByKind() {
    const kinds = herd.animals().reduce((m, a) => ((m[a.kind] = (m[a.kind] || 0) + 1), m), {});
    return h(
      'ul',
      { class: 'sp-herd', 'aria-label': t('Your herd by animal') },
      ANIMALS.map((kind) => {
        const n = kinds[kind] || 0;
        return h(
          'li',
          { class: ['sp-animal', !n && 'is-none'], title: plural(n, kind) },
          s('svg', { viewBox: '-4.6 -3.6 9.4 7.2', width: 30, height: 23, 'aria-hidden': 'true', focusable: 'false' }, animalGlyph({ x: 0, y: 0, kind })),
          h('span', { class: 'sp-times', 'aria-hidden': 'true', text: `×${n}` }),
          h('span', { class: 'visually-hidden', text: plural(n, kind) }),
        );
      }),
    );
  }

  function renderCard() {
    const focused = card.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const values = Object.fromEntries([...card.querySelectorAll('input[data-key]')].map((i) => [i.dataset.key, i.value]));
    clear(card);
    const account = herd.account;
    append(
      card,
      h(
        'div',
        { class: 'sp-head' },
        shepherdAvatar(herd.outfit, { size: 46 }),
        h('h2', {}, account ? account.username : t('Your shepherd'), account?.signature ? h('span', { class: 'mark', text: ` ◆${account.signature}` }) : null),
      ),
      herdByKind(),
    );
    if (account) {
      append(card, h('p', { class: 'hint', text: t('Logged in. Your herd and outfit are kept with your shepherd, so they follow you to any device where you log in. Pieces you submit are signed with this name.') }));
    } else if (config.signing) {
      append(card, h('p', { class: 'hint', text: t('Your herd lives in this browser. Create a shepherd, or log in to yours, to keep it on every device you use.') }), accountForms(values));
    } else {
      append(card, h('p', { class: 'hint', text: t('Your herd lives in this browser. (Shepherd accounts aren’t set up on this site yet.)') }));
    }
    append(card, outfitPicker());
    append(card, h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite', text: status }));
    append(card, actions(account));
    if (focused) card.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
  }

  function accountForms(values) {
    const tabs = h(
      'div',
      { class: 'sp-tabs', role: 'tablist' },
      [
        ['create', t('Create a shepherd')],
        ['login', t('Log in')],
      ].map(([id, label]) =>
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': String(tab === id),
          dataset: { key: `tab-${id}` },
          text: label,
          onclick: () => {
            tab = id;
            status = '';
            renderCard();
          },
        }),
      ),
    );
    const name = h('input', { id: 'sp-username', type: 'text', maxlength: 40, autocomplete: 'username', spellcheck: 'false', required: true, dataset: { key: 'username' }, value: values.username || '' });
    const pass = h('input', { id: 'sp-pass', type: 'password', autocomplete: tab === 'create' ? 'new-password' : 'current-password', spellcheck: 'false', required: true, dataset: { key: 'pass' }, value: values.pass || '' });
    const form = h(
      'form',
      { class: 'sp-form', 'aria-label': tab === 'create' ? t('Create a shepherd') : t('Log in') },
      h('label', { for: 'sp-username', text: tab === 'create' ? t('Choose a username') : t('Username') }),
      name,
      tab === 'create' ? h('p', { class: 'hint', text: t('This is also the pen name your signed pieces appear under. It must be unique.') }) : null,
      h('label', { for: 'sp-pass', text: t('Passphrase') }),
      pass,
      tab === 'create'
        ? [
            h('p', { class: 'sp-note', text: t(PASS_HINT) }),
            h('p', { class: 'hint', text: t('At least 8 characters; four or five unrelated words are best. The site keeps your passphrase encrypted, and the site owner can read it to help if you lose it.') }),
          ]
        : null,
      h('button', { type: 'submit', class: 'button small primary', text: tab === 'create' ? t('Create shepherd') : t('Log in') }),
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      status = tab === 'create' ? t('Creating your shepherd…') : t('Logging in…');
      renderCard();
      try {
        if (tab === 'create') await herd.register(name.value, pass.value);
        else await herd.login(name.value, pass.value);
        status = tab === 'create' ? t('Your shepherd is ready. Note your passphrase down somewhere.') : t('Welcome back, {name}.', { name: herd.account.username });
        renderCard();
        renderChip();
        onLogin();
      } catch (err) {
        status = err.errors?.[0]?.message || err.message;
        renderCard();
      }
    });
    return [tabs, form];
  }

  function outfitPicker() {
    const outfit = herd.outfit;
    const set = (change) => herd.setOutfit({ ...herd.outfit, ...change });
    return h(
      'div',
      { class: 'sp-outfit' },
      h('h3', { text: t('hat') }),
      h(
        'div',
        { class: 'sp-hats', role: 'group', 'aria-label': t('Hat') },
        HATS.map((hat) => {
          const pic = s('svg', { viewBox: '-5 -19 11 8.5', width: 34, height: 26, 'aria-hidden': 'true' }, shepherdGlyph({ ...outfit, hat: hat.id }));
          wearColours(pic, outfit);
          return h('button', { type: 'button', class: 'sp-hat', 'aria-pressed': String(outfit.hat === hat.id), dataset: { key: `hat-${hat.id}` }, onclick: () => set({ hat: hat.id }) }, pic, t(hat.label));
        }),
      ),
      h('h3', { text: t('colours') }),
      PARTS.map((part) =>
        h(
          'div',
          { class: 'sp-colour-row', role: 'group', 'aria-label': t('{part} colour', { part: t(part.label) }) },
          h('span', { text: t(part.label) }),
          h(
            'div',
            { class: 'sp-swatches' },
            COLOURS.map((c) => {
              const sw = h('button', {
                type: 'button',
                class: 'sp-swatch',
                title: t(c.label),
                'aria-label': `${t(part.label)}: ${t(c.label)}`,
                'aria-pressed': String(outfit[part.id] === c.id),
                dataset: { key: `${part.id}-${c.id}` },
                onclick: () => set({ [part.id]: c.id }),
              });
              sw.style.setProperty('--sw', colourHex(c.id));
              return sw;
            }),
          ),
        ),
      ),
    );
  }

  function actions(account) {
    if (account) {
      return h(
        'div',
        { class: 'sp-actions' },
        h('button', {
          type: 'button',
          class: 'button small',
          dataset: { key: 'logout' },
          text: t('Log out'),
          onclick: () => {
            if (!window.confirm(t('Log out on this device? Your herd stays with your shepherd, ready for when you log in again.'))) return;
            herd.logout();
            status = t('Logged out.');
            renderAll();
            onLogout();
          },
        }),
        h('button', {
          type: 'button',
          class: 'link-button danger-link',
          dataset: { key: 'delete' },
          text: t('Delete this shepherd'),
          onclick: async () => {
            if (!window.confirm(t('Delete the shepherd “{name}”? The herd, outfit and stored passphrase are deleted from the site and the name becomes free. Pieces you signed stay up.', { name: account.username }))) return;
            try {
              await herd.deleteAccount();
              status = t('Your shepherd is deleted.');
              renderAll();
              onLogout();
            } catch (err) {
              status = err.message;
              renderCard();
            }
          },
        }),
      );
    }
    return h(
      'div',
      { class: 'sp-actions' },
      h('button', {
        type: 'button',
        class: 'link-button',
        dataset: { key: 'reset' },
        text: t('Start a new herd'),
        onclick: () => {
          if (!window.confirm(t('Start a new herd? The animals in this browser go.'))) return;
          herd.reset();
          renderAll();
          onReset();
        },
      }),
    );
  }

  function renderAll() {
    renderChip();
    if (!card.hidden) renderCard();
  }

  function toggle(open = card.hidden) {
    if (open) {
      status = '';
      renderCard();
    }
    card.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) card.querySelector('input, button')?.focus({ preventScroll: true });
  }

  button.addEventListener('click', () => toggle());
  document.addEventListener('pointerdown', (e) => {
    if (!card.hidden && !e.target.closest('#shepherd')) toggle(false);
  });
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      toggle(false);
      button.focus();
    }
  });

  renderChip();

  return {
    render: renderAll,
    toggle,
    get open() {
      return !card.hidden;
    },
    /** A new animal: the counter lights up and "+1 sheep" rises from it. */
    celebrate(animal, title) {
      renderChip();
      button.classList.remove('is-plus');
      plus.classList.remove('is-rising');
      void button.offsetWidth; // restart the animations
      plus.textContent = `+1 ${animalName(animal.kind)}`;
      button.classList.add('is-plus');
      plus.classList.add('is-rising');
      announce.textContent = t('A {animal} from “{title}” joins your herd: {count}.', { animal: animalName(animal.kind), title, count: plural(herd.count, 'animal') });
    },
  };
}

function sheepIcon() {
  return s(
    'svg',
    { viewBox: '0 0 16 12', width: 17, height: 13, 'aria-hidden': 'true', focusable: 'false' },
    s('path', { d: 'M2.5 6.4a1.6 1.6 0 0 1 1.4-2.1 1.8 1.8 0 0 1 3-.5 1.7 1.7 0 0 1 2.4 1.3 1.5 1.5 0 0 1-.6 2.8H3.7A1.5 1.5 0 0 1 2.5 6.4Z', fill: 'currentColor', opacity: '.25', stroke: 'currentColor', 'stroke-width': '1' }),
    s('ellipse', { cx: '11.6', cy: '5.6', rx: '1.4', ry: '1.1', fill: 'currentColor' }),
    s('path', { d: 'M4.2 8v2.4M7.6 8v2.4', stroke: 'currentColor', 'stroke-width': '1', 'stroke-linecap': 'round' }),
  );
}
