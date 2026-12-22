// The only module that talks to the backend. Swapping Cloudflare for another
// backend (e.g. Supabase) means reimplementing these functions and nothing else.

import { storage } from './dom.js';

const session = storage('sessionStorage');
const ADMIN_KEY = 'tf-admin-key';

/** The admin key lives in sessionStorage only: it is forgotten when the tab closes. */
export const adminKey = {
  get: () => session.get(ADMIN_KEY),
  set: (key) => session.set(ADMIN_KEY, key),
  clear: () => session.remove(ADMIN_KEY),
};

export class ApiError extends Error {
  constructor(message, status, errors = []) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

async function request(method, path, { body, admin } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (admin) headers['x-admin-key'] = admin;
  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new ApiError('Could not reach the site. Check your connection and try again.', 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status}).`, res.status, data?.errors || []);
  return data;
}

const enc = encodeURIComponent;

export const api = {
  config: () => request('GET', '/api/config'),
  graph: ({ fresh = false } = {}) => request('GET', fresh ? `/api/graph?fresh=${Date.now()}` : '/api/graph'),
  article: (id) => request('GET', `/api/articles/${enc(id)}`),
  submit: (payload, admin) => request('POST', '/api/articles', { body: payload, admin }),
  edit: (id, payload, admin) => request('PATCH', `/api/articles/${enc(id)}`, { body: payload, admin }),
  withdraw: (id, payload, admin) => request('DELETE', `/api/articles/${enc(id)}`, { body: payload, admin }),
  sign: (sigKey) => request('POST', '/api/sign', { body: { sig_key: sigKey } }),

  // Shepherd accounts: a username and passphrase that carry the herd and outfit between devices.
  account: {
    register: (body) => request('POST', '/api/account/register', { body }),
    login: (body) => request('POST', '/api/account/login', { body }),
    sync: (body) => request('POST', '/api/account/sync', { body }),
    remove: (body) => request('DELETE', '/api/account', { body }),
  },

  admin: {
    status: (key) => request('GET', '/api/admin/status', { admin: key }),
    pending: (key) => request('GET', '/api/admin/pending', { admin: key }),
    list: (key, status) => request('GET', `/api/admin/articles?status=${enc(status)}`, { admin: key }),
    get: (key, id) => request('GET', `/api/admin/${enc(id)}`, { admin: key }),
    update: (key, id, payload) => request('PATCH', `/api/admin/${enc(id)}`, { body: payload, admin: key }),
    remove: (key, id) => request('DELETE', `/api/admin/${enc(id)}`, { admin: key }),
    publish: (key, id) => request('POST', `/api/admin/${enc(id)}/publish`, { admin: key }),
    reject: (key, id) => request('POST', `/api/admin/${enc(id)}/reject`, { admin: key }),
    approveRevision: (key, id) => request('POST', `/api/admin/${enc(id)}/revision/approve`, { admin: key }),
    discardRevision: (key, id) => request('POST', `/api/admin/${enc(id)}/revision/discard`, { admin: key }),
    loadSamples: (key) => request('POST', '/api/admin/samples', { admin: key }),
    clearSamples: (key) => request('DELETE', '/api/admin/samples', { admin: key }),
    accounts: (key) => request('GET', '/api/admin/accounts', { admin: key }),
    removeAccount: (key, name) => request('DELETE', `/api/admin/accounts/${enc(name)}`, { admin: key }),
    map: (key) => request('GET', '/api/admin/map', { admin: key }),
    saveMap: (key, doc) => request('PUT', '/api/admin/map', { body: doc, admin: key }),
  },
};
