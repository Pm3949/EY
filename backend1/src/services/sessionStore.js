// src/services/sessionStore.js
import fs from 'fs';
import path from 'path';

const FILE = path.join(process.cwd(), 'session_store.json');
const TMP  = path.join(process.cwd(), 'session_store.tmp.json');

// ---- load existing on boot ----
let bootObj = {};
try {
  if (fs.existsSync(FILE)) {
    const raw = fs.readFileSync(FILE, 'utf-8') || '{}';
    bootObj = JSON.parse(raw);
  }
} catch (e) {
  console.error('[sessionStore] load error:', e?.message || e);
  bootObj = {};
}

// internal in-memory map
const store = new Map(Object.entries(bootObj)); // Map<string,object>

// --- atomic write (tmp -> rename) + debounce ---
let persistTimer = null;
function persistNow() {
  try {
    const obj = Object.fromEntries(store.entries());
    const json = JSON.stringify(obj, null, 2);
    fs.writeFileSync(TMP, json, 'utf-8');
    fs.renameSync(TMP, FILE);
  } catch (e) {
    console.error('[sessionStore] persist error:', e?.message || e);
  }
}
function schedulePersist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(persistNow, 100); // debounce 100ms
}

// Recursively proxy objects so ANY mutation triggers persist()
function proxify(value) {
  if (value === null || typeof value !== 'object') return value;
  if (value.__isProxied) return value;

  const wrap = (target) =>
    new Proxy(target, {
      get(t, k, r) {
        if (k === '__isProxied') return true;
        const v = Reflect.get(t, k, r);
        return proxify(v);
      },
      set(t, k, v, r) {
        const out = Reflect.set(t, k, v, r);
        schedulePersist();
        return out;
      },
      deleteProperty(t, k) {
        const out = Reflect.deleteProperty(t, k);
        schedulePersist();
        return out;
      }
    });
  
  // FIX: The original object should be wrapped directly, not a shallow copy.
  // This ensures that modifications to nested objects are properly saved.
  return wrap(value);
}

const sessions = {
  has: (id) => store.has(id),

  get: (id) => {
    let v = store.get(id);
    if (!v) return undefined;
    // ensure proxied only once
    if (!v.__isProxied) {
      v = proxify(v);
      store.set(id, v);
    }
    return v;
  },

  create: (id, obj) => {
    const clean = JSON.parse(JSON.stringify(obj || {}));
    const proxied = proxify(clean);
    store.set(id, proxied);
    schedulePersist();
  },

  remove: (id) => {
    const ok = store.delete(id);
    schedulePersist();
    return ok;
  },
};

export default sessions;