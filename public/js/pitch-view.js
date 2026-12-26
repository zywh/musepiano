// The pitch guide on the karaoke stage: the tune as bars moving past, and the line that each singer draws.
import { IN_TUNE_CENTS } from './karaoke-mixer.js';
import { t } from './i18n.js';

export const MIC_COLORS = ['#fb923c', '#22d3ee', '#a3e635', '#f472b6'];
const PAST_SEC = 2;
const AHEAD_SEC = 4;

export function createPitchView({ player, root, canvas, chips, lang }) {
  const g = canvas.getContext('2d');
  let frame = 0;

  const wanted = () => player.inKaraoke && player.mixer.pitchGuide && player.mixer.mics.length > 0 && !!player.score && player.mixer.melody.length > 0;

  function drawChips() {
    const { mics } = player.mixer;
    while (chips.children.length > mics.length) chips.lastChild.remove();
    mics.forEach((m, i) => {
      let chip = chips.children[i];
      if (!chip) {
        chip = document.createElement('span');
        chip.className = 'pitch-chip';
        chip.append(document.createElement('i'), document.createElement('b'), document.createElement('span'));
        chips.append(chip);
      }
      const [dot, name, hint] = chip.children;
      const p = player.mixer.pitchOf(m);
      dot.style.background = MIC_COLORS[m.number - 1];
      name.textContent = /^Mic \d$/.test(m.name) ? m.name.replace('Mic', t('mic', lang())) : m.name;
      const state = p?.match === 'in tune' ? 'good' : p?.match === 'too high' ? 'high' : p?.match === 'too low' ? 'low' : 'none';
      chip.dataset.match = state;
      hint.textContent = state === 'none' ? p?.note || '–' : `${p.note} ${t(`pitch_${state}`, lang())}`;
    });
  }

  function draw() {
    frame = requestAnimationFrame(draw);
    const { mixer } = player;
    const box = canvas.getBoundingClientRect();
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(box.width * scale), h = Math.round(box.height * scale);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const css = getComputedStyle(root);
    const color = (name) => css.getPropertyValue(name).trim();
    g.clearRect(0, 0, w, h);

    const { melody } = mixer;
    const pitches = melody.map((n) => n.pitch);
    const low = Math.min(...pitches) - 3, high = Math.max(...pitches) + 3;
    const y = (pitch) => h * (1 - (pitch - low) / (high - low));
    const row = Math.max(5 * scale, Math.min(16 * scale, h / (high - low)));
    const here = player.playing ? mixer.heardTick() : player.currentTickPos();
    const sec = (tick) => ((player.tempoMap.secAt(tick) - player.tempoMap.secAt(here)) * 100) / player.tempoPct;
    const x = (tick) => (w * (sec(tick) + PAST_SEC)) / (PAST_SEC + AHEAD_SEC);

    for (const n of melody) {
      const from = x(n.tick), to = x(n.tick + n.d);
      if (to < 0) continue;
      if (from > w) break;
      const now = n.tick <= here && here < n.tick + n.d;
      g.fillStyle = color(now ? '--gold' : '--pitch-note');
      g.beginPath();
      g.roundRect(from, y(n.pitch) - row / 2, Math.max(row, to - from - 2 * scale), row, row / 2);
      g.fill();
    }
    g.fillStyle = color('--line-strong');
    g.fillRect(x(here) - scale / 2, 0, scale, h);

    // A singer's line is thick where it is on the note and thin where it is not.
    for (const m of mixer.mics) {
      g.strokeStyle = MIC_COLORS[m.number - 1];
      g.lineCap = 'round';
      for (let i = 1; i < m.trail.length; i++) {
        const [a, b] = [m.trail[i - 1], m.trail[i]];
        if (a.pitch == null || b.pitch == null || Math.abs(a.pitch - b.pitch) > 4 || x(b.tick) < 0) continue;
        g.lineWidth = scale * (Math.abs(b.cents) <= IN_TUNE_CENTS ? 5 : 2);
        g.beginPath();
        g.moveTo(x(a.tick), y(a.pitch));
        g.lineTo(x(b.tick), y(b.pitch));
        g.stroke();
      }
    }
    drawChips();
  }

  /** Show or hide the guide to fit the state of the player. */
  return function update() {
    const on = wanted();
    if (on !== root.hidden) return;
    root.hidden = !on;
    cancelAnimationFrame(frame);
    if (on) frame = requestAnimationFrame(draw);
  };
}
