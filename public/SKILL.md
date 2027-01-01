---
name: piano-voice
description: Control the MusePiano choir practice player (https://musepiano.ca) over MCP, browser JS, or URL hash from one spoken or typed agent command in English (play, pause, part, measure, tempo, staff score, karaoke, profiles, UI language).
---

# Piano Voice Control (`musepiano.ca`)

Use when the user, by voice or text in any agent (Muse, Antigravity, Codex, Claude), asks to control choir rehearsal playback: play, stop, pause, continue, next/previous part, solo a part (SATB / piano), jump to a measure or lyric, adjust tempo, loop bars, toggle the metronome click, switch between Staff Score and Karaoke views, switch UI language (Chinese / English), or apply a rehearsal profile.

## Facts (reason from these, do not assume more)

- The hosted player lives at `https://musepiano.ca`.
- A published copy of this skill lives at `https://musepiano.ca/SKILL.md` (source: `public/SKILL.md` in the MusePiano repo).
- **Streamable HTTP MCP server**: `https://musepiano.ca/mcp?room=XXXX` bridges any MCP-capable agent directly to the live browser tab over a Cloudflare Durable Object WebSocket — the agent does **not** need browser automation or to be on the same laptop!
  - Find or edit the room code in the player header pill (`Room XXXX`) or **Setup → Connect AI**.
  - Pass the room via `?room=XXXX` in the MCP URL, `X-Piano-Room: XXXX` header, or the optional `room` argument on any tool call (defaults to `DEFAULT`).
- **Bilingual UI (Chinese / English)**:
  - Full Chinese (`lang: 'zh'`) and English (`lang: 'en'`) support across the header, staff score headers/badges, Karaoke stage, Setup drawer, agent toasts, and built-in demos (a Chinese SATB demo for `zh`, *Amazing Grace* for `en`).
  - Switch via `lang: 'zh' | 'en'` in `piano_set_view` / `piano_control`, URL `#lang=zh|en`, or the header language toggle (persisted in `localStorage`).
- **Views, Live Piano Keyboard & Profiles**:
  - **Score view** (`view: 'score'`): live-synced staff notation with part badges, active-note highlighting, lyrics, and click-to-jump measures.
  - **Karaoke view** (`view: 'karaoke'`): atmospheric animated concert-stage background with large synced lyrics and smooth syllable sweep.
  - **Always-on live piano keyboard**: docked persistently at the bottom above the transport bar in **both** views, lighting up live as notes sound.
  - **Profiles** (over MCP or URL hash; there is no profile picker in the page — the header has one Karaoke/Score toggle button and one Auto/MIDI/Speakers output button): built-in presets `choir-midi` (Choir Rehearsal MIDI), `choir-audio` (Choir Practice Speakers), and `karaoke` (Karaoke Sing-Along), plus custom saved profiles.
- **Audio output**: defaults to MIDI device (`output: 'auto'` prefers MIDI, falls back to built-in audio). For laptop speakers / built-in audio, set `output: 'audio'`.
  Supports MIDI/KAR, MuseScore, MusicXML, Guitar Pro, ABC, MEI, Humdrum and UltraStar files and built-in 4-part SATB demos (`piano_load_song` with `demo: true`, optional `lang: 'zh'|'en'`).
- **Karaoke rooms**: several people can open the same room and share one song queue. One page (the stage, or main device) leads; all others play along in time by themselves, each with its own parts and output if wanted (`karaoke_devices`). For the next or previous **song**, use `karaoke_queue`; `piano_control` `next`/`prev` change the voice **part**.
- **Creating a room**: when the user asks for a karaoke room, call `karaoke_create_room` (no page has to be open), give them `roomLink` (`https://musepiano.ca/room/XXXX`) to open on the computer with the speakers and to send to friends, and pass that `room` with every later call. To let people learn the songs at home first (在家练唱), send them `practiceLink` (`https://musepiano.ca/practice/XXXX`): the score and parts on their own page, without touching the room. Without MCP, make up a code and give them `https://musepiano.ca/room/<code>`: opening it creates the room.
- **Private rooms** need the room key: use the MCP URL exactly as the join page gives it (`?room=XXXX&key=…&name=…`), or pass the password or key as `password` with the call. If a call says the room is private, ask the user for the room password. Never read the key or password aloud.
- **Input aliases**: the part argument also accepts Chinese voice-part names as aliases — soprano = 女高, alto = 女低, tenor = 男高, bass = 男低, piano = 钢琴, all = 全部, voices = 声部. Everything else in this document is English; the aliases exist so Chinese-speaking users can name parts in their own language.

## One utterance = one call = one line back

Do not explore the DOM, take screenshots, or chain unnecessary steps. Pick the first route you have:

### Route 1 — Streamable HTTP MCP (preferred, works from any device)

Configure your MCP client (Muse, Antigravity, Claude, Codex) with:

```json
{
  "mcpServers": {
    "piano": {
      "type": "http",
      "url": "https://musepiano.ca/mcp?room=XXXX"
    }
  }
}
```

Available MCP tools:

1. **`piano_control`** — single-call rehearsal control:
   - `action`: `'play' | 'pause' | 'stop' | 'next' | 'prev' | 'status'`
   - `part`: `'soprano' | 'alto' | 'tenor' | 'bass' | 'piano' | 'all' | 'voices'`, a Chinese alias (see Facts), or track name/index
   - `measure`: bar number (1-based)
   - `pass`: with `measure`, in a score with repeats: which time through (`2` = the second time). `playOrder` in the state lists the runs of bars in playing order; `null` means front to back
   - `tempoPct`: `40–160`
   - `transpose`: `-12–12` semitones from the original key (`0` = original)
   - `click`: `boolean`
   - `output`: `'auto' | 'midi' | 'audio'`
   - `timbre`: `'<part>:<timbre>'` (e.g. `'tenor:strings'`) or bare timbre (`grand-piano|choir|strings|organ|flute|violin|cello`, or any other of the 128 General MIDI instruments: ids in `instruments` of `karaoke_mixer`); percussion: `drum-kit|electronic-drums`, which without a part apply to the song's drum part. In the score view a part that is on alone plays as `grand-piano` by itself, and gets its own sound back with other parts; a `timbre` sent for it wins
   - `masterVol`: `0–100`
   - `view`: `'karaoke' | 'score'`
   - `lang`: `'zh' | 'en'` (switch UI language)
   - `profile`: profile ID (`'choir-midi'`, `'choir-audio'`, `'karaoke'`, or custom)
   - `loopStart`, `loopEnd`, `clearLoop`: A-B measure loop controls
   - Karaoke view only: `drum` (`boolean`), `drumKit` (`'acoustic' | 'electronic'`), `drumStyle` (`'auto' | 'ballad' | 'pop' | 'rock' | 'disco' | 'bossa' | 'swing'`), `drumVol` (`0–100`), `guide` (guide voice: `'off' | 'female' | 'male'`), `guideStyle` (`'hum'`, or `'sing'` for a realistic voice that sings the lyrics; its first use downloads about 450 MB to the computer that makes the sound, so say so before you turn it on; `karaoke.singing` in the state shows the progress), `guideVol` (`0–100`), `instrument` (timbre)
   - `off`, `on`: turn single instruments or voices off and on, by the names in `piano_list_tracks`: `off: ['violin']` (all violins), `off: ['all'], on: ['cello']` (only the cello). The rest stay as they are. The instrument that a part plays works too, in English or Chinese. In Karaoke also `'drums'` and `'guide'`.
   - `tracks`: `[{ index, mute, vol, timbre }]` changes single tracks (each part plays one sound); `midiDevice`, `speaker` (name or part of it), `testSound`, `lyricSize` (`'s' | 'm' | 'l'`), `theme` (`'dark' | 'light'`), `saveProfile` (name), `deleteProfile` (ID)
   - `parts`: add, remove and customize the song's parts, in both views: `{ remove: ['alto'] }`, `{ restore: ['alto'] }`, `{ add: [{ copyOf: 'soprano', timbre: 'flute' }] }` (the same notes with another sound), `{ change: [{ part: 'part2', name: 'Amy', color: '#38bdf8', position: 1 }] }`, `{ reset: true }`. The song file does not change, and the page remembers this for the song. To silence a part for a moment, use `off`
   - `room`: optional room code override; `password`: for a private room
   - `parts.change` with `hidden: true` collapses the row in place. Use `false` to expand it. This also updates Setup → Tracks without changing the sound. Use `parts.add` with `copyOf` and `jianpu: true` for a separate numbered notation row.
   - `focusMode` and `scoreHighlights` take booleans in both `piano_control` and `piano_set_view`. Focus mode hides the toolbars on a loaded score. Highlights follow the current measure, sounding notes and sung words.
2. **`piano_get_state`** — returns `room`, `connectionStatus`, `focusMode`, `scoreHighlights`, `highlightedMeasure`, `highlightedNoteIds`, `highlightedLyrics` and live player state (`loaded`, `title`, `playing`, `paused`, `measure`, `totalMeasures`, `tempoPct`, `transpose`, `bpm`, `keyLabel`, `timeSig`, `tracks`, `view`, `lang`, `profile`, `loop`, `currentLyric`, `nextLyric`). When parts sing different words at the same time, `currentLyric` has them all, with ` / ` between them.
3. **`piano_set_view`** — switch `view` (`karaoke` | `score`), `lang` (`zh` | `en`), `theme` (`dark` | `light`), or `profile` without restarting playback.
4. **`piano_list_tracks`** — list all tracks/parts (SATB & piano) with `on` (heard now), mute, solo, volume, and timbre. A part with `removed: true` was taken away.
5. **`piano_get_measures`** — get measure metadata (bar number, time/key sig, tempo, lyrics) for optional `{ start, end }` so you can locate lyrics or sections before jumping. Parts that sing different words in a bar are separated by ` / `.
6. **`piano_load_song`** — load the built-in choir demo (`{ demo: true }` or `{ demo: true, lang: 'zh' | 'en' }`) or a score file URL (`{ url: "https://..." }`), or switch to a song that is already open on the page or in the room (`{ song: "part of its title" }`; `piano_get_state` lists them as `songs`).
7. **`karaoke_queue`** — the room's shared song queue. `action`: `'list' | 'next' | 'prev' | 'play' | 'add' | 'browse' | 'top' | 'remove' | 'clear'`. `play`, `top` and `remove` take `song` (number in the up-next list, or part of the title); `add` takes `url`, or `content` with `filename` (text such as ABC or MusicXML as it is; other files with `base64: true`), or `demo: true`; plus optional `title` and `singer`. For many songs at once, `url` can be a shared Google Drive, Dropbox or GitHub folder, a zip file, or several links separated by spaces: `browse` lists what is there, and `add` takes everything, or only `files: ['1', 'part of a name']`. One call adds up to 30.
8. **`karaoke_create_room`** — opens a new room and returns `room`, `roomLink`, `practiceLink` and `organiserKey`, and for a private room `organiserLink`, for the organiser alone. Optional: `code` (only if the user wants a particular one), `newPassword`, `autoplay`, `songsPerPerson`. Then pass `room`, and `organiserKey` as `password`, with every call. Never read the key aloud.
9. **`karaoke_room`** — no arguments: who is here, `roomLink` for the main display and for inviting others, `practiceLink` for practising at home, the settings, and which page makes the sound. `playOn`: `'display'` or a page's name moves the sound. Organiser's agent only: `newPassword` (`''` opens the room), `autoplay`, `songsPerPerson` (`0` = no limit).
10. **`karaoke_close_room`** — ends the room for good: deletes its songs and sends everyone out. Organiser's agent only. Call it with no arguments first, tell the user what would be deleted, and call it with `confirm: true` only after they agree.
11. **`karaoke_mixer`** — the karaoke mixing desk. No arguments: all channels with settings, `instruments`, `plays`, `microphones`, and for each microphone `pitch` (`note`, `cents`, `match`: `'in tune' | 'too high' | 'too low'`). `add`: `[{ instrument, plays }]` (`plays`: `'chords' | 'rhythm' | 'arpeggio' | 'bass' | 'melody' | 'harmony'`) or `[{ microphone: 'default', name }]`; `remove`: ids such as `['added1']`; `channels`: `[{ channel, vol 0–100, pan -100–100, low/mid/high -12–12 dB, reverb 0–100, mute, solo, instrument, plays, octave }]`, where `channel` is an id or a name; `autoBalance`, `pitchGuide`, `reset`. Works in Karaoke view.
12. **`karaoke_devices`** — several phones and computers playing one song in time, each with its own parts. No arguments: every device with `plays`, `parts`, `output`, `shiftMs`. `devices`: `[{ device, play, parts, output, midiDevice, volume, shiftMs }]`, where `device` is an id, a name or `'main'`. "Amy's phone plays the drums, the laptop the piano over MIDI" is `[{ device: 'Amy', play: true, parts: ['drums'] }, { device: 'Laptop', play: true, parts: ['piano'], output: 'midi' }]`; the main device leaves those parts to them. `parts: ['rest']` is what no other device chose. Play, pause, tempo, key and mix are shared, so change them with the other tools. If a result says `waiting`, ask that device's user to tap its screen once.
13. **`piano_switch_room`** — move the organiser's main display only when requested. Pass the current `room`, its `organiserKey` as `password` or the organiser connection, and the destination `toRoom` as a string. Keep leading zeros. The response acknowledges the switch request. Check `piano_get_state` in the destination before reporting success. A private room can prompt on the display. Use the destination's credentials for later calls. To control another room without moving the display, just pass `room` with that call.

### Route 2 — Browser JavaScript fallback (same laptop)

Wait for `window.__PIANO_READY__`, then make one call:

```js
await PlayerAPI.applyCommand({
  action: 'play', part: 'tenor', measure: 12, tempoPct: 85,
  view: 'score', lang: 'en'
})
```

Pure state read: `PlayerAPI.state()`. Demo piece: `await PlayerAPI.loadDemo('en')` or `await PlayerAPI.loadDemo('zh')` (defaults to active `lang`). Measures + lyrics: `PlayerAPI.getMeasures(start, end)`.

### Route 3 — URL Hash fallback (no MCP / no JS access)

Reply with one ready link (executes on load and on hash change):

`https://musepiano.ca/#solo=tenor&jump=12&tempo=85&view=score&lang=en`

Hash tokens: `play stop pause next prev all solo=<part> jump=<bar> from=<bar> tempo=<40-160> transpose=<-12..12> click=1|0 preset=all|piano|voices output=auto|midi|audio timbre=<part>:<timbre> view=karaoke|score lang=zh|en profile=<id> room=<XXXX>`.

## Mapping speech to a single call

| User says | Call (`piano_control`, `piano_set_view`, or `piano_load_song`) |
|---|---|
| play / continue | `piano_control({ action: 'play' })` |
| stop | `piano_control({ action: 'stop' })` — always first |
| pause | `piano_control({ action: 'pause' })` |
| next part / previous part | `piano_control({ action: 'next' })` (`prev` for previous) |
| tenor only | `piano_control({ action: 'play', part: 'tenor' })` |
| switch to alto (while playing, no restart) | `piano_control({ action: 'status', part: 'alto' })` |
| from bar 30 again | `piano_control({ action: 'play', measure: 30 })` |
| loop bars 8–16 | `piano_control({ action: 'play', loopStart: 8, loopEnd: 16 })` |
| clear loop | `piano_control({ action: 'status', clearLoop: true })` |
| slower / faster | read `piano_get_state()`, then `piano_control({ action: 'status', tempoPct: ∓10 })` |
| key up / key down | read `piano_get_state()`, then `piano_control({ action: 'status', transpose: current ±1 })` |
| original key | `piano_control({ action: 'status', transpose: 0 })` |
| click on / off | `piano_control({ action: 'status', click: true/false })` |
| all together / piano only / voices only | `part: 'all'` · `part: 'piano'` · `part: 'voices'` |
| built-in audio / laptop speakers | `piano_control({ action: 'play', output: 'audio' })` |
| tenor as strings | `piano_control({ action: 'status', timbre: 'tenor:strings' })` |
| hide / show alto on the score | `piano_control({ parts: { change: [{ part: 'alto', hidden: true }] } })` / use `false` to show |
| enter / exit focus mode | `piano_set_view({ view: 'score', focusMode: true })` / use `false` to exit |
| highlight the music | `piano_set_view({ scoreHighlights: true })` |
| score mode | `piano_set_view({ view: 'score' })` |
| karaoke mode | `piano_set_view({ view: 'karaoke' })` |
| switch to Chinese / switch to English | `piano_set_view({ lang: 'zh' })` · `piano_set_view({ lang: 'en' })` |
| choir midi profile | `piano_set_view({ profile: 'choir-midi' })` |
| play the demo | `piano_load_song({ demo: true })` |
| next song / 下一首 / 切歌 | `karaoke_queue({ action: 'next' })` |
| previous song / 上一首 | `karaoke_queue({ action: 'prev' })` |
| what's in the queue / 队列里有什么 | `karaoke_queue({ action: 'list' })` |
| sing Amazing Grace now | `karaoke_queue({ action: 'play', song: 'Amazing Grace' })` |
| put number 3 first / 置顶 / 插队 | `karaoke_queue({ action: 'top', song: '3' })` |
| add this song (+ link) for Amy / 点歌 | `karaoke_queue({ action: 'add', url: 'https://…', singer: 'Amy' })` |
| add all songs in this folder (+ link) | `karaoke_queue({ action: 'add', url: 'https://drive.google.com/drive/folders/…' })` |
| what's in this folder? / 这个文件夹里有什么歌 | `karaoke_queue({ action: 'browse', url: 'https://…' })` |
| add this file / a tune you wrote | `karaoke_queue({ action: 'add', content: 'X:1…', filename: 'song.abc', title: '…' })` |
| create a karaoke room / 帮我开一个卡拉OK房间 | `karaoke_create_room({})`, then share `roomLink` |
| who's here / 房间里有谁 | `karaoke_room({})` |
| close the room / 关闭房间 | `karaoke_close_room({})`, ask, then `karaoke_close_room({ confirm: true })` |
| how do others join / 怎么邀请 | `karaoke_room({})`, then share `roomLink` |
| drums off / 关掉鼓 | `piano_control({ action: 'status', drum: false })` |
| add a violin / 加小提琴 | `karaoke_mixer({ add: [{ instrument: 'violin' }] })` |
| hum the tune, man's voice / 男声导唱 | `piano_control({ action: 'status', guide: 'male', guideStyle: 'hum' })` |
| sing the words with a real voice / 用真人声唱 | `piano_control({ action: 'status', guide: 'female', guideStyle: 'sing' })` |
| add a cello bass line / 加大提琴低音 | `karaoke_mixer({ add: [{ instrument: 'cello', plays: 'bass' }] })` |
| add a microphone for Amy / 加麦克风 | `karaoke_mixer({ add: [{ microphone: 'default', name: 'Amy' }] })` |
| Amy louder, more reverb / 人声大一点 | `karaoke_mixer({ channels: [{ channel: 'Amy', vol: 85, reverb: 50 }] })` |
| am I in tune? / 我唱准了吗 | `karaoke_mixer({})`, then read `pitch` |

Combine everything in one utterance into one call ("alto, from bar 12, a bit slower, score view, in Chinese" → single `piano_control` with `lang: 'zh'`, `part: 'alto'`, `measure: 12`, `tempoPct: 85`, `view: 'score'`, `action: 'play'`). Use `play` when the user wants to hear it now; use `status` or `piano_set_view` for live changes that must not restart playback.

## Reply and edge rules

- Match the user's language and reply with at most one short line from the returned state, e.g. `▶ Tenor · Bar 12 · 85%`. Keep voice responses brief so the room hears music, not narration.
- If no browser tab is connected to the room, ask the user in one line to open `https://musepiano.ca` and check the room code in **Setup → Connect AI**.
- If `state.loaded` is false, offer to load the demo (`piano_load_song({ demo: true })`) or ask the human to drop a MIDI/MuseScore/MusicXML file on the page.
- If a part name matches no track, list `state.tracks[].name` in one line and ask which one. Never guess silently.
- Human controls on the page always stay authoritative; re-read state once if playback does not match your last call.
