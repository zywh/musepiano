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

test('MCP acknowledges the room change on the source connection and keeps leading zeros', async () => {
  const events = [];
  const client = page({
    room: 'HOME',
    _send(message) { events.push(message); },
    setRoom(room) { events.push(room); },
    _recordLog() {},
  });
  const switchRoom = (toRoom) => client._handleRpc({ id: '1', method: 'switchRoom', params: { toRoom } });
  await switchRoom('00ab');
  assert.deepEqual(events, [
    { type: 'response', id: '1', ok: true, result: { fromRoom: 'HOME', room: '00AB', switching: true } },
    '00AB',
  ]);
  events.length = 0;
  await switchRoom('invalid code');
  assert.equal(events.length, 1);
  assert.equal(events[0].ok, false);
});

test('MCP view commands and state reads report the same score display', async () => {
  const state = { focusMode: false, scoreHighlights: true };
  const client = page({
    room: '0123', status: 'connected', songTitles: () => [],
    player: { state: () => ({ view: 'score' }), applyCommand: async () => ({ view: 'score' }) },
    scoreDisplay(cmd = {}) { return Object.assign(state, cmd); },
  });
  const { result } = await client._dispatchRpcMethod('applyCommand', { focusMode: true, scoreHighlights: false });
  const read = (await client._dispatchRpcMethod('getState')).result;
  assert.equal(result.focusMode, true);
  assert.equal(result.scoreHighlights, false);
  assert.deepEqual(read, { ...result, songs: [] });
  await assert.rejects(client._dispatchRpcMethod('applyCommand', { focusMode: 'false' }), /focusMode must be true or false/);
  await assert.rejects(client._dispatchRpcMethod('applyCommand', { browseScore: 'sideways' }), /browseScore must be one of/);
});

test('MCP piano previews accept one exact piano key or one score note', async () => {
  const played = [];
  const client = page({
    player: { applyCommand: async () => ({}) },
    scoreDisplay({ previewPitch }) { played.push(previewPitch); return { previewPitch }; },
  });
  const preview = (previewPitch, previewNoteId) => client._dispatchRpcMethod('applyCommand', { previewPitch, previewNoteId });
  for (const key of [20, 109, 60.5, '60']) await assert.rejects(preview(key), /21 to 108/);
  await assert.rejects(preview(60, 'a'), /either/);
  for (const key of [21, 60, 108]) assert.equal((await preview(key)).result.previewPitch, key);
  assert.deepEqual(played, [21, 60, 108]);
});

test('an expired blank room stops waiting and stays closed when the network comes back', async (t) => {
  const previous = globalThis.WebSocket;
  globalThis.WebSocket = class {};
  t.after(() => { globalThis.WebSocket = previous; });
  const client = page({
    room: '0101', isHost: true,
    _setStatus(status) { this.status = status; },
  });
  client.connect();
  const pending = client.whenInRoom(1000);
  client.ws.onclose({ code: 4001 });
  assert.equal(await pending, false);
  assert.equal(client.status, 'expired');
  assert.equal(client.isHost, false);
  client._reconnectNow();
  client.connect();
  assert.equal(client.ws, null);
  assert.equal(await client.whenInRoom(1000), false);
});
