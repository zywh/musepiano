import pkg from "../package.json";
import { CORS_HEADERS, handleMcpRequest } from "./mcp";
import { MAX_SONG_BYTES, normalizeRoom, PianoRoom, type PianoEnv } from "./room";

export { PianoRoom };

export default {
  async fetch(request: Request, env: PianoEnv): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/mcp" || path === "/mcp/") {
      return handleMcpRequest(request, env);
    }

    if (path === "/ws" || path === "/ws/") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return Response.json(
          { error: "Expected WebSocket upgrade on /ws?room=XXXX" },
          { status: 426, headers: CORS_HEADERS }
        );
      }
      const room = normalizeRoom(url.searchParams.get("room"));
      const stub = env.PIANO_ROOM.getByName(room);
      return stub.fetch(request);
    }

    if (path === "/api/health") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      return Response.json(
        {
          ok: true,
          service: "musepiano",
          version: pkg.version,
          domain: "musepiano.ca",
          mcp: "/mcp",
          ws: "/ws",
          timestamp: new Date().toISOString(),
        },
        { headers: CORS_HEADERS }
      );
    }

    const join = /^\/api\/rooms\/([\w-]+)\/join$/.exec(path);
    if (join && request.method === "POST") {
      const room = normalizeRoom(join[1]);
      return env.PIANO_ROOM.getByName(room).fetch(new Request(`https://piano-room/join?room=${room}`, request));
    }

    // Song files of a room's queue. No CORS headers: only pages on this site use these.
    const songs = /^\/api\/rooms\/([\w-]+)(\/songs(?:\/[\w-]+)?)$/.exec(path);
    if (songs && (request.method === "GET" || request.method === "POST")) {
      if (!request.headers.has("X-Room-Key")) {
        return Response.json({ ok: false, error: "Missing X-Room-Key header" }, { status: 400 });
      }
      if (Number(request.headers.get("Content-Length")) > MAX_SONG_BYTES) {
        return Response.json({ ok: false, code: "too_big", error: "A song file can be at most 5 MB." }, { status: 413 });
      }
      const room = normalizeRoom(songs[1]);
      const target = new URL(`https://piano-room${songs[2]}`);
      target.search = url.search;
      target.searchParams.set("room", room);
      return env.PIANO_ROOM.getByName(room).fetch(new Request(target, request));
    }

    if (path.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      return Response.json(
        { error: "Not Found" },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<PianoEnv>;
