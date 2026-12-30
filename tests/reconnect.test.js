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

test('a connection that never opens is given up', (t) => {
  const { client, count, pass } = page(t, () => true);
  client.ws.readyState = WebSocket.CONNECTING;
  client.connectAt = performance.now();
  pass(5);
  assert.equal(count(), 0, 'a slow network gets its time');
  pass(5);
  assert.equal(count(), 1);
});

test('a network that comes back replaces a connection that was begun before', (t) => {
  const { client, count, pass } = page(t, () => true);
  client.ws.readyState = WebSocket.CONNECTING;
  client.connectAt = performance.now();
  client._reconnectNow();
  assert.equal(count(), 0, 'one that was only just begun is kept');
  pass(5);
  client._reconnectNow();
  assert.equal(count(), 1);
});

test('a page without https can ask the room too', async (t) => {
  t.mock.method(crypto, 'randomUUID', () => { throw new TypeError('crypto.randomUUID is not a function'); });
  const client = Object.create(McpClient.prototype);
  const sent = [];
  Object.assign(client, { requests: new Map(), ws: { readyState: WebSocket.OPEN }, _send: (msg) => sent.push(msg) });
  for (const type of ['transport', 'along']) client.request({ type });
  assert.equal(new Set(sent.map((m) => m.reqId)).size, 2);
  for (const { timer } of client.requests.values()) clearTimeout(timer);
});
