// Where your map is saved.
// Signed out (or no Supabase keys in this build): on this device only — entries in
// localStorage, photos in IndexedDB. Signed in: in your Supabase account, so the
// desktop app and the phone app show the same map. Changes made offline wait in a
// queue and are sent the next time the app is online.
import { createClient } from '@supabase/supabase-js';

const SB_URL = import.meta.env.VITE_SUPABASE_URL;
const SB_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
const sb = SB_URL && SB_KEY ? createClient(SB_URL, SB_KEY) : null;
const BUCKET = 'photos';
// Where the email confirmation link lands: the web app (the desktop app has no web address).
const SITE = import.meta.env.VITE_SITE_URL;
const LOCAL = 'beenthere.items.v2:local';

export const cloudReady = !!sb;
export const store = { user: null, items: [], status: sb ? 'idle' : 'local' };

const ls = {
  get(k, f) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : f; } catch { return f; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};
const itemsKey = () => store.user ? 'beenthere.items.v2:' + store.user.id : LOCAL;
const queueKey = () => 'beenthere.queue.v2:' + (store.user ? store.user.id : '');

let listener = () => {};
const emit = () => listener(store);

/* ---------- photos kept on this device ---------- */
let dbp = null;
function idb(mode, fn) {
  dbp = dbp || new Promise((res, rej) => {
    const r = indexedDB.open('beenthere', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp.then(db => new Promise((res, rej) => {
    const t = db.transaction('photos', mode), req = fn(t.objectStore('photos'));
    t.oncomplete = () => res(req && req.result);
    t.onerror = () => rej(t.error);
  }));
}

/* ---------- start-up and accounts ---------- */
export async function init(onChange) {
  listener = onChange;
  store.items = ls.get(itemsKey(), []);
  emit();
  if (!sb) return;
  const { data } = await sb.auth.getSession();
  setUser(data.session ? data.session.user : null);
  sb.auth.onAuthStateChange((_ev, session) => setTimeout(() => setUser(session ? session.user : null), 0));
  addEventListener('online', refresh);
  addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
function setUser(u) {
  if ((u && u.id) === (store.user && store.user.id)) { if (u) store.user = u; return; }
  store.user = u;
  store.items = ls.get(itemsKey(), []);
  store.status = u ? 'syncing' : 'idle';
  emit();
  if (u) refresh();
}
export async function signIn(email, password) {
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
}
/** Resolves true when the new account is signed in right away, false when Supabase emails a confirmation link first. */
export async function signUp(email, password) {
  const back = '__TAURI_INTERNALS__' in window || !/^https?:/.test(location.protocol) ? SITE : location.origin + import.meta.env.BASE_URL;
  const { data, error } = await sb.auth.signUp({ email, password, options: back ? { emailRedirectTo: back } : undefined });
  if (error) throw error;
  return !!data.session;
}
export async function signOut() { await sb.auth.signOut(); }

/* ---------- syncing ---------- */
let flushing = null, refreshing = false;
function flush() {
  if (!flushing) flushing = (async () => {
    for (;;) {
      const q = ls.get(queueKey(), []);
      if (!q.length || !store.user) return;
      const op = q[0];
      const r = op.t === 'put'
        ? await sb.from('visits').upsert({ id: op.item.id, user_id: store.user.id, data: op.item, updated_at: new Date().toISOString() })
        : await sb.from('visits').delete().eq('id', op.id);
      if (r.error) throw r.error;
      ls.set(queueKey(), ls.get(queueKey(), []).filter(o => o.n !== op.n));
    }
  })().finally(() => { flushing = null; });
  return flushing;
}
export async function refresh() {
  if (!sb || !store.user || refreshing) return;
  refreshing = true;
  try {
    await flush();
    const { data, error } = await sb.from('visits').select('id,data').range(0, 9999);
    if (error) throw error;
    let list = data.map(r => r.data).filter(x => x && x.id && isFinite(x.lat) && isFinite(x.lng));
    for (const op of ls.get(queueKey(), [])) {
      const id = op.t === 'put' ? op.item.id : op.id;
      list = list.filter(x => x.id !== id);
      if (op.t === 'put') list.push(op.item);
    }
    store.items = list;
    ls.set(itemsKey(), list);
    store.status = 'synced';
  } catch {
    store.status = 'offline';
  }
  refreshing = false;
  emit();
}
let kickT;
function queue(op) {
  const id = op.t === 'put' ? op.item.id : op.id;
  const q = ls.get(queueKey(), []).filter(o => (o.t === 'put' ? o.item.id : o.id) !== id);
  q.push({ ...op, n: Date.now() + Math.random() });
  ls.set(queueKey(), q);
  clearTimeout(kickT);
  kickT = setTimeout(async () => {
    try { await flush(); store.status = 'synced'; } catch { store.status = 'offline'; }
    emit();
  }, 250);
}

/* ---------- entries ---------- */
export function save(item) {
  const i = store.items.findIndex(x => x.id === item.id);
  store.items = i >= 0 ? store.items.map(x => x.id === item.id ? item : x) : [...store.items, item];
  ls.set(itemsKey(), store.items);
  if (store.user) queue({ t: 'put', item });
  emit();
}
export function remove(id) {
  store.items = store.items.filter(x => x.id !== id);
  ls.set(itemsKey(), store.items);
  if (store.user) queue({ t: 'del', id });
  emit();
}

/* ---------- photos ---------- */
export async function putPhoto(blob) {
  const name = crypto.randomUUID() + '.jpg';
  if (store.user) {
    const path = store.user.id + '/' + name;
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw error;
    return 'sb:' + path;
  }
  const id = 'idb:' + name;
  await idb('readwrite', s => s.put(blob, id));
  return id;
}
const urls = new Map();
/** A displayable URL for a stored photo id (cached for this session). */
export function photoUrl(id) {
  if (urls.has(id)) return urls.get(id);
  const p = (async () => {
    let blob = null;
    if (id.startsWith('idb:')) blob = await idb('readonly', s => s.get(id));
    else if (id.startsWith('sb:') && sb) {
      const { data, error } = await sb.storage.from(BUCKET).download(id.slice(3));
      if (error) throw error;
      blob = data;
    }
    if (!blob) throw new Error('missing photo');
    return URL.createObjectURL(blob);
  })();
  urls.set(id, p);
  p.catch(() => urls.delete(id));
  return p;
}
export async function delPhotos(ids) {
  const local = ids.filter(id => id.startsWith('idb:')), cloud = ids.filter(id => id.startsWith('sb:')).map(id => id.slice(3));
  try { for (const id of local) await idb('readwrite', s => s.delete(id)); } catch { /* already gone */ }
  if (cloud.length && sb) await sb.storage.from(BUCKET).remove(cloud).catch(() => {});
}

/* ---------- entries made before signing in ---------- */
export const localCount = () => (store.user ? ls.get(LOCAL, []).length : 0);
/** Copies entries (and their photos) saved on this device into the signed-in account. */
export async function moveLocal() {
  const list = ls.get(LOCAL, []), left = [];
  let moved = 0;
  for (const it of list) {
    try {
      const photos = [];
      for (const p of it.photos || []) {
        const [a, b] = await Promise.all([idb('readonly', s => s.get(p.id)), idb('readonly', s => s.get(p.t))]);
        if (a && b) photos.push({ id: await putPhoto(a), t: await putPhoto(b) });
      }
      save({ ...it, photos });
      moved++;
      for (const p of it.photos || []) await delPhotos([p.id, p.t]);
    } catch { left.push(it); }
  }
  ls.set(LOCAL, left);
  return { moved, left: left.length };
}
