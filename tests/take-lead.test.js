import test from 'node:test';
import assert from 'node:assert/strict';
import { shownParts } from '../public/js/parts.js';
import { ChoirPlayer } from '../public/js/player.js';

const NAMES = ['Soprano', 'Piano'];
const SCORE = `<score-partwise><part-list>${NAMES.map((n, i) => `<score-part id="P${i}"><part-name>${n}</part-name></score-part>`).join('')}</part-list>${
  NAMES.map((_, i) => `<part id="P${i}"><measure number="1"><attributes><divisions>1</divisions></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part>`).join('')}</score-partwise>`;

async function device(view) {
  const player = new ChoirPlayer();
  player.setView(view);
  await player.load(new TextEncoder().encode(SCORE).buffer, 'test.musicxml');
  return player;
}

const mix = (player) => {
  const { karaoke, mixer, tracks } = player.state();
  return {
    mutes: tracks.map((t) => t.mute),
    drums: [karaoke.drum, karaoke.drumKit, karaoke.drumStyle, karaoke.drumVol],
    guide: [karaoke.guide, karaoke.guideVol],
    channels: mixer.channels.filter((c) => c.kind === 'added').map((c) => [c.id, c.instrument, c.plays, c.vol]),
    solos: mixer.channels.filter((c) => c.solo).map((c) => c.id),
  };
};

for (const view of ['karaoke', 'score']) {
  test(`a device in the ${view} view that becomes the main device keeps the room's mix`, async () => {
    const main = await device('karaoke');
    main.setMute(0, true);
    main.setKaraoke({ drumKit: 'electronic', drumStyle: 'bossa', drumVol: 0.4, guide: 'male', guideVol: 0.3 });
    await main.applyCommand({ mixer: { add: [{ instrument: 'violin', plays: 'melody' }], channels: [{ channel: 'drums', solo: true }] } });
    const room = mix(main);
    assert.equal(room.channels.length, 1);
    assert.deepEqual(room.solos, ['drums']);

    const phone = await device(view);
    phone.mirror(main.state());
    assert.equal(phone.state().karaoke.guide, 'off', 'the guide stays with the main device');
    phone.takeLead();
    assert.equal(phone.inKaraoke, true);
    assert.deepEqual(mix(phone), room);
  });
}

test('a device that stops playing along gets its own mix back', async () => {
  const main = await device('karaoke');
  await main.applyCommand({ mixer: { add: [{ instrument: 'violin', plays: 'melody' }] } });
  const phone = await device('karaoke');
  const own = mix(phone);
  phone.mirror(main.state());
  phone.unfollow();
  assert.deepEqual(mix(phone), own);
});

test('a device that plays along has the parts of the main device, and its own again afterwards', async (t) => {
  const saved = {};
  const old = globalThis.localStorage;
  t.after(() => { globalThis.localStorage = old; });
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: (k) => { delete saved[k]; } };
  const phone = await device('karaoke');
  await phone.applyCommand({ parts: { add: [{ copyOf: 'soprano', timbre: 'cello' }], change: [{ part: 'part1', name: 'Mine' }] } });
  const store = saved['piano.parts.v1'];
  const list = (player) => player.state().tracks.map(({ index, name, removed, order, copyOf, color, timbre }) => [index, name, removed, order, copyOf, color, timbre]);
  const own = list(phone);

  globalThis.localStorage = undefined;
  const main = await device('karaoke');
  await main.applyCommand({ parts: { add: [{ copyOf: 'soprano', timbre: 'flute' }, { copyOf: 'piano', timbre: 'violin' }] } });
  await main.applyCommand({ parts: { remove: ['part3'], change: [{ part: 'part2', name: 'Band', color: '#38bdf8', position: 1 }] } });
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; }, removeItem: (k) => { delete saved[k]; } };

  phone.mirror(main.state());
  const live = (l) => l.filter((tr) => !tr[2]);
  assert.deepEqual(live(list(phone)), live(list(main)));
  assert.equal(phone.flatEvents.length, main.flatEvents.length);
  const browser = globalThis.localStorage;
  globalThis.localStorage = undefined; // The main device is another browser
  await main.applyCommand({ parts: { remove: ['part1'] } });
  globalThis.localStorage = browser;
  phone.mirror(main.state());
  assert.deepEqual(live(list(phone)), live(list(main)));
  assert.equal(saved['piano.parts.v1'], store, 'the room does not change what this browser remembers');
  phone.unfollow();
  assert.deepEqual(list(phone), own);
});

test('a part that is alone on the main device is a piano on all, and gets its sound back when the lead moves', async () => {
  const main = await device('score');
  main.setTimbre(0, 'choir');
  main.solo('soprano');
  const phone = await device('score');
  phone.mirror(main.state());
  phone.mirror(main.state());
  assert.equal(phone.tracks[0].timbre, 'grand-piano');
  phone.takeLead();
  assert.equal(phone.tracks[0].timbre, 'grand-piano');
  phone.all();
  assert.equal(phone.tracks[0].timbre, 'choir');
});

test('an instrument added after the lead moved gets an id of its own', async () => {
  const main = await device('karaoke');
  await main.applyCommand({ mixer: { add: [{ instrument: 'violin', plays: 'melody' }, { instrument: 'cello', plays: 'bass' }] } });
  await main.applyCommand({ mixer: { remove: ['added1'] } });
  const phone = await device('karaoke');
  phone.mirror(main.state());
  phone.takeLead();
  await phone.applyCommand({ mixer: { add: [{ instrument: 'flute', plays: 'melody' }] } });
  const ids = phone.mixer.added.map((a) => a.id);
  assert.equal(ids.length, 2);
  assert.equal(new Set(ids).size, 2);
});

test('after any changes to the parts, a device that plays along has the same parts, sounds and notes', async () => {
  let seed = 7;
  const pick = (n) => { seed = (seed * 48271) % 2147483647; return Math.floor((seed / 2147483647) * n); };
  const main = await device('karaoke');
  const phone = await device('karaoke');
  const parts = (player) => shownParts(player.tracks).map((tr) => [tr.index, tr.copyOf, tr.copyNo, tr.label, tr.timbre, tr.mute, player.flatEvents.filter((e) => e.track === tr.index).length]);
  phone.mirror(main.state());
  for (let i = 0; i < 300; i++) {
    const shown = shownParts(main.tracks);
    const some = `part${shown[pick(shown.length)].index + 1}`;
    const change = [
      { parts: { add: [{ copyOf: `part${1 + pick(2)}`, timbre: ['flute', 'cello', 'violin'][pick(3)] }] } },
      { parts: { remove: [some] } },
      { parts: { restore: ['part1'] } },
      { parts: { change: [{ part: some, name: `N${i}`, position: 1 + pick(3) }] } },
      { off: [some] },
      { parts: { reset: true } },
    ][pick(20) ? pick(5) : 5];
    await main.applyCommand(change).catch(() => {}); // Such as removing the last part
    if (pick(3)) phone.mirror(main.state());
    else continue;
    assert.deepEqual(parts(phone), parts(main), `after change ${i}: ${JSON.stringify(change)}`);
  }
});

test('a copy that takes the place of a removed one has its notes', async () => {
  const main = await device('karaoke');
  const phone = await device('karaoke');
  const change = async (parts) => { await main.applyCommand({ parts }); phone.mirror(main.state()); };
  await change({ add: [{ copyOf: 'part1', timbre: 'flute' }, { copyOf: 'part2', timbre: 'cello' }] });
  await change({ remove: ['part3'] });
  await change({ add: [{ copyOf: 'part1', timbre: 'violin' }] });
  assert.equal(phone.tracks[2].removed, false);
  assert.equal(phone.flatEvents.filter((e) => e.track === 2).length, main.flatEvents.filter((e) => e.track === 2).length);
});
