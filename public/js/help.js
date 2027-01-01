import { SCORE_FORMATS } from './formats.js';

const formatList = SCORE_FORMATS.map((f) => `<li><b>${f.name}</b> ${f.ext.map((e) => `<code>.${e}</code>`).join(' ')}</li>`).join('');

const HELP = {
  en: {
    title: 'Help',
    close: 'Close help',
    version: 'Version',
    changes: 'What changed',
    sections: [
      ['Start here', `<ol>
        <li><b>Song &amp; Tracks.</b> Open Setup to load a file or link, adjust parts or turn on the metronome below the presets.</li>
        <li><b>Show or hide a staff.</b> Choir scores start with voices visible and accompaniment collapsed. Use + to expand or − to collapse. The sound stays on. Use mute to silence a part. Instrumental scores start with all parts visible.</li>
        <li><b>Room and playback.</b> Click the room code at the top and press Enter to switch rooms. Open Controls to see the device count and playback status beside the lyrics. Click the bar number at the bottom to jump.</li>
        <li><b>Share.</b> Open Setup → Connect AI. Scan the person to practise independently or the robot to connect an AI. Tap the codes to enlarge them.</li>
        <li><b>Offline scores.</b> In Safari, use Share → Add to Home Screen. Open MusePiano from the new icon while online. Add files there, or open a room score and use Setup → Song & Tracks → Offline scores → Save current score. Each device has its own library.</li>
        <li><b>Read along without playing.</b> Swipe left on the score to move ahead or right to go back. You can also drag or use the left and right arrow keys. Only your view changes.</li>
        <li><b>Focus mode</b> hides the toolbars. Double-click or double-tap the score to enter, then tap once to return. You can also press Shift+F to toggle focus or Esc to exit.</li>
        <li><b>Practise your part:</b> choose <b>Score</b> at the top, open a score, press <b>Play</b>. Press <b>Controls</b> and choose one part to see several lines of its music and hear it on the piano.</li>
        <li><b>Practise several songs:</b> open several files at once in <b>Score</b>, then switch between them in the menu at the top. The room's songs are in it too.</li>
        <li><b>Choose your parts:</b> press a part's name in <b>Setup → Song & Tracks</b> to rename it, change its colour or place, or remove it. <b>+ Add a part</b> brings a removed part back, or copies a part so that another instrument plays the same notes. Your file does not change, and this browser remembers the changes for the song.</li>
        <li><b>Sing karaoke:</b> choose <b>Karaoke</b>, add songs to the queue, and they play one after another.</li></ol>`],
      ['Karaoke room', `<ul>
        <li><b>Invite people.</b> Scan the person to view scores and play independently, or the robot to connect an AI. Press <b>Invite</b> to enlarge both codes and copy either link.</li>
        <li><b>Public or private.</b> A new room is public: anyone with the code can join. Choose <b>Private</b> under <b>Who can join</b> to set a password. People and AI agents are then asked for it.</li>
        <li><b>Practise at home.</b> Press <b>Invite</b>, then <b>Copy practice link</b>, and send it to your choir. Everyone gets the score and the parts of the room's songs on their own phone or computer. It does not change the queue or the room's music.</li>
        <li><b>Add songs.</b> Anyone can press <b>Add songs</b> and pick several files at once, or drop them on the page.</li>
        <li><b>From a link.</b> Press <b>From a link</b> and paste a shared Google Drive, Dropbox or GitHub folder, or a zip file. Tick the songs you want and add them all at once. In Google Drive, share the folder with <b>Anyone with the link</b> first. In practice, the same button is under <b>Setup</b>.</li>
        <li><b>Every device plays.</b> Each phone or computer that opens the room plays along by itself, in time with the others. Browsers want one tap on the page first. For a silent remote control, press <b>Stop playing here</b> in the queue panel.</li>
        <li><b>Be a band.</b> Under <b>Play together</b> in the queue panel, tap the parts that each device should play, for example only the drums on a phone, and only the piano on a laptop with a MIDI keyboard. The devices without a choice leave those parts to it. A device that loses its connection comes back by itself with the same parts, and if the main device leaves, another one carries on. Play, pause, tempo, key and the mix work from any device and apply to all of them. If one device sounds late, as Bluetooth speakers do, change its <b>Timing</b>.</li>
        <li><b>Change the order.</b> ▶ plays a song now, ↑ moves it to the front, ✕ removes it.</li>
        <li><b>Organiser.</b> The first person in can change who may join. <b>Room settings</b> has the limit of waiting songs per person.</li>
        <li>Blank rooms expire 10 minutes after first entry, even if you refresh. Adding a song or creating a room through AI reserves a place.</li>
        <li>A reserved room holds up to 30 songs. It is deleted with its songs 7 days after it was last used. At most 10 karaoke rooms can be in use at once, so close a room when you are done: <b>Room settings</b>, <b>Close this room</b> (organiser only).</li></ul>`],
      ['Control it with Muse or another AI', `<ol>
        <li>Open this page in Karaoke on the computer connected to your sound system. It is the main display: it shows the lyrics and makes the sound.</li>
        <li>Everyone else scans the robot QR code in the queue panel with their phone. Without a camera, they open <code>musepiano.ca</code> and type the room code there.</li>
        <li>The page that opens has a ready message for Muse, a prompt for any other AI, and steps for Claude, ChatGPT, Codex and Gemini. Or press <b>Play along</b> to play and control the music on the phone itself.</li>
        <li>Talk or type: “next song”, “put Amazing Grace first”, “what's in the queue?”, “drums off”, “add a violin”, “hum the tune with a man's voice”, “down two semitones”.</li></ol>
        <p><b>Let Muse open the room:</b> once Muse is connected to <code>https://musepiano.ca/mcp</code>, say “create a karaoke room”. It gives you an address such as <code>musepiano.ca/room/K7PM</code>. Open it on the computer connected to your sound system, and send the same address to your friends: everyone is in the same room as Muse. On a phone it opens the page for joining. You can also type the address yourself, with any room code.</p>
        <p><b>Organiser:</b> in Room settings, press <b>Connect the organiser’s phone</b> and scan that code. Your AI can then also set the password and the song limit.</p>
        <p>The message for your AI lets its holder control the room, so share it only with people in it. After a password change, scan the code again.</p>`],
      ['Karaoke controls', `<ul>
        <li><b>Previous / Next song</b> move through the queue.</li>
        <li><b>Drums</b> adds a drum track that follows the song's metre and tempo. If the song has its own drums, the button switches those.</li>
        <li><b>Guide</b> hums the tune in a woman's or a man's voice. For a real voice that sings the words in Chinese or English, choose <b>Mixer → Guide sound → Real singing voice</b>. The first time, it downloads about 450 MB. It works best on a recent computer.</li>
        <li><b>Mixer</b> has the main instrument, the two drum kits, the rhythm, and a strip for every channel. <b>Setup → Song & Tracks</b> lists the drums too, and any part can play as <b>Percussion</b>.</li>
        <li><b>Key</b> and <b>Tempo</b> work as in practice.</li></ul>`],
      ['Mixer and microphones', `<ul>
        <li><b>+ Instrument</b> adds an instrument that plays along with any song. Choose what it plays: chords, a bass line, the melody or a second voice. You can add up to eight.</li>
        <li><b>+ Microphone</b> adds a singer's microphone, up to four. It opens on the device that plays the sound, and that browser asks for permission. The voice goes to the speakers and is not recorded or sent anywhere.</li>
        <li>Each strip has tone, reverb and pan knobs, <b>M</b> (mute), <b>S</b> (solo) and a fader. Drag a knob up or down; double-click it for the normal setting.</li>
        <li><b>Auto balance</b> keeps singers and instruments at a matching level, and lowers the music a little while somebody sings. The faders set how far each one stands out. It balances microphones and the built-in sound, but not instruments played over MIDI.</li>
        <li><b>Pitch guide</b> shows the melody and the line you sing. A thick line is in tune. You can sing in any octave.</li>
        <li><b>A howling sound?</b> Turn the microphone away from the speakers or lower its fader. For a laptop's own microphone, tick <b>Less echo</b>. Bluetooth microphones and speakers sound late, so use cables.</li></ul>`],
      ['Files you can open', `<ul class="help-formats">${formatList}</ul>
        <p>Guitar Pro, Capella, MEI and Humdrum need an internet connection the first time.</p>
        <p>Finale, Sibelius and Dorico files cannot be opened directly: export them as MusicXML. LilyPond: export MIDI. PDFs and photos of sheet music are pictures, so convert them with a music scanning app first.</p>`],
      ['Sound', `<ul>
        <li>Use the output button at the top: it cycles <b>Auto → MIDI → Speakers</b>. <b>Auto</b> plays on a MIDI device when one is connected, otherwise through the speakers. With MIDI, drums go out on channel 10 and the mixing is up to your equipment.</li>
        <li>All sounds are free: VSCO 2 Community Edition (CC0), Splendid Grand Piano (public domain) and Musyng Kite (CC BY-SA 3.0). The real singing voice is CHiAKi v1.8.3 (DiffSinger), under its own terms. <a href="https://github.com/zywh/musepiano/blob/main/public/sounds/README.md" target="_blank" rel="noopener">Sources and licences</a></li>
        <li><b>No sound on an iPhone or iPad?</b> Turn the volume up while a song plays. On iOS 16 and older, also turn off Silent Mode.</li>
        <li><b>No MIDI device listed?</b> Use Chrome or Edge, and allow MIDI when asked.</li></ul>`],
    ],
  },
  zh: {
    title: '帮助',
    close: '关闭帮助',
    version: '版本',
    changes: '更新内容',
    sections: [
      ['从这里开始', `<ol>
        <li><b>乐曲与声部。</b>在「设置 → 乐曲与声部」里打开文件、导入链接或调整声部。节拍器开关在预设下方。</li>
        <li><b>展开和收起谱行。</b>合唱谱默认显示人声，乐器谱行收起，伴奏照常播放。点 ＋ 展开，点 − 收起。要关闭声音，请将对应声部静音。纯器乐谱默认显示全部谱行。</li>
        <li><b>房间与播放。</b>点顶部房间号，输入新号码后按回车切换。展开「控制」后，歌词旁会显示在线设备数和播放状态。点底部小节号可以跳转。</li>
        <li><b>分享房间。</b>打开「设置 → 连接 AI」，点二维码可放大。团员扫人像码独立看谱和练唱，扫机器人码可连接 AI。</li>
        <li><b>离线乐谱。</b>在 Safari 中选择“分享 → 添加到主屏幕”。联网从主屏幕打开 MusePiano，直接添加文件，或打开练习室里的乐谱，选择“设置 → 乐曲与声部 → 离线乐谱 → 保存当前乐谱”。每台设备的谱库相互独立。</li>
        <li><b>只看谱，不播放。</b>在乐谱上向左滑动往后看，向右滑动往回看。也可以用鼠标拖动或按左右方向键。翻谱只改变本机的显示，不影响合唱团的播放进度。</li>
        <li><b>专注模式：</b>双击或轻点两下乐谱即可隐藏工具栏，轻点一下即可恢复。也可按 Shift+F 切换，按 Esc 退出。</li>
        <li><b>练自己的声部：</b>在顶部选「乐谱」，打开乐谱，按「播放」。按底部的「控制」，只选一个声部，就会显示这个声部的多行五线谱，并用钢琴弹出它的音。</li>
        <li><b>练多首歌：</b>在「乐谱」里可以一次打开多个文件，再用顶部的菜单切换。房间里的歌也在这个菜单里。</li>
        <li><b>调整声部：</b>在「设置 → 乐曲与声部」里点声部的名称，可以改名、换颜色、调整顺序或移除。「+ 添加声部」可以恢复移除的声部，或复制一个声部，让另一种乐器演奏同样的音符。乐谱文件不会改变，这个浏览器会记住每首歌的更改。</li>
        <li><b>唱卡拉OK：</b>在顶部选「卡拉OK」，把歌加进队列，会一首接一首自动播放。</li></ol>`],
      ['点歌房', `<ul>
        <li><b>邀请朋友：</b>扫人像码可以独立看谱和播放，扫机器人码可以连接 AI。按「邀请」可放大两个码、复制链接。</li>
        <li><b>在家练唱：</b>按「邀请」，再按「复制练唱链接」，发给合唱团的成员。每个人在自己的手机或电脑上看这个房间的乐谱、练自己的声部，不会改动队列，也不会影响房间里的音乐。</li>
        <li><b>点歌：</b>每个人都可以按「上传歌曲」，一次选多个文件，也可以直接拖到页面上。</li>
        <li><b>从链接导入：</b>按「从链接导入」，粘贴共享的 Google Drive、Dropbox 或 GitHub 文件夹，或者 zip 压缩包的链接，勾选要唱的歌，一次全部加入。Google Drive 的文件夹要先设为「知道链接的任何人」可以查看。平时练唱时，这个按钮在「设置」里。</li>
        <li><b>每台设备都出声：</b>打开房间的手机和电脑都会自动同步播放。浏览器要求先在页面上点一下。只想当遥控器的话，在队列面板里按「本机停止播放」。</li>
        <li><b>组成乐队：</b>在队列面板的「多台设备一起播放」里，点选每台设备要演奏的声部，比如手机只打鼓，连着 MIDI 键盘的电脑只弹钢琴，没有选声部的设备会自动让出这些声部。断线的设备会自动回来，声部不变；主设备离开时，另一台会接着播放。播放、暂停、速度、调和混音在任何一台上都能操作，所有设备一起变。如果某台设备听起来慢了（蓝牙音箱常会这样），调整它的「时间微调」。</li>
        <li><b>调整顺序：</b>▶ 马上唱，↑ 置顶，✕ 删除。</li>
        <li><b>私密房间：</b>组织者（第一个进房间的人）在「谁可以加入」里选「私密」，再设一个密码，其他人和 AI 加入时就要输入密码。新房间默认公开。每人最多排几首在「房间设置」里。</li>
        <li>空白房间不占名额，首次进入 10 分钟后自动清理，刷新不会延长时间。添加第一首歌或让 AI 建房后，就会保留房间。</li>
        <li>每个正式房间最多 30 首歌。7 天没有人用，房间和歌曲会自动删除。全站最多同时开 10 个点歌房，唱完后请组织者在「房间设置」里按「关闭这个房间」。</li></ul>`],
      ['用 Muse 或其他 AI 控制', `<ol>
        <li>在连接音响的电脑上打开这个页面，选「卡拉OK」。这台电脑就是主屏幕，负责显示歌词和出声。</li>
        <li>其他人用手机扫点歌面板里的机器人码。不能扫码的话，打开 <code>musepiano.ca</code>，输入房间号。</li>
        <li>手机上会打开设置页面：有现成的话可以发给 Muse，有提示词可以粘贴给其他 AI，也有 Claude、ChatGPT、Codex、Gemini 的步骤。也可以按「一起播放」，直接用手机播放和控制。</li>
        <li>直接说话或打字：「下一首」「把奇异恩典置顶」「队列里有什么歌」「关掉鼓」「加小提琴」「用男声哼旋律」「降两个半音」。</li></ol>
        <p><b>让 Muse 开房间：</b>Muse 连接 <code>https://musepiano.ca/mcp</code> 之后，说「帮我开一个卡拉OK房间」，它会给您一个网址，例如 <code>musepiano.ca/room/K7PM</code>。在连接音响的电脑上打开，再把同一个网址发给朋友，大家就和 Muse 在同一个房间了。手机打开时会先进加入页面。您也可以自己输入这个网址，房间号随意。</p>
        <p><b>组织者：</b>在「房间设置」里按「连接组织者的手机」，扫那个码。这样您的 AI 还能设密码和每人点歌上限。</p>
        <p>发给 AI 的那段话能控制房间，请只发给房间里的人。改过密码后，需要重新扫码。</p>`],
      ['底部的卡拉OK 功能', `<ul>
        <li><b>上一首 / 下一首：</b>在队列里切歌。</li>
        <li><b>鼓：</b>按歌曲的拍号和速度自动配鼓点。如果歌曲自带鼓轨，这个按钮就开关自带的鼓。</li>
        <li><b>导唱：</b>用女声或男声哼出主旋律。想听真人声唱出中文或英文歌词，选「调音台 → 导唱方式 → 真人声」。第一次使用要下载约 450 MB，较新的电脑效果最好。</li>
        <li><b>调音台：</b>主乐器、两种鼓组、节奏型，以及每一轨的控制条。「设置 → 乐曲与声部」里也有鼓，任何声部都可以换成「打击乐」。</li>
        <li><b>变调</b>和<b>速度</b>与练唱时一样。</li></ul>`],
      ['调音台和麦克风', `<ul>
        <li><b>+ 乐器：</b>加一种乐器，为任何歌曲伴奏。可以选它演奏什么：和弦、低音、主旋律或第二声部。最多加八种。</li>
        <li><b>+ 麦克风：</b>接入歌手的麦克风，最多四支。麦克风在播放声音的设备上打开，那台设备的浏览器会请求许可。人声只送到音箱，不会录音，也不会上传。</li>
        <li>每一轨都有音色、混响、声像旋钮，<b>M</b>（静音）、<b>S</b>（独奏）和推子。上下拖动旋钮调节，双击恢复正常。</li>
        <li><b>自动平衡：</b>让人声和乐器的音量相配，有人唱歌时音乐会稍微降低。推子决定每一轨突出多少。它能平衡麦克风和内置声音，不能平衡通过 MIDI 演奏的乐器。</li>
        <li><b>音准提示：</b>显示主旋律和您唱出的线。线粗表示音准。唱哪个八度都可以。</li>
        <li><b>有啸叫声？</b>让麦克风背对音箱，或把推子拉低。用电脑自带麦克风时，请勾选「减少回声」。蓝牙麦克风和音箱有延迟，请用有线的。</li></ul>`],
      ['支持的文件', `<ul class="help-formats">${formatList}</ul>
        <p>Guitar Pro、Capella、MEI 和 Humdrum 第一次打开时需要联网。</p>
        <p>Finale、Sibelius、Dorico 的文件不能直接打开，请先导出为 MusicXML；LilyPond 请导出 MIDI。PDF 和乐谱照片是图片，请先用识谱软件转换。</p>`],
      ['声音', `<ul>
        <li>用顶部的声音输出按钮：依次切换「自动 → MIDI → 扬声器」。「自动」在连接了 MIDI 设备时用它，否则用扬声器。用 MIDI 时，鼓走第 10 通道，混音由您的音响设备处理。</li>
        <li>所有音色都是免费的：VSCO 2 Community Edition（CC0）、Splendid Grand Piano（公有领域）、Musyng Kite（CC BY-SA 3.0）。真人声是 CHiAKi v1.8.3（DiffSinger），按其自有条款使用。<a href="https://github.com/zywh/musepiano/blob/main/public/sounds/README.md" target="_blank" rel="noopener">来源和许可</a></li>
        <li><b>iPhone 或 iPad 没有声音？</b>请在播放时调高音量。iOS 16 及更早的版本还要关闭静音模式。</li>
        <li><b>找不到 MIDI 设备？</b>请用 Chrome 或 Edge，并允许使用 MIDI。</li></ul>`],
    ],
  },
};

export function openHelp(lang) {
  const h = HELP[lang === 'zh' ? 'zh' : 'en'];
  const dialog = document.getElementById('help-dialog');
  document.getElementById('help-title').textContent = h.title;
  document.getElementById('help-close').setAttribute('aria-label', h.close);
  document.getElementById('help-content').innerHTML = h.sections
    .map(([title, body], i) => `<details${i < 2 ? ' open' : ''}><summary>${title}</summary>${body}</details>`)
    .join('');
  document.getElementById('help-changes').textContent = h.changes;
  if (!dialog.open) dialog.showModal();
  fetch('/api/health')
    .then((r) => r.json())
    .then((s) => { document.getElementById('help-version').textContent = `${h.version} ${s.version}`; })
    .catch(() => {});
}
