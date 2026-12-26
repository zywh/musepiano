// Live-synced Choir Sheet Music Renderer — Standard Staff Notation (SVG)

import { scorePartName } from './i18n.js';
import { partColors } from './part-colors.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MEASURES_PER_SYSTEM = 4;
const COMPACT_MAX_WIDTH = 560;
const COMPACT_DENSE_EVENTS = 5;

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

  const usedLyrics = new Set();
  const findLyric = (g) => {
    for (const n of g.notes) {
      if (n.lyric && String(n.lyric).trim()) return String(n.lyric).trim();
    }
    if (!trackLyricsInMeasure.length) return '';
    const lyTol = tpb / 6;
    for (let i = 0; i < trackLyricsInMeasure.length; i++) {
      if (usedLyrics.has(i)) continue;
      if (Math.abs(trackLyricsInMeasure[i].tick - g.startTick) <= lyTol) {
        usedLyrics.add(i);
        return String(trackLyricsInMeasure[i].text || '').trim();
      }
    }
    return '';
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

    events.push({
      kind: 'note',
      startTick: g.startTick,
      durTicks: clampedDur,
      beatOffset: (g.startTick - mStart) / tpb,
      notes: g.notes,
      lyric: findLyric(g),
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

export class ScoreRenderer {
  constructor(containerEl, { onMeasureClick } = {}) {
    this.container = containerEl;
    this.onMeasureClick = onMeasureClick || null;
    this.score = null;
    this.options = {
      trackFilter: 'active',
      activeTrackIndices: [],
      showLyrics: true,
      zoom: 1,
      lang: 'en',
    };

    this._root = null;
    this._noteEls = new Map();
    this._measureEls = new Map();
    this._activeNoteIds = new Set();
    this._currentMeasure = null;
    this._lastScrolledMeasure = null;

    this._onClick = (e) => {
      const target = e.target?.closest?.('[data-measure]');
      if (!target || !this.container.contains(target)) return;
      const m = Number(target.dataset.measure);
      if (Number.isFinite(m) && this.onMeasureClick) this.onMeasureClick(m);
    };
    this.container?.addEventListener('click', this._onClick);

    this._compact = this._isCompact();
    this._resizeObserver = null;
    if (this.container && typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => {
        if (this._isCompact() !== this._compact) this._render();
      });
      this._resizeObserver.observe(this.container);
    }
  }

  // Phone-width container: fewer bars per line so notes and lyrics stay readable.
  _isCompact() {
    const width = this.container?.clientWidth || window.innerWidth;
    return width > 0 && width < COMPACT_MAX_WIDTH;
  }

  setScore(scoreData) {
    this.score = scoreData || null;
    this._activeNoteIds.clear();
    this._currentMeasure = null;
    this._lastScrolledMeasure = null;
    this._render();
  }

  setOptions(opts = {}) {
    const prev = this.options;
    const next = {
      trackFilter: opts.trackFilter !== undefined ? opts.trackFilter : prev.trackFilter,
      activeTrackIndices: opts.activeTrackIndices !== undefined ? opts.activeTrackIndices : prev.activeTrackIndices,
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
      !indicesSame;

    this.options = next;

    if (!this._root || needsRender) {
      this._render();
      return;
    }
    this._root.classList.toggle('hide-lyrics', !next.showLyrics);
    this._root.style.setProperty('--score-zoom', String(next.zoom));
  }

  updatePlayhead({ measure, activeNoteIds = [], playing = false } = {}) {
    // O(1) active note highlight diff
    const nextIds = new Set();
    for (let i = 0; i < activeNoteIds.length; i++) {
      nextIds.add(String(activeNoteIds[i]));
    }

    for (const id of this._activeNoteIds) {
      if (!nextIds.has(id)) {
        const els = this._noteEls.get(id);
        if (els) for (let i = 0; i < els.length; i++) els[i].classList.remove('is-active');
      }
    }
    for (const id of nextIds) {
      if (!this._activeNoteIds.has(id)) {
        const els = this._noteEls.get(id);
        if (els) for (let i = 0; i < els.length; i++) els[i].classList.add('is-active');
      }
    }
    this._activeNoteIds = nextIds;

    // O(1) active measure highlight
    const mNum = measure != null ? Number(measure) : null;
    if (mNum !== this._currentMeasure) {
      if (this._currentMeasure != null) {
        const oldEls = this._measureEls.get(this._currentMeasure);
        if (oldEls) for (let i = 0; i < oldEls.length; i++) oldEls[i].classList.remove('is-current');
      }
      if (mNum != null) {
        const newEls = this._measureEls.get(mNum);
        if (newEls) for (let i = 0; i < newEls.length; i++) newEls[i].classList.add('is-current');
      }
      this._currentMeasure = mNum;
    }

    if (!playing) {
      this._lastScrolledMeasure = null;
      return;
    }
    if (mNum != null && mNum !== this._lastScrolledMeasure) {
      this._lastScrolledMeasure = mNum;
      const els = this._measureEls.get(mNum);
      const anchor = els?.[0]?.closest?.('.score-system') || els?.[0];
      if (anchor) {
        const rect = anchor.getBoundingClientRect();
        const vh = window.innerHeight || 800;
        if (rect.top < vh * 0.14 || rect.bottom > vh * 0.84) {
          anchor.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        }
      }
    }
  }

  destroy() {
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this.container?.removeEventListener('click', this._onClick);
    if (this.container) this.container.innerHTML = '';
    this._root = null;
    this._noteEls.clear();
    this._measureEls.clear();
    this._activeNoteIds.clear();
  }

  _registerNoteEl(id, el) {
    const key = String(id);
    let arr = this._noteEls.get(key);
    if (!arr) {
      arr = [];
      this._noteEls.set(key, arr);
    }
    arr.push(el);
  }

  _registerMeasureEl(measureNum, el) {
    const key = Number(measureNum);
    let arr = this._measureEls.get(key);
    if (!arr) {
      arr = [];
      this._measureEls.set(key, arr);
    }
    arr.push(el);
  }

  _selectVisibleTracks() {
    const allTracks = (this.score?.tracks || []).filter(t => t.notes && t.notes.length > 0);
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

  _render() {
    if (!this.container) return;
    this._compact = this._isCompact();
    this.container.innerHTML = '';
    this._noteEls.clear();
    this._measureEls.clear();

    const score = this.score;
    const measures = score?.measures || [];
    const tracks = this._selectVisibleTracks();
    const isZh = this.options.lang === 'zh';

    const root = htmlEl('div', `score-root mode-staff lang-${this.options.lang}`);
    if (tracks.length === 1) root.classList.add('is-single-part');
    if (!this.options.showLyrics) root.classList.add('hide-lyrics');
    root.style.setProperty('--score-zoom', String(this.options.zoom));
    this._root = root;

    if (!score || !measures.length || !tracks.length) {
      const emptyMsg = isZh
        ? '请加载合唱乐谱，或试听示例合唱曲以查看五线谱。'
        : 'Load a choir score or try the Demo Choir Piece to view live staff notation.';
      root.appendChild(htmlEl('div', 'score-empty', emptyMsg));
      this.container.appendChild(root);
      return;
    }

    const tpb = score.tpb || 480;
    const defaultFifths = clampFifths(score.keySignatures?.[0]?.fifths ?? 0);
    const indexed = this._indexTrackByMeasure(tracks, measures);

    const eventGrid = new Map();
    for (const track of tracks) {
      const info = indexed.get(track.index);
      for (const m of measures) {
        const evs = buildMeasureEvents(m, tpb, info.noteMap.get(m.number) || [], info.lyricMap.get(m.number) || []);
        eventGrid.set(`${track.index}:${m.number}`, evs);
      }
    }

    root.appendChild(this._renderHeader(score, measures, tracks));

    const body = htmlEl('div', 'score-body');
    let perSystem = MEASURES_PER_SYSTEM;
    if (this._compact) {
      const isDense = [...eventGrid.values()].some(evs => evs.length > COMPACT_DENSE_EVENTS);
      perSystem = isDense ? 1 : 2;
    }
    const slotCount = Math.min(perSystem, measures.length);
    for (let sIdx = 0; sIdx < measures.length; sIdx += perSystem) {
      const sysMeasures = measures.slice(sIdx, sIdx + perSystem);
      const isFirstSystem = sIdx === 0;
      const isLastSystem = sIdx + perSystem >= measures.length;
      const prevMeasure = sIdx > 0 ? measures[sIdx - 1] : null;

      const sysWrap = htmlEl('section', 'score-system');
      sysWrap.appendChild(this._renderStaffSystem(
        tracks, sysMeasures, slotCount, indexed, eventGrid, isFirstSystem, isLastSystem, prevMeasure, defaultFifths,
      ));
      body.appendChild(sysWrap);
    }

    root.appendChild(body);
    this.container.appendChild(root);

    if (this._activeNoteIds.size || this._currentMeasure != null) {
      const ids = [...this._activeNoteIds];
      const curM = this._currentMeasure;
      this._activeNoteIds.clear();
      this._currentMeasure = null;
      this.updatePlayhead({ measure: curM, activeNoteIds: ids, playing: false });
    }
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
    const all = this.score.tracks;
    return partColors(all)[all.indexOf(track)];
  }

  _renderStaffSystem(tracks, sysMeasures, slotCount, indexed, eventGrid, isFirstSystem, isLastSystem, prevMeasure, defaultFifths = 0) {
    const isZh = this.options.lang === 'zh';
    const VIEW_W = this._compact ? 400 : 1040;
    const multiPart = tracks.length > 1;
    const m0 = sysMeasures[0];
    const fifths = clampFifths(m0.fifths ?? defaultFifths);
    const showTimeSig = isFirstSystem || !prevMeasure || prevMeasure.num !== m0.num || prevMeasure.den !== m0.den;

    const labels = multiPart ? tracks.map((track) => fitPartName(scorePartName(track, this.options.lang), this._compact ? 60 : 92)) : [];
    const pillW = Math.max(22, ...labels.map((label) => Math.ceil(label.width) + 10));
    const leftX = multiPart ? pillW + 16 : 14;
    const clefX = leftX + 6;
    const keyX = clefX + 32;
    const keyW = Math.abs(fifths) * 9.5;
    const timeX = keyX + keyW + (keyW > 0 ? 8 : 2);
    const contentX = timeX + (showTimeSig ? 28 : 6);
    const rightPad = 14;
    const measureW = (VIEW_W - contentX - rightPad) / slotCount;

    // Draw each part's notes at staffTop = 0 first, so the row can be sized to what was actually drawn.
    const rows = [];
    let curY = 8;
    tracks.forEach((track, ti) => {
      const { clef } = indexed.get(track.index);
      const notesG = svgEl('g', { class: 'staff-notes' });
      const bounds = { top: 0, bottom: 40, lyrics: [] };
      sysMeasures.forEach((m, mi) => {
        const evs = eventGrid.get(`${track.index}:${m.number}`) || [];
        this._renderStaffMeasureEvents(notesG, evs, m, contentX + mi * measureW, measureW, 0, clef, defaultFifths, bounds);
      });

      // One lyric baseline per row, below the lowest note or stem.
      const lyricY = Math.max(66, bounds.bottom + 17);
      for (const { noteG, x, text } of bounds.lyrics) {
        noteG.appendChild(svgEl('text', {
          x, y: lyricY, 'text-anchor': 'middle', class: 'staff-lyric',
        }, text));
      }

      const above = Math.max(32, 6 - bounds.top + (ti === 0 ? 14 : 0)); // first row also clears bar numbers
      const below = bounds.lyrics.length ? lyricY + 10 : Math.max(52, bounds.bottom + 8);
      const staffTop = curY + above;
      notesG.setAttribute('transform', `translate(0, ${staffTop})`);
      rows.push({ staffTop, notesG });
      curY = staffTop + below;
    });
    const totalH = curY + 6;

    const wrap = htmlEl('div', 'staff-system');
    const firstM = sysMeasures[0].number;
    const lastM = sysMeasures[sysMeasures.length - 1].number;
    const svg = svgEl('svg', {
      class: 'staff-svg',
      viewBox: `0 0 ${VIEW_W} ${totalH}`,
      preserveAspectRatio: 'xMidYMid meet',
      role: 'img',
      'aria-label': isZh
        ? `五线谱 第 ${firstM} 至 ${lastM} 小节`
        : `Staff notation measures ${firstM} to ${lastM}`,
    });

    if (multiPart && rows.length > 1) {
      const y1 = rows[0].staffTop;
      const y2 = rows[rows.length - 1].staffTop + 40;
      svg.appendChild(svgEl('line', {
        x1: leftX, y1, x2: leftX, y2, class: 'staff-system-barline',
      }));
      svg.appendChild(svgEl('path', {
        d: `M ${leftX - 3} ${y1 - 4} L ${leftX - 8} ${y1 - 2} L ${leftX - 8} ${y2 + 2} L ${leftX - 3} ${y2 + 4}`,
        fill: 'none',
        class: 'staff-bracket',
      }));
    }

    for (let mi = 0; mi < sysMeasures.length; mi++) {
      const m = sysMeasures[mi];
      const mx = contentX + mi * measureW;
      const mTitle = isZh ? `跳转到第 ${m.number} 小节` : `Jump to measure ${m.number}`;
      const mGroup = svgEl('g', {
        class: 'staff-measure',
        'data-measure': m.number,
        'aria-label': mTitle,
      });
      mGroup.appendChild(svgEl('title', {}, mTitle));
      this._registerMeasureEl(m.number, mGroup);

      mGroup.appendChild(svgEl('rect', {
        x: mx,
        y: 4,
        width: measureW,
        height: totalH - 10,
        rx: 6,
        class: 'staff-measure-bg',
      }));
      mGroup.appendChild(svgEl('text', {
        x: mx + 6,
        y: 20,
        class: 'staff-bar-num',
      }, String(m.number)));
      const { endings, segno, coda, toCoda, fine, jump } = m.marks || {};
      const newEnding = endings && String(endings) !== String(sysMeasures[mi - 1]?.marks?.endings);
      const sign = (text, x, anchor) => text && mGroup.appendChild(svgEl('text', { x, y: 20, 'text-anchor': anchor, class: 'staff-bar-num' }, text));
      sign([newEnding && `[${endings.join(', ')}.`, segno && '𝄋', coda && '𝄌'].filter(Boolean).join('  '), mx + 40, 'start');
      sign([toCoda && 'To Coda', fine && 'Fine', jump && (jump === 'segno' ? 'D.S.' : 'D.C.')].filter(Boolean).join('  '), mx + measureW - 8, 'end');
      svg.appendChild(mGroup);
    }

    for (let ti = 0; ti < tracks.length; ti++) {
      const track = tracks[ti];
      const label = labels[ti];
      const { staffTop, notesG } = rows[ti];
      const clef = indexed.get(track.index).clef;
      const trackG = svgEl('g', { class: 'staff-track' });
      trackG.style.setProperty('--part-color', this._partColor(track));

      if (multiPart) {
        trackG.appendChild(svgEl('title', {}, scorePartName(track, this.options.lang)));
        trackG.appendChild(svgEl('rect', {
          x: 4, y: staffTop + 8, width: pillW, height: 24, rx: 6,
          class: 'staff-part-pill',
        }));
        trackG.appendChild(svgEl('text', {
          x: 4 + pillW / 2, y: staffTop + 24, 'text-anchor': 'middle',
          class: 'staff-part-label', style: `font-size: ${label.size}px`,
        }, label.text));
      }

      const staffEndX = contentX + sysMeasures.length * measureW;
      for (let line = 0; line < 5; line++) {
        const ly = staffTop + line * 10;
        trackG.appendChild(svgEl('line', {
          x1: leftX, y1: ly, x2: staffEndX, y2: ly, class: 'staff-line',
        }));
      }

      trackG.appendChild(svgEl('line', {
        x1: leftX, y1: staffTop, x2: leftX, y2: staffTop + 40, class: 'staff-barline',
      }));

      drawClef(trackG, clef, clefX, staffTop);

      const bottomLinePos = clef === 'bass' ? 18 : 30;
      const keyPositions = clef === 'bass'
        ? (fifths > 0 ? BASS_SHARP_POS : BASS_FLAT_POS)
        : (fifths > 0 ? TREBLE_SHARP_POS : TREBLE_FLAT_POS);
      const ksSym = fifths > 0 ? '♯' : '♭';
      for (let k = 0; k < Math.abs(fifths); k++) {
        const ky = (staffTop + 40) - (keyPositions[k] - bottomLinePos) * 5;
        drawAccidental(trackG, ksSym, keyX + k * 9.5 + 4, ky, 'staff-key-acc');
      }

      if (showTimeSig) {
        trackG.appendChild(svgEl('text', {
          x: timeX + 10, y: staffTop + 17, 'text-anchor': 'middle', class: 'staff-timesig',
        }, String(m0.num ?? 4)));
        trackG.appendChild(svgEl('text', {
          x: timeX + 10, y: staffTop + 37, 'text-anchor': 'middle', class: 'staff-timesig',
        }, String(m0.den ?? 4)));
      }

      for (let mi = 0; mi < sysMeasures.length; mi++) {
        const m = sysMeasures[mi];
        const mx = contentX + mi * measureW;
        const mRight = mx + measureW;
        const isFinalBar = isLastSystem && mi === sysMeasures.length - 1;
        const repeatDots = (x) => [15, 25].forEach((dy) => trackG.appendChild(svgEl('circle', { cx: x, cy: staffTop + dy, r: 2, class: 'staff-repeat-dot' })));
        if (m.marks?.start) {
          trackG.appendChild(svgEl('line', { x1: mx + 1, y1: staffTop, x2: mx + 1, y2: staffTop + 40, class: 'staff-barline-final' }));
          repeatDots(mx + 7);
        }
        if (m.marks?.end) repeatDots(mRight - (isFinalBar ? 10 : 7));

        if (isFinalBar) {
          trackG.appendChild(svgEl('line', {
            x1: mRight - 5, y1: staffTop, x2: mRight - 5, y2: staffTop + 40, class: 'staff-barline',
          }));
          trackG.appendChild(svgEl('line', {
            x1: mRight, y1: staffTop, x2: mRight, y2: staffTop + 40, class: 'staff-barline-final',
          }));
        } else {
          trackG.appendChild(svgEl('line', {
            x1: mRight, y1: staffTop, x2: mRight, y2: staffTop + 40, class: 'staff-barline',
          }));
        }
      }
      trackG.appendChild(notesG);

      svg.appendChild(trackG);
    }

    wrap.appendChild(svg);
    return wrap;
  }

  _renderStaffMeasureEvents(parent, evs, measure, mx, measureW, staffTop, clef, defaultFifths = 0, bounds = { top: 0, bottom: 0, lyrics: [] }) {
    if (!evs.length) return;
    const mDur = Math.max(1, measure.endTick - measure.startTick);
    const padL = 18;
    const padR = 14;
    const usableW = Math.max(32, measureW - padL - padR);
    const fifths = clampFifths(measure.fifths ?? defaultFifths);
    const keyAlters = keyAlterMap(fifths);
    const activeAlters = new Map();
    const bottomLinePos = clef === 'bass' ? 18 : 30;
    const posOffset = clef === 'treble8vb' ? 7 : 0;
    const midY = staffTop + 20;

    const xs = evs.map((ev, idx) => {
      if (ev.wholeMeasure) return mx + measureW / 2;
      const beatFrac = Math.max(0, Math.min(0.92, (ev.startTick - measure.startTick) / mDur));
      const evenFrac = evs.length > 1 ? idx / evs.length : 0.15;
      return mx + padL + usableW * (0.65 * beatFrac + 0.35 * evenFrac);
    });
    const minGap = Math.min(20, usableW / Math.max(1, evs.length));
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] - xs[i - 1] < minGap) xs[i] = xs[i - 1] + minGap;
    }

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
        drawRest(parent, p.ev, p.x, staffTop);
        continue;
      }

      const { ev, x, heads, stemUp, minY, maxY } = p;
      const isWhole = ev.rhythm.type === 'whole';
      const isHollow = isWhole || ev.rhythm.type === 'half';
      const noteG = svgEl('g', {
        class: 'staff-note',
        'data-note-id': String(heads[0].note.id),
        'data-measure': measure.number,
      });
      for (const h of heads) this._registerNoteEl(h.note.id, noteG);
      bounds.top = Math.min(bounds.top, minY - 5);
      bounds.bottom = Math.max(bounds.bottom, maxY + 5);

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
        const stemEndY = stemTips.has(p) ? stemTips.get(p) : (stemUp ? minY - 30 : maxY + 30);
        bounds.top = Math.min(bounds.top, stemEndY);
        bounds.bottom = Math.max(bounds.bottom, stemEndY);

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
        noteG.appendChild(svgEl('ellipse', {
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

      if (ev.lyric) bounds.lyrics.push({ noteG, x, text: ev.lyric });

      parent.appendChild(noteG);
    }
  }
}
