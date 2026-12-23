import { CORS_HEADERS, handleMcpRequest } from "./mcp";
import { normalizeRoom, PianoRoom, type PianoEnv } from "./room";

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
          service: "piano-onswitch",
          domain: "piano.onswitch.ca",
          mcp: "/mcp",
          ws: "/ws",
          timestamp: new Date().toISOString(),
        },
        { headers: CORS_HEADERS }
      );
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
