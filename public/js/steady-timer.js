// Timers that keep time while the page is hidden. Browsers let the timers of a hidden page run only once a
// second, and later once a minute, unless the page itself sounds. Playing on a MIDI device does not count as
// sounding. The timers of a worker are not slowed down, so a worker keeps the time and wakes the page.

const jobs = new Map(); // id -> { ms, fn, stop }
let lastId = 0;
let worker = null;

/** Without a worker, the page's own timers have to do. */
function useOwnTimer(job) {
  const timer = setInterval(job.fn, job.ms);
  job.stop = () => clearInterval(timer);
}

function giveUpWorker() {
  if (!worker) return;
  worker.terminate();
  worker = null;
  jobs.forEach(useOwnTimer);
}

/** Start the worker ahead of time, so that the first timer is not late. */
export function startWorker(make = () => new Worker(new URL('./timer-worker.js', import.meta.url))) {
  if (worker) return;
  try {
    worker = make();
  } catch {
    return;
  }
  worker.onmessage = ({ data }) => jobs.get(data)?.fn(); // A tick may still arrive after its timer was stopped
  worker.onerror = giveUpWorker;
}

/** Call `fn` every `ms` milliseconds, also while the page is hidden. Returns a function that stops it. */
export function every(ms, fn) {
  const id = ++lastId;
  const job = { ms, fn, stop: null };
  jobs.set(id, job);
  if (worker) {
    worker.postMessage({ id, ms });
    job.stop = () => worker.postMessage({ id });
  } else useOwnTimer(job);
  return () => {
    if (jobs.delete(id)) job.stop();
  };
}

/** Call `fn` once after `ms` milliseconds, also while the page is hidden. Returns a function that prevents it. */
export function after(ms, fn) {
  const stop = every(ms, () => {
    stop();
    fn();
  });
  return stop;
}

if (typeof Worker === 'function' && typeof document !== 'undefined') startWorker();
