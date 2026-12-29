import { convertGuitarPro, convertWithVerovio, parseAbc, parseUltraStar, unwrapRmid } from './formats.js';
import { playOrder, writeOutRepeats } from './repeats.js';
import { createTempoMap, describeTempo, resolveTempos } from './tempo-map.js';
import { isCJK, wordStarts } from './words.js';

export { isCJK };

const MAJOR_NAMES = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const MINOR_NAMES = ['Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#'];
const DURQ = {
  maxima: 32, long: 16, breve: 8, whole: 4, half: 2, quarter: 1,
  eighth: 0.5, '16th': 0.25, '32nd': 0.125, '64th': 0.0625, '128th': 0.03125, '256th': 0.015625,
};
const STEP_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const lyWidth = (s) => [...s].reduce((a, c) => a + (isCJK(c) ? 1 : 0.5), 0);

export function joinSyllables(items) {
  let out = '';
  for (let i = 0; i < items.length; i++) {
    const cur = items[i];
    const txt = cur.text ?? cur.s ?? '';
    const next = items[i + 1];
    const nextTxt = next ? (next.text ?? next.s ?? '') : '';
    const noSpace = !next || (!cur.space && (cur.join || (isCJK(txt) && isCJK(nextTxt)))) || /^[,.;:!?，。！？；：、]/.test(nextTxt);
    out += txt + (noSpace ? '' : ' ');
  }
  return out.trim();
}

// Key signature after moving by `semitones`, using the spelling with the fewest accidentals.
export function transposeFifths(fifths = 0, semitones = 0) {
  if (!semitones) return fifths;
  const f = ((((fifths + 7 * semitones) % 12) + 12) % 12);
  if (f === 6) return fifths < 0 ? -6 : 6;
  return f > 6 ? f - 12 : f;
}

export function keySignatureLabel(fifths = 0, mode = 'major') {
  const f = Math.max(-7, Math.min(7, Math.round(Number(fifths) || 0)));
  const m = String(mode || 'major').toLowerCase() === 'minor' ? 'minor' : 'major';
  const majName = MAJOR_NAMES[f + 7];
  const minName = MINOR_NAMES[f + 7];
  const majPc = (((f * 7) % 12) + 12) % 12;
  const minPc = (majPc + 9) % 12;
  return {
    jianpu: m === 'minor' ? `1=${majName} (6=${minName})` : `1=${majName}`,
    tonicPc: m === 'minor' ? minPc : majPc,
    fifths: f,
    mode: m,
    name: `${m === 'minor' ? minName : majName} ${m}`,
  };
}

export function detectRole(name) {
  const s = (name || '').toLowerCase();
  if (/soprano|女高|\bsop\b|^s\b/.test(s)) return 'soprano';
  if (/alto|女低|女中|^a\b/.test(s)) return 'alto';
  if (/tenor|男高|男中|^t\b/.test(s)) return 'tenor';
  if (/bass|男低|baritone|^b\b/.test(s) && !/guitar|gtr|bassoon|contrabass|double|synth|贝斯/.test(s)) return 'bass';
  if (/piano|钢琴|grand|keyboard|accomp|伴奏/.test(s)) return 'piano';
  return 'other';
}

const PLACEHOLDER_NAME = /^(part|track|voice|vocals?|staff|声部|人声|音轨)?\s*\d*$/i;

/** Two sung parts that the score leaves unnamed are taken as a duet: the higher one female, the lower one male. */
function nameUnnamedDuet(tracks, hasLyrics) {
  const parts = tracks.filter((t) => t.notes.length && !t.percussion && t.role !== 'piano');
  if (!hasLyrics || parts.length !== 2 || !parts.every((t) => PLACEHOLDER_NAME.test(t.name.trim()))) return;
  const pitch = (t) => t.notes.reduce((sum, n) => sum + n.pitch, 0) / t.notes.length;
  const [high, low] = parts.sort((a, b) => pitch(b) - pitch(a));
  Object.assign(high, { name: 'Female', guessed: 'female' });
  Object.assign(low, { name: 'Male', guessed: 'male' });
}

// ===== Lightweight XML DOM fallback for non-browser runtimes (Node smoke tests) =====
function parseXmlFallback(xml) {
  const unesc = (s) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const makeEl = (tagName, attrs) => ({
    nodeType: 1,
    tagName,
    attrs,
    childNodes: [],
    get textContent() {
      return this.childNodes.map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join('');
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    getElementsByTagName(name) {
      const out = [];
      const walk = (n) => {
        for (const c of n.childNodes) {
          if (c.nodeType === 1) {
            if (name === '*' || c.tagName === name) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    },
  });
  const root = makeEl('#doc', {});
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([^\s/>]+)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const cur = stack[stack.length - 1];
    if (m[1] != null) {
      cur.childNodes.push({ nodeType: 3, data: m[1] });
    } else if (m[5] != null) {
      cur.childNodes.push({ nodeType: 3, data: unesc(m[5]) });
    } else if (m[3]) {
      if (m[2] === '/') {
        if (stack.length > 1) stack.pop();
      } else {
        const rawAttrs = m[4] || '';
        const selfClose = rawAttrs.trimEnd().endsWith('/');
        const attrs = {};
        rawAttrs.replace(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, k, v1, v2) => {
          attrs[k] = unesc(v1 != null ? v1 : v2);
          return '';
        });
        const el = makeEl(m[3], attrs);
        cur.childNodes.push(el);
        if (!selfClose) stack.push(el);
      }
    }
  }
  const documentElement = root.childNodes.find((c) => c.nodeType === 1) || null;
  return {
    documentElement,
    getElementsByTagName: (name) => root.getElementsByTagName(name),
  };
}

function parseXmlDoc(text) {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('invalid XML score file');
    return doc;
  }
  return parseXmlFallback(text);
}

function kids(el, tag) {
  const out = [];
  if (!el) return out;
  for (const c of el.childNodes) if (c.nodeType === 1 && (!tag || c.tagName === tag)) out.push(c);
  return out;
}
function kid(el, tag) {
  for (const c of kids(el, tag)) return c;
  return null;
}
function kidText(el, tag, def = '') {
  const k = kid(el, tag);
  const t = k ? k.textContent.trim() : '';
  return t === '' ? def : t;
}
// Drum sounds by staff position, for percussion parts that do not name their MIDI sounds.
const DRUM_STAFF = { D4: 44, F4: 36, A4: 43, C5: 38, D5: 47, E5: 48, F5: 51, G5: 42, A5: 49 };
// Channel 10 (index 9) is drums in General MIDI, so melodic parts skip it.
export const melodicChannel = (i) => { const c = i % 15; return c >= 9 ? c + 1 : c; };
function firstTag(el, tag) {
  return el.getElementsByTagName(tag)[0] || null;
}

function durTextTicks(txt, tpb, ratio) {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(txt || '');
  if (!m || +m[2] === 0) return null;
  return Math.round((+m[1] / +m[2]) * 4 * tpb * (ratio || 1));
}

function scoreDurTicks(el, tpb, ratio) {
  const frac = durTextTicks(kidText(el, 'duration'), tpb, ratio);
  if (frac != null) return frac;
  const type = kidText(el, 'durationType', 'quarter');
  if (type === 'measure') return Math.round(4 * tpb * (ratio || 1));
  const dots = parseInt(kidText(el, 'dots', '0'), 10) || 0;
  const f = dots > 0 ? 2 - Math.pow(0.5, dots) : 1;
  return Math.round((DURQ[type] != null ? DURQ[type] : 1) * f * (ratio || 1) * tpb);
}

function tieAdd(notes, open, key, tick, dur, pitch, vel, tieStop, tieStart) {
  const prev = open.get(key);
  if (tieStop && prev) {
    prev.d = Math.round(tick + dur) - prev.t;
    if (!tieStart) open.delete(key);
    return prev;
  }
  open.delete(key);
  const rec = { t: Math.round(tick), d: Math.max(1, Math.round(dur)), n: pitch, v: vel || 90, ch: 0 };
  notes.push(rec);
  if (tieStart) open.set(key, rec);
  return rec;
}

function addLyric(lyr, t, d, s, syl, v) {
  const text = (s || '').trim();
  if (text) lyr.push({ t: Math.round(t), d: Math.max(1, Math.round(d)), s: text, v: v || 0, join: syl === 'begin' || syl === 'middle', brk: false });
}

// ===== Zip decompression for .mscz / .mxl =====
async function inflateRaw(comp) {
  const s = await new Response(new Blob([comp]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
  return new Uint8Array(s);
}

async function unzipManual(buf) {
  const b = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('bad zip (no central directory)');
  const count = dv.getUint16(eocd + 10, true);
  const cdOff = dv.getUint32(eocd + 16, true);
  const out = new Map();
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const lhOff = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLen));
    const lnLen = dv.getUint16(lhOff + 26, true);
    const lxLen = dv.getUint16(lhOff + 28, true);
    const dataStart = lhOff + 30 + lnLen + lxLen;
    const comp = b.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? comp : method === 8 ? await inflateRaw(comp) : null;
    if (!data) throw new Error('unsupported zip compression method ' + method);
    out.set(name, data);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export async function unzipEntries(buf) {
  try {
    return await unzipManual(buf);
  } catch {
    const m = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
    const JSZip = m.default || m;
    const zip = await new JSZip().loadAsync(buf);
    const out = new Map();
    for (const name of Object.keys(zip.files)) {
      const f = zip.files[name];
      if (!f.dir) out.set(name, await f.async('uint8array'));
    }
    return out;
  }
}

function scoreEntryText(entries) {
  const names = [...entries.keys()].filter((n) => !/^META-INF\//i.test(n) && /\.(mscx|musicxml|xml)$/i.test(n));
  if (!names.length) throw new Error('no score data (.mscx/.musicxml) found inside the zip');
  const rank = (n) => [(n.match(/\//g) || []).length, /\.mscx$/i.test(n) ? 0 : /\.musicxml$/i.test(n) ? 1 : 2, n];
  names.sort((a, b) => {
    const x = rank(a);
    const y = rank(b);
    return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);
  });
  return new TextDecoder().decode(entries.get(names[0]));
}

// ===== MIDI (.mid) parser =====
function decodeBytes(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(bytes);
    } catch {
      return new TextDecoder('latin1').decode(bytes);
    }
  }
}

function midiLyrics(evs, div) {
  if (!evs.length) return [];
  const total = evs.reduce((a, e) => a + e.b.length, 0);
  const all = new Uint8Array(total);
  let q = 0;
  evs.forEach((e) => { all.set(e.b, q); q += e.b.length; });
  let dec;
  try { new TextDecoder('utf-8', { fatal: true }).decode(all); dec = new TextDecoder('utf-8'); }
  catch { try { dec = new TextDecoder('gb18030'); } catch { dec = new TextDecoder('latin1'); } }
  const out = [];
  let brk = false;
  evs.forEach((e) => {
    let s = dec.decode(e.b);
    if (/^@/.test(s)) return;
    if (/^[\\/\r\n]/.test(s)) brk = true;
    const tail = /[\r\n]$/.test(s);
    s = s.replace(/^[\\/]/, '').replace(/^[\r\n]+|[\r\n]+$/g, '').replace(/[\r\n]+/g, ' ');
    if (/^\s/.test(s) && out.length) out[out.length - 1].join = false;
    if (s.trim()) {
      out.push({ t: e.t, d: 0, s: s.trim().replace(/-$/, ''), v: 0, join: !/\s$/.test(s), brk });
      brk = false;
    }
    if (tail) brk = true;
  });
  out.forEach((x, i) => {
    x.d = Math.min(2 * div, (out[i + 1] ? out[i + 1].t : x.t + div) - x.t) || 1;
  });
  // A space between Chinese characters marks a phrase, unless the file puts one after every character.
  const pairs = out.filter((x, i) => out[i + 1] && isCJK(x.s) && isCJK(out[i + 1].s));
  const spaced = pairs.filter((x) => !x.join);
  if (spaced.length <= pairs.length / 2) spaced.forEach((x) => { x.space = true; });
  return out;
}

// General MIDI instrument families, eight programs each, to name the channels of a one-track file.
const GM_FAMILIES = [
  'Piano', 'Bells', 'Organ', 'Guitar', 'Bass Guitar', 'Strings', 'Ensemble', 'Brass',
  'Reeds', 'Flutes', 'Synth Lead', 'Synth Pad', 'Effects', 'World', 'Percussion', 'Sound FX',
];

/** Give every channel of a merged track its own part, so drums and instruments can be mixed. */
function splitChannels(track, programs, names) {
  const byChannel = new Map();
  for (const n of track.notes) {
    if (!byChannel.has(n.ch)) byChannel.set(n.ch, []);
    byChannel.get(n.ch).push(n);
  }
  const parts = new Map();
  for (const [ch, notes] of [...byChannel].sort((a, b) => a[0] - b[0])) {
    const name = names?.get(ch) || (ch === 9 ? 'Drums' : `${GM_FAMILIES[(programs[ch] || 0) >> 3]} ${ch + 1}`);
    // Guitar Pro gives one part two channels; keep them together.
    const key = names?.has(ch) ? name : ch;
    if (parts.has(key)) parts.get(key).notes = [...parts.get(key).notes, ...notes].sort((a, b) => a.t - b.t);
    else parts.set(key, { name, channel: ch, program: programs[ch], notes, lyr: [] });
  }
  return [...parts.values()];
}

// `extra` carries the title, channel names and words that a converted format keeps outside its MIDI.
function parseMidi(buf, filename, extra = null) {
  const dv = new DataView(buf);
  let p = 0;
  const u32 = () => { const v = dv.getUint32(p); p += 4; return v; };
  const u16 = () => { const v = dv.getUint16(p); p += 2; return v; };
  const u8 = () => dv.getUint8(p++);
  const vlq = () => { let v = 0, b; do { b = u8(); v = (v << 7) | (b & 127); } while (b & 128); return v; };

  if (u32() !== 0x4d546864) throw new Error('not midi');
  const hl = u32();
  const type = u16();
  const ntrk = u16();
  const tpb = u16();
  p = 8 + hl;

  const tempos = [];
  const timeSignatures = [];
  const keySignatures = [];
  const rawTracks = [];
  const loose = [];
  let title = '';
  let karTitle = '';
  const programs = {};

  for (let ti = 0; ti < ntrk; ti++) {
    if (p + 8 > dv.byteLength || u32() !== 0x4d54726b) break;
    const len = u32();
    const end = Math.min(dv.byteLength, p + len);
    let t = 0, run = 0, name = `Track ${ti + 1}`;
    const ev = [], lyr = [], txt = [];
    const own = {}; // Several tracks can share a channel, each with its own instrument
    const on = {};
    let firstCh = ti % 16;
    let sawNote = false;

    while (p < end) {
      t += vlq();
      if (p >= end) break;
      let b = u8();
      if (b < 128) { p--; b = run; } else if (b < 240) run = b;

      if (b === 0xff) {
        const ty = u8();
        const l = vlq();
        if (ty === 3 && l > 0) {
          const nm = decodeBytes(new Uint8Array(buf.slice(p, p + l))).trim();
          if (nm) {
            name = nm;
            if (ti === 0 && !title && !/^(control|conductor|tempo|master|midi)?[ _-]*track\b/i.test(nm)) title = nm;
          }
        } else if (ty === 5 || ty === 1) {
          // Karaoke MIDI puts its title in the first "@T" text.
          if (ty === 1 && l > 2 && dv.getUint8(p) === 0x40 && dv.getUint8(p + 1) === 0x54 && !karTitle) {
            karTitle = decodeBytes(new Uint8Array(buf.slice(p + 2, p + l))).trim();
          }
          (ty === 5 ? lyr : txt).push({ t, b: new Uint8Array(buf.slice(p, p + l)) });
        } else if (ty === 0x51 && l === 3) {
          const us = (dv.getUint8(p) << 16) | (dv.getUint8(p + 1) << 8) | dv.getUint8(p + 2);
          if (us > 0) tempos.push({ tick: t, usPerBeat: us, bpm: Math.round((60e6 / us) * 10) / 10 });
        } else if (ty === 0x58 && l >= 2) {
          timeSignatures.push({ tick: t, num: dv.getUint8(p), den: 1 << dv.getUint8(p + 1) });
        } else if (ty === 0x59 && l >= 2) {
          const fifths = dv.getInt8(p);
          const mode = dv.getUint8(p + 1) === 1 ? 'minor' : 'major';
          keySignatures.push({ tick: t, fifths, mode, label: keySignatureLabel(fifths, mode).jianpu });
        }
        p += l;
        if (ty === 0x2f) break;
      } else if (b === 0xf0 || b === 0xf7) {
        p += vlq();
      } else {
        const cmd = b & 0xf0;
        const ch = b & 15;
        const d1 = u8();
        let d2 = 0;
        if (cmd !== 0xc0 && cmd !== 0xd0) d2 = u8();
        if (cmd === 0xc0) { programs[ch] ??= d1; own[ch] ??= d1; }
        if (cmd === 0x90 && d2 > 0) {
          if (!sawNote) { firstCh = ch; sawNote = true; }
          (on[ch + ':' + d1] = on[ch + ':' + d1] || []).push([t, d2]);
        } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
          const q = on[ch + ':' + d1];
          if (q && q.length) {
            const s0 = q.shift();
            ev.push({ t: s0[0], d: Math.max(1, t - s0[0]), n: d1, v: s0[1], ch });
          }
        }
      }
    }
    p = end;
    const ly = midiLyrics(lyr.length ? lyr : txt.length > 15 ? txt : [], tpb);
    const merged = new Set(ev.map((n) => n.ch)).size > 1 && (type === 0 || ntrk === 1 || ev.some((n) => n.ch === 9));
    if (merged) {
      rawTracks.push(...splitChannels({ notes: ev }, programs, extra?.names));
      if (ly.length) loose.push(ly);
    } else if (ev.length) rawTracks.push({ name: extra?.names?.get(firstCh) || name, channel: firstCh, program: own[firstCh], notes: ev, lyr: ly });
    else if (ly.length) loose.push(ly);
  }

  for (const [ch, words] of extra?.lyrics ?? []) {
    const track = rawTracks.find((t) => t.channel === ch);
    if (track) track.lyr = words;
  }

  for (const track of rawTracks) track.program ??= programs[track.channel];

  if (!rawTracks.length) throw new Error('MIDI file has no notes');
  return finalizeScore({
    title: extra?.title || karTitle || title || cleanTitle(filename),
    format: 'midi',
    tpb,
    tempos,
    timeSignatures,
    keySignatures,
    measureTicks: null,
    rawTracks,
    looseLyrics: loose.sort((a, b) => b.length - a.length)[0] || null,
  });
}

// ===== MuseScore (.mscx/.mscz) parser =====
const endingNumbers = (text) => (String(text || '').match(/\d+/g) || []).map(Number).filter((n) => n > 0);

/** Repeats, endings and jumps, which MuseScore keeps on the first staff. */
function museScoreMarks(staff) {
  const marks = [];
  const at = (i) => (marks[i] ||= {});
  kids(staff, 'Measure').forEach((m, i) => {
    if (kid(m, 'startRepeat')) at(i).start = true;
    if (kid(m, 'endRepeat')) at(i).end = parseInt(kidText(m, 'endRepeat'), 10) || 2;
    for (const sp of m.getElementsByTagName('Spanner')) {
      const volta = sp.getAttribute('type') === 'Volta' && kid(sp, 'Volta');
      if (!volta) continue;
      const endings = endingNumbers(kidText(volta, 'endings') || kidText(volta, 'beginText'));
      const length = parseInt(kidText(kid(kid(sp, 'next'), 'location'), 'measures', '1'), 10) || 1;
      for (let k = 0; endings.length && k < length; k++) at(i + k).endings = endings;
    }
    for (const marker of m.getElementsByTagName('Marker')) {
      const label = kidText(marker, 'label').toLowerCase();
      if (label === 'fine') at(i).fine = true;
      else if (/segno/.test(label)) at(i).segno = true;
      else if (label === 'coda') at(i).toCoda = true;
      else if (/^(codab|varcoda|codetta)/.test(label)) at(i).coda = true;
    }
    const jump = m.getElementsByTagName('Jump')[0];
    if (jump) at(i).jump = /segno/i.test(kidText(jump, 'jumpTo')) ? 'segno' : 'start';
  });
  return marks;
}

function parseMuseScoreXml(doc, filename) {
  const rootEl = doc.documentElement;
  const score = kid(rootEl, 'Score') || firstTag(doc, 'Score');
  if (!score) throw new Error('MuseScore file has no Score');
  const tpb = parseInt(kidText(score, 'Division', '480'), 10) || 480;

  let title = '';
  for (const mt of score.getElementsByTagName('metaTag')) {
    if (mt.getAttribute('name') === 'workTitle' && mt.textContent.trim()) {
      title = mt.textContent.trim();
      break;
    }
  }

  const topStaffs = kids(score, 'Staff');
  const byId = {};
  topStaffs.forEach((s) => { const id = s.getAttribute('id'); if (id != null) byId[id] = s; });
  const used = new Set();
  const parts = [];
  kids(score, 'Part').forEach((p) => {
    const staffs = [];
    kids(p, 'Staff').forEach((st) => {
      let target = byId[st.getAttribute('id')];
      if (!target) target = topStaffs.find((s) => !used.has(s));
      if (target) { used.add(target); staffs.push(target); }
    });
    const inst = kid(p, 'Instrument');
    const percussion = kidText(inst, 'useDrumset') === '1';
    const name = (kidText(inst, 'trackName') || kidText(p, 'trackName') || kidText(inst, 'longName') || kidText(p, 'longName') || `Part ${parts.length + 1}`).trim();
    const fullName = (kidText(inst, 'longName') || kidText(p, 'trackName') || '').trim();
    const program = parseInt(kid(kid(inst, 'Channel'), 'program')?.getAttribute('value'), 10);
    parts.push({ name, fullName, staffs, percussion, program: program >= 0 ? program : null, sound: kidText(inst, 'instrumentId') });
  });
  // "Violin 1" and "Violin 2" can both be plain "Violin" here; the name printed on the page tells them apart.
  const shared = new Set(parts.map((p) => p.name).filter((n, i, all) => all.indexOf(n) !== i));
  parts.forEach((p) => { if (shared.has(p.name) && p.fullName) p.name = p.fullName; });
  if (!parts.length) parts.push({ name: 'Part 1', staffs: topStaffs });

  const tempos = [];
  const tempoTicks = new Set();
  const timeSignatures = [];
  const keySignatures = [];

  function voiceWalk(voice, collect, base, notes, open, si, vi, lyr, collectMeta) {
    let cur = collect ? base : 0;
    const stack = [];
    const ratio = () => stack.reduce((a, r) => a * r, 1);
    for (const ch of kids(voice)) {
      const tag = ch.tagName;
      if (tag === 'Tuplet') {
        const nn = parseFloat(kidText(ch, 'normalNotes', '1')) || 1;
        const an = parseFloat(kidText(ch, 'actualNotes', '1')) || 1;
        stack.push(an ? nn / an : 1);
      } else if (tag === 'endTuplet') {
        stack.pop();
      } else if (collectMeta && tag === 'KeySig') {
        const fifths = parseInt(kidText(ch, 'concertKey') || kidText(ch, 'accidental', '0'), 10) || 0;
        const mode = kidText(ch, 'mode', 'major').toLowerCase() === 'minor' ? 'minor' : 'major';
        keySignatures.push({ tick: Math.round(cur), fifths, mode, label: keySignatureLabel(fifths, mode).jianpu });
      } else if (collectMeta && tag === 'TimeSig') {
        const num = parseInt(kidText(ch, 'sigN', '4'), 10) || 4;
        const den = parseInt(kidText(ch, 'sigD', '4'), 10) || 4;
        timeSignatures.push({ tick: Math.round(cur), num, den });
      } else if (collect && tag === 'Tempo') {
        const tick = Math.round(cur);
        const v = parseFloat(kidText(ch, 'tempo'));
        const words = kidText(ch, 'type') === 'aTempo' ? 'a tempo' : kidText(ch, 'text');
        if (v > 0 && !tempoTicks.has(tick)) {
          tempoTicks.add(tick);
          tempos.push({ tick, usPerBeat: Math.round(1e6 / v), bpm: Math.round(v * 60 * 10) / 10, ...describeTempo(words, kidText(ch, 'visible') !== '0') });
        }
      } else if (tag === 'Chord') {
        const dur = scoreDurTicks(ch, tpb, ratio());
        if (kid(ch, 'small')) continue;
        if (collect && lyr) {
          for (const l of kids(ch, 'Lyrics')) {
            addLyric(lyr, cur, dur, kidText(l, 'text'), kidText(l, 'syllabic'), parseInt(kidText(l, 'no', '0'), 10) || 0);
          }
        }
        if (collect) {
          for (const n of kids(ch, 'Note')) {
            let tieNext = false, tiePrev = false;
            for (const sp of kids(n, 'Spanner')) {
              if (sp.getAttribute('type') !== 'Tie') continue;
              if (kid(sp, 'next') && kid(sp, 'Tie')) tieNext = true;
              if (kid(sp, 'prev')) tiePrev = true;
            }
            const pitch = parseInt(kidText(n, 'pitch', '-1'), 10);
            if (pitch < 0) continue;
            const vel = parseInt(kidText(n, 'velocity', '90'), 10) || 90;
            tieAdd(notes, open, `${si}:${vi}:${pitch}`, cur, dur, pitch, vel, tiePrev, tieNext);
          }
        }
        cur += dur;
      } else if (tag === 'Rest') {
        cur += scoreDurTicks(ch, tpb, ratio());
      }
    }
    return cur - (collect ? base : 0);
  }

  const staffLengths = (st) =>
    kids(st, 'Measure').map((m) => {
      let mx = 0;
      kids(m, 'voice').forEach((v) => { mx = Math.max(mx, voiceWalk(v, false, 0, null, null, 0, 0, null, false)); });
      return mx;
    });
  const allLens = topStaffs.map(staffLengths);
  const nmeas = allLens.reduce((a, x) => Math.max(a, x.length), 0);
  const measureTicks = [0];
  for (let i = 0; i < nmeas; i++) {
    measureTicks.push(measureTicks[i] + allLens.reduce((a, x) => Math.max(a, i < x.length ? x[i] : 0), 0));
  }

  const rawTracks = parts
    .map((part, pi) => {
      const notes = [], lyr = [], open = new Map();
      part.staffs.forEach((st, si) => {
        kids(st, 'Measure').forEach((m, mi) => {
          kids(m, 'voice').forEach((v, vi) => voiceWalk(v, true, measureTicks[mi] || 0, notes, open, si, vi, lyr, pi === 0 && si === 0 && vi === 0));
        });
      });
      notes.sort((a, b) => a.t - b.t || a.n - b.n);
      return { name: part.name, program: part.program, sound: part.sound, channel: part.percussion ? 9 : melodicChannel(pi), percussion: part.percussion, notes, lyr };
    })
    .filter((tr) => tr.notes.length);

  if (!rawTracks.length) throw new Error('MuseScore file has no notes');
  return finalizeScore({
    marks: museScoreMarks(topStaffs[0]),
    title: title || cleanTitle(filename),
    format: 'musescore',
    tpb,
    tempos,
    timeSignatures,
    keySignatures,
    measureTicks,
    rawTracks,
    looseLyrics: null,
  });
}

// ===== MusicXML (.musicxml/.mxl/.xml) parser =====
function parseMusicXmlDoc(doc, filename) {
  const isRoot = (el) => el.tagName === 'score-partwise' || el.tagName === 'score-timewise';
  const rootEl = isRoot(doc.documentElement) ? doc.documentElement : firstTag(doc, 'score-partwise');
  if (!rootEl) throw new Error('MusicXML file has no score-partwise');
  const tpb = 480;

  const work = kid(rootEl, 'work');
  const title = (work && kidText(work, 'work-title')) || kidText(rootEl, 'movement-title') || cleanTitle(filename);

  const names = {};
  const sounds = {}; // Program and instrument of each part
  const drumNotes = {}; // Drum sound of each percussion instrument, by its ID
  const drumParts = new Set();
  const pl = firstTag(rootEl, 'part-list');
  if (pl) {
    kids(pl, 'score-part').forEach((sp) => {
      names[sp.getAttribute('id')] = (kidText(sp, 'part-name') || kidText(sp, 'part-abbreviation') || '').trim();
      const program = parseInt(kidText(kids(sp, 'midi-instrument').find((mi) => kid(mi, 'midi-program')), 'midi-program'), 10);
      sounds[sp.getAttribute('id')] = { program: program > 0 ? program - 1 : null, sound: kidText(kid(sp, 'score-instrument'), 'instrument-sound') };
      kids(sp, 'midi-instrument').forEach((mi) => {
        if (kidText(mi, 'midi-channel') === '10') drumParts.add(sp.getAttribute('id'));
        const note = parseInt(kidText(mi, 'midi-unpitched'), 10);
        if (note > 0) drumNotes[mi.getAttribute('id')] = note - 1;
      });
    });
  }

  // A partwise score holds measures inside parts; a timewise one holds parts inside measures.
  const scoreParts = [];
  if (rootEl.tagName === 'score-timewise') {
    kids(rootEl, 'measure').forEach((m) => kids(m, 'part').forEach((p, i) => {
      (scoreParts[i] ||= { id: p.getAttribute('id'), measures: [] }).measures.push(p);
    }));
  } else {
    kids(rootEl, 'part').forEach((p) => scoreParts.push({ id: p.getAttribute('id'), measures: kids(p, 'measure') }));
  }
  const rawMeta = { tempos: [], timeSignatures: [], keySignatures: [] };

  const marks = [];
  let openEnding = null;
  const readSound = (mi, sound) => {
    const m = (marks[mi] ||= {});
    const has = (name) => { const v = sound.getAttribute(name); return !!v && v !== 'no'; };
    for (const [name, key] of [['segno', 'segno'], ['coda', 'coda'], ['tocoda', 'toCoda'], ['fine', 'fine']]) if (has(name)) m[key] = true;
    if (has('dacapo')) m.jump = 'start';
    else if (has('dalsegno')) m.jump = 'segno';
  };

  const walked = scoreParts.map((part, pi) => {
    let divisions = 1;
    const measures = [];
    part.measures.forEach((m, mi) => {
      let cur = 0, lastOnset = 0, mx = 0;
      const recs = [], words = [];
      if (pi === 0) {
        const bars = kids(m, 'barline');
        const mark = (marks[mi] ||= {});
        for (const bar of bars) {
          const repeat = kid(bar, 'repeat');
          if (repeat?.getAttribute('direction') === 'forward') mark.start = true;
          else if (repeat) mark.end = parseInt(repeat.getAttribute('times'), 10) || 2;
          const ending = kid(bar, 'ending');
          if (ending?.getAttribute('type') === 'start') openEnding = endingNumbers(ending.getAttribute('number'));
        }
        if (openEnding?.length) mark.endings = openEnding;
        if (bars.some((bar) => /stop|discontinue/.test(kid(bar, 'ending')?.getAttribute('type')))) openEnding = null;
      }
      for (const el of kids(m)) {
        const tag = el.tagName;
        if (tag === 'attributes') {
          const d = parseInt(kidText(el, 'divisions'), 10);
          if (d > 0) divisions = d;
          if (pi === 0) {
            const kEl = kid(el, 'key');
            if (kEl) {
              const fifths = parseInt(kidText(kEl, 'fifths', '0'), 10) || 0;
              const mode = kidText(kEl, 'mode', 'major').toLowerCase() === 'minor' ? 'minor' : 'major';
              rawMeta.keySignatures.push({ mi, rel: cur, fifths, mode });
            }
            const tEl = kid(el, 'time');
            if (tEl) {
              const num = parseInt(kidText(tEl, 'beats', '4'), 10) || 4;
              const den = parseInt(kidText(tEl, 'beat-type', '4'), 10) || 4;
              rawMeta.timeSignatures.push({ mi, rel: cur, num, den });
            }
          }
        } else if (tag === 'direction' && pi === 0) {
          const snd = kid(el, 'sound');
          if (snd) readSound(mi, snd);
          const bpm = snd ? parseFloat(snd.getAttribute('tempo')) : 0;
          if (bpm > 0) {
            const text = [...el.getElementsByTagName('words')].map((x) => x.textContent).join(' ');
            rawMeta.tempos.push({ mi, rel: cur, bpm, ...describeTempo(text || (firstTag(el, 'metronome') ? '=' : '')) });
          } else {
            const pm = firstTag(el, 'per-minute');
            const pmBpm = pm ? parseFloat(pm.textContent) : 0;
            if (pmBpm > 0) rawMeta.tempos.push({ mi, rel: cur, bpm: pmBpm });
          }
        } else if (tag === 'sound' && pi === 0) {
          readSound(mi, el);
          const bpm = parseFloat(el.getAttribute('tempo'));
          if (bpm > 0) rawMeta.tempos.push({ mi, rel: cur, bpm, passing: true });
        } else if (tag === 'backup') {
          cur -= Math.round(((parseInt(kidText(el, 'duration', '0'), 10) || 0) * tpb) / divisions);
        } else if (tag === 'forward') {
          cur += Math.round(((parseInt(kidText(el, 'duration', '0'), 10) || 0) * tpb) / divisions);
        } else if (tag === 'note') {
          if (kid(el, 'grace')) continue;
          const dur = Math.round(((parseInt(kidText(el, 'duration', '0'), 10) || 0) * tpb) / divisions);
          const isChord = !!kid(el, 'chord');
          const onset = isChord ? lastOnset : cur;
          if (!isChord) {
            kids(el, 'lyric').forEach((l) => {
              const no = parseInt(l.getAttribute('number'), 10);
              words.push({
                rel: onset,
                d: dur,
                s: kids(l, 'text').map((x) => x.textContent).join(' '),
                syl: kids(l, 'syllabic').map((x) => x.textContent).pop(),
                v: no > 0 ? no - 1 : 0,
              });
            });
          }
          if (!kid(el, 'rest') && !kid(el, 'cue')) {
            const drum = kid(el, 'unpitched');
            const pit = kid(el, 'pitch') || drum;
            if (pit) {
              if (drum) drumParts.add(part.id);
              const alter = parseFloat(kidText(pit, 'alter', '0')) || 0;
              const midi = drum
                ? drumNotes[kid(el, 'instrument')?.getAttribute('id')] ?? DRUM_STAFF[kidText(drum, 'display-step') + kidText(drum, 'display-octave')] ?? 38
                : Math.round((parseInt(kidText(pit, 'octave', '4'), 10) + 1) * 12 + (STEP_PC[kidText(pit, 'step', 'C')] || 0) + alter);
              let ts = false, tstart = false;
              kids(el, 'tie').forEach((t) => {
                if (t.getAttribute('type') === 'stop') ts = true;
                if (t.getAttribute('type') === 'start') tstart = true;
              });
              recs.push({ rel: onset, n: midi, d: dur, voice: kidText(el, 'voice', '1'), ts, tstart });
            }
          }
          if (!isChord) { lastOnset = cur; cur += dur; }
          mx = Math.max(mx, onset + dur);
        }
      }
      measures.push({ len: mx, recs, words });
    });
    return measures;
  });

  const nmeas = walked.reduce((a, x) => Math.max(a, x.length), 0);
  const measureTicks = [0];
  for (let i = 0; i < nmeas; i++) {
    measureTicks.push(measureTicks[i] + walked.reduce((a, x) => Math.max(a, i < x.length ? x[i].len : 0), 0));
  }

  const keySignatures = rawMeta.keySignatures.map((k) => ({
    tick: (measureTicks[k.mi] || 0) + k.rel,
    fifths: k.fifths,
    mode: k.mode,
    label: keySignatureLabel(k.fifths, k.mode).jianpu,
  }));
  const timeSignatures = rawMeta.timeSignatures.map((t) => ({
    tick: (measureTicks[t.mi] || 0) + t.rel,
    num: t.num,
    den: t.den,
  }));
  const tempos = rawMeta.tempos.map((t) => ({
    restore: t.restore,
    passing: t.passing,
    tick: (measureTicks[t.mi] || 0) + t.rel,
    bpm: Math.round(t.bpm * 10) / 10,
    usPerBeat: Math.round(60e6 / t.bpm),
  }));

  const rawTracks = walked
    .map((measures, pi) => {
      const notes = [], lyr = [], open = new Map();
      measures.forEach((m, mi) => m.words.forEach((w) => addLyric(lyr, (measureTicks[mi] || 0) + w.rel, w.d, w.s, w.syl, w.v)));
      measures.forEach((m, mi) => m.recs.forEach((r) => tieAdd(notes, open, `${r.voice}:${r.n}`, (measureTicks[mi] || 0) + r.rel, r.d, r.n, 90, r.ts, r.tstart)));
      notes.sort((a, b) => a.t - b.t || a.n - b.n);
      const percussion = drumParts.has(scoreParts[pi].id);
      return { ...sounds[scoreParts[pi].id], name: names[scoreParts[pi].id] || `Part ${pi + 1}`, channel: percussion ? 9 : melodicChannel(pi), percussion, notes, lyr };
    })
    .filter((tr) => tr.notes.length);

  if (!rawTracks.length) throw new Error('MusicXML file has no notes');
  return finalizeScore({
    marks,
    title,
    format: 'musicxml',
    tpb,
    tempos,
    timeSignatures,
    keySignatures,
    measureTicks,
    rawTracks,
    looseLyrics: null,
  });
}

// ===== Normalization & shared ScoreData builder =====
function cleanTitle(filename) {
  return (filename || 'Untitled Score').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || 'Untitled Score';
}

function dedupeByTick(list, fallback) {
  const sorted = list.slice().sort((a, b) => a.tick - b.tick);
  const out = [];
  for (const item of sorted) {
    if (out.length && out[out.length - 1].tick === item.tick) out[out.length - 1] = item;
    else out.push(item);
  }
  if (!out.length || out[0].tick > 0) out.unshift(fallback);
  return out;
}

function activeAt(list, tick) {
  let cur = list[0];
  for (let i = 1; i < list.length; i++) {
    if (list[i].tick <= tick) cur = list[i];
    else break;
  }
  return cur;
}

function buildLyricLines(src, notes, tpb, measureAt) {
  const w = src
    .filter((x) => (x.v || 0) === 0)
    .slice()
    .sort((a, b) => a.t - b.t)
    .map((x) => ({ t: x.t, e: x.t + x.d, s: x.s, join: !!x.join, brk: !!x.brk, space: !!x.space }));
  if (!w.length) return [];
  if (notes) {
    w.forEach((x, i) => {
      const nx = w[i + 1] ? w[i + 1].t : Infinity;
      for (const n of notes) {
        if (n.startTick >= nx || n.startTick > x.e + tpb / 8) break;
        if (n.startTick >= x.t) x.e = Math.max(x.e, n.endTick);
      }
    });
  }
  w.forEach((x, i) => {
    if (w[i + 1]) x.e = Math.max(x.t + 1, Math.min(x.e, w[i + 1].t));
  });
  const len = (a) => a.reduce((n, x) => n + lyWidth(x.s) + (x.join || isCJK(x.s) ? 0 : 0.5), 0);
  const MAX = 16;
  const MAX_MARKED = 24; // A line that the file marks stays whole for longer: it still fits in two rows.
  const marked = w.some((x) => x.brk);
  const cut = (words, breakBefore) => {
    const out = [[words[0]]];
    for (let i = 1; i < words.length; i++) {
      if (breakBefore(words, i, out[out.length - 1])) out.push([]);
      out[out.length - 1].push(words[i]);
    }
    return out;
  };
  const byRest = (a, i, line) => a[i].t - a[i - 1].e >= tpb * 0.5
    || ((a[i - 1].space || /[.!?;,。！？；，、]$/.test(a[i - 1].s)) && len(line) > 5);
  // Marks come first. They can be few, such as one per verse, so rests divide what is still too long.
  let lines = marked
    ? cut(w, (a, i) => a[i].brk).flatMap((a) => (len(a) <= MAX_MARKED ? [a] : cut(a, byRest)))
    : cut(w, byRest);
  const max = marked ? MAX_MARKED : MAX;
  const split = (a) => {
    if (len(a) <= max || a.length < 4) return [a];
    // Where nothing marks a phrase, break at the longest note near the middle, and never inside a word.
    const starts = wordStarts(a.map((x) => ({ text: x.s, join: x.join, space: x.space })));
    let best = -1, bs = -1;
    for (let i = 1; i < a.length; i++) {
      if (!starts[i]) continue;
      const f = len(a.slice(0, i)) / len(a);
      if (f < 0.25 || f > 0.75) continue;
      const sc = (a[i].t - a[i - 1].t) * (1 - Math.abs(f - 0.5));
      if (sc > bs) { bs = sc; best = i; }
    }
    return best < 0 ? [a] : [...split(a.slice(0, best)), ...split(a.slice(best))];
  };
  lines = lines.flatMap(split);
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1], b = lines[i];
    if (!marked && (len(a) < 4 || len(b) < 3) && len(a) + len(b) <= MAX && b[0].t - a[a.length - 1].e < tpb * 2) {
      lines.splice(i - 1, 2, a.concat(b));
      i--;
    }
  }
  return lines.map((a, index) => ({
    index,
    startTick: a[0].t,
    endTick: a[a.length - 1].e,
    measure: measureAt(a[0].t).number,
    text: joinSyllables(a),
    syllables: a.map((x, si) => {
      const nx = a[si + 1];
      const tight = !!x.join || (isCJK(x.s) && (!nx || isCJK(nx.s)));
      return { tick: x.t, endTick: x.e, text: x.s, join: tight, space: x.space && !!nx };
    }),
  }));
}

function finalizeScore({ title, format, tpb, tempos, timeSignatures, keySignatures, measureTicks, rawTracks, looseLyrics, marks = [] }) {
  const normTempos = dedupeByTick(resolveTempos(tempos), { tick: 0, bpm: 120, usPerBeat: 500000 });
  const normTimeSigs = dedupeByTick(timeSignatures, { tick: 0, num: 4, den: 4 });
  const normKeySigs = dedupeByTick(keySignatures, { tick: 0, fifths: 0, mode: 'major', label: '1=C' });

  let maxNoteTick = 0;
  for (const tr of rawTracks) {
    for (const n of tr.notes) maxNoteTick = Math.max(maxNoteTick, n.t + n.d);
  }

  let mTicks = measureTicks;
  if (!mTicks || mTicks.length < 2) {
    mTicks = [0];
    let cur = 0;
    const limit = Math.max(maxNoteTick, tpb * 4);
    while (cur < limit) {
      const ts = activeAt(normTimeSigs, cur);
      const barLen = Math.max(1, Math.round((ts.num * 4 * tpb) / ts.den));
      // Check if a time signature changes before bar end
      const nextTs = normTimeSigs.find((x) => x.tick > cur && x.tick < cur + barLen);
      cur = nextTs ? nextTs.tick : cur + barLen;
      mTicks.push(cur);
    }
  }

  const totalTicks = Math.max(maxNoteTick, mTicks[mTicks.length - 1] || 0);
  const measures = [];
  for (let i = 0; i < mTicks.length - 1; i++) {
    const startTick = mTicks[i];
    const endTick = mTicks[i + 1];
    const ts = activeAt(normTimeSigs, startTick);
    const ks = activeAt(normKeySigs, startTick);
    const tm = activeAt(normTempos, startTick);
    measures.push({
      number: i + 1,
      startTick,
      endTick,
      num: ts.num,
      den: ts.den,
      fifths: ks.fifths,
      mode: ks.mode,
      bpm: tm.bpm,
      marks: marks[i],
    });
  }

  const findMeasure = (list, tick) => {
    let lo = 0, hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (list[mid].startTick <= tick) lo = mid;
      else hi = mid - 1;
    }
    return list[lo] || { number: 1, startTick: 0, endTick: tpb * 4, num: 4, den: 4 };
  };

  const measureAt = (tick) => findMeasure(measures, tick);

  const tracks = rawTracks.map((tr, ti) => {
    const lyrByTick = new Map();
    const lyrics = (tr.lyr || []).map((l) => {
      const m = measureAt(l.t);
      if ((l.v || 0) === 0 && !lyrByTick.has(l.t)) lyrByTick.set(l.t, l.s);
      return { tick: l.t, endTick: l.t + l.d, text: l.s, measure: m.number, verse: l.v || 0, join: !!l.join, brk: !!l.brk, space: !!l.space };
    });
    const usedLyrTicks = new Set();
    const notes = tr.notes.map((n, ni) => {
      const m = measureAt(n.t);
      const beatTicks = (tpb * 4) / (m.den || 4);
      const beat = Math.round((1 + (n.t - m.startTick) / beatTicks) * 1000) / 1000;
      let lyric = null;
      if (lyrByTick.has(n.t) && !usedLyrTicks.has(n.t)) {
        lyric = lyrByTick.get(n.t);
        usedLyrTicks.add(n.t);
      }
      return {
        id: `t${ti}n${ni}`,
        pitch: n.n,
        startTick: n.t,
        durationTicks: n.d,
        endTick: n.t + n.d,
        velocity: n.v,
        measure: m.number,
        beat,
        lyric,
      };
    });
    return {
      index: ti,
      name: tr.name,
      program: tr.program ?? null,
      sound: tr.sound || '',
      role: tr.percussion ? 'other' : detectRole(tr.name),
      percussion: !!tr.percussion || (format === 'midi' && tr.channel === 9),
      channel: tr.channel != null ? tr.channel : ti % 16,
      notes,
      lyrics,
    };
  });

  nameUnnamedDuet(tracks, !!looseLyrics?.length || tracks.some((t) => t.lyrics.length));

  // What is heard: the same as the page, unless the score has repeats or jumps.
  const order = playOrder(marks, measures.length);
  const straight = order.length === measures.length && order.every((m, i) => m === i);
  const played = straight ? { totalTicks, tempos: normTempos, measures, tracks } : writeOutRepeats({ measures, tracks, tempos: normTempos, order });
  const durationSec = Math.round(createTempoMap(played.tempos, tpb).secAt(played.totalTicks) * 100) / 100;
  const playedMeasureAt = (tick) => findMeasure(played.measures, tick);

  // The words of each sung part, the leading part first. An instrument has words only in a file that gives them to nobody else.
  const withWords = played.tracks.filter((t) => t.lyrics.some((l) => !l.verse));
  const sung = withWords.some((t) => t.role !== 'piano') ? withWords.filter((t) => t.role !== 'piano') : withWords.slice(0, 1);
  const lead = sung.find((t) => t.role === 'soprano') || sung[0];
  const voices = [lead, ...sung.filter((t) => t !== lead)].filter(Boolean).map((t) => {
    const src = t.lyrics.map((l) => ({ t: l.tick, d: Math.max(1, l.endTick - l.tick), s: l.text, v: l.verse, join: l.join, brk: l.brk, space: l.space }));
    return { track: t.index, lines: buildLyricLines(src, t.notes, tpb, playedMeasureAt) };
  });
  if (!voices.length && looseLyrics?.length) voices.push({ track: null, lines: buildLyricLines(looseLyrics, null, tpb, measureAt) });
  const lyricLines = voices[0]?.lines || []; // The guide voice sings the leading part

  return {
    title,
    format,
    tpb,
    totalTicks,
    durationSec,
    keySignatures: normKeySigs,
    timeSignatures: normTimeSigs,
    tempos: normTempos,
    measures,
    tracks,
    lyricLines,
    voices,
    played: { ...played, tpb, lyricLines, voices, straight },
  };
}

function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return decodeBytes(bytes);
}

function fromRaw(raw, filename) {
  return finalizeScore({
    ...raw,
    title: raw.title || cleanTitle(filename),
    keySignatures: raw.keySignatures.map((k) => ({ ...k, label: keySignatureLabel(k.fifths, k.mode).jianpu })),
    rawTracks: raw.rawTracks.map((t) => ({ ...t, channel: melodicChannel(t.index) })),
    looseLyrics: null,
  });
}

async function parseGuitarPro(buffer, filename) {
  const { midi, title, names, lyrics } = await convertGuitarPro(buffer);
  return parseMidi(midi, filename, { title, names, lyrics });
}

export async function parseScoreBuffer(arrayBuffer, filename = '') {
  const b = new Uint8Array(arrayBuffer);
  const magic = String.fromCharCode(...b.subarray(0, 4));
  if (magic === 'MThd') return parseMidi(arrayBuffer, filename);
  if (magic === 'RIFF') return parseMidi(unwrapRmid(arrayBuffer), filename);
  if (magic === 'BCFZ' || magic === 'BCFS' || /FICHIER GUITAR/.test(String.fromCharCode(...b.subarray(1, 24)))) {
    return parseGuitarPro(arrayBuffer, filename);
  }

  let text;
  if (magic.startsWith('PK')) {
    const entries = await unzipEntries(arrayBuffer);
    const names = [...entries.keys()];
    if (names.some((n) => /score\.gpif$/i.test(n)) || /\.capx$/i.test(filename)) return parseGuitarPro(arrayBuffer, filename);
    text = scoreEntryText(entries);
  } else {
    text = decodeText(b).replace(/^\uFEFF/, '');
  }

  if (!/^\s*</.test(text)) {
    if (/^\*\*|\n\*\*kern/.test(text)) return parseMidi(await convertWithVerovio(text, true), filename);
    if (/^#[A-Z0-9]+:/m.test(text) && /^[:*F] ?-?\d+ \d+ -?\d+/m.test(text)) return fromRaw(parseUltraStar(text), filename);
    if (/^K:/m.test(text)) return fromRaw(parseAbc(text), filename);
    throw new Error('unrecognised score format');
  }

  const doc = parseXmlDoc(text);
  const tag = doc.documentElement ? doc.documentElement.tagName : '';
  if (tag === 'museScore') return parseMuseScoreXml(doc, filename);
  if (tag === 'score-partwise' || tag === 'score-timewise') return parseMusicXmlDoc(doc, filename);
  if (tag === 'mei') return parseMidi(await convertWithVerovio(text, false), filename);
  if (tag === 'opus') {
    const pw = firstTag(doc, 'score-partwise');
    if (pw) return parseMusicXmlDoc(doc, filename);
  }
  throw new Error('unrecognised score format');
}
