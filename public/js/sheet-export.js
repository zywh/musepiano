// Pure selected-part export helpers (presets, filtering, MusicXML 3.1, filenames).
// Safe to import in both browser and Node tests (no DOM dependency).

import { scorePartName } from './i18n.js';
import { shownParts } from './parts.js';

export const EXPORT_PRESETS = ['visible', 'all', 'piano', 'vocal-piano-rh', 'vocals'];

const VOCAL_ROLES = new Set(['soprano', 'alto', 'tenor', 'bass']);
const DRUM_RE = /\b(drums?|drum\s*kit|perc(ussion)?|snare|kick|hi-?hat|cymbal|tom|timpani)\b|鼓|打击乐/i;
const PIANO_RE = /\b(piano|pno|grand|keys|keyboard|upright|rhodes|wurlitzer|e\.?piano|electric\s+piano|accomp(animent)?)\b|钢琴|键盘|伴奏/i;
const RH_RE = /(^|[^a-z])(r\.?\s*h\.?|right([-\s]*hand)?|treble)([^a-z]|$)|右手|高音谱/i;
const LH_RE = /(^|[^a-z])(l\.?\s*h\.?|left([-\s]*hand)?|bass)([^a-z]|$)|左手|低音谱/i;
const NON_VOCAL_RE = /\b(synth|guitar|gtr|bass\s*guitar|electric|acoustic|strings?|violin|viola|cello|contrabass|double\s*bass|flute|oboe|clarinet|bassoon|sax(ophone)?|trumpet|horn|trombone|tuba|harp|organ|harpsichord|marimba|xylophone|vibraphone|brass|winds?|woodwinds?|pad|fx|effects?|drums?|perc(ussion)?|bassline)\b|吉他|贝斯|贝司|提琴|长笛|单簧管|萨克斯|小号|长号|圆号|管弦|合成|鼓|打击乐/i;
const VOCAL_RE = /\b(vocals?|vox|voice|lead\s+vocals?|harmony(\s+vocals?)?|backing(\s+vocals?)?|bgv|chorus|choir|sing(er|ing)?|soprano|sop|alto|tenor|baritone|mezzo|female|male|duet|melody|lyric)\b|人声|演唱|主唱|和声|合唱|女高|女低|女中|男高|男低|男中|女声|男声|独唱|主旋律/i;

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];
const DRUM_DISPLAY = {
  36: ['F', 4], 38: ['C', 5], 42: ['G', 5], 43: ['A', 4],
  44: ['D', 4], 47: ['D', 5], 48: ['E', 5], 49: ['A', 5], 51: ['F', 5],
};
const DUR_TYPES = [
  [4, 'whole', 0], [3, 'half', 1], [2, 'half', 0], [1.5, 'quarter', 1],
  [1, 'quarter', 0], [0.75, 'eighth', 1], [0.5, 'eighth', 0],
  [0.25, '16th', 0], [0.125, '32nd', 0],
];

const melodicChannel = (i) => { const c = i % 15; return c >= 9 ? c + 1 : c; };
const trackLabel = (tr) => String(tr?.label || tr?.scoreName || tr?.name || '').trim();
const hasLyrics = (tr) => (typeof tr?.lyrics === 'number' ? tr.lyrics > 0 : Array.isArray(tr?.lyrics) && tr.lyrics.length > 0);
const clampFifths = (f) => Math.max(-7, Math.min(7, Math.round(Number(f) || 0)));

const escXml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

export function isDrum(track) {
  if (!track) return false;
  if (track.percussionPart ?? track.percussion) return true;
  if (track.channel === 9) return true;
  return DRUM_RE.test(trackLabel(track));
}

export function isPiano(track) {
  if (!track || isDrum(track)) return false;
  return track.role === 'piano' || PIANO_RE.test(trackLabel(track));
}

export function isPianoRH(track) {
  if (!isPiano(track)) return false;
  const name = trackLabel(track);
  return RH_RE.test(name) && !LH_RE.test(name);
}

export function isPianoLH(track) {
  if (!isPiano(track)) return false;
  const name = trackLabel(track);
  return LH_RE.test(name) && !RH_RE.test(name);
}

export function isVocal(track) {
  if (!track || isDrum(track) || isPiano(track)) return false;
  const name = trackLabel(track);
  if (NON_VOCAL_RE.test(name)) return false;
  if (VOCAL_RE.test(name)) return true;
  if (VOCAL_ROLES.has(track.role)) return true;
  return hasLyrics(track);
}

function medianPitch(track) {
  if (typeof track.medianPitch === 'number') return track.medianPitch;
  if (!Array.isArray(track.notes) || !track.notes.length) return -Infinity;
  const pitches = track.notes.map((n) => n.pitch ?? n.basePitch ?? 0).sort((a, b) => a - b);
  return pitches[Math.floor(pitches.length / 2)];
}

/** Returns unique `tr.index` values for non-removed tracks in display order. */
export function selectPresetIndices(tracks, preset) {
  const ordered = shownParts(tracks);
  if (preset === 'all') return ordered.map((tr) => tr.index);
  if (preset === 'visible') return ordered.filter((tr) => !tr.hidden).map((tr) => tr.index);
  if (preset === 'vocals') return ordered.filter(isVocal).map((tr) => tr.index);
  if (preset === 'piano') return ordered.filter(isPiano).map((tr) => tr.index);
  if (preset === 'vocal-piano-rh') {
    const picked = new Set(ordered.filter(isVocal).map((tr) => tr.index));
    const pianos = ordered.filter(isPiano);
    const rhs = pianos.filter(isPianoRH);
    if (rhs.length) {
      rhs.forEach((tr) => picked.add(tr.index));
    } else if (pianos.length === 1) {
      picked.add(pianos[0].index);
    } else if (pianos.length >= 2) {
      const unlabeled = pianos.filter((tr) => !isPianoLH(tr));
      const pool = unlabeled.length ? unlabeled : pianos;
      let best = pool[0];
      let bestPitch = medianPitch(best);
      for (const tr of pool.slice(1)) {
        const p = medianPitch(tr);
        if (p > bestPitch) { best = tr; bestPitch = p; }
      }
      if (best) picked.add(best.index);
    }
    return ordered.filter((tr) => picked.has(tr.index)).map((tr) => tr.index);
  }
  return ordered.filter((tr) => !tr.hidden).map((tr) => tr.index);
}

function resolvePartSource(scoreTracks, part) {
  const srcIndex = part.copyOf != null && (part.jianpu || !scoreTracks[part.index]) ? part.copyOf : part.index;
  const src = scoreTracks[srcIndex];
  return src ? { src, srcIndex } : null;
}

/** Returns a non-mutating copy of `score` filtered to `selectedParts` with all measures aligned. */
export function filterScoreForExport(score, selectedParts, { lang = 'en', showLyrics = true } = {}) {
  const scoreTracks = score?.tracks || [];
  const tracks = [];
  for (const part of selectedParts || []) {
    const resolved = resolvePartSource(scoreTracks, part);
    if (!resolved) continue;
    const { src } = resolved;
    const notes = (src.notes || []).map((n) => (showLyrics ? { ...n } : { ...n, lyric: null }));
    const lyrics = showLyrics ? (src.lyrics || []).map((l) => ({ ...l })) : [];
    tracks.push({
      ...src,
      index: part.index,
      copyOf: part.copyOf ?? null,
      copyNo: part.copyNo || 0,
      label: part.label || '',
      scoreName: src.name,
      name: part.label || scorePartName({ ...src, ...part, jianpu: false, copyNo: 0 }, lang),
      color: part.color || '',
      jianpu: Boolean(part.jianpu),
      notes,
      lyrics,
    });
  }
  return {
    ...score,
    keySignatures: (score?.keySignatures || []).map((k) => ({ ...k })),
    timeSignatures: (score?.timeSignatures || []).map((t) => ({ ...t })),
    tempos: (score?.tempos || []).map((t) => ({ ...t })),
    measures: (score?.measures || []).map((m) => (m.marks ? { ...m, marks: { ...m.marks } } : { ...m })),
    tracks,
    lyricLines: showLyrics ? (score?.lyricLines || []).map((l) => ({ ...l })) : [],
    voices: showLyrics ? (score?.voices || []).map((v) => ({ ...v })) : [],
  };
}

function keyAlterMap(fifths) {
  const f = clampFifths(fifths);
  const map = [0, 0, 0, 0, 0, 0, 0];
  if (f > 0) for (let i = 0; i < f; i++) map[SHARP_ORDER[i]] = 1;
  else if (f < 0) for (let i = 0; i < -f; i++) map[FLAT_ORDER[i]] = -1;
  return map;
}

function spellPitch(pitch, fifths) {
  const p = Math.max(0, Math.min(127, Math.round(Number(pitch) || 0)));
  const pc = p % 12;
  const baseOct = Math.floor(p / 12) - 1;
  const keyAlters = keyAlterMap(fifths);
  for (let l = 0; l < 7; l++) {
    if ((LETTER_PC[l] + keyAlters[l] + 12) % 12 === pc) {
      let oct = baseOct;
      if (l === 0 && keyAlters[l] === -1 && pc === 11) oct += 1;
      else if (l === 6 && keyAlters[l] === 1 && pc === 0) oct -= 1;
      return { step: STEPS[l], alter: keyAlters[l], octave: oct };
    }
  }
  for (let l = 0; l < 7; l++) {
    if (LETTER_PC[l] === pc) return { step: STEPS[l], alter: 0, octave: baseOct };
  }
  const alt = fifths < 0 ? -1 : 1;
  for (let l = 0; l < 7; l++) {
    if ((LETTER_PC[l] + alt + 12) % 12 === pc) return { step: STEPS[l], alter: alt, octave: baseOct };
  }
  return { step: 'C', alter: 0, octave: baseOct };
}

function durationXml(dur, tpb) {
  const beats = dur / tpb;
  const hit = DUR_TYPES.find(([b]) => Math.abs(beats - b) < 1e-3);
  if (!hit) return '';
  return `<type>${hit[1]}</type>${hit[2] ? '<dot/>' : ''}`;
}

function clefXml(track) {
  if (track.percussion) return '<clef><sign>percussion</sign></clef>';
  if (track.role === 'bass') return '<clef><sign>F</sign><line>4</line></clef>';
  if (track.role === 'soprano' || track.role === 'alto') return '<clef><sign>G</sign><line>2</line></clef>';
  const pitches = (track.notes || []).map((n) => n.pitch ?? n.basePitch ?? 60).sort((a, b) => a - b);
  const median = pitches.length ? pitches[Math.floor(pitches.length / 2)] : 60;
  if (track.role === 'tenor') return median < 54 ? '<clef><sign>F</sign><line>4</line></clef>' : '<clef><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef>';
  return median < 57 ? '<clef><sign>F</sign><line>4</line></clef>' : '<clef><sign>G</sign><line>2</line></clef>';
}

function indexForExport(track, measures) {
  const noteMap = new Map();
  const lyricMap = new Map();
  for (const m of measures) {
    noteMap.set(m.number, []);
    lyricMap.set(m.number, []);
  }
  const measureNum = (tick, declared) => {
    if (declared != null && noteMap.has(declared)) return declared;
    for (let i = 0; i < measures.length; i++) {
      const m = measures[i];
      if (tick >= m.startTick && (tick < m.endTick || i === measures.length - 1)) return m.number;
    }
    return measures[0]?.number;
  };
  for (const n of track.notes || []) noteMap.get(measureNum(n.startTick, n.measure))?.push(n);
  for (const l of track.lyrics || []) lyricMap.get(measureNum(l.tick, l.measure))?.push(l);
  return { noteMap, lyricMap };
}

/** Serializes the selected parts to UTF-8 MusicXML 3.1, deduplicating Jianpu rows with their source staff. */
export function serializeMusicXml(score, selectedParts, { lang = 'en', showLyrics = true, transpose = 0 } = {}) {
  void transpose; // `score` already carries transposed pitches and key signatures from player.setTranspose().
  const scoreTracks = score?.tracks || [];
  const measures = score?.measures || [];
  const tpb = Math.max(1, Math.round(Number(score?.tpb) || 480));
  const defaultFifths = clampFifths(score?.keySignatures?.[0]?.fifths ?? 0);
  const defaultMode = score?.keySignatures?.[0]?.mode === 'minor' ? 'minor' : 'major';
  const defaultNum = score?.timeSignatures?.[0]?.num ?? 4;
  const defaultDen = score?.timeSignatures?.[0]?.den ?? 4;
  const defaultBpm = Math.round((score?.tempos?.[0]?.bpm ?? 120) * 10) / 10;

  const resolvedAll = (selectedParts || [])
    .map((part) => {
      const res = resolvePartSource(scoreTracks, part);
      return res ? { part, ...res } : null;
    })
    .filter(Boolean);

  const staffSources = new Set(resolvedAll.filter((r) => !r.part.jianpu).map((r) => r.srcIndex));
  const seenJianpu = new Set();
  const exportParts = resolvedAll.filter(({ part, srcIndex }) => {
    if (!part.jianpu) return true;
    if (staffSources.has(srcIndex) || seenJianpu.has(srcIndex)) return false;
    seenJianpu.add(srcIndex);
    return true;
  }).map(({ part, src }, pi) => {
    const isPerc = Boolean(src.percussion);
    const id = `P${pi + 1}`;
    const name = part.label || scorePartName({ ...src, jianpu: false, copyNo: part.jianpu ? 0 : (part.copyNo || 0) }, lang);
    const drumPitches = isPerc ? [...new Set((src.notes || []).map((n) => Math.max(0, Math.min(127, Math.round(n.pitch)))))].sort((a, b) => a - b) : [];
    return { id, pi, name, src, isPerc, drumPitches };
  });

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="3.1">',
  ];
  if (score?.title) lines.push(`  <work><work-title>${escXml(score.title)}</work-title></work>`);
  lines.push('  <part-list>');
  for (const p of exportParts) {
    lines.push(`    <score-part id="${p.id}">`);
    lines.push(`      <part-name>${escXml(p.name)}</part-name>`);
    if (p.isPerc) {
      const list = p.drumPitches.length ? p.drumPitches : [38];
      for (const pitch of list) {
        const instId = `${p.id}-I${pitch}`;
        lines.push(`      <score-instrument id="${instId}"><instrument-name>Percussion ${pitch}</instrument-name></score-instrument>`);
      }
      for (const pitch of list) {
        const instId = `${p.id}-I${pitch}`;
        lines.push(`      <midi-instrument id="${instId}"><midi-channel>10</midi-channel><midi-unpitched>${pitch + 1}</midi-unpitched></midi-instrument>`);
      }
    } else {
      const ch = melodicChannel(p.pi) + 1;
      const prog = p.src.program != null && p.src.program >= 0 ? `<midi-program>${p.src.program + 1}</midi-program>` : '';
      lines.push(`      <midi-instrument id="${p.id}-I1"><midi-channel>${ch}</midi-channel>${prog}</midi-instrument>`);
    }
    lines.push('    </score-part>');
  }
  lines.push('  </part-list>');

  const chordTol = Math.max(8, tpb / 16);
  const lyTol = tpb / 6;

  for (const p of exportParts) {
    const { noteMap, lyricMap } = indexForExport(p.src, measures);
    lines.push(`  <part id="${p.id}">`);
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      const prev = measures[mi - 1];
      const next = measures[mi + 1];
      const mStart = Math.round(m.startTick);
      const mEnd = Math.max(mStart + 1, Math.round(m.endTick));
      const mDur = mEnd - mStart;
      const fifths = clampFifths(m.fifths ?? defaultFifths);
      const mode = (m.mode ?? defaultMode) === 'minor' ? 'minor' : 'major';
      const num = m.num ?? defaultNum;
      const den = m.den ?? defaultDen;
      const bpm = Math.round((m.bpm ?? defaultBpm) * 10) / 10;
      const prevFifths = prev ? clampFifths(prev.fifths ?? defaultFifths) : null;
      const prevMode = prev ? ((prev.mode ?? defaultMode) === 'minor' ? 'minor' : 'major') : null;
      const prevNum = prev ? (prev.num ?? defaultNum) : null;
      const prevDen = prev ? (prev.den ?? defaultDen) : null;
      const prevBpm = prev ? Math.round((prev.bpm ?? defaultBpm) * 10) / 10 : null;

      lines.push(`    <measure number="${m.number}">`);

      const marks = m.marks || {};
      const endings = marks.endings;
      const newEnding = endings?.length && String(endings) !== String(prev?.marks?.endings);
      const endEnding = endings?.length && String(endings) !== String(next?.marks?.endings);
      if (p.pi === 0 && (marks.start || newEnding)) {
        lines.push('      <barline location="left">');
        if (marks.start) lines.push('        <bar-style>heavy-light</bar-style><repeat direction="forward"/>');
        if (newEnding) lines.push(`        <ending number="${escXml(endings.join(','))}" type="start"/>`);
        lines.push('      </barline>');
      }

      const attrParts = [];
      if (mi === 0) attrParts.push(`<divisions>${tpb}</divisions>`);
      if (mi === 0 || fifths !== prevFifths || mode !== prevMode) attrParts.push(`<key><fifths>${fifths}</fifths><mode>${mode}</mode></key>`);
      if (mi === 0 || num !== prevNum || den !== prevDen) attrParts.push(`<time><beats>${num}</beats><beat-type>${den}</beat-type></time>`);
      if (mi === 0) attrParts.push(clefXml(p.src));
      if (attrParts.length) lines.push(`      <attributes>${attrParts.join('')}</attributes>`);

      if (p.pi === 0 && (mi === 0 || bpm !== prevBpm)) {
        lines.push(`      <direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`);
      }
      if (p.pi === 0) {
        if (marks.segno) lines.push('      <direction><sound segno="segno"/></direction>');
        if (marks.coda) lines.push('      <direction><sound coda="coda"/></direction>');
      }

      const mNotes = [...(noteMap.get(m.number) || [])].sort((a, b) => a.startTick - b.startTick || b.pitch - a.pitch);
      const mLyrics = showLyrics ? (lyricMap.get(m.number) || []) : [];
      if (!mNotes.length) {
        lines.push(`      <note><rest measure="yes"/><duration>${mDur}</duration><voice>1</voice></note>`);
      } else {
        const groups = [];
        for (const n of mNotes) {
          const gStart = Math.max(mStart, Math.min(mEnd - 1, Math.round(n.startTick)));
          const prevG = groups[groups.length - 1];
          if (prevG && Math.abs(gStart - prevG.startTick) <= chordTol) prevG.notes.push(n);
          else groups.push({ startTick: gStart, notes: [n] });
        }

        const usedLyrics = new Set();
        const findLyric = (g) => {
          if (!showLyrics) return null;
          for (const n of g.notes) {
            if (n.lyric && String(n.lyric).trim()) return { text: String(n.lyric).trim(), join: false };
          }
          for (let i = 0; i < mLyrics.length; i++) {
            if (usedLyrics.has(i)) continue;
            if (Math.abs(mLyrics[i].tick - g.startTick) <= lyTol) {
              usedLyrics.add(i);
              const text = String(mLyrics[i].text || '').trim();
              if (text) return { text, join: Boolean(mLyrics[i].join) };
            }
          }
          return null;
        };

        let cursor = mStart;
        for (let gi = 0; gi < groups.length; gi++) {
          const g = groups[gi];
          const gap = g.startTick - cursor;
          if (gap > 0) {
            lines.push(`      <note><rest/><duration>${gap}</duration><voice>1</voice>${durationXml(gap, tpb)}</note>`);
            cursor += gap;
          }
          const nextStart = gi + 1 < groups.length ? groups[gi + 1].startTick : mEnd;
          const rawDur = Math.max(...g.notes.map((n) => Math.round(n.durationTicks || (n.endTick - n.startTick) || tpb)));
          const maxDur = Math.max(1, Math.min(nextStart - cursor, mEnd - cursor));
          const dur = Math.max(1, Math.min(rawDur, maxDur));
          const lyr = findLyric(g);
          const typeXml = durationXml(dur, tpb);

          for (let ni = 0; ni < g.notes.length; ni++) {
            const n = g.notes[ni];
            const chordXml = ni > 0 ? '<chord/>' : '';
            const pitchVal = Math.max(0, Math.min(127, Math.round(n.pitch ?? n.basePitch ?? 60)));
            let toneXml;
            if (p.isPerc) {
              const [ds, doOct] = DRUM_DISPLAY[pitchVal] || ['C', 5];
              toneXml = `<unpitched><display-step>${ds}</display-step><display-octave>${doOct}</display-octave></unpitched><instrument id="${p.id}-I${pitchVal}"/>`;
            } else {
              const sp = spellPitch(pitchVal, fifths);
              const altXml = sp.alter ? `<alter>${sp.alter}</alter>` : '';
              toneXml = `<pitch><step>${sp.step}</step>${altXml}<octave>${sp.octave}</octave></pitch>`;
            }
            const lyrXml = ni === 0 && lyr
              ? `<lyric number="1"><syllabic>${lyr.join ? 'begin' : 'single'}</syllabic><text>${escXml(lyr.text)}</text></lyric>`
              : '';
            lines.push(`      <note>${chordXml}${toneXml}<duration>${dur}</duration><voice>1</voice>${typeXml}${lyrXml}</note>`);
          }
          cursor += dur;
        }
        if (mEnd > cursor) {
          const tail = mEnd - cursor;
          lines.push(`      <note><rest/><duration>${tail}</duration><voice>1</voice>${durationXml(tail, tpb)}</note>`);
        }
      }

      if (p.pi === 0) {
        if (marks.toCoda) lines.push('      <direction><sound tocoda="tocoda"/></direction>');
        if (marks.fine) lines.push('      <direction><sound fine="yes"/></direction>');
        if (marks.jump) lines.push(`      <direction><sound ${marks.jump === 'segno' ? 'dalsegno="segno"' : 'dacapo="yes"'}/></direction>`);
        const isLast = mi === measures.length - 1;
        if (endEnding || marks.end || isLast) {
          lines.push('      <barline location="right">');
          if (endEnding) lines.push(`        <ending number="${escXml(endings.join(','))}" type="stop"/>`);
          if (marks.end) lines.push(`        <bar-style>light-heavy</bar-style><repeat direction="backward" times="${marks.end}"/>`);
          else if (isLast) lines.push('        <bar-style>light-heavy</bar-style>');
          lines.push('      </barline>');
        }
      }
      lines.push('    </measure>');
    }
    lines.push('  </part>');
  }
  lines.push('</score-partwise>');
  return lines.join('\n');
}

const slugify = (s) => String(s || '')
  .normalize('NFKC')
  .trim()
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 60);

/** Builds a safe Unicode/CJK-friendly filename ending in `.${ext}`. */
export function exportFilename(title, selectedParts, ext, preset) {
  const cleanExt = String(ext || 'svg').replace(/^\.+/, '').toLowerCase() || 'svg';
  const base = slugify(title) || 'sheet';
  const suffix = preset
    ? slugify(preset)
    : (selectedParts?.length === 1 ? slugify(selectedParts[0]?.label || selectedParts[0]?.name || '') : '');
  const stem = suffix ? `${base}-${suffix}` : base;
  return `${stem}.${cleanExt}`;
}
