// Keeps time for steady-timer.js: { id, ms } starts a timer, and { id } alone stops it.
const timers = new Map();

self.onmessage = ({ data: { id, ms } }) => {
  clearInterval(timers.get(id));
  timers.delete(id);
  if (ms != null) timers.set(id, setInterval(() => self.postMessage(id), ms));
};
