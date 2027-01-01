// Live-synced Choir Sheet Music Renderer — Standard Staff Notation (SVG)

import { verseForPass } from './repeats.js';
import { scorePartName, t } from './i18n.js';
import { formatJianpuDuration, formatJianpuKey, pitchToJianpu } from './jianpu.js';
import { partColors } from './part-colors.js';
import { breakLines, fitPage, lastAt, layoutStrip, pageStart, pageTick, pageTop, playheadX, readingStops, slidePosition, SWIPE_DISTANCE, xInBar } from './score-strip.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const COMPACT_MAX_WIDTH = 560;
const COLLAPSED_PX = 44;
const HANDS_OFF_MS = 4000; // How long the score waits before it follows again after someone scrolled it
const STAFF_BOTTOM = { bass: 18 };

const KEY_INFO = {
  '-7': { major: 'C♭ major', minor: 'A♭ minor' },
  '-6': { major: 'G♭ major', minor: 'E♭ minor' },
  '-5': { major: 'D♭ major', minor: 'B♭ minor' },
  '-4': { major: 'A♭ major', minor: 'F minor' },
  '-3': { major: 'E♭ major', minor: 'C minor' },
  '-2': { major: 'B♭ major', minor: 'G minor' },
  '-1': { major: 'F major', minor: 'D minor' },
  '0': { major: 'C major', minor: 'A minor' },
  '1': { major: 'G major', minor: 'E minor' },
  '2': { major: 'D major', minor: 'B minor' },
  '3': { major: 'A major', minor: 'F♯ minor' },
  '4': { major: 'E major', minor: 'C♯ minor' },
  '5': { major: 'B major', minor: 'G♯ minor' },
  '6': { major: 'F♯ major', minor: 'D♯ minor' },
  '7': { major: 'C♯ major', minor: 'A♯ minor' },
};

const VOCAL_ROLES = new Set(['soprano', 'alto', 'tenor', 'bass']);

// Diatonic letter pitch classes: C=0, D=2, E=4, F=5, G=7, A=9, B=11
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];  // B E A D G C F

// Staff diatonic positions (oct * 7 + letterIdx; C4 = 28) for key signatures
const TREBLE_SHARP_POS = [38, 35, 39, 36, 33, 37, 34];
const TREBLE_FLAT_POS = [34, 37, 33, 36, 32, 35, 31];
const BASS_SHARP_POS = [24, 21, 25, 22, 19, 23, 20];
const BASS_FLAT_POS = [20, 23, 19, 22, 18, 21, 17];

function clampFifths(fifths) {
  return Math.max(-7, Math.min(7, Math.round(Number(fifths) || 0)));
}

function keyDisplayName(fifths, mode = 'major', lang = 'en') {
  const f = clampFifths(fifths);
  const info = KEY_INFO[String(f)] || KEY_INFO['0'];
  const raw = mode === 'minor' ? info.minor : info.major;
  return lang === 'zh'
    ? raw.replace(' major', ' 大调').replace(' minor', ' 小调')
    : raw;
}

let measureContext = null;
const lyricWidths = new Map();
function lyricWidth(text) {
  if (text.includes('\n')) return Math.max(...text.split('\n').map(lyricWidth));
  measureContext ||= document.createElement('canvas').getContext('2d');
  if (!lyricWidths.has(text)) {
    measureContext.font = '500 13px system-ui, sans-serif';
    lyricWidths.set(text, measureContext.measureText(text).width);
  }
  return lyricWidths.get(text);
}

/** The name that the score gives a part, shortened to fit beside the staff: { text, size, width }. */
function fitPartName(name, maxWidth) {
  measureContext ||= document.createElement('canvas').getContext('2d');
  const widthAt = (text, size) => {
    measureContext.font = `800 ${size}px system-ui, sans-serif`;
    return measureContext.measureText(text).width;
  };
  let size = 12;
  while (size > 9 && widthAt(name, size) > maxWidth) size--;
  let text = name;
  while (text.length > 1 && widthAt(text, size) > maxWidth) text = text.replace(/…$/, '').slice(0, -1).trimEnd() + '…';
  return { text, size, width: widthAt(text, size) };
}

function keyAlterMap(fifths) {
  const f = clampFifths(fifths);
  const map = [0, 0, 0, 0, 0, 0, 0];
  if (f > 0) for (let i = 0; i < f; i++) map[SHARP_ORDER[i]] = 1;
  else if (f < 0) for (let i = 0; i < -f; i++) map[FLAT_ORDER[i]] = -1;
  return map;
}

function spellPitchForStaff(pitch, fifths, keyAlters) {
  const pc = ((pitch % 12) + 12) % 12;
  const baseOct = Math.floor(pitch / 12) - 1;
  for (let l = 0; l < 7; l++) {
    const scalePc = (LETTER_PC[l] + keyAlters[l] + 12) % 12;
    if (scalePc === pc) {
      let oct = baseOct;
      if (l === 0 && keyAlters[l] === -1 && pc === 11) oct += 1;
      else if (l === 6 && keyAlters[l] === 1 && pc === 0) oct -= 1;
      return { letter: l, oct, alter: keyAlters[l], pos: oct * 7 + l };
    }
  }
  for (let l = 0; l < 7; l++) {
    if (LETTER_PC[l] === pc) return { letter: l, oct: baseOct, alter: 0, pos: baseOct * 7 + l };
  }
  const alt = fifths < 0 ? -1 : 1;
  for (let l = 0; l < 7; l++) {
    if ((LETTER_PC[l] + alt + 12) % 12 === pc) {
      return { letter: l, oct: baseOct, alter: alt, pos: baseOct * 7 + l };
    }
  }
  return { letter: 0, oct: baseOct, alter: 0, pos: baseOct * 7 };
}

function quantizeDuration(beats) {
  if (beats >= 3.75) return { beats: 4, type: 'whole', dots: 0, beams: 0 };
  if (beats >= 2.75) return { beats: 3, type: 'half', dots: 1, beams: 0 };
  if (beats >= 1.8) return { beats: 2, type: 'half', dots: 0, beams: 0 };
  if (beats >= 1.35) return { beats: 1.5, type: 'quarter', dots: 1, beams: 0 };
  if (beats >= 0.85) return { beats: 1, type: 'quarter', dots: 0, beams: 0 };
  if (beats >= 0.65) return { beats: 0.75, type: 'eighth', dots: 1, beams: 1 };
  if (beats >= 0.37) return { beats: 0.5, type: 'eighth', dots: 0, beams: 1 };
  return { beats: 0.25, type: '16th', dots: 0, beams: 2 };
}

function splitRestBeats(beats) {
  const out = [];
  let rem = Math.round(beats * 4) / 4;
  const units = [4, 3, 2, 1.5, 1, 0.5, 0.25];
  let guard = 0;
  while (rem >= 0.24 && guard++ < 8) {
    const u = units.find(v => v <= rem + 0.01) || 0.25;
    out.push(quantizeDuration(u));
    rem = Math.round((rem - u) * 4) / 4;
  }
  return out;
}

// Parts named only by gender ("Male", "男声") carry no SATB role; "female" must not match as male.
const MALE_PART_RE = /(^|[^a-z])(male|men|man|baritone)(?![a-z])|男/i;
const FEMALE_PART_RE = /(^|[^a-z])(female|women|woman|mezzo)(?![a-z])|女/i;

function pickClef(track) {
  if (track.role === 'bass') return 'bass';
  if (track.role === 'soprano' || track.role === 'alto') return 'treble';
  const pitches = (track.notes || []).map(n => n.basePitch ?? n.pitch).sort((a, b) => a - b);
  const median = pitches.length ? pitches[Math.floor(pitches.length / 2)] : 60;
  if (track.role === 'tenor') return median < 54 ? 'bass' : 'treble8vb';
  if (track.role !== 'piano') {
    const name = String(track.name || '');
    const male = MALE_PART_RE.test(name);
    const female = FEMALE_PART_RE.test(name);
    if (male && !female) return 'bass';
    if (female && !male) return 'treble';
  }
  return median < 57 ? 'bass' : 'treble';
}

const LYRIC_STEP = 19;

function drawWords(group, x, y, rows, live) {
  for (const { verse, text } of rows) {
    if (live) {
      const width = lyricWidth(text) + 8;
      group.appendChild(svgEl('rect', {
        x: x - width / 2, y: y + verse * LYRIC_STEP - 13,
        width, height: 17, rx: 4, class: 'staff-word-bg',
      }));
    }
    group.appendChild(svgEl('text', {
      x, y: y + verse * LYRIC_STEP, 'text-anchor': 'middle', class: 'staff-lyric',
      'data-verse': rows.length > 1 ? verse + 1 : null,
    }, text));
  }
}

// Only touch mounted bars when a pass changes or a new bar enters the viewport.
function markVerse(svg, pass) {
  for (const group of svg.querySelectorAll('g[data-note-id]')) {
    const words = group.querySelectorAll('[data-verse]');
    if (!words.length) continue;
    const current = verseForPass(Array.from(words, el => ({ verse: Number(el.dataset.verse) - 1 })), pass);
    for (const word of words) word.classList.toggle('current-verse', Number(word.dataset.verse) === current + 1);
  }
}

function buildMeasureEvents(measure, tpb, trackNotesInMeasure, trackLyricsInMeasure) {
  const mStart = measure.startTick;
  const mEnd = measure.endTick;
  const mDur = Math.max(tpb * 0.5, mEnd - mStart);
  const chordTol = Math.max(8, tpb / 16);
  const restTol = tpb * 0.22;

  if (!trackNotesInMeasure.length) {
    return [{
      kind: 'rest',
      wholeMeasure: true,
      startTick: mStart,
      durTicks: mDur,
      beatOffset: 0,
      rhythm: quantizeDuration(mDur / tpb),
    }];
  }

  const sorted = [...trackNotesInMeasure].sort((a, b) => a.startTick - b.startTick || b.pitch - a.pitch);
  const groups = [];
  for (const n of sorted) {
    const clampedStart = Math.max(mStart, Math.min(mEnd - 1, n.startTick));
    const prev = groups[groups.length - 1];
    if (prev && Math.abs(clampedStart - prev.startTick) <= chordTol) {
      prev.notes.push(n);
    } else {
      groups.push({ startTick: clampedStart, notes: [n] });
    }
  }

  const byTick = new Map();
  for (const l of trackLyricsInMeasure) {
    const text = String(l.text || '').trim();
    if (!text) continue;
    if (!byTick.has(l.tick)) byTick.set(l.tick, new Map());
    const rows = byTick.get(l.tick);
    if (!rows.has(l.verse ?? 0)) rows.set(l.verse ?? 0, text);
  }
  const starts = new Set(groups.map(g => g.startTick));
  const wordsAt = (g) => {
    const tick = byTick.has(g.startTick) ? g.startTick :
      [...byTick.keys()].find(t => Math.abs(t - g.startTick) <= tpb / 6 && !starts.has(t));
    const rows = byTick.get(tick) || new Map();
    byTick.delete(tick);
    const fallback = g.notes.find(n => n.lyric)?.lyric;
    if (!rows.size && fallback) rows.set(0, fallback);
    return Array.from(rows, ([verse, text]) => ({ verse, text }));
  };

  const events = [];
  let cursor = mStart;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (g.startTick - cursor >= restTol) {
      let rCursor = cursor;
      for (const r of splitRestBeats((g.startTick - cursor) / tpb)) {
        const dt = r.beats * tpb;
        events.push({
          kind: 'rest',
          wholeMeasure: false,
          startTick: rCursor,
          durTicks: dt,
          beatOffset: (rCursor - mStart) / tpb,
          rhythm: r,
        });
        rCursor += dt;
      }
    }

    const nextStart = i + 1 < groups.length ? groups[i + 1].startTick : mEnd;
    const rawDur = Math.max(...g.notes.map(n => n.durationTicks || (n.endTick - n.startTick) || tpb));
    const clampedDur = Math.max(tpb * 0.25, Math.min(rawDur, Math.max(tpb * 0.25, nextStart - g.startTick), mEnd - g.startTick));

    const words = wordsAt(g);
    events.push({
      kind: 'note',
      startTick: g.startTick,
      durTicks: clampedDur,
      beatOffset: (g.startTick - mStart) / tpb,
      notes: g.notes,
      words,
      lyric: words.map(w => w.text).join('\n'),
      rhythm: quantizeDuration(clampedDur / tpb),
    });
    cursor = Math.min(mEnd, g.startTick + Math.min(clampedDur, nextStart - g.startTick));
  }

  if (mEnd - cursor >= restTol) {
    let rCursor = cursor;
    for (const r of splitRestBeats((mEnd - cursor) / tpb)) {
      const dt = r.beats * tpb;
      events.push({
        kind: 'rest',
        wholeMeasure: false,
        startTick: rCursor,
        durTicks: dt,
        beatOffset: (rCursor - mStart) / tpb,
        rhythm: r,
      });
      rCursor += dt;
    }
  }

  return events;
}

function svgEl(tag, attrs = {}, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  }
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

// WebKit can remove a focused SVG note without firing focusout, leaving its piano key lit.
function blurPitchBeforeRemoval(root) {
  const note = document.activeElement;
  if (note?.classList.contains('score-pitch') && root?.contains(note)) note.blur();
}

function htmlEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function drawClef(parent, clef, x, staffTop) {
  const g = svgEl('g', { class: 'staff-clef' });
  if (clef === 'bass') {
    g.setAttribute('transform', `translate(${x}, ${staffTop})`);
    g.appendChild(svgEl('circle', { cx: 6, cy: 10, r: 3.4, class: 'staff-glyph-fill' }));
    g.appendChild(svgEl('path', {
      d: 'M 4 10 C 4 2, 16 1, 18 10 C 20 19, 12 28, 3 34',
      fill: 'none',
      class: 'staff-glyph-stroke',
      'stroke-width': 2.6,
      'stroke-linecap': 'round',
    }));
    g.appendChild(svgEl('circle', { cx: 23.5, cy: 5.5, r: 1.8, class: 'staff-glyph-fill' }));
    g.appendChild(svgEl('circle', { cx: 23.5, cy: 14.5, r: 1.8, class: 'staff-glyph-fill' }));
  } else {
    g.setAttribute('transform', `translate(${x + 2}, ${staffTop - 10})`);
    g.appendChild(svgEl('path', {
      d: 'M 11 54 C 7 56, 4 53, 5 49 C 6 46, 10 47, 10 50 C 10 52, 8 53, 7 52 '
        + 'M 10 53 L 13 6 C 13.5 1, 18 0, 18.5 6 C 19 14, 7 22, 4 32 '
        + 'C 1.5 40, 8 46, 15 44 C 21 42, 22 34, 17 31 C 12 28, 7 32, 9 37 C 10.5 40, 14 40, 15 38',
      fill: 'none',
      class: 'staff-glyph-stroke',
      'stroke-width': 2.2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }));
    if (clef === 'treble8vb') {
      g.appendChild(svgEl('text', {
        x: 11, y: 63, 'text-anchor': 'middle', class: 'staff-clef-8',
      }, '8'));
    }
  }
  parent.appendChild(g);
}

function drawRest(parent, ev, x, staffTop) {
  const g = svgEl('g', { class: 'staff-rest', transform: `translate(${x}, ${staffTop})` });
  if (ev.wholeMeasure || ev.rhythm.type === 'whole') {
    g.appendChild(svgEl('rect', { x: -6, y: 10, width: 12, height: 4.5, rx: 0.8, class: 'staff-rest-fill' }));
  } else if (ev.rhythm.type === 'half') {
    g.appendChild(svgEl('rect', { x: -6, y: 15.5, width: 12, height: 4.5, rx: 0.8, class: 'staff-rest-fill' }));
  } else if (ev.rhythm.type === 'quarter') {
    g.appendChild(svgEl('path', {
      d: 'M -2 8 L 3 15 L -3 21 L 3 27 C -1 27, -4 31, 0 34',
      fill: 'none',
      class: 'staff-rest-stroke',
      'stroke-width': 2.2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }));
  } else {
    g.appendChild(svgEl('circle', { cx: -2.5, cy: 14, r: 2.2, class: 'staff-rest-fill' }));
    g.appendChild(svgEl('path', {
      d: 'M -2 15 Q 2 17, 4 12 L -1 31',
      fill: 'none',
      class: 'staff-rest-stroke',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
    }));
    if (ev.rhythm.type === '16th') {
      g.appendChild(svgEl('circle', { cx: -4, cy: 21, r: 2.0, class: 'staff-rest-fill' }));
      g.appendChild(svgEl('path', {
        d: 'M -3.5 22 Q 0.5 24, 2.5 19',
        fill: 'none',
        class: 'staff-rest-stroke',
        'stroke-width': 1.7,
        'stroke-linecap': 'round',
      }));
    }
  }
  if (ev.rhythm.dots > 0 && !ev.wholeMeasure) {
    g.appendChild(svgEl('circle', { cx: 8, cy: 15, r: 1.6, class: 'staff-rest-fill' }));
  }
  parent.appendChild(g);
}

function drawAccidental(parent, acc, x, y, cls = 'staff-acc') {
  const sym = acc === '♯' ? '♯' : acc === '♭' ? '♭' : '♮';
  parent.appendChild(svgEl('text', {
    x, y: y + 4.5, 'text-anchor': 'middle', class: cls,
  }, sym));
}

function drawKey(parent, clef, fifths, x, staffTop, natural = false) {
  const positions = clef === 'bass'
    ? (fifths > 0 ? BASS_SHARP_POS : BASS_FLAT_POS)
    : (fifths > 0 ? TREBLE_SHARP_POS : TREBLE_FLAT_POS);
  const sign = natural ? '♮' : fifths > 0 ? '♯' : '♭';
  for (let k = 0; k < Math.abs(fifths); k++) {
    const y = staffTop + 40 - (positions[k] - (STAFF_BOTTOM[clef] ?? 30)) * 5;
    drawAccidental(parent, sign, x + k * 9.5 + 4, y, 'staff-key-acc');
  }
}

function drawStaffLines(parent, x1, x2, staffTop) {
  for (let line = 0; line < 5; line++) {
    const y = staffTop + line * 10;
    parent.appendChild(svgEl('line', { x1, y1: y, x2, y2: y, class: 'staff-line' }));
  }
}

/**
 * The score as one strip from left to right. A playhead crosses it, and it turns page by page. Only the bars near the
 * visible part are in the page; the names, clefs and key stay at the left edge.
 * A part that is shown alone leaves room below it, so its music continues there in more lines, as on paper.
 */
export class ScoreRenderer {
  constructor(containerEl, { onMeasureClick, onPartDisplay, onFocusRequest, onNoteClick } = {}) {
    this.container = containerEl;
    this.onMeasureClick = onMeasureClick || null;
    this.onNoteClick = onNoteClick;
    this.onPartDisplay = onPartDisplay;
    this.score = null;
    this.options = {
      trackFilter: 'active',
      activeTrackIndices: [],
      parts: null,
      hiddenParts: [],
      emptyMessage: '',
      showLyrics: true,
      zoom: 1,
      lang: 'en',
    };

    this._root = null;
    this._strip = null; // { scroller, inner, gutter, line, layout, tracks, rows, ... } of the score shown
    this._mounted = new Map(); // Bar index -> { svg, group, notes }
    this._noteEls = new Map();
    this._activeNoteIds = new Set();
    this._previewPitch = null;
    this._highlights = true;
    this._currentMeasure = null;
    this._tick = 0; // Playhead, as a moment on the page
    this._playing = false;
    this._handsOffUntil = 0;
    this._readingBar = null;

    const targetAt = (el) => ({
      measure: el?.closest?.('[data-measure]')?.dataset.measure,
      note: el?.closest?.('.score-pitch'),
    });
    this._onClick = (e) => {
      // The score moves while it plays, so a press can end on another note or bar than it began on.
      const { measure, note } = e.detail === 0 ? targetAt(e.target) : this._pressed ?? targetAt(e.target);
      const m = Number(measure);
      this._pressed = null;
      clearTimeout(this._tap?.timer);
      if (note) {
        this._tap = null;
        this._preview(note);
        return;
      }
      const seek = () => {
        if (!Number.isFinite(m) || !this.onMeasureClick) return;
        this._handsOffUntil = 0;
        this.onMeasureClick(m);
      };
      if (!onFocusRequest) return seek();
      // Wait for a second click or tap before seeking. A track button has its own action.
      if (e.target.closest('button')) { this._tap = null; return; }
      const { clientX: x, clientY: y } = e;
      if (this._tap && Math.hypot(x - this._tap.x, y - this._tap.y) < 24) {
        this._tap = null;
        onFocusRequest();
        return;
      }
      this._tap = { x, y, timer: setTimeout(() => { this._tap = null; seek(); }, 300) };
    };
    this._onPress = (e) => {
      this._swiped = false;
      this._pressed = targetAt(e.target);
    };
    // A swipe can end with a synthetic click. Catch it before focus mode or a part button acts.
    this._clickRoot = this.container?.closest?.('#view-score') || this.container;
    this._guardClick = (e) => {
      if (!this._swiped || !e.detail || !this.container.contains(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    this._clickRoot?.addEventListener('click', this._guardClick, true);
    this._onKey = (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const note = e.target.closest('.score-pitch') || (e.target === this.container && e.key === 'Enter'
        ? this.container.querySelector('.staff-measure.is-current ~ .staff-track .score-pitch') : null);
      if (!note) return;
      e.stopPropagation();
      e.preventDefault();
      if (!e.repeat) this._preview(note);
    };
    this.container?.addEventListener('keydown', this._onKey);
    this.container?.addEventListener('pointerdown', this._onPress);
    this.container?.addEventListener('click', this._onClick);

    this._resizeObserver = null;
    if (this.container && typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._fit());
      this._resizeObserver.observe(this.container);
    }
  }

  _pitchTarget(parent, note, x, y, chord, fifths) {
    if (!this.onNoteClick || this._strip?.lightPaper) return parent;
    const { letter, alter, oct } = spellPitchForStaff(note.pitch, fifths, keyAlterMap(fifths));
    const name = 'CDEFGAB'[letter] + ['♭', '', '♯'][alter + 1] + oct;
    const label = this.options.lang === 'zh' ? `用钢琴试听 ${name}` : `Play ${name} on piano`;
    const target = svgEl('g', {
      class: 'score-pitch', role: 'button', tabindex: -1, 'aria-label': label,
      'data-preview-id': note.id, 'data-pitch': note.pitch, 'data-note-name': name,
    });
    // Bars that scroll into view should match the selected piano key too.
    if (note.pitch === this._previewPitch) target.classList.add('is-key-match');
    target.appendChild(svgEl('title', {}, label));
    // A chord's rings overlap. Only its individual glyphs should receive taps.
    target.appendChild(svgEl('circle', {
      cx: x, cy: y, r: chord ? 8 : 11, class: 'pitch-ring', 'pointer-events': chord ? 'none' : 'all',
    }));
    parent.appendChild(target);
    return target;
  }

  _preview(target) {
    target.focus({ preventScroll: true });
    this.onNoteClick(Number(target.dataset.pitch));
  }

  setPreviewPitch(pitch) {
    if (pitch === this._previewPitch) return;
    this._previewPitch = pitch;
    for (const target of this.container.querySelectorAll('.score-pitch')) {
      target.classList.toggle('is-key-match', Number(target.getAttribute('data-pitch')) === pitch);
    }
  }

  previewNote(id) {
    for (const group of this._noteEls.get(id) || []) {
      for (const target of group.querySelectorAll('.score-pitch')) {
        if (target.dataset.previewId === id && target.getClientRects().length) {
          this._preview(target);
          return;
        }
      }
    }
    throw new Error('Choose a note ID from a displayed score measure.');
  }

  setScore(scoreData) {
    this._pressed = null;
    clearTimeout(this._tap?.timer);
    this._tap = null;
    // The same score comes again after a key change: stay where we are.
    if (this.score !== (scoreData || null)) {
      this._readingBar = null;
      this._activeNoteIds.clear();
      this._pass = 1;
      this._currentMeasure = null;
      this._tick = 0;
      this._handsOffUntil = 0;
      this.options.parts = null;
      this.options.hiddenParts = [];
    }
    this.score = scoreData || null;
    this._render();
  }

  setOptions(opts = {}) {
    const prev = this.options;
    const next = {
      trackFilter: opts.trackFilter !== undefined ? opts.trackFilter : prev.trackFilter,
      activeTrackIndices: opts.activeTrackIndices !== undefined ? opts.activeTrackIndices : prev.activeTrackIndices,
      parts: opts.parts !== undefined ? opts.parts : prev.parts,
      hiddenParts: opts.hiddenParts ?? prev.hiddenParts,
      emptyMessage: opts.emptyMessage !== undefined ? opts.emptyMessage : prev.emptyMessage,
      showLyrics: opts.showLyrics !== undefined ? Boolean(opts.showLyrics) : prev.showLyrics,
      zoom: opts.zoom !== undefined ? Number(opts.zoom) || 1 : prev.zoom,
      lang: opts.lang !== undefined ? (opts.lang === 'zh' ? 'zh' : 'en') : prev.lang,
    };

    const indicesSame =
      prev.activeTrackIndices.length === next.activeTrackIndices.length &&
      prev.activeTrackIndices.every((v, i) => Number(v) === Number(next.activeTrackIndices[i]));
    const needsRender =
      prev.trackFilter !== next.trackFilter ||
      prev.lang !== next.lang ||
      prev.emptyMessage !== next.emptyMessage ||
      JSON.stringify(prev.parts) !== JSON.stringify(next.parts) ||
      JSON.stringify(prev.hiddenParts) !== JSON.stringify(next.hiddenParts) ||
      !indicesSame;

    this.options = next;

    if (!this._root || needsRender) {
      this._render();
      return;
    }
    this._root.classList.toggle('hide-lyrics', !next.showLyrics);
    if (prev.zoom !== next.zoom) this._fit();
  }

  setHighlights(enabled) {
    this._highlights = enabled;
    for (const { group, number } of this._mounted.values()) {
      group.classList.toggle('is-current', enabled && number === this._currentMeasure);
    }
    for (const id of this._activeNoteIds) {
      this._noteEls.get(id)?.forEach((el) => el.classList.toggle('is-active', enabled));
    }
  }

  highlightState() {
    const note = this.container?.querySelector('.score-pitch:focus');
    const matches = this._previewPitch != null && this.container.clientWidth > 0
      ? this.container.querySelectorAll('.is-key-match') : [];
    const visible = this._highlights && this._strip && this.container.clientWidth > 0;
    const words = visible ? this._root.querySelectorAll('.is-active .staff-lyric:not([data-verse]), .is-active .staff-lyric.current-verse') : [];
    return {
      scoreHighlights: this._highlights,
      scoreStartMeasure: this._strip?.scale && this.container.clientWidth
        ? this.score.measures[this._firstBar()]?.number ?? null : null,
      previewPitch: this._previewPitch,
      matchingNoteIds: [...new Set(Array.from(matches, (el) => el.getAttribute('data-preview-id')))],
      focusedNote: note ? { id: note.dataset.previewId, pitch: Number(note.dataset.pitch), measure: Number(note.closest('[data-measure]').dataset.measure) } : null,
      highlightedMeasure: visible ? this._currentMeasure : null,
      highlightedNoteIds: visible ? [...this._activeNoteIds].filter(id => this._noteEls.has(id)) : [],
      highlightedLyrics: [...new Set(Array.from(words, (word) => word.textContent))],
    };
  }

  updatePlayhead({ tick, measure, activeNoteIds = [], playing = false } = {}) {
    const nextIds = new Set(activeNoteIds.map(String));
    if (this._highlights) {
      // Several notes can share a chord and its word. Keep them lit until the last note ends.
      let released = false;
      for (const id of this._activeNoteIds) if (!nextIds.has(id)) {
        this._noteEls.get(id)?.forEach((el) => el.classList.remove('is-active'));
        released = true;
      }
      for (const id of nextIds) if (released || !this._activeNoteIds.has(id)) {
        this._noteEls.get(id)?.forEach((el) => el.classList.add('is-active'));
      }
    }
    this._activeNoteIds = nextIds;

    const mNum = measure != null ? Number(measure) : null;
    if (mNum !== this._currentMeasure) {
      this._currentMeasure = mNum;
      for (const { group, number } of this._mounted.values()) group.classList.toggle('is-current', this._highlights && number === mNum);
    }

    if (!this.score?.measures?.length) return;
    const played = this.score.played?.measures;
    const pass = played?.length && tick != null ? played[lastAt(played, 'startTick', tick)]?.pass || 1 : 1;
    if (this._pass !== pass) {
      this._pass = pass;
      for (const { svg } of this._mounted.values()) markVerse(svg, pass);
    }
    const at = tick != null ? pageTick(this.score, tick) : this.score.measures.find((m) => m.number === mNum)?.startTick ?? 0;
    const moved = at !== this._tick;
    if (playing && !this._playing) this._handsOffUntil = 0;
    this._tick = at;
    this._playing = playing;
    if (!this._strip?.scale) return;
    this._drawPlayhead();
    if (playing ? performance.now() >= this._handsOffUntil : moved) this._turnPage();
  }

  destroy() {
    blurPitchBeforeRemoval(this.container);
    clearTimeout(this._tap?.timer);
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._clickRoot?.removeEventListener('click', this._guardClick, true);
    this.container?.removeEventListener('pointerdown', this._onPress);
    this.container?.removeEventListener('keydown', this._onKey);
    this.container?.removeEventListener('click', this._onClick);
    if (this.container) this.container.innerHTML = '';
    this._root = null;
    this._strip = null;
    this._mounted.clear();
    this._noteEls.clear();
    this._activeNoteIds.clear();
  }

  // ===== Scrolling =====
  _drawPlayhead() {
    const s = this._strip;
    if (s.lines) {
      const n = lastAt(s.lines, 'from', lastAt(s.layout.bars, 'startTick', this._tick));
      const line = s.lines[n], k = s.scale * line.shrink;
      s.lineNow = n;
      s.line.style.transform = `translate(${(s.gutterUnits + playheadX(line, this._tick)) * k}px, ${n * s.lineH}px)`;
      s.line.style.height = `${s.lineH * line.shrink - 30}px`;
      return;
    }
    s.playX = playheadX(s.layout, this._tick) * s.scale;
    s.line.style.transform = `translateX(${s.gutterW + s.playX}px)`;
  }

  /** Keep the playhead in view. The music does not move until the playhead comes near the end of the page. */
  _turnPage() {
    this._readingBar = null;
    const s = this._strip;
    if (s.lines) {
      const now = s.scroller.scrollTop / s.lineH;
      const top = pageTop(s.lineNow, now, s.rowsShown, s.lines.length);
      if (top !== now) s.scroller.scrollTop = top * s.lineH;
      this._mount();
      return;
    }
    const now = s.scroller.scrollLeft;
    const start = pageStart(s.layout, this._tick, s.playX / s.scale, now / s.scale, (s.viewW - s.gutterW) / s.scale);
    const left = Math.min(s.maxScroll, Math.round(start * s.scale));
    if (Math.abs(left - now) > 2) s.scroller.scrollLeft = left;
    this._mount();
  }

  _firstBar(offset) {
    const s = this._strip;
    const position = offset ?? s.scroller[s.axis];
    if (s.lines) {
      const line = Math.floor((position + 1) / s.lineH);
      return s.lines[Math.max(0, Math.min(s.lines.length - 1, line))].from;
    }
    return lastAt(s.layout.bars, 'x', (position + 1) / s.scale);
  }

  /** Move this page only. Browsing music must never seek the player or the room. */
  _slide(start, distance, animate = false) {
    const s = this._strip;
    this._handsOffUntil = performance.now() + HANDS_OFF_MS;
    const position = slidePosition(s.stops, start, distance);
    this._readingBar = this._firstBar(position);
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      s.scroller.scrollTo({ [s.lines ? 'top' : 'left']: position, behavior: 'smooth' });
    } else {
      s.scroller[s.axis] = position;
    }
    this._mount();
  }

  browseScore(direction) {
    const s = this._strip;
    if (!s?.scale || !this.container.clientWidth) throw new Error('Open a score to browse the music.');
    if (direction === 'playhead') {
      this._handsOffUntil = 0;
      this._turnPage();
    } else {
      this._slide(s.scroller[s.axis], direction === 'next' ? SWIPE_DISTANCE : -SWIPE_DISTANCE);
    }
  }

  /** Someone scrolls by hand: let them look around before the score follows again. */
  _bindHands(scroller) {
    const s = this._strip;
    const hold = () => { this._handsOffUntil = performance.now() + HANDS_OFF_MS; };
    scroller.addEventListener('scroll', () => this._mount(), { passive: true });
    scroller.addEventListener('touchmove', hold, { passive: true });
    let drag = null;
    scroller.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      if (e.target === scroller) { hold(); return; } // Native scrollbar
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, start: scroller[s.axis], sliding: false };
    });
    scroller.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      if (!drag.sliding && e.pointerType === 'mouse' && !e.buttons) { drag = null; return; }
      const dx = drag.x - e.clientX;
      if (!drag.sliding) {
        const dy = Math.abs(drag.y - e.clientY);
        if (Math.max(Math.abs(dx), dy) < 8) return;
        if (dy >= Math.abs(dx)) { drag = null; return; }
        scroller.setPointerCapture(e.pointerId);
        clearTimeout(this._tap?.timer);
        this._pressed?.note?.blur();
        this._tap = this._pressed = null;
        this._swiped = drag.sliding = true;
        scroller.classList.add('is-sliding');
      }
      hold();
      scroller[s.axis] = drag.start + dx;
    });
    const finish = (e) => {
      if (drag?.id !== e.pointerId) return;
      const { start, x, sliding } = drag;
      drag = null;
      if (!sliding) return;
      scroller.classList.remove('is-sliding');
      this._slide(start, e.type === 'pointerup' ? x - e.clientX : 0, true);
    };
    scroller.addEventListener('pointerup', finish);
    scroller.addEventListener('pointercancel', finish);
    scroller.addEventListener('wheel', (e) => {
      if (e.ctrlKey) return;
      if (this._strip?.lines) { hold(); return; }
      const tall = this.container.scrollHeight > this.container.clientHeight + 1;
      if (!e.deltaX && !e.shiftKey && !tall) {
        // A plain mouse wheel moves along the score when there is nothing below to scroll to.
        e.preventDefault();
        scroller.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
      } else if (!e.deltaX && !e.shiftKey) return;
      hold();
    }, { passive: false });
    this.container.onkeydown = (e) => {
      if (s !== this._strip) return;
      const previous = e.key === 'ArrowLeft' || (s.lines && e.key === 'ArrowUp');
      if (!previous && e.key !== 'ArrowRight' && !(s.lines && e.key === 'ArrowDown')) return;
      e.preventDefault();
      e.stopPropagation();
      this.browseScore(previous ? 'previous' : 'next');
    };
  }

  _selectVisibleTracks() {
    const scoreTracks = this.score?.tracks || [];
    // `parts` says which parts to show, in what order, and what somebody changed about them.
    // Jianpu copies are display-only and borrow notes/lyrics from `copyOf`.
    const allTracks = (this.options.parts?.map((part) => {
      const src = part.jianpu && part.copyOf != null ? scoreTracks[part.copyOf] : scoreTracks[part.index];
      return src ? { ...src, ...part } : null;
    }) || scoreTracks)
      .filter(t => t?.notes && t.notes.length > 0);
    if (!allTracks.length) return [];

    const { trackFilter, activeTrackIndices } = this.options;
    if (typeof trackFilter === 'number' || (typeof trackFilter === 'string' && /^\d+$/.test(trackFilter))) {
      const idx = Number(trackFilter);
      const match = allTracks.find(t => Number(t.index) === idx) || allTracks[idx];
      return match ? [match] : allTracks.slice(0, 1);
    }
    if (trackFilter === 'all') return allTracks;

    let pool = allTracks;
    if (Array.isArray(activeTrackIndices) && activeTrackIndices.length > 0) {
      const activeSet = new Set(activeTrackIndices.map(Number));
      const matched = allTracks.filter(t => activeSet.has(Number(t.index)));
      if (matched.length > 0) pool = matched;
    }
    if (pool.length === 1) return pool;
    const vocals = pool.filter(t => VOCAL_ROLES.has(t.role));
    return vocals.length > 0 ? vocals : pool;
  }

  _indexTrackByMeasure(tracks, measures) {
    const byTrack = new Map();
    for (const track of tracks) {
      const noteMap = new Map();
      const lyricMap = new Map();
      for (const m of measures) {
        noteMap.set(m.number, []);
        lyricMap.set(m.number, []);
      }

      const findMeasureNum = (tick, declared) => {
        if (declared != null && noteMap.has(declared)) return declared;
        for (let i = 0; i < measures.length; i++) {
          const m = measures[i];
          if (tick >= m.startTick && (tick < m.endTick || i === measures.length - 1)) return m.number;
        }
        return measures[0]?.number;
      };

      for (const n of track.notes || []) {
        const mn = findMeasureNum(n.startTick, n.measure);
        noteMap.get(mn)?.push(n);
      }
      for (const l of track.lyrics || []) {
        const mn = findMeasureNum(l.tick, l.measure);
        lyricMap.get(mn)?.push(l);
      }
      byTrack.set(track.index, { noteMap, lyricMap, clef: pickClef(track) });
    }
    return byTrack;
  }

  _sizeRows(tracks, measures, events, indexed, layout, defaultFifths, { from = 0, to = measures.length, compact = false } = {}) {
    let y = compact ? 2 : 8;
    const rows = tracks.map((track, ti) => {
      const color = this._partColor(track);
      if (track.jianpu) {
        const bounds = { top: -14, bottom: 6, lyrics: false };
        for (let i = from; i < to; i++) this._renderJianpuMeasureEvents(null, null, events[i][ti], measures[i], layout.bars[i], defaultFifths, bounds);
        const barTop = Math.min(compact ? -14 : -18, bounds.top - (compact ? 2 : 4));
        const barBottom = Math.max(compact ? 6 : 10, bounds.bottom + (compact ? 2 : 4));
        const lyricY = barBottom + (compact ? 12 : 15);
        const staffTop = compact
          ? y + Math.max(18, 2 - barTop) + (ti === 0 ? 12 : 0)
          : y + Math.max(24, 6 - barTop + (ti === 0 ? 14 : 0)); // The first row also clears the bar numbers
        y = staffTop + (bounds.lyrics ? lyricY + (bounds.lyrics - 1) * LYRIC_STEP + (compact ? 4 : 10) : barBottom + (compact ? 4 : 10));
        return {
          endY: y,
          staffTop,
          lyricY,
          barTop,
          barBottom,
          lineTop: staffTop + barTop,
          lineBottom: staffTop + barBottom,
          pillY: staffTop - 18,
          jianpu: true,
          color,
        };
      }
      const { clef } = indexed.get(track.index);
      const bounds = { top: 0, bottom: 40, lyrics: false };
      for (let i = from; i < to; i++) this._renderStaffMeasureEvents(null, null, events[i][ti], measures[i], layout.bars[i], clef, defaultFifths, bounds);
      const lyricY = Math.max(compact ? 54 : 66, bounds.bottom + (compact ? 14 : 17));
      const clefTop = clef === 'bass' ? 2 : 10;
      const clefBottom = clef === 'treble8vb' ? 54 : clef === 'bass' ? 40 : 46;
      const staffTop = compact
        ? y + Math.max(clefTop, 2 - bounds.top) + (ti === 0 ? (clef === 'bass' ? 20 : 12) : 0)
        : y + Math.max(32, 6 - bounds.top + (ti === 0 ? 14 : 0)); // The first row also clears the bar numbers
      y = staffTop + (bounds.lyrics ? lyricY + (bounds.lyrics - 1) * LYRIC_STEP + (compact ? 4 : 10) : Math.max(compact ? clefBottom + 4 : 52, bounds.bottom + (compact ? 4 : 8)));
      return {
        endY: y,
        staffTop,
        lyricY,
        lineTop: staffTop,
        lineBottom: staffTop + 40,
        pillY: staffTop + 8,
        clef,
        jianpu: false,
        color,
      };
    });
    return { rows, height: y + (compact ? 2 : 6) };
  }

  _buildStrip(tracks, showLyrics = true, compact = false) {
    const score = this.score;
    const measures = score.measures;
    const tpb = score.tpb || 480;
    const defaultFifths = clampFifths(score.keySignatures?.[0]?.fifths ?? 0);
    const defaultMode = score.keySignatures?.[0]?.mode ?? 'major';
    const indexed = this._indexTrackByMeasure(tracks, measures);
    const keys = measures.map((m) => clampFifths(m.fifths ?? defaultFifths));
    const modes = measures.map((m) => m.mode ?? defaultMode);
    const hasJianpu = tracks.some(t => t.jianpu);
    const hasStaff = tracks.some(t => !t.jianpu);
    const events = measures.map((m) => tracks.map((track) => {
      const { noteMap, lyricMap } = indexed.get(track.index);
      const barLyrics = showLyrics ? (lyricMap.get(m.number) || []) : [];
      const barNotes = showLyrics ? (noteMap.get(m.number) || []) : (noteMap.get(m.number) || []).map((n) => (n.lyric ? { ...n, lyric: null } : n));
      return buildMeasureEvents(m, tpb, barNotes, barLyrics);
    }));
    const layout = layoutStrip(measures.map((m, i) => {
      const prev = measures[i - 1];
      const keyChanged = prev && (keys[i] !== keys[i - 1] || (hasJianpu && modes[i] !== modes[i - 1]));
      const keyW = keyChanged
        ? Math.max(
          hasStaff ? Math.abs(keys[i] || keys[i - 1]) * 9.5 + 10 : 0,
          hasJianpu ? formatJianpuKey(keys[i], modes[i]).length * 6.8 + 16 : 0,
        )
        : 0;
      const timeW = !prev || prev.num !== m.num || prev.den !== m.den ? 26 : 0;
      return { startTick: m.startTick, endTick: m.endTick, lead: keyW + timeW, rows: events[i] };
    }), tpb, lyricWidth);

    const { rows, height } = this._sizeRows(tracks, measures, events, indexed, layout, defaultFifths, { compact });
    return { layout, tracks, rows, events, keys, modes, hasStaff, hasJianpu, defaultFifths, height, indexed };
  }

  _layoutGutter(compact) {
    const s = this._strip;
    if (this.onPartDisplay) {
      const names = s.controls.map(({ track }) => scorePartName(track, this.options.lang));
      const width = Math.max(...names.map((name) => lyricWidth(name) * 1.15 + 48));
      s.pillW = Math.max(96, Math.min(compact ? 110 : 172, Math.ceil(width))) / s.scale;
      s.staffX = s.pillW + 16;
    } else {
      s.labels = s.tracks.length > 1
        ? s.tracks.map((track) => fitPartName(scorePartName(track, this.options.lang), s.lightPaper ? 116 : compact ? 44 : 92)) : [];
      s.pillW = Math.max(22, ...s.labels.map((label) => Math.ceil(label.width) + 10));
      s.staffX = s.labels.length ? s.pillW + 16 : 10;
    }
    const staffGutter = s.hasStaff ? 36 + Math.max(...s.keys.map(Math.abs)) * 9.5 + 6 : 0;
    const jianpuGutter = s.hasJianpu
      ? Math.max(40, ...s.keys.map((k, i) => formatJianpuKey(k, s.modes[i]).length * 6.8 + 14))
      : 0;
    s.gutterUnits = s.staffX + Math.max(staffGutter, jianpuGutter);
  }

  // Keep collapsed parts out of the musical events, but reserve their original
  // positions in each system. Always start from the unscaled score on resize.
  _placeParts() {
    const s = this._strip;
    const step = COLLAPSED_PX / s.scale;
    const slots = s.tracks.map((track, i) => ({ track, row: s.musicRows[i] }));
    for (const track of this.options.hiddenParts) slots.splice(track.position ?? slots.length, 0, { track });
    let offset = 0, end = 4;
    s.rows = [];
    s.controls = slots.map(({ track, row }) => {
      if (!row) {
        const y = end + offset + step / 2;
        offset += step;
        return { track, y, hidden: true };
      }
      end = row.endY;
      s.rows.push({
        ...row, staffTop: row.staffTop + offset,
        lineTop: row.lineTop + offset, lineBottom: row.lineBottom + offset,
      });
      return { track, y: row.pillY + 12 + offset, hidden: false };
    });
    s.height = s.musicHeight + offset;
    s.leading = s.rows[0].staffTop - s.musicRows[0].staffTop;
  }

  _partButton(track, hidden) {
    const index = track.displayIndex ?? track.index;
    const name = scorePartName(track, this.options.lang);
    const action = t(hidden ? 'partShowInScore' : 'partHideInScore', this.options.lang);
    const button = htmlEl('button', 'score-part-toggle');
    button.type = 'button';
    button.dataset.partIndex = index;
    button.title = `${action}: ${name}`;
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(!hidden));
    button.style.setProperty('--part-color', this._partColor(track));
    button.append(htmlEl('span', '', name), htmlEl('b', '', hidden ? '+' : '−'));
    button.onclick = () => this.onPartDisplay(index, !hidden);
    return button;
  }

  _render() {
    if (!this.container) return;
    blurPitchBeforeRemoval(this.container);
    const focusedPart = this.container.querySelector('.score-part-toggle:focus')?.dataset.partIndex;
    this.container.innerHTML = '';
    this._mounted.clear();
    this._noteEls.clear();
    this._strip = null;

    const score = this.score;
    const measures = score?.measures || [];
    const tracks = this._selectVisibleTracks();
    const isZh = this.options.lang === 'zh';

    const root = htmlEl('div', `score-root mode-staff lang-${this.options.lang}`);
    if (tracks.length === 1) root.classList.add('is-single-part');
    if (!this.options.showLyrics) root.classList.add('hide-lyrics');
    this._root = root;
    this.container.appendChild(root);

    if (this.onPartDisplay && !tracks.length && this.options.hiddenParts.length) {
      const controls = htmlEl('div', 'score-part-controls');
      for (const part of this.options.hiddenParts) controls.append(this._partButton(part, true));
      root.append(controls);
    }

    if (!score || !measures.length || !tracks.length) {
      const allHidden = score && measures.length && Array.isArray(this.options.parts) && this.options.parts.length === 0;
      const emptyMsg = (allHidden && this.options.emptyMessage)
        || (isZh
          ? '请加载合唱乐谱，或试听示例合唱曲以查看五线谱。'
          : 'Load a choir score or try the Demo Choir Piece to view live staff notation.');
      root.appendChild(htmlEl('div', 'score-empty', emptyMsg));
    } else {
      this._strip = this._buildStrip(tracks, true);
      this._strip.musicRows = this._strip.rows;
      this._strip.musicHeight = this._strip.height;
      root.appendChild(this._renderHeader(score, measures, tracks));
      this._fit();
    }
    if (focusedPart) root.querySelector(`[data-part-index="${focusedPart}"]`)?.focus();
  }

  _renderHeader(score, measures, tracks) {
    const lang = this.options.lang;
    const header = htmlEl('header', 'score-header');
    const m0 = measures[0] || {};
    const ks0 = score.keySignatures?.[0];
    const ts0 = score.timeSignatures?.[0];
    const tm0 = score.tempos?.[0];

    const keyName = keyDisplayName(m0.fifths ?? ks0?.fifths ?? 0, m0.mode ?? ks0?.mode ?? 'major', lang);
    const num = m0.num ?? ts0?.num ?? 4;
    const den = m0.den ?? ts0?.den ?? 4;
    const bpm = Math.round(m0.bpm ?? tm0?.bpm ?? 90);

    const meta = htmlEl('div', 'score-meta');
    if (score.title) meta.appendChild(htmlEl('span', 'score-title', score.title));

    const badges = htmlEl('div', 'score-meta-badges');
    const keyBadge = htmlEl('span', 'score-badge score-badge-key');
    keyBadge.appendChild(htmlEl('strong', '', keyName));
    badges.appendChild(keyBadge);
    badges.appendChild(htmlEl('span', 'score-badge score-badge-time', `${num}/${den}`));
    badges.appendChild(htmlEl('span', 'score-badge score-badge-tempo', `♩ = ${bpm}`));
    meta.appendChild(badges);
    header.appendChild(meta);

    const parts = htmlEl('div', 'score-parts-legend');
    for (const t of tracks) {
      const chip = htmlEl('span', 'score-part-chip');
      chip.style.setProperty('--part-color', this._partColor(t));
      chip.appendChild(htmlEl('span', 'score-part-dot'));
      chip.appendChild(htmlEl('span', 'score-part-name', scorePartName(t, lang)));
      parts.appendChild(chip);
    }
    header.appendChild(parts);
    return header;
  }

  _partColor(track) {
    return track.color || partColors(this.score.tracks)[track.jianpu && track.copyOf != null ? track.copyOf : track.index];
  }

  /** Choose the size for the space there is, and build the strip at that size. */
  _fit() {
    const s = this._strip;
    const box = this.container;
    if (!s || !box.clientWidth || !box.clientHeight) return;
    const css = getComputedStyle(box);
    const viewW = Math.floor(box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)) - 2;
    const header = this._root.querySelector('.score-header');
    const viewH = box.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom) - header.offsetHeight - 30;
    const fixedHeight = this.options.hiddenParts.length * COLLAPSED_PX;
    const { scale, rowsShown } = fitPage({ viewW, viewH, height: s.musicHeight, zoom: this.options.zoom, fixedHeight });
    // A few pixels more or less, such as a lyric in another script, must not resize the music while someone reads it.
    const sameRoom = s.viewW === viewW && s.zoom === this.options.zoom && Math.abs(s.viewH - viewH) <= 12;
    if (sameRoom || (s.viewW === viewW && s.scale === scale && s.rowsFit === rowsShown)) return;

    const isZh = this.options.lang === 'zh';
    const compact = viewW < COMPACT_MAX_WIDTH;
    s.scale = scale;
    s.viewW = viewW;
    s.viewH = viewH;
    s.zoom = this.options.zoom;
    blurPitchBeforeRemoval(s.scroller);
    s.scroller?.remove();
    this._mounted.clear();
    this._noteEls.clear();

    if (this.onPartDisplay) this._placeParts();
    this._layoutGutter(compact);
    s.gutterW = Math.round(s.gutterUnits * scale);
    const width = s.gutterW + Math.ceil(s.layout.width * scale) + 16;
    const height = Math.ceil(s.height * scale);
    s.maxScroll = Math.max(0, width - viewW);
    s.gutterKey = null;
    s.shown = new Map(); // The lines in the page: line number -> its clef and key
    s.lineH = height;
    s.rowsFit = rowsShown;
    s.lines = rowsShown > 1 ? breakLines(s.layout, viewW / scale - s.gutterUnits - 2) : null;
    s.rowsShown = Math.min(rowsShown, s.lines?.length ?? 1);
    s.axis = s.lines ? 'scrollTop' : 'scrollLeft';
    s.stops = s.lines
      ? Array.from({ length: s.lines.length - s.rowsShown + 1 }, (_, i) => i * height)
      : readingStops(s.layout.bars, scale, Math.max(1, viewW - s.gutterW), s.maxScroll);

    const jianpuOnly = s.hasJianpu && !s.hasStaff;
    s.scroller = htmlEl('div', 'score-strip');
    s.scroller.setAttribute('role', 'group');
    s.scroller.setAttribute('aria-label', s.lines
      ? (jianpuOnly ? (isZh ? '简谱，分行显示' : 'Jianpu notation, in lines') : (isZh ? '五线谱，分行显示' : 'Staff notation, in lines'))
      : (jianpuOnly ? (isZh ? '简谱，从左到右' : 'Jianpu notation, from left to right') : (isZh ? '五线谱，从左到右' : 'Staff notation, from left to right')));
    s.inner = htmlEl('div', 'score-strip-inner');
    s.inner.style.width = `${width}px`;
    s.inner.style.height = `${height}px`;
    if (!s.lines) s.gutter = this._makeGutter(scale);
    s.line = htmlEl('div', 'score-playhead');
    if (s.lines) {
      s.scroller.classList.add('has-lines');
      s.scroller.style.height = `${s.rowsShown * s.lineH + 2}px`; // With its border
      s.inner.style.width = '100%';
      s.inner.style.height = `${s.lines.length * s.lineH}px`;
    }
    s.inner.append(...(s.lines ? [s.line] : [s.gutter, s.line]));
    s.scroller.append(s.inner);
    this._root.append(s.scroller);
    this._bindHands(s.scroller);

    this._drawPlayhead();
    if (this._readingBar == null) this._turnPage();
    else {
      // Keep the same passage through a rotation, zoom or focus-mode change.
      s.scroller[s.axis] = s.lines
        ? lastAt(s.lines, 'from', this._readingBar) * height
        : Math.round(s.layout.bars[this._readingBar].x * scale);
      this._mount();
    }
  }

  /** Put the bars near the visible part into the page, and take the others out. */
  _mount() {
    const s = this._strip;
    if (!s?.scale) return;
    if (s.lines) { this._mountLines(); return; }
    const left = s.scroller.scrollLeft / s.scale, view = s.viewW / s.scale;
    const { bars } = s.layout;
    const from = lastAt(bars, 'x', left - view / 2), to = lastAt(bars, 'x', left + view * 1.5);
    const first = lastAt(bars, 'x', left);
    const keyTag = `${s.keys[first]}:${s.modes[first]}`;
    if (keyTag !== s.gutterKey) this._drawGutter(s.keys[first], s.modes[first]);
    if (s.from === from && s.to === to && this._mounted.size) return;
    s.from = from;
    s.to = to;
    for (const i of [...this._mounted.keys()]) if (i < from || i > to) this._unmountBar(i);
    for (let i = from; i <= to; i++) if (!this._mounted.has(i)) this._mountBar(i);
  }

  /** The same for lines: those on the page and the ones just above and below it. */
  _mountLines() {
    const s = this._strip;
    const top = s.scroller.scrollTop / s.lineH;
    const from = Math.max(0, Math.floor(top) - 1), to = Math.min(s.lines.length - 1, Math.ceil(top + s.rowsShown));
    for (const [n, gutter] of s.shown) {
      if (n >= from && n <= to) continue;
      gutter.remove();
      s.shown.delete(n);
      const { from: first, bars } = s.lines[n];
      bars.forEach((_, j) => this._unmountBar(first + j));
    }
    for (let n = from; n <= to; n++) {
      if (s.shown.has(n)) continue;
      const line = s.lines[n], k = s.scale * line.shrink;
      const gutter = this._makeGutter(k);
      gutter.insertBefore(this._gutterSvg(s.keys[line.from], s.modes[line.from], k), gutter.firstChild);
      gutter.style.top = `${n * s.lineH}px`;
      gutter.style.left = '0';
      s.inner.insertBefore(gutter, s.line);
      s.shown.set(n, gutter);
      line.bars.forEach((bar, j) => this._mountBar(line.from + j, { bar, scale: k, x: Math.round(s.gutterUnits * k), y: n * s.lineH, startsLine: j === 0 }));
    }
  }

  _unmountBar(i) {
    const bar = this._mounted.get(i);
    if (!bar) return;
    blurPitchBeforeRemoval(bar.svg);
    bar.svg.remove();
    for (const [id, el] of bar.notes) {
      const set = this._noteEls.get(id);
      if (set) {
        set.delete(el);
        if (!set.size) this._noteEls.delete(id);
      }
    }
    this._mounted.delete(i);
  }

  _mountBar(i, { bar = this._strip.layout.bars[i], scale = this._strip.scale, x = this._strip.gutterW, y = 0, startsLine = false } = {}) {
    const s = this._strip;
    // Whole pixels, so that the staff lines of two bars meet without a seam.
    const left = Math.round(bar.x * scale), right = Math.round((bar.x + bar.width) * scale);
    const { svg, group, notes } = this._renderBar(i, (right - left) / scale, bar, startsLine);
    svg.setAttribute('width', right - left);
    svg.setAttribute('height', s.height * scale);
    svg.style.left = `${x + left}px`;
    svg.style.top = `${y}px`;
    const { number } = this.score.measures[i];
    group.classList.toggle('is-current', this._highlights && number === this._currentMeasure);
    for (const [id, el] of notes) {
      let set = this._noteEls.get(id);
      if (!set) this._noteEls.set(id, (set = new Set()));
      set.add(el);
      if (this._highlights && this._activeNoteIds.has(id)) el.classList.add('is-active');
    }
    markVerse(svg, this._pass || 1);
    this._mounted.set(i, { svg, group, notes, number });
    s.inner.insertBefore(svg, s.lines ? s.line : s.gutter);
  }

  _renderBar(i, width, bar, startsLine) {
    const s = this._strip;
    const { measures } = this.score;
    const m = measures[i], prev = measures[i - 1];
    const isLast = i === measures.length - 1;
    const notes = [];
    const svg = svgEl('svg', { class: 'staff-svg', viewBox: `0 0 ${width} ${s.height}`, preserveAspectRatio: 'none' });

    const title = this.options.lang === 'zh' ? `跳转到第 ${m.number} 小节` : `Jump to measure ${m.number}`;
    const group = svgEl('g', { class: 'staff-measure', 'data-measure': m.number, 'aria-label': title });
    if (s.leading) group.setAttribute('transform', `translate(0 ${s.leading})`);
    group.appendChild(svgEl('title', {}, title));
    group.appendChild(svgEl('rect', { x: 1, y: 4, width: width - 2, height: s.height - (s.leading || 0) - 10, rx: 6, class: 'staff-measure-bg' }));
    group.appendChild(svgEl('text', { x: 6, y: 20, class: 'staff-bar-num' }, String(m.number)));
    const { endings, segno, coda, toCoda, fine, jump } = m.marks || {};
    const newEnding = endings && String(endings) !== String(prev?.marks?.endings);
    const sign = (text, x, anchor) => text && group.appendChild(svgEl('text', { x, y: 20, 'text-anchor': anchor, class: 'staff-bar-num' }, text));
    sign([newEnding && `[${endings.join(', ')}.`, segno && '𝄋', coda && '𝄌'].filter(Boolean).join('  '), 40, 'start');
    sign([toCoda && 'To Coda', fine && 'Fine', jump && (jump === 'segno' ? 'D.S.' : 'D.C.')].filter(Boolean).join('  '), width - 8, 'end');
    svg.appendChild(group);

    s.rows.forEach((row, ti) => {
      const { staffTop, lyricY, clef, color, jianpu, barTop, barBottom } = row;
      const trackG = svgEl('g', { class: jianpu ? 'staff-track jianpu-track' : 'staff-track', transform: `translate(0, ${staffTop})` });
      if (!s.lightPaper) trackG.style.setProperty('--part-color', color);

      if (jianpu) {
        let x = 6;
        if (prev && (s.keys[i] !== s.keys[i - 1] || s.modes[i] !== s.modes[i - 1])) {
          const keyText = formatJianpuKey(s.keys[i], s.modes[i]);
          if (!startsLine) {
            trackG.appendChild(svgEl('text', { x, y: -1, class: 'jianpu-key' }, keyText));
          }
          x += keyText.length * 6.8 + 10;
        }
        if (!prev || prev.num !== m.num || prev.den !== m.den) {
          trackG.appendChild(svgEl('text', { x: x + 6, y: -7, 'text-anchor': 'middle', class: 'jianpu-timesig' }, String(m.num ?? 4)));
          trackG.appendChild(svgEl('text', { x: x + 6, y: 5, 'text-anchor': 'middle', class: 'jianpu-timesig' }, String(m.den ?? 4)));
        }

        const barline = (at, cls) => trackG.appendChild(svgEl('line', { x1: at, y1: barTop, x2: at, y2: barBottom, class: cls }));
        const midY = (barTop + barBottom) / 2;
        const dots = (at) => [midY - 5, midY + 5].forEach((cy) => trackG.appendChild(svgEl('circle', { cx: at, cy, r: 2, class: 'staff-repeat-dot' })));
        if (m.marks?.start) {
          barline(1, 'staff-barline-final');
          dots(7);
        }
        if (m.marks?.end) dots(width - (isLast ? 10 : 7));
        if (isLast) {
          barline(width - 6, 'staff-barline');
          barline(width - 1.7, 'staff-barline-final');
        } else barline(width - 0.6, 'staff-barline');

        const notesG = svgEl('g', { class: 'jianpu-notes' });
        this._renderJianpuMeasureEvents(notesG, notes, s.events[i][ti], m, bar, s.defaultFifths, { top: 0, bottom: 0, lyricY });
        trackG.appendChild(notesG);
        svg.appendChild(trackG);
        return;
      }

      drawStaffLines(trackG, 0, width, 0);

      let x = 8;
      if (prev && s.keys[i] !== s.keys[i - 1]) {
        const gone = s.keys[i] === 0;
        // The key stands beside the clef already where a line begins.
        if (!startsLine || gone) drawKey(trackG, clef, gone ? s.keys[i - 1] : s.keys[i], x, 0, gone);
        x += Math.abs(s.keys[i] || s.keys[i - 1]) * 9.5 + 10;
      }
      if (!prev || prev.num !== m.num || prev.den !== m.den) {
        for (const [n, y] of [[m.num ?? 4, 17], [m.den ?? 4, 37]]) {
          trackG.appendChild(svgEl('text', { x: x + 8, y, 'text-anchor': 'middle', class: 'staff-timesig' }, String(n)));
        }
      }

      const barline = (at, cls) => trackG.appendChild(svgEl('line', { x1: at, y1: 0, x2: at, y2: 40, class: cls }));
      const dots = (at) => [15, 25].forEach((cy) => trackG.appendChild(svgEl('circle', { cx: at, cy, r: 2, class: 'staff-repeat-dot' })));
      if (m.marks?.start) {
        barline(1, 'staff-barline-final');
        dots(7);
      }
      if (m.marks?.end) dots(width - (isLast ? 10 : 7));
      if (isLast) {
        barline(width - 6, 'staff-barline');
        barline(width - 1.7, 'staff-barline-final');
      } else barline(width - 0.6, 'staff-barline');

      const notesG = svgEl('g', { class: 'staff-notes' });
      this._renderStaffMeasureEvents(notesG, notes, s.events[i][ti], m, bar, clef, s.defaultFifths, { top: 0, bottom: 0, lyricY });
      trackG.appendChild(notesG);
      svg.appendChild(trackG);
    });
    return { svg, group, notes };
  }

  _makeGutter(scale) {
    const s = this._strip;
    const gutter = htmlEl('div', 'score-gutter');
    gutter.style.width = `${Math.round(s.gutterUnits * scale)}px`;
    if (this.onPartDisplay) s.controls.forEach(({ track, y, hidden }) => {
      const button = this._partButton(track, hidden);
      Object.assign(button.style, {
        left: `${4 * scale}px`, top: `${y * scale}px`,
        width: `${s.pillW * scale}px`,
      });
      if (hidden) button.style.setProperty('--rule-width', `${Math.max(0, s.viewW - (s.pillW + 4) * scale - 24)}px`);
      gutter.append(button);
    });
    return gutter;
  }

  /** The left edge that stays: part names, clefs and the key at this place of the score. */
  _drawGutter(fifths, mode) {
    this._strip.gutterKey = `${fifths}:${mode}`;
    const gutter = this._strip.gutter;
    gutter.querySelector('svg')?.remove();
    gutter.insertBefore(this._gutterSvg(fifths, mode), gutter.firstChild);
  }

  _gutterSvg(fifths, mode, scale = this._strip.scale) {
    const s = this._strip;
    const width = Math.round(s.gutterUnits * scale);
    const svg = svgEl('svg', { class: 'staff-svg', viewBox: `0 0 ${width / scale} ${s.height}`, width, height: s.height * scale });
    if (s.rows.length > 1) {
      const x = s.staffX, y1 = s.rows[0].lineTop, y2 = s.rows[s.rows.length - 1].lineBottom;
      svg.appendChild(svgEl('line', { x1: x, y1, x2: x, y2, class: 'staff-system-barline' }));
      svg.appendChild(svgEl('path', {
        d: `M ${x - 3} ${y1 - 4} L ${x - 8} ${y1 - 2} L ${x - 8} ${y2 + 2} L ${x - 3} ${y2 + 4}`, fill: 'none', class: 'staff-bracket',
      }));
    }
    s.rows.forEach(({ staffTop, clef, color, jianpu, lineTop, lineBottom, pillY }, ti) => {
      const g = svgEl('g', { class: jianpu ? 'staff-track jianpu-track' : 'staff-track' });
      if (!s.lightPaper) g.style.setProperty('--part-color', color);
      const label = s.labels?.[ti];
      if (label && !this.onPartDisplay) {
        g.appendChild(svgEl('title', {}, scorePartName(s.tracks[ti], this.options.lang)));
        const pillAttrs = { x: 4, y: pillY, width: s.pillW, height: 24, rx: 6, class: 'staff-part-pill' };
        const labelAttrs = {
          x: 4 + s.pillW / 2, y: pillY + 16, 'text-anchor': 'middle', class: 'staff-part-label', style: `font-size: ${label.size}px`,
        };
        if (s.lightPaper) {
          const pillFill = mixHex(color, '#ffffff', 0.16);
          const labelFill = mixHex(color, '#0f172a', 0.42);
          pillAttrs.fill = pillFill;
          pillAttrs.stroke = color;
          pillAttrs.style = `fill: ${pillFill}; stroke: ${color};`;
          labelAttrs.fill = labelFill;
          labelAttrs.style = `font-size: ${label.size}px; fill: ${labelFill};`;
        }
        g.appendChild(svgEl('rect', pillAttrs));
        g.appendChild(svgEl('text', labelAttrs, label.text));
      }
      g.appendChild(svgEl('line', { x1: s.staffX, y1: lineTop, x2: s.staffX, y2: lineBottom, class: 'staff-barline' }));
      if (jianpu) {
        g.appendChild(svgEl('text', { x: s.staffX + 8, y: staffTop - 1, class: 'jianpu-key' }, formatJianpuKey(fifths, mode)));
      } else {
        drawStaffLines(g, s.staffX, width / scale, staffTop);
        drawClef(g, clef, s.staffX + 4, staffTop);
        drawKey(g, clef, fifths, s.staffX + 36, staffTop);
      }
      svg.appendChild(g);
    });
    return svg;
  }

  /** Draws Jianpu digits, accidentals, octave dots, underlines, sustain dashes, rests, and lyrics for one bar. */
  _renderJianpuMeasureEvents(parent, notes, evs, measure, bar, defaultFifths, bounds) {
    if (!evs.length) return;
    const fifths = clampFifths(measure.fifths ?? defaultFifths);
    const xs = evs.map((ev) => xInBar(bar, ev.startTick));
    const minGap = Math.min(18, bar.room / evs.length);
    for (let i = 1; i < xs.length; i++) xs[i] = Math.max(xs[i], xs[i - 1] + minGap);

    const prepared = evs.map((ev, idx) => {
      const dur = formatJianpuDuration(ev.rhythm.beats, ev.rhythm.type, ev.rhythm.dots);
      const x = ev.wholeMeasure && !dur.dashes ? (bar.lead + bar.width) / 2 : xs[idx];
      return { ev, dur, x, beatBucket: Math.floor(ev.beatOffset + 0.02) };
    });

    // Connect underlines across consecutive 8th/16th notes in the same beat.
    if (parent) {
      for (let i = 0; i < prepared.length; ) {
        const p = prepared[i];
        if (p.ev.kind === 'note' && p.dur.beams > 0) {
          let j = i + 1;
          while (j < prepared.length && prepared[j].ev.kind === 'note' && prepared[j].dur.beams > 0 && prepared[j].beatBucket === p.beatBucket) {
            j++;
          }
          if (j - i >= 2) {
            const maxBeams = Math.max(...prepared.slice(i, j).map((it) => it.dur.beams));
            for (let level = 1; level <= maxBeams; level++) {
              const ly = 4 + (level - 1) * 4;
              for (let k = i; k < j; ) {
                if (prepared[k].dur.beams < level) { k++; continue; }
                let m = k + 1;
                while (m < j && prepared[m].dur.beams >= level) m++;
                parent.appendChild(svgEl('line', {
                  x1: prepared[k].x - 6, y1: ly, x2: prepared[m - 1].x + 6, y2: ly, class: 'jianpu-underline',
                }));
                k = m;
              }
            }
          }
          i = j;
        } else {
          i++;
        }
      }
    }

    for (let i = 0; i < prepared.length; i++) {
      const { ev, dur, x } = prepared[i];
      const nextX = i + 1 < prepared.length ? prepared[i + 1].x : bar.width - 8;
      const underBottom = dur.beams > 0 ? dur.beams * 4 + 2 : 0;

      if (ev.kind === 'rest') {
        bounds.top = Math.min(bounds.top, -13);
        bounds.bottom = Math.max(bounds.bottom, underBottom + 2);
        if (!parent) continue;
        const g = svgEl('g', { class: 'jianpu-rest' });
        const zeros = 1 + dur.dashes;
        const span = nextX - x;
        for (let z = 0; z < zeros; z++) {
          const zx = z === 0 ? x : x + (span * z) / zeros;
          g.appendChild(svgEl('text', { x: zx, y: 0, 'text-anchor': 'middle', class: 'jianpu-digit' }, '0'));
        }
        for (let b = 0; b < dur.beams; b++) {
          const ly = 4 + b * 4;
          g.appendChild(svgEl('line', { x1: x - 6, y1: ly, x2: x + 6, y2: ly, class: 'jianpu-underline' }));
        }
        if (dur.dot) g.appendChild(svgEl('circle', { cx: x + 7.5, cy: -3.5, r: 1.5, class: 'jianpu-rhythm-dot' }));
        parent.appendChild(g);
        continue;
      }

      // Stack chord tones from lowest pitch on the baseline upward so underlines/lyrics stay aligned.
      const items = [...ev.notes]
        .sort((a, b) => a.pitch - b.pitch)
        .map((n) => ({ note: n, ...pitchToJianpu(n.pitch, fifths) }));

      let cursorY = 0;
      const placed = items.map((item, idx) => {
        if (idx > 0) {
          const prev = items[idx - 1];
          const prevTop = cursorY - 12 - Math.max(0, prev.octaves) * 4.5;
          const belowPad = Math.max(0, -item.octaves) * 4.5;
          cursorY = prevTop - 5 - belowPad;
        }
        return { ...item, y: cursorY };
      });

      const topItem = placed[placed.length - 1];
      const topReach = topItem.y - 13 - Math.max(0, topItem.octaves) * 4.5;
      const bottomReach = underBottom + Math.max(0, -placed[0].octaves) * 4.5 + (placed[0].octaves < 0 ? 4 : 0);
      bounds.top = Math.min(bounds.top, topReach);
      bounds.bottom = Math.max(bounds.bottom, bottomReach);
      const words = ev.words ?? (ev.lyric ? [{ verse: 0, text: ev.lyric }] : []);
      for (const word of words) bounds.lyrics = Math.max(bounds.lyrics, word.verse + 1);
      if (!parent) continue;

      const noteG = svgEl('g', {
        class: 'jianpu-note',
        'data-note-id': String(placed[0].note.id),
        'data-measure': measure.number,
      });
      for (const p of placed) notes.push([String(p.note.id), noteG]);

      for (let idx = 0; idx < placed.length; idx++) {
        const p = placed[idx];
        const target = this._pitchTarget(noteG, p.note, x, p.y - 6, placed.length > 1, fifths);
        target.appendChild(svgEl('text', { x, y: p.y, 'text-anchor': 'middle', class: 'jianpu-digit' }, String(p.degree)));
        if (p.acc) {
          noteG.appendChild(svgEl('text', { x: x - 7.5, y: p.y - 5, 'text-anchor': 'middle', class: 'jianpu-acc' }, p.acc));
        }
        if (p.octaves > 0) {
          for (let d = 0; d < p.octaves; d++) {
            noteG.appendChild(svgEl('circle', { cx: x, cy: p.y - 15.5 - d * 4.5, r: 1.5, class: 'jianpu-dot' }));
          }
        } else if (p.octaves < 0) {
          const baseDotY = idx === 0 ? underBottom + 4.5 : p.y + 4;
          for (let d = 0; d < -p.octaves; d++) {
            noteG.appendChild(svgEl('circle', { cx: x, cy: baseDotY + d * 4.5, r: 1.5, class: 'jianpu-dot' }));
          }
        }
      }

      for (let b = 0; b < dur.beams; b++) {
        const ly = 4 + b * 4;
        noteG.appendChild(svgEl('line', { x1: x - 6, y1: ly, x2: x + 6, y2: ly, class: 'jianpu-underline' }));
      }
      if (dur.dot) {
        noteG.appendChild(svgEl('circle', { cx: x + 7.5, cy: -3.5, r: 1.5, class: 'jianpu-rhythm-dot' }));
      }
      const span = nextX - x;
      for (let d = 1; d <= dur.dashes; d++) {
        const dx = x + (span * d) / (dur.dashes + 1);
        noteG.appendChild(svgEl('text', { x: dx, y: -1, 'text-anchor': 'middle', class: 'jianpu-dash' }, '—'));
      }
      drawWords(noteG, x, bounds.lyricY, words, !this._strip?.lightPaper);

      parent.appendChild(noteG);
    }
  }

  /** Draws the notes of one part in one bar. Without a parent it only finds how far they reach up and down. */
  _renderStaffMeasureEvents(parent, notes, evs, measure, bar, clef, defaultFifths, bounds) {
    if (!evs.length) return;
    const staffTop = 0;
    const fifths = clampFifths(measure.fifths ?? defaultFifths);
    const keyAlters = keyAlterMap(fifths);
    const activeAlters = new Map();
    const bottomLinePos = clef === 'bass' ? 18 : 30;
    const posOffset = clef === 'treble8vb' ? 7 : 0;
    const midY = staffTop + 20;

    const xs = evs.map((ev) => (ev.wholeMeasure ? (bar.lead + bar.width) / 2 : xInBar(bar, ev.startTick)));
    const minGap = Math.min(14, bar.room / evs.length);
    for (let i = 1; i < xs.length; i++) xs[i] = Math.max(xs[i], xs[i - 1] + minGap);

    const prepared = evs.map((ev, idx) => {
      const x = xs[idx];
      if (ev.kind === 'rest') return { ev, x, kind: 'rest' };

      const heads = ev.notes.map(n => {
        const sp = spellPitchForStaff(n.pitch, fifths, keyAlters);
        const drawPos = sp.pos + posOffset;
        const y = (staffTop + 40) - (drawPos - bottomLinePos) * 5;
        const prevAlter = activeAlters.has(sp.pos) ? activeAlters.get(sp.pos) : keyAlters[sp.letter];
        let acc = '';
        if (sp.alter !== prevAlter) {
          acc = sp.alter === 1 ? '♯' : sp.alter === -1 ? '♭' : '♮';
          activeAlters.set(sp.pos, sp.alter);
        }
        return { note: n, y, acc, drawPos };
      }).sort((a, b) => a.y - b.y);

      const minY = heads[0].y;
      const maxY = heads[heads.length - 1].y;
      const stemUp = (minY + maxY) / 2 > midY;

      return {
        ev,
        x,
        kind: 'note',
        heads,
        minY,
        maxY,
        stemUp,
        beatBucket: Math.floor(ev.beatOffset + 0.02),
      };
    });

    const beamGroupId = new Array(prepared.length).fill(-1);
    const beamGroups = [];
    for (let i = 0; i < prepared.length; ) {
      const p = prepared[i];
      if (p.kind === 'note' && p.ev.rhythm.beams > 0) {
        let j = i + 1;
        while (
          j < prepared.length &&
          prepared[j].kind === 'note' &&
          prepared[j].ev.rhythm.beams > 0 &&
          prepared[j].beatBucket === p.beatBucket
        ) {
          j++;
        }
        if (j - i >= 2) {
          const gid = beamGroups.length;
          const items = prepared.slice(i, j);
          const avgAll = items.reduce((s, it) => s + (it.minY + it.maxY) / 2, 0) / items.length;
          const stemUp = avgAll > midY;
          for (let k = i; k < j; k++) {
            beamGroupId[k] = gid;
            prepared[k].stemUp = stemUp;
          }
          beamGroups.push({ items, stemUp });
        }
        i = j;
      } else {
        i++;
      }
    }

    const stemTips = new Map();
    for (const bg of beamGroups) {
      const { items, stemUp } = bg;
      const first = items[0];
      const last = items[items.length - 1];
      let yStart = stemUp ? first.minY - 30 : first.maxY + 30;
      let yEnd = stemUp ? last.minY - 30 : last.maxY + 30;
      const maxSlope = 10;
      if (Math.abs(yEnd - yStart) > maxSlope) {
        const mid = (yStart + yEnd) / 2;
        yStart = mid + (yStart < yEnd ? -maxSlope / 2 : maxSlope / 2);
        yEnd = mid + (yEnd < yStart ? -maxSlope / 2 : maxSlope / 2);
      }
      const dx = Math.max(1, last.x - first.x);
      let shift = 0;
      for (const it of items) {
        const t = (it.x - first.x) / dx;
        const beamY = yStart + (yEnd - yStart) * t;
        if (stemUp) {
          const needed = it.minY - 24;
          if (beamY > needed) shift = Math.min(shift, needed - beamY);
        } else {
          const needed = it.maxY + 24;
          if (beamY < needed) shift = Math.max(shift, needed - beamY);
        }
      }
      yStart += shift;
      yEnd += shift;

      for (const it of items) {
        const t = (it.x - first.x) / dx;
        stemTips.set(it, yStart + (yEnd - yStart) * t);
      }

      if (!parent) continue;
      const sx1 = first.x + (stemUp ? 4.8 : -4.8);
      const sx2 = last.x + (stemUp ? 4.8 : -4.8);
      const thick = stemUp ? 3.6 : -3.6;
      parent.appendChild(svgEl('polygon', {
        points: `${sx1},${yStart} ${sx2},${yEnd} ${sx2},${yEnd + thick} ${sx1},${yStart + thick}`,
        class: 'staff-beam',
      }));

      const offset2 = stemUp ? 6 : -6;
      for (let k = 0; k < items.length; k++) {
        if (items[k].ev.rhythm.beams < 2) continue;
        const xA = items[k].x + (stemUp ? 4.8 : -4.8);
        let xB = xA;
        if (k + 1 < items.length && items[k + 1].ev.rhythm.beams >= 2) {
          xB = items[k + 1].x + (stemUp ? 4.8 : -4.8);
        } else if (k > 0 && items[k - 1].ev.rhythm.beams >= 2) {
          continue;
        } else {
          xB = k === 0 ? xA + 9 : xA - 9;
        }
        const tA = (xA - sx1) / Math.max(1, sx2 - sx1);
        const tB = (xB - sx1) / Math.max(1, sx2 - sx1);
        const yA = yStart + (yEnd - yStart) * tA + offset2;
        const yB = yStart + (yEnd - yStart) * tB + offset2;
        parent.appendChild(svgEl('polygon', {
          points: `${xA},${yA} ${xB},${yB} ${xB},${yB + thick * 0.85} ${xA},${yA + thick * 0.85}`,
          class: 'staff-beam',
        }));
      }
    }

    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      if (p.kind === 'rest') {
        if (parent) drawRest(parent, p.ev, p.x, staffTop);
        continue;
      }

      const { ev, x, heads, stemUp, minY, maxY } = p;
      const isWhole = ev.rhythm.type === 'whole';
      const isHollow = isWhole || ev.rhythm.type === 'half';
      const stemEndY = stemTips.has(p) ? stemTips.get(p) : (stemUp ? minY - 30 : maxY + 30);
      bounds.top = Math.min(bounds.top, minY - 5, isWhole ? 0 : stemEndY);
      bounds.bottom = Math.max(bounds.bottom, maxY + 5, isWhole ? 0 : stemEndY);
      const words = ev.words ?? (ev.lyric ? [{ verse: 0, text: ev.lyric }] : []);
      for (const word of words) bounds.lyrics = Math.max(bounds.lyrics, word.verse + 1);
      if (!parent) continue;

      const noteG = svgEl('g', {
        class: 'staff-note',
        'data-note-id': String(heads[0].note.id),
        'data-measure': measure.number,
      });
      for (const h of heads) notes.push([String(h.note.id), noteG]);

      if (minY <= staffTop - 10) {
        for (let ly = staffTop - 10; ly >= minY - 1; ly -= 10) {
          noteG.appendChild(svgEl('line', {
            x1: x - 9, y1: ly, x2: x + 9, y2: ly, class: 'staff-ledger',
          }));
        }
      }
      if (maxY >= staffTop + 50) {
        for (let ly = staffTop + 50; ly <= maxY + 1; ly += 10) {
          noteG.appendChild(svgEl('line', {
            x1: x - 9, y1: ly, x2: x + 9, y2: ly, class: 'staff-ledger',
          }));
        }
      }

      if (!isWhole) {
        const stemX = x + (stemUp ? 4.8 : -4.8);
        const stemStartY = stemUp ? maxY - 1 : minY + 1;

        noteG.appendChild(svgEl('line', {
          x1: stemX, y1: stemStartY, x2: stemX, y2: stemEndY, class: 'staff-stem',
        }));

        if (ev.rhythm.beams > 0 && beamGroupId[i] === -1) {
          for (let f = 0; f < ev.rhythm.beams; f++) {
            const fy = stemEndY + (stemUp ? f * 6.5 : -f * 6.5);
            const d = stemUp
              ? `M ${stemX} ${fy} C ${stemX + 8} ${fy + 4}, ${stemX + 9} ${fy + 12}, ${stemX + 3} ${fy + 16}`
              : `M ${stemX} ${fy} C ${stemX + 8} ${fy - 4}, ${stemX + 9} ${fy - 12}, ${stemX + 3} ${fy - 16}`;
            noteG.appendChild(svgEl('path', { d, fill: 'none', class: 'staff-flag' }));
          }
        }
      }

      let prevHeadY = null;
      let accOffset = 0;
      for (const h of heads) {
        let hx = x;
        if (prevHeadY !== null && Math.abs(h.y - prevHeadY) <= 5.5) {
          hx = x + (stemUp ? 9.5 : -9.5);
        }
        prevHeadY = h.y;

        if (h.acc) {
          drawAccidental(noteG, h.acc, x - 12 - accOffset * 8, h.y, 'staff-acc');
          accOffset++;
        }

        const rx = isWhole ? 6.2 : 5.4;
        const ry = isWhole ? 4.2 : 3.9;
        const target = this._pitchTarget(noteG, h.note, hx, h.y, heads.length > 1, fifths);
        target.appendChild(svgEl('ellipse', {
          cx: hx,
          cy: h.y,
          rx,
          ry,
          transform: isWhole ? undefined : `rotate(-18 ${hx} ${h.y})`,
          class: isHollow ? 'staff-notehead is-hollow' : 'staff-notehead',
        }));

        if (ev.rhythm.dots > 0) {
          const dotY = Math.round((h.y - staffTop) % 10) === 0 ? h.y - 4.5 : h.y;
          noteG.appendChild(svgEl('circle', {
            cx: hx + 10.5, cy: dotY, r: 1.8, class: 'staff-aug-dot',
          }));
        }
      }

      drawWords(noteG, x, bounds.lyricY, words, !this._strip?.lightPaper);

      parent.appendChild(noteG);
    }
  }
}

const SHEET_FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', system-ui, sans-serif";
const SHEET_SVG_STYLE = `
svg[data-paper="light"], svg[data-paper="light"] text { font-family: ${SHEET_FONT}; }
svg[data-paper="light"] .sheet-title { fill: #0f172a; font-size: 20px; font-weight: 800; }
svg[data-paper="light"] .sheet-meta { fill: #475569; font-size: 12px; font-weight: 600; }
svg[data-paper="light"] .sheet-parts { fill: #64748b; font-size: 11px; font-weight: 600; }
svg[data-paper="light"] .staff-measure-bg { fill: transparent; }
svg[data-paper="light"] .staff-bar-num { fill: #64748b; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; }
svg[data-paper="light"] .staff-line { stroke: #94a3b8; stroke-width: 1; }
svg[data-paper="light"] .staff-barline { stroke: #64748b; stroke-width: 1.2; }
svg[data-paper="light"] .staff-barline-final { stroke: #0f172a; stroke-width: 3.4; }
svg[data-paper="light"] .staff-repeat-dot { fill: #0f172a; }
svg[data-paper="light"] .staff-system-barline { stroke: #475569; stroke-width: 1.8; }
svg[data-paper="light"] .staff-bracket { stroke: #b45309; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
svg[data-paper="light"] .staff-part-pill { stroke-width: 1.2; }
svg[data-paper="light"] .staff-part-label { font-size: 12px; font-weight: 800; }
svg[data-paper="light"] .staff-glyph-fill, svg[data-paper="light"] .staff-key-acc, svg[data-paper="light"] .staff-timesig, svg[data-paper="light"] .staff-beam, svg[data-paper="light"] .staff-aug-dot { fill: #0f172a; }
svg[data-paper="light"] .staff-glyph-stroke, svg[data-paper="light"] .staff-stem, svg[data-paper="light"] .staff-flag { stroke: #0f172a; }
svg[data-paper="light"] .staff-clef-8 { fill: #475569; font-size: 10px; font-weight: 700; }
svg[data-paper="light"] .staff-key-acc { font-size: 14px; font-weight: 600; }
svg[data-paper="light"] .staff-timesig { font-size: 19px; font-weight: 800; font-variant-numeric: tabular-nums; }
svg[data-paper="light"] .staff-rest-fill { fill: #475569; }
svg[data-paper="light"] .staff-rest-stroke { stroke: #475569; }
svg[data-paper="light"] .staff-ledger { stroke: #64748b; stroke-width: 1.2; }
svg[data-paper="light"] .staff-notehead { fill: #0f172a; stroke: #0f172a; stroke-width: 1.2; }
svg[data-paper="light"] .staff-notehead.is-hollow { fill: #ffffff; stroke: #0f172a; stroke-width: 2.1; }
svg[data-paper="light"] .staff-stem { stroke-width: 1.5; stroke-linecap: round; }
svg[data-paper="light"] .staff-flag { stroke-width: 2; stroke-linecap: round; }
svg[data-paper="light"] .staff-acc { fill: #92400e; font-size: 14px; font-weight: 700; }
svg[data-paper="light"] .staff-lyric { fill: #1e293b; font-size: 12.5px; font-weight: 500; }
svg[data-paper="light"].lang-zh .staff-lyric { font-size: 13px; }
svg[data-paper="light"] .jianpu-key { fill: #92400e; font-size: 11.5px; font-weight: 800; }
svg[data-paper="light"] .jianpu-timesig { fill: #0f172a; font-size: 12px; font-weight: 800; font-variant-numeric: tabular-nums; }
svg[data-paper="light"] .jianpu-digit { fill: #0f172a; font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
svg[data-paper="light"] .jianpu-acc { fill: #92400e; font-size: 10.5px; font-weight: 700; }
svg[data-paper="light"] .jianpu-dot, svg[data-paper="light"] .jianpu-rhythm-dot { fill: #0f172a; }
svg[data-paper="light"] .jianpu-dash { fill: #0f172a; font-size: 13px; font-weight: 700; }
svg[data-paper="light"] .jianpu-underline { stroke: #0f172a; stroke-width: 1.5; stroke-linecap: square; }
svg[data-paper="light"] .jianpu-rest .jianpu-digit, svg[data-paper="light"] .jianpu-rest .jianpu-dash, svg[data-paper="light"] .jianpu-rest .jianpu-rhythm-dot { fill: #475569; }
svg[data-paper="light"] .jianpu-rest .jianpu-underline { stroke: #475569; }
`.trim();

function mixHex(hex, targetHex, weight) {
  const parse = (h) => {
    const clean = String(h || '#64748b').replace('#', '');
    const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean;
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
  };
  const a = parse(hex);
  const b = parse(targetHex);
  const mix = (i) => Math.round(a[i] * weight + b[i] * (1 - weight)).toString(16).padStart(2, '0');
  return `#${mix(0)}${mix(1)}${mix(2)}`;
}

const escSvgAttr = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escSvgText = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function nodeToSvg(el) {
  const attrs = el.attrs || (el.attributes ? Object.fromEntries([...el.attributes].map((a) => [a.name, a.value])) : {});
  const attrStr = Object.entries(attrs).map(([k, v]) => ` ${k}="${escSvgAttr(v)}"`).join('');
  const children = el.children || [];
  if (!children.length && (el.textContent === '' || el.textContent == null)) return `<${el.tagName}${attrStr}/>`;
  const body = children.length ? [...children].map(nodeToSvg).join('') : escSvgText(el.textContent);
  return `<${el.tagName}${attrStr}>${body}</${el.tagName}>`;
}

/**
 * Renders standalone print-ready light-paper SVG systems for the selected parts.
 * Reuses ScoreRenderer's strip layout and staff/Jianpu engraving without duplicating geometry.
 */
export function renderSheetSystems(score, parts, { lang = 'en', showLyrics = true, pageWidth = 960, transpose = 0 } = {}) {
  const safeLang = lang === 'zh' ? 'zh' : 'en';
  const measures = score?.measures || [];
  const scoreTracks = score?.tracks || [];
  const tracks = (parts || [])
    .map((part) => {
      const src = part.jianpu && part.copyOf != null
        ? scoreTracks[part.copyOf]
        : scoreTracks[part.index] ?? (part.copyOf != null ? scoreTracks[part.copyOf] : null);
      return src ? { ...src, ...part } : null;
    })
    .filter((t) => t?.notes && t.notes.length > 0);

  const m0 = measures[0] || {};
  const ks0 = score?.keySignatures?.[0];
  const ts0 = score?.timeSignatures?.[0];
  const tm0 = score?.tempos?.[0];
  const tOff = Math.round(Number(transpose) || 0);
  const header = {
    title: score?.title || '',
    key: keyDisplayName(m0.fifths ?? ks0?.fifths ?? 0, m0.mode ?? ks0?.mode ?? 'major', safeLang),
    time: `${m0.num ?? ts0?.num ?? 4}/${m0.den ?? ts0?.den ?? 4}`,
    tempo: Math.round(m0.bpm ?? tm0?.bpm ?? 90),
    transpose: tOff,
    parts: tracks.map((tr) => scorePartName(tr, safeLang)),
  };

  if (!score || !measures.length || !tracks.length) {
    return { width: pageWidth, header, systems: [], combinedSvg: '' };
  }

  const host = Object.assign(Object.create(ScoreRenderer.prototype), {
    score,
    options: { lang: safeLang, showLyrics: Boolean(showLyrics) },
  });
  const s = host._buildStrip(tracks, Boolean(showLyrics), true);
  s.lightPaper = true;
  host._strip = s;
  host._layoutGutter(false);

  const room = Math.max(200, pageWidth - s.gutterUnits - 4);
  const lines = breakLines(s.layout, room);
  const sysCls = safeLang === 'zh' ? 'sheet-system lang-zh' : 'sheet-system';
  const systems = [];
  const stacked = [];
  const headerH = header.title ? 56 : 36;
  const sysGap = 8;
  let cursorY = headerH;

  for (const line of lines) {
    const k = line.shrink;
    const sized = host._sizeRows(tracks, measures, s.events, s.indexed, s.layout, s.defaultFifths, {
      from: line.from,
      to: line.from + line.bars.length,
      compact: true,
    });
    s.rows = sized.rows;
    s.height = sized.height;
    const height = Math.ceil(s.height * k);
    const svg = svgEl('svg', {
      xmlns: SVG_NS,
      class: sysCls,
      'data-paper': 'light',
      style: `font-family: ${SHEET_FONT};`,
      viewBox: `0 0 ${pageWidth} ${height}`,
      width: pageWidth,
      height,
    });
    svg.appendChild(svgEl('style', {}, SHEET_SVG_STYLE));
    svg.appendChild(svgEl('rect', { x: 0, y: 0, width: pageWidth, height, fill: '#ffffff' }));

    const scaleG = svgEl('g', { transform: `scale(${k})` });
    const gutterSvg = host._gutterSvg(s.keys[line.from], s.modes[line.from], 1);
    const gutterKids = [...(gutterSvg.children || [])];
    const gutterG = svgEl('g', { transform: 'translate(0, 0)' });
    for (const child of gutterKids) gutterG.appendChild(child);
    scaleG.appendChild(gutterG);

    const innerParts = [`<g transform="translate(0, 0)">${gutterKids.map(nodeToSvg).join('')}</g>`];
    line.bars.forEach((bar, j) => {
      const { svg: barSvg } = host._renderBar(line.from + j, bar.width, bar, j === 0);
      const barKids = [...(barSvg.children || [])];
      const bx = s.gutterUnits + bar.x;
      const barG = svgEl('g', { transform: `translate(${bx}, 0)` });
      for (const child of barKids) barG.appendChild(child);
      scaleG.appendChild(barG);
      innerParts.push(`<g transform="translate(${bx}, 0)">${barKids.map(nodeToSvg).join('')}</g>`);
    });
    svg.appendChild(scaleG);

    systems.push({
      svg,
      width: pageWidth,
      height,
      fromMeasure: measures[line.from].number,
      toMeasure: measures[line.from + line.bars.length - 1].number,
    });
    stacked.push(`<g transform="translate(0, ${cursorY}) scale(${k})">${innerParts.join('')}</g>`);
    cursorY += height + sysGap;
  }

  const totalH = cursorY - sysGap + 8;
  const txText = tOff ? ` (${tOff > 0 ? `+${tOff}` : `−${Math.abs(tOff)}`})` : '';
  const metaText = `${header.key}${txText}  ·  ${header.time}  ·  ♩ = ${header.tempo}`;
  const headerSvg = [
    header.title ? `<text x="20" y="22" class="sheet-title">${escSvgText(header.title)}</text>` : '',
    `<text x="20" y="${header.title ? 38 : 18}" class="sheet-meta">${escSvgText(metaText)}</text>`,
    `<text x="20" y="${header.title ? 51 : 31}" class="sheet-parts">${escSvgText(header.parts.join(' · '))}</text>`,
  ].join('');
  const combinedSvg = [
    `<svg xmlns="${SVG_NS}" class="${sysCls}" data-paper="light" style="font-family: ${escSvgAttr(SHEET_FONT)};" viewBox="0 0 ${pageWidth} ${totalH}" width="${pageWidth}" height="${totalH}">`,
    `<style>${SHEET_SVG_STYLE}</style>`,
    `<rect x="0" y="0" width="${pageWidth}" height="${totalH}" fill="#ffffff"/>`,
    headerSvg,
    stacked.join(''),
    '</svg>',
  ].join('\n');

  return { width: pageWidth, header, systems, combinedSvg };
}
