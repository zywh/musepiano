// Where a line of lyrics may be broken without cutting through a word.

export const isCJK = (c) => /[\u2e80-\u9fff\u3000-\u303f\uac00-\ud7af\uf900-\ufaff\u3040-\u30ff\uff00-\uffef]/.test(c || '');
const CLOSING = /^[\s,.;:!?)\]}，。！？；：、）】》」』”’…～]/;
const OPENING = /[(\[{（【《「『“‘]$/;
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;

/** The words of a text, spaces left out. Chinese and Japanese have no spaces, so the browser's dictionary finds them. */
export function splitWords(text) {
  const out = [];
  for (const run of text.split(/\s+/).filter(Boolean)) {
    if (!isCJK(run)) {
      out.push(run);
      continue;
    }
    const from = out.length;
    for (const s of segmenter ? [...segmenter.segment(run)].map((x) => x.segment) : run) {
      const last = out.length - 1;
      const sameLatinWord = last >= from && !isCJK(out[last].slice(-1)) && !isCJK(s[0]);
      if (last >= from && (CLOSING.test(s) || OPENING.test(out[last]) || sameLatinWord)) out[last] += s;
      else out.push(s);
    }
  }
  return out;
}

/** For each syllable { text, join, space }: whether a word starts there, so that a row or a line may too. */
export function wordStarts(syllables) {
  const starts = [];
  let run = []; // Syllables that are written without a space between them
  const close = () => {
    const ends = new Set([0]);
    let at = 0;
    for (const w of splitWords(run.map((s) => s.text).join(''))) ends.add(at += w.length);
    at = 0;
    for (const s of run) {
      starts.push(ends.has(at));
      at += s.text.replace(/\s+/g, '').length;
    }
    run = [];
  };
  syllables.forEach((s, i) => {
    run.push(s);
    const next = syllables[i + 1];
    if (!next || spaceAfter(s, next)) close();
  });
  return starts;
}

/** Whether there is a space between two syllables that follow each other. */
export function spaceAfter(cur, next) {
  if (cur.space) return true;
  return !cur.join && !cur.text.endsWith('-') && !(isCJK(cur.text) && isCJK(next.text)) && !CLOSING.test(next.text);
}
