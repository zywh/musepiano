// Score formats beyond plain MIDI, MuseScore and MusicXML. Text formats are read here;
// Guitar Pro, MEI and Humdrum use a library that is fetched only when such a file is opened.

export const SCORE_FORMATS = [
  { name: 'MIDI', ext: ['mid', 'midi', 'kar', 'rmi', 'smf'] },
  { name: 'MuseScore', ext: ['mscz', 'mscx'] },
  { name: 'MusicXML', ext: ['musicxml', 'mxl', 'xml'] },
  { name: 'Guitar Pro', ext: ['gp', 'gp3', 'gp4', 'gp5', 'gpx'] },
  { name: 'Capella', ext: ['capx'] },
  { name: 'ABC', ext: ['abc'] },
  { name: 'MEI', ext: ['mei'] },
  { name: 'Humdrum', ext: ['krn', 'kern'] },
  { name: 'UltraStar', ext: ['txt'] },
];
export const SCORE_EXTENSIONS = new Set(SCORE_FORMATS.flatMap((f) => f.ext));
export const SCORE_ACCEPT = SCORE_FORMATS.flatMap((f) => f.ext.map((e) => '.' + e)).join(',');

const ALPHATAB_URL = 'https://cdn.jsdelivr.net/npm/@coderline/alphatab@1.9.0/dist/alphaTab.core.min.mjs';
const VEROVIO_URL = 'https://cdn.jsdelivr.net/npm/verovio@6.5.0/dist';
const TPB = 480;

const libraries = new Map();
function library(url) {
  if (!libraries.has(url)) {
    libraries.set(url, import(url).catch(() => {
      libraries.delete(url);
      throw new Error('this format needs an internet connection the first time it is opened');
    }));
  }
  return libraries.get(url);
}

/** The Standard MIDI File inside a RIFF (.rmi) wrapper. */
export function unwrapRmid(buffer) {
  const dv = new DataView(buffer);
  for (let p = 12; p + 8 <= dv.byteLength;) {
    const size = dv.getUint32(p + 4, true);
    if (dv.getUint32(p) === 0x64617461) return buffer.slice(p + 8, p + 8 + size);
    p += 8 + size + (size % 2);
  }
  throw new Error('RMI file has no MIDI data');
}

// ===== ABC notation =====
const LETTER_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const TONIC_FIFTHS = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };
const MODE_FIFTHS = { maj: 0, ion: 0, mix: -1, dor: -2, m: -3, min: -3, aeo: -3, phr: -4, loc: -5, lyd: 1 };

function abcKey(text) {
  const m = /^\s*([A-G])([#b]?)\s*(maj|ion|mix|dor|min|aeo|phr|loc|lyd|m(?![a-z]))?/i.exec(text);
  if (!m) return { fifths: 0, mode: 'major' };
  const mode = (m[3] || 'maj').toLowerCase();
  const fifths = TONIC_FIFTHS[m[1].toUpperCase()] + (m[2] === '#' ? 7 : m[2] === 'b' ? -7 : 0) + MODE_FIFTHS[mode];
  return { fifths: Math.max(-7, Math.min(7, fifths)), mode: ['m', 'min', 'aeo'].includes(mode) ? 'minor' : 'major' };
}

function abcLength(text) {
  if (!text) return 1;
  const m = /^(\d*)(\/*)(\d*)$/.exec(text);
  const num = m[1] ? Number(m[1]) : 1;
  if (!m[2]) return num;
  return m[3] ? num / Number(m[3]) : num / Math.pow(2, m[2].length);
}

function keyAccidentals(fifths) {
  const out = {};
  const order = fifths > 0 ? 'FCGDAEB' : 'BEADGCF';
  for (let i = 0; i < Math.abs(fifths); i++) out[order[i]] = Math.sign(fifths);
  return out;
}

/** Split a w: line into one entry per note: text, null for a skipped note, '_' for a held one, '|' for a bar. */
function abcSyllables(line) {
  const out = [];
  for (const m of line.matchAll(/\\-|[^\s\-_*|]+(?:\\-[^\s\-_*|]*)*|[-_*|]/g)) {
    const s = m[0];
    if (s === '*') out.push(null);
    else if (s === '_' || s === '|') out.push(s);
    else if (s === '-') {
      const last = out[out.length - 1];
      if (last && typeof last === 'object' && !last.join) last.join = true;
      else out.push('_');
    } else out.push({ text: s.replace(/~/g, ' ').replace(/\\-/g, '-'), join: false });
  }
  return out;
}

/** Ending numbers written at a place in a line of ABC, such as "1", "1,3" or "1-3". */
function endingAt(line, from) {
  const text = /^\d[\d,-]*/.exec(line.slice(from))?.[0];
  if (!text) return null;
  return text.split(',').filter(Boolean).flatMap((part) => {
    const [a, b = a] = part.split('-').map(Number);
    return Array.from({ length: Math.min(20, Math.max(1, b - a + 1)) }, (_, i) => a + i);
  });
}

function abcMarks(signs, measureTicks) {
  const marks = measureTicks.map(() => ({}));
  let open = null;
  let next = 0;
  measureTicks.slice(0, -1).forEach((tick, i) => {
    for (; next < signs.length && signs[next].tick <= tick; next++) {
      const s = signs[next];
      if (s.end && i > 0) marks[i - 1].end = 2;
      if (s.end || s.stop) open = null;
      if (s.start) { marks[i].start = true; open = null; }
      if (s.ending) open = s.ending;
    }
    if (open) marks[i].endings = open;
  });
  if (measureTicks.length > 1 && signs.slice(next).some((s) => s.end)) marks[measureTicks.length - 2].end = 2;
  return marks;
}

export function parseAbc(text) {
  const tempos = [], timeSignatures = [], keySignatures = [];
  const voices = new Map();
  const bars = new Set();
  const signs = []; // Repeats and endings, by the tick of their bar line
  let title = '';
  let unit = null, meter = { num: 4, den: 4 }, key = abcKey('C');
  let voice = null, inBody = false, tunes = 0;

  const getVoice = (id, label) => {
    if (!voices.has(id)) {
      voices.set(id, { id, name: '', tick: 0, notes: [], lyr: [], ties: new Map(), acc: {}, key, unit: null, line: [], verse: 0 });
    }
    const v = voices.get(id);
    const nm = /(?:name|nm)\s*=\s*(?:"([^"]*)"|(\S+))/.exec(label || '');
    if (nm) v.name = nm[1] || nm[2];
    return v;
  };
  const defaultUnit = () => (meter.num / meter.den < 0.75 ? 1 / 16 : 1 / 8);

  const field = (k, value) => {
    const v = value.replace(/%.*$/, '').trim();
    const tick = voice ? voice.tick : 0;
    if (k === 'T' && !title) title = v;
    else if (k === 'L') {
      const m = /(\d+)\s*\/\s*(\d+)/.exec(v);
      if (m) { if (inBody && voice) voice.unit = m[1] / m[2]; else unit = m[1] / m[2]; }
    } else if (k === 'M') {
      const m = /(\d+)\s*\/\s*(\d+)/.exec(v);
      meter = m ? { num: Number(m[1]), den: Number(m[2]) } : v.startsWith('C|') ? { num: 2, den: 2 } : { num: 4, den: 4 };
      timeSignatures.push({ tick, ...meter });
    } else if (k === 'Q') {
      const m = /(\d+)\s*\/\s*(\d+)\s*=\s*(\d+)/.exec(v);
      const plain = /(?:^|=)\s*(\d+)\s*$/.exec(v);
      const bpm = m ? (Number(m[3]) * 4 * m[1]) / m[2] : plain ? Number(plain[1]) : 0;
      if (bpm) tempos.push({ tick, bpm, usPerBeat: Math.round(60e6 / bpm) });
    } else if (k === 'K') {
      if (/^(clef|treble|bass|alto|tenor|octave|transpose|middle)\b/i.test(v)) return;
      const next = abcKey(v);
      if (voice) voice.key = next;
      if (!inBody) key = next;
      if (!voice || voice === [...voices.values()][0]) keySignatures.push({ tick, ...next });
    } else if (k === 'V') {
      const id = v.split(/\s+/)[0];
      const found = getVoice(id, v);
      if (inBody) voice = found;
    }
  };

  const music = (line) => {
    if (!voice) voice = voices.size ? [...voices.values()][0] : getVoice('1');
    const v = voice;
    v.line = [];
    v.verse = 0;
    const len = () => (v.unit || unit || defaultUnit()) * 4 * TPB;
    let tuplet = null, broken = 1, last = null;
    const re = /"[^"]*"|![^!\n]*!|\+[a-z]+\+|\{[^}]*\}|\[([A-Za-z]):([^\]]*)\]|\[(?=[|\d])|\[([^\]]*)\]([\d/]*)|([_^=]*)([A-Ga-g])([,']*)([\d/]*)|([zxZX])([\d/]*)|(:*\|[|\]:]*\d?|::)|\((\d)(?::(\d*))?(?::(\d*))?|(>+|<+)|(-)|%.*$/g;

    const advance = (pitches, length) => {
      let ticks = length * len();
      if (tuplet) {
        ticks *= tuplet.ratio;
        if (--tuplet.left === 0) tuplet = null;
      }
      ticks *= broken;
      broken = 1;
      const at = v.tick;
      const made = pitches.map((p) => {
        const held = v.ties.get(p);
        if (held) {
          held.d = Math.round(at + ticks) - held.t;
          return held;
        }
        const n = { t: Math.round(at), d: Math.max(1, Math.round(ticks)), n: p, v: 90, ch: 0 };
        v.notes.push(n);
        return n;
      });
      v.ties.clear();
      last = { at, ticks, made };
      if (made.length) v.line.push({ t: Math.round(at), d: Math.round(ticks) });
      v.tick += ticks;
    };

    const pitchOf = (acc, letter, octave) => {
      const upper = letter.toUpperCase();
      let oct = letter === upper ? 4 : 5;
      for (const c of octave) oct += c === "'" ? 1 : -1;
      const slot = upper + oct;
      if (acc) v.acc[slot] = acc.startsWith('=') ? 0 : acc.startsWith('^') ? acc.length : -acc.length;
      const alter = v.acc[slot] ?? keyAccidentals(v.key.fifths)[upper] ?? 0;
      return (oct + 1) * 12 + LETTER_PC[upper] + alter;
    };

    for (const m of line.matchAll(re)) {
      if (m[1]) field(m[1], m[2]);
      else if (m[3] != null) {
        const inner = [...m[3].matchAll(/([_^=]*)([A-Ga-g])([,']*)([\d/]*)/g)];
        if (inner.length) advance(inner.map((n) => pitchOf(n[1], n[2], n[3])), abcLength(inner[0][4]) * abcLength(m[4]));
      } else if (m[6]) advance([pitchOf(m[5], m[6], m[7])], abcLength(m[8]));
      else if (m[9]) {
        if (/[ZX]/.test(m[9])) v.tick += (Number(m[10]) || 1) * ((meter.num * 4 * TPB) / meter.den);
        else advance([], abcLength(m[10]));
      } else if (m[11]) {
        v.acc = {};
        v.line.push('|');
        if (v === [...voices.values()][0]) {
          bars.add(Math.round(v.tick));
          signs.push({ tick: Math.round(v.tick), end: /^:/.test(m[11]), start: /:$|:\d?$/.test(m[11]) && !/^:+\|+$/.test(m[11]), stop: /\|[|\]]/.test(m[11]), ending: endingAt(line, m.index + m[0].length - (/\d$/.test(m[0]) ? 1 : 0)) });
        }
      } else if (m[0] === '[' && v === [...voices.values()][0]) {
        signs.push({ tick: Math.round(v.tick), ending: endingAt(line, m.index + 1) });
      } else if (m[12]) {
        const p = Number(m[12]);
        const q = Number(m[13]) || { 2: 3, 3: 2, 4: 3, 6: 2, 8: 3 }[p] || (meter.den === 8 && meter.num % 3 === 0 ? 3 : 2);
        tuplet = { ratio: q / p, left: Number(m[14]) || p };
      } else if (m[15] && last) {
        // a>b: the first note takes time from the second; a<b the other way round.
        const less = Math.pow(0.5, m[15].length);
        const factor = m[15][0] === '>' ? 2 - less : less;
        v.tick = last.at + last.ticks * factor;
        last.made.forEach((n) => { n.d = Math.max(1, Math.round(v.tick) - n.t); });
        broken = 2 - factor;
      } else if (m[16] && last) last.made.forEach((n) => v.ties.set(n.n, n));
    }
  };

  const words = (line) => {
    const v = voice;
    if (!v) return;
    let i = 0;
    let prev = null;
    for (const syl of abcSyllables(line)) {
      if (syl === '|') {
        while (i < v.line.length && v.line[i] !== '|') i++;
        i++;
        continue;
      }
      while (v.line[i] === '|') i++;
      const n = v.line[i++];
      if (!n) break;
      if (syl === '_') { if (prev) prev.d = n.t + n.d - prev.t; } else if (syl) {
        prev = { t: n.t, d: n.d, s: syl.text, v: v.verse, join: syl.join, brk: false };
        v.lyr.push(prev);
      }
    }
    v.verse++;
  };

  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/\\$/, '');
    if (/^\s*%/.test(line)) continue;
    if (/^X:/.test(line) && ++tunes > 1) break;
    if (/^w:/.test(line)) words(line.slice(2));
    else if (/^[A-Za-z+]:/.test(line) && !/^[A-Za-z]:\|/.test(line)) {
      field(line[0], line.slice(2));
      if (line[0] === 'K') inBody = true;
    } else if (inBody && line.trim()) music(line);
  }

  const list = [...voices.values()].filter((v) => v.notes.length);
  if (!list.length) throw new Error('ABC file has no notes');
  const measureTicks = [...new Set([0, ...bars])].sort((a, b) => a - b);
  const end = Math.round(Math.max(...list.map((v) => v.tick)));
  if (end > measureTicks[measureTicks.length - 1]) measureTicks.push(end);
  return {
    title,
    marks: abcMarks(signs, measureTicks),
    format: 'abc',
    tpb: TPB,
    tempos, timeSignatures, keySignatures, measureTicks,
    rawTracks: list.map((v, i) => ({ name: v.name || (list.length > 1 ? `Voice ${v.id}` : 'Melody'), index: i, notes: v.notes, lyr: v.lyr })),
  };
}

// ===== UltraStar karaoke text =====
export function parseUltraStar(text) {
  const tags = {};
  const singers = [{ notes: [], lyr: [] }];
  let who = singers[0], brk = false;
  const rows = text.split(/\r\n|\r|\n/);
  for (const row of rows) {
    const tag = /^#([^:]+):(.*)$/.exec(row);
    if (tag) { tags[tag[1].trim().toUpperCase()] = tag[2].trim(); continue; }
    const part = /^P\s*([12])/.exec(row);
    if (part) { who = singers[part[1] - 1] || (singers[1] = { notes: [], lyr: [] }); brk = false; continue; }
    if (/^E\s*$/.test(row)) break;
    if (/^-/.test(row)) { brk = true; continue; }
    const m = /^([:*FRG])\s*(-?\d+)\s+(\d+)\s+(-?\d+) ?(.*)$/.exec(row);
    if (!m) continue;
    const beat = { t: Number(m[2]), d: Math.max(1, Number(m[3])) };
    if (m[1] === ':' || m[1] === '*') who.notes.push({ ...beat, n: 60 + Number(m[4]), v: m[1] === '*' ? 104 : 90, ch: 0 });
    const prev = who.lyr[who.lyr.length - 1];
    const s = m[5].trim();
    if (/^[~\-]*$/.test(s)) { if (prev) prev.d = beat.t + beat.d - prev.t; continue; }
    if (/^\s/.test(m[5]) && prev) prev.join = false;
    who.lyr.push({ ...beat, s: s.replace(/~/g, ''), v: 0, join: !/\s$/.test(m[5]), brk });
    brk = false;
  }
  const list = singers.filter((s) => s && s.notes.length);
  if (!list.length) throw new Error('UltraStar file has no notes');

  // UltraStar counts four steps to a beat, and its tempos often run at double or quadruple time.
  let bpm = parseFloat((tags.BPM || '120').replace(',', '.')) || 120;
  let step = TPB / 4;
  while (bpm > 170) { bpm /= 2; step /= 2; }
  const first = Math.min(...list.map((s) => s.notes[0].t));
  const bar = (4 * TPB) / step;
  const cut = Math.max(0, Math.floor(first / bar) - 1) * bar;
  for (const s of list) {
    for (const x of [...s.notes, ...s.lyr]) {
      x.t = Math.round((x.t - cut) * step);
      x.d = Math.round(x.d * step);
    }
  }
  const title = [tags.TITLE, tags.ARTIST].filter(Boolean).join(' — ');
  return {
    title,
    format: 'ultrastar',
    tpb: TPB,
    tempos: [{ tick: 0, bpm: Math.round(bpm * 10) / 10, usPerBeat: Math.round(60e6 / bpm) }],
    timeSignatures: [], keySignatures: [], measureTicks: null,
    rawTracks: list.map((s, i) => ({ name: list.length > 1 ? `Voice ${i + 1}` : 'Melody', index: i, notes: s.notes, lyr: s.lyr })),
  };
}

// ===== Formats read through a library =====
/** Guitar Pro 3–8 and Capella. Returns a MIDI buffer, plus the names and words MIDI export leaves out. */
export async function convertGuitarPro(buffer) {
  const at = await library(ALPHATAB_URL);
  const settings = new at.Settings();
  const score = at.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(buffer), settings);
  const file = new at.midi.MidiFile();
  const generator = new at.midi.MidiFileGenerator(score, settings, new at.midi.AlphaSynthMidiFileHandler(file, true));
  generator.generate();
  const bytes = file.toBinary();

  const names = new Map();
  const lyrics = new Map();
  for (const track of score.tracks) {
    const channel = track.playbackInfo.primaryChannel;
    names.set(channel, track.name || `Track ${track.index + 1}`);
    names.set(track.playbackInfo.secondaryChannel, names.get(channel));
    const words = [];
    for (const played of generator.tickLookup.masterBars) {
      for (const staff of track.staves) {
        for (const v of staff.bars[played.masterBar.index]?.voices ?? []) {
          for (const beat of v.beats) {
            const s = (beat.lyrics?.[0] || '').trim();
            if (s && s !== '-') {
              words.push({ t: played.start + beat.playbackStart, d: beat.playbackDuration, s: s.replace(/-$/, ''), v: 0, join: /-$/.test(s), brk: false });
            }
          }
        }
      }
    }
    if (words.length) lyrics.set(channel, words);
  }
  return {
    midi: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    title: [score.title, score.artist].filter(Boolean).join(' — '),
    names,
    lyrics,
  };
}

/** MEI and Humdrum, as a MIDI buffer. */
export async function convertWithVerovio(text, humdrum) {
  const [wasm, esm] = await Promise.all([
    library(`${VEROVIO_URL}/verovio-module${humdrum ? '-hum' : ''}.mjs`),
    library(`${VEROVIO_URL}/verovio.mjs`),
  ]);
  const toolkit = new esm.VerovioToolkit(await wasm.default());
  try {
    toolkit.setOptions({ inputFrom: humdrum ? 'humdrum' : 'mei' });
    if (!toolkit.loadData(text)) throw new Error('the score could not be read');
    const raw = atob(toolkit.renderToMIDI());
    return Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer;
  } finally {
    toolkit.destroy();
  }
}
