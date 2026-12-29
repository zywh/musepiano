import test from 'node:test';
import assert from 'node:assert/strict';
import { isVowel, parseDictionary, phonemize, planPhrases } from '../public/js/sing-plan.js';
import { Singer } from '../public/js/singer.js';
import { AudioEngine } from '../public/js/audio.js';
import { ChoirPlayer } from '../public/js/player.js';

const TPB = 480;
const secAt = (tick) => tick / TPB / 2; // 120 beats a minute
/** A tune of [beat, beats, pitch], and lyric lines of [beat, beats, text, joined to the next]. */
const tune = (...notes) => notes.map(([at, d, pitch]) => ({ tick: at * TPB, d: d * TPB, pitch }));
const lines = (...all) => all.map((l) => ({ syllables: l.map(([at, d, text, join = false]) => ({ tick: at * TPB, endTick: (at + d) * TPB, text, join })) }));
const texts = (phrases) => phrases.map((p) => p.notes.map((n) => n.text));

const lexicon = {
  pinyin: (s) => [...s].map((c) => ({ 好: 'hao', 一: 'yi', 朵: 'duo' })[c]),
  chinese: parseDictionary(`entries:
- {grapheme: hao, phonemes: [zh/h, zh/ao]}
- {grapheme: "yi", phonemes: [zh/y, zh/i]}
- {grapheme: duo,  phonemes: [zh/d, zh/uo]}`),
  english: { amazing: 'AH0 M EY1 Z IH0 NG', grace: 'G R EY1 S', tree: 'T R IY1', heaven: 'HH EH1 V AH0 N', toward: 'T AH0 W AO1 R D', child: 'CH AY1 L D # comment' },
};
const say = (...syllables) => phonemize(syllables.map((s) => ({ text: Array.isArray(s) ? s[0] : s, join: Array.isArray(s) })), lexicon)
  ?.map((p) => p && p.map((x) => x.replace(/^\w\w\//, '')).join(' '));

test('a rest starts a new phrase, and notes without a syllable go on with the one before', () => {
  const phrases = planPhrases(tune([0, 1, 60], [1, 1, 62], [2, 1, 64], [5, 2, 65]), lines([[0, 2, '好'], [2, 1, '一']], [[5, 2, '朵']]), TPB, secAt);
  assert.deepEqual(texts(phrases), [['好', null, '一'], ['朵']]);
  assert.deepEqual(phrases[0].notes.map((n) => n.sec), [0.5, 0.5, 0.5]);
  assert.equal(phrases[1].startTick, 5 * TPB);
});

test('an instrumental passage in a song with lyrics is not sung', () => {
  const phrases = planPhrases(tune([0, 1, 60], [4, 1, 62], [8, 1, 64]), lines([[4, 1, '好']]), TPB, secAt);
  assert.deepEqual(texts(phrases), [['好']]);
});

test('a song without lyrics is sung on "la"', () => {
  const [phrase] = planPhrases(tune([0, 1, 60], [1, 1, 62]), [], TPB, secAt);
  assert.deepEqual(phonemize(phrase.notes, lexicon), [['zh/l', 'zh/a'], ['zh/l', 'zh/a']]);
});

test('a long passage without rests is cut at a syllable', () => {
  const beats = Array.from({ length: 80 }, (_, i) => i);
  const phrases = planPhrases(tune(...beats.map((b) => [b, 1, 60])), lines(beats.map((b) => [b, 1, '好'])), TPB, secAt);
  assert.ok(phrases.length > 1);
  for (const p of phrases) assert.ok(p.notes.reduce((sum, n) => sum + n.sec, 0) <= 15);
  assert.equal(phrases.flatMap((p) => p.notes).length, 80);
});

test('Chinese lyrics', () => {
  assert.deepEqual(say('好', '一', null, '朵，'), ['h ao', 'y i', null, 'd uo']);
  assert.deepEqual(say('好一'), ['h ao y i']); // Two characters on one note
});

test('English words are shared out over their notes', () => {
  assert.deepEqual(say(['A'], ['maz'], 'ing', 'Grace,'), ['ax', 'm ey', 'z ih ng', 'g r ey s']);
  assert.deepEqual(say(['A'], null, ['maz'], 'ing'), ['ax', null, 'm ey', 'z ih ng']);
  assert.deepEqual(say('toward'), ['t ax w ao r d']); // Two syllables on one note
  assert.deepEqual(say('tree', 'child'), ['tr iy', 'ch ay l d']);
  assert.deepEqual(say("heav'n"), ['hh eh v ax n']);
});

test('a word that is not in the dictionary is read from its spelling', () => {
  for (const word of ['Zorblax', 'Nkosi', 'Señor', 'constructor']) {
    const [phonemes] = phonemize([{ text: word, join: false }], lexicon);
    assert.ok(phonemes.some(isVowel), word);
  }
});

test('lyrics in another script are left to the hum', () => {
  assert.equal(say('さくら'), undefined);
});

test('the phrase after the current position is prepared first, and only once', () => {
  const sent = [];
  const worker = { postMessage: (m) => sent.push(m), terminate() {} };
  const singer = new Singer({ onChange() {}, makeWorker: () => worker });
  const phrase = (startTick, pitch) => ({ startTick, endTick: startTick + 1, notes: [{ pitch, sec: 1, text: '', join: false }] });
  singer.start();
  const plan = singer.plan([phrase(0, 60), phrase(10, 62), phrase(20, 60)], 'female', () => 5);
  assert.equal(sent.length, 1); // Nothing to sing before the voice is ready
  const answer = (samples) => worker.onmessage({ data: { type: 'sung', key: sent.at(-1).key, samples, rate: 44100, pad: 0.5, lead: 0 } });
  worker.onmessage({ data: { type: 'status', status: 'ready' } });
  assert.equal(sent.at(-1).notes[0].pitch, 62);
  answer(new Float32Array(1));
  assert.equal(sent.at(-1).notes[0].pitch, 60);
  answer(undefined); // Could not be sung
  assert.equal(sent.length, 3); // The third phrase is the same as the first
  assert.ok(singer.get(plan[1]));
  assert.equal(singer.get(plan[0]), null);
  assert.deepEqual(singer.state(), { status: 'ready', progress: 0, phrasesReady: 3, phrases: 3 });
});

test('a phrase that is due to end at a loop can still be stopped earlier', () => {
  const stops = [];
  const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
  const ctx = {
    currentTime: 1,
    createBuffer: () => ({ copyToChannel() {} }),
    createBufferSource: () => ({ connect() {}, start() {}, stop: (at) => stops.push(at) }),
    createGain: () => ({ gain: param, connect() {}, disconnect() {} }),
  };
  const audio = new AudioEngine();
  audio.ctx = ctx;
  audio.ensureContext = () => ctx;
  audio.getTrackBus = () => ({ input: {} });
  const now = performance.now();
  audio.playSung({ samples: new Float32Array(10), rate: 44100 }, now, 0, 1, now + 8000);
  ctx.currentTime = 2;
  audio.stopSung();
  assert.equal(stops.length, 2);
  assert.ok(stops[0] > 8, 'the loop end');
  assert.equal(stops[1], 2.1);
});

test('clearing a loop during a phrase sings it on past the old loop end', () => {
  const player = new ChoirPlayer();
  const phrase = { key: 'a', startTick: 0, endTick: 4000 };
  const ends = [];
  let stopped = 0;
  Object.assign(player, { score: { measures: [1, 2, 3, 4] }, playing: true, startCtx: 0, nextGuide: 0, loopEnabled: true });
  player.guideEvents = [{ tick: 0, d: 2000, pitch: 60, phrase }, { tick: 2000, d: 2000, pitch: 62, phrase }];
  player.dispatch = () => {};
  player.whenOf = (tick) => performance.now() / 1000 + tick / 1000;
  player.tickAt = () => 1000;
  player.loopRange = () => ({ start: 0, end: 3000 });
  player.singer.get = () => ({ pad: 0.5, lead: 0.1 });
  player.audio.playSung = (sound, at, offset, vol, end) => ends.push(end);
  player.audio.stopSung = () => { stopped++; };
  player.scheduleExtras(performance.now() / 1000 + 0.2);
  assert.equal(ends.length, 1);
  assert.ok(ends[0] < Infinity);
  player.clearLoop();
  player.scheduleExtras(performance.now() / 1000 + 0.2);
  assert.equal(stopped, 1);
  assert.equal(ends[1], Infinity);
});

test('the voice joins the phrase again when an interruption is over', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const player = new ChoirPlayer();
  const phrase = { key: 'a', startTick: 0, endTick: 4000 };
  const offsets = [];
  const start = performance.now() / 1000;
  Object.assign(player, { score: { measures: [1] }, playing: true, startCtx: start, nextGuide: 0 });
  player.guideEvents = [{ tick: 0, d: 2000, pitch: 60, phrase }, { tick: 2000, d: 2000, pitch: 62, phrase }];
  player.whenOf = (tick) => start + tick / 1000;
  player.tickAt = () => 1000;
  player.singer.get = () => ({ pad: 0.5, lead: 0.1 });
  const { audio } = player;
  audio.usingSynth = () => true;
  audio.ctx = { state: 'running', currentTime: 0, resume: async () => {} };
  audio.watchContext();
  audio.ctx.state = 'interrupted';
  audio.watchContext();
  audio.playSung = (sound, at, offset) => { if (!audio.cutOff) offsets.push(offset); };
  player.scheduleExtras(start + 0.2); // The phrase begins while nothing can be heard
  assert.equal(offsets.length, 0);
  audio.ctx.state = 'running';
  audio.watchContext();
  player.scheduleExtras(start + 0.2);
  assert.equal(offsets.length, 1);
  player.scheduleExtras(start + 0.2);
  assert.equal(offsets.length, 1, 'only once');
});
