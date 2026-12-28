import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScoreBuffer } from '../public/js/parser.js';
import { splitWords, wordStarts } from '../public/js/words.js';
import { TPB, lyricMidi, phrases, songs } from './lyric-fixtures.js';

const parse = (data) => parseScoreBuffer(data, 'song.mid');
const texts = async (data) => (await parse(data)).lyricLines.map((l) => l.text);
const twice = (list) => [...list, ...list];
const bare = (s) => s.replace(/\s/g, '');

test('line marks and spaces in the file decide the lines', async () => {
  assert.deepEqual(await texts(songs['zh-marked']()), twice(phrases.chinese));
  assert.deepEqual(await texts(songs['zh-spaced']()), twice(phrases.chinese));
  assert.deepEqual(await texts(songs['en-marked']()), twice(phrases.english));
});

test('Chinese lyrics with few or no marks are not one endless line, and no word is cut', async () => {
  for (const name of ['zh-unmarked', 'zh-one-mark', 'zh-verse-marks']) {
    const lines = await texts(songs[name]());
    assert.equal(lines.join(''), twice(phrases.chinese).join(''), name);
    for (const line of lines) assert.ok(line.length <= 24, `${name}: ${line}`);
    for (const word of ['为什么', '什么', '坚持', '星星', '故事']) {
      const count = (s) => s.split(word).length;
      assert.equal(lines.reduce((n, l) => n + count(l) - 1, 1), count(twice(phrases.chinese).join('')), `${name}: ${word}`);
    }
  }
});

test('every syllable keeps its own time', async () => {
  for (const [name, make] of Object.entries(songs)) {
    const score = await parse(make());
    const sung = score.lyricLines.flatMap((l) => l.syllables);
    const notes = score.tracks[0].notes;
    assert.deepEqual(sung.map((s) => s.tick), notes.map((n) => n.startTick), name);
    assert.deepEqual(sung.map((s) => s.endTick), notes.map((n) => n.endTick), name);
  }
});

test('a marked line stays whole up to two rows', async () => {
  const line = '我们沿着河流歌唱为什么远方总是明亮因为心里';
  const words = [...line].map((c, i) => [(i ? '' : '/') + c, 0.5]);
  assert.deepEqual(await texts(lyricMidi([...words, ...words])), [line, line]);
});

test('a space after every character does not mark phrases', async () => {
  const lines = await texts(lyricMidi([...phrases.chinese[0]].map((c) => [c + ' ', 0.5])));
  assert.deepEqual(lines, [phrases.chinese[0]]);
});

test('line ends inside one lyric event leave a space, and nothing is lost', async () => {
  const [first, second] = phrases.english;
  assert.deepEqual(await texts(lyricMidi([[`${first}\r\n${second}`, 8]])), [`${first} ${second}`]);
});

test('syllables of one English word stay together', async () => {
  const words = Array.from({ length: 12 }, () => [['won', 0.5], ['der', 0.5], ['ful ', 0.5]]).flat();
  const score = await parse(lyricMidi(words));
  assert.ok(score.lyricLines.length > 1);
  for (const l of score.lyricLines) assert.match(l.text, /^(wonderful ?)+$/);
  assert.equal(score.lyricLines[1].startTick % (1.5 * TPB), 0);
});

test('words of a line', () => {
  assert.deepEqual(splitWords('坚持什么，'), ['坚持', '什么，']);
  assert.deepEqual(splitWords("Don't stop the music"), ["Don't", 'stop', 'the', 'music']);
  assert.deepEqual(wordStarts([...'坚持什么'].map((text) => ({ text, join: true }))), [true, false, true, false]);
  for (const s of ['我爱 rock-n-roll 和（音乐）！', 'やさしい風', phrases.chinese.join('')]) assert.equal(splitWords(s).join(''), bare(s));
});
