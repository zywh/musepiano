import test from 'node:test';
import assert from 'node:assert/strict';
import { ChoirPlayer } from '../public/js/player.js';

const NAMES = ['女高音', 'Violin 1', 'Violin 2', 'Cello', 'Piano'];
const SCORE = `<score-partwise><part-list>${NAMES.map((n, i) => `<score-part id="P${i}"><part-name>${n}</part-name></score-part>`).join('')}</part-list>${
  NAMES.map((_, i) => `<part id="P${i}"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part>`).join('')}</score-partwise>`;

async function loaded(view = 'score') {
  const player = new ChoirPlayer();
  player.setView(view);
  await player.load(new TextEncoder().encode(SCORE).buffer, 'test.musicxml');
  const heard = async (cmd) => (await player.applyCommand(cmd)).tracks.filter((t) => t.on).map((t) => t.name).join(', ');
  return { player, heard };
}

test('instruments are turned off and on by name', async () => {
  const { heard } = await loaded();
  assert.equal(await heard({ off: ['violin'] }), '女高音, Cello, Piano');
  assert.equal(await heard({ on: ['Violin 2'], off: ['soprano'] }), 'Violin 2, Cello, Piano');
  assert.equal(await heard({ off: ['all'], on: ['cello'] }), 'Cello');
  assert.equal(await heard({ on: ['女高', 'part5'] }), '女高音, Cello, Piano');
  assert.equal(await heard({ on: 'all' }), NAMES.join(', '));
});

test('an unknown name is an error and changes nothing', async () => {
  const { player, heard } = await loaded();
  await assert.rejects(player.applyCommand({ off: ['cello', 'tuba'] }), /"tuba".*part4 \(Cello\)/);
  await assert.rejects(player.applyCommand({ off: ['drums'] }), /"drums"/);
  await assert.rejects(player.applyCommand({ tracks: [{ index: 9, mute: true }] }), /no track 9/);
  assert.equal(await heard({}), NAMES.join(', '));
});

test('karaoke: drums and added instruments too, and "on" is heard beside a solo', async () => {
  const { player, heard } = await loaded('karaoke');
  await player.mixer.change({ add: [{ instrument: 'flute', plays: 'melody' }] });
  await player.applyCommand({ off: ['all'] });
  assert.ok(player.karaoke.drum === false && player.mixer.added[0].mute);
  await player.applyCommand({ on: ['drums', 'flute'] });
  assert.ok(player.karaoke.drum && !player.mixer.added[0].mute);
  assert.equal(await heard({ mixer: { channels: [{ channel: 'part4', solo: true }] } }), 'Cello');
  assert.equal(await heard({ on: ['piano'] }), 'Cello, Piano');
  await player.mixer.change({ reset: true, add: [{ instrument: 'violin', plays: 'harmony' }] });
  await player.applyCommand({ on: ['all'] });
  assert.equal(await heard({ off: ['violin'] }), '女高音, Cello, Piano');
  assert.ok(player.mixer.added[1].mute);
});

test('two violins of a MuseScore file keep their own names', async () => {
  const part = (id, long) => `<Part id="${id}"><Staff id="${id}"/><trackName>${long}</trackName><Instrument><longName>${long}</longName><trackName>Violin</trackName></Instrument></Part>`;
  const staff = (id) => `<Staff id="${id}"><Measure><voice><Chord><durationType>whole</durationType><Note><pitch>60</pitch></Note></Chord></voice></Measure></Staff>`;
  const file = `<museScore version="4.60"><Score><Division>480</Division>${part(1, 'Violin 1')}${part(2, 'Violin 2')}${staff(1)}${staff(2)}</Score></museScore>`;
  const player = new ChoirPlayer();
  await player.load(new TextEncoder().encode(file).buffer, 'test.mscx');
  await player.applyCommand({ off: ['Violin 2'] });
  assert.deepEqual(player.state().tracks.map((t) => [t.name, t.on]), [['Violin 1', true], ['Violin 2', false]]);
});
