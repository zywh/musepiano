// Opens links: one score file, or everything in a shared folder, zip file or web page. The server
// reads other sites for the page, because browsers do not let a page do that itself.
import { SCORE_EXTENSIONS } from './formats.js';
import { unzipEntries } from './parser.js';
import { patientFetch } from './patient-fetch.js';

const archives = new Map(); // Zip files already downloaded, by address

async function ask(path, url) {
  const res = await patientFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Room-Key': '' },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) {
    const out = await res.json().catch(() => ({}));
    throw Object.assign(new Error(out.error || `HTTP ${res.status}`), { code: out.code });
  }
  return res;
}

async function download(url, name) {
  const res = await ask('/api/links/file', url);
  return new File([await res.blob()], name || decodeURIComponent(res.headers.get('X-File-Name') || 'song'));
}

const baseName = (path) => path.split('/').pop();
const isScore = (name) => SCORE_EXTENSIONS.has(name.split('.').pop().toLowerCase());

/** The score files behind one or more links, as { name, load } where load() gives a File. */
export async function openLinks(text) {
  const items = [];
  let other = 0;
  for (const link of text.split(/\s+/).filter(Boolean)) {
    const out = await (await ask('/api/links', link)).json();
    other += out.other;
    if (out.archive) {
      if (!archives.has(out.archive)) {
        archives.clear();
        const zip = await download(out.archive);
        archives.set(out.archive, await unzipEntries(await zip.arrayBuffer()));
      }
      for (const [path, data] of archives.get(out.archive)) {
        if (isScore(path) && !/(^|\/)(__MACOSX\/|\.)/.test(path)) {
          items.push({ name: path, load: async () => new File([data], baseName(path)) });
        }
      }
    } else items.push(...out.items.map((i) => ({ name: i.name, load: () => download(i.url, baseName(i.name)) })));
  }
  return { items, other };
}
