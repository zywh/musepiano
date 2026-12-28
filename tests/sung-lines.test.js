import test from 'node:test';
import assert from 'node:assert/strict';
import { ChoirPlayer } from '../public/js/player.js';
import { buildDrumEvents } from '../public/js/drums.js';
import { linesAt, mergeVoices } from '../public/js/sung-lines.js';
import { lyricMidi } from './lyric-fixtures.js';

/** A score in 4/4 with one note a beat. Each part is [name, words]; a word is one syllable, and "." is a rest. */
const xml = (parts) => new TextEncoder().encode(`<score-partwise><part-list>${parts.map(([name], i) => `<score-part id="P${i}"><part-name>${name}</part-name></score-part>`).join('')}</part-list>${
  parts.map(([, words], i) => {
    const beats = words.replace(/\|/g, ' ').trim().split(/\s+/);
    const bars = Array.from({ length: Math.ceil(beats.length / 4) }, (_, m) => beats.slice(m * 4, m * 4 + 4));
    return `<part id="P${i}">${bars.map((bar, m) => `<measure number="${m + 1}">${m ? '' : '<attributes><divisions>1</divisions></attributes>'}${bar.map((w) => (w === '.'
      ? '<note><rest/><duration>1</duration></note>'
      : `<note><pitch><step>${'GECA'[i % 4]}</step><octave>4</octave></pitch><duration>1</duration>${w === '-' ? '' : `<lyric><syllabic>single</syllabic><text>${w}</text></lyric>`}</note>`)).join('')}</measure>`).join('')}</part>`;
  }).join('')}</score-partwise>`).buffer;

async function open(...parts) {
  const player = new ChoirPlayer();
  player.setView('karaoke');
  await player.load(xml(parts), 'song.musicxml');
  return player;
}
const lines = (player) => player.lyricLines().map((l) => `${l.parts.map((i) => player.tracks[i].name).join('+')}: ${l.text}`);
/** The words on the stage at a beat, counted from 0. */
const stage = (player, beat) => player.lyricsAt(beat * player.score.tpb).cur.map((l) => l.text);

const DUET = [
  ['Soprano', '风 吹 过 山 | . . . . | . . . . | 我 们 歌 唱 | . . . . | 白 云 飞 扬'],
  ['Tenor', '. . . . | . 河 流 远 | 去 . . . | 我 们 歌 唱 | . . . . | 青 草 生 长'],
  ['Piano', '- - - - | - - - - | - - - - | - - - - | - - - - | - - - -'],
];

test('the stage shows the words of whoever sings, and shared words once', async () => {
  const player = await open(...DUET);
  assert.deepEqual(stage(player, 1), ['风吹过山']);
  assert.deepEqual(stage(player, 6), ['河流远去']);
  assert.equal(player.lyricsAt(6 * player.score.tpb).next.startTick, 12 * player.score.tpb);
  const shared = player.lyricLines().filter((l) => l.text.includes('我们歌唱'));
  assert.equal(shared.length, 1);
  assert.equal(lines(player).join().match(/我们歌唱/g).length, 1);
});

test('parts that sing different words at the same time have a line each', async () => {
  const player = await open(['Soprano', '白 云 飞 扬 | . . . .'], ['Tenor', '青 草 生 长 | . . . .']);
  assert.deepEqual(stage(player, 1), ['白云飞扬', '青草生长']);
  const { cur } = player.lyricsAt(0);
  assert.deepEqual(cur.map((l) => l.group), ['female', 'male']);
  assert.equal(player.state().currentLyric, '白云飞扬 / 青草生长');
});

test('parts that hold the same words for different times still share one line', async () => {
  const player = await open(['Soprano', '荣 - - 耀 | 归 于 你 .'], ['Alto', '荣 耀 - - | 归 于 你 .']);
  assert.deepEqual(lines(player), ['Soprano+Alto: 荣耀归于你']);
});

test('an echo of words that were sung together is shown', async () => {
  const player = await open(['Soprano', '你 为 我 来 | - - - -'], ['Bass', '你 为 我 来 | . 为 我 .']);
  assert.deepEqual(lines(player), ['Soprano+Bass: 你为我来', 'Bass: 为我']);
});

test('shared words stay until the last part has sung them', async () => {
  const player = await open(['Soprano', '荣 耀 . . | . . . . | 归 于 你 .'], ['Bass', '荣 耀 - - | - - . . | 归 于 你 .']);
  assert.equal(player.lyricLines().length, 2);
  assert.deepEqual(stage(player, 5), ['荣耀']);
  assert.deepEqual(stage(player, 7), ['归于你']);
});

test('shared words are up as soon as the first part sings them', async () => {
  const player = await open(['Soprano', '白 云 飞 扬 | 荣 耀 归 .'], ['Bass', '. . . 荣 | - 耀 归 .']);
  const at = stage(player, 3);
  assert.ok(at.some((l) => l.includes('荣')) && at.some((l) => l.includes('扬')), at.join(' / '));
});

test('measures keep a word that is only spelled like a piece of another', async () => {
  const player = await open(['Soprano', 'the . . .'], ['Tenor', 'he . . .'], ['Bass', 'the . . .']);
  assert.equal(player.getMeasures().measures[0].lyrics, 'the / he');
});

test('parts that end a line differently each have the whole line', async () => {
  const player = await open(['Soprano', 'we sing for joy'], ['Bass', 'we sing for peace']);
  assert.deepEqual(lines(player), ['Soprano: we sing for joy', 'Bass: we sing for peace']);
  assert.deepEqual(player.lyricLines().map((l) => l.group), ['female', 'male']);
});

test('a part that joins in for the end of a line adds no second line', async () => {
  const player = await open(['Soprano', 'we sing for joy'], ['Bass', '. . for joy']);
  assert.deepEqual(lines(player), ['Soprano: we sing for joy']);
});

test('words in one event are compared with their spaces', async () => {
  const player = await open(['Soprano', 'nowhere . . .'], ['Bass', 'now&#160;here . . .']);
  assert.equal(player.lyricLines().length, 2);
  assert.equal(player.getMeasures().measures[0].lyrics.split(' / ').length, 2);
});

test('a word is never cut where parts stop singing the same', async () => {
  const words = (list) => ({ tick: 0, lines: [{ startTick: 0, endTick: list.length * 480, text: list.join(''), syllables: list.map((text, i) => ({ tick: i * 480, endTick: (i + 1) * 480, text, join: i < list.length - 1 })) }] });
  const merged = mergeVoices([{ track: 0, ...words(['in', 'ter', 'nal']) }, { track: 1, ...words(['in', 'ter', 'est']) }], 480);
  assert.deepEqual(merged.map((l) => l.text), ['internal', 'interest']);
});

test('the same words a bar later are a line of their own', async () => {
  const player = await open(['Soprano', '仰 瞻 圣 范 | - - - .'], ['Bass', '. . . . | 仰 瞻 圣 范']);
  assert.deepEqual(stage(player, 5), ['仰瞻圣范', '仰瞻圣范']);
});

test('a song with one sung part keeps its lines, whatever the part is called', async () => {
  for (const name of ['Soprano', 'Tenor', 'Lead Vocal']) {
    const player = await open(['Flute', '- - - - | - - - -'], [name, '风 吹 过 山 | . 河 流 远']);
    assert.deepEqual(player.lyricLines().map((l) => l.text), player.score.lyricLines.map((l) => l.text), name);
    assert.ok(player.lyricLines().every((l) => l.group === 'everyone'));
  }
  // Karaoke MIDI, with the words in a track of their own or on the tune
  const player = new ChoirPlayer();
  await player.load(lyricMidi([['风', 1], ['吹', 1], ['过', 1], ['山', 1]]), 'song.mid');
  assert.deepEqual(player.lyricLines().map((l) => l.text), ['风吹过山']);
});

test('a song without words has no lines', async () => {
  const player = await open(['Soprano', '- - - -']);
  assert.deepEqual(player.lyricsAt(0), { prev: null, cur: [], next: null });
  assert.equal(player.state().currentLyric, '');
});

test('a muted part keeps its words, and a removed one takes them along', async () => {
  const player = await open(...DUET);
  await player.applyCommand({ off: ['tenor'] });
  assert.deepEqual(stage(player, 6), ['河流远去']);
  await player.applyCommand({ parts: { remove: ['tenor'] } });
  assert.ok(!lines(player).join().includes('河流'));
  assert.match(stage(player, 21).join(' / '), /^[^/]*白云飞扬$/);
  await player.applyCommand({ parts: { restore: ['tenor'], remove: ['soprano'] } });
  assert.deepEqual(stage(player, 21).join(), player.score.voices[1].lines.at(-1).text);
  assert.ok(!lines(player).join().includes('白云'));
  // With nobody left to follow, whoever sings along still needs the words.
  await player.applyCommand({ parts: { remove: ['tenor'] } });
  assert.deepEqual(stage(player, 1), ['风吹过山']);
});

test('a copied part never doubles the words, and stands in for a removed original', async () => {
  const player = await open(...DUET);
  const before = lines(player);
  await player.applyCommand({ parts: { add: [{ copyOf: 'tenor', timbre: 'flute' }] } });
  assert.deepEqual(lines(player), before);
  await player.applyCommand({ parts: { remove: ['part2'] } });
  assert.deepEqual(lines(player), before);
});

test('a renamed part is called by its new name', async () => {
  const player = await open(...DUET);
  const groups = () => [...new Set(player.lyricLines().map((l) => l.group))];
  assert.ok(groups().includes('male'));
  await player.applyCommand({ parts: { change: [{ part: 'tenor', name: 'David' }] } });
  assert.ok(!groups().includes('male'));
});

test('measures list the words of every part, shared ones once', async () => {
  const player = await open(...DUET);
  assert.deepEqual(player.getMeasures().measures.map((m) => m.lyrics), ['风吹过山', '河流远', '去', '我们歌唱', '', '白云飞扬 / 青草生长']);
});

test('the drums and the guide know who sings: the first voice, and the leading part', async () => {
  const player = await open(['Soprano', '. . . . | . . . . | 白 云 飞 扬'], ['Tenor', '. . . . | 青 草 生 长 | . . . .']);
  const alone = await open(['Tenor', '. . . . | 青 草 生 长 | . . . .']);
  assert.deepEqual(buildDrumEvents(player.score.played).slice(0, 8), buildDrumEvents(alone.score.played).slice(0, 8));
  assert.deepEqual(player.score.played.lyricLines.map((l) => l.text), ['白云飞扬']);
});

test('a shared word stays up until the last of three staggered parts has sung it', () => {
  const line = (text, tick, endTick) => ({ text, startTick: tick, endTick, syllables: [{ text, tick, endTick }] });
  const merged = mergeVoices([
    { track: 0, lines: [line('hello', 0, 1), line('friend', 10, 11)] },
    { track: 1, lines: [line('hello', 1, 2)] },
    { track: 2, lines: [line('hello', 2, 6)] },
  ], 1);
  assert.deepEqual(merged.map((l) => [l.text, l.startTick, l.endTick]), [['hello', 0, 6], ['friend', 10, 11]]);
  assert.deepEqual(linesAt(merged, 4, 1).cur.map((l) => l.text), ['hello']);
});

test('an early entry has its row beside a line that a third part holds', () => {
  const line = (text, tick, endTick) => ({ text, startTick: tick, endTick, syllables: [{ text, tick, endTick }] });
  const merged = mergeVoices([
    { track: 0, lines: [line('long', 0, 8)] },
    { track: 1, lines: [line('intro', 0, 4), line('hello', 4, 6)] },
    { track: 2, lines: [line('hello', 3, 6)] },
  ], 1);
  assert.deepEqual(linesAt(merged, 3, 1).cur.map((l) => l.text), ['long', 'intro', 'hello']);
  assert.deepEqual(linesAt(merged, 5, 1).cur.map((l) => l.text), ['long', 'hello']);
});

test('a repeated word is not taken for one word that another part sings later', () => {
  const line = (text, ...ticks) => ({ text, startTick: ticks[0], endTick: ticks.at(-1) + 1, syllables: text.split(' ').map((w, i) => ({ text: w, space: true, tick: ticks[i], endTick: ticks[i] + 1 })) });
  const merged = mergeVoices([
    { track: 0, lines: [line('we sing', 0, 1), line('other joy', 4, 6)] },
    { track: 1, lines: [line('we sing joy joy', 0, 1, 2, 3)] },
  ], 1);
  assert.ok(merged.some((l) => l.voice === 1 && l.syllables.filter((s) => s.text === 'joy').length === 2));
  assert.equal(merged.find((l) => l.text === 'other joy').startTick, 4);
});
