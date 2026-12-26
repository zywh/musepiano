// The singing voice: downloads the CHiAKi voicebank once, keeps it in the browser, and turns
// phrases into sound. It runs in a worker so that the page and its music never wait for it.
import { isVowel, parseDictionary, phonemize } from './sing-plan.js';

const ORT_DIST = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const PINYIN_URL = 'https://cdn.jsdelivr.net/npm/pinyin-pro@3.29.5/+esm';
const CMU_URL = 'https://cdn.jsdelivr.net/npm/cmu-pronouncing-dictionary@3.0.0/index.js';

// The official download, CHiAKi v1.8.3. Its terms allow use inside an app, with credit, but not
// handing out the voicebank by itself, so it is read from its own page and never copied here.
const VOICE_REVISION = '284a6806999769eb1f5845c725583246ca10fcb3';
const VOICE_URL = `https://huggingface.co/chiakic/chiaki-diffsinger/resolve/${VOICE_REVISION}/Chiaki.zip`;
const CACHE = `musepiano-voice-${VOICE_REVISION.slice(0, 12)}`;

const MODELS = {
  words: 'files/linguistic-dur.onnx',
  duration: 'files/dur.onnx',
  pitchText: 'files/linguistic-pitch.onnx',
  pitch: 'files/pitch.onnx',
  varianceText: 'files/linguistic-variance.onnx',
  variance: 'files/variance.onnx',
  acoustic: 'files/acoustic.onnx',
  vocoder: 'dsvocoder/chiaki_vocoder_2026.12.2.onnx',
};
const ON_GPU = new Set(['pitch', 'variance', 'acoustic', 'vocoder']);
const FILES = {
  chinese: 'dsdur/dsdict-zh.yaml',
  phonemes: 'files/phonemes.json',
  variancePhonemes: 'files/phonemes-variance.json',
  languages: 'files/languages.json',
  durationSinger: 'dsdur/embeds/chiaki.emb',
  pitchSinger: 'dspitch/embeds/chiaki.emb',
  varianceSinger: 'dsvariance/embeds/chiaki.emb',
  acousticSinger: 'embeds/chiaki.emb',
};

const RATE = 44100;
const FRAME = 512 / RATE;
const PAD = 0.5; // Silence before the first note, with room for its consonants
const TAIL = 8 * FRAME;
const GENDER = { female: 0, male: -1 }; // -1 is the deepest voice that the model was trained for

let ort, gpu, voice, lexicon;
const sessions = {};

// ===== Download =====
async function range(from, to) {
  const r = await fetch(VOICE_URL, { headers: { Range: `bytes=${from}-${to}` } });
  if (r.status !== 206) throw new Error(`voice download: HTTP ${r.status}`);
  return r;
}

/** The files in the zip: name to { at, packed, size, method }. */
async function readIndex() {
  const r = await fetch(VOICE_URL, { headers: { Range: 'bytes=-65536' } });
  const total = Number(/\/(\d+)$/.exec(r.headers.get('Content-Range') || '')?.[1]);
  if (r.status !== 206 || !total) throw new Error(`voice download: HTTP ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('voice download: not a zip file');
  const index = new Map();
  let p = view.getUint32(end + 16, true) - (total - bytes.length);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const nameLength = view.getUint16(p + 28, true);
    index.set(new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength)), {
      at: view.getUint32(p + 42, true), method: view.getUint16(p + 10, true), packed: view.getUint32(p + 20, true), size: view.getUint32(p + 24, true),
    });
    p += 46 + nameLength + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return index;
}

async function download(entry, onBytes) {
  const head = new DataView(await (await range(entry.at, entry.at + 29)).arrayBuffer());
  const from = entry.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const { body } = await range(from, from + entry.packed - 1);
  let stream = body.pipeThrough(new TransformStream({
    transform(chunk, out) { onBytes(chunk.length); out.enqueue(chunk); },
  }));
  if (entry.method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
  const data = await new Response(stream).arrayBuffer();
  if (data.byteLength !== entry.size) throw new Error('voice download: incomplete file');
  return data;
}

/** Makes sure that every file is in the browser's cache; returns a reader for them. */
async function fetchVoice(onProgress) {
  const cache = await caches.open(CACHE);
  const key = (path) => `https://voice.invalid/${path}`;
  const missing = [];
  for (const path of [...Object.values(FILES), ...Object.values(MODELS)]) if (!(await cache.match(key(path)))) missing.push(path);
  if (missing.length) {
    const index = await readIndex();
    const entries = missing.map((path) => {
      const entry = index.get(`Chiaki/${path}`);
      if (!entry) throw new Error(`voice download: ${path} is missing`);
      return [path, entry];
    });
    const total = entries.reduce((sum, [, e]) => sum + e.packed, 0);
    let done = 0;
    for (const [path, entry] of entries) {
      const data = await download(entry, (n) => { done += n; onProgress(done / total, total); });
      await cache.put(key(path), new Response(data));
    }
    // An older version of the voice only takes up space.
    for (const name of await caches.keys()) if (name.startsWith('musepiano-voice-') && name !== CACHE) await caches.delete(name);
  }
  return async (path) => (await cache.match(key(path))).arrayBuffer();
}

// ===== Models =====
async function load() {
  let last = 0;
  const read = await fetchVoice((progress, total) => {
    if (performance.now() - last < 250 && progress < 1) return;
    last = performance.now();
    postMessage({ type: 'status', status: 'downloading', progress, total });
  });
  postMessage({ type: 'status', status: 'loading' });

  gpu = !!(await navigator.gpu?.requestAdapter().catch(() => null));
  ort = await import(`${ORT_DIST}${gpu ? 'ort.webgpu.bundle.min.mjs' : 'ort.wasm.bundle.min.mjs'}`);
  ort.env.wasm.wasmPaths = ORT_DIST;
  ort.env.logLevel = 'error';

  const [{ pinyin }, { dictionary }] = await Promise.all([import(PINYIN_URL), import(CMU_URL)]);
  const text = async (path) => new TextDecoder().decode(await read(path));
  lexicon = {
    pinyin: (s) => pinyin(s, { toneType: 'none', type: 'array', v: true }),
    chinese: parseDictionary(await text(FILES.chinese)),
    english: dictionary,
  };
  voice = {};
  for (const name of ['phonemes', 'variancePhonemes', 'languages']) voice[name] = JSON.parse(await text(FILES[name]));
  for (const name of ['durationSinger', 'pitchSinger', 'varianceSinger', 'acousticSinger']) voice[name] = new Float32Array(await read(FILES[name]));
  // One at a time, so that only one file is in memory twice.
  for (const [name, path] of Object.entries(MODELS)) {
    sessions[name] = await ort.InferenceSession.create(await read(path), {
      executionProviders: gpu && ON_GPU.has(name) ? ['webgpu', 'wasm'] : ['wasm'],
    });
  }
}

const size = (dims) => dims.reduce((a, b) => a * b, 1);
const ints = (list) => new ort.Tensor('int64', BigInt64Array.from(list, (x) => BigInt(x)), [1, list.length]);
const floats = (list) => new ort.Tensor('float32', Float32Array.from(list), [1, list.length]);
const filled = (n, value) => new ort.Tensor('float32', new Float32Array(n).fill(value), [1, n]);
const yes = (...dims) => new ort.Tensor('bool', new Uint8Array(size(dims)).fill(1), dims);
const steps = (n) => new ort.Tensor('int64', BigInt64Array.from([BigInt(n)]), []);
const singer = (embedding, n) => {
  const data = new Float32Array(n * embedding.length);
  for (let i = 0; i < n; i++) data.set(embedding, i * embedding.length);
  return new ort.Tensor('float32', data, [1, n, embedding.length]);
};
const total = (list) => list.reduce((a, b) => a + b, 0);

/** Seconds to whole frames, rounded on the running total so that nothing drifts. */
function toFrames(seconds) {
  let at = 0, before = 0;
  return seconds.map((s) => {
    at += s;
    const frame = Math.round(at / FRAME + 0.5);
    const n = frame - before;
    before = frame;
    return n;
  });
}

/** When each phoneme starts: the vowel on the beat, the consonants before it. */
async function timePhonemes(groups, end) {
  const phonemes = groups.flatMap((g) => g.phonemes);
  const next = (i) => groups[i + 1]?.at ?? end;
  const encoded = await sessions.words.run({
    tokens: ints(phonemes.map((p) => voice.variancePhonemes[p])),
    languages: ints(phonemes.map(languageOf)),
    word_div: ints(groups.map((g) => g.phonemes.length)),
    word_dur: ints(toFrames(groups.map((g, i) => next(i) - g.at))),
  });
  const { ph_dur_pred: predicted } = await sessions.duration.run({
    encoder_out: encoded.encoder_out,
    x_masks: encoded.x_masks,
    ph_midi: ints(groups.flatMap((g) => g.phonemes.map(() => g.pitch))),
    spk_embed: singer(voice.durationSinger, phonemes.length),
  });
  const lengths = Array.from(predicted.data, (x) => Math.max(0.5, x) * FRAME);
  const starts = [];
  let i = 0;
  groups.forEach((g, gi) => {
    const own = lengths.slice(i, i += g.phonemes.length);
    let at = g.at, fit = 1;
    if (gi) fit = (next(gi) - g.at) / total(own);
    else {
      // Silence, then the first consonants at their natural length.
      starts.push(0);
      own.shift();
      const wanted = total(own);
      fit = wanted ? Math.min(1, (PAD - 0.05) / wanted) : 1;
      at = next(0) - wanted * fit;
    }
    for (const length of own) { starts.push(at); at += length * fit; }
  });
  return { phonemes, starts };
}

const languageOf = (phoneme) => (phoneme.includes('/') ? voice.languages[phoneme.split('/')[0]] ?? 0 : 0);

/** Sings one phrase. Its first note starts PAD seconds into the sound. */
async function sing({ notes, voice: who }) {
  const sounds = phonemize(notes, lexicon);
  if (!sounds) return null;

  const groups = [{ at: 0, pitch: notes[0].pitch, phonemes: ['SP'] }];
  let end = PAD;
  notes.forEach((n, i) => {
    if (sounds[i]) {
      const vowel = Math.max(0, sounds[i].findIndex(isVowel));
      groups[groups.length - 1].phonemes.push(...sounds[i].slice(0, vowel));
      groups.push({ at: end, pitch: n.pitch, phonemes: sounds[i].slice(vowel) });
    }
    end += n.sec;
  });
  const { phonemes, starts } = await timePhonemes(groups, end);
  const lead = PAD - (starts[1] < PAD ? starts[1] : PAD);

  const all = [...phonemes, 'SP'];
  const edges = [...starts, end, end + TAIL];
  const phonemeFrames = toFrames(all.map((_, i) => edges[i + 1] - edges[i]));
  const frames = total(phonemeFrames);
  const noteFrames = toFrames([PAD, ...notes.map((n) => n.sec), TAIL]);
  noteFrames[noteFrames.length - 1] += frames - total(noteFrames);

  const durations = ints(phonemeFrames);
  const languages = ints(all.map(languageOf));
  const said = { tokens: ints(all.map((p) => voice.variancePhonemes[p])), languages, ph_dur: durations };
  const pitchText = await sessions.pitchText.run(said);
  const { pitch_pred: pitch } = await sessions.pitch.run({
    encoder_out: pitchText.encoder_out,
    ph_dur: durations,
    note_midi: floats([notes[0].pitch, ...notes.map((n) => n.pitch), notes[notes.length - 1].pitch]),
    note_dur: ints(noteFrames),
    pitch: filled(frames, 60),
    expr: filled(frames, 1),
    retake: yes(1, frames),
    spk_embed: singer(voice.pitchSinger, frames),
    steps: steps(10),
  });
  const varianceText = await sessions.varianceText.run(said);
  const { breathiness_pred: breathiness, tension_pred: tension } = await sessions.variance.run({
    encoder_out: varianceText.encoder_out,
    ph_dur: durations,
    pitch: floats(pitch.data),
    breathiness: filled(frames, 0),
    tension: filled(frames, 0),
    retake: yes(1, frames, 2),
    spk_embed: singer(voice.varianceSinger, frames),
    steps: steps(gpu ? 20 : 8),
  });
  const f0 = floats(Array.from(pitch.data, (m) => 440 * 2 ** ((m - 69) / 12)));
  const { mel } = await sessions.acoustic.run({
    tokens: ints(all.map((p) => voice.phonemes[p])),
    languages,
    durations,
    f0,
    tension: floats(tension.data),
    breathiness: floats(breathiness.data),
    gender: filled(frames, GENDER[who]),
    velocity: filled(frames, 1),
    spk_embed: singer(voice.acousticSinger, frames),
    depth: new ort.Tensor('float32', Float32Array.of(1), []),
    steps: steps(gpu ? 20 : 8),
  });
  const { waveform } = await sessions.vocoder.run({ mel, f0 });
  return { samples: Float32Array.from(waveform.data), lead };
}

onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      await load();
      postMessage({ type: 'status', status: 'ready', gpu });
    } catch (err) {
      postMessage({ type: 'status', status: 'error', error: err.message });
    }
  } else if (data.type === 'sing') {
    try {
      const sung = await sing(data);
      postMessage({ type: 'sung', key: data.key, pad: PAD, rate: RATE, ...sung }, sung ? [sung.samples.buffer] : []);
    } catch (err) {
      postMessage({ type: 'sung', key: data.key, error: err.message });
    }
  }
};
