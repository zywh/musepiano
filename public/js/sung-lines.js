// Whose words the karaoke stage shows. Each sung part has its own lines; here they become one list,
// in which words that parts sing together are there once.
import { joinSyllables } from './parser.js';
import { shownParts } from './parts.js';
import { isCJK, wordStarts } from './words.js';

/** A syllable without its punctuation, to compare it. An event may hold several words: "now here" is not "nowhere". */
const bare = (s) => s.replace(/[^\p{L}\p{N}\s]/gu, '').trim().split(/\s+/).reduce((a, w) => a + (isCJK(a.slice(-1)) || isCJK(w[0]) ? '' : ' ') + w).toLowerCase() || s.trim();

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
  // Never cut inside a word: "in-ter-est" stays whole beside "in-ter-nal".
  const starts = wordStarts(line.syllables);
  while (a > 0 && !starts[a]) a--;
  while (b < shared.length && !starts[b]) b++;
  if (a === 0 && b === shared.length) return line;
  const syllables = line.syllables.slice(a, b);
  return { ...line, syllables, startTick: syllables[0].tick, endTick: syllables[syllables.length - 1].endTick };
}

/**
 * The places where another part sings what is left of a line a little sooner or later, or null if it does not. Words that
 * the line had in common with that part already (`used`) do not count: singing them again is an echo to show.
 */
function lateWith(own, words, used, tpb) {
  let last = -1;
  // In the same order and each word once, or a repeated word would pass for a single one.
  const found = own.syllables.map((s) => {
    const at = words.findIndex((w, i) => i > last && !used.includes(i) && w.key === bare(s.text) && Math.abs(w.tick - s.tick) <= tpb * 4);
    if (at >= 0) last = at;
    return at;
  });
  return found.includes(-1) ? null : found;
}

/**
 * One list of lines for all sung parts, by time. `voices` is [{ track, lines }], the leading part first.
 * Each line gets `voice`, the part it was taken from, and `parts`, everybody who sings all of it.
 */
export function mergeVoices(voices, tpb) {
  const words = voices.map((v) => v.lines.flatMap((l) => l.syllables.map((s) => ({ tick: s.tick, key: bare(s.text), syllable: s, from: s.tick, until: s.endTick, leftTo: [] }))));
  // For each part, the words of other parts that stand in a line which it sings from beginning to end.
  const whole = voices.map((_, i) => voices.slice(0, i).map((other) => other.lines.flatMap((l) => {
    const all = !sharedWith(l, words[i], tpb).includes(-1);
    return l.syllables.map(() => all);
  })));
  const wordOf = words.map((list) => new Map(list.map((w) => [w.syllable, w])));
  // A word may have been left to another part's line itself, so the time goes on to the line that is shown.
  const stretch = (word, from, until) => {
    word.from = Math.min(word.from, from);
    word.until = Math.max(word.until, until);
    word.leftTo.forEach((w) => stretch(w, from, until));
  };
  const out = [];
  voices.forEach((v, i) => {
    for (const line of v.lines) {
      const matches = words.slice(0, i).map((other) => sharedWith(line, other, tpb));
      // A line that is only partly shared gives words away only to a line that this part sings in full. Otherwise each part
      // keeps its whole line: "we sing for joy" and "we sing for peace".
      const allShared = line.syllables.every((_, k) => matches.some((found) => found[k] >= 0));
      const shared = line.syllables.map((_, k) => allShared || matches.some((found, j) => whole[i][j][found[k]]));
      let own = ownWords(line, shared);
      // Words that are left to another part's line are up for as long as this part sings them too.
      const leave = (syllables, found, j) => syllables.forEach((s, k) => {
        const word = words[j][found[k]];
        if (!word || own?.syllables.includes(s)) return;
        wordOf[i].get(s).leftTo.push(word);
        stretch(word, s.tick, s.endTick);
      });
      if (own && own !== line) {
        const late = matches.map((used, j) => lateWith(own, words[j], used, tpb));
        const j = late.findIndex(Boolean);
        if (j >= 0) {
          const { syllables } = own;
          own = null;
          leave(syllables, late[j], j);
        }
      }
      matches.forEach((found, j) => leave(line.syllables, found, j));
      if (!own) continue;
      const parts = voices.filter((_, j) => j === i || !sharedWith(own, words[j], tpb).includes(-1)).map((x) => x.track);
      out.push({ ...own, text: own === line ? line.text : joinSyllables(own.syllables), voice: i, parts });
    }
  });
  voices.forEach((_, i) => {
    const mine = out.filter((l) => l.voice === i);
    mine.forEach((l, k) => {
      const sung = l.syllables.map((s) => wordOf[i].get(s));
      l.endTick = Math.max(l.endTick, Math.min(Math.max(...sung.map((w) => w.until)), mine[k + 1]?.startTick ?? Infinity));
      l.startTick = Math.min(...sung.map((w) => w.from));
    });
  });
  return out.sort((a, b) => a.startTick - b.startTick || a.voice - b.voice).map((l, index) => ({ ...l, index }));
}

/** The words of several parts, without those that another part has too. Each part is a list of syllables. */
export function distinctWords(parts) {
  const keys = parts.map((p) => `|${p.map((s) => bare(s.text)).join('|')}|`);
  return parts.filter((p, i) => p.length && !keys.some((k, j) => j !== i && k.includes(keys[i]) && (j < i || k !== keys[i])));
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
    // Two lines of one part are up together only if another part begins the second one well before the first ends.
    const before = cur.findLast((c) => c.voice === l.voice);
    if (l !== main && l.endTick > now && (!before || l.startTick <= before.endTick - tpb * 0.5)) cur.push(l);
  }
  cur.sort((a, b) => a.voice - b.voice || a.index - b.index);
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
