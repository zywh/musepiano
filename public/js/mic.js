// Singers' microphones for the karaoke mixer, and the pitch they are singing.

import { withMicrophoneSession } from './audio-session.js';
import { t } from './i18n.js';

const BUILT_IN = /built-?in|internal|macbook|array|内置|阵列|iphone|ipad/i;

/** The sound inputs of this device. Browsers give their names only once a microphone has been allowed. */
export async function listMicrophones() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return devices
    .filter((d) => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId))
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
}

/** Opens a microphone. The sound stays on this device: it goes to the mixer and is not recorded or sent. */
export async function openMicrophone({ deviceId = '', echo = null } = {}) {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) throw new Error(t('err_mic_unsupported'));
  const ask = (echoCancellation) => withMicrophoneSession(() => navigator.mediaDevices.getUserMedia({
    audio: { ...(deviceId ? { deviceId: { exact: deviceId } } : {}), echoCancellation, noiseSuppression: false, autoGainControl: false },
  })).catch((err) => {
    const known = { NotAllowedError: 'err_mic_denied', NotFoundError: 'err_mic_missing', OverconstrainedError: 'err_mic_missing' }[err.name];
    throw new Error(known ? t(known) : `The microphone could not be opened: ${err.message}`);
  });
  let stream = await ask(!!echo);
  let track = stream.getAudioTracks()[0];
  // A laptop's own microphone hears its speakers, which makes a howl unless the echo is taken out.
  if (echo == null && BUILT_IN.test(track.label)) {
    track.stop();
    echo = true;
    stream = await ask(true);
    track = stream.getAudioTracks()[0];
  }
  return { stream, track, label: track.label || 'Microphone', deviceId: track.getSettings?.().deviceId || deviceId, echo: !!echo };
}

/**
 * The pitch of a single voice as a MIDI number with decimals, or null when nobody sings clearly.
 * Uses the normalised square difference (McLeod), on samples thinned out to about 16 kHz.
 */
export function detectPitch(samples, sampleRate, { minHz = 75, maxHz = 1000, silence = 0.008 } = {}) {
  const step = Math.max(1, Math.round(sampleRate / 16000));
  const n = Math.floor(samples.length / step);
  const x = new Float32Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < step; k++) sum += samples[i * step + k];
    x[i] = sum / step;
    energy += x[i] * x[i];
  }
  if (Math.sqrt(energy / n) < silence) return null;
  const rate = sampleRate / step;
  const from = Math.max(2, Math.floor(rate / maxHz));
  const to = Math.min(Math.floor(n / 2), Math.ceil(rate / minHz));
  const size = n - to - 1;
  const nsdf = new Float32Array(to + 2);
  for (let lag = 1; lag <= to + 1; lag++) {
    let both = 0, power = 0;
    for (let i = 0; i < size; i++) {
      both += x[i] * x[i + lag];
      power += x[i] * x[i] + x[i + lag] * x[i + lag];
    }
    nsdf[lag] = power ? (2 * both) / power : 0;
  }
  // The first peak nearly as high as the highest is the pitch; later ones are octaves below it.
  const peaks = [];
  let best = 0;
  let lag = 1;
  while (lag <= to && nsdf[lag] > 0) lag++; // Skip the slope down from lag 0
  for (; lag <= to; lag++) {
    if (lag >= from && nsdf[lag] > 0 && nsdf[lag] >= nsdf[lag - 1] && nsdf[lag] > nsdf[lag + 1]) {
      peaks.push(lag);
      best = Math.max(best, nsdf[lag]);
    }
  }
  if (best < 0.8) return null;
  const at = peaks.find((p) => nsdf[p] >= best * 0.93);
  const [a, b, c] = [nsdf[at - 1], nsdf[at], nsdf[at + 1]];
  const period = at + (a - c) / (2 * (a - 2 * b + c) || 1);
  return 69 + 12 * Math.log2(rate / period / 440);
}

/** How far a sung pitch is from the wanted one, in cents. The octave does not matter: people sing where it suits them. */
export function centsOff(sung, wanted) {
  const diff = sung - wanted;
  return Math.round((diff - 12 * Math.round(diff / 12)) * 100);
}
