// The karaoke lyrics on the stage: words that stay whole, and a size at which every line has its own room.
import { spaceAfter, splitWords, wordStarts } from './words.js';

const FITS = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4];
const MAX_ROWS = 2;
const SMALL = 0.6; // More rows are easier to read than two rows of smaller text than this.

/**
 * Write a line into `el`, one unbreakable box per word. With `timed`, also returns { el, start, end }
 * for each piece of text that is coloured as it is sung.
 */
export function writeLine(el, syllables, timed = false) {
  const starts = wordStarts(syllables);
  const spans = [];
  const nodes = [];
  let box = null;
  syllables.forEach((syl, i) => {
    // A file may give a whole phrase as one event; its words share the time by their length.
    const words = splitWords(syl.text);
    const total = words.reduce((n, w) => n + w.length, 0) || 1;
    const long = Math.max(1, syl.endTick - syl.tick);
    let done = 0, from = 0;
    words.forEach((word, k) => {
      if (!box || k || starts[i]) {
        box = document.createElement('span');
        box.className = 'ly-word';
        nodes.push(box);
      }
      const at = syl.text.indexOf(word, from);
      from = (at < 0 ? from : at) + word.length;
      if (timed) {
        const sp = document.createElement('span');
        sp.className = 'ly-syl';
        sp.textContent = word;
        box.append(sp);
        spans.push({ el: sp, start: syl.tick + (long * done) / total, end: syl.tick + (long * (done + word.length)) / total });
      } else box.append(word);
      done += word.length;
      if (/\s/.test(syl.text[from] || '') && k < words.length - 1) nodes.push(' ');
    });
    const next = syllables[i + 1];
    if (next && spaceAfter(syl, next)) nodes.push(' ');
  });
  el.replaceChildren(...nodes);
  return spans;
}

/** Write a line that has no timing. It is left alone if it already says this. */
export function writeText(el, text) {
  if (el.dataset.text === text) return false;
  el.dataset.text = text;
  writeLine(el, text ? [{ text, tick: 0, endTick: 1 }] : []);
  return true;
}

/**
 * Give the lines the largest size at which they fit in the box without touching. The line that was
 * sung goes first when room is short; a line that is too long even at the smallest size scrolls.
 */
export function fitLyrics(box, cur) {
  if (!box.clientHeight) return;
  const lines = [...box.children];
  const rows = () => Math.round(cur.offsetHeight / parseFloat(getComputedStyle(cur).lineHeight));
  const fits = (maxRows) => {
    const shown = lines.filter((l) => l.offsetHeight);
    const top = shown[0].getBoundingClientRect().top;
    return shown[shown.length - 1].getBoundingClientRect().bottom - top <= box.clientHeight + 0.5 && rows() <= maxRows;
  };
  const set = (fit, room) => {
    box.style.setProperty('--ly-fit', fit);
    box.dataset.room = room;
  };
  set(1, 'full');
  if (fits(MAX_ROWS)) return;
  for (const [maxRows, sizes] of [[MAX_ROWS, FITS.filter((f) => f >= SMALL)], [Infinity, FITS]]) {
    for (const fit of sizes) {
      set(fit, 'tight');
      if (fits(maxRows)) return;
    }
  }
  box.dataset.room = 'scroll';
}

/** Keep the word that is being sung in view when the line scrolls. */
export function followWord(cur, word) {
  if (cur.parentElement.dataset.room !== 'scroll') return;
  const a = cur.getBoundingClientRect(), b = word.getBoundingClientRect();
  if (b.top < a.top || b.bottom > a.bottom) cur.scrollTop += b.top - a.top;
}
