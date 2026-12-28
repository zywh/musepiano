import pkg from "../package.json";
import { CORS_HEADERS, handleMcpRequest } from "./mcp";
import { RoomError } from "./errors";
import { allowRequest, busy, SiteGuard } from "./guard";
import { fetchLink, listLink, MAX_FORM_BYTES, MAX_SONG_BYTES, readJson } from "./links";
import { normalizeRoom, PianoRoom, type PianoEnv } from "./room";

export { PianoRoom, SiteGuard };

export default {
  async fetch(request: Request, env: PianoEnv): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    // Everything below that does work on the server, before any of it is done.
    if (/^\/(mcp|ws|api)(\/|$)/.test(path) && request.method !== "OPTIONS" && !(await allowRequest(env, request))) {
      const { code, message } = busy();
      return Response.json({ ok: false, code, error: message }, { status: 429, headers: { ...CORS_HEADERS, "Retry-After": "15" } });
    }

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

    // Shared folders and files that the page's own script may not read. The custom header keeps other sites out.
    if ((path === "/api/links" || path === "/api/links/file") && request.method === "POST") {
      if (!request.headers.has("X-Room-Key")) {
        return Response.json({ ok: false, error: "Missing X-Room-Key header" }, { status: 400 });
      }
      try {
        const { url: link } = (await readJson(request.body, MAX_FORM_BYTES)) as { url?: unknown };
        const key = env.GOOGLE_API_KEY ?? "";
        if (path === "/api/links") return Response.json({ ok: true, ...(await listLink(String(link ?? ""), key)) });
        const file = await fetchLink(String(link ?? ""), key);
        return new Response(file.data, {
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Disposition": "attachment",
            "X-File-Name": encodeURIComponent(file.filename),
            "Cache-Control": "no-store",
          },
        });
      } catch (err) {
        if (!(err instanceof RoomError)) throw err;
        return Response.json({ ok: false, code: err.code, error: err.message }, { status: 400 });
      }
    }

    // The one address of a room, to open and to share. A computer goes straight into karaoke there; a phone gets
    // the page to join with, so that it does not take over the sound. Browsers keep the "#" part.
    const roomPage = /^\/room\/([\w-]+)\/?$/.exec(path);
    if (roomPage) {
      const q = new URLSearchParams({ view: "karaoke" });
      url.searchParams.forEach((v, k) => q.set(k, v));
      q.set("room", normalizeRoom(roomPage[1]));
      const phone = /Mobi|Android|iPhone/i.test(request.headers.get("User-Agent") ?? "");
      return new Response(null, {
        status: 302,
        headers: { Location: `${phone ? "/join" : "/"}?${q}`, "Cache-Control": "no-store", Vary: "User-Agent" },
      });
    }

    // The address for learning the room's songs, the same on a phone and a computer. That page plays by itself:
    // it neither takes over the room's sound nor controls it.
    const practicePage = /^\/practice\/([\w-]+)\/?$/.exec(path);
    if (practicePage) {
      const q = new URLSearchParams(url.searchParams);
      q.set("view", "score");
      q.set("practice", "1");
      q.set("room", normalizeRoom(practicePage[1]));
      return new Response(null, { status: 302, headers: { Location: `/?${q}`, "Cache-Control": "no-store" } });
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
