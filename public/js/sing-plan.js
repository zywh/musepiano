// Prepares a song for the singing voice: cuts the tune into phrases, gives each note its
// syllable, and turns syllables into the sounds (phonemes) that the voice model knows.

const words = (s) => s.split(' ');
const VOWELS = new Set([
  ...words('aa ae ah ao aw ax ay eh er ey ih iy ow oy uh uw').map((v) => `en/${v}`),
  ...words('a o e i u v er iz ir ai ei ao ou ia iE io ua ue uE uo vE').map((v) => `zh/${v}`),
]);
export const isVowel = (phoneme) => VOWELS.has(phoneme);

const HAN = /\p{Script=Han}/u;
const LATIN = /\p{Script=Latin}/u;
const LA = ['zh/l', 'zh/a'];
const MAX_PHRASE_SEC = 15;
const MIN_GAP_SEC = 0.25; // A shorter gap is sung through

/**
 * `line` is the tune (buildGuideEvents), `secAt` turns a tick into seconds. Returns phrases
 * { startTick, endTick, notes: [{ pitch, sec, text, join }] }. A note with text null goes on with
 * the syllable before it. A song without lyrics is sung on "la". In a song with lyrics, a phrase
 * that has none is left out: it is an instrumental passage.
 */
export function planPhrases(line, lyricLines, tpb, secAt) {
  const syllables = lyricLines.flatMap((l) => l.syllables.map((s, i) => ({ ...s, first: i === 0 })));
  const near = tpb / 8;
  const sung = [];
  let at = 0;
  for (const e of line) {
    while (at < syllables.length && syllables[at].tick < e.tick - near) at++;
    const syl = at < syllables.length && syllables[at].tick <= e.tick + near ? syllables[at++] : null;
    if (syl) sung.push({ ...e, text: syl.text, join: syl.join, first: syl.first, until: syl.endTick });
    else if (!syllables.length) sung.push({ ...e, text: '', join: false, first: false, until: 0 });
    else {
      const prev = sung[sung.length - 1];
      // More notes on one syllable, unless the music has moved on without the singer.
      if (prev && e.tick < prev.until + near && e.tick - (prev.tick + prev.d) <= near) {
        sung.push({ ...e, text: null, join: false, first: false, until: prev.until });
      }
    }
  }

  const phrases = [];
  let cur = null;
  for (const n of sung) {
    const start = secAt(n.tick), end = secAt(n.tick + n.d);
    const long = cur && end - cur.from;
    if (!cur || start - cur.to >= MIN_GAP_SEC || (n.text !== null && (long > MAX_PHRASE_SEC || (n.first && long > MAX_PHRASE_SEC / 2)))) {
      cur = { startTick: n.tick, endTick: 0, from: start, to: start, notes: [] };
      phrases.push(cur);
    }
    const prev = cur.notes[cur.notes.length - 1];
    if (prev) prev.sec = start - prev.at;
    cur.notes.push({ pitch: n.pitch, sec: end - start, text: n.text, join: n.join, at: start });
    cur.to = end;
    cur.endTick = n.tick + n.d;
  }
  return phrases.map(({ startTick, endTick, notes }) => ({
    startTick,
    endTick,
    notes: notes.map(({ pitch, sec, text, join }) => ({ pitch, sec: Math.round(sec * 1000) / 1000, text, join })),
  }));
}

/** Reads the voice's pronunciation list, with lines such as `- {grapheme: hao, phonemes: [zh/h, zh/ao]}`. */
export function parseDictionary(yaml) {
  const map = new Map();
  for (const [, key, list] of yaml.matchAll(/^- \{grapheme: "?([^",]+)"?,\s*phonemes: \[([^\]]*)\]\}/gm)) {
    map.set(key, list.split(',').map((p) => p.trim()));
  }
  return map;
}

// Pairs that English starts a syllable with; the voice has its own sound for tr and dr.
const ONSETS = new Set(words('p-l p-r b-l b-r k-l k-r k-w g-l g-r f-l f-r th-r sh-r t-w d-w s-p s-t s-k s-m s-n s-l s-w p-y b-y k-y m-y f-y v-y hh-y'));
const LETTERS = [
  ['tion', 'sh ah n'], ['igh', 'ay'], ['tch', 'ch'], ['ch', 'ch'], ['sh', 'sh'], ['th', 'th'], ['ph', 'f'], ['wh', 'w'], ['ck', 'k'], ['ng', 'ng'], ['qu', 'k w'],
  ['ee', 'iy'], ['ea', 'iy'], ['oo', 'uw'], ['ou', 'aw'], ['ow', 'ow'], ['ai', 'ey'], ['ay', 'ey'], ['oa', 'ow'], ['oi', 'oy'], ['oy', 'oy'], ['au', 'ao'], ['aw', 'ao'],
  ['er', 'er'], ['ir', 'er'], ['ur', 'er'], ['ar', 'aa r'], ['or', 'ao r'],
  ['a', 'ae'], ['e', 'eh'], ['i', 'ih'], ['o', 'ow'], ['u', 'ah'], ['y', 'iy'],
  ['b', 'b'], ['c', 'k'], ['d', 'd'], ['f', 'f'], ['g', 'g'], ['h', 'hh'], ['j', 'jh'], ['k', 'k'], ['l', 'l'], ['m', 'm'], ['n', 'n'], ['p', 'p'], ['r', 'r'], ['s', 's'], ['t', 't'], ['v', 'v'], ['w', 'w'], ['x', 'k s'], ['z', 'z'],
];

/** A guess from the spelling, for names and old words that are not in the dictionary. */
function spellOut(word) {
  let rest = word.normalize('NFD').replace(/[^a-z]/g, '').replace(/([^aeiou])\1/g, '$1').replace(/([aeiouy][^aeiouy]+)e$/, '$1');
  const out = [];
  while (rest) {
    const [spelling, sound] = LETTERS.find(([s]) => rest.startsWith(s));
    out.push(...words(sound));
    rest = rest.slice(spelling.length);
  }
  return out;
}

/** The phonemes of an English word, cut into syllables that each start with their opening consonants. */
function englishSyllables(word, dictionary) {
  // Hymns shorten words: heav'n, ev'ry.
  const key = [word, word.replace(/'/g, 'e'), word.normalize('NFD').replace(/[^a-z']/g, '')].find((w) => Object.hasOwn(dictionary, w));
  const raw = key ? dictionary[key].replace(/ #.*/, '').toLowerCase().split(' ').map((p) => (p === 'ah0' ? 'ax' : p.replace(/\d/, ''))) : spellOut(word);
  const phones = [];
  for (const p of raw) {
    const prev = phones[phones.length - 1];
    if (p === 'r' && (prev === 't' || prev === 'd')) phones[phones.length - 1] = `${prev}r`;
    else phones.push(p);
  }
  const vowelAt = phones.flatMap((p, i) => (isVowel(`en/${p}`) ? [i] : []));
  if (!vowelAt.length) return null;
  const cuts = vowelAt.slice(1).map((v, i) => {
    const from = vowelAt[i] + 1;
    if (v === from) return v;
    const pair = v - from >= 2 && ONSETS.has(`${phones[v - 2]}-${phones[v - 1]}`);
    return pair ? v - 2 : v - (phones[v - 1] === 'ng' ? 0 : 1);
  });
  // "hh" is the one consonant that the voice shares between languages.
  return [0, ...cuts].map((from, i) => phones.slice(from, cuts[i] ?? phones.length).map((p) => (p === 'hh' ? p : `en/${p}`)));
}

/**
 * The phonemes of every note: a list, or null to go on with the vowel before.
 * `lexicon` has `pinyin(text)`, one toneless syllable per character; `chinese`, from
 * parseDictionary; and `english`, the CMU dictionary. Returns null for lyrics in another script.
 */
export function phonemize(notes, lexicon) {
  const clean = notes.map((n) => (n.text === null ? null : n.text.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'")));
  if (clean.some((t) => t && /\p{L}/u.test(t.replace(/\p{Script=Han}|\p{Script=Latin}/gu, '')))) return null;

  const han = clean.map((t) => [...(t || '')].filter((c) => HAN.test(c)));
  // A character can have several readings, so the whole phrase is read at once.
  const text = han.flat().join('');
  const readings = text ? lexicon.pinyin(text) : [];

  const out = notes.map(() => null);
  let read = 0;
  for (let i = 0; i < notes.length; i++) {
    if (clean[i] === null) continue;
    if (han[i].length) {
      out[i] = han[i].flatMap(() => lexicon.chinese.get(readings[read++]) || LA);
    } else if (LATIN.test(clean[i])) {
      const at = [i];
      for (let j = i; notes[j].join || clean[j] === null;) {
        do j++; while (j < notes.length && clean[j] === null);
        if (j >= notes.length || han[j].length || !LATIN.test(clean[j]) || !notes[at[at.length - 1]].join) break;
        at.push(j);
      }
      const word = at.map((j) => clean[j].replace(/[^\p{Script=Latin}\p{M}' ]/gu, '')).join('').trim();
      // A single note can carry more than one word, as in "to_a".
      const syllables = word.split(/\s+/).flatMap((w) => englishSyllables(w.replace(/^'+(?=..)|'+$/g, ''), lexicon.english) || []);
      if (!syllables.length) out[i] = LA;
      else at.forEach((j, k) => {
        // More syllables than notes: the last note takes the rest. Fewer: it holds the vowel.
        out[j] = k < syllables.length ? (k === at.length - 1 ? syllables.slice(k).flat() : syllables[k]) : null;
      });
      i = at[at.length - 1];
    } else out[i] = LA;
  }
  if (!out[0]) out[0] = LA;
  return out;
}
