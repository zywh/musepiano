import test from 'node:test';
import assert from 'node:assert/strict';

const fresh = (n) => import(`../public/js/steady-timer.js?${n}`);

function fakeWorker() {
  return { sent: [], postMessage(m) { this.sent.push(m); }, terminate() { this.ended = true; } };
}

test('the worker keeps the time, and a tick after stopping does nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { every, startWorker } = await fresh('worker');
  const worker = fakeWorker();
  startWorker(() => worker);
  let calls = 0;
  const stop = every(25, () => calls++);
  const { id, ms } = worker.sent[0];
  assert.equal(ms, 25);
  t.mock.timers.tick(1000);
  assert.equal(calls, 0, 'the timers of the page are not used');
  worker.onmessage({ data: id });
  worker.onmessage({ data: id });
  assert.equal(calls, 2);
  stop();
  stop();
  worker.onmessage({ data: id });
  assert.equal(calls, 2);
  assert.deepEqual(worker.sent.slice(1), [{ id }]);
});

test('when the worker fails, running timers go on with those of the page', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { every, startWorker } = await fresh('fails');
  const worker = fakeWorker();
  startWorker(() => worker);
  let calls = 0;
  const stop = every(25, () => calls++);
  worker.onerror();
  assert.ok(worker.ended);
  t.mock.timers.tick(100);
  assert.equal(calls, 4);
  stop();
  t.mock.timers.tick(100);
  assert.equal(calls, 4);
});

test('without a worker, after() calls once, and not when it was prevented', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { after } = await fresh('none');
  const calls = [];
  after(50, () => calls.push('a'));
  after(50, () => calls.push('b'))();
  t.mock.timers.tick(500);
  assert.deepEqual(calls, ['a']);
});
