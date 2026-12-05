// Prior and onward flows as pop-ups on the map, around the shepherd (or the
// selected piece in the network view), each placed roughly towards the piece it
// leads to and pointing at it. They replace the lists that used to sit in the
// article. Built from text nodes only.

import { h, clear } from './dom.js';

const REACH = 96; // how far from the anchor a pop-up sits, in screen pixels

export function createFlowPopups(container, { onSelect }) {
  const box = h('div', { class: 'flow-popups', role: 'group', 'aria-label': 'How this piece connects', hidden: true });
  container.append(box);
  let items = [];
  let summary = null;

  /**
   * up / down: [{ id, title, note }]  (direct prior and onward pieces)
   * moreUp / moreDown: how many further pieces lie up- and downstream
   * loops: whether ideas flowing out come back
   */
  function set(data) {
    clear(box);
    items = [];
    summary = null;
    if (!data) {
      box.hidden = true;
      return;
    }
    const make = (entry, kind) => {
      const arrow = h('span', { class: 'fp-arrow', 'aria-hidden': 'true', text: '➜' });
      const el = h(
        'button',
        {
          type: 'button',
          class: `flow-pop flow-pop-${kind}`,
          dataset: { id: entry.id },
          'aria-label': `${kind === 'up' ? 'Prior flow' : 'Onward flow'}: ${entry.title}${entry.note ? `. ${entry.note}` : ''}`,
          onclick: () => onSelect(entry.id),
        },
        arrow,
        h(
          'span',
          { class: 'fp-text' },
          h('span', { class: 'fp-kind', text: kind === 'up' ? 'prior' : 'onward' }),
          h('span', { class: 'fp-title', text: entry.title }),
          entry.note ? h('span', { class: 'fp-note', text: entry.note }) : null,
        ),
      );
      box.append(el);
      items.push({ id: entry.id, kind, el, arrow });
    };
    (data.up || []).forEach((e) => make(e, 'up'));
    (data.down || []).forEach((e) => make(e, 'down'));
    const bits = [];
    if (data.moreUp) bits.push(h('span', { class: 'fps-up', text: `+${data.moreUp} further upstream` }));
    if (data.moreDown) bits.push(h('span', { class: 'fps-down', text: `+${data.moreDown} further downstream` }));
    if (data.loops) bits.push(h('span', { class: 'fps-loop', text: '↻ ideas loop back here' }));
    if (!items.length && !bits.length) bits.push(h('span', { text: 'No flows yet: this piece stands alone.' }));
    summary = h('div', { class: 'flow-pop-summary' }, bits);
    box.append(summary);
    // Kept out of sight until the first layout puts them in place (so they never flash in a corner).
    box.classList.add('unplaced');
    box.hidden = false;
  }

  /**
   * Places the pop-ups. anchor: the shepherd (or selected piece) on screen;
   * targetOf(id): where that piece is on screen; area: the visible part of the map.
   */
  function layout(anchor, targetOf, area, { keepClear = { left: 18, right: 18, up: 18, down: 18 } } = {}) {
    if (box.hidden || !anchor) return;
    // In a narrow strip of map, pop-ups show just their title (the note stays in the label).
    box.classList.toggle('compact', area.w < 480);
    const reachFrom = Math.min(REACH, Math.max(64, area.w * 0.32));
    const m = 8;
    const left = area.x + m;
    const right = area.x + area.w - m;
    const top = area.y + m;
    const bottom = area.y + area.h - m;
    // Never cover the shepherd (or the selected piece) itself.
    const placed = [{ x: anchor.x - keepClear.left, y: anchor.y - keepClear.up, w: keepClear.left + keepClear.right, h: keepClear.up + keepClear.down }];
    const overlaps = (b) => placed.some((o) => b.x < o.x + o.w + 4 && o.x < b.x + b.w + 4 && b.y < o.y + o.h + 4 && o.y < b.y + b.h + 4);
    const clampBox = (b) => ({ ...b, x: Math.max(left, Math.min(right - b.w, b.x)), y: Math.max(top, Math.min(bottom - b.h, b.y)) });

    // Each pop-up heads off towards its piece; if that spot is taken, further out, then sideways.
    const withDir = items.map((it) => {
      const tgt = targetOf(it.id) || { x: anchor.x + (it.kind === 'up' ? -1 : 1), y: anchor.y };
      const dx = tgt.x - anchor.x;
      const dy = tgt.y - anchor.y;
      const len = Math.hypot(dx, dy) || 1;
      return { ...it, tgt, ux: dx / len, uy: dy / len };
    });
    withDir.sort((a, b) => Math.atan2(a.uy, a.ux) - Math.atan2(b.uy, b.ux));
    for (const it of withDir) {
      const w = it.el.offsetWidth;
      const hgt = it.el.offsetHeight;
      let b = null;
      for (let reach = reachFrom; reach < reachFrom + 220 && !b; reach += 16) {
        const c = clampBox({ x: anchor.x + it.ux * reach - w / 2, y: anchor.y + it.uy * reach - hgt / 2, w, h: hgt });
        if (!overlaps(c)) b = c;
      }
      for (let shift = 1; !b && shift < 12; shift++) {
        for (const sign of [1, -1]) {
          const c = clampBox({ x: anchor.x + it.ux * reachFrom - w / 2, y: anchor.y + it.uy * reachFrom - hgt / 2 + sign * shift * (hgt + 6), w, h: hgt });
          if (!overlaps(c)) {
            b = c;
            break;
          }
        }
      }
      if (!b) {
        // Still nowhere: scan the whole visible strip for the free spot nearest to where it wants to be.
        const want = { x: anchor.x + it.ux * reachFrom - w / 2, y: anchor.y + it.uy * reachFrom - hgt / 2 };
        let best = Infinity;
        for (let y = top; y <= bottom - hgt; y += 8)
          for (let x = left; x <= right - w; x += 8) {
            const c = { x, y, w, h: hgt };
            const d = Math.hypot(x - want.x, y - want.y);
            if (d < best && !overlaps(c)) {
              best = d;
              b = c;
            }
          }
      }
      b = b || clampBox({ x: anchor.x + it.ux * reachFrom - w / 2, y: anchor.y + it.uy * reachFrom - hgt / 2, w, h: hgt });
      placed.push(b);
      it.el.style.transform = `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px)`;
      // The arrow points at the piece itself, even when it is off screen.
      const angle = Math.atan2(it.tgt.y - (b.y + hgt / 2), it.tgt.x - (b.x + w / 2));
      // Turn the short way round from where the arrow last pointed (no full spins across ±180°).
      let deg = (angle * 180) / Math.PI;
      if (it.arrow.dataset.deg) {
        const was = Number(it.arrow.dataset.deg);
        deg = was + ((((deg - was) % 360) + 540) % 360) - 180;
      }
      it.arrow.dataset.deg = String(deg);
      it.arrow.style.transform = `rotate(${Math.round(deg)}deg)`;
    }
    // The summary sits just below the anchor, if there is room once the flows are placed.
    if (summary) {
      summary.style.display = '';
      const w = summary.offsetWidth;
      const hgt = summary.offsetHeight;
      const b = clampBox({ x: anchor.x - w / 2, y: anchor.y + keepClear.down + 6, w, h: hgt });
      if (overlaps(b)) summary.style.display = 'none';
      else {
        placed.push(b);
        summary.style.transform = `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px)`;
      }
    }
    if (box.classList.contains('unplaced')) {
      void box.offsetWidth; // take the first positions without sliding into them
      box.classList.remove('unplaced');
    }
  }

  return {
    set,
    layout,
    get open() {
      return !box.hidden;
    },
  };
}
