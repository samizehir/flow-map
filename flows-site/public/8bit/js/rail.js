// 8-bit copy of /js/rail.js: the same rail, with the sprite shepherd and animals.
// The reading rail: in place of the scrollbar, the reader's shepherd walks
// down the right edge of the article as they scroll. At the bottom waits the
// animal this piece gives ("+1"), which lights up when the shepherd gets there.
// Drag the shepherd, or click anywhere on the rail, to jump.

import { h, s, clear } from '/js/dom.js';
import { t } from '/js/i18n.js';
import { shepherdAvatar } from './shepherd.js';
import { animalGlyph } from './plateau.js';

export function createRail({ drawer, body }) {
  const done = h('div', { class: 'rail-done' });
  const thumb = h('div', { class: 'rail-thumb' });
  const goalLabel = h('span', { class: 'rail-goal-label', text: '+1' });
  const goalPic = h('span', { class: 'rail-goal-pic' });
  const goal = h('div', { class: 'rail-goal' }, goalLabel, goalPic);
  const rail = h('div', { class: 'read-rail', 'aria-hidden': 'true', hidden: true }, h('div', { class: 'rail-track' }), done, thumb, goal);
  drawer.append(rail);

  let progress = 0;
  let animalKind = '';
  let outfit = null;
  let walkTimer = null;

  // The track runs from 18px below the top of the rail to just above the goal.
  const track = () => {
    const height = rail.clientHeight;
    return { top: 18, length: Math.max(0, height - 18 - 54 - thumb.offsetHeight + 12) };
  };

  function place() {
    const t = track();
    thumb.style.transform = `translateY(${t.top - 12 + progress * t.length}px)`;
    done.style.height = `${progress * (rail.clientHeight - 18 - 54)}px`;
  }

  function scrollToPointer(e) {
    const box = rail.getBoundingClientRect();
    const t = track();
    const p = Math.max(0, Math.min(1, (e.clientY - box.top - t.top) / Math.max(1, t.length)));
    body.scrollTop = p * (body.scrollHeight - body.clientHeight);
  }

  rail.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    rail.setPointerCapture(e.pointerId);
    rail.classList.add('dragging');
    scrollToPointer(e);
  });
  rail.addEventListener('pointermove', (e) => {
    if (rail.hasPointerCapture(e.pointerId)) scrollToPointer(e);
  });
  const stop = (e) => {
    if (rail.hasPointerCapture?.(e.pointerId)) rail.releasePointerCapture(e.pointerId);
    rail.classList.remove('dragging');
  };
  rail.addEventListener('pointerup', stop);
  rail.addEventListener('pointercancel', stop);
  window.addEventListener('resize', () => !rail.hidden && place());

  return {
    /** A new piece: the animal it gives, and whether it is already in the herd. */
    show({ kind, owned }) {
      progress = 0;
      animalKind = kind;
      goal.classList.remove('is-waiting');
      clear(goalPic);
      goalPic.append(s('svg', { viewBox: '-5.25 -8.25 12 9', width: 26, height: 20, 'shape-rendering': 'crispEdges' }, animalGlyph({ x: 0, y: 0, kind, collar: true })));
      goal.classList.remove('is-reached');
      goal.classList.toggle('is-owned', Boolean(owned));
      goalLabel.textContent = owned ? '✓' : '+1';
      const name = t(kind);
      goal.title = owned ? t('This piece’s {animal} is already in your herd', { animal: name }) : t('Read to the end: +1 {animal}', { animal: name });
      rail.hidden = false;
      requestAnimationFrame(place);
    },
    hide() {
      rail.hidden = true;
    },
    setProgress(p) {
      if (Math.abs(p - progress) > 0.001) {
        rail.classList.add('is-walking');
        clearTimeout(walkTimer);
        walkTimer = setTimeout(() => rail.classList.remove('is-walking'), 260);
      }
      progress = Math.max(0, Math.min(1, p));
      place();
    },
    /** Reached the end faster than a reading pace: the animal waits for the time to catch up. */
    wait(on) {
      goal.classList.toggle('is-waiting', on);
      if (on) goal.title = t('The {animal} joins readers going under 333 words a minute: stay a little longer', { animal: t(animalKind) });
    },
    /** The end of the piece: the goal lights up (with "+1" if a new animal joined). */
    reach({ added }) {
      if (added) goalLabel.textContent = '+1';
      goal.classList.add('is-reached');
    },
    setOutfit(next) {
      outfit = next;
      clear(thumb);
      thumb.append(shepherdAvatar(outfit, { size: 24 }));
      place();
    },
    get element() {
      return rail;
    },
  };
}
