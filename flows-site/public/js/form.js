// The article form, in three modes:
//   'new'          public submission (or instant publishing with the admin key)
//   'author-edit'  the author proposes an edit, proving ownership with their passphrase
//                  (or simply by being logged in as the shepherd who signed it)
//   'admin-edit'   the admin edits anything

import { api, ApiError } from './api.js';
import { h, clear, storage, append } from './dom.js';
import { renderMarkdown } from './markdown.js';
import { computeSigKey, passphraseAdvice } from './tripcode.js';
import { mountTurnstile } from './turnstile.js';
import { search } from './graph.js';
import { describeSource, normaliseSourceUrl } from './sources.js';
import { CONNECTION_KINDS, KINDS } from './connections.js';
import { PASS_HINT } from './shepherd-panel.js';
import { lang as pageLang, t, tn } from './i18n.js';

const draftStore = storage('sessionStorage');
const DRAFT_KEY = 'tf-draft';
let uid = 0;

export function mountArticleForm(root, opts) {
  const { mode, article = null, articles = [], tagCounts = [], themes = [], config, adminKey = null, shepherd = null, onSigned = () => {}, onDone, onCancel } = opts;
  const L = config.limits;
  const isNew = mode === 'new';
  const isAuthor = mode === 'author-edit';
  const isAdminEdit = mode === 'admin-edit';
  const needsTurnstile = !adminKey && !isAdminEdit;
  // A logged-in shepherd signs new pieces with their account, and can edit the pieces it signed.
  const ownsArticle = isAuthor && shepherd && article && shepherd.username.toLowerCase() === article.pen_name.toLowerCase() && shepherd.signature === article.signature;
  let signAsShepherd = isNew && Boolean(shepherd) && config.signing;
  clear(root);

  if (isNew && !config.submissionsOpen && !adminKey) {
    root.append(h('h1', { class: 'form-title', tabindex: '-1', text: t('Submissions are closed') }), h('p', { text: t('The site owner has paused new submissions. Please check back later.') }));
    return root.querySelector('h1');
  }

  const draft = isNew ? safeParse(draftStore.get(DRAFT_KEY)) || {} : {};
  const initial = article || draft;
  const errors = new Map();
  const form = h('form', { class: 'article-form', novalidate: true });
  const summaryBox = h('div', { class: 'form-errors', role: 'alert', hidden: true });

  // --- fields ----------------------------------------------------------------

  const field = (name, label, control, { hint, counter, required } = {}) => {
    const id = `f-${name}-${++uid}`;
    control.id = id;
    const err = h('p', { class: 'field-error', id: `${id}-err`, hidden: true });
    const hintEl = hint ? h('p', { class: 'hint', id: `${id}-hint`, text: hint }) : null;
    control.setAttribute('aria-describedby', [hintEl?.id, err.id].filter(Boolean).join(' '));
    const count = counter ? h('span', { class: 'counter', 'aria-hidden': 'true' }) : null;
    if (counter) {
      const update = () => {
        const n = control.value.length;
        count.textContent = `${n} / ${counter}`;
        count.classList.toggle('over', n > counter);
      };
      control.addEventListener('input', update);
      update();
    }
    errors.set(name, { err, control });
    return h('div', { class: 'field', dataset: { field: name } }, h('label', { for: id }, label, required ? h('span', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : null, count), control, hintEl, err);
  };

  const title = h('input', { type: 'text', name: 'title', maxlength: L.title + 40, autocomplete: 'off', required: true });
  title.value = initial.title || '';

  const pen = h('input', { type: 'text', name: 'pen_name', maxlength: L.penName + 10, autocomplete: 'off', placeholder: 'Anonymous' });

  // The language the piece is written in: readers of the other language get it machine-translated.
  const language = h(
    'select',
    { name: 'lang' },
    h('option', { value: 'en', text: t('English') }),
    h('option', { value: 'tr', text: t('Turkish') }),
  );
  language.value = article?.lang || draft.lang || pageLang;
  pen.value = article ? article.pen_name : draft.pen_name || 'Anonymous';
  if (isAuthor) pen.readOnly = true;

  const pass = h('input', { type: 'password', name: 'passphrase', autocomplete: 'off', spellcheck: 'false' });
  const passAdvice = h('p', { class: 'hint advice', 'aria-live': 'polite' });
  pass.addEventListener('input', () => {
    passAdvice.textContent = t(passphraseAdvice(pass.value));
  });
  const showPass = h('button', {
    type: 'button',
    class: 'link-button',
    text: t('Show'),
    onclick: () => {
      pass.type = pass.type === 'password' ? 'text' : 'password';
      showPass.textContent = pass.type === 'password' ? t('Show') : t('Hide');
    },
  });
  const summary = h('textarea', { name: 'summary', rows: 3, maxlength: L.summary + 40 });
  summary.value = initial.summary || '';

  const link = h('input', { type: 'url', name: 'external_url', inputmode: 'url', placeholder: 'https://…', autocomplete: 'off' });
  link.value = initial.external_url || '';

  const tags = h('input', { type: 'text', name: 'tags', autocomplete: 'off', placeholder: t('e.g. cities, walking, memory') });
  tags.value = (initial.tags || []).join(', ');
  const tagSuggest = h('div', { class: 'tag-suggest', 'aria-label': t('Existing tags') });
  const refreshTags = () => {
    clear(tagSuggest);
    const parts = tags.value.split(',');
    const partial = parts[parts.length - 1].trim().toLowerCase();
    const chosen = new Set(parts.slice(0, -1).map((p) => p.trim().toLowerCase()));
    // Themes have their own buttons (below), so they aren't suggested twice.
    const options = tagCounts.filter(({ tag }) => !themes.includes(tag) && !chosen.has(tag) && tag !== partial && (!partial || tag.includes(partial))).slice(0, 10);
    for (const { tag } of options) {
      tagSuggest.append(
        h('button', {
          type: 'button',
          class: 'chip chip-ghost',
          text: `+ ${tag}`,
          onclick: () => {
            parts[parts.length - 1] = ` ${tag}`;
            tags.value = `${parts.join(',').replace(/^ /, '')}, `;
            tags.focus();
            refreshTags();
            saveDraft();
          },
        }),
      );
    }
  };
  tags.addEventListener('input', () => {
    refreshTags();
    refreshThemes();
  });
  refreshTags();

  // The site's themes (set by the admin): pressing one adds it to the tags, or takes it off.
  // A piece with a theme settles in the valley of that theme's river on the map.
  const tagList = () => tags.value.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
  const themeButtons = themes.map((name) =>
    h('button', {
      type: 'button',
      class: 'chip theme-chip',
      'aria-pressed': 'false',
      text: name,
      onclick: () => {
        const list = tagList();
        const next = list.includes(name) ? list.filter((t) => t !== name) : [...list, name];
        tags.value = next.length ? `${next.join(', ')}, ` : '';
        refreshTags();
        refreshThemes();
        saveDraft();
      },
    }),
  );
  const refreshThemes = () => {
    const list = new Set(tagList());
    for (const b of themeButtons) b.setAttribute('aria-pressed', String(list.has(b.textContent)));
  };
  refreshThemes();
  const themePicker = themes.length
    ? h('div', { class: 'theme-picker', role: 'group', 'aria-label': t('Themes') }, h('span', { class: 'theme-picker-label', text: t('Themes') }), themeButtons)
    : null;

  const selfId = article?.id;
  const pickable = articles.filter((a) => a.id !== selfId);
  const connections = connectionEditor(pickable, article?.connections || draft.connections || [], L, () => saveDraft());
  errors.set('connections', { err: connections.err, control: connections.addButton });
  const references = referenceEditor(article?.references || draft.references || [], L, () => saveDraft());
  errors.set('references', { err: references.err, control: references.addButton });

  const body = h('textarea', { name: 'body', rows: 16, class: 'body-input', spellcheck: 'true' });
  body.value = initial.body || '';
  const preview = h('div', { class: 'prose body-preview', hidden: true });
  const writeTab = h('button', { type: 'button', role: 'tab', 'aria-selected': 'true', class: 'tab', text: t('Write') });
  const previewTab = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false', class: 'tab', text: t('Preview') });
  const setTab = (showPreview) => {
    writeTab.setAttribute('aria-selected', String(!showPreview));
    previewTab.setAttribute('aria-selected', String(showPreview));
    body.hidden = showPreview;
    preview.hidden = !showPreview;
    if (showPreview) {
      clear(preview);
      // The preview links [n] markers to the references as they stand in the form.
      const citations = references
        .value()
        .map((r, i) => ({ n: i + 1, title: r.title, ...normaliseSourceUrl(r.url) }))
        .filter((c) => c.value)
        .map((c) => ({ ...c, url: c.value }));
      preview.append(body.value.trim() ? renderMarkdown(body.value, { citations, describe: describeSource }) : h('p', { class: 'hint', text: t('Nothing to preview yet.') }));
    }
  };
  writeTab.addEventListener('click', () => setTab(false));
  previewTab.addEventListener('click', () => setTab(true));

  // --- layout ----------------------------------------------------------------

  const heading = h('h1', {
    class: 'form-title',
    tabindex: '-1',
    text: isNew ? t('Submit a piece') : isAuthor ? t('Edit your piece') : t('Edit: {title}', { title: article.title }),
  });

  const intro = isNew
    ? adminKey
      ? h('p', { class: 'lede', text: t('Admin key found in this tab: this piece will be published straight away.') })
      : null
    : isAuthor
      ? ownsArticle
        ? h('p', { class: 'lede' }, tn('You’re logged in as {name}, who signed this piece. Your edit replaces the published version once the site owner approves it.', { name: h('strong', { text: shepherd.username }) }))
        : h('p', { class: 'lede' }, tn('Enter the passphrase you signed this piece with {mark}. Your edit replaces the published version once the site owner approves it.', { mark: h('strong', { class: 'mark', text: `◆${article.signature}` }) }))
      : null;

  const passField =
    isAdminEdit || ownsArticle
      ? null
      : field('passphrase', isAuthor ? t('Passphrase') : t('Passphrase (optional)'), pass, {
          hint: isAuthor ? t('The same passphrase you used when you submitted it.') : t(PASS_HINT),
          required: isAuthor,
        });
  if (passField) {
    passField.querySelector('input').after(h('div', { class: 'inline-actions' }, showPass));
    passField.append(passAdvice);
    if (isNew && config.signing) passField.append(h('p', { class: 'hint', text: t('With a passphrase, your pen name becomes your shepherd’s username: log in with the two on any device to keep your herd, and to edit your pieces. The site keeps the passphrase encrypted; the site owner can read it to help if you lose it.') }));
    if (isNew && !config.signing) passField.append(h('p', { class: 'hint warn', text: t('Signatures are not set up on this site yet, so leave this empty for now.') }));
  }

  // Logged in: the piece is signed with the shepherd's name, unless they choose to post it unsigned.
  const penField = field('pen_name', t('Pen name'), pen, {
    counter: isAuthor ? null : L.penName,
    required: true,
    hint: isAuthor ? t('Fixed: your mark depends on it.') : t('Any name you like, or leave it as Anonymous.'),
  });
  const signingBox = signAsShepherd
    ? (() => {
        const unsigned = h('input', { type: 'checkbox', id: `f-unsigned-${++uid}` });
        const box = h(
          'div',
          { class: 'signing-as' },
          h('p', {}, `${t('Signing as')} `, h('strong', { text: shepherd.username }), shepherd.signature ? h('span', { class: 'mark', text: ` ◆${shepherd.signature}` }) : null, h('span', { class: 'hint', text: ` ${t('(your shepherd)')}` })),
          h('label', { class: 'check', for: unsigned.id }, unsigned, ` ${t('Post this one unsigned, under another pen name')}`),
        );
        const sync = () => {
          signAsShepherd = !unsigned.checked;
          penField.hidden = signAsShepherd;
          if (signAsShepherd) pen.value = shepherd.username;
          else if (pen.value === shepherd.username) pen.value = 'Anonymous';
        };
        unsigned.addEventListener('change', sync);
        sync();
        return box;
      })()
    : null;

  const turnstileBox = h('div', { class: 'turnstile-box' });
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const submit = h('button', { type: 'submit', class: 'button primary', text: isNew ? (adminKey ? t('Publish') : t('Submit')) : isAuthor ? t('Send edit for approval') : t('Save changes') });
  const cancel = onCancel ? h('button', { type: 'button', class: 'button', text: t('Cancel'), onclick: onCancel }) : null;
  const withdraw = isAuthor
    ? h('button', { type: 'button', class: 'button danger', text: t('Withdraw this piece'), onclick: () => doWithdraw() })
    : null;

  append(
    form,
    summaryBox,
    field('title', t('Title'), title, { counter: L.title, required: true }),
    field('lang', t('Written in'), language, { hint: t('Readers who chose the other language get a machine translation, with a button to show your original.') }),
    signingBox,
    penField,
    signingBox ? null : passField,
    field('summary', t('Summary (optional)'), summary, { counter: L.summary, hint: t('Shown when someone hovers over your piece on the map.') }),
    field('tags', t('Tags'), tags, { hint: themes.length ? t('Comma separated, up to {n}. Shared tags help related pieces sit together; a theme places your piece in the valley of its river.', { n: L.tags }) : t('Comma separated, up to {n}. Shared tags help related pieces sit together.', { n: L.tags }) }),
    themePicker,
    tagSuggest,
    connections.el,
    h(
      'div',
      { class: 'field', dataset: { field: 'body' } },
      h('div', { class: 'body-head' }, h('label', { for: (body.id = `f-body-${++uid}`), text: t('Body') }), h('div', { class: 'tabs', role: 'tablist', 'aria-label': t('Body editor') }, writeTab, previewTab)),
      body,
      preview,
      h('p', { class: 'hint', text: t('Markdown: *italic*, **bold**, # heading, > quote, - list, [text](https://…). Cite references below as [1], [2]. HTML and images are not shown. Up to 100 KB.') }),
      (() => {
        const err = h('p', { class: 'field-error', hidden: true });
        errors.set('body', { err, control: body });
        return err;
      })(),
    ),
    references.el,
    field('external_url', t('Or: link to where it lives (optional)'), link, { hint: t('If the piece is published elsewhere, paste its https:// address. Then the body can be empty.') }),
    needsTurnstile ? turnstileBox : null,
    h('div', { class: 'form-actions' }, submit, cancel, withdraw),
    status,
  );
  append(root, heading, intro, form);

  const turnstile = needsTurnstile ? mountTurnstile(turnstileBox, config.turnstileSiteKey) : null;

  // --- drafts (new submissions only; kept for this tab only) -------------------

  function saveDraft() {
    if (!isNew) return;
    draftStore.set(
      DRAFT_KEY,
      JSON.stringify({ title: title.value, lang: language.value, pen_name: pen.value, summary: summary.value, external_url: link.value, tags: tags.value.split(','), body: body.value, connections: connections.draft(), references: references.value() }),
    );
  }
  let draftTimer = null;
  form.addEventListener('input', () => {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 400);
  });

  // --- validation & submission -------------------------------------------------

  function showErrors(list, message) {
    for (const { err, control } of errors.values()) {
      err.hidden = true;
      control.removeAttribute('aria-invalid');
    }
    clear(summaryBox);
    summaryBox.hidden = !list.length && !message;
    if (message) summaryBox.append(h('p', { text: message }));
    for (const { field: name, message: msg } of list) {
      const target = errors.get(name);
      if (target) {
        target.err.textContent = msg;
        target.err.hidden = false;
        target.control.setAttribute('aria-invalid', 'true');
      } else summaryBox.append(h('p', { text: msg }));
    }
    if (!summaryBox.hidden) summaryBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function localErrors() {
    const list = [];
    const bytes = new TextEncoder().encode(body.value).length;
    if (!title.value.trim()) list.push({ field: 'title', message: t('A title is required.') });
    if (title.value.trim().length > L.title) list.push({ field: 'title', message: t('At most {n} characters.', { n: L.title }) });
    if (pen.value.trim().length > L.penName) list.push({ field: 'pen_name', message: t('At most {n} characters.', { n: L.penName }) });
    if (summary.value.trim().length > L.summary) list.push({ field: 'summary', message: t('At most {n} characters.', { n: L.summary }) });
    if (bytes > L.bodyBytes) list.push({ field: 'body', message: t('The body is over 100 KB.') });
    if (!body.value.trim() && !link.value.trim()) list.push({ field: 'body', message: t('Write the piece here, or give a link to where it lives.') });
    if (link.value.trim() && !/^https:\/\//i.test(link.value.trim())) list.push({ field: 'external_url', message: t('The link must start with https://') });
    const tagList = tags.value.split(',').map((t) => t.trim()).filter(Boolean);
    if (new Set(tagList.map((tag) => tag.toLowerCase())).size > L.tags) list.push({ field: 'tags', message: t('At most {n} tags.', { n: L.tags }) });
    list.push(...connections.problems());
    list.push(...references.problems());
    if (isAuthor && !ownsArticle && !pass.value.trim()) list.push({ field: 'passphrase', message: t('Enter your passphrase.') });
    return list;
  }

  async function authorProof() {
    const proof = {};
    if (isNew && signAsShepherd) proof.sig_key = shepherd.key;
    else if (ownsArticle) proof.sig_key = shepherd.key;
    // A new piece sends the passphrase itself: the site signs with it and keeps it (encrypted) for the shepherd account.
    else if (isNew && pass.value.trim()) proof.passphrase = pass.value;
    else if (isAuthor && pass.value.trim()) proof.sig_key = await computeSigKey(config.siteSalt, pen.value, pass.value);
    if (needsTurnstile) {
      proof.turnstile_token = turnstile.token();
      if (!proof.turnstile_token) throw new ApiError(t('Please complete the spam check first.'), 400);
    }
    return proof;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const local = localErrors();
    if (local.length) return showErrors(local, t('Please fix the highlighted fields.'));
    showErrors([]);
    submit.disabled = true;
    status.textContent = isNew ? t('Sending…') : t('Saving…');
    try {
      const payload = {
        title: title.value,
        lang: language.value,
        summary: summary.value,
        external_url: link.value,
        tags: tags.value.split(','),
        body: body.value,
        connections: connections.value(),
        references: references.value(),
        ...(isAuthor ? {} : { pen_name: pen.value }),
        ...(await authorProof()),
      };
      let result;
      if (isNew) result = await api.submit(payload, adminKey);
      else if (isAuthor) result = await api.edit(article.id, payload, adminKey);
      else result = await api.admin.update(adminKey, article.id, payload);
      if (isNew) draftStore.remove(DRAFT_KEY);
      if (result.shepherd) onSigned(result.shepherd);
      status.textContent = '';
      showDone(result);
    } catch (err) {
      status.textContent = '';
      showErrors(err.errors || [], err.message);
      turnstile?.reset();
    } finally {
      submit.disabled = false;
    }
  });

  async function doWithdraw() {
    if (!ownsArticle && !pass.value.trim()) return showErrors([{ field: 'passphrase', message: t('Enter your passphrase to withdraw this piece.') }], t('Enter your passphrase first.'));
    if (!window.confirm(t('Withdraw this piece? It will be removed from the map for good, along with every flow touching it.'))) return;
    withdraw.disabled = true;
    try {
      await api.withdraw(article.id, await authorProof(), adminKey);
      clear(root);
      root.append(h('h1', { class: 'form-title', tabindex: '-1', text: t('Withdrawn') }), h('p', { text: t('The piece has been removed from the map.') }));
      onDone?.({ id: article.id, status: 'withdrawn' });
    } catch (err) {
      showErrors(err.errors || [], err.message);
      turnstile?.reset();
    } finally {
      withdraw.disabled = false;
    }
  }

  function showDone(result) {
    if (isAdminEdit) return onDone?.(result);
    clear(root);
    const done = h('div', { class: 'form-done' });
    if (result.status === 'published') {
      done.append(h('h1', { class: 'form-title', tabindex: '-1', text: t('Published') }), h('p', { text: t('Your piece is on the map now.') }));
    } else if (result.status === 'revision_pending') {
      done.append(h('h1', { class: 'form-title', tabindex: '-1', text: t('Edit received') }), h('p', { text: t('It will replace the published version once the site owner approves it.') }));
    } else {
      done.append(
        h('h1', { class: 'form-title', tabindex: '-1', text: t('Received') }),
        h('p', { text: t('It will appear on the map once approved.') }),
        h('p', { class: 'hint' }, tn('Its address will be {address} (it works once the piece is approved).', { address: h('code', { text: `${location.origin}/a/${result.id}` }) })),
      );
    }
    const mark = () => h('strong', { class: 'mark', text: `◆${result.signature}` });
    if (result.shepherd?.created) {
      done.append(
        h('p', {}, tn('Signed {mark} by your new shepherd {name}. You’re logged in on this device.', { mark: mark(), name: h('strong', { text: result.shepherd.username }) })),
        h('p', { class: 'sp-note', text: t('Log in as “{name}” with the same passphrase on any other device, and to edit or withdraw your pieces. Please note the passphrase down somewhere.', { name: result.shepherd.username }) }),
      );
    } else if (result.signature) {
      done.append(h('p', {}, result.shepherd ? tn('Signed {mark} as {name}.', { mark: mark(), name: result.shepherd.username }) : tn('Signed {mark}.', { mark: mark() })));
    }
    root.append(done);
    done.querySelector('h1').focus();
    onDone?.(result);
  }

  return heading;
}

/**
 * Connections to other pieces: rows of [type of connection] [piece, found with
 * the map's search] [how they connect, optional]. "Add +" adds a row.
 */
function connectionEditor(articles, initial, L, onChange) {
  const byId = new Map(articles.map((a) => [a.id, a]));
  const rows = [];
  const list = h('ol', { class: 'conn-rows' });
  const err = h('p', { class: 'field-error', hidden: true });
  const addButton = h('button', { type: 'button', class: 'button small conn-add', 'aria-label': t('Add a connection'), disabled: !articles.length }, `${t('Add')} `, h('span', { 'aria-hidden': 'true', text: '+' }));
  const taken = (except) => new Set(rows.filter((r) => r !== except && r.id).map((r) => r.id));

  function addRow({ id = null, kind = '', note = '' } = {}, { focus = false } = {}) {
    const n = ++uid;
    const row = { id: null };
    const kindSelect = h(
      'select',
      { class: 'conn-kind', id: `f-conn-kind-${n}`, 'aria-label': t('Type of connection') },
      h('option', { value: '', text: t('Type of connection…') }),
      CONNECTION_KINDS.map((k) => h('option', { value: k, text: t(KINDS[k].label) })),
    );
    kindSelect.value = CONNECTION_KINDS.includes(kind) ? kind : '';
    const noteInput = h('input', { type: 'text', class: 'note-input', maxlength: L.note, placeholder: t('How do they connect? (optional)'), 'aria-label': t('How they connect') });
    noteInput.value = note || '';

    // The piece: a search box until one is chosen, then its title with a way to change it.
    const input = h('input', { type: 'search', class: 'conn-search', autocomplete: 'off', placeholder: t('Search the map by title, pen name or tag…'), 'aria-label': t('Piece to connect to'), role: 'combobox', 'aria-expanded': 'false' });
    const results = h('ul', { class: 'picker-results', role: 'listbox', hidden: true });
    const chosen = h('div', { class: 'conn-chosen', hidden: true });
    const pieceBox = h('div', { class: 'picker-box conn-piece' }, input, results, chosen);

    const close = () => {
      results.hidden = true;
      input.setAttribute('aria-expanded', 'false');
    };
    const choose = (pieceId) => {
      const a = byId.get(pieceId);
      if (!a) return;
      row.id = pieceId;
      clear(chosen);
      append(
        chosen,
        h('span', { class: 'picked-title', text: a.title }),
        h('span', { class: 'hint', text: ` · ${a.pen_name}` }),
        h('button', {
          type: 'button',
          class: 'link-button',
          text: t('change'),
          'aria-label': t('Change the piece ({title})', { title: a.title }),
          onclick: () => {
            row.id = null;
            chosen.hidden = true;
            input.hidden = false;
            input.value = '';
            input.focus();
            onChange();
          },
        }),
      );
      chosen.hidden = false;
      input.hidden = true;
      input.value = '';
      close();
      onChange();
    };
    input.addEventListener('input', () => {
      clear(results);
      const skip = taken(row);
      const found = search(articles, input.value, 6).filter((a) => !skip.has(a.id));
      for (const a of found) {
        results.append(
          h(
            'li',
            { role: 'option' },
            h(
              'button',
              {
                type: 'button',
                class: 'picker-option',
                onclick: () => {
                  choose(a.id);
                  noteInput.focus();
                },
              },
              h('span', { text: a.title }),
              h('span', { class: 'hint', text: ` · ${a.pen_name}` }),
            ),
          ),
        );
      }
      results.hidden = !found.length;
      input.setAttribute('aria-expanded', String(!results.hidden));
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Enter') {
        e.preventDefault();
        results.querySelector('button')?.click();
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        results.querySelector('button')?.focus();
      }
    });
    results.addEventListener('keydown', (e) => {
      const items = [...results.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') (e.preventDefault(), items[Math.min(items.length - 1, i + 1)]?.focus());
      if (e.key === 'ArrowUp') (e.preventDefault(), i <= 0 ? input.focus() : items[i - 1].focus());
      if (e.key === 'Escape') (close(), input.focus());
    });

    const remove = h('button', {
      type: 'button',
      class: 'icon-button small conn-remove',
      'aria-label': t('Remove this connection'),
      text: '×',
      onclick: () => {
        rows.splice(rows.indexOf(row), 1);
        row.el.remove();
        addButton.focus();
        onChange();
      },
    });
    kindSelect.addEventListener('change', () => {
      row.el.dataset.kind = kindSelect.value;
      onChange();
    });
    Object.assign(row, {
      kindSelect,
      input,
      noteInput,
      el: h('li', { class: 'conn-row', dataset: { kind: kindSelect.value } }, kindSelect, pieceBox, remove, noteInput),
    });
    rows.push(row);
    list.append(row.el);
    if (id && byId.has(id)) choose(id);
    if (focus) kindSelect.focus();
  }

  for (const c of initial) addRow(c);
  addButton.addEventListener('click', () => {
    if (rows.length >= L.flows) return;
    addRow({}, { focus: true });
  });

  return {
    err,
    addButton,
    /** Rows with a piece chosen. */
    value: () => rows.filter((r) => r.id).map((r) => ({ id: r.id, kind: r.kindSelect.value, note: r.noteInput.value.trim() })),
    draft: () => rows.map((r) => ({ id: r.id, kind: r.kindSelect.value, note: r.noteInput.value })),
    problems() {
      const out = [];
      if (rows.some((r) => r.id && !r.kindSelect.value)) out.push({ field: 'connections', message: t('Choose a type for each connection.') });
      if (rows.some((r) => !r.id && r.input.value.trim())) out.push({ field: 'connections', message: t('Choose a piece from the search results for each connection, or remove the row.') });
      if (rows.filter((r) => r.id).length > L.flows) out.push({ field: 'connections', message: t('At most {n} connections.', { n: L.flows }) });
      return out.slice(0, 1);
    },
    el: h(
      'fieldset',
      { class: 'field connections', dataset: { field: 'connections' } },
      h('legend', { text: t('Connections') }),
      h('p', {
        class: 'hint',
        text: articles.length
          ? t('Link your piece to others on the map. A critique, comment or building on draws a path with an arrow from that piece to yours; related ideas are joined without one. Readers find them listed after your references.')
          : t('There are no published pieces to connect to yet.'),
      }),
      list,
      addButton,
      err,
    ),
  };
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * The references editor: numbered rows of title + address (+ optional note).
 * The numbers are what the body cites as [1], [2], ...
 */
function referenceEditor(initial, L, onChange) {
  const list = h('ol', { class: 'ref-rows' });
  const err = h('p', { class: 'field-error', hidden: true });
  const rows = [];

  const renumber = () => rows.forEach((r, i) => (r.num.textContent = `[${i + 1}]`));
  const add = (ref = {}, focus = false) => {
    const title = h('input', { type: 'text', class: 'ref-title-input', maxlength: L.refTitle + 20, placeholder: t('Title, e.g. “Bush, As We May Think (1945)”'), 'aria-label': t('Reference title') });
    const url = h('input', { type: 'text', class: 'ref-url-input', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: t('https://… (a page or a PDF) or a DOI, 10.1038/…'), 'aria-label': t('Reference address') });
    const note = h('input', { type: 'text', class: 'note-input', maxlength: L.note, placeholder: t('What this piece takes from it (optional)'), 'aria-label': t('Reference note') });
    const kind = h('span', { class: 'ref-kind', 'aria-live': 'polite' });
    title.value = ref.title || '';
    url.value = ref.url || '';
    note.value = ref.note || '';
    const showKind = () => {
      const parsed = url.value.trim() ? normaliseSourceUrl(url.value) : null;
      kind.textContent = !parsed ? '' : parsed.error ? `✗ ${t(parsed.error)}` : describeSource({ url: parsed.value, kind: parsed.kind });
      kind.classList.toggle('warn', Boolean(parsed?.error));
    };
    url.addEventListener('input', showKind);
    showKind();
    const row = { num: h('span', { class: 'ref-n' }), title, url, note };
    row.el = h(
      'li',
      {},
      h(
        'div',
        { class: 'picked-head' },
        row.num,
        h('div', { class: 'ref-row-actions' },
          h('button', { type: 'button', class: 'icon-button small', 'aria-label': t('Move up'), text: '↑', onclick: () => move(row, -1) }),
          h('button', { type: 'button', class: 'icon-button small', 'aria-label': t('Remove this reference'), text: '×', onclick: () => remove(row) }),
        ),
      ),
      title,
      url,
      kind,
      note,
    );
    rows.push(row);
    list.append(row.el);
    renumber();
    if (focus) title.focus();
  };
  const remove = (row) => {
    rows.splice(rows.indexOf(row), 1);
    row.el.remove();
    renumber();
    onChange();
  };
  const move = (row, by) => {
    const i = rows.indexOf(row);
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
    list.insertBefore(rows[Math.min(i, j)].el, rows[Math.max(i, j)].el);
    renumber();
    onChange();
  };
  for (const r of initial) add(r);

  const addButton = h('button', { type: 'button', class: 'button small', text: t('+ Add a reference'), onclick: () => add({}, true) });
  const value = () =>
    rows
      .map((r) => ({ title: r.title.value.trim(), url: r.url.value.trim(), note: r.note.value.trim() }))
      .filter((r) => r.title || r.url || r.note);
  const problems = () => {
    const out = [];
    const seen = new Map();
    value().forEach((r, i) => {
      const n = i + 1;
      if (!r.title) out.push({ field: 'references', message: t('Reference {n} needs a title.', { n }) });
      const parsed = normaliseSourceUrl(r.url);
      if (parsed.error) out.push({ field: 'references', message: `${t('Reference {n}:', { n })} ${t(parsed.error)}` });
      else if (seen.has(parsed.value)) out.push({ field: 'references', message: t('References {a} and {b} are the same source.', { a: seen.get(parsed.value), b: n }) });
      else seen.set(parsed.value, n);
    });
    if (out.length > 1) return [{ field: 'references', message: out.map((p) => p.message).join(' ') }];
    if (value().length > L.refs) out.push({ field: 'references', message: t('At most {n} references.', { n: L.refs }) });
    return out;
  };

  const el = h(
    'div',
    { class: 'field references-field', dataset: { field: 'references' } },
    h('label', { text: t('References (optional)') }),
    h('p', { class: 'hint', text: t('Sources this piece draws on: a web page, a PDF or a DOI. They appear as small marks beside your piece on the map, and readers can open them. Cite them in the body as [1], [2].') }),
    list,
    h('div', {}, addButton),
    err,
  );
  return { el, err, addButton, value, problems };
}
