// Converts between score ticks and seconds, for scores whose tempo changes along the way.

/** Seconds are at the written tempo (100%). Ticks past the last tempo mark go on at that tempo. */
export function createTempoMap(tempos, tpb) {
  const points = [];
  for (const { tick, usPerBeat } of tempos) {
    const spt = usPerBeat / 1e6 / tpb;
    const last = points[points.length - 1];
    points.push({ tick, spt, usPerBeat, sec: last ? last.sec + (tick - last.tick) * last.spt : tick * spt });
  }
  if (!points.length) points.push({ tick: 0, spt: 0.5 / tpb, usPerBeat: 500000, sec: 0 });
  const at = (value, field) => {
    let lo = 0, hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (points[mid][field] <= value) lo = mid;
      else hi = mid - 1;
    }
    return points[lo];
  };
  return {
    secAt: (tick) => { const p = at(tick, 'tick'); return p.sec + (tick - p.tick) * p.spt; },
    tickAt: (sec) => { const p = at(sec, 'sec'); return p.tick + (sec - p.sec) / p.spt; },
    usPerBeatAt: (tick) => at(tick, 'tick').usPerBeat,
  };
}

const PASSING = /\b(rit|rall|accel|string|allarg|slow|fast|poco|meno|pi[uù])/i;

/** What a tempo mark's words say about it, for resolveTempos. */
export function describeTempo(text, visible = true) {
  const s = String(text || '').trim();
  if (/^\(?a\s+tempo/i.test(s)) return { restore: 'previous' };
  if (/^\(?tempo\s*(i|1|primo)\b/i.test(s)) return { restore: 'first' };
  return { passing: !visible || !s || PASSING.test(s) };
}

/**
 * "a tempo" goes back to the speed before. Notation programs often save a made-up default of
 * 120 with it, so its number counts only if the score has used that speed already.
 */
export function resolveTempos(tempos) {
  const seen = [];
  let main = null;
  return [...tempos].sort((a, b) => a.tick - b.tick).map(({ restore, passing, ...t }) => {
    let out = t;
    if (restore && seen.length) {
      const from = restore === 'first' ? seen[0] : seen.find((s) => s.bpm === t.bpm) || main || seen[seen.length - 1];
      out = { ...t, bpm: from.bpm, usPerBeat: from.usPerBeat };
    }
    seen.push(out);
    if (!passing || !main) main = out;
    return out;
  });
}
