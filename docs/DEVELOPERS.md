# MusePiano — Developer Notes

Architecture, self-hosting, and the MCP integration in detail. For end users, see [USER_MANUAL.md](../USER_MANUAL.md).

## Architecture in brief

MusePiano is a static web app plus a small Cloudflare Worker:

- **`public/`** — the player itself: plain HTML/CSS/JavaScript, no build step. It parses MIDI / MuseScore / MusicXML files in the browser, renders staff notation and the karaoke stage, plays through Web Audio synths or out to Web MIDI devices, and exposes a `PlayerAPI` in the page.
- **`src/worker.ts`** — a Cloudflare Worker that serves the static assets and the two live endpoints:
  - `POST /mcp?room=XXXX` — a Streamable HTTP MCP server.
  - `GET /ws` — the WebSocket the open player page connects to.
- **`src/room.ts`** — a Cloudflare Durable Object per **room**. The player page joins its room over WebSocket; MCP tool calls land on the same room's Durable Object and are forwarded to the page, which executes them through `PlayerAPI` and reports state back.
- **`src/mcp.ts`** — the MCP tool definitions (`piano_control`, `piano_get_state`, `piano_set_view`, `piano_list_tracks`, `piano_get_measures`, `piano_load_song`).

There is no database and no account system. A room exists only while its page is open.

## Run it locally

```bash
npm install
npm run dev        # wrangler dev on http://localhost:8080
```

Open the local URL, load a score, play. `npm run typecheck` type-checks the Worker.

## Deploy your own copy (optional)

You only need this if you want your own instance — the hosted one at piano.onswitch.ca is free to use.

1. Create a Cloudflare account and install Wrangler (`npm i -g wrangler`), then `wrangler login`.
2. Adjust `wrangler.jsonc` if you want your own domain: the `routes` entry binds the Worker to `piano.onswitch.ca`; replace it with your domain (or remove it to use the default `*.workers.dev` URL).
3. Deploy:

   ```bash
   npm run deploy   # wrangler deploy
   ```

   The first deploy creates the `PianoRoom` Durable Object (the migration is declared in `wrangler.jsonc`).
4. Your MCP endpoint is now `https://<your-domain>/mcp?room=XXXX`.

## MCP integration

### The room concept

Every open player page displays a short **room code** (header pill `MCP · XXXX`, or Setup → MCP Agent). That page is listening in that room. Give an AI the room's MCP endpoint and it can operate *that* page — from anywhere, no browser automation, no shared laptop. Close the page and the room is gone.

### Connect an AI client

**Give the AI the instruction file first:** https://piano.onswitch.ca/SKILL.md (source: [`public/SKILL.md`](../public/SKILL.md)). It teaches the agent the one-call-per-utterance discipline and the full command mapping.

Then add the MCP server to your client, replacing `XXXX` with the room code from your open player page:

#### Muse — **Recommended — tested**

The author uses MusePiano with Muse daily; this is the tested route. Paste the server into your Muse MCP configuration once:

```json
{
  "mcpServers": {
    "piano": {
      "type": "http",
      "url": "https://piano.onswitch.ca/mcp?room=XXXX"
    }
  }
}
```

From then on you control the piano by talking to Muse — *"play"*, *"tenor only"*, *"slower"*, *"jump to measure 50"*.

#### Other MCP clients (compatible — not personally tested)

Any client that speaks Streamable HTTP MCP can use the same endpoint. The generic JSON shape above works for clients with a `mcpServers` config (e.g. Cursor's `mcp.json`). Codex takes the equivalent in its TOML config:

```toml
[mcp_servers.piano]
url = "https://piano.onswitch.ca/mcp?room=XXXX"
```

These routes follow the MCP standard and should work, but they are **not personally tested** — reports welcome via issues/PRs.

### The tools

| Tool | What it does |
|---|---|
| `piano_control` | One-call rehearsal control: play/pause/stop, part selection, measure jump, tempo %, transpose, click, output, timbre, volume, view, language, profile, A–B loop |
| `piano_get_state` | Live player state (loaded song, position, parts, tempo, view, profile, loop, current lyric) |
| `piano_set_view` | Switch view (karaoke/score), UI language, or profile without restarting playback |
| `piano_list_tracks` | All parts with mute / solo / volume / timbre |
| `piano_get_measures` | Measure metadata (lyrics, key/tempo changes) for locating sections before a jump |
| `piano_load_song` | Load the built-in demo, or a score from a URL (`.mid` / `.mscz` / `.mscx` / `.musicxml` / `.mxl`) |

Fallbacks when MCP is unavailable: the page also accepts `PlayerAPI.applyCommand({...})` in the browser console of the same machine, and URL-hash commands such as `https://piano.onswitch.ca/#solo=tenor&jump=12&tempo=85&view=score`. Both are documented in [SKILL.md](../public/SKILL.md).

### Notes and limits

- Web MIDI requires Chrome or Edge and a secure context (HTTPS or localhost).
- The control API also accepts Chinese voice-part names as input aliases (for example the soprano/alto/tenor/bass/piano names in Chinese) — see `public/js/player.js`. All documentation is in English.
- A room code is a session identifier, not a credential: anyone who knows the code of an open page can control that page's playback. See [SECURITY.md](../SECURITY.md).

## Project layout

```
public/          the player (HTML/CSS/JS, SKILL.md)
src/             Cloudflare Worker: worker.ts, room.ts (Durable Object), mcp.ts
samples/         public-domain sample scores (see samples/README.md)
docs/            developer notes and screenshots
wrangler.jsonc   Worker + Durable Object + assets configuration
```
