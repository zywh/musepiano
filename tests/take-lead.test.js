import test from 'node:test';
import assert from 'node:assert/strict';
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
