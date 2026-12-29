import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ??= new EventTarget();
globalThis.document ??= new EventTarget();
const { AudioEngine } = await import('../public/js/audio.js');

function engine() {
  const audio = new AudioEngine();
  audio.usingSynth = () => true;
  const ctx = Object.assign(new EventTarget(), {
    state: 'suspended', currentTime: 0, baseLatency: 0.01, outputLatency: 0.02, resumed: 0,
    resume() { this.resumed++; return Promise.reject(new Error('not allowed')); },
  });
  audio.ctx = ctx;
  const turn = (state) => { ctx.state = state; audio.watchContext(); };
  const struck = [];
  audio.oscSend = (msg) => { if ((msg[0] & 0xf0) === 0x90) struck.push(msg[1]); };
  return { audio, ctx, turn, struck, strike: (n) => audio.emit([0x90, n, 80], performance.now(), 0) };
}

test('notes are left out while a phone call has taken the sound away', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { audio, ctx, turn, struck, strike } = engine();
  const news = [];
  const hear = (e) => news.push(e.detail.cutOff);
  window.addEventListener('piano:sound', hear);
  t.after(() => window.removeEventListener('piano:sound', hear));

  strike(60); // Before the first sound the browser is only waiting to begin
  turn('running');
  strike(61);
  turn('interrupted');
  strike(62);
  assert.deepEqual(struck, [60, 61]);

  const before = ctx.resumed;
  t.mock.timers.tick(3000);
  assert.equal(ctx.resumed - before, 3, 'it keeps trying to get the sound back');
  turn('running');
  strike(63);
  assert.deepEqual(struck, [60, 61, 63]);
  assert.deepEqual(news, [true, false]);
  const after = ctx.resumed;
  t.mock.timers.tick(3000);
  assert.equal(ctx.resumed, after, 'and stops trying once it is back');
  assert.equal(audio.cutOff, false);
});

test('a delay that no speaker has is not believed', () => {
  const { audio, ctx } = engine();
  assert.equal(audio.getLatencySec(), 0.02);
  ctx.outputLatency = 0.25; // Usual for Bluetooth
  assert.equal(audio.getLatencySec(), 0.25);
  ctx.outputLatency = 0.648;
  assert.equal(audio.getLatencySec(), 0.01);
});
