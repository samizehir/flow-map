// The reader's herd: one animal for every piece they have read to the end.
// Kept in this browser (localStorage). If the reader links it with a passphrase,
// it is also kept on the site under a key derived from that passphrase, so it
// follows them to other devices; the passphrase itself never leaves the browser.

import { api } from './api.js';
import { storage } from './dom.js';
import { hash32 } from './graph.js';
import { computeHerdKey } from './tripcode.js';

const local = storage('localStorage');
const HERD = 'tf-herd';
const LINK = 'tf-herd-link';

export const ANIMALS = ['sheep', 'cow', 'goat'];
/** Each piece always gives the same kind of animal. */
export const animalFor = (id) => ANIMALS[hash32(id, 0x6a09e667) % ANIMALS.length];

const parse = (text) => {
  try {
    const v = JSON.parse(text);
    return v && Array.isArray(v.read) ? { read: v.read.filter((x) => typeof x === 'string'), at: v.at || null } : null;
  } catch {
    return null;
  }
};

export function createHerd({ siteSalt, onChange = () => {} }) {
  let data = parse(local.get(HERD)) || { read: [], at: null };
  let key = local.get(LINK);
  let timer = null;

  const save = () => local.set(HERD, JSON.stringify(data));

  function take(remote) {
    const before = data.read.length;
    const seen = new Set(data.read);
    for (const id of remote.read || []) if (!seen.has(id)) data.read.push(id);
    if (!data.at && remote.at) data.at = remote.at;
    save();
    if (data.read.length !== before) onChange();
  }

  /** Quietly send the herd to the site, if linked (debounced). */
  function sync() {
    if (!key) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        take(await api.herd.sync({ key, read: data.read, at: data.at }));
      } catch {
        /* offline or rate-limited: the next change tries again */
      }
    }, 800);
  }

  return {
    get count() {
      return data.read.length;
    },
    get at() {
      return data.at;
    },
    get linked() {
      return Boolean(key);
    },
    animals: () => data.read.map((id) => ({ id, kind: animalFor(id) })),
    hasRead: (id) => data.read.includes(id),

    /** A piece read to the end: returns the new animal, or null if it was already in the herd. */
    addRead(id) {
      if (data.read.includes(id)) return null;
      data.read.push(id);
      save();
      sync();
      onChange();
      return { id, kind: animalFor(id) };
    },

    /** Where the shepherd stands: { kind: 'article' | 'village', id }. */
    setAt(at) {
      data.at = at;
      save();
      sync();
    },

    /** Link with a passphrase: merges this browser's herd with the one kept on the site. */
    async link(passphrase) {
      const k = await computeHerdKey(siteSalt, passphrase);
      const remote = await api.herd.sync({ key: k, read: data.read, at: data.at });
      key = k;
      local.set(LINK, k);
      take(remote);
      onChange();
    },

    /** Stop syncing from this browser (the herd here stays). */
    unlink() {
      key = null;
      local.remove(LINK);
      onChange();
    },

    /** Delete the copy kept on the site, then unlink. */
    async forgetOnSite() {
      if (key) await api.herd.forget({ key });
      this.unlink();
    },

    /** Start again with no animals (and unlink, or the old herd would sync straight back). */
    reset() {
      data = { read: [], at: null };
      save();
      this.unlink();
    },
  };
}
