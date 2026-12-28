import { createPlayer } from './player.js';
import { INSTRUMENTS } from './instruments.js';
import { DRUM_TIMBRES } from './drums.js';
import { listProfiles } from './profiles.js';
import { ScoreRenderer } from './notation.js';
import { createMcpClient, sanitizeRoom } from './mcp-client.js';
import { createRoomApi } from './room-api.js';
import { createKaraoke } from './karaoke.js';
import { fitLyrics, followWord, whoLabel, writeLine, writeRows, writeText } from './lyric-view.js';
import { openHelp } from './help.js';
import { drawQr } from './qr.js';
import { openLinks } from './links.js';
import { SCORE_ACCEPT } from './formats.js';
import { PALETTE, partColors } from './part-colors.js';
import { MAX_NAME, isCustomized, shownParts } from './parts.js';
import { PLAYS } from './backing.js';
import { t, formatKeyDisplay, profileDisplayName, timbreDisplayName, timbreGroupName, trackDisplayName, scorePartName, copyName, playerErrorText } from './i18n.js';

const isBlackKey = (n) => [1, 3, 6, 8, 10].includes(n % 12);
const prefersReducedMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ROOM_WAIT_MS = 6000; // How long loaded files wait for the page to connect to its room

const $ = (id) => document.getElementById(id);
/** Sets a text only when it changes, because the browser lays the page out again each time. */
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

const player = createPlayer();
const mcp = createMcpClient(window.PlayerAPI);
window.McpClient = mcp;
if (mcp.isPractice) {
  player.scoreOnly = true;
  player.view = 'score';
  document.querySelector('.view-toggle').hidden = true;
}
const api = createRoomApi(window.PlayerAPI, mcp, (err) => showToast(playerErrorText(err, currentLang())));
let karaoke = null;

let scoreRenderer = null;
let currentScore = null;
let shown = null; // The state that the page was last drawn from
let colors = []; // The parts' colours, in that state
let lastLyrics = ''; // What the stage was last drawn with
let lyricSpans = [];
let toastTimer = null;
let kbKeys = new Map();
let kbRangeSig = '';
let lastTrackSig = '';
let lastMidiSig = '';
let lastAppliedLang = '';
let sinkInitDone = false;

function currentLang(st) {
  const s = st || api.state();
  if (s && (s.lang === 'zh' || s.lang === 'en')) return s.lang;
  return document.body.dataset.lang === 'zh' ? 'zh' : 'en';
}

/* ===== Helpers ===== */
const inKaraoke = () => document.body.dataset.view === 'karaoke';
const partName = (track, lang) => trackDisplayName(track, lang, inKaraoke());

const shorten = (name) => (name.length > 8 ? name.slice(0, 7) + '…' : name);

function shortPartLabel(track, lang) {
  if (track.label) return shorten(track.label);
  if (track.copyNo) return copyName(track, shortPartLabel({ ...track, copyNo: 0 }, lang), lang);
  const role = (track.role || '').toLowerCase();
  if (role === 'piano' && inKaraoke()) return t('partInstrument', lang);
  if (role === 'soprano') return t('partSoprano', lang);
  if (role === 'alto') return t('partAlto', lang);
  if (role === 'tenor') return t('partTenor', lang);
  if (role === 'bass') return t('partBass', lang);
  if (role === 'piano') return t('partPiano', lang);
  const nm = (scorePartName(track, lang) || '').trim();
  if (/soprano|女高/i.test(nm)) return t('partSoprano', lang);
  if (/alto|女低/i.test(nm)) return t('partAlto', lang);
  if (/tenor|男高/i.test(nm)) return t('partTenor', lang);
  if (/bass|男低/i.test(nm)) return t('partBass', lang);
  if (/piano|钢琴/i.test(nm)) return t('partPiano', lang);
  return shorten(nm) || `P${track.index + 1}`;
}

function getActiveTrackIndices(tracks) {
  // A copy is on the same staff as the part that it was made from.
  return [...new Set(shownParts(tracks).filter(tr => !tr.mute).map(tr => tr.copyOf ?? tr.index))];
}

/** `percussion`: true lists only the drum kits, false leaves them out, undefined lists everything. */
function fillTimbreSelect(sel, lang, percussion) {
  sel.innerHTML = '';
  const groups = {};
  for (const [id, info] of Object.entries(INSTRUMENTS || {})) {
    const enLabel = Array.isArray(info) ? info[0] : (info.label || id);
    const grp = Array.isArray(info) ? (info[2] || 'Other') : (info.group || 'Other');
    if (percussion != null && percussion !== (grp === 'Percussion')) continue;
    if (!groups[grp]) {
      groups[grp] = document.createElement('optgroup');
      groups[grp].label = timbreGroupName(grp, lang);
      sel.appendChild(groups[grp]);
    }
    groups[grp].appendChild(new Option(timbreDisplayName(id, enLabel, lang), id));
  }
}

function showToast(text) {
  if (!text) return;
  const el = $('agent-toast');
  $('agent-toast-text').textContent = text;
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
}

async function copyText(text, btn) {
  await navigator.clipboard.writeText(text);
  const lang = currentLang();
  const prevKey = btn.dataset.i18n;
  btn.textContent = t('copied', lang);
  setTimeout(() => {
    btn.textContent = prevKey ? t(prevKey, currentLang()) : text;
  }, 1600);
}

function formatOutputStatus(st, lang) {
  const mode = st.output || 'auto';
  const devName = st.midiDevice && typeof st.midiDevice === 'object' ? st.midiDevice.name : '';
  if (mode === 'audio') {
    return t(st.smplrLoaded ? 'outStatusAudioReady' : 'outStatusAudioPending', lang);
  }
  if (mode === 'midi') {
    return devName ? t('outStatusMidiConnected', lang, { name: devName }) : t('outStatusMidiNone', lang);
  }
  return devName ? t('outStatusAutoMidi', lang, { name: devName }) : t('outStatusAutoFallback', lang);
}

/* ===== Karaoke Animated Stage Canvas ===== */
const karaokeBg = (() => {
  let rafId = 0;
  let running = false;
  let width = 0;
  let height = 0;
  let energy = 0.15;
  let targetEnergy = 0.15;
  let particles = [];
  let pulses = [];
  let lastPitchCount = 0;
  let lastFrame = 0;
  const small = window.matchMedia('(max-width: 820px)'); // Phones get a coarser picture, half as often

  const PALETTE = [
    [226, 188, 99],  // warm stage gold
    [139, 92, 246],  // concert violet
    [96, 165, 250],  // sapphire mist
    [244, 114, 182], // subtle rose highlight
  ];

  // One glowing dot for each colour, drawn once and then copied at any size and strength.
  let dots = null;
  const makeDots = () => PALETTE.map(([r, g, b]) => {
    const dot = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
    const ctx = dot.getContext('2d');
    const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
    glow.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.35)`);
    glow.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 64, 64);
    return dot;
  });

  function seedParticles() {
    dots = makeDots();
    particles = Array.from({ length: 56 }, (_, i) => {
      return {
        x: Math.random(),
        y: Math.random(),
        r: 1.2 + Math.random() * 3.2,
        vy: 0.008 + Math.random() * 0.022,
        vx: (Math.random() - 0.5) * 0.009,
        phase: Math.random() * Math.PI * 2,
        speed: 0.6 + Math.random() * 1.4,
        dot: dots[i % dots.length],
      };
    });
  }

  function resize() {
    const canvas = $('karaoke-canvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = small.matches ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function pulseFromNotes(count, isPlaying) {
    targetEnergy = isPlaying ? Math.min(1, 0.35 + count * 0.14) : 0.14;
    if (isPlaying && count > lastPitchCount && pulses.length < 6) {
      const col = PALETTE[Math.floor(Math.random() * PALETTE.length)];
      pulses.push({
        x: width * (0.25 + Math.random() * 0.5),
        y: height * (0.35 + Math.random() * 0.35),
        r: 24,
        maxR: Math.max(width, height) * 0.36,
        alpha: 0.24,
        col,
      });
    }
    lastPitchCount = count;
  }

  /** `step` is how many 60ths of a second the picture moves on. */
  function drawFrame(nowMs, step = 1) {
    const canvas = $('karaoke-canvas');
    if (!canvas) return;
    if (!width || !height) resize();
    const ctx = canvas.getContext('2d');
    if (!ctx || !width || !height) return;

    const sec = nowMs * 0.001;
    energy += (targetEnergy - energy) * 0.06 * step;

    ctx.clearRect(0, 0, width, height);

    // 1. Flowing aurora light ribbons across the stage
    const waves = [
      { yFrac: 0.34, amp: 34, freq: 0.0032, speed: 0.48, rgb: '99, 102, 241', alpha: 0.16 + energy * 0.08 },
      { yFrac: 0.52, amp: 44, freq: 0.0025, speed: -0.38, rgb: '168, 85, 247', alpha: 0.15 + energy * 0.09 },
      { yFrac: 0.68, amp: 30, freq: 0.0038, speed: 0.56, rgb: '226, 188, 99', alpha: 0.14 + energy * 0.1 },
    ];

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let w = 0; w < waves.length; w++) {
      const cfg = waves[w];
      const baseY = height * cfg.yFrac;
      const amp = cfg.amp * (0.85 + energy * 0.55);
      const grad = ctx.createLinearGradient(0, baseY - amp * 2, 0, baseY + amp * 2.4);
      grad.addColorStop(0, `rgba(${cfg.rgb}, 0)`);
      grad.addColorStop(0.45, `rgba(${cfg.rgb}, ${cfg.alpha.toFixed(3)})`);
      grad.addColorStop(1, `rgba(${cfg.rgb}, 0)`);

      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width + 32; x += 28) {
        const y = baseY
          + Math.sin(x * cfg.freq + sec * cfg.speed + w * 1.4) * amp
          + Math.cos(x * cfg.freq * 0.55 - sec * cfg.speed * 0.7) * (amp * 0.45);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // 2. Subtle expanding harmonic light rings when notes strike
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      p.r += (2.6 + energy * 2.2) * step;
      p.alpha *= 0.965 ** step;
      if (p.alpha < 0.008 || p.r > p.maxR) {
        pulses.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${p.col[0]}, ${p.col[1]}, ${p.col[2]}, ${p.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // 3. Floating luminous bokeh & stardust particles
    const dt = 0.016 * step;
    for (const p of particles) {
      p.y -= p.vy * (0.7 + energy * 0.9) * dt;
      p.x += (p.vx + Math.sin(sec * 0.5 + p.phase) * 0.004) * dt;
      if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
      if (p.x < -0.05) p.x = 1.05;
      if (p.x > 1.05) p.x = -0.05;

      const px = p.x * width;
      const py = p.y * height;
      const twinkle = 0.45 + 0.55 * Math.sin(sec * p.speed + p.phase);
      const radius = p.r * (0.9 + energy * 0.45);
      const alpha = (0.18 + twinkle * 0.42) * (0.75 + energy * 0.4);

      const reach = radius * 4.2;
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.drawImage(p.dot, px - reach, py - reach, reach * 2, reach * 2);
    }
    ctx.restore();
  }

  function loop(nowMs) {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (small.matches && nowMs - lastFrame < 30) return;
    lastFrame = nowMs;
    drawFrame(nowMs, small.matches ? 2 : 1);
  }

  function setActive(active) {
    if (!particles.length) seedParticles();
    if (active) {
      resize();
      if (prefersReducedMotion()) {
        running = false;
        drawFrame(performance.now());
        return;
      }
      if (!running) {
        running = true;
        rafId = requestAnimationFrame(loop);
      }
    } else if (running) {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  return { setActive, resize, pulseFromNotes };
})();

/* ===== Static DOM Localization ===== */
function applyLanguageChrome(lang) {
  if (lang === lastAppliedLang) return;
  lastAppliedLang = lang;
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.body.dataset.lang = lang;
  document.title = t('pageTitle', lang);

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n, lang);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder, lang);
  });

  document.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle, lang); });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria, lang));
  });

  $('help-btn').title = t('help', lang);
  $('help-btn').setAttribute('aria-label', t('help', lang));
  $('empty-demo-label').textContent = t(lang === 'zh' ? 'emptyDemoZh' : 'emptyDemoEn', lang);
  $('mcp-pill').title = t('mcpTitle', lang);
  $('lang-toggle').title = t('langToggleTitle', lang);
  $('profile-select').setAttribute('aria-label', t('profileSelectAria', lang));
  $('loop-badge-clear').title = t('clearLoopTitle', lang);
  $('stop').title = t('stopTitle', lang);
  $('drawer-close').setAttribute('aria-label', t('drawerCloseAria', lang));

  document.querySelectorAll('[data-lang-opt]').forEach((el) => {
    el.classList.toggle('is-active', el.dataset.langOpt === lang);
  });
  document.querySelectorAll('[data-display-lang]').forEach((btn) => {
    const active = btn.dataset.displayLang === lang;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  // Force dynamic lists to rebuild with localized labels
  lastTrackSig = '';
  lastMidiSig = '';
  $('part-pills').dataset.sig = '';
  $('karaoke-viz').dataset.sig = '';
  renderMcpUi();
  renderMcpLog();
  if (karaoke) karaoke.render();
}

/* ===== ScoreRenderer Setup ===== */
function initScoreRenderer() {
  scoreRenderer = new ScoreRenderer($('score-container'), {
    onMeasureClick: (measureNum) => {
      const st = api.state();
      api.applyCommand({
        action: st.playing ? 'play' : 'status',
        measure: measureNum
      }, 'ui');
    }
  });
}

/** The staves that the parts are read from: one for a part and its copies, called after the first that is on. */
function scoreParts(tracks) {
  const staves = new Map();
  const allColors = partColors(tracks);
  for (const tr of shownParts(tracks)) {
    const index = tr.copyOf ?? tr.index;
    const found = staves.get(index);
    if (found && (!found.mute || tr.mute)) continue;
    staves.set(index, { index, mute: tr.mute, label: tr.label, copyNo: tr.copyNo, color: allColors[tr.index] });
  }
  return [...staves.values()].map(({ mute, ...part }) => part);
}

function syncScoreOptions(st) {
  if (!scoreRenderer || !currentScore) return;
  const activeIndices = getActiveTrackIndices(st.tracks);
  scoreRenderer.setOptions({
    mode: 'staff',
    trackFilter: 'active',
    activeTrackIndices: activeIndices,
    parts: isCustomized(st.tracks) ? scoreParts(st.tracks) : null,
    showLyrics: true,
    lang: currentLang(st)
  });
}

/* ===== Persistent Live Piano Keyboard ===== */
function buildKeyboard() {
  const el = $('kb');
  if (!el || !el.clientWidth) return;

  let lo = 21;
  let hi = 108;
  if (el.clientWidth < 570) {
    lo = 48;
    hi = 84;
    if (currentScore && currentScore.tracks && currentScore.tracks.length) {
      let minP = 127;
      let maxP = 0;
      for (const tr of currentScore.tracks) {
        for (const n of tr.notes || []) {
          const p = n.pitch ?? n.n;
          if (p < minP) minP = p;
          if (p > maxP) maxP = p;
        }
      }
      if (maxP > minP) {
        lo = Math.max(21, minP - (minP % 12));
        hi = Math.min(108, maxP - (maxP % 12) + 11);
      }
    }
  }
  if (isBlackKey(lo)) lo--;
  if (isBlackKey(hi)) hi++;

  let whites = 0;
  for (let n = lo; n <= hi; n++) if (!isBlackKey(n)) whites++;
  const w = 100 / whites;
  const showC = (el.clientWidth / whites) >= 14;
  const sig = `${lo}-${hi}-${showC}`;
  if (sig === kbRangeSig) return;
  kbRangeSig = sig;

  el.innerHTML = '';
  kbKeys.clear();
  let x = 0;
  for (let n = lo; n <= hi; n++) {
    const black = isBlackKey(n);
    const k = document.createElement('div');
    k.className = 'key ' + (black ? 'b' : 'w');
    k.style.left = (black ? x * w - w * 0.3 : x * w) + '%';
    k.style.width = (black ? w * 0.6 : w) + '%';
    if (!black) {
      x++;
      if (showC && n % 12 === 0) {
        const lbl = document.createElement('span');
        lbl.textContent = 'C' + (n / 12 - 1);
        k.appendChild(lbl);
      }
    }
    el.appendChild(k);
    kbKeys.set(n, k);
  }
}

function updateKeyboardLegend(tracks, lang) {
  const bar = $('kb-bar');
  const legend = $('kb-legend');
  if (!legend || !bar) return;
  const list = shownParts(tracks);
  bar.hidden = list.length === 0;
  legend.innerHTML = '';
  const colors = partColors(tracks);
  list.forEach((tr) => {
    const span = document.createElement('span');
    const dot = document.createElement('i');
    dot.style.background = colors[tr.index];
    span.append(dot, partName(tr, lang));
    legend.appendChild(span);
  });
}

function getSoundingNoteEntries(activePitches) {
  if (player && Array.isArray(player.activeNotes) && player.activeNotes.length) {
    const lagMs = player.audio ? player.audio.getLatencySec() * 1000 : 0;
    const nowMs = performance.now() - lagMs;
    const entries = [];
    for (const a of player.activeNotes) {
      if (a.onMs <= nowMs && a.offMs > nowMs) {
        entries.push({ pitch: a.pitch, trackIdx: a.trackIdx ?? 0, color: colors[a.trackIdx ?? 0] });
      }
    }
    if (entries.length) return entries;
  }
  return (activePitches || []).map((item) => {
    const pitch = typeof item === 'number' ? item : item.pitch;
    const trackIdx = typeof item === 'number' ? 0 : (item.trackIndex ?? item.track ?? 0);
    return { pitch, trackIdx, color: colors[trackIdx] };
  }).filter((e) => e.pitch != null);
}

function updateKeyboardNotes(sounding) {
  const lit = new Map();
  for (const item of sounding) {
    if (!lit.has(item.pitch)) lit.set(item.pitch, []);
    if (!lit.get(item.pitch).includes(item.color)) lit.get(item.pitch).push(item.color);
  }

  for (const [pitch, keyEl] of kbKeys.entries()) {
    const colors = lit.get(pitch);
    if (!colors || !colors.length) {
      if (keyEl.classList.contains('on')) {
        keyEl.classList.remove('on');
        keyEl.style.backgroundColor = '';
        keyEl.style.backgroundImage = '';
      }
    } else {
      keyEl.classList.add('on');
      keyEl.style.backgroundColor = colors[0];
      keyEl.style.backgroundImage = colors.length > 1
        ? `linear-gradient(90deg, ${colors.map((c, idx) => `${c} ${idx * 100 / colors.length}% ${(idx + 1) * 100 / colors.length}%`).join(', ')})`
        : '';
    }
  }
}

/* ===== Synced Karaoke & Score Lyrics ===== */
const fitStage = () => fitLyrics($('karaoke-lyrics'), $('ly-cur'));

/** The part on the page that sings the words of a part in the file: that part, or a copy if it was removed. */
const singerTrack = (tracks, i) => tracks.find((tr) => tr.index === i && !tr.removed) || tracks.find((tr) => tr.copyOf === i && !tr.removed) || tracks[i];

/** Who sings a line, in the names that the parts have on the page. */
function lyricSinger(line, tracks, lang) {
  const word = { everyone: 'partEveryone', female: 'partFemale', male: 'partMale' }[line.group];
  if (word) return t(word, lang);
  return line.parts.map((i) => singerTrack(tracks, i)).filter(Boolean).map((tr) => shortPartLabel(tr, lang)).join(lang === 'zh' ? '、' : ', ');
}

/** The colour of the part, or gold for parts that have no name together. */
const singerColor = (line) => ((line.parts.length === 1 || /male/.test(line.group)) && colors[singerTrack(shown?.tracks || [], line.parts[0])?.index]) || 'var(--gold)';

function renderKaraokeLyrics(tick, st) {
  const lang = currentLang(st);
  const at = !api.isRemote() && currentScore ? api.lyricsAt(tick) : { cur: [] };
  const prevEl = $('ly-prev');
  const curEl = $('ly-cur');
  const nextEl = $('ly-next');
  const cueEl = $('ly-cue');
  const scoreCur = $('score-lyric-cur');
  const scoreNext = $('score-lyric-next');
  const who = (l) => lyricSinger(l, st.tracks || [], lang);
  const named = (list) => list.map((l) => (list.length > 1 ? `${who(l)}: ${l.text}` : l.text)).join('  /  ');

  if (!at.cur.length) {
    const rows = st.currentLyricLines || []; // Of the device that plays
    if (rows.length > 1) {
      const sig = `remote|${named(rows)}`;
      const changed = lastLyrics !== sig;
      if (changed) {
        lastLyrics = sig;
        delete curEl.dataset.text;
        writeRows(curEl, rows.map((l) => ({ syllables: l.syllables, who: who(l), color: singerColor(l) })));
      }
      if ([changed, writeText(prevEl, ''), writeText(nextEl, st.nextLyric || '')].includes(true)) fitStage();
    } else {
      if (lastLyrics) delete curEl.dataset.text;
      lastLyrics = '';
      curEl.classList.remove('is-shared');
      const changed = [
        writeText(prevEl, ''),
        writeText(curEl, st.currentLyric || (st.loaded ? t('instrumentalCur', lang, { cur: st.measure || 1, total: st.totalMeasures || 1 }) : '')),
        writeText(nextEl, st.nextLyric || (st.loaded ? t('instrumentalNext', lang) : '')),
      ];
      if (changed.includes(true)) fitStage();
    }
    lyricSpans = [];
    setText(cueEl, '');
    setText(scoreCur, rows.length > 1 ? named(rows) : st.currentLyric || '');
    setText(scoreNext, st.nextLyric || '');
    return;
  }

  const tpb = currentScore.tpb || 480;
  const { prev, cur, next } = at;

  // The countdown takes room on a small stage. When it goes, the lines keep their size: they are being sung.
  const beatsLeft = (Math.min(...cur.map((l) => l.startTick)) - tick) / tpb;
  const waiting = st.playing && beatsLeft > 0.15;
  const cueCame = waiting && !cueEl.textContent;
  setText(cueEl, !waiting ? '' : beatsLeft > 4 ? '♪' : '●'.repeat(Math.min(4, Math.ceil(beatsLeft))));

  const sig = [prev, ...cur, next].map((l) => (l ? `${l.index} ${l.text}` : '')).join('|') + (cur.length > 1 ? named(cur) + cur.map(singerColor) : '');
  const newLine = sig !== lastLyrics;
  if (newLine) {
    lastLyrics = sig;
    for (const el of [prevEl, curEl, nextEl]) delete el.dataset.text;
    writeLine(prevEl, prev ? prev.syllables : []);
    lyricSpans = writeRows(curEl, cur.map((l) => ({ syllables: l.syllables, who: who(l), color: singerColor(l) })));
    writeLine(nextEl, next ? next.syllables : []);
    if (next && cur.length > 1) nextEl.prepend(whoLabel(who(next), singerColor(next)));
    curEl.scrollTop = 0;
    scoreCur.textContent = named(cur);
    scoreNext.textContent = next ? next.text : '';
  }
  if (newLine || cueCame) fitStage();

  for (const s of lyricSpans) {
    const pct = Math.round(Math.max(0, Math.min(1, (tick - s.start) / (s.end - s.start))) * 100);
    if (s.pct === pct) continue;
    s.pct = pct;
    s.el.style.setProperty('--p', pct + '%');
    if (pct > 0 && pct < 100) followWord(curEl, s.el);
  }
}

/** Changes when the names, colours or order of the parts do. */
const looks = (list) => list.map((tr) => `${tr.index}:${tr.name}:${tr.color}`).join('|');

/** `sounding` lists the notes heard now; without it, the state says which parts were active. */
function renderKaraokeViz(tracks, sounding, lang) {
  const viz = $('karaoke-viz');
  if (!viz) return;
  const soundingTracks = sounding && new Set(sounding.map((e) => e.trackIdx));
  const list = shownParts(tracks);
  const sig = lang + looks(list);
  if (viz.dataset.sig !== sig) {
    viz.dataset.sig = sig;
    viz.innerHTML = '';
    const colors = partColors(tracks);
    list.forEach((tr) => {
      const chip = document.createElement('span');
      chip.className = 'viz-chip';
      chip.dataset.trackIndex = String(tr.index);
      const dot = document.createElement('i');
      dot.style.background = colors[tr.index];
      chip.append(dot, shortPartLabel(tr, lang));
      viz.appendChild(chip);
    });
  }
  list.forEach((tr, i) => {
    const chip = viz.children[i];
    if (!chip) return;
    chip.classList.toggle('is-muted', !!tr.mute);
    chip.classList.toggle('is-sounding', !tr.mute && (soundingTracks ? soundingTracks.has(tr.index) : !!tr.active));
  });
}

/* ===== Part Pills & Track Rows ===== */
function renderPartPills(tracks, lang) {
  const wrap = $('part-pills');
  const list = shownParts(tracks);
  const sig = lang + document.body.dataset.view + '|' + looks(list);
  if (sig !== wrap.dataset.sig) {
    wrap.dataset.sig = sig;
    wrap.innerHTML = '';
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'part-pill';
    allBtn.dataset.part = 'all';
    allBtn.textContent = t('partAll', lang);
    allBtn.title = t('partAllTitle', lang);
    allBtn.onclick = () => {
      const cur = shownParts(api.state().tracks);
      if (cur.length && cur.every(tr => !tr.mute)) cur.forEach((tr) => api.setMute(tr.index, true));
      else api.applyCommand({ action: 'status', part: 'all' }, 'ui');
    };
    wrap.appendChild(allBtn);
    const colors = partColors(tracks);

    list.forEach((tr) => {
      const i = tr.index;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'part-pill';
      btn.dataset.part = tr.role && tr.role !== 'other' && !tr.copyNo ? tr.role : String(i + 1);
      btn.dataset.trackIndex = String(i);
      btn.title = t('partToggleTitle', lang, { name: partName(tr, lang) });
      const dot = document.createElement('span');
      dot.className = 'p-dot';
      dot.style.background = colors[i];
      btn.append(dot, shortPartLabel(tr, lang));
      btn.onclick = () => {
        const cur = api.state().tracks || [];
        if (cur[i]) api.setMute(i, !cur[i].mute);
      };
      wrap.appendChild(btn);
    });
  }

  const allUnmuted = list.length > 0 && list.every(tr => !tr.mute);

  for (const btn of wrap.querySelectorAll('.part-pill')) {
    const active = btn.dataset.part === 'all'
      ? (allUnmuted || !list.length)
      : !tracks[Number(btn.dataset.trackIndex)]?.mute;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

/**
 * One line of the Tracks list. `onSolo` is left out for what is not a part of the song. With `onEdit`, the name
 * opens and closes what can be changed about the part.
 */
function createTrackRow({ testid, percussion, lang, onVolume, onMute, onSolo, onTimbre, onEdit }) {
  const make = (tag, className, id) => {
    const node = document.createElement(tag);
    node.className = className;
    if (id) node.dataset.testid = id;
    return node;
  };
  const row = make('div', 'track-row', testid);
  const dot = make('span', 'track-dot');
  const label = make(onEdit ? 'button' : 'span', 'track-name', onEdit && 'track-edit');
  label.append(make('span', 'track-title'));
  if (onEdit) {
    label.type = 'button';
    label.title = t('partEdit', lang);
    label.setAttribute('aria-expanded', 'false');
    label.onclick = onEdit;
  }

  const timbre = make('select', 'input', 'track-timbre');
  timbre.dataset.control = 'instrument1';
  fillTimbreSelect(timbre, lang, percussion);
  timbre.onchange = () => onTimbre(timbre.value);

  const toggle = (key, letter, onClick) => {
    const btn = make('button', `strip-btn is-${key}`, `track-${key}`);
    btn.type = 'button';
    btn.textContent = letter;
    btn.title = t(key, lang);
    btn.dataset.control = key;
    btn.onclick = () => onClick(btn.getAttribute('aria-pressed') !== 'true');
    return btn;
  };
  const mute = toggle('mute', 'M', onMute);
  const solo = onSolo ? toggle('solo', 'S', onSolo) : make('span', '');

  const level = make('div', 'track-level');
  const vol = make('input', '', 'track-volume');
  vol.type = 'range';
  vol.min = '0';
  vol.max = '100';
  vol.dataset.control = 'mixVolume';
  const value = make('span', 'track-vv');
  const badge = make('span', 'track-badge');
  vol.oninput = () => { value.textContent = `${vol.value}%`; onVolume(Number(vol.value), false); };
  vol.onchange = () => onVolume(Number(vol.value), true);
  level.append(vol, badge, value);

  row.append(dot, label, timbre, mute, solo, level);
  return row;
}

function updateTrackRow(row, { name, color, pct, muted, soloed = false, timbre, loadState = '' }, lang) {
  const find = (id) => row.querySelector(`[data-testid="track-${id}"]`);
  setText(row.querySelector('.track-title'), name);
  row.querySelector('.track-dot').style.background = color;
  row.querySelectorAll('[data-control]').forEach((node) => node.setAttribute('aria-label', `${t(node.dataset.control, lang)}: ${name}`));
  const vol = find('volume');
  if (document.activeElement !== vol) vol.value = String(pct);
  row.querySelector('.track-vv').textContent = `${vol.value}%`;
  find('mute').setAttribute('aria-pressed', String(muted));
  find('solo')?.setAttribute('aria-pressed', String(soloed));
  if (timbre && find('timbre').value !== timbre) find('timbre').value = timbre;
  row.classList.toggle('muted', muted);
  // Only what needs attention is shown: a sound that is ready says nothing.
  const badge = row.querySelector('.track-badge');
  const note = { loading: 'loadLoading', failed: 'loadSynth', 'no-channel': 'mixNoChannel' }[loadState];
  badge.dataset.state = loadState;
  badge.textContent = note ? t(note, lang) : '';
}

/** Karaoke's generated drums are not a part of the score, but belong in the same list. */
function renderDrumRow(container, k, lang) {
  const on = document.body.dataset.view === 'karaoke' && !!k && !k.songHasDrums;
  let row = $('drum-row');
  if (!on) { row?.remove(); return; }
  if (!row) {
    row = createTrackRow({
      testid: 'drum-row', percussion: true, lang,
      onVolume: (pct, last) => { if (last) api.setKaraoke({ drumVol: pct / 100 }); },
      onMute: (muted) => api.setKaraoke({ drum: !muted }),
      onTimbre: (id) => api.setKaraoke({ drumKit: DRUM_TIMBRES[id] }),
    });
    row.id = 'drum-row';
    container.append(row);
  }
  updateTrackRow(row, {
    name: t('drumsGenerated', lang),
    color: 'var(--gold)',
    pct: Math.round(k.drumVol * 100),
    muted: !k.drum,
    timbre: Object.keys(DRUM_TIMBRES).find((id) => DRUM_TIMBRES[id] === k.drumKit),
  }, lang);
}

let editedPart = ''; // The part whose settings are open: 'part1', or 'added1' for an instrument that plays along

function button(label, testid, onClick, control) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-outline btn-sm';
  btn.textContent = label;
  btn.dataset.testid = testid;
  if (control) btn.dataset.control = control;
  btn.onclick = onClick;
  return btn;
}

/** What can be changed about a part of the song, under its line. */
function createPartEditor(id, lang) {
  const change = (what) => api.setParts({ change: [{ part: id, ...what }] });
  const now = () => shownParts(api.state().tracks);
  const place = () => now().findIndex((tr) => `part${tr.index + 1}` === id) + 1;
  const editor = document.createElement('div');
  editor.className = 'track-editor';
  editor.dataset.testid = 'track-editor';

  const name = document.createElement('input');
  name.className = 'input';
  name.maxLength = MAX_NAME;
  name.dataset.testid = 'part-name';
  name.dataset.control = 'partNameLabel';
  name.onchange = () => change({ name: name.value });
  name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };

  const swatches = document.createElement('div');
  swatches.className = 'part-swatches';
  swatches.setAttribute('role', 'group');
  swatches.setAttribute('aria-label', t('partColor', lang));
  for (const color of ['auto', ...PALETTE]) {
    const swatch = button(color === 'auto' ? 'A' : '', 'part-color', () => change({ color }));
    swatch.className = 'part-swatch';
    swatch.dataset.color = color;
    if (color !== 'auto') swatch.style.background = color;
    swatch.title = color === 'auto' ? t('partColorAuto', lang) : color;
    swatch.setAttribute('aria-label', `${t('partColor', lang)}: ${swatch.title}`);
    swatches.append(swatch);
  }

  const actions = document.createElement('div');
  actions.className = 'part-actions';
  actions.append(
    button('↑', 'part-up', () => change({ position: Math.max(1, place() - 1) }), 'partUp'),
    button('↓', 'part-down', () => change({ position: place() + 1 }), 'partDown'),
    button(t('partRemove', lang), 'part-remove', () => { editedPart = ''; api.setParts({ remove: [id] }); }, 'partRemove'),
  );
  editor.append(name, swatches, actions);
  editor.update = (tr, position, count) => {
    if (document.activeElement !== name) name.value = tr.label;
    name.placeholder = partName({ ...tr, label: '' }, lang);
    for (const swatch of swatches.children) swatch.setAttribute('aria-pressed', String(swatch.dataset.color === (tr.color || 'auto')));
    const [up, down, remove] = actions.children;
    up.disabled = position === 1;
    down.disabled = position === count;
    remove.disabled = count === 1;
  };
  return editor;
}

/** An instrument that plays along has no place in the score: only what it plays can be chosen. */
function createAddedEditor(id, lang) {
  const editor = document.createElement('div');
  editor.className = 'track-editor';
  const plays = document.createElement('select');
  plays.className = 'input';
  plays.dataset.testid = 'part-plays';
  plays.dataset.control = 'mixPlays';
  plays.append(...PLAYS.map((p) => new Option(t(`plays_${p}`, lang), p)));
  plays.onchange = () => api.setMixer({ channels: [{ channel: id, plays: plays.value }] });
  const actions = document.createElement('div');
  actions.className = 'part-actions';
  actions.append(button(t('partRemove', lang), 'part-remove', () => { editedPart = ''; api.setMixer({ remove: [id] }); }, 'partRemove'));
  editor.append(plays, actions);
  editor.update = (channel) => { if (document.activeElement !== plays) plays.value = channel.plays; };
  return editor;
}

function renderTrackRows(st, lang) {
  const container = $('tracks-container');
  const list = shownParts(st.tracks);
  if (!list.length) {
    lastTrackSig = '';
    container.innerHTML = `<div class="drawer-empty" data-testid="tracks-empty">${t('tracksEmpty', lang)}</div>`;
    return;
  }
  const added = st.view === 'karaoke' ? (st.mixer?.channels || []).filter((c) => c.kind === 'added') : [];

  const sig = JSON.stringify([lang, st.view, editedPart, list.map((tr) => [tr.index, tr.scoreName]), added.map((c) => c.id)]);
  if (sig !== lastTrackSig) {
    lastTrackSig = sig;
    // Keep the place of somebody who works with the keyboard.
    const focused = document.activeElement?.closest?.('.track-row');
    const focus = focused?.parentElement === container && [focused.dataset.part, document.activeElement.dataset.testid];
    const edit = (id) => () => {
      editedPart = editedPart === id ? '' : id;
      renderTracks(api.state(), currentLang());
    };
    const finish = (row, id, editor) => {
      row.dataset.part = id;
      if (editedPart === id) {
        row.append(editor(id, lang));
        row.querySelector('.track-name').setAttribute('aria-expanded', 'true');
      }
      return row;
    };
    container.replaceChildren(...list.map((tr) => {
      const i = tr.index;
      const row = createTrackRow({
        testid: 'track-row', percussion: tr.percussionPart ? true : undefined, lang,
        onVolume: (pct, last) => { if (!last) api.setVolume(i, pct); },
        onMute: (muted) => api.setMute(i, muted),
        onSolo: (on) => api.applyCommand({ action: 'status', part: on ? `part${i + 1}` : 'all' }, 'ui'),
        onTimbre: (id) => api.setTimbre(i, id),
        onEdit: edit(`part${i + 1}`),
      });
      row.dataset.trackIndex = String(i);
      row.dataset.trackName = tr.scoreName;
      return finish(row, `part${i + 1}`, createPartEditor);
    }), ...added.map(({ id }) => {
      const send = (changes) => api.setMixer({ channels: [{ channel: id, ...changes }] });
      return finish(createTrackRow({
        testid: 'added-row', percussion: false, lang,
        onVolume: (vol, last) => { if (last) send({ vol }); },
        onMute: (mute) => send({ mute }),
        onTimbre: (instrument) => send({ instrument }),
        onEdit: edit(id),
      }), id, createAddedEditor);
    }));
    if (focus) container.querySelector(`[data-part="${focus[0]}"] [data-testid="${focus[1]}"]`)?.focus();
  }

  const soloCount = list.filter(tr => !tr.mute).length;
  const rowOf = (id) => container.querySelector(`[data-part="${id}"]`);
  list.forEach((tr, position) => {
    const row = rowOf(`part${tr.index + 1}`);
    row.querySelector('.track-editor')?.update(tr, position + 1, list.length);
    updateTrackRow(row, {
      name: partName(tr, lang),
      color: colors[tr.index],
      pct: Math.round((tr.vol != null ? tr.vol : 0.8) * 100),
      muted: !!tr.mute,
      soloed: list.length > 1 && soloCount === 1 && !tr.mute,
      timbre: tr.timbre,
      loadState: tr.loadState,
    }, lang);
  });
  for (const c of added) {
    const row = rowOf(c.id);
    row.querySelector('.track-editor')?.update(c);
    updateTrackRow(row, { name: t(`plays_${c.plays}`, lang), color: 'var(--gold)', pct: c.vol, muted: c.mute, timbre: c.instrument, loadState: c.loadState }, lang);
  }
}

/** The list of parts to add, those that were removed, and the way back to the parts as the song has them. */
function renderPartsMenu(st, lang) {
  const parts = shownParts(st.tracks);
  const removed = (st.tracks || []).filter((tr) => tr.removed && tr.copyOf == null);
  const select = $('part-add');
  const more = $('parts-more');
  const customized = isCustomized(st.tracks);
  select.hidden = !parts.length;
  more.hidden = !customized;
  const sig = JSON.stringify([lang, st.view, customized, (st.tracks || []).map((tr) => [tr.name, tr.removed, tr.order])]);
  if (select.dataset.sig === sig) return;
  select.dataset.sig = sig;

  const group = (label, options) => {
    if (!options.length) return [];
    const node = document.createElement('optgroup');
    node.label = t(label, lang);
    node.append(...options);
    return [node];
  };
  const option = (verb) => (tr) => new Option(partName(tr, lang), `${verb}:part${tr.index + 1}`);
  select.replaceChildren(
    new Option(t('partAdd', lang), ''),
    ...group('partAddBack', removed.map(option('restore'))),
    ...group('partAddCopy', parts.filter((tr) => tr.copyOf == null && !tr.percussionPart).map(option('copy'))),
    ...group('partAddPlayAlong', st.view === 'karaoke' ? PLAYS.map((p) => new Option(t(`plays_${p}`, lang), `play:${p}`)) : []),
  );

  more.replaceChildren();
  if (removed.length) {
    const chips = document.createElement('div');
    chips.className = 'preset-chips';
    chips.append(...removed.map((tr) => {
      const chip = button(`+ ${partName(tr, lang)}`, 'part-restore', () => api.setParts({ restore: [`part${tr.index + 1}`] }));
      chip.className = 'chip';
      return chip;
    }));
    const note = document.createElement('p');
    note.className = 'help-text';
    note.textContent = t('partsRemoved', lang);
    more.append(note, chips);
  }
  more.append(button(t('partsReset', lang), 'parts-reset', () => { editedPart = ''; api.setParts({ reset: true }); }));
}

function addPart(choice) {
  const [verb, what] = choice.split(':');
  if (verb === 'restore') api.setParts({ restore: [what] });
  else if (verb === 'copy') api.setParts({ add: [{ copyOf: what }] });
  else if (verb === 'play') api.setMixer({ add: [{ plays: what }] });
}

function renderTracks(st, lang) {
  renderTrackRows(st, lang);
  if (st.tracks?.length) renderDrumRow($('tracks-container'), st.karaoke, lang);
  renderPartsMenu(st, lang);
}

/* ===== Profiles UI ===== */
function renderProfiles(activeId, lang) {
  const all = listProfiles();
  const builtins = all.filter(p => p.builtin);
  const customs = all.filter(p => !p.builtin);

  const select = $('profile-select');
  select.innerHTML = '';
  for (const p of all) {
    select.appendChild(new Option(profileDisplayName(p, lang), p.id));
  }
  if (activeId && all.some(p => p.id === activeId)) {
    select.value = activeId;
  }

  const makeCard = (p) => {
    const card = document.createElement('div');
    card.className = 'profile-card' + (p.id === activeId ? ' is-active' : '');
    card.dataset.testid = `profile-card-${p.id}`;
    card.setAttribute('role', 'button');
    card.tabIndex = 0;

    const main = document.createElement('div');
    main.className = 'profile-card-main';
    const nameRow = document.createElement('div');
    nameRow.className = 'profile-card-name';
    nameRow.textContent = profileDisplayName(p, lang);
    if (p.id === activeId) {
      const tag = document.createElement('span');
      tag.className = 'profile-active-tag';
      tag.textContent = t('activeTag', lang);
      nameRow.appendChild(tag);
    }
    const meta = document.createElement('div');
    meta.className = 'profile-card-meta';
    const viewLbl = p.view === 'karaoke' ? t('metaKaraoke', lang) : t('metaScore', lang);
    const outLbl = p.output === 'midi' ? t('metaMidi', lang) : p.output === 'audio' ? t('metaSpeakers', lang) : t('metaAuto', lang);
    meta.textContent = `${viewLbl} · ${outLbl}`;
    main.append(nameRow, meta);
    card.appendChild(main);

    const apply = () => api.applyCommand({ action: 'status', profile: p.id }, 'ui');
    card.onclick = apply;
    card.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); apply(); } };

    if (!p.builtin) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'profile-del';
      del.dataset.testid = `delete-profile-${p.id}`;
      del.textContent = t('deleteBtn', lang);
      del.onclick = (e) => {
        e.stopPropagation();
        api.deleteProfile(p.id);
        renderProfiles(api.state().profile, currentLang());
      };
      card.appendChild(del);
    }
    return card;
  };

  const bWrap = $('builtin-profiles');
  bWrap.innerHTML = '';
  builtins.forEach(p => bWrap.appendChild(makeCard(p)));

  const cWrap = $('custom-profiles');
  cWrap.innerHTML = '';
  customs.forEach(p => cWrap.appendChild(makeCard(p)));
}

/* ===== Audio Output Speaker Picker ===== */
async function initAudioSinkPicker() {
  if (sinkInitDone || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  sinkInitDone = true;
  const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput');
  if (!devs.length) return;
  const sel = $('sink');
  const lang = currentLang();
  sel.innerHTML = `<option value="">${t('systemDefault', lang)}</option>`;
  devs.forEach((d, i) => {
    sel.appendChild(new Option(d.label || `${t('metaSpeakers', lang)} ${i + 1}`, d.deviceId));
  });
  $('sink-field').dataset.found = 'true';
  $('sink-field').hidden = api.state().output === 'midi';
  sel.onchange = () => {
    api.setAudioSink(sel.value);
  };
}

/* ===== MCP Drawer UI ===== */
function renderMcpUi() {
  const lang = currentLang();
  const status = mcp.getStatus();
  const room = mcp.getRoom();
  const pill = $('mcp-pill');
  pill.dataset.status = status;
  $('mcp-room-badge').textContent = room;
  $('empty-room-code').textContent = room;

  const dot = $('drawer-mcp-dot');
  dot.dataset.status = status;
  $('drawer-mcp-status').textContent = status === 'connected'
    ? t('mcpConnected', lang, { room })
    : status === 'connecting'
      ? t('mcpConnecting', lang, { room })
      : t('mcpReconnecting', lang, { room });

  const roomInput = $('mcp-room-input');
  if (document.activeElement !== roomInput) roomInput.value = room;
  // A phone cannot scan its own screen, so it gets the link only.
  $('drawer-qr-btn').hidden = mcp.isPhone;
  if (!mcp.isPhone) drawQr($('drawer-qr'), mcp.getInviteUrl());
  $('drawer-connect').href = mcp.getInviteUrl();
}

function renderMcpLog() {
  const lang = currentLang();
  const wrap = $('mcp-log');
  const items = mcp.getLog();
  if (!items.length) {
    wrap.innerHTML = `<div class="drawer-empty">${t('mcpLogEmpty', lang)}</div>`;
    return;
  }
  wrap.innerHTML = '';
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'mcp-log-item' + (item.ok ? '' : ' is-err');
    const msg = document.createElement('span');
    msg.className = 'mcp-log-msg';
    msg.textContent = `${item.ok ? '✓' : '✕'} ${item.summary}`;
    const time = document.createElement('span');
    time.className = 'mcp-log-time';
    time.textContent = item.time;
    row.append(msg, time);
    wrap.appendChild(row);
  }
}

/* ===== Drawer Control ===== */
function setDrawerTab(tabName) {
  document.querySelectorAll('.drawer-tab').forEach(btn => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.drawer-panel').forEach(panel => {
    panel.hidden = panel.dataset.panel !== tabName;
  });
  if (tabName === 'sound') initAudioSinkPicker();
  if (tabName === 'mcp') {
    renderMcpUi();
    renderMcpLog();
  }
}

let drawerOpened = false;

function openDrawer(tabName) {
  // The first time, show what helps next: the parts of the open song, or a way to open one.
  if (tabName || !drawerOpened) setDrawerTab(tabName || (api.state().loaded ? 'tracks' : 'song'));
  drawerOpened = true;
  $('drawer-backdrop').hidden = false;
  $('setup-drawer').hidden = false;
  $('setup-btn').setAttribute('aria-expanded', 'true');
}

function closeDrawer() {
  $('drawer-backdrop').hidden = true;
  $('setup-drawer').hidden = true;
  $('setup-btn').setAttribute('aria-expanded', 'false');
}

/* ===== Main State Renderer ===== */
function renderState(st) {
  if (!st) return;
  shown = st;
  colors = partColors(st.tracks);
  const lang = currentLang(st);
  applyLanguageChrome(lang);

  // Backward-compatible state mirrors
  $('piano-state-json').textContent = JSON.stringify(st);
  $('st').textContent = st.status || '';
  document.body.dataset.playing = String(!!st.playing);
  document.body.dataset.loaded = String(!!st.loaded);
  document.body.dataset.measure = String(st.measure || 0);
  document.body.dataset.view = st.view || 'score';
  document.body.dataset.notation = 'staff';

  const keyDisplay = formatKeyDisplay(st.keyName || 'C major', lang);

  // Header song title & meta
  $('song-title').textContent = st.loaded ? (st.title || t('untitledScore', lang)) : t('defaultSongTitle', lang);
  const metaEl = $('song-meta');
  if (st.loaded) {
    const bits = [keyDisplay, st.timeSig, st.bpm ? `♩=${Math.round(st.bpm)}` : ''].filter(Boolean);
    metaEl.textContent = bits.join(' · ');
    metaEl.hidden = bits.length === 0;
  } else {
    metaEl.hidden = true;
  }

  // Stage pane visibility
  const view = st.view || 'score';
  document.body.dataset.dropHint = t(view === 'karaoke' ? 'dropHintQueue' : 'dropHint', lang);
  document.querySelector('[data-i18n="emptyTitle"]').textContent = t(view === 'karaoke' ? 'karaokeEmptyTitle' : 'emptyTitle', lang);
  const noSongsYet = mcp.isPractice && mcp.roomState && !mcp.roomState.songs.length;
  $('empty-sub').textContent = t(noSongsYet ? 'practiceEmpty' : view === 'karaoke' ? 'karaokeEmptySub' : 'emptySubHtml', lang);
  document.querySelector('[data-i18n="emptyLoadFile"]').textContent = t(view === 'karaoke' ? 'addSongs' : 'emptyLoadFile', lang);
  const showKaraoke = !!st.loaded && view === 'karaoke';
  $('empty-state').hidden = !!st.loaded;
  // An address with a room in it means that this page was opened to join that room.
  $('empty-join').hidden = new URLSearchParams(location.search).has('room');
  $('view-score').hidden = !st.loaded || view !== 'score';
  $('view-karaoke').hidden = !showKaraoke;
  document.body.classList.toggle('view-karaoke', showKaraoke);
  karaokeBg.setActive(showKaraoke);
  if (!st.playing) karaokeBg.pulseFromNotes(0, false);

  // View toggle buttons
  document.querySelectorAll('button[data-view]').forEach(btn => {
    const active = btn.dataset.view === view;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  // Always keep keyboard built & visible
  buildKeyboard();

  // Transport Play / Pause
  $('play-icon').textContent = st.playing ? '⏸' : '▶';
  $('play-label').textContent = t(st.playing ? 'pause' : 'play', lang);
  $('play').setAttribute('aria-label', t(st.playing ? 'pause' : 'play', lang));

  // Measure & Progress
  const curM = st.measure || 1;
  const totM = st.totalMeasures || 1;
  $('pos').textContent = st.loaded ? t('barPos', lang, { cur: curM, total: totM }) : t('barEmpty', lang);
  const pct = Math.max(0, Math.min(100, (st.progress || 0) * 100));
  $('prog-fill').style.width = pct + '%';
  $('prog-thumb').style.left = pct + '%';
  const progWrap = $('progress-wrap');
  progWrap.setAttribute('aria-valuemax', String(totM));
  progWrap.setAttribute('aria-valuenow', String(curM));

  // Karaoke metadata badge
  $('km-bar').textContent = t('barPos', lang, { cur: curM, total: totM });
  $('km-key').textContent = keyDisplay;
  $('km-time').textContent = st.timeSig || '4/4';
  $('km-bpm').textContent = `♩=${Math.round(st.bpm || 84)}`;

  // Tempo
  $('tv').textContent = `${Math.round(st.tempoPct || 100)}%`;

  // Transpose
  const shift = st.transpose || 0;
  $('transpose-val').textContent = shift > 0 ? `+${shift}` : shift < 0 ? `−${-shift}` : '0';
  $('transpose-val').classList.toggle('is-shifted', shift !== 0);
  $('transpose-val').title = t('transposeReset', lang, { key: keyDisplay });
  $('transpose-down').title = t('transposeDown', lang);
  $('transpose-up').title = t('transposeUp', lang);
  $('transpose-down').setAttribute('aria-label', t('transposeDown', lang));
  $('transpose-up').setAttribute('aria-label', t('transposeUp', lang));
  $('transpose-down').disabled = !st.loaded || shift <= -12;
  $('transpose-up').disabled = !st.loaded || shift >= 12;

  // Loop UI
  const loop = st.loop;
  const loopActive = !!(loop && loop.enabled && loop.start && loop.end);
  $('loop-badge').hidden = !loopActive;
  $('prog-loop').hidden = !loopActive;
  if (loopActive) {
    $('loop-badge-text').textContent = t('loopBadge', lang, { start: loop.start, end: loop.end });
    const order = playedMeasures(st);
    const from = Math.max(0, order.indexOf(loop.start));
    const leftPct = (from / order.length) * 100;
    const widthPct = ((Math.max(from, order.indexOf(loop.end, from)) - from + 1) / order.length) * 100;
    $('prog-loop').style.left = `${Math.max(0, leftPct)}%`;
    $('prog-loop').style.width = `${Math.min(100 - leftPct, Math.max(2, widthPct))}%`;
  }
  if (loop && loop.start && document.activeElement !== $('la')) $('la').value = String(loop.start);
  if (loop && loop.end && document.activeElement !== $('lb')) $('lb').value = String(loop.end);
  $('loop-clear').hidden = !loop?.enabled;
  $('la').max = String(totM);
  $('lb').max = String(totM);

  // Sound drawer controls
  document.querySelectorAll('[data-output]').forEach((b) => {
    const active = b.dataset.output === (st.output || 'auto');
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  $('midi-field').hidden = st.output === 'audio';
  $('sink-field').hidden = st.output === 'midi' || !$('sink-field').dataset.found;
  $('out-status').textContent = formatOutputStatus(st, lang);

  const midiDevices = st.midiDevices || [];
  const midiSig = lang + '|' + midiDevices.map(d => `${d.id}:${d.name}`).join('|');
  if (midiSig !== lastMidiSig) {
    lastMidiSig = midiSig;
    const devSel = $('dev');
    devSel.innerHTML = '';
    if (!midiDevices.length) {
      devSel.appendChild(new Option(t('noMidiDevice', lang), ''));
    } else {
      for (const d of midiDevices) devSel.appendChild(new Option(d.name, d.id));
    }
  }
  const midiId = st.midiDevice && typeof st.midiDevice === 'object' ? st.midiDevice.id : (st.midiDevice || '');
  if (midiId && $('dev').value !== midiId) $('dev').value = midiId;

  const mvPct = Math.round((st.masterVol != null ? (st.masterVol <= 1 ? st.masterVol * 100 : st.masterVol) : 90));
  if (document.activeElement !== $('master')) $('master').value = String(mvPct);
  $('mv').textContent = mvPct + '%';
  $('click').checked = !!st.click;

  // Dynamic Part Pills, Tracks, Keyboard Legend & Profiles
  renderPartPills(st.tracks, lang);
  renderTracks(st, lang);
  updateKeyboardLegend(st.tracks, lang);
  renderProfiles(st.profile, lang);
  renderKaraokeViz(st.tracks, null, lang);

  // Sync score renderer options, current measure & lyrics
  syncScoreOptions(st);
  if (scoreRenderer && st.loaded && view === 'score' && !st.playing) {
    scoreRenderer.updatePlayhead({
      tick: st.tick || 0,
      measure: curM,
      beat: 1,
      activeNoteIds: [],
      playing: false
    });
  }
  renderKaraokeLyrics(st.tick || 0, st);
  $('dev').disabled = api.isRemote();
  if (karaoke) karaoke.renderControls(st);
}

/* ===== Progress Scrub Bar ===== */
/** Measure numbers in the order they are played, which differs from the page when there are repeats. */
const playedMeasures = (st) => (st.playOrder || [[1, st.totalMeasures || 1]]).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));

function bindScrubBar() {
  const wrap = $('progress-wrap');
  const tip = $('prog-tip');
  let dragging = false;

  // With repeats, the bar covers the music as it is played, so a measure can appear more than once.
  const measureFromClientX = (clientX) => {
    const rect = wrap.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const order = playedMeasures(api.state());
    const at = Math.min(order.length - 1, Math.floor(frac * order.length));
    return { frac, measure: order[at], pass: order.slice(0, at + 1).filter((m) => m === order[at]).length };
  };

  const seekAt = (clientX) => {
    const st = api.state();
    if (!st.loaded) return;
    const { measure, pass } = measureFromClientX(clientX);
    api.applyCommand({ action: st.playing ? 'play' : 'status', measure, pass }, 'ui');
  };

  wrap.addEventListener('pointerdown', (e) => {
    if (!api.state().loaded) return;
    dragging = true;
    wrap.setPointerCapture(e.pointerId);
    seekAt(e.clientX);
  });

  wrap.addEventListener('pointermove', (e) => {
    if (!api.state().loaded) return;
    const { frac, measure } = measureFromClientX(e.clientX);
    tip.textContent = t('barTip', currentLang(), { n: measure });
    tip.style.left = `${frac * 100}%`;
    tip.hidden = false;
    if (dragging) seekAt(e.clientX);
  });

  wrap.addEventListener('pointerup', () => { dragging = false; });
  wrap.addEventListener('pointerleave', () => { if (!dragging) tip.hidden = true; });
}

/* ===== Wire DOM Events ===== */
function bindEvents() {
  // File loading
  const triggerFile = () => $('f').click();
  $('empty-file-btn').onclick = triggerFile;
  $('drawer-file-btn').onclick = triggerFile;
  $('f').accept = SCORE_ACCEPT;
  // In karaoke, songs join the room's queue; in practice, a score opens right here. Several
  // files at once only make sense as a queue, so they take the page to karaoke.
  const openFiles = async (files) => {
    if (!files.length) return;
    closeDrawer();
    const forQueue = !mcp.isPractice && files.length > 1 || api.state().view === 'karaoke';
    if (forQueue && !mcp.roomState) showToast(t('roomOffline', currentLang()));
    if (forQueue && await mcp.whenInRoom(ROOM_WAIT_MS)) {
      if (api.state().view !== 'karaoke') await api.applyCommand({ action: 'status', view: 'karaoke' }, 'ui');
      await karaoke.addFiles(files);
      return;
    }
    try {
      await api.load(await files[0].arrayBuffer(), files[0].name);
      if (files.length > 1) showToast(t('openedFirstOnly', currentLang()));
    } catch (err) {
      showToast(t('fileUnreadable', currentLang(), { reason: err.message }));
    }
  };
  $('f').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    await openFiles(files);
  };
  const openDemo = async (lang) => {
    closeDrawer();
    if (karaoke.canQueue()) await karaoke.addDemo(lang);
    else await api.loadDemo(lang);
  };

  // Demo song loading
  $('empty-demo-btn').onclick = () => openDemo(currentLang());
  // The room's own address decides what opens: karaoke on a computer, the page for joining on a phone.
  $('empty-join').onsubmit = (e) => {
    e.preventDefault();
    location.href = `/room/${sanitizeRoom($('empty-join-code').value)}`;
  };
  $('drawer-demo-btn').onclick = () => openDemo('en');
  $('drawer-demo-zh-btn').onclick = () => openDemo('zh');

  // Open from a link
  const openLinkDialog = () => {
    closeDrawer();
    if (!$('link-dialog').open) $('link-dialog').showModal();
    renderLinkList();
  };
  $('drawer-link-btn').onclick = openLinkDialog;
  $('queue-link').onclick = openLinkDialog;
  $('link-close').onclick = () => $('link-dialog').close();
  $('link-dialog').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };
  $('link-input').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('link-form').requestSubmit();
    }
  };

  let linked = { items: [], other: 0 };
  const chosen = () => linked.items.filter((_, i) => $('link-list').querySelector(`[data-item="${i}"]`)?.checked);
  const renderChosen = () => {
    const n = chosen().length;
    $('link-add').textContent = t('linkAdd', currentLang(), { n });
    $('link-add').disabled = !n;
    $('link-all').checked = n === linked.items.length;
    $('link-all').indeterminate = n > 0 && n < linked.items.length;
  };
  // Karaoke picks any number of songs for the queue; practice opens one.
  const renderLinkList = () => {
    const { items, other } = linked;
    const many = karaoke.canQueue();
    $('link-all-row').hidden = $('link-add').hidden = !many || !items.length;
    $('link-status').textContent = [
      items.length ? t(many ? 'linkFound' : 'linkPick', currentLang(), { n: items.length }) : '',
      other ? t('linkOther', currentLang(), { n: other }) : '',
    ].filter(Boolean).join(' ');
    $('link-list').replaceChildren(...items.map((item, i) => {
      const li = document.createElement('li');
      if (many) {
        const row = document.createElement('label');
        row.className = 'link-row';
        const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
        box.dataset.item = i;
        box.onchange = renderChosen;
        row.append(box, Object.assign(document.createElement('span'), { textContent: item.name }));
        li.append(row);
      } else {
        const open = Object.assign(document.createElement('button'), { type: 'button', className: 'link-row', textContent: item.name });
        open.onclick = () => openLinked(item);
        li.append(open);
      }
      return li;
    }));
    if (many) renderChosen();
  };
  const openLinked = async (item) => {
    $('link-status').textContent = t('linkBusy', currentLang());
    try {
      await openFiles([await item.load()]);
      $('link-dialog').close();
    } catch (err) {
      $('link-status').textContent = err.message;
    }
  };
  $('link-form').onsubmit = async (e) => {
    e.preventDefault();
    const find = $('link-find');
    if (find.disabled) return;
    find.disabled = true;
    linked = { items: [], other: 0 };
    renderLinkList();
    $('link-status').textContent = t('linkBusy', currentLang());
    try {
      linked = await openLinks($('link-input').value);
      renderLinkList();
      if (!linked.items.length) $('link-status').textContent = [t('linkNone', currentLang()), $('link-status').textContent].join(' ').trim();
      else if (linked.items.length === 1 && !karaoke.canQueue()) await openLinked(linked.items[0]);
    } catch (err) {
      $('link-status').textContent = err.message;
    } finally {
      find.disabled = false;
    }
  };
  $('link-all').onchange = (e) => {
    $('link-list').querySelectorAll('input').forEach((box) => { box.checked = e.target.checked; });
    renderChosen();
  };
  $('link-add').onclick = () => {
    const items = chosen();
    $('link-dialog').close();
    karaoke.addItems(items);
  };

  // Drag & Drop anywhere on page
  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    document.body.classList.add('dropping');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget == null) document.body.classList.remove('dropping');
  });
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    document.body.classList.remove('dropping');
    if (e.dataTransfer) await openFiles([...e.dataTransfer.files]);
  });

  // Language toggle (topbar pill + Display drawer buttons)
  const setLang = (nextLang) => {
    api.applyCommand({ action: 'status', lang: nextLang }, 'ui');
  };
  $('lang-toggle').onclick = () => {
    setLang(currentLang() === 'zh' ? 'en' : 'zh');
  };
  document.querySelectorAll('[data-display-lang]').forEach((btn) => {
    btn.onclick = () => setLang(btn.dataset.displayLang);
  });

  // Transport controls
  $('play').onclick = () => {
    const st = api.state();
    api.applyCommand({ action: st.playing ? 'pause' : 'play' }, 'ui');
  };
  $('stop').onclick = () => api.applyCommand({ action: 'stop' }, 'ui');

  $('tempo-down').onclick = () => {
    const next = Math.max(40, (api.state().tempoPct || 100) - 5);
    api.applyCommand({ action: 'status', tempoPct: next }, 'ui');
  };
  $('tempo-up').onclick = () => {
    const next = Math.min(160, (api.state().tempoPct || 100) + 5);
    api.applyCommand({ action: 'status', tempoPct: next }, 'ui');
  };

  const shiftKey = (n) => api.applyCommand({ action: 'status', transpose: n }, 'ui');
  $('transpose-down').onclick = () => shiftKey((api.state().transpose || 0) - 1);
  $('transpose-up').onclick = () => shiftKey((api.state().transpose || 0) + 1);
  $('transpose-val').onclick = () => shiftKey(0);

  // View toggle
  document.querySelectorAll('button[data-view]').forEach(btn => {
    btn.onclick = () => api.applyCommand({ action: 'status', view: btn.dataset.view }, 'ui');
  });

  // Header MCP pill, Profile selector, Setup button
  $('mcp-pill').onclick = () => openDrawer('mcp');
  $('setup-btn').onclick = () => openDrawer();
  $('help-btn').onclick = () => openHelp(currentLang());
  $('help-close').onclick = () => $('help-dialog').close();
  $('help-dialog').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };
  $('drawer-close').onclick = closeDrawer;
  $('drawer-backdrop').onclick = closeDrawer;

  $('profile-select').onchange = (e) => {
    api.applyCommand({ action: 'status', profile: e.target.value }, 'ui');
  };

  // Drawer tabs
  document.querySelectorAll('.drawer-tab').forEach(btn => {
    btn.onclick = () => setDrawerTab(btn.dataset.tab);
  });

  // Save custom profile
  $('save-profile-form').onsubmit = (e) => {
    e.preventDefault();
    const name = $('new-profile-name').value.trim();
    if (!name) return;
    const saved = api.saveCurrentProfile(name);
    $('new-profile-name').value = '';
    renderProfiles(saved.id, currentLang());
  };

  // Track preset chips
  document.querySelectorAll('[data-preset]').forEach(btn => {
    btn.onclick = () => {
      const p = btn.dataset.preset;
      if (p === 'karaoke') api.karaokeLevels();
      else api.applyCommand({ action: 'status', part: p }, 'ui');
    };
  });

  // Sound controls
  document.querySelectorAll('[data-output]').forEach((b) => {
    b.onclick = () => api.applyCommand({ action: 'status', output: b.dataset.output }, 'ui');
  });
  $('dev').onchange = (e) => api.selectMidiDevice(e.target.value);
  $('master').oninput = (e) => {
    const val = Number(e.target.value);
    $('mv').textContent = val + '%';
    api.setMasterVolume(val);
  };
  $('click').onchange = (e) => api.applyCommand({ action: 'status', click: e.target.checked }, 'ui');
  $('test-btn').onclick = () => api.playTestNotes();

  // A-B Loop controls
  $('loop-apply').onclick = () => {
    const start = Math.max(1, parseInt($('la').value, 10) || 1);
    const end = Math.max(start, parseInt($('lb').value, 10) || start);
    api.applyCommand({ action: 'status', loopStart: start, loopEnd: end }, 'ui');
  };
  const clearLoop = () => api.applyCommand({ action: 'status', clearLoop: true }, 'ui');
  $('loop-clear').onclick = clearLoop;
  $('loop-badge-clear').onclick = clearLoop;

  // MCP Agent controls
  $('mcp-room-form').onsubmit = (e) => {
    e.preventDefault();
    mcp.setRoom($('mcp-room-input').value);
    renderMcpUi();
  };
  $('mcp-new-room').onclick = () => {
    mcp.generateRoom();
    renderMcpUi();
  };
  $('drawer-qr-btn').onclick = () => { closeDrawer(); karaoke.openInvite(); };

  // Display controls: lyric size & fullscreen
  const applyLyricSize = (sz) => {
    document.body.dataset.lyricSize = sz;
    localStorage.setItem('piano.lyricSize', sz);
    fitStage();
    document.querySelectorAll('[data-lyric-size-btn]').forEach(b => {
      const active = b.dataset.lyricSizeBtn === sz;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  };
  applyLyricSize(localStorage.getItem('piano.lyricSize') || 'm');
  window.addEventListener('piano:lyric-size', (e) => { if (['s', 'm', 'l'].includes(e.detail)) applyLyricSize(e.detail); });
  document.querySelectorAll('[data-lyric-size-btn]').forEach(btn => {
    btn.onclick = () => applyLyricSize(btn.dataset.lyricSizeBtn);
  });

  // Theme: this device only; js/theme.js applies and remembers it.
  const themeBtns = document.querySelectorAll('[data-theme-btn]');
  const syncThemeBtns = () => themeBtns.forEach((b) => {
    const active = b.dataset.themeBtn === window.PianoTheme.get();
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  themeBtns.forEach((b) => { b.onclick = () => window.PianoTheme.set(b.dataset.themeBtn); });
  window.addEventListener('piano:theme-changed', syncThemeBtns);
  syncThemeBtns();

  $('fullscreen-btn').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  };

  $('part-add').onchange = () => {
    const choice = $('part-add').value;
    $('part-add').value = '';
    addPart(choice);
  };

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && karaoke.closeOverlay()) return;
    if (e.key === 'Escape') {
      closeDrawer();
      return;
    }
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (e.code === 'Space') {
      if (tag === 'BUTTON') return;
      e.preventDefault();
      const st = api.state();
      api.applyCommand({ action: st.playing ? 'pause' : 'play' }, 'ui');
    } else if (/^[1-9]$/.test(e.key)) {
      const tr = shownParts(api.state().tracks)[parseInt(e.key, 10) - 1];
      if (tr) api.setMute(tr.index, !tr.mute);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      api.applyCommand({ action: 'status', tempoPct: Math.min(160, (api.state().tempoPct || 100) + 5) }, 'ui');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      api.applyCommand({ action: 'status', tempoPct: Math.max(40, (api.state().tempoPct || 100) - 5) }, 'ui');
    } else if (e.key === 'c' || e.key === 'C') {
      api.applyCommand({ action: 'status', click: !api.state().click }, 'ui');
    }
  });

  bindScrubBar();
}

/* ===== Player & MCP Event Listeners ===== */
window.addEventListener('piano:loaded', () => {
  currentScore = api.getScore();
  lastLyrics = '';
  const st = api.state();
  if (scoreRenderer && currentScore) {
    scoreRenderer.setScore(currentScore);
    syncScoreOptions(st);
  }
  updateKeyboardLegend(st.tracks, currentLang(st));
  buildKeyboard();
  renderState(st);
});

window.addEventListener('piano:transposed', () => {
  if (scoreRenderer && currentScore) scoreRenderer.setScore(currentScore);
});

window.addEventListener('piano:statechange', () => renderState(api.state()));
window.addEventListener('piano:playing', () => renderState(api.state()));
window.addEventListener('piano:remote-state', () => { if (api.isRemote()) renderState(api.state()); });
window.addEventListener('piano:room', () => renderState(api.state()));

window.addEventListener('piano:stopped', () => {
  const st = api.state();
  updateKeyboardNotes([]);
  karaokeBg.pulseFromNotes(0, false);
  if (scoreRenderer) {
    scoreRenderer.updatePlayhead({ tick: st.tick || 0, measure: st.measure || 1, beat: 1, activeNoteIds: [], playing: false });
  }
  renderState(st);
});

window.addEventListener('piano:tick', (e) => {
  if (api.isRemote()) return;
  const d = e.detail || {};
  // This runs on every frame. Whatever else changes the state also draws the page, so the last state will do.
  const st = { ...(shown || api.state()), measure: d.measure, playing: d.playing };
  const lang = currentLang(st);
  const curM = d.measure || 1;
  const totM = st.totalMeasures || 1;
  const pct = Math.max(0, Math.min(100, (d.progress || 0) * 100));

  setText($('pos'), t('barPos', lang, { cur: curM, total: totM }));
  setText($('km-bar'), t('barPos', lang, { cur: curM, total: totM }));
  $('prog-fill').style.width = pct + '%';
  $('prog-thumb').style.left = pct + '%';
  $('progress-wrap').setAttribute('aria-valuenow', String(curM));

  if (scoreRenderer && st.view === 'score') {
    scoreRenderer.updatePlayhead({
      tick: d.tick || 0,
      measure: curM,
      beat: d.beat || 1,
      activeNoteIds: d.activeNoteIds || [],
      playing: !!st.playing
    });
  }

  const pitches = d.activePitches || [];
  const sounding = getSoundingNoteEntries(pitches);
  renderKaraokeLyrics(d.tick || 0, st);
  renderKaraokeViz(st.tracks, sounding, lang);
  updateKeyboardNotes(sounding);
  karaokeBg.pulseFromNotes(pitches.length, !!st.playing);
});

window.addEventListener('piano:command', (e) => {
  const d = e.detail || {};
  if (!d.summary || d.source === 'ui') return;
  const lang = currentLang();
  const prefix = d.source === 'hash' ? t('toastPrefixHash', lang)
    : d.source.startsWith('member:') ? `${d.source.slice(7)} → ` : t('toastPrefixMuse', lang);
  showToast(`${prefix}${d.summary}`);
});

window.addEventListener('piano:mcp-status', renderMcpUi);
window.addEventListener('piano:mcp-log', renderMcpLog);

if (window.ResizeObserver) {
  new ResizeObserver(() => buildKeyboard()).observe($('kb-dock'));
  new ResizeObserver(() => karaokeBg.resize()).observe($('karaoke-canvas'));
  new ResizeObserver(fitStage).observe($('karaoke-lyrics'));
}
window.addEventListener('resize', () => karaokeBg.resize());

/* ===== Boot ===== */
initScoreRenderer();
karaoke = createKaraoke({ api, player: window.PlayerAPI, mcp, toast: showToast, copyText, closeDrawer });
bindEvents();
renderMcpUi();
renderMcpLog();
renderState(api.state());
