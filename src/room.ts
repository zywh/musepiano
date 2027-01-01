import { DurableObject } from "cloudflare:workers";
import { RoomError } from "./errors";
import { allowNewRoom, allowUpload, busy, keepPlace, leavePlace, refundUpload, takePlace, type GuardEnv } from "./guard";
import { fetchLink, isScoreName, listLink, MAX_FORM_BYTES, MAX_SONG_BYTES, readJson, readUpTo, unzipScores, type LinkFile } from "./links";

export interface PianoEnv extends GuardEnv {
  ASSETS: Fetcher;
  PIANO_ROOM: DurableObjectNamespace<PianoRoom>;
  /** Optional: reads shared Google Drive folders through the official API. */
  GOOGLE_API_KEY?: string;
}

export interface RpcRequestBody {
  method: string;
  params?: Record<string, unknown>;
  room?: string;
  /** Room access key (from the page) or the room password; needed for private rooms only. */
  key?: string;
  password?: string;
  /** Who is asking, used as the singer name on songs added over MCP. */
  name?: string;
  /** The organiser's key, needed to change the room settings. */
  hostKey?: string;
  /** The site the agent connected to, for invitation links. */
  origin?: string;
}

export interface RpcResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  /** Why it was refused, for the errors that callers tell apart. */
  code?: string;
  connected?: boolean;
  room?: string;
}

interface PendingRpc {
  /** The page that was asked. */
  device: string;
  resolve: (value: RpcResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface Attachment {
  clientId: string;
  name: string;
  authed: boolean;
  host: boolean;
  stage: boolean;
  /** A phone that joined through the QR code. It plays along too, but leads only when no computer does. */
  remote: boolean;
  /** Somebody learning the songs alone. Their page never makes the room's sound. */
  practice?: boolean;
  /** Names the page for the others in the room. The clientId stays secret, because it can take the stage back. */
  device?: string;
  /** Set for a page that plays along with the stage, and how it does. */
  along?: Along;
  /** Paused for itself alone: it stays silent while the others play on, until somebody presses play there. */
  resting?: boolean;
  /** The same page has connected again, so this connection has probably broken off. */
  stale?: boolean;
  /** The same page has a newer connection. This one stays out for good. */
  replaced?: boolean;
  ip: string;
}

/** How a page plays together with the others. Kept short: an attachment holds 2 KB. */
interface Along {
  plays: boolean;
  /** The parts it plays, or null for those that no other page has chosen. */
  parts: string[] | null;
  shiftMs: number;
  /** The browser waits for a tap before the page can sound. */
  blocked: boolean;
  output: string;
  midiDevice: string;
}

/** What the room looks at in the player state that a page sends. */
interface PlayerState {
  loaded?: boolean;
  playing?: boolean;
  paused?: boolean;
  measure?: number;
  sync?: { song?: string };
}

interface SongRow extends Record<string, SqlStorageValue> {
  id: string;
  pos: number;
  title: string;
  filename: string;
  kind: string;
  size: number;
  duration: number;
  singer: string;
}

const RPC_TIMEOUT_MS = 8000;
const HOUR_MS = 60 * 60 * 1000;
/** Use is noted at most this often, to write less. */
const NOTE_USE_MS = HOUR_MS / 6;
const EMPTY_ROOM_MS = 10 * 60 * 1000;
/** A room is deleted 7 days after its last use, also if a page was left open in it. */
const ROOM_TTL_MS = 7 * 24 * HOUR_MS + NOTE_USE_MS;
const MAX_SOCKETS = 100;
const MAX_MESSAGE_CHARS = 512 * 1024;
/** Messages that one page may send in 10 seconds: all of them, and those that change the room. */
const MESSAGE_WINDOW_MS = 10_000;
const MAX_MESSAGES = 300;
const MAX_CHANGES = 40;
const CHUNK_BYTES = 1024 * 1024;
const MAX_ROOM_BYTES = 200 * 1024 * 1024;
/** The song playing and the ones waiting. The last few played songs are kept on top of that. */
const MAX_SONGS = 30;
/** Waiting songs that an agent gets to see at once. */
const MAX_LISTED = 50;
/** From this many songs, pages hear of added ones at most once a second. */
const MANY_SONGS = 50;
const KEEP_PLAYED = 10;
const MAX_BAD_PASSWORDS = 8;
const BAD_PASSWORD_WINDOW_MS = 5 * 60 * 1000;
/** Open pages ping every 5 seconds. One that has been quiet for this long is asked whether it is still there. */
const QUIET_MS = 10_000;
/** A page asked that way answers even in the background. One that has not by now is asleep or gone. */
const ANSWER_MS = 5000;
/** Songs one agent call may add; Cloudflare also limits the requests a single call can make. */
const MAX_BULK = 30;
const AGENT_SEEN_MS = 30 * 60 * 1000;
const AGENT_NOTED_MS = 5 * 60 * 1000;
const MAX_SHIFT_MS = 1000;
const MAX_PARTS_CHARS = 600;
const PBKDF2_ITERATIONS = 100_000;

export function normalizeRoom(raw: string | null | undefined): string {
  const cleaned = (raw ?? "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .toUpperCase()
    .slice(0, 24);
  return cleaned || "DEFAULT";
}

const cleanText = (v: unknown, max: number): string =>
  typeof v === "string"
    ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max)
    : "";

function cleanAlong(raw: unknown): Along {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  let parts: string[] | null = null;
  if (Array.isArray(a.parts)) {
    parts = [];
    for (const p of a.parts) {
      const part = cleanText(p, 48);
      if (part && parts.join().length + part.length < MAX_PARTS_CHARS) parts.push(part);
    }
  }
  return {
    plays: a.plays === true,
    parts,
    shiftMs: Math.max(-MAX_SHIFT_MS, Math.min(MAX_SHIFT_MS, Math.round(Number(a.shiftMs)) || 0)),
    blocked: a.blocked === true,
    output: a.output === "midi" ? "midi" : "speakers",
    midiDevice: cleanText(a.midiDevice, 40),
  };
}

const hex = (buf: ArrayBuffer | Uint8Array): string =>
  [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The AI setup page shared by the robot QR code. */
const joinLink = (origin: string, room: string): string => `${origin}/join?room=${encodeURIComponent(room)}`;

/** The one address of a room, for the main display and for guests. */
const roomLink = (origin: string, room: string): string => `${origin}/room/${encodeURIComponent(room)}`;

/** For learning the room's songs at home, each person on their own page. */
const practiceLink = (origin: string, room: string): string => `${origin}/practice/${encodeURIComponent(room)}`;

const randomKey = (): string => hex(crypto.getRandomValues(new Uint8Array(16)));

async function hashPassword(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: PBKDF2_ITERATIONS },
      key,
      256
    )
  );
}

/**
 * One karaoke room. It relays agent commands to the browser that plays the music
 * (the "stage"), and owns the shared song queue that every member sees.
 */
const roomClosed = (): RoomError => new RoomError("room_closed", "The organiser has closed this room.");

export class PianoRoom extends DurableObject<PianoEnv> {
  private latestState: unknown = null;
  private roomCode = "DEFAULT";
  private pending = new Map<string, PendingRpc>();
  private schemaReady = false;
  private lastUse = 0;
  /** The songs as stored, so that a long queue is not read again for every step. */
  private songList: SongRow[] | null = null;
  private announcing = false;
  /** Settles when the request that is opening this room has been let in or refused. */
  private opening: Promise<unknown> | null = null;
  /** When each page last sent something. Pings are not among it: Cloudflare answers those and notes the time. */
  private heard = new WeakMap<WebSocket, number>();
  /** Pages that were asked whether they are still there, and when. */
  private asked = new WeakMap<WebSocket, number>();
  private traffic = new WeakMap<WebSocket, { since: number; messages: number; changes: number }>();

  constructor(ctx: DurableObjectState, env: PianoEnv) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // ===== Storage =====
  /** False for a room that nobody has opened yet, or that has been deleted. Looking does not create it. */
  private exists(): boolean {
    return (
      this.schemaReady ||
      this.ctx.storage.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length > 0
    );
  }

  private async ready(expiring = false): Promise<void> {
    if (!this.schemaReady) {
      const sql = this.ctx.storage.sql;
      sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID");
      sql.exec(
        `CREATE TABLE IF NOT EXISTS songs (
          id TEXT PRIMARY KEY, pos REAL NOT NULL, title TEXT NOT NULL, filename TEXT NOT NULL,
          kind TEXT NOT NULL, size INTEGER NOT NULL, duration REAL NOT NULL, singer TEXT NOT NULL)`
      );
      sql.exec("CREATE TABLE IF NOT EXISTS chunks (song TEXT NOT NULL, i INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (song, i))");
      sql.exec("CREATE TABLE IF NOT EXISTS bad_passwords (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, since INTEGER NOT NULL) WITHOUT ROWID");
      sql.exec("CREATE TABLE IF NOT EXISTS agents (name TEXT PRIMARY KEY, seen INTEGER NOT NULL) WITHOUT ROWID");
      this.schemaReady = true;
      this.roomCode = this.meta("code") || this.roomCode;
      this.lastUse = Number(this.meta("lastUse")) || 0;
      // While the alarm itself runs, none is set. That must not count as use.
      if (!expiring) {
        // An empty room created before the shorter lifetime was introduced may still have a week-long alarm.
        if (!this.formal && this.lastUse) await this.ctx.storage.setAlarm(this.lastUse + EMPTY_ROOM_MS);
        else if ((await this.ctx.storage.getAlarm()) == null) await this.touch(true);
      }
    }
  }

  private get formal(): boolean {
    return !!this.meta("place") || this.songs().length > 0;
  }

  /** A provisional room has a fixed deadline. Activity extends only a reserved room. */
  private async touch(always = false): Promise<void> {
    const formal = this.formal;
    if (!always && (!formal || Date.now() - this.lastUse < NOTE_USE_MS)) return;
    this.lastUse = Date.now();
    this.setMeta("lastUse", String(this.lastUse));
    if (formal) await this.keepPlace();
    await this.ctx.storage.setAlarm(this.lastUse + (formal ? ROOM_TTL_MS : EMPTY_ROOM_MS));
  }

  async alarm(): Promise<void> {
    // Other requests wait, so that nobody can queue a song in a room that is being deleted.
    await this.ctx.blockConcurrencyWhile(() => this.expire());
  }

  /** Recheck the deadline, since a first song may have arrived while the alarm was pending. */
  private async expire(): Promise<void> {
    if (!this.exists()) return;
    await this.ready(true);
    const open = this.getOpenSockets();
    // A room from before use was noted: its 7 days start now if somebody has it open.
    if (!this.lastUse && open.length) await this.touch(true);
    const formal = this.formal;
    const due = this.lastUse + (formal ? ROOM_TTL_MS : EMPTY_ROOM_MS);
    if (due > Date.now()) {
      // A place taken before rooms lasted 7 days would run out before the room does.
      if (this.meta("place")) await this.keepPlace();
      await this.ctx.storage.setAlarm(due);
      return;
    }
    for (const ws of open) {
      if (formal) ws.close(1000, "This room was not used for 7 days.");
      else ws.close(4001, "Empty room expired.");
    }
    await this.erase();
  }

  /** Delete everything the room holds, and give back its place on the site. */
  private async erase(): Promise<void> {
    // Also without a place on record: a first song may be taking one at this moment.
    await leavePlace(this.env, this.roomCode);
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.schemaReady = false;
    this.lastUse = 0;
    this.songList = null;
    this.latestState = null;
  }

  /** The organiser ends the room for everyone. The page that asked stays connected, to get its answer. */
  private async close(by: string, asker?: WebSocket): Promise<void> {
    await this.ctx.blockConcurrencyWhile(async () => {
      for (const ws of this.getOpenSockets()) {
        if (ws === asker) continue;
        this.send(ws, { type: "closed", by });
        ws.close(1000, "The organiser closed this room.");
      }
      await this.erase();
    });
  }

  private meta(k: string): string {
    const row = this.ctx.storage.sql.exec<{ v: string }>("SELECT v FROM meta WHERE k = ?", k).toArray()[0];
    return row ? row.v : "";
  }

  private setMeta(k: string, v: string): void {
    this.ctx.storage.sql.exec("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }

  private setRoomCode(raw: string): void {
    const code = normalizeRoom(raw);
    if (code === this.roomCode && this.meta("code") === code) return;
    this.roomCode = code;
    this.setMeta("code", code);
  }

  private songs(): SongRow[] {
    return (this.songList ??= this.ctx.storage.sql.exec<SongRow>("SELECT * FROM songs ORDER BY pos").toArray());
  }

  /** A room becomes a karaoke room, and takes one of the site's places, when an agent creates it or it gets its first song. */
  private async takePlace(ip: string): Promise<void> {
    if (!this.exists()) throw roomClosed();
    if (this.meta("place")) return;
    if (this.songs().length) return this.keepPlace();
    await takePlace(this.env, this.roomCode, ip);
    if (!this.exists()) {
      await leavePlace(this.env, this.roomCode);
      throw roomClosed();
    }
    this.setMeta("place", "1");
    this.lastUse = Date.now();
    this.setMeta("lastUse", String(this.lastUse));
    await this.ctx.storage.setAlarm(this.lastUse + ROOM_TTL_MS);
  }

  private async keepPlace(): Promise<void> {
    await keepPlace(this.env, this.roomCode);
    if (!this.meta("place")) this.setMeta("place", "1");
  }

  private get isPrivate(): boolean {
    return this.meta("pwHash") !== "";
  }

  private get autoplay(): boolean {
    return this.meta("autoplay") !== "0";
  }

  private get limit(): number {
    return Number(this.meta("limit")) || 0;
  }

  // ===== Access control =====
  private hasKey(key: unknown): boolean {
    return typeof key === "string" && key !== "" && key === this.meta("accessKey");
  }

  private async checkPassword(password: string, ip: string): Promise<boolean> {
    const sql = this.ctx.storage.sql;
    const now = Date.now();
    sql.exec("DELETE FROM bad_passwords WHERE since < ?", now - BAD_PASSWORD_WINDOW_MS);
    const row = sql.exec<{ n: number }>("SELECT n FROM bad_passwords WHERE ip = ?", ip).toArray()[0];
    if (row && row.n >= MAX_BAD_PASSWORDS) {
      throw new RoomError("too_many_tries", "Too many wrong passwords. Wait five minutes, then try again.");
    }
    // Counted before the slow hash, so parallel guesses cannot slip past the limit.
    sql.exec("INSERT INTO bad_passwords (ip, n, since) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = n + 1", ip, now);
    const ok = (await hashPassword(password, this.meta("pwSalt"))) === this.meta("pwHash");
    if (ok) sql.exec("DELETE FROM bad_passwords WHERE ip = ?", ip);
    return ok;
  }

  private async assertAccess(key: unknown, password: unknown, ip: string): Promise<void> {
    // An agent that is already connected can pass the key of a new room as its password.
    if (!this.isPrivate || this.hasKey(key) || this.hasKey(password)) return;
    if (typeof password === "string" && password && (await this.checkPassword(password, ip))) return;
    throw new RoomError(
      "locked",
      `Room "${this.roomCode}" is private. Ask the person for the room password, then repeat the call with it as the "password" argument. Or scan the room's QR code again to get an MCP URL that carries the room key.`
    );
  }

  /**
   * The first request for a room. Looking into a room that does not exist stores nothing;
   * opening one counts towards the site's limits.
   */
  private async openFresh(request: Request, url: URL, room: string): Promise<Response | null> {
    if (url.pathname === "/status") return Response.json({ room, private: false, connected: false, clients: 0, state: null });
    if (url.pathname === "/join") {
      return Response.json({ ok: true, room, private: false, joined: true, host: false, displayOpen: false, key: "" });
    }
    if (url.pathname.startsWith("/songs/")) {
      return Response.json({ ok: false, room, code: "not_found", error: "That song is no longer in the room." }, { status: 404 });
    }
    // A page adds songs only to a room it is in, so this one has just been closed.
    if (url.pathname === "/songs") {
      const { code, message } = roomClosed();
      return Response.json({ ok: false, room, code, error: message }, { status: 404 });
    }
    if (await allowNewRoom(this.env, request.headers.get("CF-Connecting-IP") ?? "unknown")) {
      await this.ready();
      return null;
    }
    const { code, message } = busy();
    return Response.json({ ok: false, room, code, error: message }, { status: 429 });
  }

  // ===== HTTP entry points =====
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const queryRoom = url.searchParams.get("room");
    // One at a time, so that people who open a shared link together count as one new room.
    while (!this.exists()) {
      if (this.opening) {
        await this.opening;
        continue;
      }
      const attempt = this.openFresh(request, url, normalizeRoom(queryRoom));
      this.opening = attempt.catch(() => {});
      try {
        const refusal = await attempt;
        if (refusal) return refusal;
      } finally {
        this.opening = null;
      }
    }
    await this.ready();
    if (queryRoom) this.setRoomCode(queryRoom);
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";

    if (request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      if (this.getOpenSockets().length >= MAX_SOCKETS) return new Response("This room is full.", { status: 429 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      const att: Attachment = { clientId: "", name: "", authed: false, host: false, stage: false, remote: false, ip };
      server.serializeAttachment(att);
      return new Response(null, { status: 101, webSocket: client });
    }

    try {
      if (url.pathname === "/status" && request.method === "GET") {
        const members = this.members();
        const open = !this.isPrivate || this.hasKey(url.searchParams.get("key"));
        return Response.json({
          room: this.roomCode,
          private: this.isPrivate,
          connected: members.length > 0,
          clients: members.length,
          state: open ? this.latestState : null,
        });
      }

      if (url.pathname === "/rpc" && request.method === "POST") {
        const body = (await request.json()) as RpcRequestBody;
        const reply = (result: unknown) => Response.json({ ok: true, connected: true, room: this.roomCode, result });
        if (body.method === "create") return reply(await this.createRoom(body.params ?? {}, cleanText(body.name, 24), ip, body.origin));
        // The agent that opened the room passes the organiser's key as its password.
        const hostKey = this.meta("hostKey");
        const isHost = !!hostKey && (body.hostKey === hostKey || body.password === hostKey);
        if (!isHost) await this.assertAccess(body.key, body.password, ip);
        await this.touch();
        const params = body.params ?? {};
        const name = cleanText(body.name, 24);
        this.sawAgent(name);
        if (body.method.startsWith("queue.")) return reply(await this.agentQueue(body.method.slice(6), params, name, ip));
        if (body.method === "close") return reply(await this.agentClose(params, isHost, name));
        if (body.method === "devices") return reply(await this.agentDevices(params, name));
        if (body.method === "room") return reply(await this.agentRoom(params, isHost, body.origin));
        if (body.method === "switchRoom") {
          const stage = this.stageSocket();
          if (!isHost || (stage && !this.att(stage).host)) {
            throw new RoomError("host_only", "Only the organiser's agent can move the organiser's main display to another room.");
          }
        }
        return Response.json(
          await this.dispatchRpc(body.method, body.method === "applyCommand" && name ? { ...params, by: name } : params)
        );
      }

      // The phone join page: checks the password and hands over the room key.
      if (url.pathname === "/join" && request.method === "POST") {
        const body = (await readJson(request.body, MAX_FORM_BYTES)) as RpcRequestBody;
        const host = !!body.hostKey && body.hostKey === this.meta("hostKey");
        const open = !this.isPrivate || host || this.hasKey(body.key);
        if (!open && body.password && !(await this.checkPassword(String(body.password), ip))) {
          throw new RoomError("bad_password", "Wrong password.");
        }
        const joined = open || !!body.password;
        const members = this.members();
        return Response.json({
          ok: true,
          room: this.roomCode,
          private: this.isPrivate,
          joined,
          host,
          displayOpen: members.some((ws) => !this.att(ws).remote),
          ...(joined ? { key: this.isPrivate ? this.meta("accessKey") : "" } : {}),
        });
      }

      if (url.pathname === "/songs" && request.method === "POST") {
        await this.assertAccess(request.headers.get("X-Room-Key"), null, ip);
        const data = await readUpTo(request.body, MAX_SONG_BYTES);
        const song = await this.addSong({
          data,
          filename: cleanText(url.searchParams.get("name"), 160) || "song",
          title: cleanText(url.searchParams.get("title"), 120),
          duration: Number(url.searchParams.get("duration")) || 0,
          singer: cleanText(url.searchParams.get("singer"), 24),
          play: url.searchParams.get("play") === "1",
          ip,
        });
        this.notice(song.singer, "add", song.title);
        return Response.json({ ok: true, id: song.id });
      }

      const match = /^\/songs\/([\w-]+)$/.exec(url.pathname);
      if (match && request.method === "GET") {
        await this.assertAccess(request.headers.get("X-Room-Key"), null, ip);
        const chunks = this.ctx.storage.sql
          .exec<{ data: ArrayBuffer }>("SELECT data FROM chunks WHERE song = ? ORDER BY i", match[1])
          .toArray();
        if (!chunks.length) throw new RoomError("not_found", "That song is no longer in the room.");
        return new Response(new Blob(chunks.map((c) => c.data)), {
          headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" },
        });
      }
    } catch (err) {
      if (!(err instanceof RoomError)) throw err;
      const status = err.code === "locked" || err.code === "bad_password" ? 401 : err.code === "too_many_tries" || err.code === "busy" || err.code === "site_full" ? 429 : err.code === "not_found" ? 404 : 400;
      return Response.json({ ok: false, connected: true, room: this.roomCode, code: err.code, error: err.message }, { status });
    }

    return new Response("Not Found", { status: 404 });
  }

  // ===== WebSocket messages from room pages =====
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    if (message === "ping") {
      ws.send("pong");
      return;
    }
    if (!this.withinTraffic(ws, message)) {
      ws.close(1008, "Too many messages.");
      return;
    }

    this.heard.set(ws, Date.now());

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(message) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    // The room was deleted while this page stayed open. It opens a new one when it connects again.
    if (!this.exists()) {
      ws.close(1000, "This room no longer exists.");
      return;
    }
    // The room's clock, for pages that play together. Answered at once, because the way there and back is measured.
    if (msg.type === "time") {
      if (!this.att(ws).authed) return;
      this.send(ws, { type: "time", t: msg.t, now: Date.now() });
      await this.ready();
      this.back(ws);
      this.checkMembers(ws);
      return;
    }
    await this.ready();
    this.back(ws);

    if (msg.type === "ping") {
      this.send(ws, { type: "pong" });
      return;
    }

    const reqId = typeof msg.reqId === "string" ? msg.reqId : "";
    try {
      const result = await this.handleMessage(ws, msg);
      if (reqId) this.send(ws, { type: "result", reqId, ok: true, result: result ?? null });
    } catch (err) {
      if (!(err instanceof RoomError)) throw err;
      this.send(ws, { type: "result", reqId, ok: false, code: err.code, error: err.message });
    }
  }

  /** False once a page sends far more than the app ever does. */
  private withinTraffic(ws: WebSocket, message: string): boolean {
    if (message.length > MAX_MESSAGE_CHARS) return false;
    const now = Date.now();
    let t = this.traffic.get(ws);
    if (!t || now - t.since > MESSAGE_WINDOW_MS) {
      t = { since: now, messages: 0, changes: 0 };
      this.traffic.set(ws, t);
    }
    return ++t.messages <= MAX_MESSAGES;
  }

  private async handleMessage(ws: WebSocket, msg: Record<string, unknown>): Promise<unknown> {
    const att = this.att(ws);

    // These write to storage. State, replies and player controls do not.
    if (["hello", "auth", "ended", "rename", "stage", "queue", "settings", "along", "device", "transport"].includes(String(msg.type))) {
      const t = this.traffic.get(ws);
      if (t && ++t.changes > MAX_CHANGES) throw busy();
      await this.touch();
    }

    if (msg.type === "hello") {
      att.clientId = cleanText(msg.clientId, 40) || crypto.randomUUID();
      att.name = cleanText(msg.name, 24);
      att.practice = msg.practice === true;
      att.remote = msg.remote === true || att.practice;
      att.device ??= this.newDeviceId();
      att.along = cleanAlong(att.practice ? null : msg.along);
      att.resting = !att.practice && msg.resting === true;
      // The same page over an earlier connection that broke off must not keep parts to itself until it times out.
      for (const old of this.getOpenSockets(ws)) {
        const o = this.att(old);
        if (o.clientId !== att.clientId) continue;
        o.stale = o.replaced = true;
        if (o.along) o.along.plays = false;
        o.stage = false; // Or the music would wait for a page that no longer answers
        old.serializeAttachment(o);
      }
      const hostKey = this.meta("hostKey");
      let newHostKey: string | undefined;
      if (hostKey && msg.hostKey === hostKey) att.host = true;
      else if (!att.remote && (!hostKey || (this.meta("awaitsDisplay") === "1" && !this.isPrivate))) {
        // The first page to open a fresh room is its organiser, together with the agent that created the room.
        newHostKey = hostKey || randomKey();
        this.setMeta("hostKey", newHostKey);
        att.host = true;
      } else att.host = false;
      if (att.host) this.setMeta("awaitsDisplay", "0");
      att.authed = !this.isPrivate || att.host || this.hasKey(msg.key);
      ws.serializeAttachment(att);
      if (!att.authed) {
        this.send(ws, { type: "locked", room: this.roomCode });
        return;
      }
      this.welcome(ws, newHostKey, msg.state);
      if (this.att(ws).stage && "state" in msg) this.latestState = msg.state;
      return;
    }

    if (msg.type === "auth") {
      if (!(await this.checkPassword(String(msg.password ?? ""), att.ip))) {
        throw new RoomError("bad_password", "Wrong password.");
      }
      const fresh = this.att(ws);
      fresh.authed = true;
      ws.serializeAttachment(fresh);
      this.welcome(ws);
      return;
    }

    if (!att.authed) throw new RoomError("locked", "Enter the room password first.");

    switch (msg.type) {
      case "state":
        if (!att.stage) return;
        if ((msg.state as { playing?: unknown } | null)?.playing) await this.touch();
        this.latestState = msg.state;
        this.broadcast({ type: "now", state: msg.state }, ws);
        return;

      case "response": {
        const entry = typeof msg.id === "string" ? this.pending.get(msg.id) : undefined;
        if (!entry || entry.device !== att.device) return;
        clearTimeout(entry.timer);
        this.pending.delete(msg.id as string);
        entry.resolve({
          ok: Boolean(msg.ok),
          result: msg.result,
          error: typeof msg.error === "string" ? msg.error : undefined,
          connected: true,
          room: this.roomCode,
        });
        return;
      }

      case "ended":
        // Ignore a late "ended" for a song somebody has already skipped.
        if (!att.stage || msg.id !== this.meta("current") || Number(msg.seq) !== this.seq) return;
        if (this.autoplay) this.step(1);
        else this.setMeta("idle", "1");
        this.changed();
        return;

      case "rename":
        att.name = cleanText(msg.name, 24);
        ws.serializeAttachment(att);
        this.changed();
        return;

      case "stage":
        if (att.practice) throw new RoomError("bad_request", "A practice page plays only for itself.");
        this.makeStage(ws);
        this.changed();
        return;

      case "along":
        if (att.practice) throw new RoomError("bad_request", "A practice page plays only for itself.");
        att.along = cleanAlong(msg);
        ws.serializeAttachment(att);
        this.changed();
        return;

      case "transport":
        if (att.practice) throw new RoomError("bad_request", "A practice page plays only for itself.");
        return msg.op === "pause" ? this.pauseDevice(ws) : this.playDevice(ws, msg.ready === true);

      // Another device's part of the music, set from this page.
      case "device": {
        const target = this.members().find((s) => this.att(s).device === msg.device && !this.att(s).practice);
        if (!target) throw new RoomError("no_device", "That device is no longer in the room.");
        // Only its own user, or somebody's agent, lets a silent device make sound.
        const { play, ...change } = (msg.change ?? {}) as Record<string, unknown>;
        const res = await this.askPage(target, "device", { ...change, ...(play === false ? { play } : {}), by: att.name || "Guest" });
        if (!res.ok) throw new RoomError("no_device", res.error ?? "The device did not respond.");
        return;
      }

      case "control": {
        const res = await this.dispatchRpc("applyCommand", {
          ...(msg.cmd as Record<string, unknown> | undefined),
          by: att.name || "Guest",
        });
        if (!res.ok) throw new RoomError("no_player", res.error ?? "The player did not respond.");
        return;
      }

      case "queue": {
        const op = String(msg.op ?? "");
        const title = this.songs().find((s) => s.id === msg.id)?.title;
        await this.queueOp(op, msg, att.name, att.ip);
        this.notice(att.name, op, title);
        return;
      }

      case "settings":
        if (!att.host) throw new RoomError("host_only", "Only the organiser can change the room settings.");
        await this.changeSettings(msg);
        return;

      case "close":
        if (!att.host) throw new RoomError("host_only", "Only the organiser can close the room.");
        await this.close(att.name, ws);
        return;
    }
  }

  private newDeviceId(): string {
    const used = new Set(this.getOpenSockets().map((s) => this.att(s).device));
    let id: string;
    do id = `d${100 + (crypto.getRandomValues(new Uint16Array(1))[0] % 900)}`;
    while (used.has(id));
    return id;
  }

  private welcome(ws: WebSocket, newHostKey?: string, state?: unknown): void {
    const att = this.att(ws);
    const others = this.members(ws);
    const stage = others.find((o) => this.att(o).stage && !this.att(o).stale);
    if (!att.practice && this.shouldLead(att, stage, state)) this.makeStage(ws);
    this.send(ws, {
      type: "welcome",
      room: this.roomCode,
      clients: others.length + 1,
      isHost: att.host,
      hostKey: newHostKey,
      key: this.isPrivate ? this.meta("accessKey") : "",
      state: this.latestState,
    });
    if (this.latestState == null) {
      const leads = others.find((o) => this.att(o).stage);
      if (leads) this.send(leads, { type: "sync" });
    }
    this.checkMembers(ws);
    // Those that were asked just now have answered by then, or the newcomer need not wait for them.
    if (others.some((o) => this.asked.has(o))) setTimeout(() => this.exists() && this.checkMembers(ws), ANSWER_MS + 100);
    this.changed();
  }

  /** Whether a page that comes in becomes the main device. Somebody always leads, so that a room of phones can play too. */
  private shouldLead(att: Attachment, stage: WebSocket | undefined, state: unknown): boolean {
    if (!stage) return true;
    const now = this.latestState as PlayerState | null;
    const resting = !!now && !now.playing && !now.paused;
    if (this.meta("stageId") !== att.clientId) return resting && !att.remote && this.att(stage).remote;
    // The main device was away for a moment and another one stood in. It gets the lead back while nothing is
    // going on, or if it has played on at the same place. After a reload it joins in instead, and the music goes on.
    const mine = state as PlayerState | null | undefined;
    return (
      resting ||
      (!!now && !!mine?.loaded && !!mine.sync?.song && mine.sync.song === now.sync?.song &&
        !!mine.playing === !!now.playing && Math.abs(Number(mine.measure) - Number(now.measure)) <= 2)
    );
  }

  /** When a page last gave a sign of life. 0 if it does not ping and the room has slept since. */
  private lastHeard(ws: WebSocket): number {
    return Math.max(this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0, this.heard.get(ws) ?? 0);
  }

  /** Whether a page was asked for a sign of life and gave none. */
  private isLost(ws: WebSocket): boolean {
    const asked = this.asked.get(ws);
    return !!asked && this.lastHeard(ws) < asked && Date.now() - asked > ANSWER_MS;
  }

  /**
   * Take the devices that are asleep or gone out of the room, although their connection still looks open.
   * They are in it again as soon as they speak. `asker` is there for certain.
   */
  private checkMembers(asker: WebSocket): void {
    const now = Date.now();
    let changed = false;
    let lead: WebSocket | undefined;
    for (const ws of this.members(asker)) {
      const att = this.att(ws);
      const quiet = now - this.lastHeard(ws) > QUIET_MS;
      if (att.stale && att.stage && quiet) { // Nobody else would ever take the lead
        lead = ws;
        changed = true;
        continue;
      }
      if (att.replaced) continue;
      const lost = this.isLost(ws);
      if (!quiet) this.asked.delete(ws);
      if (att.stale && !quiet) this.back(ws);
      else if (!att.stale && lost) {
        att.stale = true;
        ws.serializeAttachment(att);
        if (att.stage) lead = ws;
        changed = true;
      } else if (quiet && !att.stale && !this.asked.has(ws)) {
        this.asked.set(ws, now);
        this.send(ws, { type: "ping" });
      }
    }
    if (lead) this.replaceStage(lead, asker);
    if (changed) this.changed();
  }

  /** A page that was given up, for example because its computer slept, is part of the room again once it speaks. */
  private back(ws: WebSocket): void {
    const att = this.att(ws);
    this.asked.delete(ws);
    if (!att.stale || att.replaced) return;
    att.stale = false;
    ws.serializeAttachment(att);
    if (!att.practice && !this.reachable().some((s) => this.att(s).stage)) {
      this.makeStage(ws, true);
      this.send(ws, { type: "sync" });
    }
    this.changed();
  }

  /** The main device has gone: one of those that play along leads from here, or the page that noticed it. */
  private replaceStage(gone: WebSocket, asker?: WebSocket): void {
    const old = this.att(gone);
    old.stage = false;
    old.stale = true;
    gone.serializeAttachment(old);
    const next = this.nextStage(this.members(gone).filter((ws) => !this.att(ws).stale && !this.att(ws).practice && (ws === asker || this.att(ws).along?.plays)));
    // The last state stays until the stand-in sends its own, so that a quick return can be compared with it.
    if (next) this.makeStage(next, true);
    else this.latestState = null;
  }

  // ===== Play and pause =====
  // The room decides what a press of play or pause means, one at a time, whichever device it comes from:
  // the page asks here and does as it is told. An agent's play, pause and stop are for all devices.

  /** Whether the room's music plays now. */
  private async isPlaying(): Promise<boolean> {
    if (this.latestState == null && this.stageSocket()) {
      const res = await this.dispatchRpc("getState", {}); // The room has slept since the last news
      if (res.ok) this.latestState ??= res.result;
    }
    return !!(this.latestState as PlayerState | null)?.playing;
  }

  private setResting(ws: WebSocket, resting: boolean): void {
    const att = this.att(ws);
    if (!!att.resting === resting) return;
    att.resting = resting;
    ws.serializeAttachment(att);
  }

  /** Everybody plays again. */
  private restNobody(): void {
    for (const ws of this.members()) this.setResting(ws, false);
  }

  /** Somebody pauses their own device. `rest`: fall silent while the others play on. `pause`: nobody else plays, so the music stands still. */
  private async pauseDevice(ws: WebSocket): Promise<{ do: "rest" | "pause" }> {
    const playing = await this.isPlaying();
    const others = this.reachable().filter((o) => o !== ws && this.att(o).along?.plays);
    if (others.length || !this.att(ws).stage) this.setResting(ws, true);
    let answer: "rest" | "pause" = "rest";
    if (this.att(ws).stage) {
      const next = playing && this.nextStage(others.filter((o) => !this.att(o).resting && !this.att(o).along?.blocked));
      if (next) this.makeStage(next, true);
      else answer = "pause";
    }
    this.changed();
    return { do: answer };
  }

  /** Somebody presses play. `join`: come in where the music is. `start`: this device starts it, and leads. */
  private async playDevice(ws: WebSocket, ready: boolean): Promise<{ do: "join" | "start" }> {
    const playing = await this.isPlaying();
    this.setResting(ws, false);
    let answer: "join" | "start" = this.att(ws).stage ? "start" : "join";
    if (!this.att(ws).stage && !playing) {
      const stage = this.stageSocket();
      if (ready && (!stage || this.att(stage).resting)) {
        this.makeStage(ws, true); // The main device was paused by its own user, and stays silent
        answer = "start";
      } else {
        if (stage) this.setResting(stage, false);
        const play = { action: "play", by: this.att(ws).name || "Guest" };
        const res = await (stage ? this.askPage(stage, "applyCommand", play) : this.dispatchRpc("applyCommand", play));
        if (!res.ok) throw new RoomError("no_player", res.error ?? "The player did not respond.");
      }
    }
    this.changed();
    return { do: answer };
  }

  /** Which of these pages leads best: a computer rather than a phone, and one that sounds. */
  private nextStage(pages: WebSocket[]): WebSocket | undefined {
    const rank = (ws: WebSocket) => {
      const a = this.att(ws);
      return (a.resting ? 4 : 0) + (a.along?.blocked ? 2 : 0) + (a.remote ? 1 : 0);
    };
    return pages.filter((ws) => !this.isLost(ws)).sort((a, b) => rank(a) - rank(b))[0];
  }

  /** `standIn`: only until the usual main device is back. */
  private makeStage(ws: WebSocket, standIn = false): void {
    for (const s of this.getOpenSockets()) {
      const a = this.att(s);
      const stage = s === ws;
      if (a.stage !== stage) {
        a.stage = stage;
        s.serializeAttachment(a);
      }
    }
    if (!standIn) this.setMeta("stageId", this.att(ws).clientId);
  }

  private async changeSettings(msg: Record<string, unknown>): Promise<void> {
    if (typeof msg.autoplay === "boolean") this.setMeta("autoplay", msg.autoplay ? "1" : "0");
    if (typeof msg.limit === "number") this.setMeta("limit", String(Math.max(0, Math.min(20, Math.round(msg.limit)))));

    if (msg.private === false && this.isPrivate) {
      this.setMeta("pwHash", "");
      this.setMeta("accessKey", "");
      for (const s of this.getOpenSockets()) {
        const a = this.att(s);
        if (a.clientId && !a.authed) {
          a.authed = true;
          s.serializeAttachment(a);
          this.welcome(s);
        } else this.send(s, { type: "key", key: "" });
      }
    } else if (msg.private === true) {
      const password = typeof msg.password === "string" ? msg.password : "";
      if (password.length < 4 || password.length > 64) {
        throw new RoomError("short_password", "Use a password of 4 to 64 characters.");
      }
      const wasPrivate = this.isPrivate;
      const salt = randomKey();
      const hash = await hashPassword(password, salt);
      const accessKey = randomKey();
      this.setMeta("pwSalt", salt);
      this.setMeta("pwHash", hash);
      this.setMeta("accessKey", accessKey);
      // People already singing stay in when a room first turns private. A changed
      // password asks everyone but the organiser again.
      for (const s of this.getOpenSockets()) {
        const a = this.att(s);
        if (!a.authed) continue;
        if (!wasPrivate || a.host) this.send(s, { type: "key", key: accessKey });
        else {
          a.authed = false;
          a.stage = false;
          s.serializeAttachment(a);
          this.send(s, { type: "locked", room: this.roomCode });
        }
      }
    }
    this.changed();
  }

  // ===== Song queue =====
  private get seq(): number {
    return Number(this.meta("seq")) || 0;
  }

  /** Make a song the current one. A new seq tells the stage to load and play it. */
  private setCurrent(id: string): void {
    this.restNobody();
    this.setMeta("current", id);
    this.setMeta("idle", id ? "0" : "1");
    this.setMeta("seq", String(this.seq + 1));
    const songs = this.songs();
    const at = songs.findIndex((s) => s.id === id);
    songs.slice(0, Math.max(0, at - KEEP_PLAYED)).forEach((s) => this.deleteSong(s.id));
  }

  /** Move to the next (1) or previous (-1) song. Returns false when there is none. */
  private step(dir: 1 | -1): boolean {
    const songs = this.songs();
    const at = songs.findIndex((s) => s.id === this.meta("current"));
    const target = songs[at + dir];
    if (target) {
      this.setCurrent(target.id);
      return true;
    }
    if (dir < 0 && at >= 0) {
      this.setCurrent(songs[at].id);
      return true;
    }
    this.setMeta("idle", "1");
    return false;
  }

  private deleteSong(id: string): void {
    this.ctx.storage.sql.exec("DELETE FROM chunks WHERE song = ?", id);
    this.ctx.storage.sql.exec("DELETE FROM songs WHERE id = ?", id);
    this.songList = null;
  }

  /** How many songs come before the current one. */
  private played(): number {
    return Math.max(0, this.songs().findIndex((s) => s.id === this.meta("current")));
  }

  private upcoming(): SongRow[] {
    const songs = this.songs();
    return songs.slice(songs.findIndex((s) => s.id === this.meta("current")) + 1);
  }

  private async addSong(input: {
    data: ArrayBuffer | null;
    filename: string;
    title: string;
    duration: number;
    singer: string;
    kind?: string;
    play?: boolean;
    /** Who uploads, for the daily limits. */
    ip: string;
  }): Promise<SongRow> {
    const size = input.data?.byteLength ?? 0;
    if (input.data && size === 0) throw new RoomError("empty_file", "That file is empty.");
    if (size > MAX_SONG_BYTES) throw new RoomError("too_big", "A song file can be at most 5 MB.");
    const singer = input.singer || "Guest";
    const queueWithSpace = (): SongRow[] => {
      // The room may be closed while a song is on its way in.
      if (!this.exists()) throw roomClosed();
      const songs = this.songs();
      if (songs.length - this.played() >= MAX_SONGS || songs.reduce((a, s) => a + s.size, 0) + size > MAX_ROOM_BYTES) {
        throw new RoomError("room_full", "The queue is full. Remove a few songs first.");
      }
      const waiting = this.upcoming().filter((s) => s.singer.toLowerCase() === singer.toLowerCase()).length;
      if (this.limit && waiting >= this.limit) {
        throw new RoomError("over_limit", `${singer} already has ${waiting} song(s) waiting; this room allows ${this.limit} each.`);
      }
      return songs;
    };
    queueWithSpace();
    // The upload is counted first: a refused one must not leave an empty room holding a place.
    if (size && !(await allowUpload(this.env, input.ip, size))) throw busy();
    let songs: SongRow[];
    try {
      await this.takePlace(input.ip);
      // Looked at again, because other songs may have arrived during the wait.
      songs = queueWithSpace();
    } catch (err) {
      if (size) await refundUpload(this.env, input.ip, size);
      throw err;
    }

    const song: SongRow = {
      id: crypto.randomUUID(),
      pos: songs.length ? songs[songs.length - 1].pos + 1 : 1,
      title: input.title || input.filename.replace(/\.[^.]+$/, "") || "Untitled",
      filename: input.filename,
      kind: input.kind ?? "file",
      size,
      duration: Math.max(0, Math.min(7200, input.duration)),
      singer,
    };
    const sql = this.ctx.storage.sql;
    this.ctx.storage.transactionSync(() => {
      sql.exec(
        "INSERT INTO songs (id, pos, title, filename, kind, size, duration, singer) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        song.id, song.pos, song.title, song.filename, song.kind, song.size, song.duration, song.singer
      );
      for (let i = 0; input.data && i * CHUNK_BYTES < size; i++) {
        sql.exec("INSERT INTO chunks (song, i, data) VALUES (?, ?, ?)", song.id, i, input.data.slice(i * CHUNK_BYTES, (i + 1) * CHUNK_BYTES));
      }
    });
    songs.push(song);
    const nothingOn = !this.meta("current") || this.meta("idle") === "1";
    if (input.play || (nothingOn && (this.autoplay || !this.meta("current")))) this.setCurrent(song.id);
    await this.touch();
    if (songs.length < MANY_SONGS) this.changed();
    else this.changedSoon();
    return song;
  }

  /** Queue changes that a page or an agent can ask for. */
  private async queueOp(op: string, args: Record<string, unknown>, singer: string, ip: string): Promise<void> {
    const id = typeof args.id === "string" ? args.id : "";
    const songs = this.songs();
    const song = songs.find((s) => s.id === id);
    const needSong = (): SongRow => {
      if (!song) throw new RoomError("not_found", "That song is no longer in the queue.");
      return song;
    };
    const current = this.meta("current");

    switch (op) {
      case "next":
        if (!this.step(1)) await this.stopStage();
        break;
      case "prev":
        this.step(-1);
        break;
      case "play":
        this.setCurrent(needSong().id);
        break;
      case "top": {
        if (needSong().id === current) break;
        const rest = songs.filter((s) => s.id !== id);
        const at = rest.findIndex((s) => s.id === current);
        const before = at >= 0 ? rest[at].pos : (rest[0]?.pos ?? 1) - 1;
        const after = rest[at + 1]?.pos ?? before + 2;
        this.ctx.storage.sql.exec("UPDATE songs SET pos = ? WHERE id = ?", (before + after) / 2, id);
        this.songList = null;
        break;
      }
      case "remove":
        needSong();
        if (id === current) {
          const next = songs[songs.findIndex((s) => s.id === id) + 1];
          if (next) this.setCurrent(next.id);
          else {
            this.setMeta("current", songs[songs.findIndex((s) => s.id === id) - 1]?.id ?? "");
            this.setMeta("idle", "1");
            await this.stopStage();
          }
        }
        this.deleteSong(id);
        break;
      case "clear":
        this.upcoming().forEach((s) => this.deleteSong(s.id));
        break;
      case "demo":
        await this.addSong({
          data: null,
          ip,
          filename: "demo",
          title: args.lang === "zh" ? "奇异恩典" : "Amazing Grace",
          duration: 0,
          singer: cleanText(args.singer, 24) || singer,
          kind: args.lang === "zh" ? "demo-zh" : "demo-en",
        });
        return;
      default:
        throw new RoomError("bad_request", `Unknown queue action "${op}".`);
    }
    this.changed();
  }

  /** Queue commands from MCP: songs are named by title, or by their number in the waiting list. */
  private async agentQueue(action: string, params: Record<string, unknown>, name: string, ip: string): Promise<unknown> {
    const singer = cleanText(params.singer, 24) || name;
    let title: string | undefined;
    let report: Record<string, unknown> = {};
    if (action === "browse") {
      const files = await this.browseLinks(params);
      return { files: files.map((f, i) => ({ number: i + 1, name: f.name })), hint: "Add them all with action 'add' and the same url, or some of them by also passing `files`." };
    }
    if (action === "add") {
      if (params.demo === true) await this.queueOp("demo", { lang: params.lang, singer }, singer, ip);
      else {
        const { files, problems } =
          params.content != null ? { files: [songContent(params)], problems: [] } : await this.collectLinks(params);
        let added = 0;
        for (const { data, filename } of files) {
          try {
            await this.addSong({
              data,
              filename,
              title: files.length === 1 ? cleanText(params.title, 120) : "",
              duration: 0,
              singer,
              ip,
            });
            added++;
          } catch (err) {
            if (!(err instanceof RoomError)) throw err;
            problems.push(`${filename}: ${err.message}`);
            if (err.code === "over_limit" || ["room_full", "busy", "site_full"].includes(err.code)) {
              problems.push(`${files.length - added - 1} more not added for the same reason`);
              break;
            }
          }
        }
        if (!added) throw new RoomError("bad_url", problems.join(" ") || "Nothing was added.");
        report = { added, ...(problems.length ? { notAdded: problems } : {}) };
        if (added > 1) {
          this.notice(name || singer, "bulk", String(added));
          action = "list";
        }
      }
      title = this.songs().at(-1)?.title;
    } else if (action === "play" || action === "top" || action === "remove") {
      const song = this.findSong(params.song);
      title = song.title;
      await this.queueOp(action, { id: song.id }, singer, ip);
    } else if (action !== "list") {
      await this.queueOp(action, {}, singer, ip);
    }
    if (action !== "list") this.notice(name || singer, action, title);

    const songs = this.songs();
    const brief = (s: SongRow) => ({ title: s.title, singer: s.singer });
    const now = songs.find((s) => s.id === this.meta("current"));
    const upcoming = this.upcoming();
    const stage = this.stageSocket();
    return {
      ...report,
      room: this.roomCode,
      current: now ? { ...brief(now), finished: this.meta("idle") === "1" } : null,
      upNext: upcoming.slice(0, MAX_LISTED).map((s, i) => ({ number: i + 1, ...brief(s) })),
      ...(upcoming.length > MAX_LISTED
        ? { waiting: upcoming.length, note: `upNext shows the first ${MAX_LISTED}. The other songs can be named by title or number too.` }
        : {}),
      autoplay: this.autoplay,
      songsPerPerson: this.limit || "unlimited",
      singersInRoom: this.reachable().map((ws) => this.att(ws).name || "Guest"),
      ...(stage ? {} : { warning: "No page in this room is set as the player, so nothing will sound until someone opens the room." }),
    };
  }

  /** Tell every page who changed the queue, so that people in the room see it happen. */
  private notice(by: string, op: string, title = ""): void {
    this.broadcast({ type: "notice", by, op, title });
  }

  /** Open a fresh room for an agent, before any page is in it. */
  private async createRoom(params: Record<string, unknown>, name: string, ip: string, origin = "https://musepiano.ca"): Promise<unknown> {
    if (this.meta("hostKey") || this.songs().length || this.getOpenSockets().length) {
      throw new RoomError("room_taken", `Room "${this.roomCode}" is already in use. To use that room, pass it as \`room\` to the other tools. For a new one, choose another code or leave it out.`);
    }
    const password = typeof params.password === "string" ? params.password : "";
    if (password && (password.length < 4 || password.length > 64)) {
      throw new RoomError("short_password", "Use a password of 4 to 64 characters.");
    }
    // Taken before the slow password hash, so that a second request for the same code is refused.
    const hostKey = randomKey();
    this.setMeta("hostKey", hostKey);
    try {
      await this.takePlace(ip);
      await this.changeSettings({
        autoplay: params.autoplay,
        limit: params.songsPerPerson,
        ...(password ? { private: true, password } : {}),
      });
    } catch (err) {
      this.setMeta("hostKey", "");
      if (this.meta("place")) {
        await leavePlace(this.env, this.roomCode);
        this.setMeta("place", "");
        await this.touch(true);
      }
      throw err;
    }
    this.setMeta("awaitsDisplay", "1");
    await this.touch();
    this.sawAgent(name);
    const link = roomLink(origin, this.roomCode);
    return {
      room: this.roomCode,
      roomLink: link,
      joinLink: joinLink(origin, this.roomCode),
      practiceLink: practiceLink(origin, this.roomCode),
      // A public room's first page becomes the organiser by itself, so it needs no link of its own.
      ...(this.isPrivate ? { organiserLink: `${link}#host=${hostKey}` } : {}),
      private: this.isPrivate,
      organiserKey: hostKey,
      next:
        `Give the person roomLink: one link for everyone, like a meeting link. They open it on the computer connected to the speakers, which shows the lyrics and makes the sound, and send it to friends, who open it on their phones. Open it yourself if you can and are asked to. ` +
        `To let people learn the songs beforehand, each at home, send them practiceLink instead. ` +
        (this.isPrivate ? "Friends also need the password. organiserLink is for the organiser alone: it needs no password and can change the settings. " : "") +
        `From now on pass room "${this.roomCode}" with every tool call, with organiserKey as \`password\`; do not read the key aloud. Songs can be added before anyone opens the link.`,
    };
  }

  /** Room commands from MCP. Changing the settings takes the organiser's key. */
  private async agentRoom(params: Record<string, unknown>, isHost: boolean, origin = "https://musepiano.ca"): Promise<unknown> {
    const changes: Record<string, unknown> = {};
    if (typeof params.autoplay === "boolean") changes.autoplay = params.autoplay;
    if (typeof params.songsPerPerson === "number") changes.limit = params.songsPerPerson;
    if (typeof params.newPassword === "string") {
      changes.private = params.newPassword !== "";
      changes.password = params.newPassword;
    }
    if (Object.keys(changes).length) {
      if (!isHost) {
        throw new RoomError(
          "host_only",
          "Only the organiser's agent can change the room settings. On the main display, open Room settings, press \"Connect the organiser's phone\" and connect with the address from there."
        );
      }
      await this.changeSettings(changes);
    }
    if (params.playOn != null) {
      const q = String(params.playOn).trim().toLowerCase();
      const members = this.reachable();
      const target =
        q === "display"
          ? (members.find((ws) => !this.att(ws).remote && this.att(ws).host) ?? members.find((ws) => !this.att(ws).remote))
          : members.find((ws) => !this.att(ws).practice && this.att(ws).name.toLowerCase() === q);
      if (!target) throw new RoomError("not_found", `No open page belongs to "${q}". Use a name from "pages", or "display".`);
      this.makeStage(target);
      this.changed();
    }

    const stage = this.stageSocket();
    return {
      room: this.roomCode,
      roomLink: roomLink(origin, this.roomCode),
      practiceLink: practiceLink(origin, this.roomCode),
      joinLink: joinLink(origin, this.roomCode),
      private: this.isPrivate,
      autoplay: this.autoplay,
      songsPerPerson: this.limit || "unlimited",
      youAreOrganiser: isHost,
      pages: this.reachable().map((ws) => {
        const a = this.att(ws);
        return { name: a.name || "Guest", kind: a.practice ? "practice" : a.remote ? "phone" : "display", organiser: a.host, makesTheSound: a.stage };
      }),
      agents: this.agents(),
      ...(stage ? {} : { warning: "The main display is not open, so nothing will sound. Open roomLink on the computer connected to the speakers." }),
    };
  }

  /** The devices from MCP: who plays what, and changes to it. */
  private async agentDevices(params: Record<string, unknown>, by: string): Promise<unknown> {
    const problems: string[] = [];
    const candidates = () => this.reachable().filter((ws) => !this.att(ws).practice);
    const nameOf = (ws: WebSocket) => this.att(ws).name || "Guest";
    for (const item of Array.isArray(params.devices) ? params.devices.slice(0, MAX_BULK) : []) {
      const { device, ...change } = (item ?? {}) as Record<string, unknown>;
      const q = String(device ?? "").trim().toLowerCase();
      const pages = candidates();
      const byId = pages.filter((ws) => this.att(ws).device === q || (q === "main" && this.att(ws).stage));
      const found = byId.length ? byId : pages.filter((ws) => nameOf(ws).toLowerCase() === q);
      if (found.length !== 1) {
        problems.push(found.length ? `Several devices are called "${q}". Use the id.` : `No device "${q}" is in the room.`);
        continue;
      }
      const res = await this.askPage(found[0], "device", { ...change, ...(by ? { by } : {}) });
      if (!res.ok) problems.push(`${nameOf(found[0])}: ${res.error}`);
      else if (found[0].readyState === WebSocket.OPEN) {
        const att = this.att(found[0]);
        att.along = cleanAlong(res.result);
        found[0].serializeAttachment(att);
        this.changed();
      }
    }
    const devices = candidates().map((ws) => {
      const a = this.att(ws);
      const along = a.along ?? cleanAlong(null);
      const plays = a.stage || along.plays;
      return {
        device: a.device,
        name: nameOf(ws),
        main: a.stage,
        plays,
        ...(plays && a.resting ? { paused: "Its own user paused it. It joins in when somebody presses play there, or when you start the paused music or the next song." } : {}),
        ...(plays
          ? {
              parts: along.parts ?? "rest",
              output: along.output,
              ...(along.midiDevice ? { midiDevice: along.midiDevice } : {}),
              shiftMs: along.shiftMs,
              ...(along.blocked ? { waiting: "Somebody has to tap this device's screen once before its browser lets it play." } : {}),
            }
          : {}),
      };
    });
    return {
      room: this.roomCode,
      devices,
      ...(problems.length ? { problems } : {}),
      ...(this.stageSocket() ? {} : { warning: "No main device is set, so nothing plays. Use karaoke_room `playOn`." }),
      note: "The main device leads. Play, pause, tempo, key and the mix apply to all of them through the other tools.",
    };
  }

  /** Closing the room from MCP: the organiser's agent only, and not before the person has agreed. */
  private async agentClose(params: Record<string, unknown>, isHost: boolean, name: string): Promise<unknown> {
    if (!isHost) {
      throw new RoomError(
        "host_only",
        "Only the organiser's agent can close the room. Pass the organiserKey from karaoke_create_room as `password`. Or the organiser can close it on the main display: queue panel, Room settings, Close this room."
      );
    }
    const songs = this.songs().length;
    const people = this.members().length;
    if (params.confirm !== true) {
      return {
        closed: false,
        room: this.roomCode,
        songs,
        pagesOpen: people,
        next: "Nothing has changed yet. Tell the person that closing deletes these songs for everyone and sends the open pages out of the room, and that it cannot be undone. When they agree, call again with confirm: true.",
      };
    }
    await this.close(name || "AI");
    return { closed: true, room: this.roomCode, songsDeleted: songs, note: "The code and the room's link no longer lead to this room. For a new one, use karaoke_create_room." };
  }

  private sawAgent(name: string): void {
    const sql = this.ctx.storage.sql;
    const who = name || "AI";
    const known = this.agents().includes(who);
    if (known && sql.exec("SELECT 1 FROM agents WHERE name = ? AND seen > ?", who, Date.now() - AGENT_NOTED_MS).toArray().length) return;
    sql.exec("INSERT INTO agents (name, seen) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET seen = excluded.seen", who, Date.now());
    if (!known) this.changed();
  }

  /** People whose agent has been active lately. An agent holds no open connection, so this is the nearest thing. */
  private agents(): string[] {
    return this.ctx.storage.sql
      .exec<{ name: string }>("SELECT name FROM agents WHERE seen > ? ORDER BY seen DESC LIMIT 20", Date.now() - AGENT_SEEN_MS)
      .toArray()
      .map((r) => r.name);
  }

  /** The score files behind the links in a call, without downloading them (except inside zip files). */
  private async browseLinks(params: Record<string, unknown>): Promise<Array<{ name: string; get: () => Promise<LinkFile> }>> {
    const key = this.env.GOOGLE_API_KEY ?? "";
    const links = String(params.url ?? "").split(/\s+/).filter(Boolean).slice(0, MAX_BULK);
    if (!links.length) throw new RoomError("bad_url", "Pass `url`, or `content` with `filename`, or `demo: true`.");
    const found: Array<{ name: string; get: () => Promise<LinkFile> }> = [];
    let other = 0;
    for (const link of links) {
      const contents = await listLink(link, key);
      other += contents.other;
      if (contents.archive) {
        const files = await unzipScores((await fetchLink(contents.archive, key)).data);
        found.push(...files.map((f) => ({ name: f.filename, get: async () => f })));
      } else found.push(...contents.items.map((i) => ({ name: i.name, get: async () => ({ ...(await fetchLink(i.url, key)), filename: i.name }) })));
    }
    if (!found.length) {
      throw new RoomError("bad_url", other ? `No score files there, only ${other} file(s) of other kinds.` : "No score files were found at that link.");
    }
    return found;
  }

  private async collectLinks(params: Record<string, unknown>): Promise<{ files: LinkFile[]; problems: string[] }> {
    let found = await this.browseLinks(params);
    const problems: string[] = [];
    if (Array.isArray(params.files) && params.files.length) {
      const wanted = params.files.map((f) => String(f).trim().toLowerCase());
      const picked = new Set<number>();
      for (const w of wanted) {
        const at = /^\d+$/.test(w) && found[Number(w) - 1] ? Number(w) - 1 : found.findIndex((f) => f.name.toLowerCase().includes(w));
        if (at >= 0) picked.add(at);
        else problems.push(`Nothing there matches "${w}".`);
      }
      found = found.filter((_, i) => picked.has(i));
    }
    if (found.length > MAX_BULK) {
      problems.push(`Only the first ${MAX_BULK} of ${found.length} were taken. Add the others with another call, using \`files\`.`);
      found = found.slice(0, MAX_BULK);
    }
    const files: LinkFile[] = [];
    for (let i = 0; i < found.length; i += 5) {
      const batch = found.slice(i, i + 5);
      const results = await Promise.allSettled(batch.map((f) => f.get()));
      results.forEach((r, j) => {
        if (r.status === "fulfilled") files.push({ ...r.value, filename: cleanText(r.value.filename.split("/").pop(), 160) });
        else if (r.reason instanceof RoomError) problems.push(`${batch[j].name}: ${r.reason.message}`);
        else throw r.reason;
      });
    }
    return { files, problems };
  }

  private findSong(query: unknown): SongRow {
    const upcoming = this.upcoming();
    const q = String(query ?? "").trim().toLowerCase();
    if (/^\d+$/.test(q) && upcoming[Number(q) - 1]) return upcoming[Number(q) - 1];
    const all = [...upcoming, ...this.songs()];
    const found = q && (all.find((s) => s.title.toLowerCase() === q) ?? all.find((s) => s.title.toLowerCase().includes(q)));
    if (!found) {
      throw new RoomError(
        "not_found",
        `No song matches "${q}". Waiting: ${upcoming.slice(0, MAX_LISTED).map((s, i) => `${i + 1}. ${s.title}`).join("; ") || "(empty)"}${upcoming.length > MAX_LISTED ? `; and ${upcoming.length - MAX_LISTED} more` : ""}.`
      );
    }
    return found;
  }

  // ===== Members and broadcasts =====
  private att(ws: WebSocket): Attachment {
    return ws.deserializeAttachment() as Attachment;
  }

  private send(ws: WebSocket, payload: unknown): boolean {
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private members(exclude?: WebSocket): WebSocket[] {
    return this.getOpenSockets(exclude).filter((ws) => this.att(ws).authed);
  }

  /** The members without connections that their page has replaced. */
  private reachable(): WebSocket[] {
    return this.members().filter((ws) => !this.att(ws).stale);
  }

  private broadcast(payload: unknown, exclude?: WebSocket): void {
    for (const ws of this.members(exclude)) this.send(ws, payload);
  }

  /** While many songs come in, one message for all that arrived within a second. */
  private changedSoon(): void {
    if (this.announcing) return;
    this.announcing = true;
    setTimeout(() => {
      this.announcing = false;
      this.changed();
    }, 1000);
  }

  /** Send the room as it now stands to every member. */
  private changed(exclude?: WebSocket): void {
    const members = this.members(exclude);
    const snapshot = {
      type: "room",
      room: this.roomCode,
      private: this.isPrivate,
      autoplay: this.autoplay,
      limit: this.limit,
      current: this.meta("current"),
      idle: this.meta("idle") === "1",
      seq: this.seq,
      songs: this.songs().map(({ id, title, singer, duration, kind, filename }) => ({ id, title, singer, duration, kind, filename })),
      members: members.filter((ws) => !this.att(ws).stale).map((ws) => {
        const a = this.att(ws);
        const { plays = false, parts = null, shiftMs = 0, blocked = false, output = "speakers", midiDevice = "" } = a.along ?? {};
        return { id: a.device, name: a.name, host: a.host, stage: a.stage, phone: a.remote, plays: plays && !a.stage, resting: !!a.resting, parts, shiftMs, blocked, output, midiDevice };
      }),
      agents: this.agents(),
      hasStage: members.some((ws) => this.att(ws).stage),
    };
    for (const ws of members) this.send(ws, { ...snapshot, isStage: this.att(ws).stage, you: this.att(ws).device });
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.left(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.left(ws);
  }

  private async left(ws: WebSocket): Promise<void> {
    if (!this.exists()) return;
    await this.ready();
    if (this.att(ws).stage) this.replaceStage(ws);
    this.failPending(this.att(ws).device);
    this.changed(ws);
  }

  private getOpenSockets(exclude?: WebSocket): WebSocket[] {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws !== exclude && ws.readyState === WebSocket.READY_STATE_OPEN);
  }

  // ===== Commands to the stage page =====
  private stageSocket(): WebSocket | null {
    const members = this.reachable(); // A page that is asleep must not lead, or all others would wait for it
    const stage = members.find((ws) => this.att(ws).stage);
    if (stage) return stage;
    if (members.length !== 1 || this.att(members[0]).remote) return null;
    this.makeStage(members[0]);
    this.changed();
    return members[0];
  }

  private async stopStage(): Promise<void> {
    if (this.stageSocket()) await this.dispatchRpc("applyCommand", { action: "stop" });
  }

  private failPending(device: string | undefined): void {
    for (const [id, entry] of this.pending) {
      if (entry.device !== device) continue;
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.resolve({
        ok: false,
        connected: false,
        room: this.roomCode,
        error: `Browser tab disconnected from room "${this.roomCode}". Reopen https://musepiano.ca and match the room code in Setup → Connect AI.`,
      });
    }
  }

  private async dispatchRpc(method: string, params: Record<string, unknown>): Promise<RpcResult> {
    const stage = this.stageSocket();
    if (!stage) {
      const error = this.members().length
        ? `Room "${this.roomCode}" is open, but no page is set as the player. In Karaoke mode, tap "Lead from this device" on one of the devices.`
        : `No browser tab is connected to room "${this.roomCode}". Open ${roomLink("https://musepiano.ca", this.roomCode)} on the device that should make the sound. If a page is already open, pass the room code from its header as the "room" argument. For a new karaoke room, call karaoke_create_room.`;
      return { ok: false, connected: false, room: this.roomCode, error };
    }

    // For all devices, so those that were paused on their own come back too.
    const starts = params.action === "play" && !(this.latestState as PlayerState | null)?.playing;
    if (method === "applyCommand" && (starts || params.action === "stop") && this.members().some((ws) => this.att(ws).resting)) {
      this.restNobody();
      this.changed();
    }
    return this.askPage(stage, method, params);
  }

  /** Have a page do something, and wait for its answer. */
  private async askPage(page: WebSocket, method: string, params: Record<string, unknown>): Promise<RpcResult> {
    const id = crypto.randomUUID();
    if (!this.send(page, { type: "rpc", id, method, params })) {
      return {
        ok: false,
        connected: false,
        room: this.roomCode,
        error: `Browser connection in room "${this.roomCode}" is closed. Reload https://musepiano.ca and check Setup → Connect AI.`,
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

      this.pending.set(id, { device: this.att(page).device ?? "", resolve, timer });
    });
  }
}

/** A score that an agent passes in the call itself: text such as ABC or MusicXML, or a base64 file. */
function songContent(params: Record<string, unknown>): { data: ArrayBuffer; filename: string } {
  const filename = cleanText(params.filename, 160);
  if (!isScoreName(filename)) {
    throw new RoomError("bad_request", "Pass `filename` with the format's ending, such as song.abc, song.musicxml or song.mid.");
  }
  const text = String(params.content);
  if (params.base64 !== true) return { data: new TextEncoder().encode(text).buffer as ArrayBuffer, filename };
  try {
    return { data: Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer as ArrayBuffer, filename };
  } catch {
    throw new RoomError("bad_request", "`content` is not valid base64.");
  }
}
