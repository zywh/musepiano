// Which parts of a song are shown, in what order and under what name. The song file itself never changes.
const STORE_KEY = 'piano.parts.v1';
const MAX_SONGS = 100;

export const MAX_COPIES = 8;
export const MAX_NAME = 40;
export const NOT_CUSTOMIZED = { label: '', color: '', removed: false, hidden: false, copyOf: null, copyNo: 0, jianpu: false };

/** The parts that were not removed, in the order chosen for them. Each keeps its own `index`. */
export const shownParts = (tracks) => (tracks || []).filter((tr) => !tr.removed).sort((a, b) => (a.order ?? a.index) - (b.order ?? b.index));

export const isCustomized = (tracks) => (tracks || []).some((tr) => tr.removed || !!tr.hidden !== !!tr.defaultHidden || tr.label || tr.color || tr.copyOf != null || tr.jianpu || (tr.order ?? tr.index) !== tr.index);

/** The name of a part for commands and for AI agents. The page has its own, in the reader's language. */
export const partTitle = (tr) => tr.label || (tr.jianpu
  ? `${tr.name} · Jianpu${tr.copyNo > 1 ? ` ${tr.copyNo}` : ''}`
  : (tr.copyNo ? `${tr.name} copy${tr.copyNo > 1 ? ` ${tr.copyNo}` : ''}` : tr.name));

const keys = new WeakMap();

/** Tells songs apart by their notes, because many files share a title and part names. The key they are played in does not count. */
function songKey(score) {
  if (!keys.has(score)) {
    let hash = 0xcbf29ce484222325n;
    const add = (n) => { hash = BigInt.asUintN(64, (hash ^ BigInt(n)) * 0x100000001b3n); };
    for (const tr of score.tracks) {
      for (const c of `${tr.name}|`) add(c.codePointAt(0));
      for (const n of tr.notes) [n.startTick, n.durationTicks, n.basePitch ?? n.pitch].forEach((v) => add(Math.round(v)));
    }
    keys.set(score, `${score.title}|${hash.toString(36)}`);
  }
  return keys.get(score);
}

function readStore() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

/** What this browser remembers about a song's parts: { parts, copies, order }, or null. */
export const savedParts = (score) => readStore().find(([key]) => key === songKey(score))?.[1] || null;

export function saveParts(score, tracks) {
  if (typeof localStorage === 'undefined') return;
  const key = songKey(score);
  const songs = readStore().filter(([other]) => other !== key);
  if (isCustomized(tracks)) {
    const kept = tracks.filter((tr) => tr.copyOf == null || !tr.removed); // A removed copy is gone for good
    songs.push([key, {
      parts: kept.filter((tr) => tr.copyOf == null).map(({ label, color, removed, hidden }) => ({ label, color, removed, hidden: !!hidden })),
      copies: kept.filter((tr) => tr.copyOf != null).map(({ copyOf, copyNo, timbre, label, color, hidden, jianpu }) => ({ copyOf, copyNo, timbre, label, color, hidden: !!hidden, jianpu: !!jianpu })),
      order: [...kept].sort((a, b) => a.order - b.order).map((tr) => kept.indexOf(tr)),
    }]);
  }
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(songs.slice(-MAX_SONGS)));
  } catch {} // A full store must not stop the music
}
