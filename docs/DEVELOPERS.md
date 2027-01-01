# MusePiano — Developer Notes

Architecture, self-hosting, and the MCP integration in detail. For end users, see [USER_MANUAL.md](../USER_MANUAL.md).

## Architecture in brief

MusePiano is a static web app plus a small Cloudflare Worker:

- **`public/`** — the player itself: plain HTML/CSS/JavaScript, no build step. It parses score files in the browser, renders staff notation and the karaoke stage, plays through Web Audio synths or out to Web MIDI devices, and exposes a `PlayerAPI` in the page.
- **`src/worker.ts`** — a Cloudflare Worker that serves the static assets and the two live endpoints:
  - `POST /mcp?room=XXXX` — a Streamable HTTP MCP server.
  - `GET /ws` — the WebSocket the open player page connects to.
  - `GET /room/XXXX` — the address of a room: redirects a computer to the player in karaoke view, and a phone to the join page.
  - `GET /practice/XXXX` — the address for practising a room's songs: redirects every device to the player in score view with `practice=1`. Such a page is a member of the room, but never its stage or its organiser by default.
  - `/api/rooms/XXXX/songs` — upload (`POST`) and fetch (`GET …/ID`) the files of queued songs. Both need the `X-Room-Key` header.
  - `POST /api/links` and `POST /api/links/file` — list the score files behind a link, and fetch one of them. Both take `{ "url": "…" }` and need the `X-Room-Key` header, which may be empty.
  - `POST /api/rooms/XXXX/join` — what the phone join page asks: checks the password and returns the room key.
- **`src/room.ts`** — a Cloudflare Durable Object per **room**. The player page joins its room over WebSocket; MCP tool calls land on the same room's Durable Object and are forwarded to the page, which executes them through `PlayerAPI` and reports state back.
- **`src/mcp.ts`** — the MCP tool definitions (`piano_control`, `piano_get_state`, `piano_switch_room`, `piano_set_view`, `piano_list_tracks`, `piano_get_measures`, `piano_load_song`, `karaoke_queue`, `karaoke_create_room`, `karaoke_room`, `karaoke_close_room`, `karaoke_mixer`, `karaoke_devices`).

There is no account system. A blank browser room has a fixed 10-minute lifetime from its first connection. A reserved room's queue, songs (at most 30 playing or waiting, 5 MB each and 200 MB in all) and settings live in its Durable Object's SQLite storage and are deleted 7 days after the room was last used.

### How a karaoke room plays

One page is the **stage**: it makes the sound and answers playback commands. The first page in is the stage, and any member can take over. A phone that joined by QR code (`?remote=1`) gives the lead to a computer that comes in while nothing plays. The other pages show the stage's state and send it commands. The server owns the queue: each change of song raises `seq`, the stage loads the song for that `seq`, and reports `ended` when it is done.

The other pages **play along** with the stage by themselves, unless somebody has stopped it on that page (kept per room in `localStorage`) or it is a practice page.

- *Play and pause:* the room decides, in one place. A page asks with `transport` and does as it is told: `rest` (fall silent alone), `pause` (nobody else plays, so the music stands still), `join` or `start`. A device that was paused alone is `resting` in the member list. It keeps its parts, and cannot lead while another can. Play for a room that stands still, stop, and a new song, when they come from an agent or the queue, bring all devices back.
- *Shared control:* controls on such a page still go to the stage. The stage's `state` broadcast carries the mix, which the others copy, and `sync`: a score position and the server time at which it is heard.
- *Clock:* each page estimates the server's clock from `time` messages, as NTP does, and uses the quickest answers. Differences below 80 ms are made up without a gap; larger ones make the page start again at the right place.
- *Hidden pages:* browsers slow the timers of a hidden page to one call a minute, and a page that plays over MIDI counts as silent. The scheduler, the stage's `state` broadcast and the clock therefore use `steady-timer.js`, whose worker is not slowed down.
- *Reconnecting:* a page pings every 5 seconds, which Cloudflare answers without waking the room, and connects again when an answer is missing for 8 seconds, or when a new connection has not opened after 8 seconds.
- *Asleep or gone:* a connection can look open while the browser behind it sleeps. A page that has been quiet for 10 seconds gets a `ping`, which it answers even in the background. After 5 more seconds without an answer it is out of the room, until it speaks again. The room looks for such pages when somebody joins and while others play along.
- *Stand-in:* when the stage leaves, or falls asleep, the room makes one of the pages that play along the stage, preferably a computer. The usual stage gets the lead back if it returns while nothing plays, or if it has played on at the same place.
- *Lost stage:* a page stops when the room reports no stage, after 10 seconds without a connection to the room, or after 75 seconds without news from the stage.
- *Output delay:* each page subtracts its browser's reported output latency and the user's own `shiftMs`. A reported latency above 400 ms is not believed; `shiftMs` is there for such speakers.
- *Interrupted sound:* a phone call or Siri stops the page's audio clock while the score goes on. The page leaves out the notes meanwhile, tries every second to get the sound back, and asks for a tap if that fails. `piano:sound` reports the change.
- *Parts:* a page's choice is a list of keys such as `drums` or `tenor` that also fit the next song, or `null` for what no other page has chosen. Every page works out from the member list what it should sound. The choice filters the shared mix and never changes it.

| File | Role |
|---|---|
| `public/js/focus.js`, `public/css/focus.css` | The slim bar of the score view: controls and keyboard on request, size of the music, full screen |
| `public/js/karaoke.js` | Queue panel, karaoke controls, playing the queue on the stage |
| `public/join.html`, `public/js/join.js` | The page behind the robot QR code: instructions, prompts and addresses for AI agents |
| `public/js/qr.js` | QR code encoder for the robot (AI setup), person (independent practice) and private organiser invitations |
| `public/js/room-api.js` | `PlayerAPI` for the controls, local or forwarded to the stage |
| `public/js/mcp-client.js` | WebSocket connection, room state, song upload and download |
| `public/js/play-along.js` | Playing along with the stage: opening its song, following its position, sharing out the parts |
| `public/js/room-clock.js`, `public/js/device-parts.js` | The clock that a room's pages share; which parts sound on which page |
| `public/js/steady-timer.js`, `public/js/timer-worker.js` | Timers that keep time while the page is hidden |
| `public/js/devices-view.js` | The "Play together" section of the queue panel |
| `public/js/room-access.js` | The public / private control, in the queue panel and in Setup |
| `public/js/drums.js` | Drum patterns and the two synthesised kits |
| `public/js/hum.js` | Finds the tune and hums it |
| `public/js/backing.js` | Works out the chords, and what an added instrument plays |
| `public/js/karaoke-mixer.js`, `public/js/mixer.js` | Mixer channels, added instruments, microphones, automatic balance |
| `public/js/mic.js` | Opens microphones and detects the pitch that is sung |
| `public/js/mixer-view.js`, `public/js/pitch-view.js` | The mixing desk and the pitch guide on the page |
| `public/js/repeats.js` | Playing order of repeats, endings and jumps |
| `public/js/tempo-map.js` | Converts score positions to time across tempo changes |
| `public/js/formats.js` | Converters for the formats beyond MIDI, MuseScore and MusicXML |

Guitar Pro and Capella files are converted by [alphaTab](https://www.alphatab.net/) (MPL-2.0), and MEI and Humdrum by [Verovio](https://www.verovio.org/) (LGPL-3.0). Both load from jsDelivr only when such a file is opened.

## Run it locally

```bash
npm install
npm run dev        # wrangler dev on http://localhost:8080
```

Open the local URL, load a score, play. `npm run typecheck` type-checks the Worker, and `npm test` runs the playback tests (Node 22 or later).

A parsed score holds the page as written; `score.played` holds the same music with repeats written out, and is what the player times.

## Offline reader

Run `npm run shell` after editing the main HTML, client modules, styles, manifest or icons. Commit the regenerated `public/shell.js` with those changes. The offline test detects a stale revision. The service worker installs the public reader atomically and switches revisions after older tabs close. Room and API responses stay outside its cache.

The installed app opens `/?library=1` without a room connection. IndexedDB keeps a catalogue, original files and structured clones of parsed scores on that device. The local WebMCP tool `piano_offline_scores` can show the library or save the current score. Only the isolated reader supports listing and opening saved copies by ID. Remote room tools have no access to the library.

## Deploy your own copy (optional)

You only need this if you want your own instance — the hosted one at musepiano.ca is free to use.

1. Create a Cloudflare account and install Wrangler (`npm i -g wrangler`), then `wrangler login`.
2. Adjust `wrangler.jsonc` if you want your own domain: the `routes` entry binds the Worker to `musepiano.ca`; replace it with your domain (or remove it to use the default `*.workers.dev` URL).
3. Deploy:

   ```bash
   npm run deploy   # wrangler deploy
   ```

   Visit statistics (`public/js/analytics.js`) run only on musepiano.ca. For your own, change the hostname and the Measurement ID there. In that property, under Enhanced measurement, turn off **Form interactions** and the page views **based on browser history events**: both contain the page address with the room code. As a second guard, add `room`, `key`, `host`, `password`, `name`, `url` and `title` under Redact data → URL query parameters.

   The first deploy creates the `PianoRoom` and `SiteGuard` Durable Objects (the migrations are declared in `wrangler.jsonc`).
4. Optional: shared Google Drive folders are read from Drive's embeddable folder page, which is not a documented API and lists large folders only in part. To use the official API instead, create a Google Cloud API key with the Drive API enabled and store it as a secret:

   ```bash
   npx wrangler secret put GOOGLE_API_KEY
   ```
5. Your MCP endpoint is now `https://<your-domain>/mcp?room=XXXX`.

### Limits against abuse

`src/guard.ts` limits what one network address and the whole site can use. The defaults keep new rooms and uploads inside Cloudflare's free daily allowance, so that a flood of new rooms cannot stop the rooms in use.

- `ratelimits` in `wrangler.jsonc`: requests, and new rooms, per minute and address. Cloudflare counts these per location, approximately.
- `vars` in `wrangler.jsonc`: `MAX_OPEN_ROOMS` is how many karaoke rooms can exist at once. A room takes a place with its first song, or when an agent creates it, and gives it back when it is deleted: when its organiser closes it, or 7 days after its last use. `MAX_ROOMS_PER_DAY` and `MAX_UPLOAD_MB_PER_DAY` for the whole site. Only a first reservation counts toward daily site and address room limits. Opening a blank page is still rate-limited per minute.
- Refused requests still reach the Worker and count towards its daily requests. To stop a flood before that, add a rate limiting rule in the Cloudflare dashboard (Security → Security rules) for the paths `/mcp`, `/ws` and `/api/`. On the paid Workers plan, also set a spending limit.

## MCP integration

### The room concept

Every open player page displays a short **room code** (header pill `Room XXXX`, or Setup → Connect AI). That page is listening in that room. Give an AI the room's MCP endpoint and it can operate *that* page — from anywhere, no browser automation, no shared laptop. An AI can also open a room first with `karaoke_create_room`, and the page then joins it at `https://musepiano.ca/room/XXXX`. Without an open page, nothing plays; the song queue is kept for 7 days.

The page behind the robot QR code builds each person's address. It adds `&name=` (shown as the singer on songs the agent adds), `&key=` (the room key, needed once the room is private) and, for the organiser, `&host=` (allows changing the room settings). An agent that is already connected can move to another room by passing `room`, and `password` (the password or the room key), with a tool call.

### Connect an AI client

**Give the AI the instruction file first:** https://musepiano.ca/SKILL.md (source: [`public/SKILL.md`](../public/SKILL.md)). It teaches the agent the one-call-per-utterance discipline and the full command mapping.

Then add the MCP server to your client, replacing `XXXX` with the room code from your open player page:

#### Muse — **Recommended — tested**

The author uses MusePiano with Muse daily; this is the tested route. Paste the server into your Muse MCP configuration once:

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

From then on you control the piano by talking to Muse — *"play"*, *"tenor only"*, *"slower"*, *"jump to measure 50"*.

#### Other MCP clients (compatible — not personally tested)

Any client that speaks Streamable HTTP MCP can use the same endpoint. The generic JSON shape above works for clients with a `mcpServers` config (e.g. Cursor's `mcp.json`). Codex takes the equivalent in its TOML config:

```toml
[mcp_servers.piano]
url = "https://musepiano.ca/mcp?room=XXXX"
```

These routes follow the MCP standard and should work, but they are **not personally tested** — reports welcome via issues/PRs.

### The tools

| Tool | What it does |
|---|---|
| `piano_control` | One-call rehearsal control: play/pause/stop, part selection, measure jump, tempo %, transpose, click, output, timbre, volume, view, language, profile, A–B loop; karaoke drums, guide voice and instruments; single instruments on and off by name (`on`, `off`); adding, removing, renaming, colouring and reordering parts (`parts`); single tracks, MIDI device, speaker, lyric size, saved profiles |
| `piano_get_state` | Live player state including room, connection status, first visible bar (`scoreStartMeasure`), playback position (`measure`), score focus, highlight settings, highlighted measure, note IDs and lyrics |
| `piano_set_view` | Set view, language, theme, profile, `focusMode` or `scoreHighlights` without restarting playback. Use `browseScore` to move one bar or wrapped line (`next`, `previous`) or return to the `playhead` without seeking. The two flags and `browseScore` also work in `piano_control`. |
| `piano_switch_room` | Move the organiser's main display to `toRoom`. HTTP MCP requires organiser access in the source room and acknowledges before disconnecting. Check the destination with `piano_get_state`. WebMCP switches the current tab and reports whether it joined. |
| `piano_list_tracks` | All parts with order, hidden (collapse in place via `parts.change`), on (heard now) / mute / solo / volume / timbre |
| `piano_get_measures` | Measure metadata (lyrics, key/tempo changes) for locating sections before a jump |
| `piano_load_song` | Load the built-in demo, or a score from a URL (Google Drive, Dropbox and GitHub file links work too), straight into the player; or switch to a song that is already open on the page or in the room (`song`) |
| `karaoke_queue` | The room's shared queue: list, next, prev, play, add (file, folder or zip URL, file content or demo), browse (list the files behind a URL), top, remove, clear |
| `karaoke_create_room` | Opens a new room, with a chosen or random code and an optional password, and returns its address to open and share (`roomLink`) and the organiser's key |
| `karaoke_room` | Who is here, the room's address, the invitation link, which page makes the sound; for the organiser's agent, password, autoplay and song limit |
| `karaoke_close_room` | For the organiser's agent: closes the room and deletes its songs. Without `confirm: true` it only reports what would be deleted |
| `karaoke_mixer` | Mixing desk: added instruments, microphones with live pitch, volume, tone, reverb, pan, mute and solo per channel, automatic balance |
| `karaoke_devices` | Several devices playing together: which ones play, and the parts, output, volume and timing of each |

Fallbacks when MCP is unavailable: the page also accepts `PlayerAPI.applyCommand({...})` in the browser console of the same machine, and URL-hash commands such as `https://musepiano.ca/#solo=tenor&jump=12&tempo=85&view=score`. Both are documented in [SKILL.md](../public/SKILL.md).

### Notes and limits

- Web MIDI requires Chrome or Edge and a secure context (HTTPS or localhost).
- The control API also accepts Chinese voice-part names as input aliases (for example the soprano/alto/tenor/bass/piano names in Chinese) — see `public/js/player.js`. All documentation is in English.
- A room code is a session identifier, not a credential: anyone who knows the code of an open page can control that page's playback, unless the room is private. See [SECURITY.md](../SECURITY.md).

## The singing voice

`public/js/sing-plan.js` cuts the tune into phrases and turns lyrics into phonemes. `singer.js` keeps the phrases of the current song ready, and `sing-worker.js` runs the models with ONNX Runtime Web, on WebGPU where there is one.

The voice is CHiAKi v1.8.3, a DiffSinger voicebank. The worker reads the files it needs out of the official zip on Hugging Face with range requests, pinned to one revision, and keeps them in Cache Storage. [Its terms](https://chiaki.ch/en/character/chiaki#terms) allow use inside an app with credit, but not handing out the voicebank by itself, so do not add its files to this repository. If your copy of the site charges its users, the terms ask you to email the author.

## Releases

To publish a version, raise `version` in `package.json` (and `package-lock.json`) and add a section with that number to `CHANGELOG.md` in the same pull request. When it reaches `main`, `.github/workflows/release.yml` creates the tag and the GitHub release from that section. Deploying the Worker stays a separate step.

## Project layout

```
public/          the player (HTML/CSS/JS, SKILL.md)
public/sounds/   instrument recordings, with sources and licences in README.md
src/             Cloudflare Worker: worker.ts, room.ts (Durable Object), mcp.ts, links.ts (shared folders)
samples/         public-domain sample scores (see samples/README.md)
docs/            developer notes and screenshots
wrangler.jsonc   Worker + Durable Object + assets configuration
```
