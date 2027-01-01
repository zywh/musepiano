// The line under the top bar: whether this page is connected, how many devices are, and what the room's music does.
import { t } from './i18n.js';

const REFRESH_MS = 500;

/** What the line says. `st` is the state of the device that leads, or null while nothing is known of it. */
export function roomStatus({ status, code, room, st, resting, lang }) {
  const tr = (key, vars) => t(key, lang, vars);
  if (status === 'expired') return { status, link: tr('emptyExpired', { room: code }), music: '', here: '' };
  if (status !== 'connected' || !room) {
    const offline = status === 'offline';
    return { status: offline ? 'offline' : 'connecting', link: tr(offline ? 'lineOffline' : 'lineConnecting', { room: code }), music: '', here: '' };
  }
  const bar = () => tr('barPos', { cur: st.measure || 1, total: st.totalMeasures || 1 });
  const music = !st ? tr('musicUnknown') : !st.loaded ? tr('musicNone')
    : st.playing ? `▶ ${tr('musicPlaying')} · ${bar()}` : st.paused ? `⏸ ${tr('musicPaused')} · ${bar()}` : `■ ${tr('musicStopped')} · ${bar()}`;
  return {
    status: 'connected',
    link: tr(room.members.length === 1 ? 'lineOnlineOne' : 'lineOnline', { room: code, n: room.members.length }),
    music,
    here: resting && st?.playing ? tr('pausedHere') : '',
  };
}

export function createRoomStatus({ root, mcp, player, lang }) {
  const parts = ['link', 'music', 'here'].map((name) => root.querySelector(`[data-part="${name}"]`));
  let drawn = '';
  function render() {
    root.hidden = !!mcp.isPractice && !mcp.expired;
    root.querySelector('#room-reopen').hidden = !mcp.expired;
    if (root.hidden) return;
    const room = mcp.roomState;
    const st = room && !room.isStage && room.hasStage ? mcp.remoteState : player.state();
    const now = roomStatus({ status: mcp.getStatus(), code: mcp.getRoom(), room, st, resting: !!mcp.along?.resting, lang: lang() });
    const sig = JSON.stringify(now);
    if (sig === drawn) return;
    drawn = sig;
    root.dataset.status = now.status;
    parts.forEach((el) => { el.textContent = now[el.dataset.part]; el.hidden = !el.textContent; });
  }
  for (const ev of ['piano:mcp-status', 'piano:room', 'piano:statechange', 'piano:stopped', 'piano:remote-state']) window.addEventListener(ev, render);
  setInterval(render, REFRESH_MS);
  render();
  return render;
}
