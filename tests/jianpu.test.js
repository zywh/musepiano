import test from 'node:test';
import assert from 'node:assert/strict';
import { formatJianpuDuration, formatJianpuKey, pitchToJianpu } from '../public/js/jianpu.js';

test('pitchToJianpu maps diatonic degrees accurately across major keys', () => {
  // 1=C (fifths=0, tonicMidi=60)
  assert.deepEqual(pitchToJianpu(60, 0), { degree: 1, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(62, 0), { degree: 2, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(64, 0), { degree: 3, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(65, 0), { degree: 4, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(67, 0), { degree: 5, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(69, 0), { degree: 6, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(71, 0), { degree: 7, acc: '', octaves: 0 });

  // 1=G (fifths=1, tonicMidi=67)
  assert.deepEqual(pitchToJianpu(67, 1), { degree: 1, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(66, 1), { degree: 7, acc: '', octaves: -1 });
  assert.deepEqual(pitchToJianpu(74, 1), { degree: 5, acc: '', octaves: 0 });

  // 1=F (fifths=-1, tonicMidi=65)
  assert.deepEqual(pitchToJianpu(65, -1), { degree: 1, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(70, -1), { degree: 4, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(64, -1), { degree: 7, acc: '', octaves: -1 });

  // 1=D (fifths=2, tonicMidi=62)
  assert.deepEqual(pitchToJianpu(62, 2), { degree: 1, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(66, 2), { degree: 3, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(61, 2), { degree: 7, acc: '', octaves: -1 });

  // 1=B♭ (fifths=-2, tonicMidi=58)
  assert.deepEqual(pitchToJianpu(58, -2), { degree: 1, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(63, -2), { degree: 4, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(70, -2), { degree: 1, acc: '', octaves: 1 });

  // 1=E♭ (fifths=-3, tonicMidi=63)
  assert.deepEqual(pitchToJianpu(63, -3), { degree: 1, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(68, -3), { degree: 4, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(70, -3), { degree: 5, acc: '', octaves: 0 });

  // 1=F♯ (fifths=6, tonicMidi=66)
  assert.deepEqual(pitchToJianpu(66, 6), { degree: 1, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(65, 6), { degree: 7, acc: '', octaves: -1 });
  assert.deepEqual(pitchToJianpu(73, 6), { degree: 5, acc: '', octaves: 0 });
});

test('pitchToJianpu handles low/mid/high octaves and A/Bb anchor cleanly', () => {
  // C major: low G3, mid C4, high C5, very high E6
  assert.deepEqual(pitchToJianpu(55, 0), { degree: 5, acc: '', octaves: -1 });
  assert.deepEqual(pitchToJianpu(48, 0), { degree: 1, acc: '', octaves: -1 });
  assert.deepEqual(pitchToJianpu(72, 0), { degree: 1, acc: '', octaves: 1 });
  assert.deepEqual(pitchToJianpu(88, 0), { degree: 3, acc: '', octaves: 2 });

  // A major (tonicPc=9 >= 8 -> tonicMidi=57 A3)
  assert.deepEqual(pitchToJianpu(57, 3), { degree: 1, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(64, 3), { degree: 5, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(69, 3), { degree: 1, acc: '', octaves: 1 });
});

test('pitchToJianpu prefers sharps for fifths >= 0 and flats for fifths < 0', () => {
  // Sharp keys (C, G)
  assert.deepEqual(pitchToJianpu(61, 0), { degree: 1, acc: '♯', octaves: 0 });
  assert.deepEqual(pitchToJianpu(66, 0), { degree: 4, acc: '♯', octaves: 0 });
  assert.deepEqual(pitchToJianpu(68, 0), { degree: 5, acc: '♯', octaves: 0 }); // raised 5 in A minor
  assert.deepEqual(pitchToJianpu(72, 1), { degree: 4, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(73, 1), { degree: 4, acc: '♯', octaves: 0 });

  // Flat keys (F, Bb)
  assert.deepEqual(pitchToJianpu(66, -1), { degree: 2, acc: '♭', octaves: 0 });
  assert.deepEqual(pitchToJianpu(71, -1), { degree: 5, acc: '♭', octaves: 0 });
  assert.deepEqual(pitchToJianpu(68, -2), { degree: 7, acc: '♭', octaves: 0 });
});

test('pitchToJianpu keeps degree invariant under transposition', () => {
  // C major melody shifted up +2 (D major), +7 (G major), -2 (B♭ major after octave anchor)
  const melodyC = [60, 62, 64, 65, 67, 69, 71, 72];
  const expected = [1, 2, 3, 4, 5, 6, 7, 1];
  for (const [semitones, fifths] of [[0, 0], [2, 2], [7, 1], [-2, -2], [-5, 1], [6, 6]]) {
    assert.deepEqual(
      melodyC.map((p) => pitchToJianpu(p + semitones, fifths).degree),
      expected,
      `transpose ${semitones} (fifths=${fifths})`,
    );
  }
});

test('minor mode keeps 1 on the major tonic and formatJianpuKey prints relative 6', () => {
  assert.equal(formatJianpuKey(0, 'major'), '1=C');
  assert.equal(formatJianpuKey(1, 'major'), '1=G');
  assert.equal(formatJianpuKey(-1, 'major'), '1=F');
  assert.equal(formatJianpuKey(2, 'major'), '1=D');
  assert.equal(formatJianpuKey(-2, 'major'), '1=B♭');
  assert.equal(formatJianpuKey(-3, 'major'), '1=E♭');
  assert.equal(formatJianpuKey(6, 'major'), '1=F♯');
  assert.equal(formatJianpuKey(-6, 'major'), '1=G♭');
  assert.equal(formatJianpuKey(7, 'major'), '1=C♯');
  assert.equal(formatJianpuKey(-7, 'major'), '1=C♭');

  // Minor mode
  assert.equal(formatJianpuKey(0, 'minor'), '1=C (6=A)');
  assert.equal(formatJianpuKey(1, 'minor'), '1=G (6=E)');
  assert.equal(formatJianpuKey(-1, 'minor'), '1=F (6=D)');
  assert.equal(formatJianpuKey(-2, 'minor'), '1=B♭ (6=G)');
  assert.equal(formatJianpuKey(3, 'minor'), '1=A (6=F♯)');
  assert.equal(formatJianpuKey(6, 'minor'), '1=F♯ (6=D♯)');

  // In A minor (fifths=0), A4=6, E4=3, C4=1
  assert.equal(pitchToJianpu(69, 0).degree, 6);
  assert.equal(pitchToJianpu(64, 0).degree, 3);
  assert.equal(pitchToJianpu(60, 0).degree, 1);
  // In D minor (fifths=-1), D4=6, A4=3, F4=1
  assert.deepEqual(pitchToJianpu(62, -1), { degree: 6, acc: '', octaves: -1 });
  assert.deepEqual(pitchToJianpu(69, -1), { degree: 3, acc: '', octaves: 0 });
  assert.deepEqual(pitchToJianpu(65, -1), { degree: 1, acc: '', octaves: 0 });
});

test('formatJianpuDuration handles whole, dotted half, half, dotted quarter, quarter, 8th, 16th, and beat-only rests', () => {
  assert.deepEqual(formatJianpuDuration(4, 'whole', 0), { beams: 0, dot: false, dashes: 3 });
  assert.deepEqual(formatJianpuDuration(3, 'half', 1), { beams: 0, dot: false, dashes: 2 });
  assert.deepEqual(formatJianpuDuration(2, 'half', 0), { beams: 0, dot: false, dashes: 1 });
  assert.deepEqual(formatJianpuDuration(1.5, 'quarter', 1), { beams: 0, dot: true, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(1, 'quarter', 0), { beams: 0, dot: false, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(0.75, 'eighth', 1), { beams: 1, dot: true, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(0.5, 'eighth', 0), { beams: 1, dot: false, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(0.25, '16th', 0), { beams: 2, dot: false, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(0.125, '32nd', 0), { beams: 3, dot: false, dashes: 0 });

  // Beat-only fallback (e.g. rests/untyped durations)
  assert.deepEqual(formatJianpuDuration(4), { beams: 0, dot: false, dashes: 3 });
  assert.deepEqual(formatJianpuDuration(3), { beams: 0, dot: false, dashes: 2 });
  assert.deepEqual(formatJianpuDuration(2), { beams: 0, dot: false, dashes: 1 });
  assert.deepEqual(formatJianpuDuration(1.5), { beams: 0, dot: true, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(1), { beams: 0, dot: false, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(0.75), { beams: 1, dot: true, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(0.5), { beams: 1, dot: false, dashes: 0 });
  assert.deepEqual(formatJianpuDuration(0.25), { beams: 2, dot: false, dashes: 0 });
});

function makeStubEl(tag) {
  const attrs = {};
  const classes = new Set();
  const children = [];
  const el = {
    tagName: tag, attrs, children, dataset: {},
    style: { setProperty(k, v) { this[k] = v; } },
    textContent: '',
    clientWidth: 1000, clientHeight: 600, offsetHeight: 40,
    scrollLeft: 0, scrollTop: 0, scrollHeight: 600,
    get className() { return [...classes].join(' '); },
    set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach((x) => classes.add(x)); },
    classList: {
      add(...c) { c.forEach((x) => classes.add(x)); },
      remove(...c) { c.forEach((x) => classes.delete(x)); },
      toggle(x, f) { if (f === undefined ? !classes.has(x) : f) classes.add(x); else classes.delete(x); },
      contains(x) { return classes.has(x); },
    },
    setAttribute(k, v) { attrs[k] = String(v); if (k === 'class') el.className = v; },
    getAttribute(k) { return attrs[k]; },
    appendChild(c) { children.push(c); return c; },
    append(...cs) { children.push(...cs); },
    insertBefore(c, ref) { const i = children.indexOf(ref); if (i >= 0) children.splice(i, 0, c); else children.push(c); return c; },
    replaceChildren(...cs) { children.length = 0; children.push(...cs); },
    remove() {},
    addEventListener() {},
    removeEventListener() {},
    querySelector(sel) {
      const cls = sel.slice(1);
      for (const c of children) {
        if (c.classList?.contains(cls)) return c;
        const found = c.querySelector?.(sel);
        if (found) return found;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const cls = sel.slice(1);
      for (const c of children) {
        if (c.classList?.contains(cls)) out.push(c);
        if (c.querySelectorAll) out.push(...c.querySelectorAll(sel));
      }
      return out;
    },
    get innerHTML() { return ''; },
    set innerHTML(v) { if (v === '') children.length = 0; },
    getContext() { return { font: '', measureText: (s) => ({ width: String(s).length * 7 }) }; },
  };
  return el;
}

test('ScoreRenderer renders multi-beat rests as repeated 0s, connects 32nd underlines, and fits mid-song key changes', async () => {
  const prevDoc = globalThis.document;
  const prevStyle = globalThis.getComputedStyle;
  globalThis.document = { createElement: (t) => makeStubEl(t), createElementNS: (_, t) => makeStubEl(t) };
  globalThis.getComputedStyle = () => ({ paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' });
  try {
    const { ScoreRenderer } = await import('../public/js/notation.js');
    const container = makeStubEl('div');
    const renderer = new ScoreRenderer(container);
    renderer.setScore({
      title: 'Jianpu Check',
      tpb: 480,
      keySignatures: [{ fifths: 0, mode: 'major' }],
      timeSignatures: [{ num: 4, den: 4 }],
      tempos: [{ bpm: 90 }],
      measures: [
        { number: 1, startTick: 0, endTick: 1920, num: 4, den: 4, fifths: 0, mode: 'major', bpm: 90 },
        { number: 2, startTick: 1920, endTick: 3840, num: 4, den: 4, fifths: 6, mode: 'minor', bpm: 90 },
      ],
      tracks: [{
        index: 0, name: 'Melody', role: 'soprano',
        notes: [
          { id: 'h1', pitch: 60, startTick: 1920, durationTicks: 960, endTick: 2880, measure: 2 },
        ],
        lyrics: [],
      }],
    });
    renderer.setOptions({
      trackFilter: 'all',
      parts: [{ index: 1, copyOf: 0, copyNo: 1, label: 'Melody · 简谱', color: '#e2bc63', jianpu: true }],
    });

    // Bar 1 whole rest = 4 zeros, no dashes; bar 2 trailing half rest = 2 zeros, no dashes
    const rests = container.querySelectorAll('.jianpu-rest');
    assert.equal(rests.length, 2);
    assert.deepEqual(rests[0].querySelectorAll('.jianpu-digit').map((e) => e.textContent), ['0', '0', '0', '0']);
    assert.equal(rests[0].querySelectorAll('.jianpu-dash').length, 0);
    assert.deepEqual(rests[1].querySelectorAll('.jianpu-digit').map((e) => e.textContent), ['0', '0']);
    assert.equal(rests[1].querySelectorAll('.jianpu-dash').length, 0);

    // Bar 2 mid-song key change (timeW === 0) fits cleanly inside bar.lead
    const keyText = formatJianpuKey(6, 'minor');
    assert.ok(6 + keyText.length * 6.8 + 10 <= renderer._strip.layout.bars[1].lead + 1e-6);

    // Direct check for 32nd-note 3rd underline connector
    const parent = makeStubEl('g');
    const evs = [
      { kind: 'note', startTick: 0, beatOffset: 0, notes: [{ id: 'a', pitch: 60 }], rhythm: { beats: 0.125, type: '32nd', dots: 0 } },
      { kind: 'note', startTick: 60, beatOffset: 0.125, notes: [{ id: 'b', pitch: 62 }], rhythm: { beats: 0.125, type: '32nd', dots: 0 } },
    ];
    renderer._renderJianpuMeasureEvents(parent, [], evs, { number: 1, fifths: 0 }, { startTick: 0, endTick: 1920, lead: 0, room: 144, width: 176 }, 0, { top: -14, bottom: 6, lyrics: false });
    const level3 = parent.children.filter((c) => c.tagName === 'line' && c.getAttribute('y1') === '12' && c.getAttribute('y2') === '12');
    assert.equal(level3.length, 1);
    assert.ok(Number(level3[0].getAttribute('x2')) > Number(level3[0].getAttribute('x1')) + 12);
  } finally {
    globalThis.document = prevDoc;
    globalThis.getComputedStyle = prevStyle;
  }
});

test('score display buttons follow Setup and can restore the last hidden part independently of its source', async (ctx) => {
  const prevDoc = globalThis.document;
  const prevStyle = globalThis.getComputedStyle;
  ctx.after(() => {
    globalThis.document = prevDoc;
    globalThis.getComputedStyle = prevStyle;
  });
  globalThis.document = { createElement: makeStubEl, createElementNS: (_, tag) => makeStubEl(tag) };
  globalThis.getComputedStyle = () => ({ paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' });

  const { ScoreRenderer } = await import('../public/js/notation.js');
  const container = makeStubEl('div');
  const changes = [];
  const renderer = new ScoreRenderer(container, { onPartDisplay: (index, hidden) => changes.push([index, hidden]) });
  renderer.setScore({
    tpb: 480,
    measures: [{ number: 1, startTick: 0, endTick: 1920, num: 4, den: 4 }],
    tracks: [{ index: 0, name: 'Voice', notes: [{ id: 'a', pitch: 60, startTick: 0, durationTicks: 480, measure: 1 }] }],
  });
  const staff = { index: 0, displayIndex: 2, label: 'Copy' };
  const jianpu = { index: 1, copyOf: 0, jianpu: true, label: 'Digits' };
  const button = (name) => container.querySelectorAll('.score-part-toggle').find((b) => b.children[0].textContent === name);
  renderer.setOptions({ trackFilter: 'all', parts: [staff, jianpu] });
  button('Copy').onclick();
  assert.deepEqual(changes.pop(), [2, true]);

  renderer.setOptions({ parts: [jianpu], hiddenParts: [{ ...staff, position: 0 }] });
  assert.equal(button('Copy').getAttribute('aria-expanded'), 'false');
  assert.equal(button('Digits').getAttribute('aria-expanded'), 'true');
  assert.ok(parseFloat(button('Copy').style.top) < parseFloat(button('Digits').style.top));
  assert.equal(container.querySelector('.score-part-controls'), null);
  renderer.setOptions({ hiddenParts: [{ ...staff, position: 1 }] });
  assert.ok(parseFloat(button('Copy').style.top) > parseFloat(button('Digits').style.top));
  button('Digits').onclick();
  assert.deepEqual(changes.pop(), [1, true]);

  renderer.setOptions({ parts: [], hiddenParts: [staff, jianpu] });
  assert.ok(container.querySelector('.score-empty'));
  button('Digits').onclick();
  assert.deepEqual(changes.pop(), [1, false]);
  renderer.setOptions({ parts: [staff, jianpu], hiddenParts: [] });
  assert.equal(container.querySelector('.score-part-controls'), null);
  assert.equal(container.querySelectorAll('.score-part-toggle').length, 2);
  renderer.updatePlayhead({ tick: 10, measure: 1, activeNoteIds: ['a'], playing: true });
  assert.equal(container.querySelectorAll('.is-active').length, 2);
  assert.deepEqual(renderer.highlightState().highlightedNoteIds, ['a']);
  renderer.setHighlights(false);
  assert.equal(container.querySelectorAll('.is-active').length, 0);
  assert.equal(renderer.highlightState().highlightedMeasure, null);
  renderer.setHighlights(true);
  assert.equal(renderer.highlightState().highlightedMeasure, 1);
  assert.equal(container.querySelectorAll('.is-active').length, 2);
});

test('each pitch in a chord can be focused and heard without seeking, in staff and numbered notation', async (ctx) => {
  const prevDoc = globalThis.document;
  const prevStyle = globalThis.getComputedStyle;
  ctx.after(() => {
    globalThis.document = prevDoc;
    globalThis.getComputedStyle = prevStyle;
  });
  globalThis.document = { createElement: makeStubEl, createElementNS: (_, tag) => makeStubEl(tag) };
  globalThis.getComputedStyle = () => ({ paddingLeft: '0', paddingRight: '0', paddingTop: '0', paddingBottom: '0' });
  const { ScoreRenderer } = await import('../public/js/notation.js');
  const played = [];
  const renderer = new ScoreRenderer(makeStubEl('div'), {
    onNoteClick: (pitch) => played.push(pitch),
    onMeasureClick: () => assert.fail('a note click sought to the bar'),
    onFocusRequest: () => assert.fail('two notes opened reading mode'),
  });
  renderer.setScore({
    tpb: 480,
    measures: [{ number: 1, startTick: 0, endTick: 1920, num: 4, den: 4, fifths: -1 }],
    tracks: [{ index: 0, name: 'Voice', notes: [65, 70].map((pitch) => ({
      id: String(pitch), pitch, startTick: 0, durationTicks: 480, measure: 1,
    })) }],
  });
  renderer.setOptions({ trackFilter: 'all', parts: [{ index: 0 }, { index: 1, copyOf: 0, jianpu: true }] });
  const targets = renderer.container.querySelectorAll('.score-pitch');
  assert.equal(targets.length, 4);
  let focused;
  for (const el of targets) {
    el.dataset.pitch = el.getAttribute('data-pitch');
    el.dataset.previewId = el.getAttribute('data-preview-id');
    el.getClientRects = () => [{}];
    el.focus = () => { focused = el; };
    el.closest = (selector) => selector === '.score-pitch' ? el : null;
    if (el.dataset.pitch === '70') {
      assert.match(el.getAttribute('aria-label'), /B♭4/);
      assert.equal(el.getAttribute('data-note-name'), 'B♭4');
    }
    renderer._onPress({ target: el });
    renderer._onClick({ target: renderer.container, detail: 1 });
    assert.equal(focused, el);
  }
  assert.deepEqual(played, [70, 65, 65, 70]);
  renderer.previewNote('65');
  assert.equal(played.at(-1), 65);
  assert.throws(() => renderer.previewNote('unknown'), /note ID/);

  // A piano key selects an individual chord tone in both representations.
  const matches = () => renderer.container.querySelectorAll('.is-key-match').map((el) => el.getAttribute('data-pitch'));
  renderer.setPreviewPitch(70);
  assert.deepEqual(matches(), ['70', '70']);
  assert.deepEqual(renderer.highlightState().matchingNoteIds, ['70']);
  renderer.updatePlayhead({ tick: 10, measure: 1, activeNoteIds: ['65'], playing: true });
  assert.deepEqual(renderer.highlightState().highlightedNoteIds, ['65']);
  assert.deepEqual(matches(), ['70', '70']);
  renderer.setOptions({ lang: 'zh' });
  assert.deepEqual(matches(), ['70', '70']);
  renderer.setPreviewPitch(58);
  assert.deepEqual(matches(), []);
  renderer.setPreviewPitch(65);
  assert.deepEqual(matches(), ['65', '65']);
  renderer.setPreviewPitch(null);
  assert.deepEqual(matches(), []);
  assert.equal(renderer.highlightState().previewPitch, null);
});
