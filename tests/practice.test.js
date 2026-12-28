import test from 'node:test';
import assert from 'node:assert/strict';
import { ChoirPlayer } from '../public/js/player.js';

const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
globalThis.window ??= new EventTarget();
globalThis.location ??= new URL('http://localhost:8080/');
const { McpClient } = await import('../public/js/mcp-client.js');

function openedAt(address) {
  globalThis.location = new URL(address);
  return Object.assign(Object.create(McpClient.prototype), { isPractice: new URL(address).searchParams.get('practice') === '1' });
}

test('a practice page stays in the score, whatever asks for karaoke', async () => {
  const player = new ChoirPlayer();
  player.scoreOnly = true;
  player.setView('karaoke');
  await player.applyCommand({ profile: 'karaoke' });
  assert.equal(player.view, 'score');
});

test('practising does not make the room this browser\'s own', () => {
  saved.clear();
  assert.equal(openedAt('http://localhost:8080/?view=score&practice=1&room=K7PM')._resolveInitialRoom(), 'K7PM');
  assert.equal(saved.has('piano.mcp.room'), false);
  assert.equal(openedAt('http://localhost:8080/?view=karaoke&room=K7PM')._resolveInitialRoom(), 'K7PM');
  assert.equal(saved.get('piano.mcp.room'), 'K7PM');
});
