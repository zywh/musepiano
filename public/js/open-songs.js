/** The scores opened on this page, kept until it is closed, so that one can switch between them. */
export class OpenSongs {
  constructor() {
    this.list = [];
    this.lastId = 0;
  }

  /** Remember a score. The same file opened again keeps its place. */
  add({ data, filename, title }) {
    const known = this.list.find((s) => s.filename === filename && sameBytes(s.data, data));
    if (known) return known;
    const song = { id: `file-${++this.lastId}`, title: title || filename, filename, data };
    this.list.push(song);
    return song;
  }

  remove(id) {
    const at = this.list.findIndex((s) => s.id === id);
    if (at >= 0) this.list.splice(at, 1);
    return at >= 0;
  }
}

function sameBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  const [x, y] = [new Uint8Array(a), new Uint8Array(b)];
  return x.every((v, i) => v === y[i]);
}

/** What to call each song in a list; songs with the same title also show their file's name, and identical labels are numbered. */
export function songLabels(songs) {
  const titles = new Map();
  for (const s of songs) titles.set(s.title, (titles.get(s.title) || 0) + 1);
  const base = songs.map((s) => (titles.get(s.title) > 1 && s.filename && s.filename !== s.title ? `${s.title} (${s.filename})` : s.title));
  const counts = new Map();
  for (const label of base) counts.set(label, (counts.get(label) || 0) + 1);
  const seen = new Map();
  return base.map((label) => {
    if (counts.get(label) < 2) return label;
    const n = (seen.get(label) || 0) + 1;
    seen.set(label, n);
    return `${label} #${n}`;
  });
}

/** The song meant by a title, a file's name, or part of either. */
export function findSong(songs, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return undefined;
  const labels = songLabels(songs);
  const names = songs.map((s, i) => [s.title, labels[i], s.filename || ''].map((n) => n.toLowerCase()));
  const at = [(n) => n === q, (n) => n.includes(q)].map((fits) => names.findIndex((all) => all.some(fits))).find((i) => i >= 0);
  return songs[at];
}
