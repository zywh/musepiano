import test from 'node:test';
import assert from 'node:assert/strict';

const session = { type: 'auto' };
let answer;
const mediaDevices = { getUserMedia: () => new Promise((resolve, reject) => { answer = { resolve, reject }; }) };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { audioSession: session, mediaDevices } });
globalThis.window ??= new EventTarget();
globalThis.document ??= new EventTarget();
const { AudioEngine } = await import('../public/js/audio.js');
const { openMicrophone } = await import('../public/js/mic.js');

const engine = () => Object.assign(new AudioEngine(), { ctx: Object.assign(new EventTarget(), { state: 'running' }) });
const microphone = () => {
  const track = { label: 'USB', readyState: 'live', stop() { this.readyState = 'ended'; } };
  return { track, stream: { getAudioTracks: () => [track] } };
};

test('Silent Mode does not mute the music', () => {
  engine().ensureContext();
  assert.equal(session.type, 'playback');
});

test('a microphone is allowed while it is open, and music goes on after it', async () => {
  const audio = engine();
  const opening = openMicrophone();
  assert.equal(session.type, 'play-and-record', 'before the browser is asked');
  audio.ensureContext(); // The song plays on while the question is on the screen
  assert.equal(session.type, 'play-and-record');
  const { track, stream } = microphone();
  answer.resolve(stream);
  await opening;
  audio.ensureContext();
  assert.equal(session.type, 'play-and-record');
  track.stop();
  audio.ensureContext();
  assert.equal(session.type, 'playback');
});

test('a refused microphone leaves the music as it was', async () => {
  const opening = openMicrophone();
  answer.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
  await assert.rejects(opening);
  assert.equal(session.type, 'playback');
});
