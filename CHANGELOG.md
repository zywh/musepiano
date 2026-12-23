# Changelog

Version numbers follow [Semantic Versioning](https://semver.org/).

## 1.1.0 - 2026-12-23

### Added

- **Karaoke rooms.** Several people share one song queue: upload several files at once, play now, move to the front, remove, previous and next song. The next song starts by itself. One device plays and the others are remote controls.
- **Private rooms** with a password, and a limit on waiting songs per person.
- **`karaoke_queue` MCP tool**, so that every member's AI can control the queue.
- **Karaoke backing**, in Karaoke only: generated drums with two kits and six rhythms, a main and an optional second instrument, and a hummed guide melody in a woman's or a man's voice. All of it plays through the speakers or MIDI.
- **More score formats:** Guitar Pro, Capella, ABC, MEI, Humdrum, UltraStar, karaoke MIDI (`.kar`), RMI and time-wise MusicXML.
- **In-page help** in English and Chinese.

### Changed

- Drum tracks in MIDI files now sound as drums on the built-in audio.
- MIDI files that hold every part in one track are split into one part per channel.
- A MIDI file with a generic track name such as "control track" is titled after its file.
- Songs added to a karaoke queue are uploaded to the room and deleted 24 hours after it was last used. See [SECURITY.md](SECURITY.md).

## 1.0.0

First public version.
