// Keep the small catalogue separate so listing songs never reads every file.
function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('musepiano-scores', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('catalogue', { keyPath: 'id' });
      request.result.createObjectStore('scores');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function transaction(stores, mode, perform) {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      tx.onabort = () => reject(tx.error);
      try {
        const request = perform(...stores.map(name => tx.objectStore(name)));
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } finally {
    db.close();
  }
}

export const listScores = () => transaction(['catalogue'], 'readonly', catalogue => catalogue.getAll());
export const readScore = id => transaction(['scores'], 'readonly', scores => scores.get(id));

export async function saveScore({ data, filename }, score, transpose = 0) {
  // Equal names can represent different arrangements. Re-saving a file updates its copy.
  const digest = await crypto.subtle.digest('SHA-256', data);
  const id = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return transaction(['catalogue', 'scores'], 'readwrite', (catalogue, scores) => {
    scores.put({ data, filename, score, transpose }, id);
    return catalogue.put({ id, filename, title: score.title || filename, bars: score.measures.length, saved: Date.now() });
  });
}

export function removeScore(id) {
  return transaction(['catalogue', 'scores'], 'readwrite', (catalogue, scores) => {
    scores.delete(id);
    return catalogue.delete(id);
  });
}
