// Limits that keep one visitor, or many, from using up the site's daily allowance on Cloudflare.
import { DurableObject } from "cloudflare:workers";
import { RoomError } from "./errors";

export interface GuardEnv {
  SITE_GUARD: DurableObjectNamespace<SiteGuard>;
  /** Requests per minute from one address, and new rooms per minute from one address. */
  REQUEST_LIMIT: RateLimit;
  NEW_ROOM_LIMIT: RateLimit;
  /** Karaoke rooms on the whole site at one time. */
  MAX_OPEN_ROOMS: number;
  /** Rooms created explicitly or given a first song per day across the site. */
  MAX_ROOMS_PER_DAY: number;
  /** Megabytes of songs stored per day on the whole site. */
  MAX_UPLOAD_MB_PER_DAY: number;
}

/** What one address may use of the site's daily limits. */
const ROOMS_PER_VISITOR = 100;
const UPLOAD_BYTES_PER_VISITOR = 200 * 1024 * 1024;
const SITE = "site";

/** Who is asking. An IPv6 customer holds a whole /64 network, so that counts as one address. */
export function visitor(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end] : start;
  return full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
}

export const siteFull = (max: number): RoomError =>
  new RoomError("site_full", `All ${max} karaoke rooms of this site are in use. A place is free again when an organiser closes a room, or 7 days after its last use. Try later, or join a room that is open.`);

export const busy = (): RoomError =>
  new RoomError("busy", "Too many requests, or the site has reached its limit for today. Wait a few minutes, then try again.");

/** A room gives its place back when it is deleted. Should that ever fail, the place is free again after this time. */
const PLACE_MS = 9 * 24 * 60 * 60 * 1000;

/** Counts for the whole site: the karaoke rooms in use, and one day's new rooms and uploads. There is a single one. */
export class SiteGuard extends DurableObject<GuardEnv> {
  private table(): void {
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS used (who TEXT PRIMARY KEY, rooms INTEGER NOT NULL, bytes INTEGER NOT NULL) WITHOUT ROWID");
  }

  private used(who: string): { rooms: number; bytes: number } {
    return (
      this.ctx.storage.sql.exec<{ rooms: number; bytes: number }>("SELECT rooms, bytes FROM used WHERE who = ?", who).toArray()[0] ?? { rooms: 0, bytes: 0 }
    );
  }

  private async scheduleReset(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(new Date().setUTCHours(24, 0, 0, 0));
  }

  async upload(who: string, bytes: number): Promise<boolean> {
    await this.scheduleReset();
    return this.take(who, 0, bytes);
  }

  /** Synchronous so the quota check and the place reservation cannot interleave. */
  private take(who: string, rooms: number, bytes: number): boolean {
    this.table();
    const site = this.used(SITE);
    const own = this.used(who);
    if (
      site.rooms + rooms > this.env.MAX_ROOMS_PER_DAY ||
      site.bytes + bytes > this.env.MAX_UPLOAD_MB_PER_DAY * 1024 * 1024 ||
      own.rooms + rooms > ROOMS_PER_VISITOR ||
      own.bytes + bytes > UPLOAD_BYTES_PER_VISITOR
    ) {
      return false;
    }
    for (const w of [SITE, who]) {
      this.ctx.storage.sql.exec(
        "INSERT INTO used (who, rooms, bytes) VALUES (?, ?, ?) ON CONFLICT(who) DO UPDATE SET rooms = rooms + excluded.rooms, bytes = bytes + excluded.bytes",
        w, rooms, bytes
      );
    }
    return true;
  }

  /** Take back uploaded bytes that were counted but not stored. */
  async refund(who: string, bytes: number): Promise<void> {
    this.table();
    this.ctx.storage.sql.exec("UPDATE used SET bytes = MAX(0, bytes - ?) WHERE who IN (?, ?)", bytes, SITE, who);
  }

  /**
   * Give a karaoke room one of the site's places, or note that it is still in use.
   * Only the first reservation counts, even if two first songs arrive together.
   */
  async place(room: string, keep: boolean, who = "unknown"): Promise<"ok" | "full" | "busy"> {
    if (!keep) await this.scheduleReset();
    const sql = this.ctx.storage.sql;
    const now = Date.now();
    this.places();
    sql.exec("DELETE FROM places WHERE until < ?", now);
    if (!keep && !sql.exec("SELECT 1 FROM places WHERE room = ?", room).toArray().length) {
      if (sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM places").one().n >= this.env.MAX_OPEN_ROOMS) return "full";
      if (!this.take(who, 1, 0)) return "busy";
    }
    sql.exec("INSERT INTO places (room, until) VALUES (?, ?) ON CONFLICT(room) DO UPDATE SET until = excluded.until", room, now + PLACE_MS);
    return "ok";
  }

  async leave(room: string): Promise<void> {
    this.places();
    this.ctx.storage.sql.exec("DELETE FROM places WHERE room = ?", room);
  }

  private places(): void {
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS places (room TEXT PRIMARY KEY, until INTEGER NOT NULL) WITHOUT ROWID");
  }

  /** Midnight UTC: a new day's allowance. */
  async alarm(): Promise<void> {
    this.table();
    this.ctx.storage.sql.exec("DELETE FROM used");
  }
}

const guard = (env: GuardEnv) => env.SITE_GUARD.getByName(SITE);

export async function allowRequest(env: GuardEnv, request: Request): Promise<boolean> {
  return (await env.REQUEST_LIMIT.limit({ key: visitor(request.headers.get("CF-Connecting-IP") ?? "unknown") })).success;
}

export async function allowNewRoom(env: GuardEnv, ip: string): Promise<boolean> {
  // Empty pages still have a per-minute abuse limit, but use no daily room allowance.
  return (await env.NEW_ROOM_LIMIT.limit({ key: visitor(ip) })).success;
}

export async function allowUpload(env: GuardEnv, ip: string, bytes: number): Promise<boolean> {
  return guard(env).upload(visitor(ip), bytes);
}

export const refundUpload = (env: GuardEnv, ip: string, bytes: number): Promise<void> => guard(env).refund(visitor(ip), bytes);

export async function takePlace(env: GuardEnv, room: string, ip: string): Promise<void> {
  const result = await guard(env).place(room, false, visitor(ip));
  if (result === "full") throw siteFull(env.MAX_OPEN_ROOMS);
  if (result === "busy") throw busy();
}

export async function keepPlace(env: GuardEnv, room: string): Promise<void> {
  await guard(env).place(room, true);
}

export const leavePlace = (env: GuardEnv, room: string): Promise<void> => guard(env).leave(room);
