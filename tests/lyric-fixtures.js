// Karaoke MIDI files for the lyric tests. The words were written for these tests.

const text = new TextEncoder();
const vlq = (n) => {
  const out = [n & 127];
  while ((n >>= 7)) out.unshift((n & 127) | 128);
  return out;
};
const chunk = (id, data) => [...text.encode(id), ...[24, 16, 8, 0].map((s) => (data.length >> s) & 255), ...data];

export const TPB = 480;

/** One melody track. `words` lists [text, beats, rest]: a lyric event, its note's length and the silence after it. */
export function lyricMidi(words, { bpm = 100, lead = 0 } = {}) {
  const us = Math.round(60e6 / bpm);
  const track = [0, 0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255];
  let wait = lead * TPB;
  words.forEach(([word, beats = 1, rest = 0], i) => {
    const s = text.encode(word), pitch = 60 + ((i * 2) % 12);
    track.push(...vlq(wait), 0xff, 5, ...vlq(s.length), ...s, 0, 0x90, pitch, 80, ...vlq(beats * TPB), 0x80, pitch, 0);
    wait = rest * TPB;
  });
  track.push(0, 0xff, 0x2f, 0);
  return new Uint8Array([...chunk('MThd', [0, 0, 0, 1, TPB >> 8, TPB & 255]), ...chunk('MTrk', track)]).buffer;
}

const PHRASES = ['清晨的风吹过山岗', '我们沿着河流歌唱', '为什么远方总是明亮', '因为心里住着太阳', '不管路途多么漫长', '坚持什么都不会忘', '等到星星落满肩膀', '再把故事慢慢地讲'];
/** Every character is an event of its own. `end` gives [text after the phrase, beats of its last note]. */
const chinese = (first, end) => [...PHRASES, ...PHRASES].flatMap((p) => [...p].map((c, i, all) => {
  const last = i === all.length - 1;
  return [(i ? '' : first) + c + (last ? end : ''), last ? 2 : 0.5];
}));
const ENGLISH = ['Morning light is on the riv-er', 'And the wind is in the trees', 'We will walk a lit-tle fur-ther', 'With the mu-sic on the breeze'];
const english = (first) => [...ENGLISH, ...ENGLISH].flatMap((p) => p.split(' ').flatMap((w, i, all) => w.split('-').map((s, k, syls) => {
  const end = k === syls.length - 1;
  return [(i || k ? '' : first) + s + (end ? ' ' : ''), end && i === all.length - 1 ? 2 : 0.5];
})));

export const phrases = { chinese: PHRASES, english: ENGLISH.map((p) => p.replaceAll('-', '')) };
export const songs = {
  'zh-unmarked': () => lyricMidi(chinese('', '')),
  'zh-one-mark': () => lyricMidi(chinese('', '').map(([w, ...r], i) => [(i === 8 ? '\\' : '') + w, ...r])),
  'zh-verse-marks': () => lyricMidi(chinese('', '').map(([w, ...r], i, all) => [(i === all.length / 2 ? '\\' : '') + w, ...r])),
  'zh-marked': () => lyricMidi(chinese('/', '')),
  'zh-spaced': () => lyricMidi(chinese('', ' ')),
  'zh-one-event': () => lyricMidi([[PHRASES.join(''), 16], [PHRASES.slice(0, 4).join(' '), 8]]),
  'en-unmarked': () => lyricMidi(english('')),
  'en-marked': () => lyricMidi(english('/')),
};
