// Everything this app keeps in the browser uses this prefix, so Reset and the
// Local only panel can list and clear all of it.
export const STORAGE_PREFIX = 'plank-compare-';
export const THEME_KEY = STORAGE_PREFIX + 'theme';
export const ROW_LAYOUT_KEY = STORAGE_PREFIX + 'row-details';
export const SIMILARITY_KEY = STORAGE_PREFIX + 'similarity';

const labels = { [THEME_KEY]: 'Theme choice', [ROW_LAYOUT_KEY]: 'Row details layout', [SIMILARITY_KEY]: 'Similarity display' };

export function browserStores() {
  const stores = [];
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      if (globalThis[name]) stores.push(globalThis[name]);
    } catch { /* storage is blocked for some local files */ }
  }
  return stores;
}

function ownKeys(store) {
  const keys = [];
  for (let index = 0; index < store.length; index++) {
    const key = store.key(index);
    if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
  }
  return keys;
}

export function storedItems(stores = browserStores()) {
  const keys = new Set(stores.flatMap(store => {
    try { return ownKeys(store); } catch { return []; }
  }));
  return [...keys].sort().map(key => labels[key] ?? key.slice(STORAGE_PREFIX.length));
}

export function clearStoredData(stores = browserStores()) {
  for (const store of stores) {
    try { ownKeys(store).forEach(key => store.removeItem(key)); } catch { /* nothing to clear */ }
  }
}
