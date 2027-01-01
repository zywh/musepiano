// What the page shows besides the music: the controls, the piano keyboard, the size of the score and full screen.
// Each device keeps its own choice. The score view starts with the music alone.
import { t } from './i18n.js';

const SIZES = [0.7, 0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];
const $ = (id) => document.getElementById(id);
const load = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };

/** `onSize` gets the zoom of the score; `lang` returns the language of the page. */
export function createFocus({ onSize, lang }) {
  const { dataset } = document.body;
  let size = SIZES.indexOf(Number(load('piano.scoreSize')));
  if (size < 0) size = SIZES.indexOf(1);
  dataset.controls = load('piano.controls') === 'open' ? 'open' : 'closed';
  dataset.keys = load('piano.keys') === 'open' ? 'open' : 'closed';

  // Reading is temporary. Keep the previous toolbar, keyboard and full-screen choices.
  function setReading(on) {
    if (on && (dataset.view !== 'score' || dataset.loaded !== 'true' || !$('setup-drawer').hidden)) return;
    if (on) {
      dataset.reading = 'true';
      $('score-container').focus({ preventScroll: true });
    } else {
      delete dataset.reading;
    }
  }
  $('view-score').addEventListener('click', (e) => {
    if (dataset.reading !== 'true' || e.detail === 0 || e.target.closest('.score-pitch')) return;
    e.preventDefault();
    e.stopPropagation();
    setReading(false);
  }, true);

  const label = (button, key) => {
    button.title = t(key, lang());
    button.setAttribute('aria-label', button.title);
  };

  function render() {
    const open = dataset.controls === 'open', keys = dataset.keys === 'open', full = !!document.fullscreenElement;
    $('controls-toggle').setAttribute('aria-expanded', String(open));
    $('controls-toggle').title = t(open ? 'controlsHide' : 'controlsShow', lang());
    $('keys-toggle').setAttribute('aria-pressed', String(keys));
    label($('keys-toggle'), keys ? 'keysHide' : 'keysShow');
    $('full-toggle').setAttribute('aria-pressed', String(full));
    label($('full-toggle'), full ? 'fullOff' : 'fullOn');
    $('size-val').textContent = `${Math.round(SIZES[size] * 100)}%`;
    $('size-down').disabled = size === 0;
    $('size-up').disabled = size === SIZES.length - 1;
  }

  const toggle = (what) => {
    dataset[what] = dataset[what] === 'open' ? 'closed' : 'open';
    save(`piano.${what}`, dataset[what]);
    render();
  };
  const toggleControls = () => toggle('controls');
  const toggleFull = () => {
    if (!document.fullscreenEnabled) return;
    const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    done?.catch?.(() => {});
  };
  const resize = (step) => {
    size = Math.max(0, Math.min(SIZES.length - 1, size + step));
    save('piano.scoreSize', String(SIZES[size]));
    onSize(SIZES[size]);
    render();
  };

  $('controls-toggle').onclick = toggleControls;
  $('keys-toggle').onclick = () => toggle('keys');
  $('size-down').onclick = () => resize(-1);
  $('size-up').onclick = () => resize(1);
  $('full-toggle').onclick = toggleFull;
  $('full-toggle').hidden = !document.fullscreenEnabled; // An iPhone has no full screen for pages
  document.addEventListener('fullscreenchange', render);
  onSize(SIZES[size]);
  render();
  return { render, toggleControls, toggleFull, setReading };
}
