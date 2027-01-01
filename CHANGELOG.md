# Changelog

Version numbers follow [Semantic Versioning](https://semver.org/).

## 1.27.1 - 2027-01-01

### Changed

- Score and Karaoke now show the key, meter and tempo once. The compact room status shares a line with lyrics or the next song.
- Updated English and Chinese help for track visibility, metronome controls and the two room QR codes.

## 1.27.0 - 2027-01-01

### Changed

- Song and track settings share one tab. The metronome is beside the presets. The demo buttons, repeat controls and Quiet Guide preset were removed from Setup.
- Choir scores start with accompaniment staves collapsed. Instruments still play. Expand a staff with + and the browser remembers the choice. Instrumental scores stay fully visible.

## 1.26.0 - 2027-01-01

### Added

- **Two QR codes for each room.** Scan the robot to connect an AI or the person to read the score and practise independently. The organiser's code stays separate. MCP returns both links when creating or inspecting a room.

### Changed

- **Blank browser rooms expire 10 minutes after first entry.** Refreshing the page does not extend the deadline. You can reopen an expired room from the status bar.
- A room counts toward daily and simultaneous limits when it gets its first song or an AI explicitly creates it. The per-minute limit still applies to blank rooms.

## 1.25.2 - 2026-12-31

### Fixed

- **Browsers with the offline copy get the fixes of 1.25.1.** The list of offline files had not been renewed, so a browser that already had a copy would have kept the older player. It switches once all tabs of the site are closed and opened again.

## 1.25.1 - 2026-12-31

### Fixed

- **An iPhone or iPad in Silent Mode now plays.** It treated the page's sound like a ringtone and muted it, while the page seemed to play. The page now says that it plays music (iOS 17 and later). It also stops music from other apps while it plays.
- **A room no longer waits for a main device that is asleep.** When an AI asked about a room in which the only page left was asleep, that page became the main device. Everybody who joined later saw "Waiting for the main device…" and heard nothing. Now a page that is asleep never leads, and rooms that are stuck this way recover by themselves within seconds.

## 1.25.0 - 2026-12-31

### Added

- **Full screen on the main page.** A button in the bottom bar turns it on and off, in Score and in Karaoke, and so does the **F** key. An iPhone has no full screen for web pages, so the button is not shown there.
- **Size of the music.** Under **Controls**, − and + make the score smaller or larger, from 70% to 200%.

### Changed

- **The score has most of the page.** The Score view starts with one slim bar: play, stop, position, and buttons for the piano keyboard, full screen and **Controls**. **Controls** (or the **H** key) opens the parts, key, tempo, size and export, and closes them again. The status line is hidden with them while the room is connected. Each device remembers its choice.
- **Several parts fill the page too.** Where the window has room, a score with several parts goes on in more lines below, as one part alone already did. Otherwise its one line may grow larger than before.

## 1.24.2 - 2026-12-30

### Fixed

- **Play works again on a page opened as `http://musepiano.ca`.** In a room, Play did nothing there but show "crypto.randomUUID is not a function", because browsers hold back some functions from pages without https. The page now goes to `https://` by itself, and Play no longer needs that function, which also helps copies of the site in a home network without https.

## 1.24.1 - 2026-12-29

### Fixed

- **A phone no longer stays at "connecting".** A connection that has not opened after 8 seconds is given up and tried again. Before, a page could wait for it without end.
- **The sound comes back after a phone call or Siri.** The page notices that the phone took its sound away, gets it back by itself where the phone allows it, and otherwise asks for a tap. The music goes on at the right place, and the notes missed meanwhile are no longer played all at once.
- Some Bluetooth speakers report a delay that is far too long, which put the device out of step with the others. A reported delay above 0.4 seconds is now ignored; use **−** and **+** of the device to adjust it by ear.

## 1.24.0 - 2026-12-29

### Added

- **A status line under the top bar.** It shows whether the page is connected to the room (green, yellow or red dot), how many devices are online, whether the music plays, and at which bar.

### Changed

- **Pause is for your own device.** The others play on, and Play brings your device back in at the bar where they are. When nobody is playing, Play starts the music: a new song from the beginning, or from where the room paused or somebody moved the position. **Stop** still stops every device, and so do pause and stop from an AI.
- The room decides about play and pause in one place, whichever device or AI they come from. When the main device pauses, another one takes the lead.

## 1.23.1 - 2026-12-29

### Fixed

- **A phone no longer waits for a main device that has fallen asleep.** When the main device was a page that had stopped answering, such as one left open since an earlier version, a phone that joined showed the queue but an empty start screen, and Play did nothing. Now a device that joined takes over within seconds and shows the song.
- Devices that have fallen asleep or lost their connection, such as a browser in the background, leave the list of connected devices by themselves within about 15 seconds. Others play their parts meanwhile, and they are back in the group as soon as they answer again.

## 1.23.0 - 2026-12-29

### Changed

- **Every device in a room plays, like a band.** Phones that join now play along by themselves, as computers already did, and each device can take its own parts and output. The page asks for one tap, because browsers keep it silent until then. **Stop playing here** makes a device a silent remote control, and it stays that way in that room after a reload.
- **Phones alone can play too.** A room no longer needs a computer that leads.
- The page behind the QR code starts with **Play along**. **Play on this device** in the queue panel is now called **Lead from this device**, because it moves the lead.

### Fixed

- **The music goes on when the main device leaves.** Another device takes the lead, also when the main device vanishes without a word, for example when a laptop is closed. A main device that was away for a moment gets the lead back.
- **Broken connections are noticed within seconds.** A device that changes networks or wakes up connects again by itself and rejoins in time, with the same parts. A main device that reconnected could be left without the lead until its old connection timed out.

## 1.22.1 - 2026-12-28

### Fixed

- **Devices that play along no longer stop and resume.** When the main device played over MIDI in a hidden tab or window, the browser let it report its position only once a minute, and the other devices stopped after 10 seconds without news. The main device now keeps reporting while it is hidden, and late news alone no longer stops the others.
- Playing over MIDI from a hidden tab keeps its timing.

## 1.22.0 - 2026-12-28

### Changed

- **One button switches between Karaoke and Score.** The two view buttons and the profile menu (Choir Rehearsal, Choir Practice, Karaoke Sing-Along) are gone; the button at the top names the other view.
- **The sound output is a button at the top too.** It cycles **Auto → MIDI → Speakers** and shows where the sound goes now. **Auto** plays on a MIDI device when one is connected, otherwise through the speakers.

### Removed

- **Setup → Sound** and the profile cards in **Setup → General**. The first MIDI device and the system speaker are chosen automatically; the master volume stays in the Karaoke mixer, and an AI can still set the output, device, speaker and volume over MCP.

## 1.21.0 - 2026-12-28

### Fixed

- **Karaoke shows the words of whoever is singing.** In a song for several voices it showed the words of one part only, usually the sopranos. While the men sang alone, their words were missing and the women's next line was up too early.
  - Words that parts sing together are shown once. When parts sing different words at the same time, each has its own line with its name.
  - A removed part takes its words along, a copied part does not double them, and a renamed part is called by its new name.
- The lyrics above the score, on phones that are remote controls, and in the MCP tools `piano_get_state` and `piano_get_measures` follow all parts too.
- The automatic drums start their full pattern when the first voice comes in, whichever part it is.

## 1.20.0 - 2026-12-28

### Added

- **Switch between songs in Score.** When there is more than one song, the title at the top is a menu with all of them: the files opened on this page and the songs of the room. Switching changes only this page, not the queue. The practice link has the same menu, now at the top instead of above the score.
- An AI can switch songs too: `piano_get_state` lists them as `songs`, and `piano_load_song` opens one by its title.

### Changed

- **Several files opened at once in Score stay in Score**, and the menu switches between them. Before, they joined the queue and the page went to Karaoke. In Karaoke, files still join the queue.
- In Score, **From a link** can open several songs at once.

### Fixed

- Setting a device to 1% volume with `karaoke_devices` no longer sets full volume.

## 1.19.0 - 2026-12-28

### Added

- **Several devices play one song together.** Open the room on another phone or computer and press **Play along here** in the queue panel. Each device chooses its own parts: a phone can play only the drums, and a laptop only the piano over MIDI, while the main device plays the rest.
- Play, pause, position, loop, tempo, key and the mix are shared: a change on any device applies to all of them. Each device keeps its own parts, output, volume and timing.
- **Timing** on each device makes up for speakers that sound late, such as Bluetooth ones.
- New MCP tool `karaoke_devices`: lists the devices, lets one play along or fall silent, and sets its parts, output, volume and timing.

Rooms work as before until somebody turns this on, and practice links are not affected.

## 1.18.0 - 2026-12-28

### Added

- **More music for a part on its own.** When only one part is chosen in Score, its music goes on in more lines below, as many as fit the screen, instead of one line above an empty page. The page stands still while the playhead crosses it. When the playhead comes to the last line, the page turns and that line moves to the top.

### Changed

- **A part on its own plays as a piano.** Choose one part in Score, such as tenor or bass, and its notes sound on the piano, which makes them easier to pick out. With other parts it has its own sound again. A sound that you choose for the part while it is alone stays. Karaoke is unchanged.

## 1.17.0 - 2026-12-28

### Added

- **Add, remove and customize parts** in **Setup → Tracks**, in Score and in Karaoke.
  - Press a part's name to rename it, choose its colour, move it up or down, or remove it. A removed part is neither shown nor heard, and one tap brings it back.
  - **+ Add a part** copies a part, so that another instrument plays the same notes, for example a flute along with the sopranos. In Karaoke it also adds an instrument that plays along, as **+ Instrument** in the mixer does, and those instruments are now in the Tracks list too.
  - The song file does not change. The browser remembers the changes for each song, and **Undo all changes to the parts** takes them back.
- An AI can do the same with `parts` in the MCP tool `piano_control`.

### Fixed

- Asking for a voice by name, such as "soprano", in a song that has none no longer picks another part whose name contains the letter "s".

## 1.16.0 - 2026-12-28

### Added

- **Practise a room's songs at home.** Every room has a practice link, `https://musepiano.ca/practice/XXXX`, for a choir that prepares for a rehearsal or a party. It opens the score on a phone or a computer, with a list of the room's songs above it. Everyone plays, mutes and slows down on their own page. It never makes the room's sound, and it has no queue to change by accident.
- Copy the link with **Invite → Copy practice link**. The page for joining a room has **Open practice**, and an AI gets the link as `practiceLink` from `karaoke_create_room` and `karaoke_room`.

### Fixed

- When many people behind one network open songs at the same moment, a page waits and tries again instead of showing an error.

## 1.15.0 - 2026-12-28

### Added

- **Close a room when the party is over.** The organiser finds **Close this room** under **Room settings**, or asks their AI, which has the new MCP tool `karaoke_close_room`. It deletes the room's songs, sends every open page on to a new empty room, and frees the room's place among the 10 karaoke rooms. The page and the AI both ask first.

### Changed

- A room and its songs are deleted 7 days after its last use (was 24 hours). This also applies to rooms that exist already. A room that nobody closes keeps its place among the 10 karaoke rooms until then.

## 1.14.0 - 2026-12-28

### Added

- **Join a karaoke room from the start page.** Type the room code under the two song buttons and press **Join**. A computer goes straight to karaoke in that room; a phone opens the page for joining. A private room asks for its password.

### Fixed

- On phones, the playback bar no longer covers part of the start page. Everything fits above it, or scrolls on very small screens.

## 1.13.0 - 2026-12-28

### Changed

- **Setup is sorted by what you want to do.** *Song* opens songs and has the metronome and repeated bars; *Tracks* has the parts; *Sound* the speakers, MIDI and volume; *Connect AI* the QR code; *General* the language, theme, lyric size and profiles. It opens on Tracks when a song is open, and on Song when none is.
- Settings are compact rows, and only those that matter are shown: no MIDI device while playing through the speakers, no speaker while playing over MIDI.
- Recent AI commands and keyboard shortcuts are folded away until you open them.

## 1.12.0 - 2026-12-28

### Changed

- **Setup → Tracks is about half as tall.** Each part has its name, sound, **M** (mute) and **S** (solo) on one line, with the volume under it. Press **S** again to hear all parts.
- The list shows only sounds that are still loading or could not be loaded, not the ones that are ready.

### Removed

- **Every part plays one sound.** **+ Layer** in Tracks and the second instrument in the karaoke mixer are gone, and so are `layer`, `second` and `instrument2` over MCP: an AI that still asks for one gets an error. To have another instrument play along in Karaoke, use **+ Instrument** in the mixer.

### Fixed

- Solo on the first or second part no longer plays Violin 1 or Violin 2 instead.

## 1.11.0 - 2026-12-28

### Added

- **Every part plays its own instrument.** MusePiano reads which instrument a MuseScore, MusicXML, MIDI or Guitar Pro file gives each part, and has all 128 standard (General MIDI) sounds. Before, all parts but the piano and the choir voices sounded as strings. If the file does not say, the part's name decides, in English or Chinese.
- A MIDI device is told which instrument each part plays.
- An AI can turn a part off by its instrument in English or Chinese, whatever language the score is in.

### Changed

- The first use of each web instrument downloads up to 3 MB. The browser keeps it for the next visit.
- Quiet instruments such as violin and pizzicato are brought up to the level of the choir.
- Songs with many instruments share out the memory: some notes then use the recording of a note up to 3 semitones away.

## 1.10.1 - 2026-12-28

### Fixed

- **Several files loaded at once all appear in the Queue.** In Score, only the first file was opened and the others were dropped. Now they all join the queue and the page switches to Karaoke. A single file still opens in Score as before.
- Songs added in Karaoke while the page is still connecting to the room now wait for the connection and join the queue.
- The songs now come first in the Queue panel, above the QR code and the room's access. On a laptop they were below the visible part. Files that could not be added are listed at the top with the reason.

## 1.10.0 - 2026-12-28

### Added

- **An AI can turn single instruments on and off by name.** Say *"turn off the violins"* or *"only the cello"*. `piano_control` has `on` and `off`, which leave all other parts as they are, and `piano_list_tracks` says which parts are heard now. In Karaoke it also works for the drums, the guide voice and added instruments.

### Fixed

- Changing a track that does not exist over MCP now gives an error instead of appearing to work.
- MuseScore files: two parts for the same instrument, such as Violin 1 and Violin 2, no longer have the same name.

## 1.9.1 - 2026-12-28

### Changed

- **Score view turns pages instead of moving all the time.** The staff notation stands still while the playhead crosses it. Near the right edge it turns sideways to a page that begins with the measure being played.

### Fixed

- The playhead no longer trembles while the score plays.
- The score no longer changes size slightly when the lyrics above it switch between Chinese and English.

## 1.9.0 - 2026-12-28

### Changed

- **The staff notation moves from left to right.** Score view is one continuous line of music that passes under a playhead, in place of rows from top to bottom. Part names, clefs and the key stay at the left edge. Click a measure to start there, as before. If you scroll by hand while it plays, the score follows again after about 4 seconds. With reduced motion set on your device, it turns page by page.
- Long scores are lighter: only the measures near the visible part are drawn.
- On a phone held sideways, Score and Karaoke leave out some bars so that the music and lyrics have room.

### Fixed

- **Karaoke lyrics are easier to read.** Lines follow the phrases in the song file, no longer break inside a word, and shrink to fit the stage. They no longer overlap each other or cover the keyboard.
- A line break inside a MIDI lyric no longer joins two words.

## 1.8.2 - 2026-12-28

### Changed

- A room holds up to 30 songs (was 1,000), counting the one playing and the ones waiting. Songs that were already sung do not count. A longer queue that already exists stays, but takes no new songs until it is shorter.

## 1.8.1 - 2026-12-28

### Security

- **Limits against flooding the site.** One network address can make 300 requests and open 10 new rooms a minute, and open 100 rooms and upload 200 MB of songs a day. The whole site has a daily limit for new rooms and uploads. When it is reached, rooms that already exist keep working.
- At most 10 karaoke rooms can be in use at once. A room counts from its first song, or when an AI creates it. Opening the page or practising a part does not count.
- Looking up a room that does not exist no longer creates it.
- A page that sends far too many messages is disconnected. A room takes up to 100 open pages.

### Changed

- A room is deleted 24 hours after its last use, also if a page was left open in it.
- A room holds up to 1,000 songs (was 60). Long queues are shown in steps.
- Rooms write much less to storage while they are in use.

## 1.8.0 - 2026-12-27

### Added

- **Your AI can create a karaoke room.** The new MCP tool `karaoke_create_room` opens a room, with a password if you want one, and returns its address. No page has to be open first, and songs can be queued right away.
- **An address for every room:** `https://musepiano.ca/room/XXXX` opens karaoke in that room. Like a meeting link, the same address works for you and your friends: a phone gets the page for joining.

### Fixed

- After you change rooms on a page that was opened with a room address, a reload stays in the new room.

## 1.7.1 - 2026-12-27

### Fixed

- **Playing on phones.** Instrument sounds used far too much memory, up to 1.5 GB for a choir song with piano, enough for a phone to slow down or reload the page. Parts now share their sounds, and only the notes that the song uses are loaded: about a tenth of the memory, and songs are ready sooner.
- The page does much less work on every frame while it plays, and the karaoke stage and long scores are lighter to draw. On phones the coloured lights behind the stage no longer drift.
- Pressing play no longer shows sounds as loading when they are already there.

### Changed

- The app plays the web-loaded sounds itself, without the smplr library. They are the same recordings at the same loudness.

## 1.7.0 - 2026-12-26

### Added

- **A real singing voice** for the karaoke guide, a woman's or a man's, that sings the lyrics in Chinese and English. Turn it on in Mixer → Guide sound, or with `guideStyle: 'sing'` in `piano_control`. The first use downloads about 450 MB, once per computer. The hum stays the default, and fills in for phrases that are not ready. The voice is CHiAKi v1.8.3 (DiffSinger).

## 1.6.0 - 2026-12-26

### Added

- **Recorded orchestral instruments** for strings, viola, cello, flute, oboe, clarinet, French horn and harp, from the public-domain VSCO 2 Community Edition. Most have separate soft and loud recordings. If they cannot be loaded, the earlier sounds play.
- Sources and licences of every sound, in `public/sounds/README.md` and in Help → Sound.

### Fixed

- Long notes keep sounding on choir, organ, violin, trumpet and the other sustained instruments. They used to fall silent after 3 seconds.

## 1.5.0 - 2026-12-26

### Added

- **Mixing desk** in Karaoke, under **Mixer**: a strip for every channel with a fader, level meter, low / mid / high tone, reverb, pan, mute and solo, and a master.
- **+ Instrument** adds up to eight instruments that play along with any song. Each plays held, strummed or broken chords, a bass line, the melody or a second voice, worked out from the song.
- **+ Microphone** adds up to four singers' microphones to the mix. The voice stays on the device that plays the sound.
- **Auto balance** matches the levels of singers and instruments. It is on at first, so karaoke songs can sound a little different from before.
- **Pitch guide** shows the melody and the line that each singer draws, without points.
- `karaoke_mixer`, an MCP tool for all of this.

### Changed

- The volumes of the drums and the guide voice are now faders in the mixer.

## 1.4.3 - 2026-12-26

### Fixed

- A note held over two or more barlines stops where the music repeats or jumps. It used to keep sounding into the repeated section.

## 1.4.2 - 2026-12-26

### Fixed

- Playback follows the tempo changes in the score. It used to keep the speed of the place where Play was pressed.
- "a tempo" goes back to the speed before, and no longer to the 120 that MuseScore saves with it.
- Repeats, first and second endings, D.C., D.S., Coda and Fine are played, from MuseScore, MusicXML and ABC files (ABC: repeats and endings). Bar numbers stay as written, and the staves show the repeat signs.
- An A–B loop no longer lets the start of the next bar sound.
- When a section repeats, the lyrics move on to the next verse.

### Added

- `pass` in `piano_control` starts from the second time through a repeated measure, and `playOrder` in the state lists the measures in playing order.
- Automated playback tests, run with `npm test` and on every pull request.

## 1.4.1 - 2026-12-24

### Fixed

- The first page view sent to Google Analytics no longer contains the room code.

## 1.4.0 - 2026-12-24

### Added

- **Visit statistics** for musepiano.ca with Google Analytics. Room codes, passwords, keys and song names are not reported, and advertising features are off. Copies of the site on another address do not report anything.

## 1.3.1 - 2026-12-23

### Fixed

- Switching from Karaoke to the score no longer asks for the files again. The page opens the room's current song, also on a device that was only a remote control.
- Every part has its own colour. Parts that are not named soprano, alto, tenor, bass or piano used to share one.

### Changed

- The staves carry the part names written in the score, such as Female and Male, instead of a general "Part". Two sung parts without names are labelled Female (the higher one) and Male.

### Added

- **Already imported** under **Setup → Audio & MIDI** lists the room's songs in the score view, so that any of them opens with one tap. An AI agent can do the same with `song` in `piano_load_song`. The queue does not change.

## 1.3.0 - 2026-12-23

### Added

- **Percussion** as an instrument choice under **Setup → Tracks**: an acoustic and an electronic drum kit. In Karaoke, the generated drums are listed there too, with their volume, mute and kit.
- **Public or private rooms**, chosen under **Who can join** in the queue panel or in Setup. A new room is public. A private room suggests a six-digit password, which the invitation shows to the organiser. An AI agent without the password is told to ask for it.
- **Copy invitation** copies the link, the room code and the password together.

### Changed

- Drum parts in MuseScore and MusicXML files now play as drums, and stay the same when the key changes.
- **Setup → MCP Agent** is now **Connect AI**. It shows the QR code in place of the server address and JSON.

## 1.2.0 - 2026-12-23

### Added

- **Light theme.** Choose Dark or Light under **Setup → Display**. Each device remembers its own choice, and an AI agent can switch the main display with `theme` in `piano_control` or `piano_set_view`.

## 1.1.0 - 2026-12-23

### Added

- **Karaoke rooms.** Several people share one song queue: upload several files at once, play now, move to the front, remove, previous and next song. The next song starts by itself. One device plays and the others are remote controls.
- **Songs from a link.** Paste a shared Google Drive, Dropbox or GitHub folder, or a zip file, and add all its songs at once, on the page or over MCP. This replaces the **Load URL** box, which most sites blocked.
- **Private rooms** with a password, and a limit on waiting songs per person.
- **Scan to join.** The main display shows a QR code. The page it opens connects Muse, Claude, ChatGPT, Codex, Gemini or another AI agent to the room, or turns the phone into a remote control.
- **MCP tools for the whole room:** `karaoke_queue` controls the shared queue and takes songs as links or file content; `karaoke_room` lists who is here, moves the sound, and lets the organiser's agent change the settings. `piano_control` now also covers single tracks, output devices, lyric size and saved profiles.
- **Karaoke backing**, in Karaoke only: generated drums with two kits and six rhythms, a main and an optional second instrument, and a hummed guide melody in a woman's or a man's voice. All of it plays through the speakers or MIDI.
- **More score formats:** Guitar Pro, Capella, ABC, MEI, Humdrum, UltraStar, karaoke MIDI (`.kar`), RMI and time-wise MusicXML.
- **In-page help** in English and Chinese.

### Changed

- Drum tracks in MIDI files now sound as drums on the built-in audio.
- MIDI files that hold every part in one track are split into one part per channel.
- A MIDI file with a generic track name such as "control track" is titled after its file.
- Songs added to a karaoke queue are uploaded to the room and deleted 24 hours after it was last used. See [SECURITY.md](SECURITY.md).

## 1.0.0

First public version.
