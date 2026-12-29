// The 128 instruments of General MIDI, and which of them a part of a score is played with.
import { DRUM_TIMBRES } from './drums.js';

// In the order of the General MIDI program numbers, from 0: id, name of its sound file, English and Chinese name, group,
// loudness (dB RMS over the first second, averaged over notes 48-76 at velocity 90), and whether it sounds for as
// long as the player holds the note.
const GENERAL_MIDI = [
  ['grand-piano', 'acoustic_grand_piano', 'Grand Piano', '三角钢琴', 'Keys', -24.1, 0],
  ['bright-piano', 'bright_acoustic_piano', 'Bright Piano', '明亮钢琴', 'Keys', -34.2, 0],
  ['electric-grand', 'electric_grand_piano', 'Electric Grand Piano', '电三角钢琴', 'Keys', -32.8, 0],
  ['honky-tonk', 'honkytonk_piano', 'Honky-tonk Piano', '酒吧钢琴', 'Keys', -32.8, 0],
  ['epiano', 'electric_piano_1', 'Electric Piano', '电钢琴', 'Keys', -26.1, 0],
  ['epiano-2', 'electric_piano_2', 'Electric Piano 2 (FM)', '电钢琴 2（FM）', 'Keys', -32.6, 0],
  ['harpsichord', 'harpsichord', 'Harpsichord', '羽管键琴', 'Keys', -32.9, 0],
  ['clavinet', 'clavinet', 'Clavinet', '击弦古钢琴', 'Keys', -32.9, 0],
  ['celesta', 'celesta', 'Celesta', '钢片琴', 'Mallets', -31.9, 0],
  ['glockenspiel', 'glockenspiel', 'Glockenspiel', '钟琴', 'Mallets', -36.1, 0],
  ['musicbox', 'music_box', 'Music Box', '八音盒', 'Mallets', -35.8, 0],
  ['vibraphone', 'vibraphone', 'Vibraphone', '颤音琴', 'Mallets', -32.7, 0],
  ['marimba', 'marimba', 'Marimba', '马林巴', 'Mallets', -29.6, 0],
  ['xylophone', 'xylophone', 'Xylophone', '木琴', 'Mallets', -35.8, 0],
  ['tubular-bells', 'tubular_bells', 'Tubular Bells', '管钟', 'Mallets', -30.3, 0],
  ['dulcimer', 'dulcimer', 'Dulcimer', '扬琴', 'East Asian', -42.7, 0],
  ['drawbar-organ', 'drawbar_organ', 'Drawbar Organ', '音栓电风琴', 'Keys', -30.2, 1],
  ['percussive-organ', 'percussive_organ', 'Percussive Organ', '敲击电风琴', 'Keys', -36.7, 1],
  ['rock-organ', 'rock_organ', 'Rock Organ', '摇滚风琴', 'Keys', -27.8, 1],
  ['organ', 'church_organ', 'Church Organ', '管风琴', 'Keys', -25.1, 1],
  ['reed-organ', 'reed_organ', 'Reed Organ', '簧风琴 / 笙', 'Keys', -32.6, 1],
  ['accordion', 'accordion', 'Accordion', '手风琴', 'Keys', -34.5, 1],
  ['harmonica', 'harmonica', 'Harmonica', '口琴', 'Winds', -29.4, 1],
  ['bandoneon', 'tango_accordion', 'Bandoneon', '班多钮手风琴', 'Keys', -29.8, 1],
  ['guitar', 'acoustic_guitar_nylon', 'Nylon Guitar', '尼龙吉他', 'Guitars', -35.2, 0],
  ['steel-guitar', 'acoustic_guitar_steel', 'Steel Guitar', '钢弦吉他', 'Guitars', -32.1, 0],
  ['jazz-guitar', 'electric_guitar_jazz', 'Jazz Guitar', '爵士电吉他', 'Guitars', -28.5, 0],
  ['electric-guitar', 'electric_guitar_clean', 'Electric Guitar', '电吉他', 'Guitars', -36.2, 0],
  ['muted-guitar', 'electric_guitar_muted', 'Muted Guitar', '闷音吉他', 'Guitars', -38.2, 0],
  ['overdriven-guitar', 'overdriven_guitar', 'Overdriven Guitar', '过载吉他', 'Guitars', -24.1, 1],
  ['distortion-guitar', 'distortion_guitar', 'Distortion Guitar', '失真吉他', 'Guitars', -26.7, 1],
  ['guitar-harmonics', 'guitar_harmonics', 'Guitar Harmonics', '吉他泛音', 'Guitars', -29.2, 0],
  ['bass', 'acoustic_bass', 'Acoustic Bass', '原声贝斯（拨奏）', 'Guitars', -31.7, 0],
  ['electric-bass', 'electric_bass_finger', 'Electric Bass', '电贝斯', 'Guitars', -22.5, 0],
  ['picked-bass', 'electric_bass_pick', 'Picked Bass', '拨片贝斯', 'Guitars', -33.6, 0],
  ['fretless-bass', 'fretless_bass', 'Fretless Bass', '无品贝斯', 'Guitars', -26.6, 0],
  ['slap-bass', 'slap_bass_1', 'Slap Bass', '击弦贝斯', 'Guitars', -41.4, 0],
  ['slap-bass-2', 'slap_bass_2', 'Slap Bass 2', '击弦贝斯 2', 'Guitars', -33.8, 0],
  ['synth-bass', 'synth_bass_1', 'Synth Bass', '合成贝斯', 'Guitars', -32, 0],
  ['synth-bass-2', 'synth_bass_2', 'Synth Bass 2', '合成贝斯 2', 'Guitars', -30.7, 0],
  ['violin', 'violin', 'Violin', '小提琴', 'Strings', -36, 1],
  ['viola', 'viola', 'Viola', '中提琴', 'Strings', -33.4, 1],
  ['cello', 'cello', 'Cello', '大提琴', 'Strings', -30.2, 1],
  ['contrabass', 'contrabass', 'Double Bass', '低音提琴', 'Strings', -25.3, 1],
  ['tremolo', 'tremolo_strings', 'Tremolo Strings', '震音弦乐', 'Strings', -29.7, 1],
  ['pizzicato', 'pizzicato_strings', 'Pizzicato', '拨弦', 'Strings', -39.6, 0],
  ['harp', 'orchestral_harp', 'Harp', '竖琴', 'Strings', -33.6, 0],
  ['timpani', 'timpani', 'Timpani', '定音鼓', 'Mallets', -32.5, 0],
  ['strings', 'string_ensemble_1', 'Strings', '弦乐合奏', 'Strings', -25, 1],
  ['slow-strings', 'string_ensemble_2', 'Slow Strings', '慢弦乐', 'Strings', -45.9, 1],
  ['synth-strings', 'synth_strings_1', 'Synth Strings', '合成弦乐', 'Synth', -30.8, 1],
  ['synth-strings-2', 'synth_strings_2', 'Synth Strings 2', '合成弦乐 2', 'Synth', -26.9, 1],
  ['choir', 'choir_aahs', 'Choir Aahs', '合唱人声（啊）', 'Voices', -30.1, 1],
  ['oohs', 'voice_oohs', 'Voice Oohs', '柔和人声（呜）', 'Voices', -28.9, 1],
  ['synth-choir', 'synth_choir', 'Synth Voice', '合成人声', 'Voices', -27.4, 1],
  ['orchestra-hit', 'orchestra_hit', 'Orchestra Hit', '乐队齐奏重音', 'Effects', -37.6, 0],
  ['trumpet', 'trumpet', 'Trumpet', '小号', 'Brass', -31.5, 1],
  ['trombone', 'trombone', 'Trombone', '长号', 'Brass', -30.9, 1],
  ['tuba', 'tuba', 'Tuba', '大号', 'Brass', -21.9, 1],
  ['muted-trumpet', 'muted_trumpet', 'Muted Trumpet', '弱音小号', 'Brass', -27.4, 1],
  ['horn', 'french_horn', 'French Horn', '圆号', 'Brass', -30.2, 1],
  ['brass', 'brass_section', 'Brass Section', '铜管合奏', 'Brass', -30.9, 1],
  ['synth-brass', 'synth_brass_1', 'Synth Brass', '合成铜管', 'Synth', -31.6, 1],
  ['synth-brass-2', 'synth_brass_2', 'Synth Brass 2', '合成铜管 2', 'Synth', -33.5, 1],
  ['soprano-sax', 'soprano_sax', 'Soprano Sax', '高音萨克斯', 'Winds', -31.8, 1],
  ['sax', 'alto_sax', 'Alto Sax', '中音萨克斯', 'Winds', -25.9, 1],
  ['tenor-sax', 'tenor_sax', 'Tenor Sax', '次中音萨克斯', 'Winds', -27.5, 1],
  ['baritone-sax', 'baritone_sax', 'Baritone Sax', '上低音萨克斯', 'Winds', -28.9, 1],
  ['oboe', 'oboe', 'Oboe', '双簧管', 'Winds', -30.5, 1],
  ['english-horn', 'english_horn', 'English Horn', '英国管', 'Winds', -26.5, 1],
  ['bassoon', 'bassoon', 'Bassoon', '大管（巴松）', 'Winds', -30.8, 1],
  ['clarinet', 'clarinet', 'Clarinet', '单簧管', 'Winds', -27, 1],
  ['piccolo', 'piccolo', 'Piccolo', '短笛', 'Winds', -33.1, 1],
  ['flute', 'flute', 'Flute', '长笛', 'Winds', -29.8, 1],
  ['recorder', 'recorder', 'Recorder', '竖笛', 'Winds', -29.7, 1],
  ['pan-flute', 'pan_flute', 'Pan Flute', '排箫', 'Winds', -29.3, 1],
  ['bottle', 'blown_bottle', 'Blown Bottle', '吹瓶', 'Winds', -36.8, 1],
  ['shakuhachi', 'shakuhachi', 'Bamboo Flute (shakuhachi)', '尺八 / 萧', 'East Asian', -22.9, 1],
  ['whistle', 'whistle', 'Whistle', '口哨', 'Winds', -27.7, 1],
  ['ocarina', 'ocarina', 'Ocarina', '陶笛', 'Winds', -21.6, 1],
  ['square-lead', 'lead_1_square', 'Square Lead', '方波主音', 'Synth', -27.9, 1],
  ['saw-lead', 'lead_2_sawtooth', 'Sawtooth Lead', '锯齿波主音', 'Synth', -29.5, 1],
  ['calliope-lead', 'lead_3_calliope', 'Calliope Lead', '汽笛风琴主音', 'Synth', -32.1, 1],
  ['chiff-lead', 'lead_4_chiff', 'Chiff Lead', '吹气主音', 'Synth', -25.6, 1],
  ['charang-lead', 'lead_5_charang', 'Charang Lead', '吉他主音', 'Synth', -23.6, 1],
  ['voice-lead', 'lead_6_voice', 'Voice Lead', '人声主音', 'Synth', -40.4, 1],
  ['fifths-lead', 'lead_7_fifths', 'Fifths Lead', '五度主音', 'Synth', -34.9, 1],
  ['bass-lead', 'lead_8_bass__lead', 'Bass and Lead', '贝斯主音', 'Synth', -22.4, 1],
  ['new-age-pad', 'pad_1_new_age', 'New Age Pad', '新世纪铺底', 'Synth', -26.5, 1],
  ['pad', 'pad_2_warm', 'Warm Pad', '温暖铺底音色', 'Synth', -24.2, 1],
  ['poly-pad', 'pad_3_polysynth', 'Polysynth Pad', '复音铺底', 'Synth', -26.7, 1],
  ['choir-pad', 'pad_4_choir', 'Choir Pad', '合唱铺底', 'Synth', -25.5, 1],
  ['bowed-pad', 'pad_5_bowed', 'Bowed Pad', '弓弦铺底', 'Synth', -31.2, 1],
  ['metallic-pad', 'pad_6_metallic', 'Metallic Pad', '金属铺底', 'Synth', -30.7, 1],
  ['halo-pad', 'pad_7_halo', 'Halo Pad', '光环铺底', 'Synth', -35.6, 1],
  ['sweep-pad', 'pad_8_sweep', 'Sweep Pad', '扫频铺底', 'Synth', -28.6, 1],
  ['rain', 'fx_1_rain', 'Rain', '雨滴', 'Effects', -29.9, 1],
  ['soundtrack', 'fx_2_soundtrack', 'Soundtrack', '电影配乐', 'Effects', -49.6, 1],
  ['crystal', 'fx_3_crystal', 'Crystal', '水晶', 'Effects', -36.3, 0],
  ['atmosphere', 'fx_4_atmosphere', 'Atmosphere', '大气', 'Effects', -29.9, 0],
  ['brightness', 'fx_5_brightness', 'Brightness', '明亮', 'Effects', -33.2, 1],
  ['goblins', 'fx_6_goblins', 'Goblins', '精灵', 'Effects', -21.7, 1],
  ['echoes', 'fx_7_echoes', 'Echoes', '回声', 'Effects', -31.9, 1],
  ['sci-fi', 'fx_8_scifi', 'Sci-fi', '科幻', 'Effects', -28.9, 1],
  ['sitar', 'sitar', 'Sitar', '西塔琴', 'World', -36.1, 0],
  ['banjo', 'banjo', 'Banjo', '班卓琴', 'World', -35.4, 0],
  ['shamisen', 'shamisen', 'Shamisen', '三味线', 'East Asian', -41.4, 0],
  ['koto', 'koto', 'Zither (koto)', '古筝 / 筝', 'East Asian', -30.4, 0],
  ['kalimba', 'kalimba', 'Kalimba', '拇指琴', 'World', -38.3, 0],
  ['bagpipe', 'bagpipe', 'Bagpipe', '风笛', 'World', -35, 1],
  ['fiddle', 'fiddle', 'Fiddle', '民间提琴 / 二胡', 'World', -28.6, 1],
  ['shanai', 'shanai', 'Shehnai', '唢呐', 'World', -28, 1],
  ['tinkle-bell', 'tinkle_bell', 'Tinkle Bell', '小铃', 'Mallets', -35.9, 0],
  ['agogo', 'agogo', 'Agogo', '阿哥哥铃', 'Mallets', -44.7, 0],
  ['steel-drums', 'steel_drums', 'Steel Drums', '钢鼓', 'Mallets', -35, 0],
  ['woodblock', 'woodblock', 'Woodblock', '木鱼', 'Mallets', -39.4, 0],
  ['taiko', 'taiko_drum', 'Taiko Drum', '太鼓', 'Mallets', -28.2, 0],
  ['tom', 'melodic_tom', 'Melodic Tom', '音高嗵鼓', 'Mallets', -40.4, 0],
  ['synth-drum', 'synth_drum', 'Synth Drum', '合成鼓', 'Mallets', -31.6, 0],
  ['reverse-cymbal', 'reverse_cymbal', 'Reverse Cymbal', '反向镲', 'Effects', -43.8, 0],
  ['fret-noise', 'guitar_fret_noise', 'Guitar Fret Noise', '吉他品噪声', 'Effects', -41, 0],
  ['breath-noise', 'breath_noise', 'Breath Noise', '呼吸声', 'Effects', -41.1, 0],
  ['seashore', 'seashore', 'Seashore', '海浪', 'Effects', -32.9, 1],
  ['bird', 'bird_tweet', 'Bird Tweet', '鸟鸣', 'Effects', -42.9, 0],
  ['telephone', 'telephone_ring', 'Telephone Ring', '电话铃', 'Effects', -37.8, 0],
  ['helicopter', 'helicopter', 'Helicopter', '直升机', 'Effects', -46.6, 1],
  ['applause', 'applause', 'Applause', '掌声', 'Effects', -36, 1],
  ['gunshot', 'gunshot', 'Gunshot', '枪声', 'Effects', -26.2, 0],
];

const GROUPS = ['Keys', 'Voices', 'Strings', 'Guitars', 'Winds', 'Brass', 'East Asian', 'World', 'Mallets', 'Synth', 'Effects'];

/** Key and commonly used instruments shown in dropdown pickers (all 128 GM entries stay in INSTRUMENTS for playback). */
export const COMMON_INSTRUMENTS = new Set([
  'grand-piano', 'epiano', 'harpsichord', 'organ', 'accordion',
  'choir', 'oohs',
  'violin', 'viola', 'cello', 'contrabass', 'harp', 'strings',
  'guitar', 'steel-guitar', 'electric-guitar', 'bass', 'electric-bass',
  'flute', 'clarinet', 'oboe', 'bassoon', 'sax', 'harmonica',
  'trumpet', 'trombone', 'horn', 'tuba',
  'koto', 'shakuhachi', 'dulcimer',
  'fiddle', 'kalimba',
  'musicbox', 'celesta', 'vibraphone', 'marimba',
  'pad', 'synth-strings',
  'drum-kit', 'electronic-drums',
]);

/** Id to [English name, name of its sound file, group], in the order in which people choose from them. */
export const INSTRUMENTS = {};
export const TIMBRE_ZH = { 'drum-kit': '原声鼓组', 'electronic-drums': '电子鼓组' };
export const LEVEL_DB = {};
export const GM_NUMBERS = {};
export const SUSTAINED = new Set();
for (const group of GROUPS) {
  GENERAL_MIDI.forEach(([id, file, en, zh, itsGroup, level, sustained], program) => {
    if (itsGroup !== group) return;
    INSTRUMENTS[id] = [en, id === 'grand-piano' ? '' : file, group];
    TIMBRE_ZH[id] = zh;
    LEVEL_DB[id] = level;
    GM_NUMBERS[id] = program;
    if (sustained) SUSTAINED.add(id);
  });
}
INSTRUMENTS['drum-kit'] = ['Acoustic Drum Kit', '', 'Percussion'];
INSTRUMENTS['electronic-drums'] = ['Electronic Drum Kit', '', 'Percussion'];

// Words in the name of a part, for files that do not say which instrument it is. The first match counts,
// so "bass clarinet" comes before "bass", and "手风琴" before "风琴".
const NAMED = [
  [/electric piano|rhodes|wurlitzer|电钢琴/, 'epiano'],
  [/harpsichord|cembalo|clavecin|羽管键琴|大键琴|古钢琴/, 'harpsichord'],
  [/clavinet/, 'clavinet'],
  [/piano|钢琴|grand|pianoforte/, 'grand-piano'],
  [/celest|钢片琴/, 'celesta'],
  [/glockenspiel|钟琴/, 'glockenspiel'],
  [/music box|八音盒/, 'musicbox'],
  [/vibraphone|颤音琴/, 'vibraphone'],
  [/marimba|马林巴/, 'marimba'],
  [/xylophone|木琴/, 'xylophone'],
  [/tubular|chimes|管钟/, 'tubular-bells'],
  [/dulcimer|yangqin|扬琴/, 'dulcimer'],
  [/bandoneon|班多/, 'bandoneon'],
  [/accordion|手风琴/, 'accordion'],
  [/harmonica|口琴/, 'harmonica'],
  [/harmonium|reed organ|\bsheng\b|笙/, 'reed-organ'],
  [/organ|风琴/, 'organ'],
  [/sitar|西塔/, 'sitar'],
  [/banjo|班卓/, 'banjo'],
  [/shamisen|三味线|pipa|琵琶|\bruan\b|阮|liuqin|柳琴/, 'shamisen'],
  [/koto|zither|guzheng|guqin|古筝|古琴|^筝/, 'koto'],
  [/erhu|zhonghu|gaohu|huqin|二胡|中胡|高胡|京胡|板胡|fiddle/, 'fiddle'],
  [/suona|shehnai|shanai|唢呐/, 'shanai'],
  [/kalimba|拇指琴|卡林巴/, 'kalimba'],
  [/bagpipe|风笛/, 'bagpipe'],
  [/steel ?(drum|pan)|钢鼓/, 'steel-drums'],
  [/timpani|kettle ?drum|定音鼓/, 'timpani'],
  [/bassoon|fagott?|巴松|大管/, 'bassoon'],
  [/bass[ -]?(guitar|gtr)|guitar[ -]?bass|(electric|e-|slap|finger|synth|fretless)[. -]*bass|贝斯/, 'electric-bass'],
  [/distort|overdrive|失真|过载/, 'distortion-guitar'],
  [/electric (guitar|gtr)|guitar\.electric|e-?gitarre|电吉他/, 'electric-guitar'],
  [/(steel|acoustic|folk).*(guitar|gtr)|guitar\.steel|mandolin|\blute|民谣吉他|木吉他|曼陀林/, 'steel-guitar'],
  [/guitar|gitarre|\bgtr|ukulele|吉他|尤克里里/, 'guitar'],
  [/contrabass$|contrabass[ .]?\d|double[ -]?bass|string bass|kontrabass|低音大?提琴|倍大提琴/, 'contrabass'],
  [/pizz|拨弦/, 'pizzicato'],
  [/viola|bratsche|中提琴/, 'viola'],
  [/cello|\bvlc|\bvc\b|大提琴/, 'cello'],
  [/violin|violon|\bvln|\bvl\b|提琴/, 'violin'],
  [/english horn|cor anglais|英国管/, 'english-horn'],
  [/oboe|hautbois|双簧管/, 'oboe'],
  [/clarinet|klarinette|单簧管|黑管/, 'clarinet'],
  [/soprano sax|高音萨克斯/, 'soprano-sax'],
  [/tenor sax|次中音萨克斯/, 'tenor-sax'],
  [/bari\w*[. ]*sax|bass sax|上?低音萨克斯/, 'baritone-sax'],
  [/\bsax|saxophone|萨克斯/, 'sax'],
  [/trombone|posaune|长号/, 'trombone'],
  [/tuba|sousaphone|euphonium|大号|上低音号/, 'tuba'],
  [/trumpet|trompete|cornet|flugelhorn|小号|短号/, 'trumpet'],
  [/\bhorns?\b|圆号|法国号/, 'horn'],
  [/brass|铜管/, 'brass'],
  [/pan ?(flute|pipe)|排箫/, 'pan-flute'],
  [/shakuhachi|\bxiao\b|尺八|箫/, 'shakuhachi'],
  [/recorder|竖笛/, 'recorder'],
  [/piccolo|短笛/, 'piccolo'],
  [/flute|flöte|flauto|dizi|笛/, 'flute'],
  [/\bharpe?s?\b|竖琴/, 'harp'],
  [/strings?\b|弦乐/, 'strings'],
  [/soprano|alto|mezzo|tenor|bass|baritone|vo(ice|cal)|choir|chorus|\b(wo)?men\b|女高|女中|女低|男高|男中|男低|[男女童]声|声部|人声|合唱|^[satb] ?\d?$/, 'choir'],
];

const instrumentIn = (text) => NAMED.find(([words]) => words.test(String(text || '').toLowerCase()))?.[1];

/**
 * The instrument that a part is played with, from what its file says: `program` (General MIDI, from 0) or, without
 * one, its `name` or `sound` (a MusicXML or MuseScore id such as "strings.violin"). Many files leave every part on
 * program 0, the piano, so there a name that says something else counts for more.
 */
export function instrumentFor({ program = null, name = '', sound = '', percussion = false } = {}) {
  if (percussion) return 'drum-kit';
  if (program > 0) return GENERAL_MIDI[program]?.[0] || 'strings';
  return instrumentIn(name) || instrumentIn(sound) || (program === 0 ? 'grand-piano' : 'strings');
}

/** All names of an instrument: its id, and what the page calls it in English and Chinese. */
export const instrumentNames = (id) => (INSTRUMENTS[id] && !DRUM_TIMBRES[id] ? [id, INSTRUMENTS[id][0], ...TIMBRE_ZH[id].split(' / ')] : []);
