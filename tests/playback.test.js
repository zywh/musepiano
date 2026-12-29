import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseScoreBuffer } from '../public/js/parser.js';
import { ChoirPlayer } from '../public/js/player.js';
import { playOrder } from '../public/js/repeats.js';
import { describeTempo, resolveTempos } from '../public/js/tempo-map.js';

const bytes = (text) => new TextEncoder().encode(text).buffer;
const bars = (order) => order.map((i) => i + 1).join(' ');
const playedBars = (score) => score.played.measures.map((m) => m.number).join(' ');
const words = (score) => score.lyricLines.map((l) => l.text).join(' ');

/** A MusicXML score with one whole note per measure; each item is { before, words, after }. */
function xml(measures) {
  const body = measures.map(({ before = '', lyrics = [], after = '' }, i) => `<measure number="${i + 1}">
    ${i ? '' : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>'}${before}
    <note><pitch><step>${'CDEFGAB'[i % 7]}</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice>
    ${lyrics.map((w, v) => (w ? `<lyric number="${v + 1}"><text>${w}</text></lyric>` : '')).join('')}</note>${after}</measure>`).join('');
  return bytes(`<score-partwise><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`);
}
const bar = (inside) => `<barline>${inside}</barline>`;
const FORWARD = bar('<repeat direction="forward"/>');
const BACK = bar('<repeat direction="backward"/>');
const tempo = (text, bpm) => `<direction><direction-type><words>${text}</words></direction-type><sound tempo="${bpm}"/></direction>`;

/** Plays a score on a pretend clock and MIDI device; returns when each note starts and ends, in ms. */
async function perform(score, t, { from = 0, tempoPct = 100, during = {} } = {}) {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', () => 1);
  t.mock.method(globalThis, 'clearInterval', () => {});
  const player = new ChoirPlayer();
  t.after(() => player.stop(true));
  player.audio.usingSynth = () => false;
  player.audio.ensureOutput = async () => {};
  const on = [];
  player.audio.midiOut = {
    id: 'test', name: 'test',
    send: ([status, pitch], at) => { if ((status & 0xf0) === 0x90) on.push({ pitch, at: Math.round(at - 1120) }); },
  };
  await player.load(score, 'test.musicxml');
  player.setTempo(tempoPct);
  if (from) player.setFrom(...[from].flat());
  await player.play();
  for (let step = 0; player.playing && step < 40000; step++) {
    now += 25;
    player.schedule();
    during[now - 1000]?.(player);
  }
  return { player, on, times: on.map((n) => n.at) };
}

test('tempo changes are followed while playing', async (t) => {
  const score = xml([{ before: tempo('Vivace', 120) }, {}, { before: tempo('Largo', 60) }, {}]);
  assert.deepEqual((await perform(score, t)).times, [0, 2000, 4000, 8000]);
});

test('the tempo control scales every section', async (t) => {
  const score = xml([{ before: tempo('Vivace', 120) }, { before: tempo('Largo', 60) }, {}]);
  assert.deepEqual((await perform(score, t, { tempoPct: 50 })).times, [0, 4000, 12000]);
});

test('changing the tempo control after a tempo change keeps the place', async (t) => {
  const score = xml([{ before: tempo('Vivace', 120) }, { before: tempo('Largo', 60) }, {}, {}]);
  const { times } = await perform(score, t, { during: { 4125: (p) => p.setTempo(50) } });
  assert.deepEqual(times.slice(0, 2), [0, 2000]);
  // 2 s into the slow bar, its other 2 s take 4 s, after the 40 ms restart delay.
  assert.ok(Math.abs(times[2] - 8035) <= 2, String(times[2]));
});

test('a tempo returns to the earlier speed, not to the number saved with it', () => {
  const mark = (tick, bpm, text, visible) => ({ tick, bpm, usPerBeat: 60e6 / bpm, ...describeTempo(text, visible) });
  const bpms = (...marks) => resolveTempos(marks).map((x) => x.bpm);
  assert.deepEqual(bpms(mark(0, 82, '♩ = 82'), mark(9, 120, 'a tempo')), [82, 82]);
  assert.deepEqual(bpms(mark(0, 82, '♩ = 82'), mark(5, 60, 'rit.'), mark(9, 120, 'a tempo')), [82, 60, 82]);
  assert.deepEqual(bpms(mark(0, 82, '♩ = 82'), mark(5, 60, '', false), mark(9, 120, 'a tempo')), [82, 60, 82]);
  assert.deepEqual(bpms(mark(0, 90, 'Andante'), mark(5, 140, 'Allegro'), mark(9, 120, 'Tempo I')), [90, 140, 90]);
  assert.deepEqual(bpms(mark(0, 172, 'Vivace'), mark(5, 116, 'Allegretto')), [172, 116]);
});

test('playing order of repeats, endings and jumps', () => {
  const order = (marks, n) => bars(playOrder(marks, n));
  assert.equal(order([], 3), '1 2 3');
  assert.equal(order([, { start: true }, { end: 2 }], 4), '1 2 3 2 3 4');
  assert.equal(order([, { end: 2 }, , { end: 3 }], 4), '1 2 1 2 3 4 3 4 3 4');
  assert.equal(order([, { endings: [1], end: 2 }, { endings: [2] }], 4), '1 2 1 3 4');
  assert.equal(order([, { endings: [1, 2], end: 2 }, { endings: [3] }], 4), '1 2 1 2 1 3 4');
  assert.equal(order([, { endings: [1], end: 2 }], 4), '1 2 1 3 4');
  assert.equal(order([, { endings: [1], end: 2 }, { endings: [2] }, , { endings: [1], end: 2 }, { endings: [2] }], 6), '1 2 1 3 4 5 4 6');
  assert.equal(order([, { fine: true }, , { jump: 'start' }], 4), '1 2 3 4 1 2');
  assert.equal(order([, { segno: true }, { toCoda: true }, { jump: 'segno' }, { coda: true }], 6), '1 2 3 4 2 3 5 6');
  assert.equal(order([, { endings: [1], end: 2 }, { endings: [2] }, { jump: 'start' }], 4), '1 2 1 3 4 1 3 4');
  assert.equal(order([{ jump: 'segno' }], 2), '1 2');
  // A second ending written before the first, which closes the piece with Fine.
  assert.equal(order([{ start: true }, { endings: [2], fine: true }, { endings: [1] }, { end: 2 }], 4), '1 3 4 1 2');
});

test('MusicXML repeats play again, and the lyrics move on to the next verse', async (t) => {
  const file = () => xml([{ before: FORWARD, lyrics: ['one', 'two'] }, { lyrics: ['all'], after: BACK }, { lyrics: ['end'] }]);
  const score = await parseScoreBuffer(file(), 'x.musicxml');
  assert.equal(playedBars(score), '1 2 1 2 3');
  assert.equal(score.measures.length, 3);
  assert.equal(score.durationSec, 10);
  assert.equal(words(score), 'one all two all end');
  const { on, player } = await perform(file(), t);
  assert.deepEqual(on.map((n) => n.pitch), [60, 62, 60, 62, 64]);
  assert.deepEqual(on.map((n) => n.at), [0, 2000, 4000, 6000, 8000]);
  assert.deepEqual(player.state().playOrder, [[1, 2], [1, 3]]);
});

test('playing can start from the second time through', async (t) => {
  const { on } = await perform(xml([{ before: FORWARD }, { after: BACK }, {}]), t, { from: [2, 2] });
  assert.deepEqual(on.map((n) => n.pitch), [62, 64]);
});

test('pausing the second time through goes on from there', async (t) => {
  const score = xml([{ before: FORWARD }, { after: BACK }, {}]);
  const { on } = await perform(score, t, { during: { 5125: (p) => { p.pause(); p.play(); } } });
  // The tail of the interrupted note is not struck again; the bars after it follow.
  assert.deepEqual(on.map((n) => n.pitch), [60, 62, 60]);
});

test('a loop stays inside its bars', async (t) => {
  const score = xml([{ before: FORWARD }, { after: BACK }, {}]);
  const { on } = await perform(score, t, { from: 1, during: { 25: (p) => p.setLoop(1, 2), 9000: (p) => p.stop(true) } });
  assert.deepEqual(on.slice(0, 4).map((n) => n.pitch), [60, 62, 60, 62]);
});

test('transposing moves the repeated notes too', async (t) => {
  const { on } = await perform(xml([{ before: FORWARD }, { after: BACK }]), t, { during: { 25: (p) => p.setTranspose(2) } });
  assert.deepEqual(on.slice(-3).map((n) => n.pitch), [64, 62, 64]);
});

test('MusicXML endings and D.C. al Fine', async () => {
  const ending = (n, type) => `<ending number="${n}" type="${type}"/>`;
  const endings = await parseScoreBuffer(xml([
    { before: FORWARD },
    { before: bar(ending(1, 'start')), after: bar(ending(1, 'stop') + '<repeat direction="backward"/>') },
    { before: bar(ending(2, 'start')), after: bar(ending(2, 'discontinue')) },
    {},
  ]), 'x.musicxml');
  assert.equal(playedBars(endings), '1 2 1 3 4');
  const dc = await parseScoreBuffer(xml([
    { after: '<direction><sound fine="yes"/></direction>' }, { after: '<direction><sound dacapo="yes"/></direction>' },
  ]), 'x.musicxml');
  assert.equal(playedBars(dc), '1 2 1');
});

test('MuseScore repeats, endings and a tempo', async () => {
  const chord = (extra = '') => `<Chord><durationType>whole</durationType>${extra}<Note><pitch>60</pitch></Note></Chord>`;
  const volta = (n) => `<Spanner type="Volta"><Volta><endings>${n}</endings></Volta><next><location><measures>1</measures></location></next></Spanner>`;
  const mark = (bps, text, type = '') => `<Tempo><tempo>${bps}</tempo>${type}<text>${text}</text></Tempo>`;
  const score = await parseScoreBuffer(bytes(`<museScore version="4.60"><Score><Division>480</Division><Part><Staff id="1"/><trackName>Soprano</trackName></Part><Staff id="1">
    <Measure><startRepeat/><voice>${mark(1, '= 60')}${chord()}</voice></Measure>
    <Measure><endRepeat>2</endRepeat><voice>${volta(1)}${chord()}</voice></Measure>
    <Measure><voice>${volta(2)}${mark(2, 'a tempo', '<type>aTempo</type>')}${chord()}</voice></Measure>
    <Measure><voice>${chord()}</voice></Measure></Staff></Score></museScore>`), 'x.mscx');
  assert.equal(playedBars(score), '1 2 1 3 4');
  assert.equal(score.durationSec, 20);
});

test('MuseScore reads tempo markings placed on later staves and keeps the first staff at the same tick', async () => {
  const chord = () => '<Chord><durationType>whole</durationType><Note><pitch>60</pitch></Note></Chord>';
  const mark = (bps, text) => `<Tempo><tempo>${bps}</tempo><text>${text}</text></Tempo>`;
  const score = await parseScoreBuffer(bytes(`<museScore version="4.60"><Score><Division>480</Division>
    <Part><Staff id="1"/><trackName>Lead Vocal</trackName></Part>
    <Part><Staff id="2"/><trackName>Piano RH</trackName></Part>
    <Staff id="1"><Measure><voice>${chord()}</voice></Measure><Measure><voice>${mark(1.5, '= 90')}${chord()}</voice></Measure></Staff>
    <Staff id="2"><Measure><voice>${mark(1.116667, '= 67')}${chord()}</voice></Measure><Measure><voice>${mark(2, '= 120')}${chord()}</voice></Measure></Staff>
    </Score></museScore>`), 'later-staff.mscx');
  assert.deepEqual(score.tempos.map((t) => ({ tick: t.tick, bpm: t.bpm })), [{ tick: 0, bpm: 67 }, { tick: 1920, bpm: 90 }]);
  assert.equal(score.measures[0].bpm, 67);
  assert.equal(score.measures[1].bpm, 90);
});

test('ABC repeats and endings', async () => {
  const abc = async (tune) => playedBars(await parseScoreBuffer(bytes(`X:1\nT:t\nM:4/4\nL:1/1\nK:C\n${tune}\n`), 'x.abc'));
  assert.equal(await abc('|: C | D :| E |]'), '1 2 1 2 3');
  assert.equal(await abc('C | D :|: E | F :|'), '1 2 1 2 3 4 3 4');
  assert.equal(await abc('|: C |1 D :|2 E || F |'), '1 2 1 3 4');
  assert.equal(await abc('|: C |[1 D :|[2 E |]'), '1 2 1 3');
});

test('the sample scores without repeats play front to back', async () => {
  for (const name of ['amazing-grace.musicxml', 'ode-to-joy.mscx', 'ode-to-joy.mxl', 'bach-chorale-bwv-269.mid', 'beethoven-moonlight-sonata-mvt1.mid']) {
    const file = await readFile(new URL(`../samples/${name}`, import.meta.url));
    const score = await parseScoreBuffer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), name);
    assert.equal(score.played.straight, true, name);
    assert.ok(score.durationSec > 5, name);
  }
});

test('a note held over several measures stops where the music repeats', async () => {
  const held = (types, before = '', after = '') => `${before}<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration>${types.map((x) => `<tie type="${x}"/>`).join('')}<voice>1</voice></note>${after}`;
  const score = await parseScoreBuffer(bytes(`<score-partwise><part-list><score-part id="P1"><part-name>Soprano</part-name></score-part></part-list><part id="P1">
    <measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>${held(['start'])}</measure>
    <measure number="2">${held(['stop', 'start'], '', BACK)}</measure>
    <measure number="3">${held(['stop'])}</measure></part></score-partwise>`), 'test.musicxml');
  assert.equal(playedBars(score), '1 2 1 2 3');
  const bar = score.played.measures[0].endTick;
  assert.deepEqual(score.played.tracks[0].notes.map((n) => [n.startTick / bar, n.endTick / bar]), [[0, 2], [2, 5]]);
});
