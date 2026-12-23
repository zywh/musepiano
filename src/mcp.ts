import { normalizeRoom, type PianoEnv, type RpcResult } from "./room";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, X-Piano-Room, Authorization",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
]);
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";

const SERVER_INFO = {
  name: "piano-onswitch",
  version: "1.0.0",
};

const SERVER_INSTRUCTIONS =
  "Controls the live OnSwitch Choir Practice Piano player at https://piano.onswitch.ca. " +
  "Match the 4-character room code shown in the player header (via ?room=XXXX, X-Piano-Room header, or the optional `room` tool argument; defaults to DEFAULT). " +
  "Combine voice commands into a single `piano_control` call whenever possible.";

const ROOM_PROP = {
  type: "string",
  description:
    "Optional room code matching the open piano.onswitch.ca browser tab (shown in the header MCP pill and Setup → MCP Agent). Overrides ?room= and X-Piano-Room.",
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
            "Playback action. Use 'play' to start/restart hearing music, 'stop' to stop, 'pause' to pause, 'next'/'prev' to cycle parts, or 'status' to change settings live without restarting.",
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
            "Built-in audio timbre: '<part>:<timbre>' (e.g. 'tenor:strings') or a bare timbre for all parts (grand-piano, choir, strings, organ, flute, violin, cello).",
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
        room: ROOM_PROP,
      },
    },
  },
  {
    name: "piano_get_state",
    description:
      "Read live player state from the connected piano.onswitch.ca tab: song title, playing/paused, measure/totalMeasures, tempo, keyLabel, timeSig, tracks, view ('karaoke'|'score'), lang ('zh'|'en'), profile, loop, currentLyric, and nextLyric.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        room: ROOM_PROP,
      },
    },
  },
  {
    name: "piano_set_view",
    description:
      "Switch the player view ('karaoke' | 'score'), UI language ('zh' (Chinese) | 'en' (English)), or apply a rehearsal profile without interrupting playback.",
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
        profile: {
          type: "string",
          description:
            "Apply a profile by ID ('choir-midi', 'choir-audio', 'karaoke', or custom).",
        },
        room: ROOM_PROP,
      },
    },
  },
  {
    name: "piano_list_tracks",
    description:
      "List all tracks/parts (女高/女低/男高/男低/钢琴 SATB & Piano) in the currently loaded choir score with index, name, role, mute, solo, volume, and timbre.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        room: ROOM_PROP,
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
      },
    },
  },
  {
    name: "piano_load_song",
    description:
      "Load the built-in 4-part SATB choir demo piece (demo: true; lang: 'zh' for the Chinese demo or 'en' for Amazing Grace) or load a MIDI / MuseScore / MusicXML score from a URL (url).",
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
            "HTTPS URL of a .mid, .mscz, .mscx, .musicxml, or .mxl file to load.",
        },
        room: ROOM_PROP,
      },
    },
  },
];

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

async function callRoomRpc(
  env: PianoEnv,
  room: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<RpcResult> {
  const stub = env.PIANO_ROOM.getByName(room);
  const res = await stub.fetch(
    new Request(`https://piano-room/rpc?room=${encodeURIComponent(room)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method, params, room }),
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

async function executeTool(
  env: PianoEnv,
  baseRoom: string,
  name: string,
  rawArgs: Record<string, unknown>
) {
  const { room: argRoom, ...rest } = rawArgs;
  const room =
    typeof argRoom === "string" && argRoom.trim()
      ? normalizeRoom(argRoom)
      : baseRoom;

  let rpcMethod: string;
  let rpcParams: Record<string, unknown> = {};

  switch (name) {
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
      } else {
        return toolResult(
          "Provide either `demo: true` to load the built-in choir demo or `url` pointing to a MIDI/MuseScore/MusicXML file.",
          true
        );
      }
      break;
    }
    default:
      return toolResult(`Unknown tool "${name}".`, true);
  }

  const res = await callRoomRpc(env, room, rpcMethod, rpcParams);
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
  baseRoom: string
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
      const result = await executeTool(env, baseRoom, toolName, toolArgs);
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
    body = await request.json();
  } catch {
    return jsonResponse(rpcError(null, -32700, "Parse error: invalid JSON"), 400, sessionHeader);
  }

  if (Array.isArray(body)) {
    const responses = (
      await Promise.all(
        body.map((item) =>
          handleJsonRpcMessage(item as JsonRpcRequest, env, baseRoom)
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
    baseRoom
  );
  if (response === null) {
    return new Response(null, {
      status: 202,
      headers: { ...CORS_HEADERS, ...sessionHeader },
    });
  }
  return jsonResponse(response, 200, sessionHeader);
}
