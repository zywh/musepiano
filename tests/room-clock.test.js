import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomClock } from '../public/js/room-clock.js';

/** A device whose clock is `skew` ms behind the server's, asking over a connection with these delays. */
function device(skew, delays) {
  let now = 1000;
  const clock = new RoomClock(() => {}, () => now);
  const ask = ([up, down]) => {
    const sent = now;
    now += up;
    const server = now + skew;
    now += down;
    clock.answer(sent, server);
    now += 100;
  };
  delays.forEach(ask);
  return { clock, ask, now: () => now, jump: (ms) => { skew += ms; } };
}

test('two devices with different clocks mean the same instant', () => {
  const a = device(5_000_000, [[20, 20], [25, 25], [20, 20], [22, 22]]).clock;
  const b = device(-300, [[60, 60], [40, 40], [45, 45], [40, 40]]).clock;
  assert.ok(a.ready && b.ready);
  assert.ok(Math.abs(a.toServer(2000) - 5_002_000) < 1);
  assert.ok(Math.abs(b.toLocal(a.toServer(2000)) - 5_002_300) < 1);
});

test('messages that were held up do not disturb the clock', () => {
  const { clock } = device(700, [[20, 20], [400, 20], [21, 20], [20, 900], [20, 21], [20, 20]]);
  assert.ok(Math.abs(clock.toServer(0) - 700) < 2);
  assert.ok(clock.margin <= 20);
});

test('after a jump of a clock the old measurements are dropped', () => {
  const d = device(700, [[20, 20], [20, 20], [20, 20], [20, 20]]);
  d.jump(60_000);
  d.ask([20, 20]);
  assert.equal(d.clock.ready, false);
  assert.ok(Math.abs(d.clock.toServer(0) - 60_700) < 2);
});

test('answers without a usable time are ignored', () => {
  const { clock } = device(0, []);
  clock.answer(undefined, 5);
  clock.answer(1000, NaN);
  clock.answer(9999, 5);
  assert.equal(clock.samples.length, 0);
});
