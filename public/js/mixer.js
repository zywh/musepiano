// Karaoke mixer: the settings of a channel, and the automatic balance between channels.

/** Settings that every channel has, with [lowest, highest, normal]. Volume is separate: it depends on the channel. */
export const STRIP = { pan: [-100, 100, 0], low: [-12, 12, 0], mid: [-12, 12, 0], high: [-12, 12, 0], reverb: [0, 100, 30] };
export const NEUTRAL_STRIP = Object.fromEntries(Object.entries(STRIP).map(([key, [, , normal]]) => [key, normal]));
export const MAX_ADDED = 8;
export const MAX_MICS = 4;

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Copy the strip settings that `changes` gives as numbers, held within their limits. */
export function stripChanges(changes) {
  const out = {};
  for (const [key, [lo, hi]] of Object.entries(STRIP)) {
    const v = Number(changes[key]);
    if (changes[key] != null && Number.isFinite(v)) out[key] = clamp(Math.round(v), lo, hi);
  }
  return out;
}

// Loudness that each kind of channel is brought to with its fader at the usual place (dB RMS), and
// how far it may be turned up. Microphones get little extra, because too much makes them howl.
const TARGETS = {
  mic: { level: -20, up: 6, down: 14 },
  guide: { level: -28, up: 10, down: 12 },
  voice: { level: -28, up: 10, down: 12 },
  accompaniment: { level: -27, up: 10, down: 12 },
  drums: { level: -27, up: 10, down: 12 },
  added: { level: -31, up: 10, down: 12 },
};
const SILENCE = -55; // Quieter than this is a rest, or an empty microphone
const DUCK_DB = 3; // The music makes this much room while somebody sings
const MEMORY_SEC = 4;
const SPEED_DB_PER_SEC = 4;

/** Follows how loud each channel is over a few seconds, and gives the correction in dB. */
export class AutoBalance {
  constructor() {
    this.heard = new Map();
  }

  forget(test = () => true) {
    for (const id of this.heard.keys()) if (test(id)) this.heard.delete(id);
  }

  /** `channels` is a list of { id, kind, db }; returns a Map from id to the correction in dB. */
  update(channels, dt) {
    const singing = channels.some((c) => c.kind === 'mic' && c.db > SILENCE + 10);
    const trims = new Map();
    for (const { id, kind, db } of channels) {
      const target = TARGETS[kind];
      const h = this.heard.get(id) || { loudness: null, time: 0, trim: 0 };
      this.heard.set(id, h);
      if (db > SILENCE) {
        h.time += dt;
        // Learn fast at first, then steadily.
        h.loudness = h.loudness == null ? db : h.loudness + (db - h.loudness) * Math.min(1, dt / Math.min(MEMORY_SEC, h.time));
      }
      if (h.loudness != null) {
        const duck = singing && kind !== 'mic' ? DUCK_DB : 0;
        const want = clamp(target.level - duck - h.loudness, -target.down, target.up);
        h.trim += clamp(want - h.trim, -SPEED_DB_PER_SEC * dt, SPEED_DB_PER_SEC * dt);
      }
      trims.set(id, h.trim);
    }
    return trims;
  }
}

/** Every part plays one sound. Older clients may still ask for a second one, and must hear that it was not added. */
export function refuseSecondSound(...wanted) {
  if (wanted.some((id) => id && !/(^|:)(none)?$/.test(String(id)))) {
    throw new Error('Each part plays one sound. To have another instrument play along in Karaoke, add it with karaoke_mixer.');
  }
}
