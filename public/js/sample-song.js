// 16-measure SATB + Piano arrangement of "Amazing Grace" in G major (3/4, ♩=84)
// Divisions = 4 per quarter note (12 divisions per 3/4 measure).

const NOTE_RE = /^([A-G])([#b]?)(-?\d)$/;

function parseNoteName(tok) {
  const m = NOTE_RE.exec(tok);
  return {
    step: m[1],
    alter: m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0,
    octave: Number(m[3]),
  };
}

function noteXml(pitchStr, dur, type, dot, lyric, chord = false, staff = null) {
  const parts = ['      <note>'];
  if (chord) parts.push('        <chord/>');
  if (pitchStr === 'R') {
    parts.push('        <rest/>');
  } else {
    const p = parseNoteName(pitchStr);
    parts.push('        <pitch>');
    parts.push(`          <step>${p.step}</step>`);
    if (p.alter) parts.push(`          <alter>${p.alter}</alter>`);
    parts.push(`          <octave>${p.octave}</octave>`);
    parts.push('        </pitch>');
  }
  parts.push(`        <duration>${dur}</duration>`);
  parts.push(`        <type>${type}</type>`);
  if (dot) parts.push('        <dot/>');
  if (staff) parts.push(`        <staff>${staff}</staff>`);
  if (lyric && !chord) {
    const [text, syl] = Array.isArray(lyric) ? lyric : [lyric, 'single'];
    parts.push('        <lyric number="1">');
    parts.push(`          <syllabic>${syl}</syllabic>`);
    parts.push(`          <text>${text}</text>`);
    parts.push('        </lyric>');
  }
  parts.push('      </note>');
  return parts.join('\n');
}

function durMeta(d) {
  if (d === 12) return ['half', true];
  if (d === 8) return ['half', false];
  if (d === 6) return ['quarter', true];
  if (d === 4) return ['quarter', false];
  if (d === 2) return ['eighth', false];
  return ['quarter', false];
}

// Each bar: array of [pitchOrArray, durDivs, lyric?]
// Voices share the choir text across all 16 measures.
const SOPRANO = [
  [['R', 8], ['D4', 4, ['A', 'begin']]],
  [['G4', 8, ['maz', 'middle']], ['B4', 2, ['ing', 'end']], ['G4', 2]],
  [['B4', 8, 'grace,'], ['A4', 4, 'how']],
  [['G4', 8, 'sweet'], ['E4', 4, 'the']],
  [['D4', 8, 'sound,'], ['D4', 4, 'that']],
  [['G4', 8, 'saved'], ['B4', 2, 'a'], ['G4', 2]],
  [['B4', 8, 'wretch'], ['A4', 4, 'like']],
  [['D5', 8, 'me!'], ['B4', 4, 'I']],
  [['D5', 8, 'once'], ['B4', 4, 'was']],
  [['G4', 8, 'lost,'], ['D4', 4, 'but']],
  [['E4', 8, 'now'], ['G4', 2, 'am'], ['E4', 2]],
  [['D4', 8, 'found,'], ['D4', 4, 'was']],
  [['G4', 8, 'blind,'], ['B4', 2, 'but'], ['G4', 2]],
  [['B4', 8, 'now'], ['A4', 4, 'I']],
  [['G4', 12, 'see.']],
  [['G4', 8, ['A', 'begin']], ['G4', 4, ['men.', 'end']]],
];

const ALTO = [
  [['R', 8], ['B3', 4, ['A', 'begin']]],
  [['D4', 8, ['maz', 'middle']], ['D4', 4, ['ing', 'end']]],
  [['D4', 8, 'grace,'], ['F#4', 4, 'how']],
  [['E4', 8, 'sweet'], ['C4', 4, 'the']],
  [['B3', 8, 'sound,'], ['B3', 4, 'that']],
  [['D4', 8, 'saved'], ['D4', 4, 'a']],
  [['D4', 8, 'wretch'], ['E4', 4, 'like']],
  [['F#4', 8, 'me!'], ['G4', 4, 'I']],
  [['G4', 8, 'once'], ['G4', 4, 'was']],
  [['D4', 8, 'lost,'], ['B3', 4, 'but']],
  [['C4', 8, 'now'], ['C4', 4, 'am']],
  [['B3', 8, 'found,'], ['B3', 4, 'was']],
  [['D4', 8, 'blind,'], ['D4', 4, 'but']],
  [['D4', 8, 'now'], ['C4', 4, 'I']],
  [['B3', 12, 'see.']],
  [['E4', 8, ['A', 'begin']], ['D4', 4, ['men.', 'end']]],
];

const TENOR = [
  [['R', 8], ['G3', 4, ['A', 'begin']]],
  [['B3', 8, ['maz', 'middle']], ['G3', 4, ['ing', 'end']]],
  [['G3', 8, 'grace,'], ['C4', 4, 'how']],
  [['B3', 8, 'sweet'], ['G3', 4, 'the']],
  [['G3', 8, 'sound,'], ['G3', 4, 'that']],
  [['B3', 8, 'saved'], ['G3', 4, 'a']],
  [['G3', 8, 'wretch'], ['C4', 4, 'like']],
  [['A3', 8, 'me!'], ['D4', 4, 'I']],
  [['B3', 8, 'once'], ['D4', 4, 'was']],
  [['B3', 8, 'lost,'], ['G3', 4, 'but']],
  [['G3', 8, 'now'], ['G3', 4, 'am']],
  [['G3', 8, 'found,'], ['G3', 4, 'was']],
  [['B3', 8, 'blind,'], ['G3', 4, 'but']],
  [['G3', 8, 'now'], ['F#3', 4, 'I']],
  [['G3', 12, 'see.']],
  [['C4', 8, ['A', 'begin']], ['B3', 4, ['men.', 'end']]],
];

const BASS = [
  [['R', 8], ['G2', 4, ['A', 'begin']]],
  [['G2', 8, ['maz', 'middle']], ['G2', 4, ['ing', 'end']]],
  [['G2', 8, 'grace,'], ['D3', 4, 'how']],
  [['E3', 8, 'sweet'], ['C3', 4, 'the']],
  [['G2', 8, 'sound,'], ['G2', 4, 'that']],
  [['G2', 8, 'saved'], ['B2', 4, 'a']],
  [['G2', 8, 'wretch'], ['A2', 4, 'like']],
  [['D3', 8, 'me!'], ['G2', 4, 'I']],
  [['G2', 8, 'once'], ['G2', 4, 'was']],
  [['G2', 8, 'lost,'], ['B2', 4, 'but']],
  [['C3', 8, 'now'], ['C3', 4, 'am']],
  [['G2', 8, 'found,'], ['G2', 4, 'was']],
  [['G2', 8, 'blind,'], ['B2', 4, 'but']],
  [['D3', 8, 'now'], ['D3', 4, 'I']],
  [['G2', 12, 'see.']],
  [['C3', 8, ['A', 'begin']], ['G2', 4, ['men.', 'end']]],
];

// Gentle rolling choir piano accompaniment (3 quarter beats per bar: bass root + warm upper chord)
const PIANO = [
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['D3', 'G3', 'B3'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['G3', 'B3', 'D4'], 4]],
  [['G2', 4], [['G3', 'B3', 'D4'], 4], [['D3', 'F#3', 'A3', 'D4'], 4]],
  [['E2', 4], [['E3', 'G3', 'B3'], 4], [['C3', 'E3', 'G3', 'C4'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['D3', 'G3', 'B3'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['B2', 'G3', 'B3', 'D4'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['A2', 'E3', 'A3', 'C4'], 4]],
  [['D2', 4], [['D3', 'F#3', 'A3', 'D4'], 4], [['G2', 'D3', 'G3', 'B3'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3', 'D4'], 4], [['G3', 'B3', 'D4'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['B2', 'D3', 'G3'], 4]],
  [['C2', 4], [['C3', 'E3', 'G3', 'C4'], 4], [['C3', 'E3', 'G3'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['D3', 'G3', 'B3'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['B2', 'G3', 'B3'], 4]],
  [['D2', 4], [['D3', 'G3', 'B3'], 4], [['D3', 'F#3', 'A3', 'C4'], 4]],
  [['G2', 4], [['D3', 'G3', 'B3'], 4], [['G3', 'B3', 'D4'], 4]],
  [['C2', 4], [['C3', 'E3', 'G3', 'C4'], 4], [['G2', 'D3', 'G3', 'B3'], 4]],
];

const ZH_LYRICS = [
  [null, '奇'],
  ['异', '恩', null],
  ['典，', '何'],
  ['等', '甘'],
  ['甜，', '我'],
  ['罪', '已', null],
  ['得', '赦'],
  ['免！', '前'],
  ['我', '失'],
  ['丧，', '今'],
  ['被', '寻', null],
  ['回，', '瞎'],
  ['眼', '今', null],
  ['得', '看'],
  ['见。'],
  ['阿', '们。'],
];

const ZH_PART_NAMES = { P1: '女高音', P2: '女低音', P3: '男高音', P4: '男低音', P5: '钢琴' };

function applyZhLyrics(bars) {
  return bars.map((events, mi) => {
    const words = ZH_LYRICS[mi] || [];
    let wi = 0;
    return events.map(([p, d, enLyr]) => {
      if (enLyr == null) return [p, d];
      while (wi < words.length && words[wi] == null) wi++;
      const zh = words[wi++];
      return zh ? [p, d, zh] : [p, d];
    });
  });
}

const PARTS = [
  { id: 'P1', name: 'Soprano', clef: ['G', 2], bars: SOPRANO },
  { id: 'P2', name: 'Alto', clef: ['G', 2], bars: ALTO },
  { id: 'P3', name: 'Tenor', clef: ['F', 4], bars: TENOR },
  { id: 'P4', name: 'Bass', clef: ['F', 4], bars: BASS },
  { id: 'P5', name: 'Piano', clef: ['G', 2], bars: PIANO },
];

export function getDemoMusicXML(variant = 'en') {
  const isZh = String(variant || '').toLowerCase().startsWith('zh');
  const title = isZh ? '奇异恩典（四声部合唱 + 钢琴）' : 'Amazing Grace (SATB Choir + Piano)';
  const partList = PARTS.map(
    (p) => `    <score-part id="${p.id}">\n      <part-name>${isZh ? ZH_PART_NAMES[p.id] : p.name}</part-name>\n    </score-part>`
  ).join('\n');

  const partBodies = PARTS.map((part, pi) => {
    const bars = isZh && part.id !== 'P5' ? applyZhLyrics(part.bars) : part.bars;
    const measures = bars
      .map((events, mi) => {
        const lines = [`    <measure number="${mi + 1}">`];
        if (mi === 0) {
          lines.push(
            '      <attributes>',
            '        <divisions>4</divisions>',
            '        <key><fifths>1</fifths><mode>major</mode></key>',
            '        <time><beats>3</beats><beat-type>4</beat-type></time>',
            `        <clef><sign>${part.clef[0]}</sign><line>${part.clef[1]}</line></clef>`,
            '      </attributes>'
          );
          if (pi === 0) {
            lines.push(
              '      <direction placement="above">',
              '        <direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>84</per-minute></metronome></direction-type>',
              '        <sound tempo="84"/>',
              '      </direction>'
            );
          }
        }
        for (const [pitchOrChord, dur, lyric] of events) {
          const [type, dot] = durMeta(dur);
          if (Array.isArray(pitchOrChord)) {
            pitchOrChord.forEach((p, ci) => lines.push(noteXml(p, dur, type, dot, null, ci > 0)));
          } else {
            lines.push(noteXml(pitchOrChord, dur, type, dot, lyric, false));
          }
        }
        lines.push('    </measure>');
        return lines.join('\n');
      })
      .join('\n');
    return `  <part id="${part.id}">\n${measures}\n  </part>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work>
    <work-title>${title}</work-title>
  </work>
  <part-list>
${partList}
  </part-list>
${partBodies}
</score-partwise>
`;
}

export function createDemoScoreBuffer(variant = 'en') {
  const isZh = String(variant || '').toLowerCase().startsWith('zh');
  const bytes = new TextEncoder().encode(getDemoMusicXML(isZh ? 'zh' : 'en'));
  return {
    buffer: bytes.buffer,
    name: isZh ? 'Choir Demo — 奇异恩典.musicxml' : 'Choir Demo — Amazing Grace.musicxml',
  };
}
