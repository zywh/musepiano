const OWN_COMMANDS = ['view', 'lang', 'profile'];
/** Always local to each device in a room, so every device keeps its own output. */
const OWN_OUTPUT = ['output', 'midiDevice', 'speaker', 'masterVol', 'testSound', 'lyricSize', 'theme'];
const OWN_OUTPUT_STATE = [
  'output', 'outputMode', 'usingSynth', 'smplrLoaded',
  'midiDevice', 'device', 'midiDevices', 'audioSinks', 'sinkId', 'outputStatus', 'masterVol',
];
const OWN_STATE = [
  'loaded', 'title', 'label', 'playing', 'paused', 'measure', 'totalMeasures', 'pass', 'playOrder', 'tick', 'progress', 'position', 'from',
  'currentLyric', 'nextLyric', 'currentLyricLines', 'nextLyricLine', 'view', 'lang', 'profile', ...OWN_OUTPUT_STATE,
];

/**
 * PlayerAPI as the page's controls use it. On a page that is a room's remote control, reading
 * the state and changing the music go to the device that plays; everything else stays local.
 * A page that plays along sends its changes there too, so that all devices follow, but keeps its own output.
 */
export function createRoomApi(player, mcp, onError) {
  const following = () => !!mcp.along?.following;
  const remote = () => following() || (player.player.view === 'karaoke' && mcp.isRemote()); // Asked on every frame, so not from state()
  const hasStage = () => mcp.roomState?.hasStage ?? !!mcp.roomState?.members?.some((m) => m.stage);
  const control = (cmd) => mcp.request({ type: 'control', cmd }).catch(onError);
  const track = (index, change) => control({ tracks: [{ index, ...change }] });

  const overrides = {
    isRemote: () => remote() && !following(), // Whether the page only shows what another device plays
    isFollowing: following,
    state: () => {
      const local = player.state();
      if (!remote()) return local;
      const { view, lang, profile } = local;
      const shared = mcp.remoteState || { ...local, loaded: false, playing: false, title: '', tracks: [], status: '' };
      if (following()) return { ...shared, ...Object.fromEntries(OWN_STATE.map((k) => [k, local[k]])) };
      return { ...shared, view, lang, profile, ...Object.fromEntries(OWN_OUTPUT_STATE.map((k) => [k, local[k]])) };
    },
    applyCommand: async (cmd, source) => {
      // Play and pause on a device of the room are for this device. The room says what to do.
      if (source === 'ui' && Object.keys(cmd).length === 1 && await mcp.along?.pressed?.(cmd.action)) return overrides.state();
      if (!remote()) return player.applyCommand(cmd, source);
      const own = {};
      const shared = {};
      for (const [k, v] of Object.entries(cmd)) (OWN_COMMANDS.includes(k) || OWN_OUTPUT.includes(k) ? own : shared)[k] = v;
      if (Object.values(own).some((v) => v != null)) await player.applyCommand(own, source);
      if (Object.keys(shared).some((k) => k !== 'action' || shared.action !== 'status')) {
        if (shared.action === 'play' && !following()) {
          if (mcp.along?.active) mcp.along.unblock?.();
          if (!hasStage()) {
            onError?.(Object.assign(new Error('no_player'), { code: 'no_player' }));
            return overrides.state();
          }
          let ok = true;
          await mcp.request({ type: 'control', cmd: shared }).catch((err) => { ok = false; onError?.(err); });
          if (ok && !mcp.along?.active && typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            const stage = mcp.roomState?.members?.find((m) => m.stage);
            window.dispatchEvent(new CustomEvent('piano:remote-play', { detail: { stageName: stage?.name || '', hasStage: true } }));
          }
        } else {
          await control(shared);
        }
      }
      return overrides.state();
    },
    setMute: (i, on) => (remote() ? track(i, { mute: on }) : player.setMute(i, on)),
    setVolume: (i, v) => (remote() ? track(i, { vol: v }) : player.setVolume(i, v)),
    setTimbre: (i, id) => (remote() ? track(i, { timbre: id }) : player.setTimbre(i, id)),
    setMasterVolume: (v) => player.setMasterVolume(v),
    setKaraoke: (changes) => (remote() ? control(changes) : player.setKaraoke(changes)),
    setMixer: (mixer) => (remote() ? control({ mixer }) : player.setMixer(mixer).catch(onError)),
    setParts: (parts) => (remote() ? control({ parts }) : player.setParts(parts).catch(onError)),
    karaokeLevels: () => (remote() ? control({ karaoke: true }) : player.karaokeLevels()),
  };
  return { ...player, ...overrides };
}
