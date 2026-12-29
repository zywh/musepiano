// Pure movable-do Jianpu (简谱 / numbered musical notation) conversion helpers.
// Safe to import in both browser and Node tests (no DOM dependency).

const MAJOR_NAMES = ['C♭', 'G♭', 'D♭', 'A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯'];
const MINOR_NAMES = ['A♭', 'E♭', 'B♭', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'A♯'];

// Semitone offset 0..11 relative to major tonic -> { degree, acc }
const SHARP_SCALE = [
  { degree: 1, acc: '' },
  { degree: 1, acc: '♯' },
  { degree: 2, acc: '' },
  { degree: 2, acc: '♯' },
  { degree: 3, acc: '' },
  { degree: 4, acc: '' },
  { degree: 4, acc: '♯' },
  { degree: 5, acc: '' },
  { degree: 5, acc: '♯' },
  { degree: 6, acc: '' },
  { degree: 6, acc: '♯' },
  { degree: 7, acc: '' },
];

const FLAT_SCALE = [
  { degree: 1, acc: '' },
  { degree: 2, acc: '♭' },
  { degree: 2, acc: '' },
  { degree: 3, acc: '♭' },
  { degree: 3, acc: '' },
  { degree: 4, acc: '' },
  { degree: 5, acc: '♭' },
  { degree: 5, acc: '' },
  { degree: 6, acc: '♭' },
  { degree: 6, acc: '' },
  { degree: 7, acc: '♭' },
  { degree: 7, acc: '' },
];

function clampFifths(fifths) {
  return Math.max(-7, Math.min(7, Math.round(Number(fifths) || 0)));
}

/**
 * Convert a MIDI pitch to movable-do Jianpu relative to the major tonic of `fifths`.
 * Even in minor mode, `1` is always the major tonic.
 * Base octave anchors `1` at `60 + tonicPc` for C..G and `48 + tonicPc` for A♭..B
 * so typical vocal melodies in keys like G, A, B♭, and C stay near 0 dots or 1 dot above.
 * Returns `{ degree: 1..7, acc: '' | '♯' | '♭', octaves: integer }`.
 */
export function pitchToJianpu(pitch, fifths = 0) {
  const f = clampFifths(fifths);
  const tonicPc = (((f * 7) % 12) + 12) % 12;
  const tonicMidi = tonicPc >= 8 ? 48 + tonicPc : 60 + tonicPc;
  const diff = Math.round(Number(pitch) || 0) - tonicMidi;
  const octaves = Math.floor(diff / 12);
  const rel = diff - octaves * 12;
  const step = (f < 0 ? FLAT_SCALE : SHARP_SCALE)[rel];
  return { degree: step.degree, acc: step.acc, octaves };
}

/** Format a key signature as `1=X` (or `1=X (6=Y)` for minor mode). */
export function formatJianpuKey(fifths = 0, mode = 'major') {
  const f = clampFifths(fifths);
  const maj = MAJOR_NAMES[f + 7];
  return String(mode || 'major').toLowerCase() === 'minor'
    ? `1=${maj} (6=${MINOR_NAMES[f + 7]})`
    : `1=${maj}`;
}

/**
 * Convert a quantized note/rest duration into Jianpu rhythm marks:
 * `beams` (underlines under 8th/16th/32nd), `dot` (augmentation dot `·`), and `dashes` (sustain `—`).
 */
export function formatJianpuDuration(beats, type, dots = 0) {
  const b = Number(beats) || 0;
  if (type === 'whole' || (!type && b >= 3.75)) return { beams: 0, dot: false, dashes: 3 };
  if (type === 'half') return { beams: 0, dot: false, dashes: dots > 0 ? 2 : 1 };
  if (!type && b >= 2.75) return { beams: 0, dot: false, dashes: 2 };
  if (!type && b >= 1.8) return { beams: 0, dot: false, dashes: 1 };
  if (type === 'quarter') return { beams: 0, dot: dots > 0, dashes: 0 };
  if (!type && b >= 1.35) return { beams: 0, dot: true, dashes: 0 };
  if (!type && b >= 0.85) return { beams: 0, dot: false, dashes: 0 };
  if (type === 'eighth') return { beams: 1, dot: dots > 0, dashes: 0 };
  if (!type && b >= 0.65) return { beams: 1, dot: true, dashes: 0 };
  if (!type && b >= 0.37) return { beams: 1, dot: false, dashes: 0 };
  if (type === '32nd') return { beams: 3, dot: dots > 0, dashes: 0 };
  return { beams: 2, dot: dots > 0, dashes: 0 };
}
