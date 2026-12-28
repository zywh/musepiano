import test from 'node:test';
import assert from 'node:assert/strict';
import { chosen, heardHere, keysNamed, partKeys } from '../public/js/device-parts.js';
import { ChoirPlayer } from '../public/js/player.js';

const roleNamed = (q) => ChoirPlayer.prototype.roleNamed(q);

/** The channels of a song with these [name, role] parts, and generated drums. */
function song(...parts) {
  return partKeys({
    view: 'karaoke',
    tracks: parts.map(([name, role]) => ({ name, role })),
    mixer: { channels: [
      ...parts.map(([name], index) => ({ id: `part${index + 1}`, index, kind: 'part', name, instrument: 'piano' })),
      { id: 'drums', kind: 'drums', name: 'Drums' },
    ] },
  });
}
const choir = song(['Soprano', 'soprano'], ['Alto', 'alto'], ['Tenor', 'tenor'], ['Bass', 'bass'], ['Piano', 'piano']);
const band = song(['Violin 1', ''], ['Violin 2', ''], ['Soprano 1', 'soprano'], ['Soprano 2', 'soprano'], ['Piano', 'piano']);
const ids = (set) => [...set].sort().join(' ');

test('parts are named as people say them', () => {
  assert.deepEqual(keysNamed(choir, 'Drums', roleNamed), ['drums']);
  assert.deepEqual(keysNamed(choir, '钢琴', roleNamed), ['piano']);
  assert.deepEqual(keysNamed(choir, 'tenor', roleNamed), ['tenor']);
  assert.deepEqual(keysNamed(band, 'violin', roleNamed), ['part/violin 1', 'part/violin 2']);
  assert.deepEqual(keysNamed(band, 'soprano', roleNamed), ['soprano/soprano 1', 'soprano/soprano 2']);
  assert.deepEqual(keysNamed(band, 'tenor', roleNamed), ['tenor'], 'a voice may come with the next song');
  assert.throws(() => keysNamed(choir, 'kazoo', roleNamed), /No part is called "kazoo"/);
});

test('a choice also fits the next song', () => {
  assert.equal(ids(chosen(band, ['soprano'])), 'part3 part4');
  assert.equal(ids(chosen(choir, ['soprano/soprano 1'])), 'part1');
  assert.equal(ids(chosen(choir, ['part/violin 1'])), '');
});

test('each part sounds once: a phone has the drums, a laptop the piano, the main device the rest', () => {
  const [phone, laptop, main] = [['drums'], ['piano'], null];
  assert.equal(ids(heardHere(choir, phone, [laptop, main])), 'drums');
  assert.equal(ids(heardHere(choir, laptop, [phone, main])), 'part5');
  assert.equal(ids(heardHere(choir, main, [phone, laptop])), 'part1 part2 part3 part4');
});

test('a device that plays alone plays everything, and an empty choice is silence', () => {
  assert.equal(heardHere(choir, ['drums'], []), null);
  assert.equal(heardHere(choir, null, [null]), null);
  assert.equal(ids(heardHere(choir, [], [null])), '');
});
