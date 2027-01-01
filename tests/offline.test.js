import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { shell } from '../scripts/offline-shell.mjs';
import { ChoirPlayer } from '../public/js/player.js';

const read = name => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');

test('the offline revision covers the current app and install icons', () => {
  assert.equal(read('shell.js'), shell, 'Refresh the offline assets with npm run shell');
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/?library=1');
  for (const { src } of manifest.icons) assert.ok(shell.includes(JSON.stringify(src)));
  assert.ok(read('index.html').includes('rel="apple-touch-icon"'));
});

test('offline navigation ignores query secrets and never handles room traffic or downloads', async () => {
  const origin = 'https://musepiano.ca';
  const handlers = {};
  const self = { location: { origin }, addEventListener: (type, cb) => { handlers[type] = cb; } };
  const caches = { open: async () => ({ match: path => path }) };
  runInNewContext(shell + read('sw.js'), { self, importScripts() {}, URL, caches });
  function intercepted(path, mode = 'navigate', method = 'GET') {
    let result;
    handlers.fetch({ request: { url: new URL(path, origin).href, mode, method }, respondWith: p => { result = p; } });
    return result;
  }
  assert.equal(await intercepted('/?library=1'), '/');
  assert.equal(await intercepted('/?room=ABCD&key=secret'), '/');
  assert.equal(await intercepted('/js/app.js', 'cors'), '/js/app.js');
  for (const path of ['/api/rooms/A/songs', '/mcp', '/room/A', '/practice/B', '/ws', 'https://example.org/js/app.js', '/js/app.js?key=secret']) {
    assert.equal(intercepted(path), undefined);
  }
  assert.equal(intercepted('/', 'cors'), undefined);
  assert.equal(intercepted('/js/app.js', 'cors', 'POST'), undefined);
});

test('saved score survives structured cloning and reopens at its saved key without a converter', async () => {
  const player = new ChoirPlayer();
  await player.loadDemo('en');
  const original = player.getScore().tracks[0].notes[0].pitch;
  player.setTranspose(2);
  const saved = structuredClone({ score: player.getScore(), source: player.getSource(), transpose: player.transpose });
  const offline = new ChoirPlayer();
  offline.loadParsed(saved.score, saved.source, saved.transpose);
  assert.equal(offline.state().transpose, 2);
  assert.equal(offline.getScore().tracks[0].notes[0].pitch, original + 2);
  assert.equal(offline.getScore().measures.length, player.getScore().measures.length);
  assert.deepEqual(offline.getScore().voices, player.getScore().voices);
  offline.setTranspose(0);
  assert.equal(offline.getScore().tracks[0].notes[0].pitch, original);
});
