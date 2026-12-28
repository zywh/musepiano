// Whose words the karaoke stage shows. Each sung part has its own lines; here they become one list,
// in which words that parts sing together are there once.
import { joinSyllables } from './parser.js';
import { shownParts } from './parts.js';

const bare = (s) => s.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase() || s.trim();

/** The sung parts of a song that were not removed, by their place in the file. A copy stands for the part it was made from. */
export function presentVoices(voices, tracks) {
  const shown = new Set(shownParts(tracks).map((tr) => tr.copyOf ?? tr.index));
  const present = voices.filter((v) => v.track == null || shown.has(v.track));
  // Somebody who removed every voice to sing alone still needs the words.
  return present.length ? present : voices;
}

/**
 * For each syllable of a line, the place in `words` where the other part sings the same one with it, give or take a beat, or -1.
 * Parts that began the words together may hold them for different times, so what follows may be further apart.
 */
function sharedWith(line, words, tpb) {
  let from = 0, last = -1;
  return line.syllables.map((s) => {
    const follows = last >= 0 && words[last + 1];
    if (follows && follows.key === bare(s.text) && Math.abs(follows.tick - s.tick) <= tpb * 4) {
      from = ++last + 1;
      return last;
    }
    last = -1;
    while (from < words.length && words[from].tick < s.tick - tpb) from++;
    for (let i = from; i < words.length && words[i].tick <= s.tick + tpb; i++) {
      if (words[i].key === bare(s.text)) {
        last = i;
        from = i + 1;
        return i;
      }
    }
    return -1;
  });
}

/** The line without the words at either end that another part has already; null if nothing is left. */
function ownWords(line, shared) {
  if (!shared.includes(false)) return null;
  let a = shared.indexOf(false), b = shared.lastIndexOf(false) + 1;
  // One equal syllable can be chance, and a line should not lose its first or last word to it.
  if (a < 2) a = 0;
  if (shared.length - b < 2) b = shared.length;
  if (a === 0 && b === shared.length) return line;
  const syllables = line.syllables.slice(a, b);
  return { ...line, syllables, startTick: syllables[0].tick, endTick: syllables[syllables.length - 1].endTick };
}

/**
 * Whether what is left of a line is only shared words that another part sings a little sooner or later. Words that
 * the line had in common with that part already (`used`) do not count: singing them again is an echo to show.
 */
const isLate = (own, words, used, tpb) => own.syllables.every((s) => words.some((w, i) => !used.includes(i) && w.key === bare(s.text) && Math.abs(w.tick - s.tick) <= tpb * 4));

/**
 * One list of lines for all sung parts, by time. `voices` is [{ track, lines }], the leading part first.
 * Each line gets `voice`, the part it was taken from, and `parts`, everybody who sings it.
 */
export function mergeVoices(voices, tpb) {
  const words = voices.map((v) => v.lines.flatMap((l) => l.syllables.map((s) => ({ tick: s.tick, key: bare(s.text) }))));
  const out = [];
  voices.forEach((v, i) => {
    for (const line of v.lines) {
      const shared = line.syllables.map(() => false);
      const matches = words.slice(0, i).map((other) => sharedWith(line, other, tpb));
      for (const found of matches) found.forEach((at, k) => { shared[k] ||= at >= 0; });
      const own = ownWords(line, shared);
      if (!own || (own !== line && matches.some((used, j) => isLate(own, words[j], used, tpb)))) continue;
      const parts = voices.filter((_, j) => {
        if (j === i) return true;
        const same = sharedWith(own, words[j], tpb).filter((at) => at >= 0).length;
        return same > own.syllables.length / 2;
      }).map((x) => x.track);
      out.push({ ...own, text: own === line ? line.text : joinSyllables(own.syllables), voice: i, parts });
    }
  });
  return out.sort((a, b) => a.startTick - b.startTick || a.voice - b.voice).map((l, index) => ({ ...l, index }));
}

/** The lines of a song for the parts that are there now. */
export const sungLines = (score, tracks) => mergeVoices(presentVoices(score.voices, tracks), score.tpb);

/**
 * What to show at a moment: `cur` has one line, or one for each part where parts sing different words
 * at the same time. `prev` and `next` are the lines around them, or null.
 */
export function linesAt(lines, tick, tpb) {
  if (!lines.length) return { prev: null, cur: [], next: null };
  const now = tick - tpb * 0.25;
  const main = lines.find((l) => l.endTick > now) || lines.reduce((a, b) => (b.endTick > a.endTick ? b : a));
  const cur = [main];
  for (const l of lines) {
    // A part that comes in as a line ends is the next line, not a second one.
    if (l.startTick >= main.endTick - tpb * 0.25) break;
    if (l.endTick > now && !cur.some((c) => c.voice === l.voice)) cur.push(l);
  }
  cur.sort((a, b) => a.voice - b.voice);
  const prev = lines.filter((l) => !cur.includes(l) && l.endTick <= now).pop() || null;
  const next = lines.find((l) => !cur.includes(l) && l.endTick > now) || null;
  return { prev, cur, next };
}

const FEMALE = /soprano|alto|female|wom[ae]n|女/i;
const MALE = /tenor|bass|baritone|\bm[ae]n\b|\bmale|男/i;
const genderOf = (tr) => {
  const name = `${tr.role} ${tr.guessed || ''} ${tr.name}`;
  return FEMALE.test(name) ? 'female' : MALE.test(name) ? 'male' : '';
};

/**
 * Who sings a line, in one word: 'everyone', 'female' or 'male' if it is all the women or all the men.
 * Null if only the names of the parts can tell. `singers` lists all parts that have words.
 */
export function groupOf(parts, singers, tracks) {
  if (parts.length === singers.length) return 'everyone';
  // Somebody gave this part a name, so that is what to call it.
  if (parts.some((i) => tracks[i]?.label || tracks.some((tr) => tr.copyOf === i && !tr.removed && tr.label))) return null;
  const gender = genderOf(tracks[parts[0]]);
  const all = singers.filter((i) => genderOf(tracks[i]) === gender);
  return gender && all.length === parts.length && all.every((i) => parts.includes(i)) ? gender : null;
}
