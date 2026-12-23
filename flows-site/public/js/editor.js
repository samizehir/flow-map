// The map editor, for the admin only: open the map at /?edit in the tab where
// the admin key was entered on /admin. There is one map: classic and 8-bit are
// two looks of the same pieces, positions, rivers and themes. The 8-bit /
// Classic switch in the top bar changes the look while editing, and unsaved
// changes come along (kept in this tab's sessionStorage until saved or discarded).
//
//   Move pieces   drag a piece to place it by hand; it stays there for every
//                 reader. Double-click a placed piece to let the layout place it again.
//   Paint a river choose a theme, then drag across the map: the river is named
//                 after the theme, and pieces tagged with the theme settle in its
//                 valley. Painting again replaces that theme's river.
//   Erase a river click a painted river.
//
// Nothing changes for readers until Save. The map document and its rules are in
// lib/mapdoc.js; the admin key never leaves this tab's sessionStorage.

import { api } from './api.js';
import { h, clear, append, storage } from './dom.js';
import { simplifyPath } from './terrain.js';

const copy = (doc) => JSON.parse(JSON.stringify(doc));
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('');
const round = (v) => Math.round(v * 10) / 10;

// Unsaved work, carried across the switch between the two looks (same tab only).
const session = storage('sessionStorage');
const DRAFT = 'tf-map-draft';
function readDraft(rev) {
  try {
    const draft = JSON.parse(session.get(DRAFT) || 'null');
    return draft && draft.rev === rev ? draft : null; // a draft of an older map is dropped
  } catch {
    return null;
  }
}

/**
 *   map: from createMap()      key: the admin key
 *   showPlateaus(): switch the map to the plateau layer (rivers are drawn there)
 *   onSaved(doc): after a save, with the saved document
 *   adminHref: where "Back to admin" goes
 */
export async function openEditor({ map, key, showPlateaus = () => {}, onSaved = () => {}, adminHref = '/admin' }) {
  let saved = await api.admin.map(key);
  const draft = readDraft(saved.rev);
  let doc = draft ? draft.doc : copy(saved);
  let tool = 'move';
  let theme = draft?.theme || doc.themes.find((t) => !doc.rivers.some((r) => r.theme === t.id))?.id || doc.themes[0]?.id || '';
  let status = draft ? 'Your unsaved changes are still here.' : '';

  const panel = h('section', { class: 'map-editor', 'aria-label': 'Map editor' });
  document.body.append(panel);
  document.body.classList.add('is-editing-map');

  const dirty = () => JSON.stringify(doc) !== JSON.stringify(saved);
  const keepDraft = () => (dirty() ? session.set(DRAFT, JSON.stringify({ rev: saved.rev, doc, tool, theme })) : session.remove(DRAFT));
  // Switching looks (the 8-bit / Classic button) takes the unsaved changes along: no warning then.
  let switchingLook = false;
  document.addEventListener(
    'click',
    (e) => {
      if (e.target.closest?.('[data-look]')) {
        keepDraft();
        switchingLook = true;
      }
    },
    true,
  );
  window.addEventListener('beforeunload', (e) => {
    if (dirty() && !switchingLook) e.preventDefault();
  });

  function changed({ relayout = true, animate = true } = {}) {
    status = '';
    if (relayout) map.setMapDoc(doc, { animate });
    keepDraft();
    render();
  }

  const handlers = {
    tool,
    onPlace(id, p) {
      doc.positions[id] = [round(p.x), round(p.y)];
      changed({ relayout: false });
    },
    onRelease(id) {
      delete doc.positions[id];
      changed();
    },
    onPaint(points) {
      if (!theme) {
        status = 'Add a theme first: the river is named after it.';
        return render();
      }
      let pts = simplifyPath(points, 1.5);
      while (pts.length > 400) pts = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1);
      doc.rivers = doc.rivers.filter((r) => r.theme !== theme);
      doc.rivers.push({ id: newId(), theme, points: pts.map((q) => [round(q.x), round(q.y)]) });
      changed();
    },
    onErase(riverId) {
      doc.rivers = doc.rivers.filter((r) => r.id !== riverId);
      changed();
    },
  };
  map.setEditing(handlers);
  map.setMapDoc(doc, { animate: false });
  if (draft?.tool && draft.tool !== 'move') setTool(draft.tool);

  function setTool(next) {
    tool = next;
    map.setTool(next);
    if (next !== 'move') showPlateaus();
    render();
  }

  function addTheme(input) {
    const name = input.value.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!name) return;
    if (doc.themes.some((t) => t.name === name)) {
      status = `There is already a theme called “${name}”.`;
      return render();
    }
    const id = newId();
    doc.themes.push({ id, name });
    theme = id;
    changed({ relayout: false });
  }

  async function save() {
    status = 'Saving…';
    render();
    try {
      saved = await api.admin.saveMap(key, doc);
      doc = copy(saved);
      session.remove(DRAFT);
      status = 'Saved. Readers see the new map within a minute.';
      onSaved(saved);
    } catch (err) {
      status = err.message;
    }
    render();
  }

  function render() {
    clear(panel);
    const placed = Object.keys(doc.positions).length;
    const riverOf = (id) => doc.rivers.find((r) => r.theme === id);
    const radio = (id, label) =>
      h('label', { class: ['me-tool', tool === id && 'is-on'] }, h('input', { type: 'radio', name: 'me-tool', value: id, checked: tool === id, onchange: () => setTool(id) }), label);
    const newTheme = h('input', { type: 'text', maxlength: 32, placeholder: 'a new theme, e.g. cities', 'aria-label': 'New theme' });
    newTheme.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTheme(newTheme);
      }
    });
    append(
      panel,
      h('h2', { text: 'Map editor' }),
      h('div', { class: 'me-tools', role: 'radiogroup', 'aria-label': 'Tool' }, radio('move', 'Move pieces'), radio('paint', 'Paint a river'), radio('erase', 'Erase a river')),
      tool === 'move'
        ? h('p', { class: 'hint', text: 'Drag a piece to place it; it stays there for every reader. Double-click a placed piece to let the layout place it again.' })
        : null,
      tool === 'paint'
        ? [
            doc.themes.length
              ? h(
                  'label',
                  { class: 'me-row' },
                  'River for ',
                  h(
                    'select',
                    { onchange: (e) => ((theme = e.target.value), render()) },
                    doc.themes.map((t) => h('option', { value: t.id, selected: t.id === theme, text: riverOf(t.id) ? `${t.name} (repaint)` : t.name })),
                  ),
                )
              : null,
            h('div', { class: 'me-row' }, newTheme, h('button', { type: 'button', class: 'button small', text: 'Add theme', onclick: () => addTheme(newTheme) })),
            h('p', { class: 'hint', text: 'Drag across the map to paint the river. It is named after the theme, and pieces tagged with the theme settle in its valley. Painting again replaces it.' }),
          ]
        : null,
      tool === 'erase' ? h('p', { class: 'hint', text: 'Click a painted river to remove it. Its theme stays.' }) : null,
      h(
        'label',
        { class: 'me-row me-check' },
        h('input', {
          type: 'checkbox',
          checked: doc.autoRivers !== false,
          onchange: (e) => {
            doc.autoRivers = e.target.checked;
            changed({ animate: false });
          },
        }),
        'The map’s own rivers too',
      ),
      h(
        'div',
        { class: 'me-row' },
        h('span', { class: 'me-count', text: `${placed} placed by hand · ${doc.rivers.length} river${doc.rivers.length === 1 ? '' : 's'}` }),
        h('button', {
          type: 'button',
          class: 'link-button',
          text: 'Pin all where they are',
          onclick: () => {
            doc.positions = Object.fromEntries(map.positions().map((p) => [p.id, [round(p.x), round(p.y)]]));
            changed({ animate: false });
          },
        }),
        placed
          ? h('button', {
              type: 'button',
              class: 'link-button',
              text: 'Release all',
              onclick: () => {
                if (!window.confirm('Let the layout place every piece again?')) return;
                doc.positions = {};
                changed();
              },
            })
          : null,
      ),
      h('p', {
        class: 'hint me-looks',
        text: `One map in two looks: the ${window.tfLook?.current() === '8bit' ? 'Classic' : '8-bit'} button above only changes how it is drawn. Unsaved changes come along.`,
      }),
      h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite', text: status || (dirty() ? 'Unsaved changes.' : 'No changes.') }),
      h(
        'div',
        { class: 'me-actions' },
        h('button', { type: 'button', class: 'button small primary', text: 'Save', disabled: !dirty(), onclick: save }),
        h('button', {
          type: 'button',
          class: 'button small',
          text: 'Discard changes',
          disabled: !dirty(),
          onclick: () => {
            doc = copy(saved);
            changed();
          },
        }),
        h('a', {
          class: 'link-button',
          href: adminHref,
          text: 'Back to admin',
          onclick: (e) => {
            if (dirty() && !window.confirm('Leave without saving your changes to the map?')) e.preventDefault();
            else {
              doc = copy(saved); // no second warning on the way out
              session.remove(DRAFT);
            }
          },
        }),
      ),
    );
  }
  render();
  return { panel };
}
