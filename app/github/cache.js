// Remembers file contents by their Git hash (SHA) in the browser's IndexedDB. A file with the
// same hash never changes, so opening the blog again only downloads files that changed.
// Without IndexedDB (e.g. in tests) nothing is cached.

const DB = 'outloud-cache';
const STORE = 'blobs';
let opening = null;

function open() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ||= new Promise((resolve) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return opening;
}

export async function cacheGet(sha) {
  const db = await open();
  if (!db) return undefined;
  return new Promise((resolve) => {
    const request = db.transaction(STORE).objectStore(STORE).get(sha);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(undefined);
  });
}

export async function cacheSet(sha, value) {
  const db = await open();
  if (!db) return;
  await new Promise((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, sha);
    tx.oncomplete = resolve;
    tx.onerror = resolve;
  });
}
