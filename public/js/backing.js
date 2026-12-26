// Added karaoke instruments: works out the chords of a score, and what an extra player would play over them.
import { melodyLine } from './hum.js';

export const PLAYS = ['chords', 'rhythm', 'arpeggio', 'bass', 'melody', 'harmony'];

const CHORDS = [
  { tones: [0, 4, 7], bonus: 0.05 },
  { tones: [0, 3, 7], bonus: 0.05 },
  { tones: [0, 4, 7, 10], bonus: -0.04 },
  { tones: [0, 3, 7, 10], bonus: -0.06 },
  { tones: [0, 4, 7, 11], bonus: -0.08 },
  { tones: [0, 3, 6], bonus: -0.08 },
  { tones: [0, 5, 7], bonus: -0.12 },
];
const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const mod12 = (n) => ((n % 12) + 12) % 12;
const isCompound = (m) => m.den === 8 && m.num % 3 === 0 && m.num > 3;

/** Chords can change on the strong beats: twice in 4/4, 6/8 and 12/8, once in 2/4 and 3/4. */
function chordSpans(m) {
  const len = m.endTick - m.startTick;
  const parts = (m.num % 2 === 0 && m.num >= 4) ? 2 : 1;
  return Array.from({ length: parts }, (_, i) => ({ tick: Math.round(m.startTick + (len * i) / parts), end: Math.round(m.startTick + (len * (i + 1)) / parts) }));
}

/** How long each pitch class sounds between two ticks, and the lowest one that does. */
function weigh(notes, from, to) {
  const weights = new Array(12).fill(0);
  let bass = null, total = 0;
  for (const n of notes) {
    if (n.startTick >= to) break;
    const held = Math.min(to, n.startTick + n.durationTicks) - Math.max(from, n.startTick);
    if (held <= 0) continue;
    weights[mod12(n.pitch)] += held;
    total += held;
    if (!bass || n.pitch < bass.pitch) bass = n;
  }
  return { weights, total, bass: bass ? mod12(bass.pitch) : -1, kinds: weights.filter((w) => w > total * 0.08).length };
}

function matchChord({ weights, total, bass }, fifths, before) {
  const tonic = mod12(fifths * 7);
  const inKey = (pc) => MAJOR_SCALE.includes(mod12(pc - tonic));
  let best = null, bestScore = -Infinity;
  for (let root = 0; root < 12; root++) {
    for (const { tones, bonus } of CHORDS) {
      const pcs = tones.map((x) => mod12(root + x));
      const inside = pcs.reduce((a, pc) => a + weights[pc], 0) / total;
      let fit = inside + bonus + (weights[root] ? 0.08 : -0.12) + (bass === root ? 0.15 : 0);
      fit += pcs.every(inKey) ? 0.1 : 0;
      if (before && before.root === root && before.tones === tones) fit += 0.04;
      if (fit > bestScore) { bestScore = fit; best = { root, tones }; }
    }
  }
  return best;
}

/** The score's chords as { tick, end, root, tones }, without gaps; an empty list if it has no pitched notes. */
export function findChords(score) {
  const notes = score.tracks.filter((t) => !t.percussion).flatMap((t) => t.notes).sort((a, b) => a.startTick - b.startTick);
  const chords = [];
  for (const m of score.measures) {
    const near = notes.filter((n) => n.startTick < m.endTick && n.startTick + n.durationTicks > m.startTick);
    const whole = weigh(near, m.startTick, m.endTick);
    for (const span of chordSpans(m)) {
      const part = weigh(near, span.tick, span.end);
      // One or two notes do not make a chord, so listen to the whole bar.
      const heard = part.kinds >= 3 ? part : whole;
      const before = chords[chords.length - 1];
      const chord = heard.total ? matchChord(heard, m.fifths || 0, before) : before;
      if (chord) chords.push({ ...span, root: chord.root, tones: chord.tones, bar: m });
    }
  }
  return chords;
}

/** The chord's notes in the position closest to the one before, so that players do not leap about. */
function voicing({ root, tones }, before) {
  const pcs = (tones.length > 3 ? [tones[0], tones[1], tones[3]] : tones).map((x) => mod12(root + x));
  const centre = before ? before.reduce((a, p) => a + p, 0) / before.length : 62;
  let best = null, bestGap = Infinity;
  for (let turn = 0; turn < 3; turn++) {
    const notes = [];
    let floor = 47;
    for (let i = 0; i < 3; i++) {
      const pc = pcs[(turn + i) % 3];
      floor += mod12(pc - floor) || (i ? 12 : 0);
      notes.push(floor);
    }
    for (const up of [0, 12]) {
      const mean = notes.reduce((a, p) => a + p, 0) / 3 + up;
      const gap = Math.abs(mean - centre) + Math.abs(mean - 62) * 0.3;
      if (gap < bestGap) { bestGap = gap; best = notes.map((p) => p + up); }
    }
  }
  return best;
}

const bassNote = (pc) => 28 + mod12(pc - 28); // From the double bass's low E

/** Notes for one added instrument, as { tick, d, pitch, vel } in time order. */
export function buildPart(score, plays, octave = 0, chords = findChords(score)) {
  const out = [];
  const shift = 12 * octave;
  const add = (tick, d, pitch, vel) => out.push({ tick: Math.round(tick), d: Math.max(1, Math.round(d)), pitch: Math.max(0, Math.min(127, pitch + shift)), vel });

  if (plays === 'melody') melodyLine(score).forEach((n) => add(n.tick, n.d, n.pitch, 92));
  else if (plays === 'harmony') {
    let at = 0;
    for (const n of melodyLine(score)) {
      while (at < chords.length - 1 && chords[at].end <= n.tick) at++;
      const pcs = chords[at] ? chords[at].tones.map((x) => mod12(chords[at].root + x)) : [];
      let pitch = n.pitch - 3; // A third or more below the tune, on a note of the chord
      while (pcs.length && !pcs.includes(mod12(pitch))) pitch--;
      add(n.tick, n.d, pitch, 80);
    }
  } else {
    let hand = null;
    chords.forEach((c, i) => {
      const { bar } = c;
      const compound = isCompound(bar);
      const beat = compound ? score.tpb * 1.5 : (score.tpb * 4) / bar.den;
      const eighth = compound ? score.tpb / 2 : beat / 2;
      const len = c.end - c.tick;
      const before = chords[i - 1];
      const same = before && before.root === c.root && before.tones === c.tones;
      if (!same || !hand) hand = voicing(c, hand);
      if (plays === 'chords') {
        if (same && before.bar === bar) { // Held through the bar
          for (const e of out.slice(-3)) e.d += len;
        } else hand.forEach((p) => add(c.tick, len, p, 76));
      } else if (plays === 'rhythm') {
        for (let t = 0; t < len - 1; t += beat) {
          const strong = c.tick + t === bar.startTick;
          hand.forEach((p) => add(c.tick + t, beat * 0.55, p, strong ? 90 : 78));
          const up = t + beat - eighth;
          if (up > t && up < len - 1) hand.slice(1).forEach((p) => add(c.tick + up, eighth * 0.7, p, 60));
        }
      } else if (plays === 'arpeggio') {
        const wave = [hand[0], hand[1], hand[2], hand[0] + 12, hand[2], hand[1]];
        const turn = compound || bar.num === 3 ? wave : [hand[0], hand[1], hand[2], hand[1]];
        for (let k = 0; k * eighth < len - 1; k++) add(c.tick + k * eighth, eighth * 1.6, turn[k % turn.length], k ? 72 : 84);
      } else if (plays === 'bass') {
        const root = bassNote(c.root);
        const fifth = bassNote(c.root + (c.tones.includes(6) ? 6 : 7));
        // Root on the first strong beat; when the chord stays, its fifth on the next.
        if (same && before.bar === bar) add(c.tick, len * 0.92, fifth, 84);
        else if (len >= beat * 4 - 1) { add(c.tick, len * 0.46, root, 94); add(c.tick + len / 2, len * 0.46, fifth, 84); }
        else add(c.tick, len * 0.92, root, 94);
      }
    });
  }
  return out.sort((a, b) => a.tick - b.tick);
}
