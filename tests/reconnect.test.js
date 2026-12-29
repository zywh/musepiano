import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location ??= { hostname: 'localhost', search: '', hash: '', origin: 'http://localhost' };
globalThis.WebSocket ??= class {};
const { McpClient } = await import('../public/js/mcp-client.js');

/** A page with an open connection. `answers`: whether the server still replies. */
function page(t, answers) {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  let connects = 0;
  const client = Object.assign(Object.create(McpClient.prototype), {
    closed: false, pingAt: 0, heardAt: 0, retryMs: 8000,
    ws: { readyState: WebSocket.OPEN, send() { if (answers()) client.heardAt = now + 1; } },
    _setRoomState() {}, connect() { connects++; },
  });
  return { client, count: () => connects, pass(sec) { for (let i = 0; i < sec; i += 5) { now += 5000; client._checkConnection(); } } };
}

test('a connection that answers is kept', (t) => {
  const { count, pass } = page(t, () => true);
  pass(60);
  assert.equal(count(), 0);
});

test('a connection that broke without a word is replaced within seconds', (t) => {
  let up = true;
  const { client, count, pass } = page(t, () => up);
  pass(10);
  up = false;
  pass(15);
  assert.equal(count(), 1);
  assert.equal(client.retryMs, 1000);
});
