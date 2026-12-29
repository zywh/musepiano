import test from 'node:test';
import assert from 'node:assert/strict';
import { OpenSongs, findSong, songLabels } from '../public/js/open-songs.js';

const data = (...bytes) => new Uint8Array(bytes).buffer;

test('the same file opened again is listed once, a changed file is another song', () => {
  const songs = new OpenSongs();
  const first = songs.add({ data: data(1, 2), filename: 'a.mid', title: 'Kyrie' });
  assert.equal(songs.add({ data: data(1, 2), filename: 'a.mid', title: 'Kyrie' }), first);
  assert.notEqual(songs.add({ data: data(1, 3), filename: 'a.mid', title: 'Kyrie' }).id, first.id);
  assert.equal(songs.list.length, 2);
});

test('songs with the same title can be told apart', () => {
  const songs = [{ title: 'Untitled', filename: 'a.mid' }, { title: 'Gloria', filename: 'g.mid' }, { title: 'Untitled', filename: 'b.mid' }];
  assert.deepEqual(songLabels(songs), ['Untitled (a.mid)', 'Gloria', 'Untitled (b.mid)']);
  assert.equal(findSong(songs, 'b.mid'), songs[2]);
  assert.equal(findSong(songs, 'untitled (B.mid)'), songs[2]);
});

test('songs with the same title and filename are numbered', () => {
  const songs = [
    { title: 'China Red', filename: 'China-Red-B-DZ.mscz' },
    { title: 'China Red', filename: 'China-Red-B-DZ.mscz' },
    { title: 'China Red', filename: 'China-Red-B-Live.mscz' },
  ];
  assert.deepEqual(songLabels(songs), [
    'China Red (China-Red-B-DZ.mscz) #1',
    'China Red (China-Red-B-DZ.mscz) #2',
    'China Red (China-Red-B-Live.mscz)',
  ]);
  assert.equal(findSong(songs, '#2'), songs[1]);
});

test('an exact title wins over a longer one that contains it', () => {
  const songs = [{ title: '朋友一生' }, { title: '朋友' }];
  assert.equal(findSong(songs, '朋友'), songs[1]);
  assert.equal(findSong(songs, '一生'), songs[0]);
  assert.equal(findSong(songs, ' '), undefined);
  assert.equal(findSong(songs, 'Gloria'), undefined);
});

test('remove deletes only the matching opened song', () => {
  const songs = new OpenSongs();
  const a = songs.add({ data: data(1), filename: 'a.mid', title: 'A' });
  const b = songs.add({ data: data(2), filename: 'b.mid', title: 'B' });
  assert.equal(songs.remove('missing'), false);
  assert.equal(songs.remove(a.id), true);
  assert.deepEqual(songs.list, [b]);
});
