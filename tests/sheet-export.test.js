import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXPORT_PRESETS,
  exportFilename,
  filterScoreForExport,
  isDrum,
  isPiano,
  isPianoLH,
  isPianoRH,
  isVocal,
  selectPresetIndices,
  serializeMusicXml,
} from '../public/js/sheet-export.js';
import { parseScoreBuffer } from '../public/js/parser.js';

const enc = (xml) => new TextEncoder().encode(xml).buffer;

const SCREENSHOT_TRACKS = [
  { index: 0, name: 'Lead Vocal', scoreName: 'Lead Vocal', label: '', role: 'other', percussion: false, hidden: false, removed: false, order: 0, lyrics: 4, notes: [{ pitch: 67 }] },
  { index: 1, name: 'Harmony Vocal', scoreName: 'Harmony Vocal', label: '', role: 'other', percussion: false, hidden: false, removed: false, order: 1, lyrics: 0, notes: [{ pitch: 64 }] },
  { index: 2, name: 'Piano RH', scoreName: 'Piano RH', label: '', role: 'piano', percussion: false, hidden: false, removed: false, order: 2, lyrics: 0, notes: [{ pitch: 72 }] },
  { index: 3, name: 'Piano LH', scoreName: 'Piano LH', label: '', role: 'piano', percussion: false, hidden: true, removed: false, order: 3, lyrics: 0, notes: [{ pitch: 48 }] },
  { index: 4, name: 'Guitar 1 · Chords', scoreName: 'Guitar 1 · Chords', label: '', role: 'other', percussion: false, hidden: false, removed: false, order: 4, lyrics: 0, notes: [{ pitch: 55 }] },
  { index: 5, name: 'Guitar 2 · Roots', scoreName: 'Guitar 2 · Roots', label: '', role: 'other', percussion: false, hidden: false, removed: false, order: 5, lyrics: 0, notes: [{ pitch: 43 }] },
  { index: 6, name: 'Drums', scoreName: 'Drums', label: '', role: 'other', percussion: true, percussionPart: true, hidden: false, removed: false, order: 6, lyrics: 0, notes: [{ pitch: 36 }] },
];

function makeScore() {
  const tpb = 480;
  return {
    title: '夜空中最亮的星',
    format: 'musicxml',
    tpb,
    totalTicks: tpb * 12,
    durationSec: 6,
    keySignatures: [{ tick: 0, fifths: -3, mode: 'major', label: '1=E♭' }],
    timeSignatures: [{ tick: 0, num: 4, den: 4 }],
    tempos: [{ tick: 0, bpm: 96, usPerBeat: 625000 }],
    measures: [
      { number: 1, startTick: 0, endTick: 1920, num: 4, den: 4, fifths: -3, mode: 'major', bpm: 96, marks: { start: true } },
      { number: 2, startTick: 1920, endTick: 3840, num: 4, den: 4, fifths: -3, mode: 'major', bpm: 96, marks: { end: 2 } },
      { number: 3, startTick: 3840, endTick: 5760, num: 4, den: 4, fifths: -3, mode: 'major', bpm: 96 },
    ],
    tracks: [
      {
        index: 0, name: 'Lead Vocal', role: 'other', percussion: false, channel: 0, program: 52,
        notes: [
          { id: 't0n0', pitch: 63, startTick: 0, durationTicks: 480, endTick: 480, velocity: 90, measure: 1, beat: 1, lyric: '夜' },
          { id: 't0n1', pitch: 67, startTick: 480, durationTicks: 960, endTick: 1440, velocity: 90, measure: 1, beat: 2, lyric: '空' },
          { id: 't0n2', pitch: 70, startTick: 2400, durationTicks: 480, endTick: 2880, velocity: 90, measure: 2, beat: 2, lyric: '星' },
        ],
        lyrics: [
          { tick: 0, endTick: 480, text: '夜', measure: 1, verse: 0, join: true },
          { tick: 480, endTick: 1440, text: '空', measure: 1, verse: 0, join: false },
          { tick: 2400, endTick: 2880, text: '星', measure: 2, verse: 0, join: false },
        ],
      },
      {
        index: 1, name: 'Harmony Vocal', role: 'other', percussion: false, channel: 1, program: 52,
        notes: [
          { id: 't1n0', pitch: 60, startTick: 0, durationTicks: 480, endTick: 480, velocity: 85, measure: 1, beat: 1, lyric: null },
        ],
        lyrics: [],
      },
      {
        index: 2, name: 'Piano RH', role: 'piano', percussion: false, channel: 2, program: 0,
        notes: [
          // Simultaneous chord in bar 1, empty bar 2, overlapping duration in bar 3 clamped cleanly
          { id: 't2n0', pitch: 63, startTick: 0, durationTicks: 1920, endTick: 1920, velocity: 80, measure: 1, beat: 1, lyric: null },
          { id: 't2n1', pitch: 67, startTick: 0, durationTicks: 1920, endTick: 1920, velocity: 80, measure: 1, beat: 1, lyric: null },
          { id: 't2n2', pitch: 70, startTick: 3840, durationTicks: 1920, endTick: 5760, velocity: 80, measure: 3, beat: 1, lyric: null },
          { id: 't2n3', pitch: 75, startTick: 4320, durationTicks: 960, endTick: 5280, velocity: 80, measure: 3, beat: 2, lyric: null },
        ],
        lyrics: [],
      },
      {
        index: 3, name: 'Piano LH', role: 'piano', percussion: false, channel: 3, program: 0,
        notes: [
          { id: 't3n0', pitch: 39, startTick: 0, durationTicks: 1920, endTick: 1920, velocity: 80, measure: 1, beat: 1, lyric: null },
        ],
        lyrics: [],
      },
      {
        index: 4, name: 'Guitar 1 · Chords', role: 'other', percussion: false, channel: 4, program: 24,
        notes: [{ id: 't4n0', pitch: 55, startTick: 0, durationTicks: 480, endTick: 480, velocity: 75, measure: 1, beat: 1, lyric: null }],
        lyrics: [],
      },
      {
        index: 5, name: 'Guitar 2 · Roots', role: 'other', percussion: false, channel: 5, program: 33,
        notes: [{ id: 't5n0', pitch: 43, startTick: 0, durationTicks: 480, endTick: 480, velocity: 75, measure: 1, beat: 1, lyric: null }],
        lyrics: [],
      },
      {
        index: 6, name: 'Drums', role: 'other', percussion: true, channel: 9, program: 0,
        notes: [
          { id: 't6n0', pitch: 36, startTick: 0, durationTicks: 480, endTick: 480, velocity: 100, measure: 1, beat: 1, lyric: null },
          { id: 't6n1', pitch: 38, startTick: 480, durationTicks: 480, endTick: 960, velocity: 95, measure: 1, beat: 2, lyric: null },
        ],
        lyrics: [],
      },
    ],
  };
}

test('EXPORT_PRESETS exposes the exact contract list', () => {
  assert.deepEqual(EXPORT_PRESETS, ['visible', 'all', 'piano', 'vocal-piano-rh', 'vocals']);
});

test('classifiers match screenshot tracks and guard against false positives', () => {
  assert.equal(isVocal(SCREENSHOT_TRACKS[0]), true);
  assert.equal(isVocal(SCREENSHOT_TRACKS[1]), true);
  assert.equal(isPiano(SCREENSHOT_TRACKS[2]), true);
  assert.equal(isPianoRH(SCREENSHOT_TRACKS[2]), true);
  assert.equal(isPianoLH(SCREENSHOT_TRACKS[2]), false);
  assert.equal(isPiano(SCREENSHOT_TRACKS[3]), true);
  assert.equal(isPianoLH(SCREENSHOT_TRACKS[3]), true);
  assert.equal(isPianoRH(SCREENSHOT_TRACKS[3]), false);
  assert.equal(isVocal(SCREENSHOT_TRACKS[4]), false);
  assert.equal(isVocal(SCREENSHOT_TRACKS[5]), false);
  assert.equal(isDrum(SCREENSHOT_TRACKS[6]), true);
  assert.equal(isVocal(SCREENSHOT_TRACKS[6]), false);
  assert.equal(isPiano(SCREENSHOT_TRACKS[6]), false);

  // False-positive guards
  assert.equal(isVocal({ name: 'Synth Lead', role: 'other', lyrics: 0 }), false);
  assert.equal(isVocal({ name: 'Guitar', role: 'other', lyrics: 0 }), false);
  assert.equal(isVocal({ name: 'Bass Guitar', role: 'other', lyrics: 0 }), false);
  assert.equal(isVocal({ name: 'Choir Synth', role: 'other', lyrics: 0 }), false);
  assert.equal(isPianoRH({ name: 'Piano Rhythm', role: 'piano' }), false);
  assert.equal(isPianoRH({ name: 'Rhodes', role: 'other' }), false);
  assert.equal(isPianoRH({ name: 'Guitar RH', role: 'other' }), false);

  // Custom labels take precedence over scoreName/name
  assert.equal(isVocal({ name: 'Track 1', scoreName: 'Track 1', label: 'Lead Vocal', role: 'other', lyrics: 0 }), true);
  assert.equal(isPianoRH({ name: 'Piano', scoreName: 'Piano', label: '右手', role: 'piano' }), true);
  assert.equal(isVocal({ name: 'Voice 1', role: 'other', lyrics: [{ text: 'hi' }] }), true);
});

test('selectPresetIndices handles screenshot set, single piano, multi-piano fallback, removed/hidden, and jianpu copies', () => {
  assert.deepEqual(selectPresetIndices(SCREENSHOT_TRACKS, 'visible'), [0, 1, 2, 4, 5, 6]);
  assert.deepEqual(selectPresetIndices(SCREENSHOT_TRACKS, 'all'), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(selectPresetIndices(SCREENSHOT_TRACKS, 'piano'), [2, 3]);
  assert.deepEqual(selectPresetIndices(SCREENSHOT_TRACKS, 'vocal-piano-rh'), [0, 1, 2]);
  assert.deepEqual(selectPresetIndices(SCREENSHOT_TRACKS, 'vocals'), [0, 1]);

  // Single piano track is included in vocal-piano-rh even without RH label
  const singlePiano = [
    { index: 0, name: 'Soprano', role: 'soprano', order: 0, notes: [{ pitch: 67 }] },
    { index: 1, name: 'Piano', role: 'piano', order: 1, notes: [{ pitch: 55 }] },
  ];
  assert.deepEqual(selectPresetIndices(singlePiano, 'vocal-piano-rh'), [0, 1]);

  // Multi-piano with no RH/LH label picks the piano track with highest median pitch
  const unnamedPianos = [
    { index: 0, name: 'Lead Vocal', role: 'other', order: 0, notes: [{ pitch: 64 }] },
    { index: 1, name: 'Piano 1', role: 'piano', order: 1, notes: [{ pitch: 40 }, { pitch: 45 }, { pitch: 48 }] },
    { index: 2, name: 'Piano 2', role: 'piano', order: 2, notes: [{ pitch: 64 }, { pitch: 67 }, { pitch: 72 }] },
  ];
  assert.deepEqual(selectPresetIndices(unnamedPianos, 'vocal-piano-rh'), [0, 2]);

  // Removed tracks are excluded, hidden tracks only excluded for 'visible', Jianpu copies keep unique tr.index & display order
  const withCopies = [
    { index: 0, name: 'Lead Vocal', scoreName: 'Lead Vocal', role: 'other', order: 2, hidden: true, removed: false, lyrics: 3 },
    { index: 1, name: 'Piano RH', scoreName: 'Piano RH', role: 'piano', order: 0, hidden: false, removed: false },
    { index: 2, name: 'Guitar', scoreName: 'Guitar', role: 'other', order: 1, hidden: false, removed: true },
    { index: 3, name: 'Lead Vocal · Jianpu', scoreName: 'Lead Vocal', role: 'other', order: 3, copyOf: 0, copyNo: 1, jianpu: true, hidden: false, removed: false, lyrics: 3 },
  ];
  assert.deepEqual(selectPresetIndices(withCopies, 'visible'), [1, 3]);
  assert.deepEqual(selectPresetIndices(withCopies, 'all'), [1, 0, 3]);
  assert.deepEqual(selectPresetIndices(withCopies, 'vocals'), [0, 3]);
  assert.deepEqual(selectPresetIndices(withCopies, 'vocal-piano-rh'), [1, 0, 3]);
});

test('exportFilename produces safe ASCII and Unicode/CJK filenames', () => {
  assert.equal(exportFilename('My Song!', [], 'svg', 'vocal-piano-rh'), 'my-song-vocal-piano-rh.svg');
  assert.equal(exportFilename('夜空中最亮的星', [], '.musicxml', 'vocals'), '夜空中最亮的星-vocals.musicxml');
  assert.equal(exportFilename('!!!', [{ label: 'Lead Vocal' }], 'svg', ''), 'sheet-lead-vocal.svg');
  assert.equal(exportFilename('', [], 'svg', ''), 'sheet.svg');
});

test('filterScoreForExport resolves jianpu copies, preserves measures, strips lyrics when false, and never mutates score', () => {
  const score = makeScore();
  const origLyric = score.tracks[0].notes[0].lyric;
  const selected = [
    { index: 7, copyOf: 0, copyNo: 1, label: '', color: '#f472b6', jianpu: true },
    { index: 2, copyOf: null, copyNo: 0, label: 'RH Custom', color: '#94a3b8' },
  ];
  const filtered = filterScoreForExport(score, selected, { lang: 'zh', showLyrics: false });
  assert.equal(filtered.measures.length, 3);
  assert.equal(filtered.tracks.length, 2);
  assert.equal(filtered.tracks[0].jianpu, true);
  assert.equal(filtered.tracks[0].notes.length, 3);
  assert.equal(filtered.tracks[0].lyrics.length, 0);
  assert.equal(filtered.tracks[0].notes[0].lyric, null);
  assert.equal(filtered.tracks[1].label, 'RH Custom');
  assert.equal(score.tracks[0].notes[0].lyric, origLyric);
  assert.equal(score.tracks[0].lyrics.length, 3);
});

test('serializeMusicXml round-trips cleanly through parseScoreBuffer including CJK lyrics, percussion, repeats, and jianpu dedup', async () => {
  const score = makeScore();
  const selected = [
    { index: 0, copyOf: null, copyNo: 0, label: '', color: '#f472b6' },
    { index: 7, copyOf: 0, copyNo: 1, label: '', color: '#38bdf8', jianpu: true }, // duplicate of Lead Vocal
    { index: 2, copyOf: null, copyNo: 0, label: '', color: '#94a3b8' },
    { index: 6, copyOf: null, copyNo: 0, label: '', color: '#fbbf24' },
  ];
  const xml = serializeMusicXml(score, selected, { lang: 'en', showLyrics: true, transpose: -3 });
  assert.match(xml, /<score-partwise version="3\.1">/);
  assert.match(xml, /<midi-channel>10<\/midi-channel>/);
  assert.match(xml, /<clef><sign>percussion<\/sign><\/clef>/);
  assert.match(xml, /<unpitched>/);
  assert.match(xml, /<chord\/>/);
  assert.match(xml, /<repeat direction="forward"\/>/);
  assert.match(xml, /<repeat direction="backward" times="2"\/>/);

  const parsed = await parseScoreBuffer(enc(xml), 'exported.musicxml');
  assert.equal(parsed.title, '夜空中最亮的星');
  assert.equal(parsed.tracks.length, 3); // jianpu duplicate omitted
  assert.deepEqual(parsed.tracks.map((t) => t.name), ['Lead Vocal', 'Piano RH', 'Drums']);
  assert.equal(parsed.keySignatures[0].fifths, -3);
  assert.equal(parsed.measures.length, 3);
  assert.deepEqual(parsed.measures[0].marks, { start: true });
  assert.deepEqual(parsed.measures[1].marks, { end: 2 });
  assert.deepEqual(parsed.tracks[0].notes.map((n) => n.pitch), [63, 67, 70]);
  assert.deepEqual(parsed.tracks[0].lyrics.map((l) => l.text), ['夜', '空', '星']);
  assert.deepEqual(parsed.tracks[1].notes.map((n) => n.pitch), [63, 67, 70, 75]);
  assert.equal(parsed.tracks[1].notes[2].durationTicks, 480); // clamped so bar 3 does not overlap
  assert.equal(parsed.tracks[2].percussion, true);
  assert.equal(parsed.tracks[2].channel, 9);
  assert.deepEqual(parsed.tracks[2].notes.map((n) => n.pitch), [36, 38]);

  // Jianpu-only selection exports its source track's notes; showLyrics: false omits lyrics
  const jpOnlyXml = serializeMusicXml(
    score,
    [{ index: 7, copyOf: 0, copyNo: 1, label: '', color: '#38bdf8', jianpu: true }],
    { lang: 'en', showLyrics: false },
  );
  assert.doesNotMatch(jpOnlyXml, /<lyric/);
  const jpParsed = await parseScoreBuffer(enc(jpOnlyXml), 'jp.musicxml');
  assert.equal(jpParsed.tracks.length, 1);
  assert.equal(jpParsed.tracks[0].name, 'Lead Vocal');
  assert.deepEqual(jpParsed.tracks[0].notes.map((n) => n.pitch), [63, 67, 70]);
  assert.equal(jpParsed.tracks[0].lyrics.length, 0);
});
