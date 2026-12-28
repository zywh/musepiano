/**
 * PlayerAPI as the page's controls use it. On a page that is a room's remote control, reading
 * the state and changing the music go to the device that plays; everything else stays local.
 */
export function createRoomApi(player, mcp, onError) {
  const remote = () => player.player.inKaraoke && mcp.isRemote(); // Asked on every frame, so not from state()
  const control = (cmd) => mcp.request({ type: 'control', cmd }).catch(onError);
  const track = (index, change) => control({ tracks: [{ index, ...change }] });

  const overrides = {
    isRemote: remote,
    state: () => {
      const local = player.state();
      if (!remote()) return local;
      const { view, lang, profile } = local;
      const shared = mcp.remoteState || { ...local, loaded: false, playing: false, title: '', tracks: [], status: '' };
      return { ...shared, view, lang, profile };
    },
    applyCommand: async (cmd, source) => {
      if (!remote()) return player.applyCommand(cmd, source);
      const { view, lang, profile, ...shared } = cmd;
      if (view || lang || profile) await player.applyCommand({ view, lang, profile }, source);
      if (Object.keys(shared).some((k) => k !== 'action' || shared.action !== 'status')) await control(shared);
      return overrides.state();
    },
    setMute: (i, on) => (remote() ? track(i, { mute: on }) : player.setMute(i, on)),
    setVolume: (i, v) => (remote() ? track(i, { vol: v }) : player.setVolume(i, v)),
    setTimbre: (i, id) => (remote() ? track(i, { timbre: id }) : player.setTimbre(i, id)),
    setMasterVolume: (v) => (remote() ? control({ masterVol: v }) : player.setMasterVolume(v)),
    setKaraoke: (changes) => (remote() ? control(changes) : player.setKaraoke(changes)),
    setMixer: (mixer) => (remote() ? control({ mixer }) : player.setMixer(mixer).catch(onError)),
    setParts: (parts) => (remote() ? control({ parts }) : player.setParts(parts).catch(onError)),
    karaokeLevels: () => (remote() ? control({ karaoke: true }) : player.karaokeLevels()),
  };
  return { ...player, ...overrides };
}
