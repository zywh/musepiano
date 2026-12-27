# Instrument sounds

Every sound MusePiano plays is free to use, also commercially. All are openly licensed except the real singing voice, which has its own terms.

| Sound | Source | Licence |
|---|---|---|
| Strings, viola, cello, flute, oboe, clarinet, French horn, harp (the files in this folder) | [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) by Versilian Studios | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain) |
| Grand piano (loaded from the web) | [Splendid Grand Piano](https://github.com/sfzinstruments/SplendidGrandPiano), samples by AKAI | Public domain |
| All other pitched instruments, and the fallback for the files in this folder (loaded from the web) | Musyng Kite, from [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts) by Benjamin Gleitzman | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| Drums and the humming guide voice | Synthesised by MusePiano | [MIT](../../LICENSE) |
| The real singing voice of the guide (loaded from the web when it is chosen) | [CHiAKi](https://chiaki.ch/en/character/chiaki) v1.8.3 (DiffSinger), from its [official page](https://huggingface.co/chiakic/chiaki-diffsinger) | [Its own terms](https://chiaki.ch/en/character/chiaki#terms): free in an app with credit; the voice files may not be passed on by themselves |

`piano.json` lists the notes and key velocities of the grand piano's recordings, as in the [smplr](https://github.com/danigb/smplr) library (MIT), whose copy of them is used.

## How the files here were made

They come from the sustained (vibrato where there is one) and harp recordings on the `SFZ` branch of VSCO 2 CE. Each one was cut to at most 6 seconds from where the sound starts, slow swells were evened out so that notes speak on the beat, the loudness was matched, and the result was saved as MP3. `samples.json` lists the notes and key velocities each file covers, and the tuning correction in cents. The player makes the loops when it loads a file.

Only add sounds under CC0, CC BY, CC BY-SA or an equally open licence, and list them above.
