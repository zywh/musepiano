// The mixing desk on the page: one strip for each channel, with meters while this page makes the sound.
import { COMMON_INSTRUMENTS, INSTRUMENTS } from './instruments.js';
import { PLAYS } from './backing.js';
import { STRIP, clamp } from './mixer.js';
import { MIC_COLORS } from './pitch-view.js';
import { partColors } from './part-colors.js';
import { t, timbreDisplayName, timbreGroupName, trackDisplayName } from './i18n.js';

const ADDED_COLORS = ['#fbbf24', '#60a5fa', '#c084fc', '#4ade80', '#fb7185', '#2dd4bf', '#f97316', '#a3a3a3'];
const METER_FLOOR_DB = -48;
const USUAL_FADER = 80;
const SEND_EVERY_MS = 60;
const DRAG_PX = 120; // Dragging this far turns a knob all the way

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const signed = (n) => (n > 0 ? `+${n}` : String(n).replace('-', '−'));

export function fillInstruments(select, lang) {
  select.replaceChildren();
  const groups = new Map();
  for (const [id, [label, , group]] of Object.entries(INSTRUMENTS)) {
    if (group === 'Percussion' || !COMMON_INSTRUMENTS.has(id)) continue; // Drums have their own controls
    if (!groups.has(group)) {
      const g = document.createElement('optgroup');
      g.label = timbreGroupName(group, lang);
      groups.set(group, g);
      select.append(g);
    }
    groups.get(group).append(new Option(timbreDisplayName(id, label, lang), id));
  }
}

/** A rotary control: drag up or down, use the arrow keys, or double-click for the usual setting. */
function knob({ label, name, min, max, usual, step = 1, show, onInput }) {
  const node = el('div', 'knob');
  const dial = el('div', 'knob-dial');
  const text = el('span', 'knob-value');
  dial.tabIndex = 0;
  dial.setAttribute('role', 'slider');
  dial.setAttribute('aria-label', name);
  dial.setAttribute('aria-valuemin', String(min));
  dial.setAttribute('aria-valuemax', String(max));
  node.append(el('span', 'knob-label', label), dial, text);
  let value = usual;
  let drag = null;
  const draw = () => {
    dial.style.setProperty('--turn', `${-135 + (270 * (value - min)) / (max - min)}deg`);
    dial.setAttribute('aria-valuenow', String(value));
    dial.setAttribute('aria-valuetext', show(value));
    text.textContent = show(value);
    dial.classList.toggle('is-usual', value === usual);
  };
  const set = (v, last) => {
    const next = clamp(Math.round(v / step) * step, min, max);
    if (next === value && !last) return;
    value = next;
    draw();
    onInput(value, last);
  };
  dial.onpointerdown = (e) => {
    dial.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, x: e.clientX, from: value };
  };
  dial.onpointermove = (e) => {
    if (drag) set(drag.from + ((drag.y - e.clientY + e.clientX - drag.x) * (max - min)) / DRAG_PX);
  };
  dial.onpointerup = dial.onpointercancel = () => {
    if (drag && drag.from !== value) set(value, true);
    drag = null;
  };
  dial.ondblclick = () => set(usual, true);
  dial.onkeydown = (e) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    const unit = Math.max(step, Math.round((max - min) / 24));
    if (by) set(value + by * unit, true);
    else if (e.key === 'Home') set(usual, true);
    else return;
    e.preventDefault();
    e.stopPropagation(); // The page uses the arrows for the tempo
  };
  draw();
  return { node, update: (v) => { if (!drag) { value = v; draw(); } } };
}

export function createMixerView({ api, player, strips, master, lang }) {
  const tr = (key, vars) => t(key, lang(), vars);
  const views = new Map(); // Channel id to its strip on the page
  let signature = '';
  let open = false;
  let frame = 0;

  const nameOf = (c, tracks) => {
    if (c.index != null) return trackDisplayName(tracks[c.index], lang(), true) || c.name;
    if (c.kind === 'added') return timbreDisplayName(c.instrument, c.name, lang());
    if (c.kind === 'mic') return /^Mic \d$/.test(c.name) ? c.name.replace('Mic', tr('mic')) : c.name;
    return tr({ drums: 'drums', guide: 'guide', master: 'master' }[c.kind]);
  };

  /** Sends changes of one channel: at once on this page, and at the end of a movement to another device. */
  function sender(channel) {
    let waiting = {};
    let timer = 0;
    const flush = () => {
      clearTimeout(timer);
      timer = 0;
      const changes = waiting;
      waiting = {};
      if (Object.keys(changes).length) api.setMixer({ channels: [{ channel, ...changes }] });
    };
    return (changes, last = true) => {
      Object.assign(waiting, changes);
      if (last) flush();
      else if (!timer && !api.isRemote()) timer = setTimeout(flush, SEND_EVERY_MS);
    };
  }

  function createStrip(c, name, color, st) {
    const send = sender(c.id);
    const node = el('section', `strip strip-${c.kind}`);
    node.dataset.testid = 'mixer-strip';
    node.dataset.channel = c.id;
    node.style.setProperty('--strip', color);
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', name);
    const updates = [];

    const head = el('div', 'strip-head');
    const title = el('strong', 'strip-name', name);
    title.title = name;
    head.append(title);
    if (c.kind === 'added' || c.kind === 'mic') {
      const x = el('button', 'strip-remove', '✕');
      x.type = 'button';
      x.setAttribute('aria-label', `${tr('mixRemove')}: ${name}`);
      x.onclick = () => api.setMixer({ remove: [c.id] });
      head.append(x);
    }
    node.append(head);

    const select = (key, label, fill) => {
      const s = el('select', 'input strip-select');
      s.setAttribute('aria-label', `${label}: ${name}`);
      s.title = label;
      s.dataset.testid = `strip-${key}`;
      fill(s);
      s.onchange = () => send({ [key]: s.value });
      node.append(s);
      updates.push((ch) => {
        if (document.activeElement === s && open) return;
        const val = ch[key] ?? '';
        if (val && key === 'instrument' && ![...s.options].some((o) => o.value === val) && INSTRUMENTS[val]) {
          s.append(new Option(timbreDisplayName(val, INSTRUMENTS[val][0], lang()), val));
        }
        s.value = val;
      });
      return s;
    };
    if (c.kind === 'song' || c.kind === 'added') select('instrument', tr('instrument1'), (s) => fillInstruments(s, lang()));
    if (c.kind === 'added') select('plays', tr('mixPlays'), (s) => s.append(...PLAYS.map((p) => new Option(tr(`plays_${p}`), p))));
    if (c.kind === 'guide') select('instrument', tr('guide'), (s) => s.append(new Option(tr('off'), 'off'), new Option(tr('guideFemale'), 'female'), new Option(tr('guideMale'), 'male')));
    if (c.kind === 'mic') {
      select('microphone', tr('mixDevice'), (s) => {
        const labels = st.mixer.microphones.includes(c.microphone) ? st.mixer.microphones : [c.microphone, ...st.mixer.microphones];
        s.append(...labels.map((l) => new Option(l, l)));
      });
      const echo = el('label', 'strip-check');
      const box = el('input');
      box.type = 'checkbox';
      box.onchange = () => send({ echo: box.checked });
      echo.append(box, tr('mixEcho'));
      echo.title = tr('mixEchoHelp');
      node.append(echo);
      updates.push((ch) => { box.checked = ch.echo; });
    }

    if (c.kind !== 'master') {
      const dials = el('div', 'strip-knobs');
      const add = (key, show, wide = '') => {
        const [min, max, usual] = key === 'octave' ? [-2, 2, 0] : STRIP[key];
        const k = knob({ label: tr(`mix_${key}`), name: `${tr(`mix_${key}`)}: ${name}`, min, max, usual, show, onInput: (v, last) => send({ [key]: v }, !!last) });
        k.node.classList.add(...(wide ? [wide] : []));
        k.node.dataset.testid = `knob-${key}`;
        dials.append(k.node);
        updates.push((ch) => k.update(ch[key]));
      };
      for (const band of ['low', 'mid', 'high']) add(band, signed);
      add('reverb', String);
      add('pan', (v) => (v ? `${tr(v < 0 ? 'mixLeft' : 'mixRight')}${Math.abs(v)}` : tr('mixCentre')));
      if (c.kind === 'added') add('octave', signed);
      node.append(dials);

      const buttons = el('div', 'strip-buttons');
      for (const [key, glyph] of [['mute', 'M'], ['solo', 'S']]) {
        const b = el('button', `strip-btn is-${key}`, glyph);
        b.type = 'button';
        b.title = tr(key);
        b.dataset.testid = `strip-${key}`;
        b.setAttribute('aria-label', `${tr(key)}: ${name}`);
        b.onclick = () => send({ [key]: b.getAttribute('aria-pressed') !== 'true' });
        updates.push((ch) => b.setAttribute('aria-pressed', String(!!ch[key])));
        buttons.append(b);
      }
      node.append(buttons);
    }

    if (c.kind === 'added') {
      const note = el('span', 'strip-note', tr('mixNoChannel'));
      updates.push((ch) => { note.hidden = !ch.noMidiChannel; });
      node.append(note);
    }

    const lane = el('div', 'strip-lane');
    const fader = el('input', 'fader');
    fader.type = 'range';
    fader.min = '0';
    fader.max = '100';
    fader.dataset.testid = 'strip-fader';
    fader.setAttribute('aria-label', `${tr('mixVolume')}: ${name}`);
    fader.setAttribute('aria-orientation', 'vertical');
    const value = el('span', 'strip-value');
    let held = false;
    const show = () => { value.textContent = fader.value; };
    fader.oninput = () => { held = true; show(); send({ vol: Number(fader.value) }, false); };
    fader.onchange = () => { held = false; send({ vol: Number(fader.value) }); };
    fader.ondblclick = () => { fader.value = String(c.kind === 'mic' ? 70 : c.kind === 'master' ? 90 : USUAL_FADER); show(); fader.onchange(); };
    updates.push((ch) => { if (!held) { fader.value = String(ch.vol); show(); } });
    const meter = el('div', 'meter');
    meter.setAttribute('aria-hidden', 'true');
    const cover = el('i');
    meter.append(cover);
    lane.append(fader, meter);
    node.append(lane, value);
    const bus = c.index ?? (c.id === 'drums' ? 'drum' : c.id);
    return { node, cover, bus, level: 0, update: (ch) => { node.classList.toggle('is-muted', !!ch.mute); updates.forEach((u) => u(ch)); } };
  }

  function render(st) {
    if (!st.mixer || !open) return;
    const { channels, microphones } = st.mixer;
    const colors = partColors(st.tracks);
    // A strip is made again only when something other than its settings changes.
    const next = JSON.stringify([lang(), microphones, channels.map((c) => [c.id, nameOf(c, st.tracks), c.kind, c.microphone])]);
    if (next !== signature) {
      signature = next;
      const scrolled = strips.scrollLeft;
      const known = views.size;
      const before = new Set(views.keys());
      views.clear();
      let added = 0;
      for (const c of channels) {
        const color = c.index != null ? colors[c.index]
          : c.kind === 'added' ? ADDED_COLORS[added++ % ADDED_COLORS.length]
          : c.kind === 'mic' ? MIC_COLORS[(Number(c.id.slice(3)) - 1) % MIC_COLORS.length]
          : 'var(--gold)';
        views.set(c.id, createStrip(c, nameOf(c, st.tracks), color, st));
      }
      master.replaceChildren(views.get('master').node);
      strips.replaceChildren(...[...views].filter(([id]) => id !== 'master').map(([, v]) => v.node));
      strips.scrollLeft = scrolled;
      const fresh = known ? [...views].filter(([id]) => !before.has(id)) : [];
      if (fresh.length === 1) fresh[0][1].node.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
    for (const c of channels) views.get(c.id)?.update(c);
    strips.parentElement.dataset.metered = String(!api.isRemote() && (st.usingSynth || channels.some((c) => c.kind === 'mic')));
  }

  function drawMeters() {
    if (!open) return;
    if (!api.isRemote()) {
      for (const v of views.values()) {
        const db = 20 * Math.log10(player.audio.meter(v.bus) + 1e-6);
        const level = clamp(1 - db / METER_FLOOR_DB, 0, 1);
        v.level = Math.max(level, v.level - 0.025); // Up at once, down slowly, as on a real desk
        v.cover.style.transform = `scaleY(${1 - v.level})`;
      }
    }
    frame = requestAnimationFrame(drawMeters);
  }

  return {
    render,
    setOpen(on) {
      open = on;
      cancelAnimationFrame(frame);
      if (!on) return;
      render(api.state());
      frame = requestAnimationFrame(drawMeters);
    },
  };
}
