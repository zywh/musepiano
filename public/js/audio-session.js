// Tells an iPhone or iPad (iOS 17 and later) what the sound of this page is. Without it they treat Web Audio like
// a ringtone: Silent Mode mutes it, while the page seems to play. Other browsers have no such setting.

const tracks = new Set(); // Of the microphones that were opened
let asking = 0; // Microphones that are being opened

/** Choose between music only and music with a microphone, which the first does not allow. */
export function updateAudioSession() {
  const session = globalThis.navigator?.audioSession;
  if (!session) return;
  tracks.forEach((track) => { if (track.readyState === 'ended') tracks.delete(track); });
  const type = asking || tracks.size ? 'play-and-record' : 'playback';
  try { if (session.type !== type) session.type = type; } catch {}
}

/** Runs `open`, which resolves to a stream, with a session that allows microphones. */
export async function withMicrophoneSession(open) {
  asking++;
  updateAudioSession();
  try {
    const stream = await open();
    stream.getAudioTracks().forEach((track) => tracks.add(track));
    return stream;
  } finally {
    asking--;
    updateAudioSession();
  }
}
