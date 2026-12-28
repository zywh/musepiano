import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ??= new EventTarget();
globalThis.location ??= new URL('http://localhost:8080/');
const { McpClient } = await import('../public/js/mcp-client.js');

const page = (state) => Object.assign(Object.create(McpClient.prototype), { roomState: null, locked: false, ...state });
const change = (client, state) => {
  Object.assign(client, state);
  window.dispatchEvent(new Event('piano:room'));
};

test('files loaded while the page connects wait until it is in the room', async () => {
  const client = page();
  const waiting = client.whenInRoom(1000);
  change(client, {}); // Still offline
  change(client, { roomState: { songs: [] } });
  assert.equal(await waiting, true);
});

test('files do not wait for a private room or beyond the time limit', async () => {
  assert.equal(await page({ locked: true }).whenInRoom(60000), false);
  const client = page();
  const waiting = client.whenInRoom(60000);
  change(client, { locked: true });
  assert.equal(await waiting, false);
  assert.equal(await page().whenInRoom(5), false);
});
