import { RoomError } from "./errors";

/**
 * Finds the score files behind a link: a shared Google Drive, Dropbox or GitHub folder, a zip
 * file, a web page that links to scores, or a single file. Pages cannot read these themselves,
 * because the sites do not allow it from a browser.
 */

export const MAX_SONG_BYTES = 5 * 1024 * 1024;
/** A small request, such as a password or a link. */
export const MAX_FORM_BYTES = 64 * 1024;
export const MAX_ARCHIVE_BYTES = 40 * 1024 * 1024;
/** A Worker has 128 MB of memory for everything. */
const MAX_UNZIPPED_BYTES = 40 * 1024 * 1024;
const MAX_ITEMS = 300;
const MAX_FOLDERS = 15;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const BROWSER = "Mozilla/5.0 (compatible; MusePiano; +https://musepiano.ca)";

const SCORE_EXTENSIONS =
  /\.(mid|midi|kar|rmi|smf|mscz|mscx|musicxml|mxl|xml|abc|mei|krn|kern|gp|gp3|gp4|gp5|gpx|capx|txt)$/i;
export const isScoreName = (name: string): boolean => SCORE_EXTENSIONS.test(name);

export interface LinkItem {
  name: string;
  /** Pass this back to fetchLink. */
  url: string;
}

export interface LinkContents {
  /** Set when the link is one zip file, which the caller downloads and opens. */
  archive?: string;
  items: LinkItem[];
  /** Files in the folder that are not scores. */
  other: number;
}

export interface LinkFile {
  data: ArrayBuffer;
  filename: string;
}

const bad = (message: string): RoomError => new RoomError("bad_url", message);

function parseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw bad("That is not a full https:// link.");
  }
  if (url.protocol !== "https:") throw bad("Only https:// links can be opened.");
  return url;
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const lastPart = (url: URL): string => decode(url.pathname.split("/").filter(Boolean).pop() ?? "");

async function get(url: string | URL, headers: Record<string, string> = {}): Promise<Response> {
  try {
    return await fetch(url, { headers: { "User-Agent": BROWSER, ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw bad("That link did not answer in time.");
  }
}

/** Everything in a stream, unless it is larger than `max` bytes. A sender need not say beforehand how much it sends. */
export async function readUpTo(body: ReadableStream | null, max: number): Promise<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > max) throw new RoomError("too_big", `That is larger than ${Math.ceil(max / 1024 / 1024)} MB.`);
    parts.push(chunk);
  }
  return new Blob(parts).arrayBuffer();
}

export const readJson = async (body: ReadableStream | null, max: number): Promise<unknown> =>
  JSON.parse(new TextDecoder().decode(await readUpTo(body, max)));

async function readBody(res: Response, max: number): Promise<ArrayBuffer> {
  if (!res.ok || !res.body) throw bad(`That link answered with HTTP ${res.status}.`);
  return readUpTo(res.body, max);
}

const isHtml = (res: Response): boolean => (res.headers.get("Content-Type") ?? "").includes("text/html");

function downloadName(res: Response): string {
  const header = res.headers.get("Content-Disposition") ?? "";
  const extended = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (extended) return decode(extended[1]);
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : "";
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const unescapeHtml = (s: string): string =>
  s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? all;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

function pageLinks(html: string): Array<{ href: string; text: string }> {
  return [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({
    href: unescapeHtml(m[1] ?? m[2] ?? ""),
    text: unescapeHtml(m[3].replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim(),
  }));
}

// ===== Google Drive =====
const DRIVE_ID = /[-\w]{20,}/;

function driveLink(url: URL): { folder?: string; file?: string } | null {
  if (!/^(drive|docs)\.google\.com$/.test(url.hostname)) return null;
  const folder = /\/folders\/([-\w]{20,})/.exec(url.pathname)?.[1];
  if (folder) return { folder };
  const id = /\/d\/([-\w]{20,})/.exec(url.pathname)?.[1] ?? url.searchParams.get("id") ?? "";
  if (!DRIVE_ID.test(id)) return null;
  return url.pathname.includes("folderview") ? { folder: id } : { file: id };
}

const driveFileUrl = (id: string): string => `https://drive.google.com/file/d/${id}/view`;
const NOT_SHARED = 'Google Drive did not show this. In Drive, set sharing to "Anyone with the link", then try again.';

type DriveEntry = { id: string; name: string; folder: boolean };

/** The official API, for sites that have set GOOGLE_API_KEY. */
async function driveApiFolder(id: string, key: string): Promise<DriveEntry[]> {
  const out: DriveEntry[] = [];
  let pageToken = "";
  do {
    const q = new URLSearchParams({
      q: `'${id}' in parents and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType)",
      orderBy: "name_natural",
      pageSize: "300",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      key,
    });
    if (pageToken) q.set("pageToken", pageToken);
    const res = await get(`https://www.googleapis.com/drive/v3/files?${q}`);
    if (!res.ok) throw bad(NOT_SHARED);
    const page = (await res.json()) as { nextPageToken?: string; files: Array<{ id: string; name: string; mimeType: string }> };
    out.push(...page.files.map((f) => ({ id: f.id, name: f.name, folder: f.mimeType === "application/vnd.google-apps.folder" })));
    pageToken = page.nextPageToken ?? "";
  } while (pageToken && out.length < MAX_ITEMS);
  return out;
}

/** Drive's embeddable folder page, which needs no key. */
async function drivePageFolder(id: string): Promise<DriveEntry[]> {
  const res = await get(`https://drive.google.com/embeddedfolderview?id=${id}`);
  if (!res.ok || new URL(res.url || "https://drive.google.com").hostname !== "drive.google.com") throw bad(NOT_SHARED);
  const html = new TextDecoder().decode(await readBody(res, MAX_PAGE_BYTES));
  const out = new Map<string, DriveEntry>();
  for (const { href, text } of pageLinks(html)) {
    const file = /drive\.google\.com\/file\/d\/([-\w]{20,})/.exec(href)?.[1];
    const folder = /drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([-\w]{20,})/.exec(href)?.[1];
    const found = file ?? folder;
    if (found && text) out.set(found, { id: found, name: text, folder: !file });
  }
  return [...out.values()];
}

async function driveFolder(root: string, key: string): Promise<LinkContents> {
  const items: LinkItem[] = [];
  let other = 0;
  const seen = new Set([root]);
  const queue = [{ id: root, path: "" }];
  for (let i = 0; i < queue.length && i < MAX_FOLDERS && items.length < MAX_ITEMS; i++) {
    const { id, path } = queue[i];
    for (const e of key ? await driveApiFolder(id, key) : await drivePageFolder(id)) {
      if (e.folder) {
        if (!seen.has(e.id)) {
          seen.add(e.id);
          queue.push({ id: e.id, path: `${path}${e.name}/` });
        }
      } else if (isScoreName(e.name)) items.push({ name: path + e.name, url: driveFileUrl(e.id) });
      else other++;
    }
  }
  return { items, other };
}

async function driveFile(id: string, key: string): Promise<Response> {
  const res = await get(
    key
      ? `https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${key}`
      : `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`
  );
  if (!res.ok || isHtml(res)) throw bad(NOT_SHARED);
  return res;
}

// ===== GitHub =====
async function githubFolder(url: URL): Promise<LinkContents | null> {
  const m = /^\/([\w.-]+)\/([\w.-]+)(?:\/tree\/([^/]+)(\/.*)?)?\/?$/.exec(url.pathname);
  if (url.hostname !== "github.com" || !m) return null;
  const [, owner, repo, ref, path = ""] = m;
  const res = await get(
    `https://api.github.com/repos/${owner}/${repo}/contents${path.replace(/\/$/, "")}${ref ? `?ref=${ref}` : ""}`,
    { Accept: "application/vnd.github+json" }
  );
  // GitHub limits requests per address, and Workers share theirs. The folder's web page still lists the files.
  if (!res.ok) return null;
  const list = (await res.json()) as Array<{ name: string; type: string; download_url: string | null }>;
  if (!Array.isArray(list)) return null;
  const files = list.filter((f) => f.type === "file" && f.download_url);
  const items = files.filter((f) => isScoreName(f.name)).map((f) => ({ name: f.name, url: f.download_url as string }));
  return { items, other: files.length - items.length };
}

/** The address that returns the file itself, for sites whose links open a preview page. */
function directUrl(url: URL): URL {
  const direct = new URL(url);
  if (/(^|\.)dropbox\.com$/.test(url.hostname)) direct.searchParams.set("dl", "1");
  const blob = /^\/([^/]+\/[^/]+)\/blob\/(.+)$/.exec(url.pathname);
  if (url.hostname === "github.com" && blob) return new URL(`https://raw.githubusercontent.com/${blob[1]}/${blob[2]}`);
  return direct;
}

// ===== Entry points =====
export async function listLink(raw: string, driveKey = ""): Promise<LinkContents> {
  const url = parseUrl(raw);
  const drive = driveLink(url);
  if (drive?.folder) return driveFolder(drive.folder, driveKey);
  if (drive?.file) {
    const name = driveKey
      ? await driveApiName(drive.file, driveKey)
      : await driveFile(drive.file, "").then(async (res) => {
          await res.body?.cancel();
          return downloadName(res);
        });
    if (/\.zip$/i.test(name)) return { archive: driveFileUrl(drive.file), items: [], other: 0 };
    return isScoreName(name) ? { items: [{ name, url: driveFileUrl(drive.file) }], other: 0 } : { items: [], other: 1 };
  }
  const github = await githubFolder(url);
  if (github) return github;

  const direct = directUrl(url);
  const named = lastPart(direct);
  if (isScoreName(named)) return { items: [{ name: named, url: direct.href }], other: 0 };
  if (/\.zip$/i.test(named)) return { archive: direct.href, items: [], other: 0 };

  const res = await get(direct);
  const name = downloadName(res);
  if (/\.zip$/i.test(name) || /application\/(x-)?zip/.test(res.headers.get("Content-Type") ?? "")) {
    await res.body?.cancel();
    return { archive: direct.href, items: [], other: 0 };
  }
  if (isScoreName(name)) {
    await res.body?.cancel();
    return { items: [{ name, url: direct.href }], other: 0 };
  }
  if (!isHtml(res)) throw bad("That link is not a folder, a zip file or a score file.");

  // Any other page: the score files that it links to.
  const items = new Map<string, LinkItem>();
  for (const { href } of pageLinks(new TextDecoder().decode(await readBody(res, MAX_PAGE_BYTES)))) {
    let target: URL;
    try {
      target = new URL(href, res.url || direct);
    } catch {
      continue;
    }
    const file = lastPart(target);
    // Web pages link to many .xml and .txt files that are not scores.
    const here = url.hostname !== "github.com" || /\/blob\//.test(target.pathname);
    if (here && target.protocol === "https:" && isScoreName(file) && !/\.(xml|txt)$/i.test(file)) {
      items.set(target.href, { name: file, url: target.href });
    }
    if (items.size >= MAX_ITEMS) break;
  }
  return { items: [...items.values()], other: 0 };
}

async function driveApiName(id: string, key: string): Promise<string> {
  const res = await get(`https://www.googleapis.com/drive/v3/files/${id}?fields=name&supportsAllDrives=true&key=${key}`);
  if (!res.ok) throw bad(NOT_SHARED);
  return ((await res.json()) as { name: string }).name;
}

/** Download one file that listLink named, or a zip file. */
export async function fetchLink(raw: string, driveKey = ""): Promise<LinkFile> {
  const url = parseUrl(raw);
  const drive = driveLink(url);
  const res = drive?.file ? await driveFile(drive.file, driveKey) : await get(directUrl(url));
  const filename = downloadName(res) || lastPart(url);
  if (isHtml(res)) throw bad("That link opens a web page, not a score file.");
  const zip = /\.zip$/i.test(filename) || /application\/(x-)?zip/.test(res.headers.get("Content-Type") ?? "");
  if (!zip && !isScoreName(filename)) throw bad("That link is not a score file.");
  const data = await readBody(res, MAX_ARCHIVE_BYTES);
  // Score files that are zip archives themselves (.mscz, .mxl) keep the song limit.
  if (data.byteLength > MAX_SONG_BYTES && (!zip || isScoreName(filename))) {
    throw new RoomError("too_big", "A song file can be at most 5 MB.");
  }
  return { data, filename };
}

/** The score files in a zip archive. */
export async function unzipScores(zip: ArrayBuffer): Promise<LinkFile[]> {
  const view = new DataView(zip);
  const broken = () => bad("That zip file cannot be read.");
  let end = zip.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw broken();
  const out: LinkFile[] = [];
  let total = 0;
  let at = view.getUint32(end + 16, true);
  try {
    for (let n = view.getUint16(end + 10, true); n > 0 && view.getUint32(at, true) === 0x02014b50; n--) {
      const method = view.getUint16(at + 10, true);
      const packed = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const header = view.getUint32(at + 42, true);
      const filename = zipName(new Uint8Array(zip, at + 46, nameLength));
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (!isScoreName(filename) || /(^|\/)(__MACOSX\/|\.)/.test(filename) || (method !== 0 && method !== 8)) continue;
      if (out.length >= MAX_ITEMS) break;
      const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
      const bytes = zip.slice(start, start + packed);
      const body = method === 0 ? new Response(bytes) : new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")));
      const data = await readBody(body, MAX_SONG_BYTES);
      total += data.byteLength;
      if (total > MAX_UNZIPPED_BYTES) throw new RoomError("too_big", "The scores in that zip file are too large together.");
      out.push({ filename, data });
    }
  } catch (err) {
    throw err instanceof RoomError ? err : broken();
  }
  return out;
}

function zipName(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    // Zip files made on Chinese Windows name their files in GBK.
    return new TextDecoder("gb18030").decode(bytes);
  }
}
