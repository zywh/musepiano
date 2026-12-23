export const STRINGS = {
  en: {
    pageTitle: 'Choir Practice & Karaoke — piano.onswitch.ca',
    dropHint: 'Drop MIDI, MuseScore, or MusicXML file to load',
    brandName: 'piano',
    defaultSongTitle: 'Choir Practice Studio',
    untitledScore: 'Untitled Score',

    // Header
    mcpTitle: 'MCP Agent connection — click to configure',
    profileSelectTitle: 'Switch practice profile',
    profileSelectAria: 'Quick profile selector',
    setupBtn: 'Setup',
    langToggleTitle: 'Switch language (中文 / English)',

    // Empty state
    emptyTitle: 'Ready to sing?',
    emptySubHtml: 'Follow the score, practise your part, or switch to karaoke.',
    emptyDemoEn: 'Try a demo song',
    emptyDemoZh: 'Demo: 奇异恩典 (中文)',
    emptyLoadFile: 'Open your own song',
    emptyHintPrefix: 'Works with ',
    emptyHintSuffix: ' files. You can also drop one here.',

    // Score toolbar
    staffBadge: '𝄞 Staff Score',
    loopBadge: 'Loop {start}–{end}',
    clearLoopTitle: 'Clear loop',

    // Karaoke
    barPos: 'Bar {cur} / {total}',
    barEmpty: 'Bar – / –',
    barTip: 'Bar {n}',
    instrumentalCur: '♪ Bar {cur} / {total}',
    instrumentalNext: 'Instrumental — switch to Score for sheet music',

    // Transport
    play: 'Play',
    pause: 'Pause',
    stopTitle: 'Stop',
    partAll: 'All',
    partSoprano: 'S',
    partAlto: 'A',
    partTenor: 'T',
    partBass: 'B',
    partPiano: 'Piano',
    partToggleTitle: 'Turn {name} on or off',
    partAllTitle: 'Turn all parts on or off',
    viewKaraoke: 'Karaoke',
    viewScore: 'Score',

    // Drawer header & tabs
    drawerTitle: 'Setup & Profiles',
    drawerCloseAria: 'Close setup',
    tabProfiles: 'Profiles',
    tabTracks: 'Tracks',
    tabAudio: 'Audio & MIDI',
    tabMcp: 'MCP Agent',
    tabDisplay: 'Display',

    // Profiles tab
    builtinPresets: 'Built-in Presets',
    saveProfileLabel: 'Save Current as Profile',
    newProfilePlaceholder: 'e.g. Tenor Slow Study',
    saveBtn: 'Save',
    savedProfiles: 'Saved Profiles',
    activeTag: 'Active',
    deleteBtn: 'Delete',
    profileName_choirMidi: 'Choir Rehearsal (MIDI)',
    profileName_choirAudio: 'Choir Practice (Speakers)',
    profileName_karaoke: 'Karaoke Sing-Along',
    metaKaraoke: 'Karaoke',
    metaScore: 'Staff Score',
    metaMidi: 'MIDI',
    metaSpeakers: 'Speakers',
    metaAuto: 'Auto',

    // Tracks tab
    quickMixPresets: 'Quick Mix Presets',
    presetAll: 'All',
    presetVoices: 'Voices Only',
    presetPiano: 'Piano Only',
    presetKaraoke: 'Quiet Guide',
    partsAndInstruments: 'Parts & Instruments',
    tracksEmpty: 'Load a song to adjust per-track volume, mute, solo, and timbres.',
    mute: 'Mute',
    solo: 'Solo',
    addLayer: '+ Layer',
    loadLoading: 'loading…',
    loadReady: 'ready',
    loadSynth: 'synth',

    // Audio & MIDI tab
    soundOutput: 'Sound Output',
    outputMode: 'Output Mode',
    outputAuto: 'Auto (MIDI, fallback Built-in Audio)',
    outputMidi: 'MIDI Device Only',
    outputAudio: 'Built-in Audio (Speakers)',
    outStatusAudioReady: 'Built-in audio → computer speakers (samples ready).',
    outStatusAudioPending: 'Built-in audio → computer speakers (samples load on first play).',
    outStatusMidiConnected: 'MIDI device: {name}',
    outStatusMidiNone: 'MIDI device only — connect a MIDI piano or switch to Built-in Audio.',
    outStatusAutoMidi: 'Auto: MIDI device ({name}).',
    outStatusAutoFallback: 'Auto: MIDI preferred; using built-in speakers when no MIDI device is connected.',
    midiDevice: 'MIDI Device',
    noMidiDevice: '(No MIDI output device found)',
    audioSpeaker: 'Audio Output Speaker',
    systemDefault: 'System Default',
    masterVolume: 'Master Volume',
    metronomeClick: 'Metronome Click',
    playTestNotes: 'Play Test Notes',
    abLoop: 'A–B Measure Loop',
    fromBar: 'From Bar',
    toBar: 'To Bar',
    enableLoop: 'Enable Loop',
    clearLoop: 'Clear Loop',
    loadSong: 'Load Song',
    loadLocalFile: 'Load Local File…',
    loadDemoEn: 'Demo (English)',
    loadDemoZh: 'Demo (中文)',
    loadUrlBtn: 'Load URL',
    loadUrlPlaceholder: 'https://…/song.musicxml or .mid',

    // MCP Agent tab
    mcpConnected: 'Connected · Room {room}',
    mcpConnecting: 'Connecting to Room {room}…',
    mcpReconnecting: 'Reconnecting to Room {room}…',
    webMcpActive: 'WebMCP active (6 browser tools registered)',
    webMcpReady: 'Streamable HTTP MCP bridge ready for external agents',
    roomCode: 'Room Code',
    connectBtn: 'Connect',
    newCodeBtn: 'New Code',
    mcpEndpointLabel: 'Streamable HTTP MCP Endpoint',
    copyUrl: 'Copy URL',
    copyJson: 'Copy JSON',
    copied: 'Copied ✓',
    mcpConfigLabel: 'MCP Config (Muse / Antigravity / Claude)',
    recentMcpCommands: 'Recent MCP Commands',
    mcpLogEmpty: 'No agent commands received yet in this session.',

    // Display tab
    languageLabel: 'Language / 语言',
    langZh: '中文',
    langEn: 'English',
    lyricSizeLabel: 'Karaoke Lyric Size',
    lyricSizeS: 'S · Compact',
    lyricSizeM: 'M · Stage',
    lyricSizeL: 'L · Room',
    windowLabel: 'Window',
    toggleFullscreen: 'Toggle Fullscreen',
    shortcutsLabel: 'Keyboard Shortcuts',
    scPlayPause: 'Play / Pause',
    scMute: 'Mute / Unmute part',
    transposeLabel: 'Key',
    tempoLabel: 'Tempo',
    transposeDown: 'Lower by a semitone',
    transposeUp: 'Raise by a semitone',
    transposeReset: 'Now in {key} — click for the original key',
    scTempo: 'Tempo ±5%',
    scMetronome: 'Metronome click',
    scClose: 'Close Setup',

    // MCP summaries
    mcpLoadedDemo: 'Loaded demo · {title}',
    mcpLoadedUrl: 'Loaded URL · {title}',
    mcpReadState: 'Read live state',
    mcpListedTracks: 'Listed tracks',
    mcpReadMeasures: 'Read measures {start}–{end}',
    toastPrefixMuse: 'Muse → ',
    toastPrefixHash: 'URL → ',

    // Timbre groups
    grp_Keys: 'Keys',
    grp_Voices: 'Voices',
    grp_Strings: 'Strings',
    grp_Winds: 'Winds',
    grp_EastAsian: 'East Asian',
    grp_Synth: 'Synth',
    grp_Other: 'Other',
  },

  zh: {
    pageTitle: '合唱练唱与卡拉OK — piano.onswitch.ca',
    dropHint: '松开即可加载 MIDI、MuseScore 或 MusicXML 乐谱',
    brandName: 'piano',
    defaultSongTitle: '合唱练唱室',
    untitledScore: '未命名乐谱',

    // Header
    mcpTitle: 'MCP 代理连接 — 点击配置',
    profileSelectTitle: '切换练习配置档',
    profileSelectAria: '快捷配置档选择',
    setupBtn: '设置',
    langToggleTitle: '切换语言（中文 / English）',

    // Empty state
    emptyTitle: '准备好唱了吗？',
    emptySubHtml: '跟着乐谱唱，练自己的声部，或切换到卡拉OK。',
    emptyDemoEn: '英文示例（Amazing Grace）',
    emptyDemoZh: '试唱示例（奇异恩典）',
    emptyLoadFile: '打开我的乐谱',
    emptyHintPrefix: '支持 ',
    emptyHintSuffix: ' 文件，也可以直接拖到这里。',

    // Score toolbar
    staffBadge: '𝄞 五线谱',
    loopBadge: '循环 {start}–{end}',
    clearLoopTitle: '清除循环',

    // Karaoke
    barPos: '第 {cur} / {total} 小节',
    barEmpty: '第 – / – 小节',
    barTip: '第 {n} 小节',
    instrumentalCur: '♪ 第 {cur} / {total} 小节',
    instrumentalNext: '纯器乐段落 — 可切换至「乐谱」查看同步五线谱',

    // Transport
    play: '播放',
    pause: '暂停',
    stopTitle: '停止',
    partAll: '全部',
    partSoprano: '女高',
    partAlto: '女低',
    partTenor: '男高',
    partBass: '男低',
    partPiano: '钢琴',
    partToggleTitle: '开启或静音 {name}',
    partAllTitle: '全部开启或静音',
    viewKaraoke: '卡拉OK',
    viewScore: '乐谱',

    // Drawer header & tabs
    drawerTitle: '设置与配置档',
    drawerCloseAria: '关闭设置',
    tabProfiles: '配置档',
    tabTracks: '声部',
    tabAudio: '音频与 MIDI',
    tabMcp: 'MCP 代理',
    tabDisplay: '显示',

    // Profiles tab
    builtinPresets: '内置配置档',
    saveProfileLabel: '将当前设置存为配置档',
    newProfilePlaceholder: '例如：男高慢速练习',
    saveBtn: '保存',
    savedProfiles: '自定义配置档',
    activeTag: '当前',
    deleteBtn: '删除',
    profileName_choirMidi: '合唱排练（MIDI）',
    profileName_choirAudio: '合唱练习（扬声器）',
    profileName_karaoke: '卡拉OK 欢唱',
    metaKaraoke: '卡拉OK',
    metaScore: '五线谱',
    metaMidi: 'MIDI',
    metaSpeakers: '扬声器',
    metaAuto: '自动',

    // Tracks tab
    quickMixPresets: '快捷声部预设',
    presetAll: '全部',
    presetVoices: '仅人声',
    presetPiano: '仅钢琴',
    presetKaraoke: '轻声引导',
    partsAndInstruments: '声部与音色',
    tracksEmpty: '加载乐谱后，可分别调节各声部音量、静音、独奏与音色。',
    mute: '静音',
    solo: '独奏',
    addLayer: '+ 叠加音色',
    loadLoading: '加载中…',
    loadReady: '就绪',
    loadSynth: '合成音',

    // Audio & MIDI tab
    soundOutput: '声音输出',
    outputMode: '输出模式',
    outputAuto: '自动（优先 MIDI，无设备时用内置音频）',
    outputMidi: '仅 MIDI 设备',
    outputAudio: '内置音频（电脑扬声器）',
    outStatusAudioReady: '内置音频 → 电脑扬声器（采样音色已就绪）。',
    outStatusAudioPending: '内置音频 → 电脑扬声器（首次播放时加载采样音色）。',
    outStatusMidiConnected: 'MIDI 设备：{name}',
    outStatusMidiNone: '仅 MIDI 模式 — 请连接电钢琴或在上方切换为「内置音频」。',
    outStatusAutoMidi: '自动：已连接 MIDI 设备（{name}）。',
    outStatusAutoFallback: '自动：优先使用 MIDI 钢琴，未连接时自动切至电脑扬声器。',
    midiDevice: 'MIDI 设备',
    noMidiDevice: '（未检测到 MIDI 输出设备）',
    audioSpeaker: '音频输出扬声器',
    systemDefault: '系统默认',
    masterVolume: '主音量',
    metronomeClick: '节拍器',
    playTestNotes: '播放测试音',
    abLoop: 'A–B 小节循环',
    fromBar: '起始小节',
    toBar: '结束小节',
    enableLoop: '启用循环',
    clearLoop: '清除循环',
    loadSong: '加载乐曲',
    loadLocalFile: '选择本地文件…',
    loadDemoEn: '示例（英文）',
    loadDemoZh: '示例（中文）',
    loadUrlBtn: '加载链接',
    loadUrlPlaceholder: 'https://…/song.musicxml 或 .mid',

    // MCP Agent tab
    mcpConnected: '已连接 · 房间 {room}',
    mcpConnecting: '正在连接房间 {room}…',
    mcpReconnecting: '正在重连房间 {room}…',
    webMcpActive: 'WebMCP 已启用（已注册 6 个浏览器工具）',
    webMcpReady: 'Streamable HTTP MCP 桥接已就绪，可供外部代理连接',
    roomCode: '房间号',
    connectBtn: '连接',
    newCodeBtn: '换一个',
    mcpEndpointLabel: 'Streamable HTTP MCP 地址',
    copyUrl: '复制地址',
    copyJson: '复制 JSON',
    copied: '已复制 ✓',
    mcpConfigLabel: 'MCP 配置（Muse / Antigravity / Claude）',
    recentMcpCommands: '最近 MCP 指令',
    mcpLogEmpty: '本次会话尚未收到代理指令。',

    // Display tab
    languageLabel: '语言 / Language',
    langZh: '中文',
    langEn: 'English',
    lyricSizeLabel: '卡拉OK 歌词字号',
    lyricSizeS: '小 · 紧凑',
    lyricSizeM: '中 · 舞台',
    lyricSizeL: '大 · 合唱室',
    windowLabel: '窗口',
    toggleFullscreen: '切换全屏',
    shortcutsLabel: '快捷键',
    scPlayPause: '播放 / 暂停',
    scMute: '静音 / 取消静音',
    transposeLabel: '变调',
    tempoLabel: '速度',
    transposeDown: '降半音',
    transposeUp: '升半音',
    transposeReset: '当前 {key}，点击恢复原调',
    scTempo: '速度 ±5%',
    scMetronome: '节拍器开关',
    scClose: '关闭设置',

    // MCP summaries
    mcpLoadedDemo: '已加载示例 · {title}',
    mcpLoadedUrl: '已加载链接 · {title}',
    mcpReadState: '读取实时状态',
    mcpListedTracks: '查看声部列表',
    mcpReadMeasures: '读取第 {start}–{end} 小节',
    toastPrefixMuse: 'Muse → ',
    toastPrefixHash: '链接 → ',

    // Timbre groups
    grp_Keys: '键盘',
    grp_Voices: '人声',
    grp_Strings: '弦乐',
    grp_Winds: '管乐',
    grp_EastAsian: '民乐',
    grp_Synth: '合成器',
    grp_Other: '其他',
  },
};

export const TIMBRE_ZH = {
  'grand-piano': '三角钢琴',
  epiano: '电钢琴',
  organ: '管风琴',
  accordion: '手风琴',
  musicbox: '八音盒',
  vibraphone: '颤音琴',
  choir: '合唱人声（啊）',
  oohs: '柔和人声（呜）',
  strings: '弦乐合奏',
  violin: '小提琴',
  viola: '中提琴',
  cello: '大提琴',
  pizzicato: '拨弦',
  harp: '竖琴',
  guitar: '尼龙吉他',
  bass: '低音提琴',
  flute: '长笛',
  clarinet: '单簧管',
  oboe: '双簧管',
  sax: '中音萨克斯',
  trumpet: '小号',
  horn: '圆号',
  shakuhachi: '尺八 / 萧',
  koto: '古筝 / 筝',
  dulcimer: '扬琴',
  pad: '温暖铺底音色',
};

const PROFILE_KEY_MAP = {
  'choir-midi': 'profileName_choirMidi',
  'choir-audio': 'profileName_choirAudio',
  karaoke: 'profileName_karaoke',
};

export function t(key, lang = 'en', vars = null) {
  const dict = STRINGS[lang === 'zh' ? 'zh' : 'en'] || STRINGS.en;
  let s = dict[key] ?? STRINGS.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.replaceAll(`{${k}}`, String(v ?? ''));
    }
  }
  return s;
}

export function formatKeyDisplay(keyName, lang = 'en') {
  const raw = String(keyName || 'C major');
  if (lang !== 'zh') return raw;
  return raw.replace(/\s*major$/i, ' 大调').replace(/\s*minor$/i, ' 小调');
}

export function profileDisplayName(profile, lang = 'en') {
  if (lang === 'zh' && profile && profile.nameZh) return profile.nameZh;
  if (profile && profile.builtin && PROFILE_KEY_MAP[profile.id]) {
    return t(PROFILE_KEY_MAP[profile.id], lang);
  }
  return profile ? profile.name : '';
}

export function timbreDisplayName(id, enLabel, lang = 'en') {
  if (lang === 'zh' && TIMBRE_ZH[id]) return TIMBRE_ZH[id];
  return enLabel || id;
}

export function timbreGroupName(group, lang = 'en') {
  const key = 'grp_' + String(group || 'Other').replace(/\s+/g, '');
  return t(key, lang);
}

export function trackDisplayName(track, lang = 'en') {
  if (!track) return '';
  if (lang !== 'zh') return track.name || '';
  const role = (track.role || '').toLowerCase();
  if (role === 'soprano') return '女高音';
  if (role === 'alto') return '女低音';
  if (role === 'tenor') return '男高音';
  if (role === 'bass') return '男低音';
  if (role === 'piano') return '钢琴';
  return track.name || '';
}
