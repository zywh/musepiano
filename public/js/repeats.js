// Repeats, endings and jumps: works out the order in which a score's measures are played.

/**
 * `marks[i]` describes measure i, with any of: start, end (times to play), endings ([1, 2]),
 * segno, coda, toCoda, fine, jump ('start' or 'segno'). Returns measure indexes in playing order.
 */
export function playOrder(marks, count) {
  const mark = (i) => marks[i] || {};
  // How many endings the repeated section around each measure has.
  const endingsIn = [];
  for (let from = 0; from < count;) {
    let to = from, most = 0;
    for (; to < count; to++) {
      if (to > from && mark(to).start) break;
      most = Math.max(most, ...(mark(to).endings || []));
      if (mark(to).end && !mark(to + 1).endings) { to++; break; }
    }
    while (from < to) endingsIn[from++] = most;
  }

  const order = [];
  const done = new Set();
  let i = 0, start = 0, pass = 1, jumped = false;
  while (i < count && order.length < 5000) {
    const m = mark(i);
    if (m.start && i !== start) { start = i; pass = 1; }
    // After D.C. or D.S., only the last ending is played, and repeats are not taken again.
    if (m.endings && !m.endings.includes(jumped ? endingsIn[i] : pass)) {
      i++;
      if (m.end && !mark(i).endings) { start = i; pass = 1; }
      continue;
    }
    order.push(i);
    if (m.fine && (jumped || (m.endings && pass > 1))) break;
    if (m.end && !jumped) {
      if (pass < Math.max(m.end, endingsIn[i])) { pass++; i = start; continue; }
      start = i + 1;
      pass = 1;
    } else if (m.endings && pass === endingsIn[i] && !mark(i + 1).endings) {
      start = i + 1;
      pass = 1;
    }
    if (m.jump && !done.has(i)) {
      let to = 0;
      if (m.jump === 'segno') for (to = i; to >= 0 && !mark(to).segno; to--);
      if (to >= 0) {
        done.add(i);
        jumped = true;
        i = to;
        continue;
      }
    }
    if (m.toCoda && jumped) {
      const coda = marks.findIndex((x, at) => at > i && x?.coda);
      if (coda >= 0) { i = coda; continue; }
    }
    i++;
  }
  return order;
}

// A pickup can have shared words in the same bar as a multi-verse ending.
export function verseForPass(rows, pass) {
  let first = Infinity, chosen = -1;
  for (const { verse = 0 } of rows) {
    first = Math.min(first, verse);
    if (verse < pass) chosen = Math.max(chosen, verse);
  }
  return chosen < 0 ? first : chosen;
}

/**
 * The score as it sounds, with every repeat written out. Notes keep the ids, and measures the
 * numbers, that they have on the page. A repeated measure takes the words of the next verse.
 */
export function writeOutRepeats({ measures, tracks, tempos, order }) {
  const times = new Map();
  let tick = 0;
  const played = order.map((i, at) => {
    const m = measures[i];
    const pass = (times.get(i) || 0) + 1;
    times.set(i, pass);
    const out = { ...m, pass, startTick: tick, endTick: tick + m.endTick - m.startTick, from: m };
    tick = out.endTick;
    return out;
  });
  // Where the music next leaves the written order after each played measure, in written ticks.
  for (let at = order.length - 1; at >= 0; at--) {
    played[at].runEnd = order[at + 1] === order[at] + 1 ? played[at + 1].runEnd : played[at].from.endTick;
  }

  const tempoAt = (t) => tempos.reduce((found, x) => (x.tick <= t ? x : found), tempos[0]);
  const playedTempos = [];
  const addTempo = (at, t) => {
    if (playedTempos[playedTempos.length - 1]?.usPerBeat !== t.usPerBeat) playedTempos.push({ ...t, tick: at });
  };
  for (const m of played) {
    addTempo(m.startTick, tempoAt(m.from.startTick));
    for (const t of tempos) {
      if (t.tick > m.from.startTick && t.tick < m.from.endTick) addTempo(m.startTick + t.tick - m.from.startTick, t);
    }
  }

  const byMeasure = (list) => {
    const map = new Map();
    for (const x of list) {
      if (!map.has(x.measure)) map.set(x.measure, []);
      map.get(x.measure).push(x);
    }
    return map;
  };
  const playedTracks = tracks.map((track) => {
    const notes = byMeasure(track.notes), words = byMeasure(track.lyrics);
    const out = { ...track, notes: [], lyrics: [] };
    for (const m of played) {
      const shift = m.startTick - m.from.startTick;
      for (const n of notes.get(m.number) || []) {
        // A held note stops where a repeat or jump leaves the written order.
        const endTick = shift + Math.min(n.endTick, m.runEnd);
        const startTick = n.startTick + shift;
        out.notes.push({ ...n, startTick, endTick, durationTicks: Math.max(1, endTick - startTick) });
      }
      const here = words.get(m.number) || [];
      const byTick = new Map();
      for (const l of here) {
        if (!byTick.has(l.tick)) byTick.set(l.tick, []);
        byTick.get(l.tick).push(l);
      }
      for (const rows of byTick.values()) {
        const verse = verseForPass(rows, m.pass);
        for (const l of rows) if ((l.verse ?? 0) === verse) out.lyrics.push({ ...l, tick: l.tick + shift, endTick: l.endTick + shift, verse: 0 });
      }
    }
    return out;
  });
  return {
    totalTicks: tick,
    tempos: playedTempos,
    measures: played.map(({ from, runEnd, ...m }) => m),
    tracks: playedTracks,
  };
}
