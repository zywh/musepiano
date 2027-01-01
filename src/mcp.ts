import pkg from "../package.json";
import { RoomError } from "./errors";
import { readJson } from "./links";
import { normalizeRoom, type PianoEnv, type RpcResult } from "./room";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, X-Piano-Room, X-Piano-Key, Authorization",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
]);
/** A 5 MB song as base64, with some room around it. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_BATCH = 20;
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

const SERVER_INFO = {
  name: "musepiano",
  version: pkg.version,
};

const SERVER_INSTRUCTIONS =
  "Controls the live MusePiano choir practice player at https://musepiano.ca. " +
  "Match the room code shown in the player header (via ?room=XXXX, X-Piano-Room header, or the optional `room` tool argument; defaults to DEFAULT). " +
  "Combine voice commands into a single `piano_control` call whenever possible. " +
  "To turn single instruments or voices on or off, use its `on` and `off` with their names. " +
  "When someone asks for a new karaoke room (开一个卡拉OK房间), call `karaoke_create_room`, give them its `roomLink`, and pass the new room code with every later call. " +
  "In karaoke, several people share one room and one song queue: use `karaoke_queue` for next song, previous song, adding, moving up or removing songs, `karaoke_mixer` for added instruments, microphones and the sound of each channel, and `karaoke_room` for who is here, the invitation link, the room settings and where the sound plays. For several devices that play together, each with its own parts, use `karaoke_devices`. `karaoke_close_room` ends a room when the person is done with it. " +
  "A private room needs its key in the URL (?key=), or the password or key in the `password` argument.";

const ROOM_PROP = {
  type: "string",
  description:
    "Current room code shown beside Room in the header or in Setup → Connect AI. Overrides ?room= and X-Piano-Room. To move the display, use piano_switch_room.",
};

const PASSWORD_PROP = {
  type: "string",
  description:
    "Room password, room key, or the organiserKey from karaoke_create_room. Needed for a private room whose MCP URL does not already carry its key, and to change the settings of a room you created or to close it.",
};

const THEME_PROP = {
  type: "string",
  enum: ["dark", "light"],
  description: "Colour theme of the page on the main display.",
};

const SCORE_OPTIONS = {
  browseScore: { type: "string", enum: ["next", "previous", "playhead"], description: "Browse one bar or wrapped line on the display without seeking, or return to the playhead. Returns scoreStartMeasure." },
  focusMode: { type: "boolean", description: "Hide both toolbars on a loaded score, or restore them. Set view to score if needed." },
  scoreHighlights: { type: "boolean", description: "Highlight the current measure, sounding notes and sung words during playback. Defaults to true." },
};

const PART_LOOK_PROPS = {
  name: { type: "string", description: "Name to show, up to 40 characters. '' is the usual name again." },
  color: { type: "string", description: "Colour such as '#38bdf8', or 'auto' for the usual one." },
  hidden: { type: "boolean", description: "Collapse this part in place (+) or expand it (−) without changing its sound. Synced with Setup → Tracks." },
};

const LANG_PROP = {
  type: "string",
  enum: ["zh", "en"],
  description:
    "UI language: 'zh' for Chinese (中文) or 'en' for English.",
};

interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const TOOLS: McpTool[] = [
  {
    name: "piano_control",
    description:
      "Control live choir practice playback, part selection (SATB / 女高/女低/男高/男低/钢琴), measure jump, tempo, metronome click, output mode, timbre, A-B loop, view (karaoke / score), profile, or UI language (Chinese/English) in a single call.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: {
          type: "string",
          enum: ["play", "pause", "stop", "next", "prev", "status"],
          description:
            "Playback action. Use 'play' to start/restart hearing music, 'stop' to stop, 'pause' to pause, 'next'/'prev' to cycle voice parts (for the next or previous SONG use karaoke_queue), or 'status' to change settings live without restarting.",
        },
        part: {
          type: "string",
          description:
            "Part or preset to solo/select: 'soprano', 'alto', 'tenor', 'bass', 'piano', 'all', 'voices', Chinese names (女高/女低/男高/男低/钢琴/全部/声部), or a track name/index.",
        },
        measure: {
          type: "integer",
          minimum: 1,
          description: "Bar/measure number (1-based) to jump to.",
        },
        pass: {
          type: "integer",
          minimum: 1,
          description: "With `measure`, in a score with repeats: which time through that measure (2 = the second time). `playOrder` in the state lists the runs of measures in playing order.",
        },
        tempoPct: {
          type: "integer",
          minimum: 40,
          maximum: 160,
          description: "Playback tempo percentage (40–160, default 100).",
        },
        transpose: {
          type: "integer",
          minimum: -12,
          maximum: 12,
          description: "Semitones from the original key (-12 to 12, 0 = original key). Moves the staff, key signature and sound together.",
        },
        click: {
          type: "boolean",
          description: "Enable or disable the metronome click.",
        },
        output: {
          type: "string",
          enum: ["auto", "midi", "audio"],
          description:
            "Audio output route: 'midi' (connected digital piano), 'audio' (built-in laptop speakers), or 'auto' (prefers MIDI).",
        },
        timbre: {
          type: "string",
          description:
            "Built-in audio timbre: '<part>:<timbre>' (e.g. 'tenor:strings') or a bare timbre for all parts (grand-piano, choir, strings, violin, trombone, …: all 128 General MIDI instruments, whose ids are in `instruments` of karaoke_mixer). Percussion: 'drum-kit' or 'electronic-drums'; without a part they apply to the song's drum part. In the score view a part that is on alone plays as grand-piano by itself, and gets its own sound back with other parts; a timbre sent for it wins.",
        },
        masterVol: {
          type: "integer",
          minimum: 0,
          maximum: 100,
          description: "Built-in audio master volume (0–100).",
        },
        view: {
          type: "string",
          enum: ["karaoke", "score"],
          description:
            "Switch display mode between 'karaoke' and 'score'.",
        },
        lang: LANG_PROP,
        profile: {
          type: "string",
          description:
            "Apply a rehearsal profile by ID (e.g. 'choir-midi', 'choir-audio', 'karaoke', or a custom profile ID).",
        },
        loopStart: {
          type: "integer",
          minimum: 1,
          description: "A-B measure loop start bar (1-based).",
        },
        loopEnd: {
          type: "integer",
          minimum: 1,
          description: "A-B measure loop end bar (1-based).",
        },
        clearLoop: {
          type: "boolean",
          description: "Set true to clear the active A-B measure loop.",
        },
        drum: {
          type: "boolean",
          description: "Karaoke only: turn the drum track on or off.",
        },
        drumKit: {
          type: "string",
          enum: ["acoustic", "electronic"],
          description: "Karaoke only: which of the two drum kits plays.",
        },
        drumStyle: {
          type: "string",
          enum: ["auto", "ballad", "pop", "rock", "disco", "bossa", "swing"],
          description:
            "Karaoke only: rhythm of the generated drum track. 'auto' picks one from the song's metre and tempo.",
        },
        drumVol: {
          type: "integer",
          minimum: 0,
          maximum: 100,
          description: "Karaoke only: drum volume (0–100).",
        },
        guide: {
          type: "string",
          enum: ["off", "female", "male"],
          description:
            "Karaoke only: a guide voice for the melody ('female' or 'male'), or 'off'. guideStyle sets whether it hums or sings.",
        },
        guideStyle: {
          type: "string",
          enum: ["hum", "sing"],
          description:
            "Karaoke only: 'hum' is a simple hum. 'sing' is a realistic voice that sings the lyrics (Chinese and English; 'la' if there are none). The first use downloads about 450 MB to the computer that makes the sound, so tell the user before you turn it on. karaoke.singing in piano_get_state shows the progress; until a phrase is ready, it is hummed.",
        },
        guideVol: {
          type: "integer",
          minimum: 0,
          maximum: 100,
          description: "Karaoke only: guide voice volume (0–100).",
        },
        instrument: {
          type: "string",
          description:
            "Karaoke only: accompaniment instrument (grand-piano, epiano, organ, accordion, strings, violin, cello, harp, guitar, flute, sax, trumpet, koto, dulcimer, pad…).",
        },
        midiDevice: {
          type: "string",
          description: "MIDI device on the main display to play through: its name or part of it (see midiDevices in the state).",
        },
        speaker: {
          type: "string",
          description: "Speaker or sound card on the main display: its name or part of it (see audioSinks in the state), or 'default'.",
        },
        testSound: { type: "boolean", description: "Play a few test notes through the current output." },
        previewNoteId: { type: "string", description: "Focus a displayed score note by ID (from highlightedNoteIds) and hear it on piano without seeking. Returns focusedNote with id, pitch and measure." },
        previewPitch: { type: "integer", minimum: 21, maximum: 108, description: "Play a piano key by MIDI number (60 = middle C) and highlight matching score notes without seeking. Returns matchingNoteIds for rendered bars. Use separately from previewNoteId." },
        lyricSize: { type: "string", enum: ["s", "m", "l"], description: "Size of the karaoke lyrics on the display." },
        theme: THEME_PROP,
        ...SCORE_OPTIONS,
        off: {
          type: "array",
          items: { type: "string" },
          description:
            "Instruments or voices to turn off (关掉), by name as in piano_list_tracks, e.g. ['violin', 'Flute 2']; the rest play on. A piece of a name means every part that has it: 'violin' is Violin 1 and Violin 2. The instrument that a part plays works too, in English or Chinese, whatever language the score is in. 'all' is everything, so off: ['all'] with on: ['cello'] leaves only the cello. In karaoke also 'drums', 'guide' and ids from karaoke_mixer.",
        },
        on: {
          type: "array",
          items: { type: "string" },
          description: "Instruments or voices to turn on again, named as in `off`. 'all' is every part of the song. Applied after `off`.",
        },
        tracks: {
          type: "array",
          description: "Set single tracks without soloing. Get the indexes from piano_list_tracks.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["index"],
            properties: {
              index: { type: "integer", minimum: 0 },
              mute: { type: "boolean" },
              vol: { type: "integer", minimum: 0, maximum: 100 },
              timbre: { type: "string" },
            },
          },
        },
        parts: {
          type: "object",
          additionalProperties: false,
          description:
            "Add, remove and customize the song's parts (声部). The song file does not change, and the page remembers this for the song. Parts are named as in piano_list_tracks: 'part2', or a name. A part that was removed is neither shown nor heard; use `off` to silence one that should stay in the list. For an instrument that plays its own accompaniment in karaoke, use karaoke_mixer.",
          properties: {
            remove: { type: "array", items: { type: "string" }, description: "Parts to take away. At least one has to stay." },
            restore: { type: "array", items: { type: "string" }, description: "Removed parts to bring back." },
            add: {
              type: "array",
              description: "Copies of parts, to play the same notes with another sound, e.g. [{ copyOf: 'soprano', timbre: 'flute' }]. At most 8.",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["copyOf"],
                properties: {
                  copyOf: { type: "string", description: "The part to copy." },
                  timbre: { type: "string", description: "Its sound: an instrument id, from `instruments` of karaoke_mixer." },
                  jianpu: { type: "boolean", description: "Set true to add a display-only Jianpu (numbered notation) row for this part, with no audio or MIDI channel." },
                  ...PART_LOOK_PROPS,
                },
              },
            },
            change: {
              type: "array",
              description: "Change visibility, name, colour or place. Example: [{ part: 'part2', hidden: true }]. For sound and volume, use `tracks`.",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["part"],
                properties: {
                  part: { type: "string" },
                  ...PART_LOOK_PROPS,
                  position: { type: "integer", minimum: 1, description: "Place in the list and in the score, 1 = first." },
                },
              },
            },
            reset: { type: "boolean", description: "Undo every change to the parts of this song, before anything else in this call." },
          },
        },
        saveProfile: { type: "string", description: "Save the current view, output and click as a profile with this name." },
        deleteProfile: { type: "string", description: "ID of a saved profile to delete." },
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
  {
    name: "piano_switch_room",
    description: "Move the organiser's main display to the destination in `toRoom`. Requires the current organiserKey as password or organiser connection. Only the display moves. The response confirms the request, not admission. Verify with piano_get_state in the new room. Private rooms may prompt on screen.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["toRoom"],
      properties: {
        room: ROOM_PROP,
        password: PASSWORD_PROP,
        toRoom: { type: "string", pattern: "^[A-Za-z0-9_-]{1,24}$", description: "Destination code. Keep leading zeros." },
      },
    },
  },
  {
    name: "piano_get_state",
    description:
      "Read room, connectionStatus, focusMode, scoreStartMeasure, scoreHighlights, focusedNote, previewPitch, matchingNoteIds, highlightedMeasure, highlightedNoteIds, highlightedLyrics, song title, playing/paused, measure/totalMeasures, tempo, keyLabel, timeSig, tracks, view, lang, profile, loop, currentLyric, nextLyric and songs available for piano_load_song.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
  {
    name: "piano_set_view",
    description:
      "Switch score focus mode, playback highlights, player view, language, theme or rehearsal profile without interrupting playback.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        view: {
          type: "string",
          enum: ["karaoke", "score"],
          description: "Display mode: 'karaoke' or 'score'.",
        },
        lang: LANG_PROP,
        theme: THEME_PROP,
        ...SCORE_OPTIONS,
        profile: {
          type: "string",
          description:
            "Apply a profile by ID ('choir-midi', 'choir-audio', 'karaoke', or custom).",
        },
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
  {
    name: "piano_list_tracks",
    description:
      "List all tracks/parts (女高/女低/男高/男低/钢琴 SATB & Piano) in the currently loaded choir score with index, name, order, hidden (collapsed in place), jianpu, role, `on` (whether it is heard now), mute, solo, volume, and timbre. Turn them on or off with `on` and `off` of piano_control; add, remove, rename or reorder them with its `parts`. A part with `removed: true` was taken away and can be brought back.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
  {
    name: "piano_get_measures",
    description:
      "Get measure metadata (bar number, time signature, key signature, tempo BPM, and lyrics) for an optional start/end measure range so you can find lyrics or jump to sections.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        start: {
          type: "integer",
          minimum: 1,
          description: "Optional first measure number (1-based) to return.",
        },
        end: {
          type: "integer",
          minimum: 1,
          description: "Optional last measure number (1-based) to return.",
        },
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
  {
    name: "piano_load_song",
    description:
      "Load the built-in 4-part SATB choir demo piece (demo: true; lang: 'zh' for the Chinese demo or 'en' for Amazing Grace) or load a score from a URL (url), straight into the player. Or switch to a song that is already open on the page or in the room (song; piano_get_state lists them as songs) in the score view for practice (切换歌曲), which leaves the queue as it is. In a karaoke room use karaoke_queue `add` instead, so that nobody's song is interrupted.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        demo: {
          type: "boolean",
          description: "Set true to load the built-in SATB choir demo piece.",
        },
        lang: {
          type: "string",
          enum: ["zh", "en"],
          description:
            "Optional demo piece language when demo is true: 'zh' (Chinese SATB demo) or 'en' (Amazing Grace, English SATB). Defaults to the active player language.",
        },
        url: {
          type: "string",
          description:
            "HTTPS URL of a score file: .mid, .kar, .mscz, .mscx, .musicxml, .mxl, .abc, .mei, .krn, .gp3–.gp5, .gpx, .gp, .capx, or UltraStar .txt.",
        },
        song: {
          type: "string",
          description: "Title, or part of the title, of a song that is open on the page or in the room's queue, to open for practice.",
        },
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
  {
    name: "karaoke_queue",
    description:
      "The room's shared karaoke song queue (点歌). List it, skip to the next song (下一首/切歌), go back to the previous song (上一首), play a given song now, add a song (by URL, from the file's content, or the built-in demo), move a song to the front (插队/置顶), remove one, or clear the waiting songs. The queue plays on by itself. Returns the current song and what is up next.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["action"],
      properties: {
        action: {
          type: "string",
          enum: ["list", "next", "prev", "play", "add", "browse", "top", "remove", "clear"],
          description:
            "'next'/'prev' change the song; 'play', 'top' and 'remove' need `song`; 'add' needs `url`, `content` with `filename`, or `demo`; 'browse' lists the score files behind `url` without adding them.",
        },
        song: {
          type: "string",
          description:
            "Which song: its number in the up-next list (\"2\") or part of its title.",
        },
        url: {
          type: "string",
          description:
            "For 'add' and 'browse': HTTPS link to a score file, or to many at once: a shared Google Drive, Dropbox or GitHub folder, a zip file, or a page that links to scores. Several links can be separated by spaces.",
        },
        files: {
          type: "array",
          items: { type: "string" },
          description: "For 'add' with a folder: only these files, by number from 'browse' or part of the name. Leave out to add them all.",
        },
        content: {
          type: "string",
          description:
            "For 'add': the score itself, for a file you have or a tune you wrote. Text formats (.abc, .musicxml, .mei, .krn, UltraStar .txt) go in as they are; set `base64` for others.",
        },
        filename: {
          type: "string",
          description: "For 'add' with `content`: file name with the format's ending, e.g. 'song.abc'.",
        },
        base64: { type: "boolean", description: "For 'add': `content` is a base64-encoded file, e.g. a .mid or .mscz." },
        title: {
          type: "string",
          description: "For 'add': title to show instead of the file name.",
        },
        demo: {
          type: "boolean",
          description: "For 'add': queue the built-in demo song (see `lang`).",
        },
        lang: LANG_PROP,
        singer: {
          type: "string",
          description: "Name of the person who will sing the added song.",
        },
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
  {
    name: "karaoke_create_room",
    description:
      "Create a new karaoke room (新建/打开一个卡拉OK房间、点歌房) and get its web address. No page has to be open first. Returns the room code and `roomLink`, one shareable link like a Zoom link: the person opens it on the computer connected to the speakers and sends it to friends, and everyone who opens it is in the same room as you. `joinLink` opens the AI connection instructions for this room. `practiceLink` is for learning the songs at home (在家练唱): each person gets the score and the parts on their own page, without touching the room's music. Afterwards pass the returned room code as `room` with every other tool call.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        code: {
          type: "string",
          description: "Room code to use, only if the person asked for a particular one: letters, digits, - and _, up to 24. Left out, a free code of 4 characters is chosen.",
        },
        newPassword: { type: "string", description: "Make the room private with this password (4 to 64 characters). Left out, anyone with the code can join." },
        autoplay: { type: "boolean", description: "Start the next song automatically (default true)." },
        songsPerPerson: { type: "integer", minimum: 0, maximum: 20, description: "Waiting songs allowed per person; 0 for no limit (default)." },
      },
    },
  },
  {
    name: "karaoke_room",
    description:
      "The karaoke room itself. With no arguments: who is here, the link that opens the room, also for sharing (`roomLink`), the robot QR link for AI setup (`joinLink`), the person QR link for independent score viewing and playback (`practiceLink`), the settings, and which page makes the sound. With arguments: move the sound to another page, or (organiser's agent only) change the settings.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        playOn: {
          type: "string",
          description: "Make this page play the sound: 'display' for the main display, or a name from `pages`.",
        },
        autoplay: { type: "boolean", description: "Organiser only: start the next song automatically." },
        songsPerPerson: {
          type: "integer",
          minimum: 0,
          maximum: 20,
          description: "Organiser only: waiting songs allowed per person; 0 for no limit.",
        },
        newPassword: {
          type: "string",
          description: "Organiser only: make the room private with this password (4 to 64 characters), or '' to open it to everyone. Members must then connect again.",
        },
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
  {
    name: "karaoke_close_room",
    description:
      "Close a karaoke room for good (关闭/解散房间): deletes its songs for everyone, sends all open pages out of it and frees its place on the site. It cannot be undone. Organiser's agent only. First call it without `confirm` to see what would be deleted, ask the person, and call it with `confirm: true` only after they agree. To only empty the queue, use karaoke_queue `clear` instead.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        confirm: { type: "boolean", description: "true once the person has agreed to close this room." },
        room: ROOM_PROP,
        password: PASSWORD_PROP,
      },
    },
  },
];

const CHANNEL_PROPS = {
  vol: { type: "integer", minimum: 0, maximum: 100, description: "Fader, 0–100 (80 is the usual place for an instrument, 70 for a microphone)." },
  pan: { type: "integer", minimum: -100, maximum: 100, description: "-100 left, 0 centre, 100 right." },
  low: { type: "integer", minimum: -12, maximum: 12, description: "Bass, in dB." },
  mid: { type: "integer", minimum: -12, maximum: 12, description: "Middle, in dB." },
  high: { type: "integer", minimum: -12, maximum: 12, description: "Treble, in dB." },
  reverb: { type: "integer", minimum: 0, maximum: 100, description: "Hall sound, 0–100 (30 is normal)." },
  mute: { type: "boolean" },
  plays: {
    type: "string",
    enum: ["chords", "rhythm", "arpeggio", "bass", "melody", "harmony"],
    description: "Added instruments: what to play. The notes are worked out from the song: held chords, strummed chords, broken chords, bass line, the tune, or a second voice below it.",
  },
  octave: { type: "integer", minimum: -2, maximum: 2, description: "Added instruments: octaves up or down." },
  echo: { type: "boolean", description: "Microphones: take the speakers' sound out of the microphone. For a laptop's own microphone; leave it off for a singer's microphone." },
};

TOOLS.push({
  name: "karaoke_mixer",
  description:
    "The karaoke mixing desk (调音台) of the device that makes the sound. With no arguments: every channel with its settings, the instruments to choose from, the microphones, and for each microphone the note being sung and whether it is in tune with the melody. With arguments: add instrument tracks that play along with the song, add singers' microphones, remove them, and set volume, pan, tone, reverb, mute and solo of any channel. For the drum kit and rhythm, and to turn the guide voice on, use piano_control.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      add: {
        type: "array",
        description: "Instruments or microphones to add, e.g. [{ instrument: 'cello', plays: 'bass' }] or [{ microphone: 'default', name: 'Amy' }]. At most 8 instruments and 4 microphones.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            instrument: { type: "string", description: "Instrument to add, from `instruments`, e.g. strings, guitar, flute." },
            microphone: { type: "string", description: "Add a microphone instead: 'default', or part of a name from `microphones`. Somebody at the device may have to allow it once." },
            name: { type: "string", description: "Microphones: the singer's name." },
            ...CHANNEL_PROPS,
          },
        },
      },
      remove: { type: "array", items: { type: "string" }, description: "Ids of added instruments or microphones to remove, e.g. ['added2', 'mic1']." },
      channels: {
        type: "array",
        description: "Changes to channels; settings that are left out stay as they are.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["channel"],
          properties: {
            channel: { type: "string", description: "Id or name: 'part1', 'drums', 'guide', 'added1', 'mic1', 'master'." },
            ...CHANNEL_PROPS,
            solo: { type: "boolean", description: "While any channel has solo, only those with solo are heard." },
            instrument: { type: "string", description: "Another instrument for a part or an added instrument." },
            microphone: { type: "string", description: "Microphones: use another device, by part of its name." },
            name: { type: "string", description: "Microphones: the singer's name." },
          },
        },
      },
      autoBalance: { type: "boolean", description: "Keep voices and instruments in balance automatically. The faders then set how far each channel stands out." },
      pitchGuide: { type: "boolean", description: "Show the tune and the pitch that is sung into the microphones on the display." },
      reset: { type: "boolean", description: "Put pan, tone and reverb of all channels back to normal and clear every solo." },
      room: ROOM_PROP,
      password: PASSWORD_PROP,
    },
  },
});

TOOLS.push({
  name: "karaoke_devices",
  description:
    "Several phones and computers playing one song together in the room (多台设备同步播放), each with its own parts and output, e.g. a phone as the drums and a laptop with a MIDI piano as the piano. Every device that opens the room plays along by itself. With no arguments: every device, whether it plays, and which parts. With `devices`: let a device play along or fall silent, choose its parts, output, volume and timing. The main device leads, and all others follow its play, pause, position, tempo, key and mix, which the other tools change for all devices. A person who presses pause on a device pauses only that one; it is listed as paused. A device that has chosen parts takes them over from the devices set to 'rest', so in the example only the phone and the laptop need setting.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      devices: {
        type: "array",
        description: "Changes to devices, e.g. [{ device: 'Amy', play: true, parts: ['drums'] }]. Settings that are left out stay as they are.",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["device"],
          properties: {
            device: { type: "string", description: "Its id from the list, the name of its user, or 'main'." },
            play: { type: "boolean", description: "Whether it plays along (the default). false makes it a silent remote control. Before turning a silent device on again, ask its user. To move the lead to another device, use karaoke_room `playOn`." },
            parts: {
              type: "array",
              items: { type: "string" },
              description: "The parts it plays: names as in piano_list_tracks, 'drums', or added instruments. ['rest'] is everything that no other device has chosen (the default), [] is nothing. Kept for the next songs. A part that is muted in the mix stays silent everywhere. Guide voice, microphones and metronome always play on the main device.",
            },
            output: { type: "string", enum: ["speakers", "midi", "auto"], description: "Where this device sends its sound." },
            midiDevice: { type: "string", description: "Name, or part of the name, of the MIDI device connected to it." },
            volume: { type: "integer", minimum: 0, maximum: 100, description: "Volume of its built-in sound." },
            shiftMs: { type: "integer", minimum: -1000, maximum: 1000, description: "Timing correction in ms, when it is heard too early or too late: negative plays earlier. Bluetooth speakers often need -100 to -300." },
          },
        },
      },
      room: ROOM_PROP,
      password: PASSWORD_PROP,
    },
  },
});

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string
): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function resolveBaseRoom(request: Request): string {
  const url = new URL(request.url);
  return normalizeRoom(
    url.searchParams.get("room") ?? request.headers.get("X-Piano-Room")
  );
}

/** Who is calling: the room key and singer name that the page puts in its MCP URL. */
interface Caller {
  key: string;
  name: string;
  hostKey: string;
  origin: string;
  ip: string;
}

function resolveCaller(request: Request): Caller {
  const q = new URL(request.url).searchParams;
  return {
    key: q.get("key") ?? request.headers.get("X-Piano-Key") ?? "",
    name: q.get("name") ?? "",
    hostKey: q.get("host") ?? "",
    origin: `https://${new URL(request.url).host}`,
    ip: request.headers.get("CF-Connecting-IP") ?? "unknown",
  };
}

async function callRoomRpc(
  env: PianoEnv,
  room: string,
  caller: Caller,
  password: unknown,
  method: string,
  params: Record<string, unknown> = {}
): Promise<RpcResult> {
  const stub = env.PIANO_ROOM.getByName(room);
  const res = await stub.fetch(
    new Request(`https://piano-room/rpc?room=${encodeURIComponent(room)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": caller.ip },
      body: JSON.stringify({ method, params, room, password, key: caller.key, name: caller.name, hostKey: caller.hostKey, origin: caller.origin }),
    })
  );
  return (await res.json()) as RpcResult;
}

function toolResult(payload: unknown, isError = false) {
  return {
    content: [
      {
        type: "text",
        text: typeof payload === "string" ? payload : JSON.stringify(payload, null, 2),
      },
    ],
    isError,
  };
}

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const randomRoom = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join("");

async function createRoom(env: PianoEnv, caller: Caller, args: Record<string, unknown>) {
  const { code, newPassword, ...settings } = args;
  const wanted = typeof code === "string" ? code.trim() : "";
  if (wanted && !/^[\w-]{1,24}$/.test(wanted)) {
    return toolResult("A room code can have letters, digits, - and _, up to 24 characters.", true);
  }
  let res: RpcResult;
  let tries = 0;
  do {
    const room = normalizeRoom(wanted || randomRoom());
    res = await callRoomRpc(env, room, caller, undefined, "create", { ...settings, password: newPassword });
  } while (!wanted && res.code === "room_taken" && ++tries < 5);
  return res.ok ? toolResult(res.result) : toolResult(res.error ?? "The room could not be created.", true);
}

async function executeTool(
  env: PianoEnv,
  baseRoom: string,
  caller: Caller,
  name: string,
  rawArgs: Record<string, unknown>
) {
  if (name === "karaoke_create_room") return createRoom(env, caller, rawArgs);
  const { room: argRoom, password, ...rest } = rawArgs;
  const room =
    typeof argRoom === "string" && argRoom.trim()
      ? normalizeRoom(argRoom)
      : baseRoom;

  let rpcMethod: string;
  let rpcParams: Record<string, unknown> = {};

  switch (name) {
    case "piano_switch_room": {
      if (typeof rest.toRoom !== "string" || !/^[A-Za-z0-9_-]{1,24}$/.test(rest.toRoom)) {
        return toolResult("Provide a destination room code of 1–24 letters, digits, underscores or hyphens.", true);
      }
      rpcMethod = "switchRoom";
      rpcParams = { toRoom: rest.toRoom.toUpperCase() };
      break;
    }
    case "piano_control": {
      rpcMethod = "applyCommand";
      rpcParams = { action: "status", ...rest };
      break;
    }
    case "piano_get_state": {
      rpcMethod = "getState";
      break;
    }
    case "piano_set_view": {
      rpcMethod = "applyCommand";
      rpcParams = { action: "status", ...rest };
      break;
    }
    case "piano_list_tracks": {
      rpcMethod = "listTracks";
      break;
    }
    case "piano_get_measures": {
      rpcMethod = "getMeasures";
      rpcParams = {};
      if (typeof rest.start === "number") rpcParams.start = rest.start;
      if (typeof rest.end === "number") rpcParams.end = rest.end;
      break;
    }
    case "piano_load_song": {
      if (rest.demo === true) {
        rpcMethod = "loadDemo";
        if (rest.lang === "zh" || rest.lang === "en") {
          rpcParams = { lang: rest.lang };
        }
      } else if (typeof rest.url === "string" && rest.url.trim()) {
        rpcMethod = "loadUrl";
        rpcParams = { url: rest.url.trim() };
      } else if (typeof rest.song === "string" && rest.song.trim()) {
        rpcMethod = "practise";
        rpcParams = { song: rest.song.trim() };
      } else {
        return toolResult(
          "Provide `demo: true` to load the built-in choir demo, `url` pointing to a MIDI/MuseScore/MusicXML file, or `song` naming a song that is already open on the page or in the room.",
          true
        );
      }
      break;
    }
    case "karaoke_queue": {
      const { action, ...params } = rest;
      rpcMethod = `queue.${String(action ?? "list")}`;
      rpcParams = params;
      break;
    }
    case "karaoke_mixer": {
      rpcMethod = "mixer";
      rpcParams = rest;
      break;
    }
    case "karaoke_devices": {
      rpcMethod = "devices";
      rpcParams = rest;
      break;
    }
    case "karaoke_close_room": {
      rpcMethod = "close";
      rpcParams = rest;
      break;
    }
    case "karaoke_room": {
      rpcMethod = "room";
      rpcParams = rest;
      break;
    }
    default:
      return toolResult(`Unknown tool "${name}".`, true);
  }

  const res = await callRoomRpc(env, room, caller, password, rpcMethod, rpcParams);
  if (!res.ok) {
    return toolResult(
      res.error ?? `Piano room "${room}" failed executing ${rpcMethod}.`,
      true
    );
  }
  return toolResult(res.result ?? { ok: true, room });
}

async function handleJsonRpcMessage(
  msg: JsonRpcRequest,
  env: PianoEnv,
  baseRoom: string,
  caller: Caller
): Promise<JsonRpcResponse | null> {
  const id = msg.id ?? null;
  const isNotification = msg.id === undefined;

  if (typeof msg.method !== "string") {
    return isNotification ? null : rpcError(id, -32600, "Invalid Request: missing method");
  }

  if (msg.method === "notifications/initialized" || msg.method.startsWith("notifications/")) {
    return null;
  }

  switch (msg.method) {
    case "initialize": {
      const requested =
        typeof msg.params?.protocolVersion === "string"
          ? msg.params.protocolVersion
          : DEFAULT_PROTOCOL_VERSION;
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested)
        ? requested
        : DEFAULT_PROTOCOL_VERSION;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: SERVER_INSTRUCTIONS,
        },
      };
    }

    case "ping":
      return { jsonrpc: "2.0", id, result: {} };

    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };

    case "tools/call": {
      const toolName = typeof msg.params?.name === "string" ? msg.params.name : "";
      const toolArgs =
        msg.params?.arguments && typeof msg.params.arguments === "object"
          ? (msg.params.arguments as Record<string, unknown>)
          : {};
      if (!toolName) {
        return rpcError(id, -32602, "Invalid params: missing tool name");
      }
      const result = await executeTool(env, baseRoom, caller, toolName, toolArgs);
      return { jsonrpc: "2.0", id, result };
    }

    default:
      return isNotification
        ? null
        : rpcError(id, -32601, `Method not found: ${msg.method}`);
  }
}

export async function handleMcpRequest(
  request: Request,
  env: PianoEnv
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const baseRoom = resolveBaseRoom(request);
  const caller = resolveCaller(request);
  const sessionHeader = {
    "Mcp-Session-Id": request.headers.get("Mcp-Session-Id") ?? `piano-${baseRoom}`,
  };

  if (request.method === "DELETE") {
    return jsonResponse({ ok: true, room: baseRoom }, 200, sessionHeader);
  }

  if (request.method === "GET") {
    const stub = env.PIANO_ROOM.getByName(baseRoom);
    const statusRes = await stub.fetch(
      `https://piano-room/status?room=${encodeURIComponent(baseRoom)}`
    );
    const roomStatus = (await statusRes.json()) as Record<string, unknown>;
    return jsonResponse(
      {
        serverInfo: SERVER_INFO,
        protocolVersion: DEFAULT_PROTOCOL_VERSION,
        transport: "streamable-http",
        endpoint: "/mcp",
        room: baseRoom,
        connected: roomStatus.connected ?? false,
        clients: roomStatus.clients ?? 0,
        capabilities: { tools: { listChanged: false } },
        tools: TOOLS.map((t) => t.name),
      },
      200,
      sessionHeader
    );
  }

  if (request.method !== "POST") {
    return jsonResponse(
      { error: "Method not allowed. Use POST /mcp for JSON-RPC 2.0." },
      405,
      sessionHeader
    );
  }

  let body: unknown;
  try {
    body = await readJson(request.body, MAX_BODY_BYTES);
  } catch (err) {
    if (err instanceof RoomError) {
      return jsonResponse(rpcError(null, -32600, "Invalid Request: too large"), 413, sessionHeader);
    }
    return jsonResponse(rpcError(null, -32700, "Parse error: invalid JSON"), 400, sessionHeader);
  }

  if (Array.isArray(body)) {
    if (body.length > MAX_BATCH) {
      return jsonResponse(rpcError(null, -32600, `Invalid Request: at most ${MAX_BATCH} calls at once`), 400, sessionHeader);
    }
    const responses = (
      await Promise.all(
        body.map((item) =>
          handleJsonRpcMessage(item as JsonRpcRequest, env, baseRoom, caller)
        )
      )
    ).filter((r): r is JsonRpcResponse => r !== null);
    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: { ...CORS_HEADERS, ...sessionHeader } });
    }
    return jsonResponse(responses, 200, sessionHeader);
  }

  const response = await handleJsonRpcMessage(
    body as JsonRpcRequest,
    env,
    baseRoom,
    caller
  );
  if (response === null) {
    return new Response(null, {
      status: 202,
      headers: { ...CORS_HEADERS, ...sessionHeader },
    });
  }
  return jsonResponse(response, 200, sessionHeader);
}
