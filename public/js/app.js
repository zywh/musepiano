import { createPlayer } from './player.js';
import { COMMON_INSTRUMENTS, INSTRUMENTS } from './instruments.js';
import { DRUM_TIMBRES } from './drums.js';
import { ScoreRenderer, renderSheetSystems } from './notation.js';
import { EXPORT_PRESETS, selectPresetIndices, serializeMusicXml, exportFilename } from './sheet-export.js';
import { createMcpClient, sanitizeRoom } from './mcp-client.js';
import { createRoomApi } from './room-api.js';
import { createRoomStatus } from './room-status.js';
import { createKaraoke } from './karaoke.js';
import { noteName } from './karaoke-mixer.js';
import { fitLyrics, followWord, whoLabel, writeLine, writeRows, writeText } from './lyric-view.js';
import { createFocus } from './focus.js';
import { openHelp } from './help.js';
import { initLibrary } from './library.js';
import { drawRoomCodes } from './qr.js';
import { openLinks } from './links.js';
import { SCORE_ACCEPT } from './formats.js';
import { PALETTE, partColors } from './part-colors.js';
import { MAX_NAME, isCustomized, shownParts } from './parts.js';
import { PLAYS } from './backing.js';
import { t, formatKeyDisplay, timbreDisplayName, timbreGroupName, trackDisplayName, scorePartName, copyName, playerErrorText } from './i18n.js';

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
let focus = null; // What the page shows besides the music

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
let lastAppliedLang = '';
let exportSelection = new Set();
let exportPreset = 'visible';
let exportSheet = null;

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

/** `percussion`: true lists only the drum kits, false leaves them out, undefined lists everything. */
function fillTimbreSelect(sel, lang, percussion) {
  sel.innerHTML = '';
  const groups = {};
  for (const [id, info] of Object.entries(INSTRUMENTS || {})) {
    if (!COMMON_INSTRUMENTS.has(id)) continue;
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

const OUTPUT_CYCLE = ['auto', 'midi', 'audio'];
const outputLabel = (mode, lang) => t(mode === 'midi' ? 'metaMidi' : mode === 'audio' ? 'metaSpeakers' : 'metaAuto', lang);

function renderHeaderToggles(st, lang) {
  const view = st.view || 'score';
  const target = view === 'karaoke' ? 'score' : 'karaoke';
  const viewBtn = $('view-toggle');
  const targetLabel = t(target === 'karaoke' ? 'viewKaraoke' : 'viewScore', lang);
  viewBtn.textContent = targetLabel;
  viewBtn.dataset.view = target;
  viewBtn.dataset.currentView = view;
  viewBtn.setAttribute('aria-label', t('switchToView', lang, { view: targetLabel }));

  const mode = OUTPUT_CYCLE.includes(st.output) ? st.output : 'auto';
  const outBtn = $('output-toggle');
  outBtn.textContent = outputLabel(mode, lang);
  outBtn.dataset.output = mode;
  outBtn.setAttribute('aria-label', `${t('soundOutput', lang)}: ${outputLabel(mode, lang)}`);
  outBtn.title = formatOutputStatus(st, lang);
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
  $('lang-toggle').title = t('langToggleTitle', lang);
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
  $('part-pills').dataset.sig = '';
  $('karaoke-viz').dataset.sig = '';
  renderMcpUi();
  renderMcpLog();
  if (karaoke) karaoke.render();
  focus?.render();
  if ($('export-dialog')?.open) renderExportDialog();
}

/* ===== ScoreRenderer Setup ===== */
function setPartHidden(index, hidden) {
  return api.setParts({ change: [{ part: `part${index + 1}`, hidden }] });
}

function initScoreRenderer() {
  const container = $('score-container');
  container.addEventListener('focusin', (event) => highlightPreviewKey(event.target));
  container.addEventListener('focusout', () => highlightPreviewKey(null));
  scoreRenderer = new ScoreRenderer(container, {
    onPartDisplay: setPartHidden,
    onNoteClick: (pitch) => player.audio.previewPiano(pitch),
    onFocusRequest: () => focus.setReading(true),
    onMeasureClick: seekBar
  });
}

/** The staves and Jianpu rows that the score shows. Jianpu rows stay distinct from their source staff. */
function scoreParts(tracks, allTracks = tracks) {
  const staves = new Map();
  const allColors = partColors(allTracks);
  for (const tr of shownParts(tracks)) {
    if (tr.jianpu) {
      staves.set(`j:${tr.index}`, { index: tr.index, copyOf: tr.copyOf, copyNo: tr.copyNo, label: tr.label, color: allColors[tr.index], jianpu: true });
      continue;
    }
    const index = tr.copyOf ?? tr.index;
    const found = staves.get(index);
    if (found && (!found.mute || tr.mute)) continue;
    // A sound copy borrows the original notes but has its own display switch.
    staves.set(index, { index, displayIndex: tr.index, mute: tr.mute, label: tr.label, copyNo: tr.copyNo, color: allColors[tr.index] });
  }
  return [...staves.values()].map(({ mute, ...part }) => part);
}

/* ===== Export Music Sheet Dialog ===== */
const selectedExportRows = (st) => shownParts(st.tracks).filter((tr) => exportSelection.has(tr.index));
const sameIndices = (list, set) => list.length === set.size && list.every((i) => set.has(i));
const exportableTracks = (st) => (st.tracks || []).map((tr) => ({
  ...tr,
  notes: currentScore?.tracks?.[tr.copyOf ?? tr.index]?.notes ?? tr.notes,
}));

function buildSheetHeader(header, lang, prefix) {
  const head = document.createElement('div');
  head.className = `${prefix}-head`;
  const title = document.createElement('h3');
  title.className = `${prefix}-title`;
  title.textContent = header.title || t('untitledScore', lang);
  const meta = document.createElement('p');
  meta.className = `${prefix}-meta`;
  const shift = header.transpose || 0;
  meta.textContent = [
    header.key ? formatKeyDisplay(header.key, lang) : '',
    shift ? t('exportTranspose', lang, { shift: shift > 0 ? `+${shift}` : `−${-shift}` }) : '',
    header.time || '',
    header.tempo ? `♩=${Math.round(header.tempo)}` : '',
  ].filter(Boolean).join(' · ');
  head.append(title, meta);
  if (header.parts?.length) {
    const parts = document.createElement('p');
    parts.className = `${prefix}-parts`;
    parts.textContent = header.parts.join(lang === 'zh' ? '、' : ', ');
    head.append(parts);
  }
  return head;
}

function downloadBlob(content, type, filename) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderExportDialog() {
  const st = api.state();
  if (!currentScore || !st.loaded) return;
  const lang = currentLang(st);
  const presetTracks = exportableTracks(st);

  const presetsEl = $('export-presets');
  if (presetsEl.dataset.lang !== lang) {
    presetsEl.dataset.lang = lang;
    presetsEl.replaceChildren(...EXPORT_PRESETS.map((preset) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.dataset.exportPreset = preset;
      chip.dataset.testid = `export-preset-${preset}`;
      chip.textContent = t(`exportPreset_${preset}`, lang);
      chip.onclick = () => {
        exportSelection = new Set(selectPresetIndices(exportableTracks(api.state()), preset));
        exportPreset = preset;
        renderExportDialog();
      };
      return chip;
    }));
  }
  for (const chip of presetsEl.children) {
    const indices = selectPresetIndices(presetTracks, chip.dataset.exportPreset);
    chip.disabled = indices.length === 0;
    const active = indices.length > 0 && sameIndices(indices, exportSelection);
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', String(active));
  }

  const allColors = partColors(st.tracks);
  const rows = shownParts(st.tracks);
  const partsEl = $('export-parts');
  const partsSig = JSON.stringify([lang, rows.map((tr) => [tr.index, partName(tr, lang), allColors[tr.index], !!tr.jianpu])]);
  if (partsEl.dataset.sig !== partsSig) {
    partsEl.dataset.sig = partsSig;
    partsEl.replaceChildren(...rows.map((tr) => {
      const row = document.createElement('label');
      row.className = 'export-part-row';
      row.dataset.testid = 'export-part-row';
      row.dataset.trackIndex = String(tr.index);
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = String(tr.index);
      box.dataset.testid = 'export-part-checkbox';
      box.onchange = () => {
        if (box.checked) exportSelection.add(tr.index);
        else exportSelection.delete(tr.index);
        exportPreset = '';
        renderExportDialog();
      };
      const dot = document.createElement('span');
      dot.className = 'track-dot';
      dot.style.background = allColors[tr.index];
      const name = document.createElement('span');
      name.className = 'export-part-name';
      name.textContent = partName(tr, lang);
      row.append(box, dot, name);
      if (tr.jianpu) {
        const badge = document.createElement('span');
        badge.className = 'track-kind-badge';
        badge.textContent = t('partJianpuBadge', lang);
        row.append(badge);
      }
      return row;
    }));
  }
  for (const box of partsEl.querySelectorAll('input[type="checkbox"]')) {
    box.checked = exportSelection.has(Number(box.value));
  }

  const chosenRows = selectedExportRows(st);
  const hasSelection = chosenRows.length > 0;
  $('export-jianpu-note').hidden = !chosenRows.some((tr) => tr.jianpu);

  const preview = $('export-preview');
  if (!hasSelection) {
    exportSheet = null;
    const empty = document.createElement('div');
    empty.className = 'export-preview-empty';
    empty.dataset.testid = 'export-preview-empty';
    empty.textContent = t('exportEmpty', lang);
    preview.replaceChildren(empty);
  } else {
    const parts = scoreParts(chosenRows, st.tracks);
    exportSheet = renderSheetSystems(currentScore, parts, {
      lang,
      showLyrics: $('export-lyrics').checked,
      pageWidth: 960,
      transpose: st.transpose || 0,
    });
    const paper = document.createElement('div');
    paper.className = 'export-paper';
    paper.append(buildSheetHeader(exportSheet.header, lang, 'export-paper'));
    for (const sys of exportSheet.systems) {
      const wrap = document.createElement('div');
      wrap.className = 'export-system';
      wrap.append(sys.svg);
      paper.append(wrap);
    }
    preview.replaceChildren(paper);
  }
  const hasSheet = Boolean(exportSheet?.systems.length);
  $('export-print-btn').disabled = !hasSheet;
  $('export-svg-btn').disabled = !hasSheet;
  $('export-xml-btn').disabled = !hasSelection;
}

function syncScoreOptions(st) {
  if (!scoreRenderer || !currentScore) return;
  const parts = shownParts(st.tracks);
  const lang = currentLang(st);
  const visible = scoreParts(parts.filter((tr) => !tr.hidden), st.tracks);
  // Several instruments can share the same staff. Count that staff only once.
  const displayed = new Set(visible.map((part) => part.displayIndex ?? part.index));
  const rows = parts.filter((tr) => tr.hidden || displayed.has(tr.index));
  scoreRenderer.setOptions({
    mode: 'staff',
    trackFilter: 'all',
    activeTrackIndices: [],
    parts: visible,
    hiddenParts: rows.flatMap((tr, position) => tr.hidden ? [{
      position, index: tr.index, label: scorePartName(tr, lang), color: colors[tr.index],
    }] : []),
    emptyMessage: t('scoreAllHidden', lang),
    showLyrics: true,
    lang
  });
}

/* ===== Persistent Live Piano Keyboard ===== */
// Score focus is independent of the part colours updated on every playback tick.
function highlightPreviewKey(target) {
  const kb = $('kb');
  kb.querySelector('.is-preview')?.classList.remove('is-preview');
  kb.querySelector('.key-name')?.remove();
  if (!target?.matches('.score-pitch, .key')) return;
  const key = kbKeys.get(Number(target.dataset.pitch));
  if (!key) return;
  key.classList.add('is-preview');

  // Keep the score's spelling (e.g. G♭ rather than F♯) and centre the label even on narrow keys.
  const label = document.createElement('span');
  label.className = 'key-name';
  label.setAttribute('aria-hidden', 'true');
  label.textContent = target.dataset.noteName ?? key.title;
  const centre = parseFloat(key.style.left) + parseFloat(key.style.width) / 2;
  label.style.left = `clamp(19px, ${centre}%, 100% - 19px)`;
  kb.appendChild(label);
}

function clearKeyPreview() {
  highlightPreviewKey(null);
  scoreRenderer.setPreviewPitch(null);
}

function previewKey(pitch) {
  const key = kbKeys.get(pitch);
  // MCP can also request a pitch while the keyboard is collapsed.
  const target = key?.getClientRects().length ? key : $('score-container');
  target.focus({ preventScroll: true });
  target.addEventListener('blur', clearKeyPreview, { once: true });
  highlightPreviewKey(key);
  scoreRenderer.setPreviewPitch(pitch);
  player.audio.previewPiano(pitch);
}

function bindKeyboard() {
  const kb = $('kb');
  kb.addEventListener('click', (event) => {
    const key = event.target.closest('.key');
    if (key) previewKey(Number(key.dataset.pitch));
  });
  // Keep one Tab stop for the whole instrument.
  kb.addEventListener('focusin', ({ target }) => {
    kb.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
    target.tabIndex = 0;
  });
  kb.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    kbKeys.get(Number(event.target.dataset.pitch) + step)?.focus({ preventScroll: true });
  });
}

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
      } else if (maxP === minP) {
        // Keep a full keyboard section around a single pitch, including the end keys.
        lo = Math.max(21, Math.min(72, minP - (minP % 12) - 12));
        hi = lo + 36;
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

  if (el.contains(document.activeElement)) document.activeElement.blur();
  el.innerHTML = '';
  kbKeys.clear();
  let x = 0;
  for (let n = lo; n <= hi; n++) {
    const black = isBlackKey(n);
    const k = document.createElement('button');
    k.type = 'button';
    k.tabIndex = n === Math.max(lo, Math.min(60, hi)) ? 0 : -1;
    k.title = noteName(n);
    k.setAttribute('aria-label', k.title);
    k.className = 'key ' + (black ? 'b' : 'w');
    k.dataset.pitch = n;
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
  if (document.activeElement?.matches('.score-pitch')) highlightPreviewKey(document.activeElement);
}

function updateKeyboardLegend(tracks, lang) {
  const bar = $('kb-bar');
  const legend = $('kb-legend');
  if (!legend || !bar) return;
  const list = shownParts(tracks).filter((tr) => !tr.jianpu);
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

  // With the times: without the part that led, the same words may be sung at other moments.
  const sig = [prev, ...cur, next].map((l) => (l ? `${l.index} ${l.text} ${l.syllables.map((s) => `${s.tick}-${s.endTick}`)}` : '')).join('|') + (cur.length > 1 ? named(cur) + cur.map(singerColor) : '');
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
  const list = shownParts(tracks).filter((tr) => !tr.jianpu);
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
  const list = shownParts(tracks).filter((tr) => !tr.jianpu);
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
      const cur = shownParts(api.state().tracks).filter((tr) => !tr.jianpu);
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

const EYE_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a21.8 21.8 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 5c6.5 0 10 7 10 7a21.8 21.8 0 0 1-3.16 4.19"/><line x1="3" y1="3" x2="21" y2="21"/></svg>';

/**
 * One line of the Tracks list. `onSolo` is left out for what is not a part of the song. `onDisplay` adds the score
 * eye toggle. With `onEdit`, the name opens and closes what can be changed about the part.
 */
function createTrackRow({ testid, percussion, lang, jianpu = false, onVolume, onMute, onSolo, onDisplay, onTimbre, onEdit }) {
  const make = (tag, className, id) => {
    const node = document.createElement(tag);
    node.className = className;
    if (id) node.dataset.testid = id;
    return node;
  };
  const row = make('div', `track-row${onDisplay ? ' has-display' : ''}${jianpu ? ' is-jianpu' : ''}`, testid);
  const dot = make('span', 'track-dot');
  const label = make(onEdit ? 'button' : 'span', 'track-name', onEdit && 'track-edit');
  label.append(make('span', 'track-title'));
  if (onEdit) {
    label.type = 'button';
    label.title = t('partEdit', lang);
    label.setAttribute('aria-expanded', 'false');
    label.onclick = onEdit;
  }

  const displayBtn = onDisplay ? make('button', 'strip-btn is-display', 'track-display') : null;
  if (displayBtn) {
    displayBtn.type = 'button';
    displayBtn.dataset.control = 'partHideInScore';
    displayBtn.onclick = () => onDisplay(displayBtn.getAttribute('aria-pressed') === 'true');
  }

  if (jianpu) {
    const badge = make('span', 'track-kind-badge', 'track-jianpu-badge');
    badge.textContent = t('partJianpuBadge', lang);
    row.append(dot, label, badge);
    if (displayBtn) row.append(displayBtn);
    return row;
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

  row.append(dot, label, timbre);
  if (displayBtn) row.append(displayBtn);
  row.append(mute, solo, level);
  return row;
}

function updateTrackRow(row, { name, color, pct, muted = false, soloed = false, hidden = false, jianpu = false, timbre, loadState = '' }, lang) {
  const find = (id) => row.querySelector(`[data-testid="track-${id}"]`);
  setText(row.querySelector('.track-title'), name);
  row.querySelector('.track-dot').style.background = color;
  const display = find('display');
  if (display) {
    const shownInScore = !hidden;
    const tip = t(shownInScore ? 'partHideInScore' : 'partShowInScore', lang);
    display.dataset.control = shownInScore ? 'partHideInScore' : 'partShowInScore';
    display.setAttribute('aria-pressed', String(shownInScore));
    display.title = tip;
    if (display.dataset.shown !== String(shownInScore)) {
      display.dataset.shown = String(shownInScore);
      display.innerHTML = shownInScore ? EYE_SVG : EYE_OFF_SVG;
    }
  }
  row.querySelectorAll('[data-control]').forEach((node) => node.setAttribute('aria-label', `${t(node.dataset.control, lang)}: ${name}`));
  if (jianpu) return;
  const vol = find('volume');
  if (document.activeElement !== vol) vol.value = String(pct);
  row.querySelector('.track-vv').textContent = `${vol.value}%`;
  find('mute').setAttribute('aria-pressed', String(muted));
  find('solo')?.setAttribute('aria-pressed', String(soloed));
  if (timbre) {
    const sel = find('timbre');
    if (sel.value !== timbre) {
      if (![...sel.options].some((o) => o.value === timbre) && INSTRUMENTS[timbre]) {
        sel.appendChild(new Option(timbreDisplayName(timbre, INSTRUMENTS[timbre][0], lang), timbre));
      }
      sel.value = timbre;
    }
  }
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
  const addJianpu = button(t('partAddJianpuBtn', lang), 'part-add-jianpu', () => api.setParts({ add: [{ copyOf: id, jianpu: true }] }), 'partAddJianpuBtn');
  actions.append(
    button('↑', 'part-up', () => change({ position: Math.max(1, place() - 1) }), 'partUp'),
    button('↓', 'part-down', () => change({ position: place() + 1 }), 'partDown'),
    addJianpu,
    button(t('partRemove', lang), 'part-remove', () => { editedPart = ''; api.setParts({ remove: [id] }); }, 'partRemove'),
  );
  editor.append(name, swatches, actions);
  editor.update = (tr, position, count, audioCount) => {
    if (document.activeElement !== name) name.value = tr.label;
    name.placeholder = partName({ ...tr, label: '' }, lang);
    for (const swatch of swatches.children) swatch.setAttribute('aria-pressed', String(swatch.dataset.color === (tr.color || 'auto')));
    const [up, down, jianpuBtn, remove] = actions.children;
    up.disabled = position === 1;
    down.disabled = position === count;
    jianpuBtn.hidden = tr.copyOf != null || !!tr.percussionPart || !!tr.jianpu;
    remove.disabled = !tr.jianpu && audioCount === 1;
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

  const sig = JSON.stringify([lang, st.view, editedPart, list.map((tr) => [tr.index, tr.scoreName, !!tr.jianpu]), added.map((c) => c.id)]);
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
        testid: 'track-row', percussion: tr.percussionPart ? true : undefined, lang, jianpu: !!tr.jianpu,
        onVolume: (pct, last) => { if (!last) api.setVolume(i, pct); },
        onMute: (muted) => api.setMute(i, muted),
        onSolo: (on) => api.applyCommand({ action: 'status', part: on ? `part${i + 1}` : 'all' }, 'ui'),
        onDisplay: st.view === 'score' ? (hidden) => setPartHidden(i, hidden) : null,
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

  const audioCount = list.filter((tr) => !tr.jianpu).length;
  const soloCount = list.filter((tr) => !tr.jianpu && !tr.mute).length;
  const rowOf = (id) => container.querySelector(`[data-part="${id}"]`);
  list.forEach((tr, position) => {
    const row = rowOf(`part${tr.index + 1}`);
    row.querySelector('.track-editor')?.update(tr, position + 1, list.length, audioCount);
    updateTrackRow(row, {
      name: partName(tr, lang),
      color: colors[tr.index],
      pct: Math.round((tr.vol != null ? tr.vol : 0.8) * 100),
      muted: !!tr.mute,
      soloed: !tr.jianpu && audioCount > 1 && soloCount === 1 && !tr.mute,
      hidden: !!tr.hidden,
      jianpu: !!tr.jianpu,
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
  const sig = JSON.stringify([lang, st.view, customized, (st.tracks || []).map((tr) => [tr.name, tr.removed, !!tr.hidden, !!tr.jianpu, tr.order])]);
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
  const melodic = parts.filter((tr) => tr.copyOf == null && !tr.percussionPart);
  select.replaceChildren(
    new Option(t('partAdd', lang), ''),
    ...group('partAddBack', removed.map(option('restore'))),
    ...group('partAddJianpu', melodic.map(option('jianpu'))),
    ...group('partAddCopy', melodic.map(option('copy'))),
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
  else if (verb === 'jianpu') api.setParts({ add: [{ copyOf: what, jianpu: true }] });
  else if (verb === 'copy') api.setParts({ add: [{ copyOf: what }] });
  else if (verb === 'play') api.setMixer({ add: [{ plays: what }] });
}

function renderTracks(st, lang) {
  renderTrackRows(st, lang);
  if (st.tracks?.length) renderDrumRow($('tracks-container'), st.karaoke, lang);
  renderPartsMenu(st, lang);
}

/* ===== MCP Drawer UI ===== */
function renderMcpUi() {
  const lang = currentLang();
  const status = mcp.getStatus();
  const room = mcp.getRoom();
  const pill = $('mcp-pill');
  pill.dataset.status = status;
  $('mcp-room-badge').textContent = room;
  $('mcp-room-badge').setAttribute('aria-label', `${room} · ${t('editRoom', lang)}`);
  $('empty-room-code').textContent = room;

  const dot = $('drawer-mcp-dot');
  dot.dataset.status = status;
  $('drawer-mcp-status').textContent = mcp.expired ? t('emptyExpired', lang, { room }) : status === 'connected'
    ? t('mcpConnected', lang, { room })
    : status === 'connecting'
      ? t('mcpConnecting', lang, { room })
      : t('mcpReconnecting', lang, { room });
  $('mcp-connect').setAttribute('aria-label', `${t('roomSettings', lang)} · ${$('drawer-mcp-status').textContent}`);

  const roomInput = $('mcp-room-input');
  if (document.activeElement !== roomInput) roomInput.value = room;
  $('drawer-qr-btn').hidden = mcp.localOnly || mcp.expired;
  if (!$('drawer-qr-btn').hidden) drawRoomCodes($('drawer-qr'), $('drawer-qr-singer'), mcp);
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
  if (!st.loaded || st.view === 'karaoke') focus?.setReading(false);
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

  renderHeaderToggles(st, lang);

  // Always keep keyboard built & visible
  buildKeyboard();

  // Transport Play / Pause
  $('play-icon').textContent = st.playing ? '⏸' : '▶';
  $('play-label').textContent = t(st.playing ? 'pause' : 'play', lang);
  $('play').setAttribute('aria-label', t(st.playing ? 'pause' : 'play', lang));

  // Measure & Progress
  const curM = st.measure || 1;
  const totM = st.totalMeasures || 1;
  $('pos').disabled = !st.loaded;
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

  $('click').checked = !!st.click;

  // Dynamic Part Pills, Tracks & Keyboard Legend
  renderPartPills(st.tracks, lang);
  renderTracks(st, lang);
  updateKeyboardLegend(st.tracks, lang);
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
  if (karaoke) karaoke.renderControls(st);
}

/* ===== Bar navigation ===== */
function seekBar(measure, pass = 1) {
  const st = api.state();
  if (!st.loaded) return;
  api.applyCommand({ action: st.playing ? 'play' : 'status', measure, pass }, 'ui');
}

function bindBarJump() {
  const label = $('pos');
  const form = $('bar-jump');
  const input = $('bar-input');
  const close = () => {
    form.hidden = true;
    label.hidden = false;
    input.setCustomValidity('');
  };
  label.onclick = () => {
    label.hidden = true;
    form.hidden = false;
    input.value = String(api.state().measure || 1);
    input.focus();
    input.select();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const total = api.state().totalMeasures;
    const value = input.value.trim();
    const measure = Number(value);
    if (!/^\d+$/.test(value) || measure < 1 || measure > total) {
      input.setCustomValidity(t('barRange', currentLang(), { total }));
      input.reportValidity();
      input.select();
      return;
    }
    close();
    label.focus();
    seekBar(measure);
  };
  input.oninput = () => input.setCustomValidity('');
  form.onkeydown = (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.stopPropagation();
    event.preventDefault();
    close();
    label.focus();
  };
  const cancelOutside = (event) => {
    if (!form.hidden && !form.contains(event.target)) close();
  };
  document.addEventListener('pointerdown', cancelOutside);
  document.addEventListener('focusin', cancelOutside);
  window.addEventListener('piano:loaded', close);
}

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
    const { measure, pass } = measureFromClientX(clientX);
    seekBar(measure, pass);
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
  // When connected to a room (non-practice), songs join the shared queue for every device.
  const openFiles = async (files) => {
    if (!files.length) return;
    closeDrawer();
    if (mcp.isPractice) {
      await karaoke.openScores(files.map((file) => ({ name: file.name, load: async () => file })));
      return;
    }
    if (!mcp.roomState) showToast(t('roomOffline', currentLang()));
    if (await mcp.whenInRoom(ROOM_WAIT_MS)) {
      await karaoke.addFiles(files, { openFirst: api.state().view !== 'karaoke' });
      return;
    }
    await karaoke.openScores(files.map((file) => ({ name: file.name, load: async () => file })));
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
    $('link-add').textContent = t(karaoke.canQueue() ? 'linkAdd' : 'linkOpen', currentLang(), { n });
    $('link-add').disabled = !n;
    $('link-all').checked = n === linked.items.length;
    $('link-all').indeterminate = n > 0 && n < linked.items.length;
  };
  const renderLinkList = () => {
    const { items, other } = linked;
    $('link-all-row').hidden = $('link-add').hidden = !items.length;
    $('link-status').textContent = [
      items.length ? t('linkFound', currentLang(), { n: items.length }) : '',
      other ? t('linkOther', currentLang(), { n: other }) : '',
    ].filter(Boolean).join(' ');
    $('link-list').replaceChildren(...items.map((item, i) => {
      const li = document.createElement('li');
      const row = document.createElement('label');
      row.className = 'link-row';
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: true });
      box.dataset.item = i;
      box.onchange = renderChosen;
      row.append(box, Object.assign(document.createElement('span'), { textContent: item.name }));
      li.append(row);
      return li;
    }));
    renderChosen();
  };
  const openLinked = async (items) => {
    if (karaoke.canQueue()) {
      $('link-dialog').close();
      karaoke.addItems(items);
      return;
    }
    $('link-status').textContent = t('linkBusy', currentLang());
    $('link-add').disabled = true;
    await karaoke.openScores(items);
    $('link-dialog').close();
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
      else if (linked.items.length === 1 && !karaoke.canQueue()) await openLinked(linked.items);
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
  $('link-add').onclick = () => openLinked(chosen());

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
  const togglePlay = () => {
    const st = api.state();
    api.applyCommand({ action: st.playing ? 'pause' : 'play' }, 'ui')
      .catch((err) => showToast(playerErrorText(err, currentLang())));
  };
  $('play').onclick = togglePlay;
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

  // View toggle: one button flips between Karaoke and Score
  $('view-toggle').onclick = (e) => {
    if (e.detail > 0) e.currentTarget.blur();
    api.applyCommand({ action: 'status', view: api.state().view === 'karaoke' ? 'score' : 'karaoke' }, 'ui');
  };

  // Sound output: one button cycles Auto -> MIDI -> Speakers -> Auto
  $('output-toggle').onclick = async (e) => {
    if (e.detail > 0) e.currentTarget.blur();
    const cur = OUTPUT_CYCLE.indexOf(api.state().output || 'auto');
    const next = OUTPUT_CYCLE[(cur + 1) % OUTPUT_CYCLE.length];
    api.applyCommand({ action: 'status', output: next }, 'ui');
    if (next === 'midi') {
      const devices = await api.initMidi().catch(() => []);
      if (!devices?.length) showToast(t('errNoMidi', currentLang()));
    }
  };

  // Header MCP pill, Setup button
  $('mcp-connect').onclick = () => openDrawer('mcp');
  const badge = $('mcp-room-badge');
  const edit = $('mcp-room-edit');
  badge.onclick = () => {
    edit.value = mcp.getRoom();
    badge.hidden = true;
    edit.hidden = false;
    edit.focus();
    edit.select();
  };
  edit.onblur = () => {
    edit.hidden = true;
    badge.hidden = false;
  };
  edit.onkeydown = (e) => {
    if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
    e.preventDefault();
    e.stopPropagation();
    const room = sanitizeRoom(edit.value);
    edit.blur();
    badge.focus();
    if (e.key === 'Enter' && room && room !== mcp.getRoom()) {
      mcp.setRoom(room);
      renderMcpUi();
    }
  };
  $('setup-btn').onclick = () => openDrawer();
  $('help-btn').onclick = () => openHelp(currentLang());
  $('help-close').onclick = () => $('help-dialog').close();
  $('help-dialog').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };
  $('drawer-close').onclick = closeDrawer;
  $('drawer-backdrop').onclick = closeDrawer;

  // Drawer tabs
  document.querySelectorAll('.drawer-tab').forEach(btn => {
    btn.onclick = () => setDrawerTab(btn.dataset.tab);
  });

  // Track preset chips
  document.querySelectorAll('[data-preset]').forEach(btn => {
    btn.onclick = () => {
      const p = btn.dataset.preset;
      if (p === 'karaoke') api.karaokeLevels();
      else api.applyCommand({ action: 'status', part: p }, 'ui');
    };
  });

  $('click').onchange = (e) => api.applyCommand({ action: 'status', click: e.target.checked }, 'ui');

  // A-B Loop controls
  $('loop-apply').onclick = () => {
    const start = Math.max(1, parseInt($('la').value, 10) || 1);
    const end = Math.max(start, parseInt($('lb').value, 10) || start);
    api.applyCommand({ action: 'status', loopStart: start, loopEnd: end }, 'ui');
  };
  const clearLoop = () => api.applyCommand({ action: 'status', clearLoop: true }, 'ui');
  $('loop-clear').onclick = clearLoop;
  $('loop-badge-clear').onclick = clearLoop;

  // Export music sheet dialog
  $('export-sheet-btn').onclick = () => {
    const st = api.state();
    if (!currentScore || !st.loaded) return;
    exportSelection = new Set(selectPresetIndices(exportableTracks(st), 'visible'));
    exportPreset = 'visible';
    $('export-lyrics').checked = true;
    renderExportDialog();
    $('export-dialog').showModal();
  };
  $('export-close').onclick = () => $('export-dialog').close();
  $('export-dialog').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };
  $('export-lyrics').onchange = renderExportDialog;
  $('export-print-btn').onclick = () => {
    if (!exportSheet?.systems.length) return;
    const printRoot = $('print-sheet');
    printRoot.replaceChildren(
      buildSheetHeader(exportSheet.header, currentLang(), 'print-sheet'),
      ...exportSheet.systems.map((sys) => {
        const wrap = document.createElement('div');
        wrap.className = 'print-system';
        wrap.append(sys.svg.cloneNode(true));
        return wrap;
      }),
    );
    window.print();
  };
  window.addEventListener('afterprint', () => { $('print-sheet').replaceChildren(); });
  $('export-svg-btn').onclick = () => {
    if (!exportSheet?.systems.length) return;
    const st = api.state();
    const parts = scoreParts(selectedExportRows(st), st.tracks);
    downloadBlob(
      exportSheet.combinedSvg,
      'image/svg+xml;charset=utf-8',
      exportFilename(st.title || currentScore.title, parts, 'svg', exportPreset),
    );
  };
  $('export-xml-btn').onclick = () => {
    const st = api.state();
    if (!currentScore || !exportSelection.size) return;
    const parts = scoreParts(selectedExportRows(st), st.tracks);
    downloadBlob(
      serializeMusicXml(currentScore, parts, {
        lang: currentLang(st),
        showLyrics: $('export-lyrics').checked,
        transpose: st.transpose || 0,
      }),
      'application/vnd.recordare.musicxml+xml;charset=utf-8',
      exportFilename(st.title || currentScore.title, parts, 'musicxml', exportPreset),
    );
  };

  // MCP Agent controls
  $('room-reopen').onclick = () => mcp.setRoom(mcp.getRoom());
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

  focus = createFocus({ onSize: (zoom) => scoreRenderer.setOptions({ zoom }), lang: () => currentLang() });
  mcp.scoreDisplay = ({ focusMode, scoreHighlights, previewNoteId, previewPitch, browseScore } = {}) => {
    if (focusMode != null) focus.setReading(focusMode);
    if (scoreHighlights != null) scoreRenderer.setHighlights(scoreHighlights);
    if (browseScore != null) scoreRenderer.browseScore(browseScore);
    if (previewNoteId != null) scoreRenderer.previewNote(previewNoteId);
    if (previewPitch != null) previewKey(previewPitch);
    return {
      focusMode: document.body.dataset.reading === 'true',
      ...scoreRenderer.highlightState(),
    };
  };
  $('fullscreen-btn').onclick = focus.toggleFull;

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
      if (e.target === $('score-container') || $('kb').contains(e.target)) clearKeyPreview();
      focus.setReading(false);
      closeDrawer();
      return;
    }
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

    if (e.code === 'Space') {
      if (tag === 'BUTTON') return;
      e.preventDefault();
      togglePlay();
    } else if (/^[1-9]$/.test(e.key)) {
      const tr = shownParts(api.state().tracks).filter((t) => !t.jianpu)[parseInt(e.key, 10) - 1];
      if (tr) api.setMute(tr.index, !tr.mute);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      api.applyCommand({ action: 'status', tempoPct: Math.min(160, (api.state().tempoPct || 100) + 5) }, 'ui');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      api.applyCommand({ action: 'status', tempoPct: Math.max(40, (api.state().tempoPct || 100) - 5) }, 'ui');
    } else if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.shiftKey) focus.setReading(document.body.dataset.reading !== 'true');
      else focus.toggleFull();
    } else if ((e.key === 'h' || e.key === 'H') && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (api.state().view !== 'karaoke' && api.state().loaded) focus.toggleControls();
    } else if (e.key === 'c' || e.key === 'C') {
      api.applyCommand({ action: 'status', click: !api.state().click }, 'ui');
    }
  });

  bindBarJump();
  bindKeyboard();
  bindScrubBar();
}

/* ===== Player & MCP Event Listeners ===== */
window.addEventListener('piano:loaded', () => {
  clearKeyPreview();
  currentScore = api.getScore();
  lastLyrics = '';
  exportSheet = null;
  if ($('export-dialog').open) $('export-dialog').close();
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
  if ($('export-dialog').open) renderExportDialog();
});

window.addEventListener('piano:statechange', () => renderState(api.state()));
window.addEventListener('piano:playing', () => renderState(api.state()));
window.addEventListener('piano:remote-state', () => { if (api.isRemote() || api.isFollowing()) renderState(api.state()); });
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

window.addEventListener('piano:notice', (e) => {
  const key = { 'no-midi': 'errNoMidi', 'no-song': 'errNoSong' }[e.detail?.code];
  if (key) showToast(t(key, currentLang()));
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
createRoomStatus({ root: $('room-status'), mcp, player: window.PlayerAPI, lang: currentLang });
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
initLibrary({ player, mcp, closeDrawer, lang: currentLang });
renderMcpUi();
renderMcpLog();
renderState(api.state());
