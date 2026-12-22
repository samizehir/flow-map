// The reader's shepherd: their herd (one animal for every piece read to the
// end), where they stand, and their outfit. Kept in this browser. A shepherd
// who creates an account or logs in (a username and passphrase) also has them
// kept on the site, so they follow them to any device where they log in.

import { api } from './api.js';
import { storage } from './dom.js';
import { hash32 } from './graph.js';
import { DEFAULT_OUTFIT, cleanOutfit } from './outfit.js';

const local = storage('localStorage');
const HERD = 'tf-herd'; // { read, at, outfit }
const ACCOUNT = 'tf-shepherd'; // { username, signature, key }
local.remove('tf-herd-link'); // herds linked by a separate passphrase, before accounts

export const ANIMALS = ['sheep', 'cow', 'goat'];
/** Each piece always gives the same kind of animal. */
export const animalFor = (id) => ANIMALS[hash32(id, 0x6a09e667) % ANIMALS.length];

const KEY_RE = /^[0-9a-f]{64}$/;

function parseHerd(text) {
  try {
    const v = JSON.parse(text);
    if (!v || !Array.isArray(v.read)) return null;
    return { read: v.read.filter((x) => typeof x === 'string'), at: v.at || null, outfit: cleanOutfit(v.outfit) };
  } catch {
    return null;
  }
}

function parseAccount(text) {
  try {
    const v = JSON.parse(text);
    return v && typeof v.username === 'string' && KEY_RE.test(v.key) ? { username: v.username, signature: String(v.signature || ''), key: v.key } : null;
  } catch {
    return null;
  }
}

const fresh = () => ({ read: [], at: null, outfit: { ...DEFAULT_OUTFIT } });

/**
 * onChange(event): after anything changes. event.loggedOut is set when the
 * site no longer recognises this browser's login (the account was deleted, or
 * its passphrase changed), so the page can say so.
 */
export function createHerd({ onChange = () => {} } = {}) {
  let data = parseHerd(local.get(HERD)) || fresh();
  let account = parseAccount(local.get(ACCOUNT));
  let outfitDirty = false; // changed here since the last sync
  let timer = null;

  const save = () => local.set(HERD, JSON.stringify(data));
  const saveAccount = () => (account ? local.set(ACCOUNT, JSON.stringify(account)) : local.remove(ACCOUNT));

  // Another tab logged in or out, or added an animal: show the same here.
  window.addEventListener('storage', (e) => {
    if (e.key !== HERD && e.key !== ACCOUNT && e.key !== null) return;
    data = parseHerd(local.get(HERD)) || fresh();
    account = parseAccount(local.get(ACCOUNT));
    onChange({});
  });

  /** Takes the account as the site has it: everything read on any device, and its outfit. */
  function take(remote, { outfit = !outfitDirty } = {}) {
    const seen = new Set(data.read);
    for (const id of remote.read || []) if (!seen.has(id)) data.read.push(id);
    if (!data.at && remote.at) data.at = remote.at;
    if (outfit && remote.outfit) data.outfit = cleanOutfit(remote.outfit);
    if (remote.signature && account) account.signature = remote.signature;
    save();
    saveAccount();
  }

  function dropLogin() {
    account = null;
    saveAccount();
    onChange({ loggedOut: true });
  }

  async function syncNow() {
    if (!account) return;
    const sendOutfit = outfitDirty;
    try {
      const remote = await api.account.sync({
        username: account.username,
        key: account.key,
        read: data.read,
        at: data.at,
        ...(sendOutfit ? { outfit: data.outfit } : {}),
      });
      if (sendOutfit) outfitDirty = false;
      take(remote);
      onChange({});
    } catch (err) {
      if (err.status === 403 || err.status === 404) dropLogin();
      /* offline or rate-limited: the next change tries again */
    }
  }

  /** Quietly send the herd to the site, if logged in (debounced). */
  function sync() {
    if (!account) return;
    clearTimeout(timer);
    timer = setTimeout(syncNow, 800);
  }

  function adopt(view) {
    account = { username: view.username, signature: view.signature, key: view.key };
    take(view, { outfit: true });
    outfitDirty = false;
    onChange({});
  }

  return {
    get count() {
      return data.read.length;
    },
    get at() {
      return data.at;
    },
    get outfit() {
      return { ...data.outfit };
    },
    /** The logged-in shepherd ({ username, signature, key }), or null for a guest. */
    get account() {
      return account ? { ...account } : null;
    },
    animals: () => data.read.map((id) => ({ id, kind: animalFor(id) })),
    hasRead: (id) => data.read.includes(id),

    /** A piece read to the end: returns the new animal, or null if it was already in the herd. */
    addRead(id) {
      if (data.read.includes(id)) return null;
      data.read.push(id);
      save();
      sync();
      onChange({});
      return { id, kind: animalFor(id) };
    },

    /** Where the shepherd stands: { kind: 'article' | 'village', id }. */
    setAt(at) {
      data.at = at;
      save();
      sync();
    },

    setOutfit(outfit) {
      data.outfit = cleanOutfit(outfit);
      outfitDirty = true;
      save();
      sync();
      onChange({});
    },

    /** Creates an account with this browser's herd and outfit. */
    async register(username, passphrase) {
      adopt(await api.account.register({ username, passphrase, read: data.read, at: data.at, outfit: data.outfit }));
    },

    /** Logs in: this browser's herd joins the account's, and the account's outfit is worn. */
    async login(username, passphrase) {
      adopt(await api.account.login({ username, passphrase, read: data.read, at: data.at }));
    },

    /** After a signed submission: the site created (or matched) the shepherd, so stay logged in as them. */
    adopt(shepherd) {
      if (!shepherd?.username || !KEY_RE.test(shepherd.key || '')) return;
      account = { username: shepherd.username, signature: shepherd.signature || '', key: shepherd.key };
      saveAccount();
      outfitDirty = true; // the account is new or was just matched: send this browser's outfit and herd
      onChange({}); // the shepherd button now shows the username
      syncNow();
    },

    /** Fetch what other devices have added (on page load). */
    refresh: () => syncNow(),

    /** Log out of this browser: the herd here goes too (it stays on the site, under the account). */
    logout() {
      clearTimeout(timer);
      account = null;
      data = fresh();
      outfitDirty = false;
      saveAccount();
      save();
      onChange({});
    },

    /** Deletes the account on the site, then logs out here. */
    async deleteAccount() {
      if (!account) return;
      await api.account.remove({ username: account.username, key: account.key });
      this.logout();
    },

    /** A guest starts again with no animals. */
    reset() {
      data = { ...fresh(), outfit: data.outfit };
      save();
      onChange({});
    },
  };
}
