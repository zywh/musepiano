# MusePiano User Manual

The short version: **open the website → load a score → press play.**

## Getting started

1. Open **https://piano.onswitch.ca** in Chrome or Edge (needed for MIDI; other browsers work for built-in audio).
2. Load a score: drag and drop a file onto the page, or use the file picker.
   Supported formats: `.mid`, `.mscz`, `.mscx`, `.musicxml`, `.mxl`.
   No file handy? Load the built-in demo piece, or try one from the `samples/` folder of the GitHub repo.
3. Press **Play**.

That's it. Everything below is refinement.

## The three modes

- **MIDI Output Mode** — if a MIDI piano/keyboard is connected, the music plays on the instrument itself.
- **Practice Mode** — built-in audio through your speakers/headphones, with part-by-part practice controls (below).
- **Karaoke Mode** — a big follow-along stage view with synced lyrics, made for singing along. Switch views with the **Karaoke / Score** toggle at the top.

## Main controls

- **Part buttons (All / S / A / T / B / Piano)** — choose what sounds. Click one part to hear it alone; combine parts to build the mix you need. Each part also has mute, solo, volume and timbre controls in the part list.
- **Tempo − / +** — slow a hard passage down (or speed up), shown as a percentage.
- **Key − / +** — transpose up or down by semitones; `0` is the original key.
- **Jump** — click any measure in Score view to start from there.
- **A–B loop** — set a start and end measure and the passage repeats until you clear it.
- **Click** — turn the metronome click on or off.
- **Profiles** (in Setup) — one-tap presets: Choir Rehearsal MIDI, Choir Practice Speakers, Karaoke Sing-Along.

## Connecting a USB-MIDI piano

1. Connect the piano to your computer with a USB-MIDI cable — note the plugs are crossed: cable **IN** goes to the piano's **OUT**, cable **OUT** to the piano's **IN**.
2. Open the player in Chrome or Edge and allow the MIDI permission prompt.
3. Output is automatic: when a MIDI device is present, the player prefers it. You can force built-in audio or MIDI in Setup.

## Driving it with an AI (voice control)

MusePiano can be operated by an AI assistant over MCP — you talk, it plays. Setup is a one-time copy-paste (see [docs/DEVELOPERS.md](docs/DEVELOPERS.md)); the recommended client is **Muse**.

**You don't click — you talk.** Things you can say:

| You say | MusePiano does |
|---|---|
| "Play." | Starts playback |
| "Pause." / "Stop." | Pauses / stops |
| "Jump to measure 50." | Starts from measure 50 |
| "Bass only." | Solos the bass part |
| "Tenor and bass together." | Plays just those two parts |
| "Just the piano." | Piano part only |
| "Soprano and alto, no piano." | The two upper voices, piano off |
| "A bit slower." / "Slower — 90% tempo." | Reduces the tempo |
| "Turn on the metronome click." | Click on |
| "Loop measures 20 to 30." | Repeats that passage |
| "Load this song." (+ a file or URL) | Loads and readies a new score |

## iPhone note

On an iPhone, the player's built-in audio obeys the hardware **silent switch**: if the switch is on (orange showing), the page plays but you hear nothing — in Safari and Chrome alike. Turn the silent switch off to hear the sound. (Computers have no such switch.)

## Troubleshooting

- **No sound at all** — check the iPhone silent switch (above); check that a MIDI device is selected if you expect the piano to sound; built-in audio needs the page to have been clicked/tapped once (browser rule).
- **MIDI piano stays silent** — swap the cable plugs (IN↔OUT crossing, above); use Chrome or Edge; re-grant the MIDI permission.
- **The AI says no player is connected** — the player page must be open, and the room code in your AI's config must match the code shown on the page (Setup → MCP Agent).
- **A file won't load** — only `.mid`, `.mscz`, `.mscx`, `.musicxml` and `.mxl` are supported.
