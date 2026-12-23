import { DurableObject } from "cloudflare:workers";

export interface PianoEnv {
  ASSETS: Fetcher;
  PIANO_ROOM: DurableObjectNamespace<PianoRoom>;
}

export interface RpcRequestBody {
  method: string;
  params?: Record<string, unknown>;
  room?: string;
}

export interface RpcResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  connected?: boolean;
  room?: string;
}

interface PendingRpc {
  resolve: (value: RpcResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

const RPC_TIMEOUT_MS = 8000;

export function normalizeRoom(raw: string | null | undefined): string {
  const cleaned = (raw ?? "").trim().replace(/[^a-zA-Z0-9_-]/g, "").toUpperCase();
  return cleaned || "DEFAULT";
}

export class PianoRoom extends DurableObject<PianoEnv> {
  private latestState: unknown = null;
  private roomCode = "DEFAULT";
  private pending = new Map<string, PendingRpc>();

  constructor(ctx: DurableObjectState, env: PianoEnv) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong")
    );
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const queryRoom = url.searchParams.get("room");
    if (queryRoom) this.roomCode = normalizeRoom(queryRoom);

    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ room: this.roomCode, connectedAt: Date.now() });
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === "/status" && request.method === "GET") {
      const sockets = this.getOpenSockets();
      return Response.json({
        room: this.roomCode,
        connected: sockets.length > 0,
        clients: sockets.length,
        state: this.latestState,
      });
    }

    if (url.pathname === "/rpc" && request.method === "POST") {
      const body = (await request.json()) as RpcRequestBody;
      if (body.room) this.roomCode = normalizeRoom(body.room);
      const result = await this.dispatchRpc(body.method, body.params ?? {});
      return Response.json(result, { status: result.connected === false ? 503 : 200 });
    }

    return new Response("Not Found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    if (message === "ping") {
      ws.send("pong");
      return;
    }

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(message) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type;
    if (type === "ping") {
      ws.send(JSON.stringify({ type: "pong" }));
      return;
    }

    if (type === "hello" || type === "state") {
      if (typeof msg.room === "string" && msg.room.trim()) {
        this.roomCode = normalizeRoom(msg.room);
      }
      if ("state" in msg) this.latestState = msg.state;
      if (type === "hello") {
        ws.send(
          JSON.stringify({
            type: "welcome",
            room: this.roomCode,
            clients: this.getOpenSockets().length,
          })
        );
      }
      return;
    }

    if (type === "response" && typeof msg.id === "string") {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(msg.id);
      entry.resolve({
        ok: Boolean(msg.ok),
        result: msg.result,
        error: typeof msg.error === "string" ? msg.error : undefined,
        connected: true,
        room: this.roomCode,
      });
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.flushPendingIfDisconnected(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.flushPendingIfDisconnected(ws);
  }

  private getOpenSockets(exclude?: WebSocket): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws !== exclude && ws.readyState === WebSocket.READY_STATE_OPEN);
  }

  private flushPendingIfDisconnected(closingWs: WebSocket): void {
    if (this.getOpenSockets(closingWs).length > 0) return;
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.resolve({
        ok: false,
        connected: false,
        room: this.roomCode,
        error: `Browser tab disconnected from room "${this.roomCode}". Reopen https://piano.onswitch.ca and match the room code in Setup → MCP Agent.`,
      });
    }
  }

  private async dispatchRpc(
    method: string,
    params: Record<string, unknown>
  ): Promise<RpcResult> {
    const sockets = this.getOpenSockets();
    if (sockets.length === 0) {
      return {
        ok: false,
        connected: false,
        room: this.roomCode,
        error: `No browser tab is connected to room "${this.roomCode}". Open https://piano.onswitch.ca and set the matching room code in Setup → MCP Agent (or pass the room code shown in the header pill via ?room=XXXX, X-Piano-Room header, or the "room" tool argument).`,
      };
    }

    const id = crypto.randomUUID();
    const payload = JSON.stringify({ type: "rpc", id, method, params });

    // Send to the most recently connected browser tab first; fall back if closed.
    let sent = false;
    for (let i = sockets.length - 1; i >= 0; i--) {
      try {
        sockets[i].send(payload);
        sent = true;
        break;
      } catch {
        // Try next socket
      }
    }

    if (!sent) {
      return {
        ok: false,
        connected: false,
        room: this.roomCode,
        error: `Browser connection in room "${this.roomCode}" is closed. Reload https://piano.onswitch.ca and check Setup → MCP Agent.`,
      };
    }

    return new Promise<RpcResult>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({
          ok: false,
          connected: true,
          room: this.roomCode,
          error: `Timed out after ${RPC_TIMEOUT_MS / 1000}s waiting for the piano browser tab (room "${this.roomCode}") to respond to "${method}".`,
        });
      }, RPC_TIMEOUT_MS);

      this.pending.set(id, { resolve, timer });
    });
  }
}
