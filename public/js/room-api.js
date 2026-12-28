const OWN_COMMANDS = ['view', 'lang', 'profile'];
/** On a page that plays along, these too are about this device. */
const OWN_OUTPUT = ['output', 'midiDevice', 'speaker', 'masterVol', 'testSound', 'lyricSize', 'theme'];
const OWN_STATE = [
  'loaded', 'title', 'label', 'playing', 'paused', 'measure', 'totalMeasures', 'pass', 'playOrder', 'tick', 'progress', 'position', 'from',
  'currentLyric', 'nextLyric', 'currentLyricLines', 'nextLyricLine', 'view', 'lang', 'profile', 'output', 'outputMode', 'usingSynth', 'smplrLoaded',
  'midiDevice', 'device', 'midiDevices', 'audioSinks', 'sinkId', 'outputStatus', 'masterVol',
];

/**
 * PlayerAPI as the page's controls use it. On a page that is a room's remote control, reading
 * the state and changing the music go to the device that plays; everything else stays local.
 * A page that plays along sends its changes there too, so that all devices follow, but keeps its own output.
 */
export function createRoomApi(player, mcp, onError) {
  const following = () => !!mcp.along?.following;
  const remote = () => following() || (player.player.view === 'karaoke' && mcp.isRemote()); // Asked on every frame, so not from state()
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
      return { ...shared, view, lang, profile };
    },
    applyCommand: async (cmd, source) => {
      if (!remote()) return player.applyCommand(cmd, source);
      const own = {};
      const shared = {};
      for (const [k, v] of Object.entries(cmd)) (OWN_COMMANDS.includes(k) || (following() && OWN_OUTPUT.includes(k)) ? own : shared)[k] = v;
      if (Object.values(own).some((v) => v != null)) await player.applyCommand(own, source);
      if (Object.keys(shared).some((k) => k !== 'action' || shared.action !== 'status')) await control(shared);
      return overrides.state();
    },
    setMute: (i, on) => (remote() ? track(i, { mute: on }) : player.setMute(i, on)),
    setVolume: (i, v) => (remote() ? track(i, { vol: v }) : player.setVolume(i, v)),
    setTimbre: (i, id) => (remote() ? track(i, { timbre: id }) : player.setTimbre(i, id)),
    setMasterVolume: (v) => (remote() && !following() ? control({ masterVol: v }) : player.setMasterVolume(v)),
    setKaraoke: (changes) => (remote() ? control(changes) : player.setKaraoke(changes)),
    setMixer: (mixer) => (remote() ? control({ mixer }) : player.setMixer(mixer).catch(onError)),
    setParts: (parts) => (remote() ? control({ parts }) : player.setParts(parts).catch(onError)),
    karaokeLevels: () => (remote() ? control({ karaoke: true }) : player.karaokeLevels()),
  };
  return { ...player, ...overrides };
}
