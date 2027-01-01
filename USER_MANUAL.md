# MusePiano User Manual

The short version: **open the website → load a score → press play.**

## Getting started

1. Open **https://musepiano.ca** in Chrome or Edge (needed for MIDI; other browsers work for built-in audio).
2. Load a score: drag and drop a file onto the page, or use the file picker. In Score you can open several files at once and switch between them in the menu at the top, which also has the songs of the room. In Karaoke, files go into the queue.
   Supported formats: `.mid` / `.midi` / `.kar` / `.rmi` · `.mscz` / `.mscx` · `.musicxml` / `.mxl` / `.xml` · Guitar Pro `.gp3`–`.gp5` / `.gpx` / `.gp` · Capella `.capx` · `.abc` · `.mei` · Humdrum `.krn` · UltraStar `.txt`.
   Finale, Sibelius and Dorico: export as MusicXML first. PDFs and photos are pictures, so run them through a music scanning app.
   No file handy? Load the built-in demo piece, or try one from the `samples/` folder of the GitHub repo.
3. Press **Play**.

That's it. Everything below is refinement.

## Read scores offline on iPhone and iPad

1. In Safari, open [MusePiano](https://musepiano.ca/), tap **Share**, then **Add to Home Screen**. Turn on **Open as Web App** if shown and tap **Add**.
2. While online, launch **MusePiano** from the new icon. Wait for **Ready for offline reading on this device**. Save scores inside the installed app because Safari can have a separate library.
3. Choose **Add files** to import one or more scores directly from Files. To save a choir score, enter the practice room code, open the song and choose **Setup → Song → Offline scores → Save current score**. Repeat for each song.
4. Before rehearsal, try opening the app in airplane mode. Tap a title to read it and swipe left or right to browse. Tap **Library** to switch scores.

Saved scores stay on this device. Opening a saved copy leaves the live room. **Remove** deletes only the local copy after confirmation. Keep the originals, as clearing site data or running low on device storage can erase offline copies. Live rooms, some file importers and some instrument sounds require a connection.

## The two views

- **Score** — follow the staff notation and practise part by part (below).
- **Karaoke** — a big follow-along stage view with synced lyrics, made for singing along.

One button at the top switches between **Karaoke** and **Score**. Beside it, the output button cycles **Auto → MIDI → Speakers**: **Auto** plays on a MIDI piano/keyboard when one is connected, otherwise through your speakers/headphones.

**Score controls.** Click a part name with **−** to collapse its staff. The name stays in place with a **+** to restore it. This matches **Setup → Tracks** and leaves the sound unchanged. During playback, gold marks the current bar, notes and sung words.

To jump to a bar, click or tap the bar number at the bottom, type the new number and press **Enter** or tap **Go**. Press **Esc** to cancel.

**Read along without playing.** Swipe left on the score to move ahead or right to go back. You can also drag with a mouse or press **→** and **←**. A short swipe moves one bar, or one line when the music wraps. A longer swipe moves farther. This changes only your view, including in focus mode. During playback, the score follows the music again after four seconds.

Click a notehead or a numbered notation digit to focus it and hear that pitch on piano. With the keyboard visible, clicking a note or a key shows its name and octave on the highlighted key. Press **Enter** or **Space** to hear it again. This leaves playback where it is.

Click or tap a piano key to hear it and highlight every matching note in the same octave across the displayed parts. You can also use **←** and **→** to choose a key, then **Enter** or **Space** to play it. Press **Esc** to clear the highlights.

**Focus mode.** Double-click or double-tap the score to hide the toolbars. Tap once or press **Esc** to bring them back. **Shift+F** toggles focus mode. To change rooms, click the number beside **Room** and press **Enter** after editing. **Esc** cancels the edit.

**Large music.** In Score, the page shows the music and one slim bar. **Controls** (or the **H** key) opens the part buttons, key, tempo, the **size** of the music and **Export**; press it again to give the room back to the music. The button with the keys shows or hides the piano keyboard. The button with the four corners (or the **F** key) turns **full screen** on and off, also in Karaoke. iPhones have no full screen for web pages. Each device remembers its choice.

The **?** button at the top opens a short help guide in the page's language.

## Parts

**Setup → Tracks** lists the parts of the open song, in Score and in Karaoke. Press a part's name to:

- give it another **name** or **colour**,
- move it **up or down**, in the list and in the score,
- **remove** it. A removed part is neither shown nor heard. Tap it under the list to bring it back. To silence a part for a moment, press **M** instead.

**+ Add a part** copies a part, so that another instrument plays the same notes: for example, a flute along with the sopranos. In Karaoke the same list has instruments that play along with the song's harmony.

The song file does not change. Each browser remembers its own changes for each song; sound and volume start afresh when a song is opened, except the sound of a copy. **Undo all changes to the parts** takes everything back.

## Karaoke rooms

A karaoke room is one queue of songs that several people share.

1. On the computer connected to your sound system, choose **Karaoke**. This is the main display.
2. Scan the **person** in the queue panel to view scores and play independently on your device. Scan the **robot** to connect an AI to the room. **Invite** enlarges both codes and lets you copy either link. Without a camera, open `musepiano.ca` and type the room code on the start page. The page that opens on the phone connects Muse or another AI to the room, or lets the phone itself play along and control the music.
3. Ask your AI to add a song, or press **Play along**, enter your name and press **Add songs**. You can pick several files at once, or drop them on the page. To add a whole folder, press **From a link** and paste a shared Google Drive, Dropbox or GitHub folder, or a zip file. A Google Drive folder must be shared with **Anyone with the link**.
4. Press nothing: songs play one after another. ▶ plays a song now, ↑ moves it to the front, ✕ removes it.

**Let your AI open the room.** Connect Muse or another AI to `https://musepiano.ca/mcp` once. Then say *"Create a karaoke room"*, and add *"with the password 482913"* for a private one. The AI answers with an address such as `https://musepiano.ca/room/K7PM`. Open it on the computer connected to your sound system: it goes straight to karaoke, in the same room as your AI. Send the same address to your friends; on a phone it opens the page for joining. Songs you asked for before that are already waiting. The address also works typed by hand, with any room code you like. For a private room the AI also has a link for the organiser, which needs no password: keep that one to yourself.

**Practise the songs at home.** Add the songs, then press **Invite → Copy practice link** and send it to everyone, for example `https://musepiano.ca/practice/K7PM`. It opens the score on a phone or a computer. Choose a song in the menu at the top, then use the part buttons, tempo and key as usual. Everyone plays on their own page, so members do not disturb each other or the room, and they cannot change its queue. At the gathering, open the room itself (`https://musepiano.ca/room/K7PM`) on the computer connected to your sound system and press ▶ next to a song. Members can still follow the score with the practice link.

**Every device plays.** Phones and computers in the same room play one song in time, like a band, each with its own parts:

1. Open the room on the other device. On a phone, scan the code and press **Play along**.
2. Tap the page once. Browsers keep a page silent until then. For a silent remote control, press **Stop playing here** in the queue panel.
3. Under **Play together** in the queue panel, tap the parts this device should play, for example only **Drums** on a phone. On a laptop with a MIDI piano, choose only the piano (**Instrument** in Karaoke), and set the output button at the top to **MIDI** (or leave it on **Auto**).

Devices without a choice leave those parts to the others and play the rest. As long as nobody has chosen, every device plays everything. The choice stays for the next songs.

- **Shared by all devices:** play, pause, position, loop, tempo, key, the song, and the mix. Whoever changes one of these changes it everywhere. A part that is muted in the mix is silent on every device.
- **Own to each device:** which parts it plays, its output and volume, and its timing.
- **Timing:** if a device sounds late, as Bluetooth speakers do, press − next to **Timing** until it fits.
- One of them is the **main device**, usually the first computer. The guide voice, the metronome and microphones stay on it. **Lead from this device** moves the lead.
- **Connections that break:** a device comes back by itself, in time and with the same parts. After a reload, tap the page once. If the main device leaves, another one leads and the music goes on.
- Keep the page visible on a phone. When its screen turns off, it stops playing.
- The practice link is separate: a practice page always plays only for itself.

**Who can join** (organiser only): a new room is **Public**, so anyone with the code can join. Choose **Private** to set a password, or keep the six digits it suggests. People and AI agents are then asked for it. When a room turns private or its password changes, everyone's AI has to connect again: scan the code once more.

**Room settings** (organiser only, that is, the first person in):

- **Play the next song automatically** — switch off to wait for someone to press Next song.
- **Waiting songs per person** — keeps the queue fair.
- **Connect the organiser's phone** — a separate QR code. An AI connected through it can also change these settings, so let only the organiser scan it.
- **Close this room** — ends the room for everyone, after asking you once more. Its songs are deleted, every open page goes on to a new empty room, and its place on the site is free again. This cannot be undone. The organiser's AI can do it too: say "close the room".

A blank browser room expires 10 minutes after first entry, even if you refresh. It uses no daily or simultaneous room allowance. Adding the first song or creating a room through an AI reserves a place.

A reserved room holds up to 30 songs, counting the one playing and the ones waiting. Songs that were already sung do not count. It is deleted with its songs 7 days after it was last used, also if a page was left open in it. At most 10 karaoke rooms can be in use on the site at once.

**Songs for several voices.** The stage shows the words of whoever is singing. Words that parts sing together are there once. When parts sing different words at the same time, each has its own line, after its name: **Female**, **Male** or the name of the part. A muted part keeps its words, so that you can sing it yourself. The words of a part that you removed are left out, unless no other part has any.

**Controls at the bottom**, in Karaoke only:

- **Previous song / Next song**
- **Drums** — a drum track that follows the song's metre and tempo. If the song has its own drums, the button switches those.
- **Guide** — hums or sings the tune in a woman's or a man's voice.
- **Mixer** — main instrument, acoustic or electronic kit, rhythm, the guide sound, and a mixing desk with a strip for every channel.

**The real singing voice.** In **Mixer → Guide sound**, choose **Real singing voice**. It sings the lyrics in the file, in Chinese and English, or "la" if there are none. Lyrics in other scripts are hummed.

- The first time, the computer that makes the sound downloads about 450 MB. After that the voice stays in the browser.
- The voice is prepared phrase by phrase, ahead of the music. A phrase that is not ready yet is hummed. A new key or tempo needs new phrases.
- Use a computer with a recent Chrome, Edge or Safari and graphics acceleration. A recent Mac needs about 3 seconds for 10 seconds of singing. Without graphics acceleration, preparing takes several times longer than the song.
- The man's voice sounds young and light.
- It plays through the speakers only. A MIDI device gets the notes, as before.
- The voice is CHiAKi v1.8.3 (DiffSinger). If you publish a recording, [credit it](https://chiaki.ch/en/character/chiaki#terms), for example "Vocal: CHiAKi (DiffSinger)".

**In the mixer:**

- **+ Instrument** adds an instrument that plays along with any song, up to eight. The notes are worked out from the song's own harmony: held, strummed or broken chords, a bass line, the melody, or a second voice. Added instruments stay for the next songs.
- **+ Microphone** adds a singer's microphone, up to four. It opens on the device that plays the sound, which asks for permission. The voice goes to the speakers and is not recorded or sent anywhere. Use a wired microphone; Bluetooth is late.
- **Each strip** has low, mid and high tone, reverb, pan, **M** (mute), **S** (solo), a fader and a level meter. Double-click a knob or a fader for its normal setting. The meters show on the device that plays the sound.
- **Auto balance** matches the levels of singers and instruments, and lowers the music a little while somebody sings. The faders set how far each one stands out.
- **Pitch guide** shows the melody on the stage and the line that each singer draws. The line is thick where it is in tune. The octave does not matter, and there are no points.
- If the speakers howl, turn the microphone away from them or lower its fader. For a laptop's own microphone, tick **Less echo**.

With MIDI output, drums go out on channel 10 and the guide on a free channel, so your own equipment can mix them. Added instruments use the channels that the song leaves free, and pan and reverb are sent as MIDI controls. The tone knobs and auto balance do not affect MIDI instruments.

## Main controls

- **Part buttons (All / S / A / T / B / Piano)** — choose what sounds. Click one part to hear it alone; combine parts to build the mix you need. Each part also has mute, solo, volume and timbre controls in the part list. For a drum part, choose **Percussion**. Each part starts with the instrument that the score file names; you can give it any of the 128 standard ones. In Score, a part that is on alone plays as a piano, so that its notes are easy to pick out; with other parts it has its own sound again.
- **Tempo − / +** — slow a hard passage down (or speed up), shown as a percentage.
- **Key − / +** — transpose up or down by semitones; `0` is the original key.
- **Score view** — the music is one line from left to right. It stands still while the playhead crosses it, then turns to the next page. Scroll sideways to look around; while it plays, it returns to the playhead after about 4 seconds. A part shown alone goes on in more lines below, as many as fit; scroll up and down to look around.
- **Jump** — click any measure in Score view to start from there.
- **Repeat bars** (Setup → Song) — set a start and end measure and the passage repeats until you press **Stop**.
- **Metronome** (Setup → Song) — turn the click on or off.
- **Theme** (Setup → General) — Dark or Light, remembered on each device.

## Connecting a USB-MIDI piano

1. Connect the piano to your computer with a USB-MIDI cable — note the plugs are crossed: cable **IN** goes to the piano's **OUT**, cable **OUT** to the piano's **IN**.
2. Open the player in Chrome or Edge and allow the MIDI permission prompt.
3. Output is automatic: when a MIDI device is present, the player prefers it. The output button at the top cycles **Auto → MIDI → Speakers** if you want to force one.
4. The piano is told which instrument each part plays, so a violin part sounds like a violin if the device has that sound.

## Driving it with an AI (voice control)

MusePiano can be operated by an AI assistant over MCP — you talk, it plays. Scan the robot QR code under **Setup → Connect AI** with your phone and follow the steps; the recommended client is **Muse**.

**You don't click — you talk.** Things you can say:

| You say | MusePiano does |
|---|---|
| "Play." | Starts playback |
| "Pause." / "Stop." | Pauses / stops |
| "Jump to measure 50." | Starts from measure 50 |
| "Bass only." | Solos the bass part |
| "Tenor and bass together." | Plays just those two parts |
| "Just the piano." | Piano part only |
| "Turn off the violins." / "Turn the cello back on." | Silences or brings back those instruments; the rest play on |
| "Soprano and alto, no piano." | The two upper voices, piano off |
| "A bit slower." / "Slower — 90% tempo." | Reduces the tempo |
| "Turn on the metronome click." | Click on |
| "Loop measures 20 to 30." | Repeats that passage |
| "Load this song." (+ a file or URL) | Loads and readies a new score |
| "Next song." / "Previous song." | Moves through the karaoke queue |
| "Put Amazing Grace first." | Moves that song to the front |
| "What's in the queue?" | Reads out the waiting songs |
| "Drums off." / "Bossa rhythm." | Changes the karaoke drums |
| "Hum the tune in a man's voice." | Turns on the guide voice |
| "Sing the words with a real voice." | Turns on the singing voice |
| "Add a cello playing the bass line." | Adds an instrument to the mixer |
| "Amy's phone plays only the drums." | Starts that phone and gives it the drums |
| "Add a microphone for Amy." / "More reverb on Amy." | Adds and adjusts a microphone |

## iPhone note

On an iPhone or iPad with iOS 17 or later, the player sounds even in **Silent Mode**, like other music. Older versions mute it in Silent Mode: the page plays but you hear nothing, in Safari and Chrome alike. Turn Silent Mode off there, with the switch on the side or in Control Center.

## Troubleshooting

- **No sound at all** — turn the volume up while a song plays; check Silent Mode on an older iPhone or iPad (above); check that a MIDI device is selected if you expect the piano to sound; built-in audio needs the page to have been clicked/tapped once (browser rule).
- **MIDI piano stays silent** — swap the cable plugs (IN↔OUT crossing, above); use Chrome or Edge; re-grant the MIDI permission.
- **The AI says no player is connected** — the player page must be open, and the room code in your AI's config must match the code shown on the page (Setup → Connect AI).
- **A file won't load** — check that it is one of the formats listed under Getting started. Guitar Pro, Capella, MEI and Humdrum files need an internet connection the first time.
- **I'm in the karaoke room but hear nothing** — tap the page once, because browsers keep a page silent until then. If the queue panel shows **Play along here**, this device was set to be silent: press it.
- **Two devices are not quite together** — Bluetooth speakers add a delay that browsers often do not report. Change **Timing** on the device that is late.
