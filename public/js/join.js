// The page a phone opens after scanning the room's QR code: connect an AI agent to the room,
// or use the phone as a remote control. It holds no connection to the room itself.

const TEXT = {
  en: {
    other: '中文',
    title: 'Join room {room}',
    titleNoRoom: 'Join a karaoke room',
    askCode: 'Enter the room code shown on the main display.',
    loading: 'Looking for the room…',
    ready: 'You’re in. The music and lyrics are on the main display. Connect your AI, or use this phone as a remote.',
    organiser: 'You’re in as the organiser, so your AI can also change the room settings.',
    noDisplay: 'The main display is not open yet. You can already connect.',
    locked: 'This room is private.',
    failed: 'Could not reach the room. Check your connection and reload the page.',
    continue: 'Continue',
    passwordAsk: 'Room password',
    enter: 'Enter',
    bad_password: 'Wrong password.',
    too_many_tries: 'Too many wrong passwords. Wait five minutes, then try again.',
    name: 'Your name, shown on songs you add',
    museTitle: 'Connect Muse',
    muse1: 'Copy this message.',
    copyMuse: 'Copy message for Muse',
    muse2: 'Open the Muse app, start a new chat, paste and send it.',
    muse3: 'Approve the connection if Muse asks. Then talk or type, for example “next song”.',
    showMessage: 'Show the message',
    otherTitle: 'Another AI',
    copyPrompt: 'Copy prompt',
    copyAddress: 'Copy address',
    copyCommand: 'Copy command',
    copied: 'Copied',
    practiceTitle: 'Practise the songs',
    practiceText: 'See the score and hear your part on this device, as often as you like. The room’s music is not affected.',
    practiceOpen: 'Open practice',
    remoteTitle: 'No AI? Use this phone as a remote',
    remoteText: 'Upload songs from this phone, change the queue and control the music. The sound stays on the main display, unless you choose to play along here, for example only the drums.',
    remoteOpen: 'Open the remote',
    sayTitle: 'Things to say',
    phrases: ['What’s in the queue?', 'Next song. Go back to the last one.', 'Add this song for Amy (with a link or file)', 'Put Amazing Grace first.', 'Drums off. Bossa rhythm. Add a violin.', 'Hum the tune in a man’s voice.', 'Down two semitones, a bit slower.', 'Who’s here?'],
    keepPrivate: 'The message and address let their holder control this room, so share them only with people in it.',
    agents: {
      any: ['Any agent', ['Copy the prompt and paste it into your agent.', 'If it can add MCP servers or run commands, it connects itself. If not, it tells you what to do.'], 'copyPrompt'],
      claude: ['Claude', ['On claude.ai, open Customize, then Connectors.', 'Choose Add custom connector and paste the address. If asked about sign-in, choose No sign-in.', 'Start a new chat and say “who’s in my karaoke room?”'], 'copyAddress'],
      chatgpt: ['ChatGPT', ['On a computer, open chatgpt.com/plugins, press + and choose Add custom MCP server.', 'Paste the address, with no authentication, and create it.', 'Start a new chat that uses it.'], 'copyAddress'],
      codex: ['Codex', ['Run this command, then start Codex.', 'In a Codex cloud task, use the prompt under Any agent.'], 'copyCommand'],
      gemini: ['Gemini', ['On a computer, open gemini.google.com, Settings, Connected Apps, then Add a custom app. Google offers this in the US, in English.', 'Paste the address. Afterwards it also works in the Gemini phone app: type @ to choose it.'], 'copyAddress'],
    },
  },
  zh: {
    other: 'English',
    title: '加入房间 {room}',
    titleNoRoom: '加入点歌房',
    askCode: '请输入主屏幕上显示的房间号。',
    loading: '正在查找房间……',
    ready: '已加入。音乐和歌词都在主屏幕上。您可以连接自己的 AI，或把这部手机当遥控器。',
    organiser: '您以组织者身份加入，您的 AI 还可以修改房间设置。',
    noDisplay: '主屏幕还没有打开，可以先连接。',
    locked: '这是私密房间。',
    failed: '连不上房间，请检查网络后刷新页面。',
    continue: '继续',
    passwordAsk: '房间密码',
    enter: '进入',
    bad_password: '密码不对。',
    too_many_tries: '密码输错太多次，请五分钟后再试。',
    name: '您的名字，会显示在您点的歌上',
    museTitle: '连接 Muse',
    muse1: '复制这段话。',
    copyMuse: '复制给 Muse 的话',
    muse2: '打开 Muse 应用，新建对话，粘贴并发送。',
    muse3: 'Muse 询问时请同意连接。之后直接说话或打字，比如「下一首」。',
    showMessage: '查看这段话',
    otherTitle: '用其他 AI',
    copyPrompt: '复制提示词',
    copyAddress: '复制地址',
    copyCommand: '复制命令',
    copied: '已复制',
    practiceTitle: '练唱',
    practiceText: '在这台设备上看乐谱、听自己的声部，想练几遍都行，不会影响房间里的音乐。',
    practiceOpen: '开始练唱',
    remoteTitle: '没有 AI？用手机当遥控器',
    remoteText: '从这部手机上传歌曲、调整队列、控制播放。声音仍然从主屏幕那台设备出来；您也可以让这部手机一起播放，比如只打鼓。',
    remoteOpen: '打开遥控器',
    sayTitle: '可以这样说',
    phrases: ['队列里有什么歌？', '下一首。回到上一首。', '帮小美点这首歌（附上链接或文件）', '把奇异恩典置顶。', '关掉鼓。换成波萨诺瓦节奏。加小提琴。', '用男声哼旋律。', '降两个半音，慢一点。', '房间里有谁？'],
    keepPrivate: '拿到这段话或地址的人就能控制这个房间，请只发给房间里的人。',
    agents: {
      any: ['任何 AI', ['复制提示词，粘贴给您的 AI。', '能添加 MCP 服务器或运行命令的 AI 会自己连上；不能的话，它会告诉您怎么做。'], 'copyPrompt'],
      claude: ['Claude', ['在 claude.ai 打开 Customize → Connectors。', '选 Add custom connector，粘贴地址。如果问到登录方式，选 No sign-in。', '新建对话，说「我的点歌房里有谁？」'], 'copyAddress'],
      chatgpt: ['ChatGPT', ['在电脑上打开 chatgpt.com/plugins，按 +，选 Add custom MCP server。', '粘贴地址，不需要身份验证，然后创建。', '新建对话并使用它。'], 'copyAddress'],
      codex: ['Codex', ['运行这条命令，再启动 Codex。', '用 Codex 云端任务时，请用「任何 AI」里的提示词。'], 'copyCommand'],
      gemini: ['Gemini', ['在电脑上打开 gemini.google.com，进入 Settings → Connected Apps → Add a custom app。Google 目前只在美国提供，仅限英文。', '粘贴地址。之后在 Gemini 手机应用里也能用：输入 @ 选择它。'], 'copyAddress'],
    },
  },
};

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const clean = (raw) => String(raw || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
const room = clean(query.get('room'));
const local = ['localhost', '127.0.0.1'].includes(location.hostname);
const origin = local ? 'https://musepiano.ca' : location.origin;
let lang = localStorage.getItem('piano.lang') || (navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en');
let agent = 'any';
let status = null; // The server's answer, once the room has been reached
let failed = false;

const secretsKey = `piano.room.${room}`;
const secrets = () => {
  try {
    return JSON.parse(localStorage.getItem(secretsKey) || '{}');
  } catch {
    return {};
  }
};
const saveSecrets = (changes) => localStorage.setItem(secretsKey, JSON.stringify({ ...secrets(), ...changes }));

// The organiser's key travels after the "#", which browsers never send to a server.
const hostKey = new URLSearchParams(location.hash.slice(1)).get('host');
if (room && hostKey) {
  saveSecrets({ hostKey });
  history.replaceState(null, '', location.pathname + location.search);
}

function address() {
  const q = new URLSearchParams({ room });
  const { key, hostKey: host } = secrets();
  if (key) q.set('key', key);
  if (status?.host) q.set('host', host);
  const name = $('name').value.trim();
  if (name) q.set('name', name);
  return `${origin}/mcp?${q}`;
}

function musePrompt() {
  const { key } = secrets();
  const reuse = `room "${room}"${key ? ` and password "${key}"` : ''}`;
  return lang === 'zh'
    ? `请添加一个自定义连接器（MCP 服务器），然后帮我控制点歌房。
名称：MusePiano
传输方式：远程 Streamable HTTP
地址：${address()}
身份验证：不需要
如果已经连接过 MusePiano，就不用再添加，每次调用工具时传入 ${reuse}。
连好后调用 karaoke_room，用一句话告诉我房间里有谁、正在唱什么。之后照我说的操作，回答尽量简短。`
    : `Please add a custom connector (MCP server), then control the karaoke room for me.
Name: MusePiano
Transport: remote Streamable HTTP
URL: ${address()}
Authentication: none
If MusePiano is already connected, don't add it again. Pass ${reuse} with every tool call instead.
Once connected, call karaoke_room and karaoke_queue, and tell me in one line who is here and what is playing. After that, do as I say and keep your answers short.`;
}

function anyPrompt() {
  const { key } = secrets();
  const reuse = `room "${room}"${key ? ` and password "${key}"` : ''}`;
  return `Connect to my MusePiano karaoke room ${room} and control it for me.

MCP server (Streamable HTTP, no sign-in):
${address()}

1. If you can add MCP servers or connectors, add this one as "musepiano". If it is already connected, use it and pass ${reuse} with every tool call.
2. If you cannot, but can run commands, send JSON-RPC to the same address:
curl -s '${address()}' -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"karaoke_queue","arguments":{"action":"list"}}}'
"method":"tools/list" lists every tool.
3. If you can do neither, tell me so and explain how to add an MCP server in this app.

Guide to the tools: ${origin}/SKILL.md
Once connected, call karaoke_room and karaoke_queue, and tell me in one line who is here and what is playing. After that, do as I say. Answer briefly, in ${lang === 'zh' ? 'Chinese' : 'my language'}.`;
}

const agentText = () => (agent === 'any' ? anyPrompt() : agent === 'codex' ? `codex mcp add musepiano --url "${address()}"` : address());

function render() {
  const s = TEXT[lang];
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = s[el.dataset.t]; });
  $('join-lang').textContent = s.other;
  $('join-title').textContent = room ? s.title.replace('{room}', room) : s.titleNoRoom;
  document.title = $('join-title').textContent + ' · MusePiano';
  $('code-form').hidden = !!room;
  $('code').placeholder = 'XXXX';
  $('pass-form').hidden = !status || status.joined;
  $('joined').hidden = !status?.joined;
  $('join-status').textContent = !room ? s.askCode
    : failed ? s.failed
    : !status ? s.loading
    : !status.joined ? s.locked
    : [status.host ? s.organiser : s.ready, status.displayOpen ? '' : s.noDisplay].filter(Boolean).join(' ');
  if (!status?.joined) return;

  $('muse-text').textContent = musePrompt();
  $('open-remote').href = `/?${new URLSearchParams({ room, view: 'karaoke', remote: '1', lang })}`;
  $('open-practice').href = `/practice/${encodeURIComponent(room)}?${new URLSearchParams({ lang })}`;
  $('phrases').replaceChildren(...s.phrases.map((p) => Object.assign(document.createElement('li'), { textContent: p })));
  $('agents').replaceChildren(...Object.entries(s.agents).map(([id, [label]]) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    b.dataset.agent = id;
    b.setAttribute('aria-pressed', String(id === agent));
    b.onclick = () => { agent = id; render(); };
    return b;
  }));
  const [, steps, copyLabel] = s.agents[agent];
  $('agent-steps').replaceChildren(...steps.map((p) => Object.assign(document.createElement('li'), { textContent: p })));
  $('agent-text').textContent = agentText();
  $('copy-agent').textContent = s[copyLabel];
}

async function join(password) {
  const { key, hostKey: host } = secrets();
  const res = await fetch(`/api/rooms/${encodeURIComponent(room)}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, hostKey: host, password }),
  });
  const out = await res.json();
  if (!out.ok) throw Object.assign(new Error(out.error), { code: out.code });
  if (out.joined) saveSecrets({ key: out.key });
  status = out;
  render();
}

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  button.textContent = TEXT[lang].copied;
  setTimeout(render, 1600);
}

$('join-lang').onclick = () => {
  lang = lang === 'zh' ? 'en' : 'zh';
  localStorage.setItem('piano.lang', lang);
  render();
};
$('code-form').onsubmit = (e) => {
  e.preventDefault();
  const code = clean($('code').value);
  if (code) location.search = `?room=${code}`;
};
$('pass-form').onsubmit = async (e) => {
  e.preventDefault();
  $('pass-error').textContent = '';
  try {
    await join($('pass').value);
  } catch (err) {
    $('pass-error').textContent = TEXT[lang][err.code] || TEXT[lang].failed;
  }
};
$('name').value = localStorage.getItem('piano.singer') || '';
$('name').oninput = () => {
  localStorage.setItem('piano.singer', $('name').value.trim());
  render();
};
$('copy-muse').onclick = (e) => copy(musePrompt(), e.currentTarget);
$('copy-agent').onclick = (e) => copy(agentText(), e.currentTarget);

render();
if (room) {
  join().catch(() => {
    failed = true;
    render();
  });
}
