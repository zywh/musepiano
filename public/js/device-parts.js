import { instrumentNames } from './instruments.js';

// Which parts each device of a room plays. A device names its parts by keys that also fit the next song.

export const MAX_SHIFT_MS = 1000;
const ROLES = ['soprano', 'alto', 'tenor', 'bass', 'piano'];
const plain = (name) => String(name || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 32);
const unnumbered = (key) => key.replace(/[\s\d]+$|\s+[ivx]+$/, '');

/** The channels of the mixer that a device can take, as [{ id, key, index, name, instrument }]. */
export function partKeys({ tracks = [], mixer, view }) {
  const roleOf = (c) => (ROLES.includes(tracks[c.index]?.role) ? tracks[c.index].role : '');
  const channels = (mixer?.channels || []).filter((c) => c.index != null || (view === 'karaoke' && ['drums', 'added'].includes(c.kind)));
  const many = (role) => channels.filter((c) => c.index != null && c.kind !== 'song-drums' && roleOf(c) === role).length > 1;
  return channels.map((c) => {
    const role = c.index != null ? roleOf(c) : '';
    const key = c.kind === 'drums' || c.kind === 'song-drums' ? 'drums'
      : c.kind === 'added' ? `added/${c.instrument}`
      : role && !many(role) ? role
      : `${role || 'part'}/${plain(c.name)}`;
    return { id: c.id, key, index: c.index, name: c.name, instrument: c.instrument, mute: !!c.mute };
  });
}

/** The keys that a name means, such as "drums", "钢琴", "violin" or "Tenor 2". `roleNamed` knows the words for the voices. */
export function keysNamed(channels, name, roleNamed) {
  const q = plain(name);
  const role = roleNamed(q);
  const rules = [
    (c) => c.key === name || c.id === q,
    (c) => plain(c.name) === q,
    (c) => role && (c.key === role || c.key.startsWith(`${role}/`)),
    (c) => unnumbered(plain(c.name)) === q,
    (c) => plain(c.name).includes(q),
    (c) => instrumentNames(c.instrument).some((n) => plain(n) === q),
  ];
  if (['drum', 'drums', 'percussion', '鼓', '打击乐'].includes(q)) return ['drums'];
  const rule = q && rules.find((r) => channels.some(r));
  if (rule) return [...new Set(channels.filter(rule).map((c) => c.key))];
  // Not in this song, but perhaps in the next one.
  if (role) return [role];
  if (/^(part|added|soprano|alto|tenor|bass|piano)\/./.test(name)) return [name];
  throw new Error(`No part is called "${name}". There is: ${[...new Set(channels.map((c) => (c.key === 'drums' ? 'drums' : c.name)))].join(', ') || 'no song yet'}.`);
}

/** The ids of the channels that a device's parts mean in this song. */
export function chosen(channels, parts) {
  const ids = new Set();
  for (const part of parts || []) {
    const role = part.split('/')[0];
    const rules = [
      (c) => c.key === part,
      // "Soprano 1" of the last song is the soprano of this one, and "Violin 1" is its violin.
      (c) => ROLES.includes(role) && c.key.split('/')[0] === role,
      (c) => part.includes('/') && unnumbered(c.key) === unnumbered(part),
    ];
    const rule = rules.find((r) => channels.some(r));
    if (rule) channels.filter(rule).forEach((c) => ids.add(c.id));
  }
  return ids;
}

/**
 * The ids of the channels that sound on a device, or null for all of them. A device that chose no parts (null)
 * plays those that no other device has chosen, so nothing sounds twice unless somebody asks for it.
 */
export function heardHere(channels, mine, others) {
  if (!others.length) return null; // Alone, a device plays everything
  if (mine) return chosen(channels, mine);
  const taken = new Set(others.flatMap((parts) => [...chosen(channels, parts)]));
  return taken.size ? new Set(channels.filter((c) => !taken.has(c.id)).map((c) => c.id)) : null;
}
