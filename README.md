# MusePiano

**MusePiano — an AI-controlled web piano practice player: play MuseScore/MIDI on a real piano over Web MIDI, practice voice parts, or sing along in karaoke mode — driven by Muse over MCP.**

Live demo: **https://musepiano.ca** — no account, no install. Open the page, drop in a score, press play.
Watch the demo: **https://www.youtube.com/watch?v=YfVVYWbhSyo** — "AI Plays a Real Piano by Voice — Muse AI MIDI Piano Demo" (YouTube).

## Highlight: AI-native piano operation over MCP

MusePiano is built to be operated by an AI. It exposes a full **Model Context Protocol (MCP)** endpoint, so any major LLM can run your rehearsal in plain language — play, stop, solo a voice part, slow the tempo, jump to a measure, loop a passage, load a song — while the music plays on your piano or speakers.

> **Recommended: use it with Muse — connect once, then just talk to your piano.**
> *(Recommended — personally tested by the author. Other MCP clients are compatible but not personally tested.)*

How it works: every open player page shows a short **room code**. Give that room's MCP endpoint (`https://musepiano.ca/mcp?room=XXXX`) to your AI once, then just talk to it: *"Play."* — *"Tenor only."* — *"A bit slower."* — *"Loop measures 20 to 30."*

Setup per client, the room concept, and the full tool list: see **[docs/DEVELOPERS.md](docs/DEVELOPERS.md)**. The agent instruction file itself is **[SKILL.md](public/SKILL.md)** (also served at https://musepiano.ca/SKILL.md).

## Three modes

1. **MIDI Output Mode** — the page plays the score out through a connected MIDI device, so the instrument itself sounds. Connect a digital piano (e.g. a Casio AP-45) by USB-MIDI and MusePiano plays *the piano*, not a recording.
2. **Practice Mode** — no MIDI device needed: built-in audio playback for part practice. Solo or mute individual voice parts (soprano / alto / tenor / bass), switch the piano part on or off, control tempo, jump to any measure, set an A–B loop, and rehearse with a metronome click.
3. **Karaoke Mode** — a follow-along karaoke-style stage view with large synced lyrics, for singing along with the parts, and a **karaoke room** that several people share.

The on-screen controls cover all three modes — and everything they do can also be driven by voice/chat through the MCP connection above.

## Karaoke room

1. Connect a laptop or PC to your sound system and open the site in **Karaoke**. This is the main display: it shows the lyrics and makes the sound.
2. Scan the **person QR code** to view scores and practise independently. To connect an AI to the room, scan the **robot QR code**. Their phone opens a page with a ready message for the Muse app, a prompt to paste into any other AI agent, and steps for Claude, ChatGPT, Codex and Gemini. Or the phone itself plays along and controls the music.
3. Everyone adds songs to one shared queue and controls the music, by voice or text.

Or start from your AI: *"Create a karaoke room"* returns an address such as `https://musepiano.ca/room/K7PM`. Open it on the main display and send it to your friends: everyone is in the same room as the AI.

- **Shared queue** — add several files at once, play now, move to the front, remove, previous / next song. The next song starts by itself.
- **Every device is part of the band** — all phones and computers in the room play in time. One plays the drums, a laptop the piano over MIDI, and the others the rest. Everyone follows the same song, position, tempo and mix. Pause silences only your own device, and Play brings it back in where the others are. A device that loses its connection comes back by itself.
- **Private rooms** — the organiser can set a password and limit the waiting songs per person.
- **Backing band** — a drum track generated to fit the song (two kits, six rhythms), a main instrument, and a guide melody in a woman's or a man's voice. The guide hums, or sings the words in Chinese and English with a realistic voice.
- **Mixing desk** — add instruments that play along with the song's harmony, plug in up to four microphones, and set tone, reverb, pan and level for each. Auto balance matches voices and instruments, and a pitch guide shows how the singing follows the tune.
- **Everything over MCP** — *"Next song."* — *"Put Amazing Grace first."* — *"Drums off."* — *"Sing along with a woman's voice."*

![Karaoke room with the shared song queue](docs/screenshots/karaoke-room.png)

![Mixing desk with added instruments and a microphone](docs/screenshots/karaoke-mixer.png)

These extras appear in Karaoke Mode only; Practice Mode stays plain.

## Screenshots

![Score view with the four voice parts and part controls](docs/screenshots/practice-score-view.png)
*Practice Mode / Score view — a sample SATB score loaded, with per-part controls, tempo and key controls, and the live keyboard.*

![Karaoke mode playing, with the live keyboard lit by part](docs/screenshots/karaoke-mode.png)
*Karaoke Mode — follow-along stage view while playing; the docked keyboard lights up in each part's colour.*

## Sample scores

The [`samples/`](samples/) folder ships a few public-domain scores (Bach, Beethoven, Amazing Grace) in every format the player opens — `.mid`, `.musicxml`, `.mxl`, `.mscx` — each with provenance and licence notes in [samples/README.md](samples/README.md). MusePiano itself ships **without** a music library: you bring your own files.

Supported formats: `.mid` / `.midi` / `.kar` / `.rmi` · `.mscz` / `.mscx` · `.musicxml` / `.mxl` / `.xml` · Guitar Pro `.gp3`–`.gp5` / `.gpx` / `.gp` · Capella `.capx` · `.abc` · `.mei` · Humdrum `.krn` · UltraStar `.txt`

Finale, Sibelius and Dorico files need exporting as MusicXML first.

## Documentation

- **[USER_MANUAL.md](USER_MANUAL.md)** — for users: open the site, load a score, play; the three modes; voice commands.
- **[docs/DEVELOPERS.md](docs/DEVELOPERS.md)** — for developers: architecture, running/deploying your own copy, and the MCP integration in detail.
- **[public/SKILL.md](public/SKILL.md)** — the instruction file an AI agent reads to operate the player.
- **[CHANGELOG.md](CHANGELOG.md)** — what changed in each version.

## Contributing

Contributions are welcome via pull requests — see [CONTRIBUTING.md](CONTRIBUTING.md). Please keep all documentation and code comments in English, and only contribute music files that are public domain or freely licensed (with provenance noted).

## License

[MIT](LICENSE). The singing voice is [CHiAKi](https://chiaki.ch/en/character/chiaki) v1.8.3 (DiffSinger), which is not part of this repository: the browser downloads it from its official page, under [its own terms](https://chiaki.ch/en/character/chiaki#terms). Sample scores and instrument sounds keep their own licences — see [samples/README.md](samples/README.md) and [public/sounds/README.md](public/sounds/README.md).
