// Limits that keep one visitor, or many, from using up the site's daily allowance on Cloudflare.
import { DurableObject } from "cloudflare:workers";
import { RoomError } from "./errors";

export interface GuardEnv {
  SITE_GUARD: DurableObjectNamespace<SiteGuard>;
  /** Requests per minute from one address, and new rooms per minute from one address. */
  REQUEST_LIMIT: RateLimit;
  NEW_ROOM_LIMIT: RateLimit;
  /** New rooms per day on the whole site. */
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

export const busy = (): RoomError =>
  new RoomError("busy", "Too many requests, or the site has reached its limit for today. Wait a few minutes, then try again.");

/** Counts one day's new rooms and uploads for the whole site. There is a single one; it forgets everything at midnight UTC. */
export class SiteGuard extends DurableObject<GuardEnv> {
  private table(): void {
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS used (who TEXT PRIMARY KEY, rooms INTEGER NOT NULL, bytes INTEGER NOT NULL) WITHOUT ROWID");
  }

  private used(who: string): { rooms: number; bytes: number } {
    return (
      this.ctx.storage.sql.exec<{ rooms: number; bytes: number }>("SELECT rooms, bytes FROM used WHERE who = ?", who).toArray()[0] ?? { rooms: 0, bytes: 0 }
    );
  }

  /** Count a new room or some uploaded bytes. False, and nothing counted, when that would go over a limit. */
  async take(who: string, rooms: number, bytes: number): Promise<boolean> {
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(new Date().setUTCHours(24, 0, 0, 0));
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

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

const guard = (env: GuardEnv) => env.SITE_GUARD.getByName(SITE);

export async function allowRequest(env: GuardEnv, request: Request): Promise<boolean> {
  return (await env.REQUEST_LIMIT.limit({ key: visitor(request.headers.get("CF-Connecting-IP") ?? "unknown") })).success;
}

export async function allowNewRoom(env: GuardEnv, ip: string): Promise<boolean> {
  const who = visitor(ip);
  return (await env.NEW_ROOM_LIMIT.limit({ key: who })).success && (await guard(env).take(who, 1, 0));
}

export async function allowUpload(env: GuardEnv, ip: string, bytes: number): Promise<boolean> {
  return guard(env).take(visitor(ip), 0, bytes);
}
