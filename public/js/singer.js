// Keeps a song's sung phrases ready: starts the voice worker, asks it for the phrase that is
// needed next, and holds the finished sound. Until a phrase is ready, the hum takes its place.

const KEEP = 400; // Finished phrases kept, so that going back to a tempo or key is instant

export class Singer {
  constructor({ onChange, makeWorker = () => new Worker(new URL('./sing-worker.js', import.meta.url), { type: 'module' }) }) {
    this.onChange = onChange;
    this.makeWorker = makeWorker;
    this.worker = null;
    this.status = 'off'; // off, downloading, loading, ready, error
    this.progress = 0;
    this.error = '';
    this.phrases = [];
    this.done = new Map(); // key to { samples, rate, pad, lead }, or to { failed: true }
    this.busy = null;
    this.position = () => 0;
  }

  /** Starts the voice if it is not running. After an error, this tries again. */
  start() {
    if (this.worker) return;
    this.set('loading');
    navigator.storage?.persist?.().catch(() => {});
    this.worker = this.makeWorker();
    this.worker.onmessage = ({ data }) => (data.type === 'sung' ? this.received(data) : this.changed(data));
    this.worker.onerror = (e) => this.changed({ status: 'error', error: e.message || 'the voice could not start' });
    this.worker.postMessage({ type: 'load' });
  }

  /** Frees the memory of the models. The download stays in the browser. */
  stop() {
    this.worker?.terminate();
    this.worker = null;
    this.busy = null;
    this.phrases = [];
    this.set('off');
  }

  set(status, { progress = 0, error = '' } = {}) {
    Object.assign(this, { status, progress, error });
    this.onChange();
  }

  changed({ status, progress, error }) {
    if (status === 'error') {
      this.worker?.terminate();
      this.worker = null;
      this.busy = null;
    }
    this.set(status, { progress, error });
    this.next();
  }

  /** `position` gives the tick that plays now, so that the phrase after it is sung first. */
  plan(phrases, voice, position) {
    this.phrases = phrases.map((p) => ({ ...p, voice, key: `${voice}|${JSON.stringify(p.notes)}` }));
    this.position = position;
    this.next();
    return this.phrases;
  }

  get(phrase) {
    const sound = this.done.get(phrase.key);
    return sound && !sound.failed ? sound : null;
  }

  next() {
    if (this.status !== 'ready' || this.busy) return;
    const waiting = this.phrases.filter((p) => !this.done.has(p.key));
    const now = this.position();
    const phrase = waiting.find((p) => p.startTick >= now) || waiting[0];
    if (!phrase) return;
    this.busy = phrase.key;
    this.worker.postMessage({ type: 'sing', key: phrase.key, notes: phrase.notes, voice: phrase.voice });
  }

  received({ key, samples, rate, pad, lead, error }) {
    if (error) console.warn('Singing voice:', error);
    this.busy = null;
    this.done.set(key, samples ? { samples, rate, pad, lead } : { failed: true });
    if (this.done.size > KEEP) {
      const wanted = new Set(this.phrases.map((p) => p.key));
      for (const old of this.done.keys()) if (this.done.size > KEEP && !wanted.has(old)) this.done.delete(old);
    }
    this.onChange();
    this.next();
  }

  state() {
    return {
      status: this.status,
      progress: Math.round(this.progress * 100),
      ...(this.error ? { error: this.error } : {}),
      phrasesReady: this.phrases.filter((p) => this.done.has(p.key)).length,
      phrases: this.phrases.length,
    };
  }
}
