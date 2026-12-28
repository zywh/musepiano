// "Play together" in the queue panel: the devices that make sound, the parts of each, and its timing.
import { TIMBRES } from './audio.js';
import { heardHere } from './device-parts.js';
import { t, timbreDisplayName, trackDisplayName } from './i18n.js';

const SHIFT_STEP_MS = 10;

const el = (tag, className, props = {}) => {
  const { data, ...rest } = props;
  const node = Object.assign(document.createElement(tag), { className, ...rest });
  Object.assign(node.dataset, data);
  return node;
};

export function createDevicesView({ root, mcp, along, lang, onError, openSound }) {
  const tr = (key, vars) => t(key, lang(), vars);
  const open = new Set(); // Devices whose parts are being chosen
  let drawn = '';

  const change = (device, changes) =>
    (device.id === mcp.roomState.you ? along.change(changes) : mcp.request({ type: 'device', device: device.id, change: changes })).catch(onError);

  function labels(state, channels) {
    const names = new Map();
    for (const c of channels) {
      const track = state.tracks[c.index];
      names.set(c.key, c.key === 'drums' ? tr('drums')
        : track ? trackDisplayName(track, lang(), state.view === 'karaoke') || c.name
        : timbreDisplayName(c.instrument, TIMBRES[c.instrument], lang()));
    }
    return (key) => {
      if (names.has(key)) return names.get(key);
      const [kind, name] = key.split('/');
      if (kind === 'drums') return tr('drums');
      if (kind === 'added') return timbreDisplayName(name, TIMBRES[name], lang());
      return name || trackDisplayName({ role: kind, name: kind[0].toUpperCase() + kind.slice(1) }, lang());
    };
  }

  function chip(text, pressed, onclick, props = {}) {
    const b = el('button', 'part-chip', { type: 'button', textContent: text, onclick, ...props });
    b.setAttribute('aria-pressed', String(pressed));
    return b;
  }

  function card(device, { channels, label, room }) {
    const mine = device.id === room.you;
    const name = device.name || tr('guest');
    const box = el('div', 'device', { data: { testid: 'device', device: device.id } });
    const head = el('button', 'device-head', { type: 'button', onclick: () => {
      if (!open.delete(device.id)) open.add(device.id);
      render(true);
    } });
    head.setAttribute('aria-expanded', String(open.has(device.id)));
    const title = el('span', 'device-name', { textContent: mine ? tr('thisDevice') : name });
    if (device.stage) title.append(el('span', 'device-tag', { textContent: tr('mainDevice') }));
    const parts = device.parts ? device.parts.map(label).join(lang() === 'zh' ? '、' : ', ') || tr('playsNothing') : tr('playsRest');
    head.append(title, el('span', 'device-parts', { textContent: device.output === 'midi' ? `${parts} · ${device.midiDevice || 'MIDI'}` : parts }));
    box.append(head);
    if (device.blocked) box.append(el('p', 'device-warn', { textContent: tr(mine ? 'alongBlocked' : 'alongBlockedOther'), data: { testid: 'device-blocked' } }));
    if (!open.has(device.id)) return box;

    const chips = el('div', 'part-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', tr('partsOf', { name: mine ? tr('thisDevice') : name }));
    chips.append(chip(tr('playsRest'), !device.parts, () => change(device, { parts: null }), { data: { part: 'rest' } }));
    const keys = new Map(channels.map((c) => [c.key, true]));
    for (const c of channels) if (!c.mute) keys.set(c.key, false); // Whether all channels of the key are muted
    for (const key of device.parts || []) if (!keys.has(key)) keys.set(key, false);
    for (const [key, muted] of keys) {
      const on = !!device.parts?.includes(key);
      const next = on ? device.parts.filter((p) => p !== key) : [...(device.parts || []), key];
      chips.append(chip(label(key) + (muted ? ` (${tr('mutedInMix')})` : ''), on, () => change(device, { parts: next.length ? next : null }), { data: { part: key } }));
    }
    const timing = el('div', 'device-timing');
    const step = (text, aria, by) => {
      const b = el('button', 'step-btn', { type: 'button', textContent: text, onclick: () => change(device, { shiftMs: device.shiftMs + by }), data: { shift: String(by) } });
      b.setAttribute('aria-label', aria);
      return b;
    };
    timing.append(el('span', '', { textContent: tr('timing') }), step('−', tr('playEarlier'), -SHIFT_STEP_MS),
      el('strong', '', { textContent: `${device.shiftMs > 0 ? '+' : ''}${device.shiftMs} ms`, data: { testid: 'shift' } }), step('+', tr('playLater'), SHIFT_STEP_MS));
    box.append(chips, timing, el('p', 'help-text', { textContent: tr('timingHelp') }));
    if (mine) box.append(el('button', 'btn btn-outline btn-sm', { type: 'button', textContent: tr('deviceSound'), onclick: openSound }));
    return box;
  }

  function render(always = false) {
    const room = mcp.roomState;
    if (!room || mcp.isPractice) return;
    const state = along.sharedState();
    const channels = along.channels();
    const devices = room.members.filter((m) => m.stage || m.plays).sort((a, b) => b.stage - a.stage);
    const sig = JSON.stringify([lang(), devices, room.you, room.isStage, channels, along.active, along.problem]);
    if (!always && sig === drawn) return;
    drawn = sig;
    const together = devices.length > 1;
    const label = labels(state, channels);
    const focus = root.contains(document.activeElement) && document.activeElement;
    const place = focus && [focus.closest('.device')?.dataset.device, focus.dataset.part, focus.dataset.shift, focus.className];

    root.replaceChildren(el('h3', 'panel-label', { textContent: tr('playTogether') }));
    if (together) {
      root.append(...devices.map((d) => card(d, { channels, label, room })));
      const heard = devices.map((d) => heardHere(channels, d.parts, devices.filter((o) => o !== d).map((o) => o.parts)));
      const silent = channels.filter((c) => !c.mute && heard.every((ids) => ids && !ids.has(c.id)));
      if (silent.length) root.append(el('p', 'device-warn', { textContent: tr('playedByNone', { parts: [...new Set(silent.map((c) => label(c.key)))].join(', ') }), data: { testid: 'played-by-none' } }));
    } else root.append(el('p', 'help-text', { textContent: tr(room.isStage ? 'togetherHere' : 'togetherJoin') }));
    if (along.problem) root.append(el('p', 'device-warn', { textContent: tr(along.problem) }));
    if (!room.isStage && room.hasStage) {
      root.append(el('button', `btn btn-sm ${along.active ? 'btn-outline' : 'btn-gold'}`, {
        type: 'button', textContent: tr(along.active ? 'alongStop' : 'alongStart'), data: { testid: 'play-along' },
        onclick: () => {
          if (!along.active) open.add(room.you);
          along.change({ play: !along.active }).catch(onError);
        },
      }));
    }
    if (place) {
      [...root.querySelectorAll('button')].find((b) => b.closest('.device')?.dataset.device === place[0] && b.dataset.part === place[1] && b.dataset.shift === place[2] && b.className === place[3])?.focus();
    }
  }

  for (const ev of ['piano:room', 'piano:along', 'piano:statechange', 'piano:loaded', 'piano:remote-state']) window.addEventListener(ev, () => render());
  return render;
}
