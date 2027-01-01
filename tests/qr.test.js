import test from 'node:test';
import assert from 'node:assert/strict';
import { drawQr, drawRoomCodes, qrMatrix } from '../public/js/qr.js';

globalThis.location ??= new URL('https://musepiano.ca/');
const { McpClient } = await import('../public/js/mcp-client.js');

test('public QR codes follow the room, preserve leading zeros and never include organiser credentials', () => {
  const client = Object.assign(Object.create(McpClient.prototype), {
    isHost: true, _secrets: () => ({ hostKey: 'private-key', key: 'room-key' }),
  });
  const ai = { dataset: {} }, singer = { dataset: {} };
  for (const room of ['0101', '1230', 'ABCD1234ABCD1234ABCD1234']) {
    client.room = room;
    drawRoomCodes(ai, singer, client);
    assert.deepEqual(ai.dataset, { qr: location.origin + '/join?room=' + room, icon: 'ai' });
    assert.deepEqual(singer.dataset, { qr: location.origin + '/practice/' + room, icon: 'singer' });
    for (const code of [ai, singer]) {
      assert.match(code.innerHTML, /<circle/);
      assert.ok(qrMatrix(code.dataset.qr, true).length > qrMatrix(code.dataset.qr).length);
    }
    drawQr(ai, client.getOrganiserUrl());
    assert.match(ai.dataset.qr, /#host=private-key$/);
    assert.doesNotMatch(ai.innerHTML, /<circle/);
  }
});
