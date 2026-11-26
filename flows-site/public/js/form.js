// The article form, in three modes:
//   'new'          public submission (or instant publishing with the admin key)
//   'author-edit'  the author proposes an edit, proving ownership with pen name + passphrase
//   'admin-edit'   the admin edits anything

import { api, ApiError } from './api.js';
import { h, clear, storage } from './dom.js';
import { renderMarkdown } from './markdown.js';
import { computeSigKey, passphraseAdvice } from './tripcode.js';
import { mountTurnstile } from './turnstile.js';
import { search } from './graph.js';

const draftStore = storage('sessionStorage');
const DRAFT_KEY = 'tf-draft';
let uid = 0;

export function mountArticleForm(root, opts) {
  const { mode, article = null, articles = [], tagCounts = [], config, adminKey = null, onDone, onCancel } = opts;
  const L = config.limits;
  const isNew = mode === 'new';
  const isAuthor = mode === 'author-edit';
  const isAdminEdit = mode === 'admin-edit';
  const needsTurnstile = !adminKey && !isAdminEdit;
  clear(root);

  if (isNew && !config.submissionsOpen && !adminKey) {
    root.append(h('h1', { class: 'form-title', tabindex: '-1', text: 'Submissions are closed' }), h('p', { text: 'The site owner has paused new submissions. Please check back later.' }));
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
  pen.value = article ? article.pen_name : draft.pen_name || 'Anonymous';
  if (isAuthor) pen.readOnly = true;

  const pass = h('input', { type: 'password', name: 'passphrase', autocomplete: 'off', spellcheck: 'false' });
  const passAdvice = h('p', { class: 'hint advice', 'aria-live': 'polite' });
  const markOut = h('span', { class: 'mark-preview', 'aria-live': 'polite' });
  pass.addEventListener('input', () => {
    passAdvice.textContent = passphraseAdvice(pass.value);
    markOut.textContent = '';
  });
  const showPass = h('button', {
    type: 'button',
    class: 'link-button',
    text: 'Show',
    onclick: () => {
      pass.type = pass.type === 'password' ? 'text' : 'password';
      showPass.textContent = pass.type === 'password' ? 'Show' : 'Hide';
    },
  });
  const previewMark = h('button', {
    type: 'button',
    class: 'link-button',
    text: 'Preview my mark',
    onclick: async () => {
      if (!pass.value.trim()) return (markOut.textContent = 'Enter a passphrase first.');
      markOut.textContent = '…';
      try {
        const { signature } = await api.sign(await computeSigKey(config.siteSalt, pen.value, pass.value));
        markOut.textContent = `◆${signature}`;
      } catch (err) {
        markOut.textContent = err.message;
      }
    },
  });

  const summary = h('textarea', { name: 'summary', rows: 3, maxlength: L.summary + 40 });
  summary.value = initial.summary || '';

  const link = h('input', { type: 'url', name: 'external_url', inputmode: 'url', placeholder: 'https://…', autocomplete: 'off' });
  link.value = initial.external_url || '';

  const tags = h('input', { type: 'text', name: 'tags', autocomplete: 'off', placeholder: 'e.g. cities, walking, memory' });
  tags.value = (initial.tags || []).join(', ');
  const tagSuggest = h('div', { class: 'tag-suggest', 'aria-label': 'Existing tags' });
  const refreshTags = () => {
    clear(tagSuggest);
    const parts = tags.value.split(',');
    const partial = parts[parts.length - 1].trim().toLowerCase();
    const chosen = new Set(parts.slice(0, -1).map((p) => p.trim().toLowerCase()));
    const options = tagCounts.filter(({ tag }) => !chosen.has(tag) && tag !== partial && (!partial || tag.includes(partial))).slice(0, 10);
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
  tags.addEventListener('input', refreshTags);
  refreshTags();

  const selfId = article?.id;
  const pickable = articles.filter((a) => a.id !== selfId);
  const buildsOn = flowPicker('builds_on', pickable, article?.builds_on || draft.builds_on || [], L.note);
  const feedsInto = flowPicker('feeds_into', pickable, article?.feeds_into || draft.feeds_into || [], L.note);
  errors.set('builds_on', { err: buildsOn.err, control: buildsOn.input });
  errors.set('feeds_into', { err: feedsInto.err, control: feedsInto.input });

  const body = h('textarea', { name: 'body', rows: 16, class: 'body-input', spellcheck: 'true' });
  body.value = initial.body || '';
  const preview = h('div', { class: 'prose body-preview', hidden: true });
  const writeTab = h('button', { type: 'button', role: 'tab', 'aria-selected': 'true', class: 'tab', text: 'Write' });
  const previewTab = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false', class: 'tab', text: 'Preview' });
  const setTab = (showPreview) => {
    writeTab.setAttribute('aria-selected', String(!showPreview));
    previewTab.setAttribute('aria-selected', String(showPreview));
    body.hidden = showPreview;
    preview.hidden = !showPreview;
    if (showPreview) {
      clear(preview);
      preview.append(body.value.trim() ? renderMarkdown(body.value) : h('p', { class: 'hint', text: 'Nothing to preview yet.' }));
    }
  };
  writeTab.addEventListener('click', () => setTab(false));
  previewTab.addEventListener('click', () => setTab(true));

  // --- layout ----------------------------------------------------------------

  const heading = h('h1', {
    class: 'form-title',
    tabindex: '-1',
    text: isNew ? 'Submit a piece' : isAuthor ? 'Edit your piece' : `Edit: ${article.title}`,
  });

  const intro = isNew
    ? h('p', { class: 'lede', text: adminKey ? 'Admin key found in this tab: this piece will be published straight away.' : 'No account or email needed. Pieces appear on the map once the site owner approves them.' })
    : isAuthor
      ? h('p', { class: 'lede' }, 'Enter the passphrase you signed this piece with ', h('strong', { class: 'mark', text: `◆${article.signature}` }), '. Your edit replaces the published version once the site owner approves it.')
      : null;

  const passField = isAdminEdit
    ? null
    : field('passphrase', isAuthor ? 'Passphrase' : 'Signature passphrase (optional)', pass, {
        hint: isAuthor
          ? 'The same passphrase you used when you submitted it.'
          : 'Use the same passphrase each time to prove later pieces are yours, and to edit or withdraw this one later. It never leaves your browser and is never stored.',
        required: isAuthor,
      });
  if (passField) {
    passField.querySelector('input').after(h('div', { class: 'inline-actions' }, showPass, isNew && config.signing ? previewMark : null, markOut));
    passField.append(passAdvice);
    if (isNew && !config.signing) passField.append(h('p', { class: 'hint warn', text: 'Signatures are not set up on this site yet, so leave this empty for now.' }));
  }

  const turnstileBox = h('div', { class: 'turnstile-box' });
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const submit = h('button', { type: 'submit', class: 'button primary', text: isNew ? (adminKey ? 'Publish' : 'Submit') : isAuthor ? 'Send edit for approval' : 'Save changes' });
  const cancel = onCancel ? h('button', { type: 'button', class: 'button', text: 'Cancel', onclick: onCancel }) : null;
  const withdraw = isAuthor
    ? h('button', { type: 'button', class: 'button danger', text: 'Withdraw this piece', onclick: () => doWithdraw() })
    : null;

  form.append(
    summaryBox,
    field('title', 'Title', title, { counter: L.title, required: true }),
    field('pen_name', 'Pen name', pen, { counter: isAuthor ? null : L.penName, required: true, hint: isAuthor ? 'Fixed: your mark depends on it.' : 'Any name you like. Choose a different one for each piece if you prefer.' }),
    passField,
    field('summary', 'Summary (optional)', summary, { counter: L.summary, hint: 'Shown when someone hovers over your piece on the map.' }),
    field('tags', 'Tags', tags, { hint: `Comma separated, up to ${L.tags}. Shared tags help related pieces sit together.` }),
    tagSuggest,
    buildsOn.el('Builds on', 'Earlier pieces whose ideas carry into this one. Each link can say how.'),
    feedsInto.el('Feeds into', 'Pieces already on the map that this one turns out to set up.'),
    h(
      'div',
      { class: 'field', dataset: { field: 'body' } },
      h('div', { class: 'body-head' }, h('label', { for: (body.id = `f-body-${++uid}`), text: 'Body' }), h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Body editor' }, writeTab, previewTab)),
      body,
      preview,
      h('p', { class: 'hint', text: 'Markdown: *italic*, **bold**, # heading, > quote, - list, [text](https://…). HTML and images are not shown. Up to 100 KB.' }),
      (() => {
        const err = h('p', { class: 'field-error', hidden: true });
        errors.set('body', { err, control: body });
        return err;
      })(),
    ),
    field('external_url', 'Or: link to where it lives (optional)', link, { hint: 'If the piece is published elsewhere, paste its https:// address. Then the body can be empty.' }),
    needsTurnstile ? turnstileBox : null,
    h('div', { class: 'form-actions' }, submit, cancel, withdraw),
    status,
  );
  root.append(heading, intro, form);

  const turnstile = needsTurnstile ? mountTurnstile(turnstileBox, config.turnstileSiteKey) : null;

  // --- drafts (new submissions only; kept for this tab only) -------------------

  function saveDraft() {
    if (!isNew) return;
    draftStore.set(
      DRAFT_KEY,
      JSON.stringify({ title: title.value, pen_name: pen.value, summary: summary.value, external_url: link.value, tags: tags.value.split(','), body: body.value, builds_on: buildsOn.value(), feeds_into: feedsInto.value() }),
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
    if (!title.value.trim()) list.push({ field: 'title', message: 'A title is required.' });
    if (title.value.trim().length > L.title) list.push({ field: 'title', message: `At most ${L.title} characters.` });
    if (pen.value.trim().length > L.penName) list.push({ field: 'pen_name', message: `At most ${L.penName} characters.` });
    if (summary.value.trim().length > L.summary) list.push({ field: 'summary', message: `At most ${L.summary} characters.` });
    if (bytes > L.bodyBytes) list.push({ field: 'body', message: 'The body is over 100 KB.' });
    if (!body.value.trim() && !link.value.trim()) list.push({ field: 'body', message: 'Write the piece here, or give a link to where it lives.' });
    if (link.value.trim() && !/^https:\/\//i.test(link.value.trim())) list.push({ field: 'external_url', message: 'The link must start with https://' });
    const tagList = tags.value.split(',').map((t) => t.trim()).filter(Boolean);
    if (new Set(tagList.map((t) => t.toLowerCase())).size > L.tags) list.push({ field: 'tags', message: `At most ${L.tags} tags.` });
    if (buildsOn.value().length + feedsInto.value().length > L.flows) list.push({ field: 'builds_on', message: `At most ${L.flows} connections in total.` });
    if (isAuthor && !pass.value.trim()) list.push({ field: 'passphrase', message: 'Enter your passphrase.' });
    return list;
  }

  async function authorProof() {
    const proof = {};
    if (pass.value.trim() && !isAdminEdit) proof.sig_key = await computeSigKey(config.siteSalt, pen.value, pass.value);
    if (needsTurnstile) {
      proof.turnstile_token = turnstile.token();
      if (!proof.turnstile_token) throw new ApiError('Please complete the spam check first.', 400);
    }
    return proof;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const local = localErrors();
    if (local.length) return showErrors(local, 'Please fix the highlighted fields.');
    showErrors([]);
    submit.disabled = true;
    status.textContent = isNew ? 'Sending…' : 'Saving…';
    try {
      const payload = {
        title: title.value,
        summary: summary.value,
        external_url: link.value,
        tags: tags.value.split(','),
        body: body.value,
        builds_on: buildsOn.value(),
        feeds_into: feedsInto.value(),
        ...(isAuthor ? {} : { pen_name: pen.value }),
        ...(await authorProof()),
      };
      let result;
      if (isNew) result = await api.submit(payload, adminKey);
      else if (isAuthor) result = await api.edit(article.id, payload, adminKey);
      else result = await api.admin.update(adminKey, article.id, payload);
      if (isNew) draftStore.remove(DRAFT_KEY);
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
    if (!pass.value.trim()) return showErrors([{ field: 'passphrase', message: 'Enter your passphrase to withdraw this piece.' }], 'Enter your passphrase first.');
    if (!window.confirm('Withdraw this piece? It will be removed from the map for good, along with every flow touching it.')) return;
    withdraw.disabled = true;
    try {
      await api.withdraw(article.id, await authorProof(), adminKey);
      clear(root);
      root.append(h('h1', { class: 'form-title', tabindex: '-1', text: 'Withdrawn' }), h('p', { text: 'The piece has been removed from the map.' }));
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
      done.append(h('h1', { class: 'form-title', tabindex: '-1', text: 'Published' }), h('p', { text: 'Your piece is on the map now.' }));
    } else if (result.status === 'revision_pending') {
      done.append(h('h1', { class: 'form-title', tabindex: '-1', text: 'Edit received' }), h('p', { text: 'It will replace the published version once the site owner approves it.' }));
    } else {
      done.append(
        h('h1', { class: 'form-title', tabindex: '-1', text: 'Received' }),
        h('p', { text: 'It will appear on the map once approved.' }),
        h('p', { class: 'hint' }, 'Its address will be ', h('code', { text: `${location.origin}/a/${result.id}` }), ' (it works once the piece is approved).'),
      );
    }
    if (result.signature) {
      done.append(h('p', {}, 'Signed ', h('strong', { class: 'mark', text: `◆${result.signature}` }), '. Use the same pen name and passphrase next time to get the same mark.'));
    }
    root.append(done);
    done.querySelector('h1').focus();
    onDone?.(result);
  }

  return heading;
}

/** A searchable multi-select of published articles, each with an optional "how" note. */
function flowPicker(name, articles, initial, noteLimit) {
  const byId = new Map(articles.map((a) => [a.id, a]));
  const chosen = new Map();
  const list = h('ul', { class: 'picked' });
  const results = h('ul', { class: 'picker-results', role: 'listbox', hidden: true });
  const input = h('input', { type: 'search', autocomplete: 'off', placeholder: articles.length ? 'Search the map by title, pen name or tag…' : 'No published pieces yet', disabled: !articles.length });
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'false');

  const add = (id, note = '') => {
    const a = byId.get(id);
    if (!a || chosen.has(id)) return;
    const noteInput = h('input', { type: 'text', class: 'note-input', maxlength: noteLimit, placeholder: 'How does the idea carry over? (optional)', 'aria-label': `How ${a.title} connects` });
    noteInput.value = note || '';
    const row = h(
      'li',
      {},
      h('div', { class: 'picked-head' }, h('span', { class: 'picked-title', text: a.title }), h('button', { type: 'button', class: 'icon-button small', 'aria-label': `Remove ${a.title}`, text: '×', onclick: () => (chosen.delete(id), row.remove()) })),
      noteInput,
    );
    chosen.set(id, noteInput);
    list.append(row);
  };
  for (const f of initial) add(f.id, f.note);

  const close = () => {
    results.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  };
  input.addEventListener('input', () => {
    clear(results);
    const found = search(articles, input.value, 6).filter((a) => !chosen.has(a.id));
    for (const a of found) {
      results.append(
        h(
          'li',
          { role: 'option' },
          h('button', {
            type: 'button',
            class: 'picker-option',
            onclick: () => {
              add(a.id);
              input.value = '';
              close();
              input.focus();
            },
          }, h('span', { text: a.title }), h('span', { class: 'hint', text: ` · ${a.pen_name}` })),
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

  const err = h('p', { class: 'field-error', hidden: true });
  return {
    err,
    input,
    value: () => [...chosen].map(([id, noteInput]) => ({ id, note: noteInput.value.trim() })),
    el(label, hint) {
      const id = `f-${name}-${++uid}`;
      input.id = id;
      return h('div', { class: 'field picker', dataset: { field: name } }, h('label', { for: id, text: label }), h('p', { class: 'hint', text: hint }), list, h('div', { class: 'picker-box' }, input, results), err);
    },
  };
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
