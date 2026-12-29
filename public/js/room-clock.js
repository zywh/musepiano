// The room's clock: what the server's clock shows at a moment of this device's own clock.
// Devices in a room can then mean the same instant, whatever time their own clocks show.

import { after } from './steady-timer.js';

const KEEP = 24;
const MAX_AGE_MS = 90_000; // Two clocks drift apart by up to a few milliseconds in this time
const BEST = 4;
const READY = 3;
const BURST = 8;
const BURST_GAP_MS = 120;
const STEADY_MS = 5000;

export class RoomClock {
  /** `ask` sends the server a question that carries this device's time; the answer goes to `answer`. */
  constructor(ask, now = () => performance.now()) {
    this.ask = ask;
    this.now = now;
    this.samples = [];
    this.offset = null;
    this.cancel = null;
    this.running = false;
  }

  get ready() {
    return this.samples.length >= READY;
  }

  /** The server answered the question sent at `sent` with its own time. */
  answer(sent, serverMs) {
    const got = this.now();
    if (!Number.isFinite(sent) || !Number.isFinite(serverMs) || sent > got) return;
    const s = { at: got, trip: got - sent, offset: serverMs - (sent + got) / 2 };
    // The true offset is within half the trip of each sample. If two cannot both be right, a clock has
    // jumped: a laptop slept, or the room moved to another server.
    if (this.samples.some((o) => Math.abs(o.offset - s.offset) > (o.trip + s.trip) / 2 + 5)) this.samples = [];
    this.samples = [...this.samples, s].filter((o) => got - o.at < MAX_AGE_MS).slice(-KEEP);
    // Messages that were held up somewhere say little, so only the quickest ones count.
    const best = [...this.samples].sort((a, b) => a.trip - b.trip).slice(0, BEST);
    const weight = (o) => 1 / (1 + o.trip - best[0].trip) ** 2;
    this.offset = best.reduce((sum, o) => sum + o.offset * weight(o), 0) / best.reduce((sum, o) => sum + weight(o), 0);
  }

  toServer(localMs) {
    return localMs + this.offset;
  }

  toLocal(serverMs) {
    return serverMs - this.offset;
  }

  /** How far the clock may be off at most, in milliseconds. */
  get margin() {
    return this.samples.length ? Math.min(...this.samples.map((s) => s.trip)) / 2 : null;
  }

  /** Ask a few times quickly, then every few seconds. */
  start() {
    if (this.running) return;
    this.running = true;
    let asked = 0;
    const next = () => {
      this.ask(this.now());
      this.cancel = after(++asked < BURST ? BURST_GAP_MS : STEADY_MS, next);
    };
    next();
  }

  stop() {
    this.cancel?.();
    this.running = false;
  }

  /** After a new connection: what was measured over the old one may no longer hold. */
  restart() {
    if (!this.running) return;
    this.stop();
    this.start();
  }
}
