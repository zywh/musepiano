import { DRUM_STYLES } from './drums.js';
import { SCORE_ACCEPT } from './formats.js';
import { drawQr, drawRoomCodes } from './qr.js';
import { createRoomAccess } from './room-access.js';
import { parseScoreBuffer } from './parser.js';
import { createMixerView, fillInstruments } from './mixer-view.js';
import { OpenSongs, findSong, songLabels } from './open-songs.js';
import { createDevicesView } from './devices-view.js';
import { PlayAlong } from './play-along.js';
import { createPitchView } from './pitch-view.js';
import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const INTRO_MS = 3500;
const CUT_OFF_MS = 600;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ROWS_AT_ONCE = 100;

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const clock = (sec) => (sec > 0 ? `${Math.floor(sec / 60)}:${String(Math.round(sec) % 60).padStart(2, '0')}` : '');

/**
 * The karaoke room on this page: the shared queue panel, the karaoke controls under the
 * transport bar and, on the device that makes the sound, playing the queue in order.
 */
export function createKaraoke({ api, player, mcp, toast, copyText, closeDrawer }) {
  const lang = () => (player.state().lang === 'zh' ? 'zh' : 'en');
  const tr = (key, vars) => t(key, lang(), vars);
  const inKaraoke = () => player.state().view === 'karaoke';
  const wide = window.matchMedia('(min-width: 901px)');

  let uploads = []; // Files on their way into the queue: { name, error }
  let playing = null; // The queue song loaded on this device: { id, seq }
  let handledSeq = null; // Last play request from the room that this page has acted on
  let wasRemote = false;
  let otherPlaying = false; // Whether the device that makes the sound was playing when last heard from
  let ownLoad = false;
  let practising = false; // Whether the loaded score is a room song opened outside the queue
  let practiceId = ''; // The room song that is open for practice
  const files = new OpenSongs(); // Scores opened on this page alone, outside the room
  let fileId = ''; // The one of them that is open
  let opening = false; // Whether the player is loading a song that is listed already
  let openRequest = 0;
  let failedId = ''; // The song that last failed to open by itself, so that it is not tried again and again
  let introTimer = 0;
  let cutOffTimer = 0;
  let settingsOpen = false;
  let panelOpen = localStorage.getItem('piano.queueOpen') !== '0';
  let sheetOpen = false;
  let rowsShown = ROWS_AT_ONCE; // Waiting songs in the panel; a long queue is shown in steps

  function errorText(err) {
    const known = tr('err_' + err.code);
    return known === 'err_' + err.code ? err.message : known;
  }
  const fail = (err) => toast(errorText(err));
  const unlockAudio = () => {
    const audio = player.player?.audio;
    if (audio && audio.outputMode !== 'midi' && !audio.midiOut) audio.ensureContext?.();
  };
  const accessControls = ['queue-access', 'drawer-access'].map((id) =>
    createRoomAccess($(id), { mcp, lang, onError: fail, onSaved: () => { toast(tr('passwordSaved')); render(); } }));
  const along = new PlayAlong({
    player: player.player, mcp,
    openSong: (id, wanted) => {
      const song = mcp.roomState?.songs.find((s) => s.id === id);
      if (!song) throw new Error('That song is not in the room.');
      openRequest++;
      return openInPlayer(song, wanted);
    },
  });
  mcp.along = along;
  mcp.loadedSong = () => playing?.id || practiceId || along.carriedOn; // Or the others would hear of no song while the lead moves here
  const queue = (op, args = {}) => mcp.request({ type: 'queue', op, ...args }).catch(fail);

  // ===== Adding songs =====
  const addFiles = (files, opts) => addItems([...files].map((file) => ({ name: file.name, load: async () => file })), opts);

  /** Add songs to the room's queue, one after another so that they keep their order. */
  async function addItems(items, { openFirst = false } = {}) {
    const room = mcp.getRoom();
    const batch = items.map(({ name, load }) => ({ load, name: name.split('/').pop(), error: '' }));
    uploads = [...uploads.filter((u) => u.error), ...batch];
    openPanel();
    render();
    let opened = false;
    for (const u of batch) {
      try {
        const file = await u.load();
        if (file.size > MAX_FILE_BYTES) throw Object.assign(new Error('too big'), { code: 'too_big' });
        const data = await file.arrayBuffer();
        let score;
        try {
          score = await parseScoreBuffer(data.slice(0), u.name);
        } catch (err) {
          throw new Error(tr('fileUnreadable', { reason: err.message }));
        }
        if (mcp.getRoom() !== room) throw Object.assign(new Error('left the room'), { code: 'left_room' });
        await mcp.uploadSong(data, { filename: u.name, title: score.title, duration: score.durationSec, play: openFirst && !opened });
        opened = true;
        uploads = uploads.filter((x) => x !== u);
      } catch (err) {
        u.error = errorText(err);
        if (!inKaraoke()) toast(u.error);
        if (['over_limit', 'room_full', 'site_full', 'busy', 'offline', 'locked', 'left_room', 'room_closed'].includes(err.code)) {
          // The rest would fail for the same reason, so say it once.
          const rest = batch.slice(batch.indexOf(u) + 1);
          uploads = uploads.filter((x) => !rest.includes(x));
          if (rest.length) u.error += ' ' + tr('restNotAdded', { n: rest.length });
          render();
          return;
        }
      }
      render();
    }
  }

  const canQueue = () => !mcp.isPractice && !!mcp.roomState;

  // ===== Playing the queue on this device =====
  /** Load a room song into the player. Returns false if it is no longer wanted once it has arrived. */
  async function openInPlayer(song, wanted) {
    const demo = song.kind?.startsWith('demo-') && song.kind.slice(5);
    const data = demo ? null : song.data || await mcp.downloadSong(song.id);
    if (!wanted()) return false;
    opening = true;
    try {
      await (demo ? player.loadDemo(demo) : player.load(data, song.filename));
    } finally {
      opening = false;
    }
    return true;
  }

  async function loadSong(song, seq, thenPlay) {
    clearTimeout(introTimer);
    openRequest++;
    playing = { id: song.id, seq };
    ownLoad = true;
    mcp.sendState(); // Devices that play along can open the song too
    try {
      if (!(await openInPlayer(song, () => handledSeq === seq))) return;
      // Every singer starts at the song's own speed; loading already resets the key.
      if (handledSeq === seq) await player.applyCommand({ action: 'status', tempoPct: 100 }, 'ui');
    } catch (err) {
      if (handledSeq !== seq) return;
      toast(tr('songFailed', { title: song.title, reason: err.message }));
      if (thenPlay) mcp.request({ type: 'ended', ...playing }).catch(() => {});
      return;
    } finally {
      ownLoad = false;
    }
    if (!thenPlay || handledSeq !== seq) return;
    if (player.state().usingSynth && navigator.userActivation && !navigator.userActivation.hasBeenActive) {
      // Browsers keep a page's own audio silent until somebody touches it. MIDI output is not affected.
      $('tap-to-start').hidden = false;
      return;
    }
    startWithIntro(song, seq);
  }

  /** Open a listed song on this page only. The queue and the other devices stay as they are. */
  async function openHere(song, stillWanted = () => true) {
    const request = ++openRequest;
    const opened = await openInPlayer(song, () => request === openRequest && stillWanted());
    if (opened) {
      if (song.data) fileId = song.id;
      else {
        practising = true;
        practiceId = song.id;
      }
      renderSongMenu();
      mcp.sendState();
    }
    return opened;
  }

  const switchTo = (song) => {
    if (!song.data && !mcp.isPractice && mcp.roomState) {
      queue('play', { id: song.id });
      return;
    }
    openHere(song).catch((err) => {
      toast(tr('songFailed', { title: song.title, reason: err.message }));
      renderSongMenu();
    });
  };

  /** All songs that this page can switch to: its own files first, then the room's songs. */
  const allSongs = () => [...files.list, ...(mcp.roomState?.songs || [])];
  const openId = () => fileId || practiceId || (along.active ? mcp.remoteState?.sync?.song : playing?.id) || mcp.roomState?.current || '';

  /** Open scores in the score view: the first one is shown, and the menu at the top has them all. */
  async function openScores(items) {
    const songs = [];
    const failed = [];
    for (const { name, load } of items) {
      try {
        const data = await (await load()).arrayBuffer();
        const filename = name.split('/').pop();
        const { title } = await parseScoreBuffer(data.slice(0), filename);
        songs.push(files.add({ data, filename, title }));
      } catch (err) {
        failed.push({ name, reason: err.message });
      }
    }
    if (songs.length) await openHere(songs[0]);
    renderSongMenu();
    if (failed.length) {
      toast(items.length === 1 ? tr('fileUnreadable', failed[0]) : tr('filesUnreadable', { names: failed.map((f) => f.name).join(', ') }));
    } else if (songs.length > 1) toast(tr('songsOpened', { n: songs.length }));
  }

  /** With nothing open yet, show a song that the room already has instead of asking for a file again. */
  function showRoomSong() {
    const room = mcp.roomState;
    const waiting = () => !ownLoad && !along.active && !player.state().loaded && !api.isRemote();
    if (!room?.songs.length || !waiting()) return;
    const song = room.songs.find((s) => s.id === room.current) || room.songs[0];
    if (song.id === failedId) return;
    failedId = song.id;
    openHere(song, waiting)
      .then(() => { failedId = ''; })
      .catch((err) => toast(tr('songFailed', { title: song.title, reason: err.message })));
  }

  /** Open one of the songs in the menu for practice, named by its title or part of it. */
  async function practise(query) {
    const songs = allSongs();
    const song = findSong(songs, query);
    if (!song) throw new Error(`No song matches "${query}". Open on this page or in this room: ${songLabels(songs).join('; ') || '(none)'}.`);
    if (inKaraoke()) player.setView('score');
    await openHere(song);
    return player.state();
  }
  mcp.onPractise = practise;
  mcp.songTitles = () => songLabels(allSongs());

  function startWithIntro(song, seq) {
    $('intro-title').textContent = song.title;
    $('intro-singer').textContent = song.singer;
    $('song-intro').hidden = false;
    introTimer = setTimeout(() => {
      $('song-intro').hidden = true;
      if (handledSeq !== seq) return;
      player.applyCommand({ action: 'play' }, 'ui').then((st) => {
        const ctx = player.player?.audio?.ctx;
        if (handledSeq !== seq || !st?.usingSynth || !ctx || ctx.state === 'running') return;
        introTimer = setTimeout(() => {
          if (handledSeq === seq && ctx.state !== 'running' && player.state().playing) $('tap-to-start').hidden = false;
        }, 200);
      }).catch(fail);
    }, INTRO_MS);
  }

  function hideIntro() {
    clearTimeout(introTimer);
    $('song-intro').hidden = true;
    if (!$('tap-to-start').dataset.along) $('tap-to-start').hidden = true;
  }

  function followRoom(room) {
    if (!room || !room.isStage) {
      // Another device plays now, so this one falls silent.
      if (inKaraoke() && !along.active && player.state().playing) player.stop();
      if (room) player.player.mixer.closeMics();
      if (room) {
        handledSeq = room.seq;
        wasRemote = true;
      }
      hideIntro();
      return;
    }
    const song = room.songs.find((s) => s.id === room.current);
    const first = handledSeq === null;
    if (wasRemote) {
      // The sound has just moved here: carry on with the current song.
      wasRemote = false;
      handledSeq = room.seq;
      if (song && along.carriedOn === song.id) {
        playing = { id: song.id, seq: room.seq };
        along.carriedOn = '';
        mcp.sendState();
        return;
      }
      if (song && inKaraoke()) loadSong(song, room.seq, otherPlaying && !room.idle);
      return;
    }
    if (room.seq === handledSeq || !song) {
      handledSeq = room.seq;
      return;
    }
    if (first && (!inKaraoke() || room.idle)) {
      handledSeq = room.seq;
      return;
    }
    handledSeq = room.seq;
    hideIntro();
    // Stay in Score view when songs are added/switched there, and wait for Play.
    loadSong(song, room.seq, inKaraoke() && !first);
  }

  window.addEventListener('piano:loaded', () => {
    practising = false;
    practiceId = '';
    // Library scores have their own picker and must not be offered for room upload.
    fileId = opening || player.getSource()?.offline ? '' : files.add({ ...player.getSource(), title: player.state().title }).id;
    if (!ownLoad) playing = null;
    renderSongMenu();
    if (!ownLoad) mcp.sendState();
  });
  window.addEventListener('piano:along', renderSongMenu);
  // The browser keeps this device silent until somebody touches the page, so ask for that where it is seen.
  window.addEventListener('piano:along', () => {
    const button = $('tap-to-start');
    if (along.active && along.blocked) {
      button.textContent = tr('alongTap');
      if (!inKaraoke() && !button.dataset.along) toast(tr('alongBlocked')); // The button is on the karaoke stage
      button.dataset.along = '1';
      button.hidden = false;
    } else if (button.dataset.along) {
      delete button.dataset.along;
      button.textContent = tr('tapToStart');
      button.hidden = true;
    }
  });
  // The same for the main device, or a page on its own, when a phone call took the sound away.
  window.addEventListener('piano:sound', () => {
    clearTimeout(cutOffTimer);
    const button = $('tap-to-start');
    const { audio } = player.player;
    if (!audio.cutOff) {
      if (button.dataset.cutOff) {
        delete button.dataset.cutOff;
        button.textContent = tr('tapToStart');
        button.hidden = true;
      }
      return;
    }
    cutOffTimer = setTimeout(() => { // Often the sound is back at once
      if (!audio.cutOff || !audio.usingSynth() || along.active || !player.state().playing) return;
      button.textContent = tr('tapForSound');
      button.dataset.cutOff = '1';
      button.hidden = false;
      if (!inKaraoke()) toast(tr('tapForSound'));
    }, CUT_OFF_MS);
  });
  window.addEventListener('piano:remote-state', () => { otherPlaying = !!mcp.remoteState?.playing; });
  window.addEventListener('piano:playing', hideIntro);
  window.addEventListener('piano:ended', () => {
    if (playing) mcp.request({ type: 'ended', ...playing }).catch(() => {});
  });

  // ===== Panel =====
  function openPanel() {
    if (wide.matches) panelOpen = true;
    else sheetOpen = true;
    layout();
  }

  function showMixer(on) {
    if ($('mixer').hidden === !on) return;
    $('mixer').hidden = !on;
    mixerView.setOpen(on);
    $('dock-mixer').setAttribute('aria-expanded', String(on));
  }

  /** Close whatever covers the page. Returns false if nothing did. */
  function closeOverlay() {
    if (!$('mixer').hidden) showMixer(false);
    else if (sheetOpen && !wide.matches) togglePanel();
    else return false;
    return true;
  }

  function togglePanel() {
    if (wide.matches) {
      panelOpen = !panelOpen;
      localStorage.setItem('piano.queueOpen', panelOpen ? '1' : '0');
    } else sheetOpen = !sheetOpen;
    layout();
  }

  function layout() {
    const open = inKaraoke() && (wide.matches ? panelOpen : sheetOpen);
    $('queue-panel').hidden = !open;
    $('karaoke-dock').hidden = !inKaraoke();
    $('dock-queue').setAttribute('aria-expanded', String(open));
    if (!inKaraoke()) showMixer(false);
  }

  function songRow(song, { number, current = false, past = false, label = song.title } = {}) {
    const row = el('li', 'q-row' + (current ? ' is-current' : '') + (past ? ' is-past' : ''));
    row.dataset.testid = 'queue-song';
    row.append(el('span', 'q-num', current ? '♪' : past ? '✓' : String(number)));
    const main = el('div', 'q-main');
    main.append(el('span', 'q-title', label), el('span', 'q-by', [song.singer, clock(song.duration)].filter(Boolean).join(' · ')));
    row.append(main);
    const actions = el('div', 'q-actions');
    const button = (glyph, actionLabel, op) => {
      const b = el('button', 'q-btn', glyph);
      b.type = 'button';
      b.title = actionLabel;
      b.setAttribute('aria-label', `${actionLabel}: ${label}`);
      b.dataset.op = op;
      b.onclick = () => {
        if (op === 'play') unlockAudio();
        queue(op, { id: song.id });
      };
      actions.append(b);
    };
    button('▶', tr(current ? 'qRestart' : 'qPlayNow'), 'play');
    if (!current && !past && number > 1) button('↑', tr('qTop'), 'top');
    button('✕', tr('qRemove'), 'remove');
    row.append(actions);
    return row;
  }

  function renderSongs(room) {
    const labels = new Map(songLabels(room.songs).map((label, i) => [room.songs[i].id, label]));
    const at = room.songs.findIndex((s) => s.id === room.current);
    const current = room.songs[at];
    const next = room.songs.slice(at + 1);
    const past = room.songs.slice(0, Math.max(0, at));
    const list = $('queue-list');
    list.replaceChildren();
    const section = (label, rows) => {
      if (!rows.length) return;
      list.append(el('h3', 'panel-label', label));
      const ul = el('ul', 'q-list');
      ul.append(...rows);
      list.append(ul);
    };
    // First, so that a file that could not be added is seen however long the queue is.
    section(tr('qUploading'), uploads.slice(0, ROWS_AT_ONCE).map((u) => {
      const row = el('li', 'q-row' + (u.error ? ' is-error' : ' is-loading'));
      row.append(el('span', 'q-num', u.error ? '!' : '…'));
      const main = el('div', 'q-main');
      main.append(el('span', 'q-title', u.name), el('span', 'q-by', u.error || tr('qAdding')));
      row.append(main);
      if (u.error) {
        const b = el('button', 'q-btn', '✕');
        b.type = 'button';
        b.setAttribute('aria-label', tr('qDismiss'));
        b.onclick = () => { uploads = uploads.filter((x) => x !== u); render(); };
        row.append(b);
      }
      return row;
    }));
    if (current) section(tr(room.idle ? 'qFinished' : 'qNow'), [songRow(current, { current: true, label: labels.get(current.id) })]);
    section(tr('qNext', { n: next.length }), next.slice(0, rowsShown).map((s, i) => songRow(s, { number: i + 1, label: labels.get(s.id) })));
    if (next.length > rowsShown) {
      const more = el('button', 'btn btn-outline btn-sm', tr('qMore', { n: next.length - rowsShown }));
      more.type = 'button';
      more.dataset.testid = 'queue-more';
      more.onclick = () => { rowsShown += 2 * ROWS_AT_ONCE; render(); };
      list.append(more);
    }
    section(tr('qPast'), past.map((s) => songRow(s, { past: true, label: labels.get(s.id) })));
    $('queue-empty').hidden = room.songs.length + uploads.length > 0;

    const upNext = room.idle ? null : next[0];
    $('km-next').hidden = !upNext;
    if (upNext) $('km-next').textContent = tr('upNext', { title: labels.get(upNext.id), singer: upNext.singer });
    $('dock-count').textContent = String(next.length);
    $('song-prev').disabled = !current;
    $('song-next').disabled = !next.length;
  }

  function renderRoom(room) {
    $('queue-room').textContent = room.room;
    $('queue-lock').hidden = !room.private;
    const stage = room.members.find((m) => m.stage);
    $('stage-label').textContent = room.isStage
      ? tr('stageHere')
      : stage ? stage.name ? tr('stageOther', { name: stage.name }) : tr('stageMain') : tr('stageNone');
    $('take-stage').hidden = room.isStage;
    $('members').replaceChildren(...room.members.map((m) => {
      const chip = el('span', 'member' + (m.host ? ' is-host' : ''), m.name || tr('guest'));
      if (m.host) chip.title = tr('organiser');
      return chip;
    }), ...room.agents.map((name) => el('span', 'member is-agent', name === 'AI' ? name : tr('aiMember', { name }))));
    // The main display shows the code; a phone that is already in gets a way back to the setup steps.
    $('qr-card').hidden = mcp.isPhone;
    if (!mcp.isPhone) drawRoomCodes($('qr-small'), $('qr-small-singer'), mcp);
    $('queue-mcp').hidden = !mcp.isPhone;
    $('queue-mcp').href = mcp.getInviteUrl();
    $('organiser-btn').hidden = !mcp.isHost;
    $('close-room').hidden = !mcp.isHost;
    if (document.activeElement !== $('singer-name')) $('singer-name').value = mcp.singer;

    $('room-settings').hidden = !settingsOpen;
    $('room-settings-btn').setAttribute('aria-expanded', String(settingsOpen));
    $('host-only').hidden = mcp.isHost;
    $('host-settings').disabled = !mcp.isHost;
    if (!$('host-settings').contains(document.activeElement)) {
      $('room-autoplay').checked = room.autoplay;
      $('room-limit').value = String(room.limit);
    }
  }

  /** In the score view, the menu at the top and the list in Setup switch between the songs. */
  function renderSongMenu() {
    const songs = allSongs();
    const groups = [['songsHere', files.list], ['songsInRoom', mcp.roomState?.songs || []]]
      .map(([key, list]) => [tr(key), songLabels(list).map((label, i) => [list[i].id, label])]).filter(([, list]) => list.length);
    const listed = groups.flatMap(([, list]) => list);
    const open = songs.some((s) => s.id === openId()) ? openId() : '';
    const pick = $('song-select');
    const hidden = inKaraoke() || !songs.length || (songs.length === 1 && !!open);
    document.body.classList.toggle('has-song-menu', !hidden);
    pick.hidden = hidden;
    const sig = JSON.stringify([groups, open ? '' : tr('chooseSong')]);
    if (pick.dataset.sig !== sig) { // Drawing it again would close a menu that is open
      pick.dataset.sig = sig;
      const options = groups.map(([name, list]) => {
        const items = list.map(([id, label]) => new Option(label, id));
        if (groups.length === 1) return items;
        const group = Object.assign(document.createElement('optgroup'), { label: name });
        group.append(...items);
        return [group];
      }).flat();
      // The open song may have left the room since.
      if (!open) options.unshift(new Option(tr('chooseSong'), ''));
      pick.replaceChildren(...options);
    }
    pick.value = open;
    pick.title = listed.find(([id]) => id === open)?.[1] || '';

    $('room-songs').hidden = inKaraoke() || !songs.length;
    $('room-song-list').replaceChildren(...songs.map((song, i) => {
      const label = listed[i][1];
      const button = el('button', 'link-row', label);
      button.type = 'button';
      button.onclick = () => {
        closeDrawer();
        switchTo(song);
      };
      const li = el('li', 'imported-row');
      li.append(button);
      if (song.data && mcp.roomState && !mcp.isPractice) {
        const add = el('button', 'q-btn', '+');
        add.type = 'button';
        add.title = tr('qAddToRoom');
        add.dataset.testid = 'imported-add-queue';
        add.setAttribute('aria-label', `${tr('qAddToRoom')}: ${label}`);
        add.onclick = async () => {
          add.disabled = true;
          await addItems([{ name: song.filename, load: async () => new File([song.data], song.filename) }]);
          const failed = uploads.find((u) => u.name === song.filename && u.error);
          if (!failed) toast(tr('qAddedToRoom', { title: label }));
          else if (inKaraoke()) toast(failed.error);
          add.disabled = false;
        };
        li.append(add);
      }
      const remove = el('button', 'q-btn', '✕');
      remove.type = 'button';
      remove.title = tr('qRemove');
      remove.dataset.testid = 'imported-remove';
      remove.setAttribute('aria-label', `${tr('qRemove')}: ${label}`);
      remove.onclick = () => {
        if (song.data) {
          files.remove(song.id);
          if (fileId === song.id) fileId = '';
          renderSongMenu();
        } else queue('remove', { id: song.id });
      };
      li.append(remove);
      return li;
    }));
  }

  function render() {
    const room = mcp.roomState;
    accessControls.forEach((draw) => draw());
    layout();
    renderSongMenu();
    $('queue-offline').hidden = !!room;
    $('queue-offline').textContent = mcp.expired ? tr('emptyExpired', { room: mcp.getRoom() }) : tr(mcp.locked ? 'roomLocked' : 'roomOffline');
    $('queue-body').hidden = !room;
    $('karaoke-dock').dataset.online = String(!!room);
    if (room) {
      renderRoom(room);
      renderSongs(room);
    } else {
      $('km-next').hidden = true;
      $('dock-count').textContent = '0';
      $('song-prev').disabled = $('song-next').disabled = true;
    }
  }

  // ===== Controls under the transport bar =====
  let mixerLang = '';
  function fillMixer() {
    const l = lang();
    if (l === mixerLang) return;
    mixerLang = l;
    fillInstruments($('mix-inst1'), l);
    $('mix-style').replaceChildren(...DRUM_STYLES.map((s) => new Option(tr('style_' + s), s)));
  }

  const mixerView = createMixerView({ api, player: player.player, strips: $('mixer-strips'), master: $('mixer-master'), lang });
  const updatePitchGuide = createPitchView({ player: player.player, root: $('pitch-guide'), canvas: $('pitch-canvas'), chips: $('pitch-chips'), lang });

  function renderControls(st) {
    layout();
    updatePitchGuide();
    if (!inKaraoke()) return;
    fillMixer();
    const k = st.karaoke;
    if (!k) return;
    $('dock-drum').setAttribute('aria-pressed', String(k.drum));
    $('dock-drum-state').textContent = tr(k.drum ? 'on' : 'off');
    document.querySelectorAll('[data-guide]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.guide === k.guide)));
    document.querySelectorAll('[data-kit]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kit === k.drumKit)));
    const put = (id, value) => { if (document.activeElement !== $(id)) $(id).value = value; };
    put('mix-inst1', k.instrument);
    put('mix-style', k.drumStyle);
    put('mix-guide-style', k.guideStyle || 'hum');
    const s = k.singing;
    const singing = k.guideStyle === 'sing' && s;
    $('singing-status').textContent = singing && s.status === 'ready'
      ? tr(s.phrasesReady < s.phrases ? 'singing_preparing' : 'singing_ready', { ready: s.phrasesReady, total: s.phrases })
      : tr(singing ? `singing_${s.status}` : 'singingAbout', { progress: s?.progress });
    $('mix-style').disabled = k.songHasDrums;
    $('own-drums').hidden = !k.songHasDrums;
    if (st.mixer) {
      $('mix-balance').setAttribute('aria-pressed', String(st.mixer.autoBalance));
      $('mix-pitch').setAttribute('aria-pressed', String(st.mixer.pitchGuide));
      mixerView.render(st);
    }
  }

  createDevicesView({
    root: $('devices'), mcp, along, lang, onError: (err) => toast(err.code ? errorText(err) : err.message),
  });

  // ===== Invitation =====
  function openInvite(organiser = false) {
    const room = mcp.getRoom();
    const url = organiser ? mcp.getOrganiserUrl() : mcp.getInviteUrl();
    $('invite-dialog').classList.toggle('organiser-only', organiser);
    if (organiser) drawQr($('qr-large'), url);
    else drawRoomCodes($('qr-large'), $('qr-large-singer'), mcp);
    $('qr-large').setAttribute('aria-labelledby', organiser ? 'invite-title' : 'invite-ai');
    $('invite-title').textContent = tr(organiser ? 'organiserTitle' : 'inviteTitle', { room });
    $('invite-sub').textContent = organiser ? tr('organiserSub') : [tr('inviteSub'), mcp.roomState?.private ? tr('invitePrivate') : ''].join(' ').trim();
    $('invite-code').hidden = organiser;
    $('invite-code').textContent = tr('inviteCode', { site: location.host, room });
    const password = organiser ? '' : mcp.roomPassword;
    $('invite-password').hidden = !password;
    $('invite-password').textContent = `${tr('password')} ${password}`;
    const invitation = [tr('invitationText'), url, `${tr('roomTitle')} ${room}`, password && `${tr('password')} ${password}`].filter(Boolean).join('\n');
    $('invite-practice').hidden = organiser;
    const practice = [tr('practiceText'), mcp.getPracticeUrl(), password && `${tr('password')} ${password}`].filter(Boolean).join('\n');
    $('practice-copy').onclick = (e) => copyText(practice, e.currentTarget);
    $('invite-copy').onclick = (e) => copyText(organiser ? url : invitation, e.currentTarget);
    if (!$('invite-dialog').open) $('invite-dialog').showModal();
  }

  function bind() {
    $('song-select').onchange = (e) => {
      const song = allSongs().find((s) => s.id === e.target.value);
      if (song) switchTo(song);
    };
    $('song-prev').onclick = () => { unlockAudio(); queue('prev'); };
    $('song-next').onclick = () => { unlockAudio(); queue('next'); };
    $('dock-queue').onclick = togglePanel;
    $('queue-close').onclick = togglePanel;
    $('dock-drum').onclick = () => api.setKaraoke({ drum: !api.state().karaoke.drum });
    document.querySelectorAll('[data-guide]').forEach((b) => { b.onclick = () => api.setKaraoke({ guide: b.dataset.guide }); });
    document.querySelectorAll('[data-kit]').forEach((b) => { b.onclick = () => api.setKaraoke({ drumKit: b.dataset.kit }); });
    const change = (id, key) => { $(id).onchange = () => api.setKaraoke({ [key]: $(id).value }); };
    change('mix-inst1', 'instrument');
    change('mix-style', 'drumStyle');
    change('mix-guide-style', 'guideStyle');
    $('mix-add-instrument').onclick = () => api.setMixer({ add: [{}] });
    $('mix-add-mic').onclick = (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      Promise.resolve(api.setMixer({ add: [{ microphone: true }] })).finally(() => { button.disabled = false; });
    };
    $('mix-balance').onclick = () => api.setMixer({ autoBalance: !api.state().mixer.autoBalance });
    $('mix-pitch').onclick = () => api.setMixer({ pitchGuide: !api.state().mixer.pitchGuide });
    $('mixer-close').onclick = () => { showMixer(false); $('dock-mixer').focus(); };
    $('dock-mixer').onclick = () => showMixer($('mixer').hidden);
    document.addEventListener('pointerdown', (e) => {
      // The transport bar stays in use while mixing.
      if (!$('mixer').hidden && !e.target.closest('.transport-bar')) showMixer(false);
    });

    $('queue-files').accept = SCORE_ACCEPT;
    $('queue-add').onclick = () => $('queue-files').click();
    $('queue-files').onchange = (e) => {
      const files = [...e.target.files];
      e.target.value = '';
      if (files.length) addFiles(files);
    };
    $('queue-demo').onclick = () => queue('demo', { lang: lang() });
    $('singer-name').onchange = (e) => mcp.setSinger(e.target.value);
    $('singer-name').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
    $('take-stage').onclick = () => { unlockAudio(); mcp.request({ type: 'stage' }).catch(fail); };
    $('invite-btn').onclick = () => openInvite();
    $('qr-card').onclick = () => openInvite();
    $('organiser-btn').onclick = () => openInvite(true);
    $('invite-close').onclick = () => $('invite-dialog').close();
    $('invite-dialog').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };
    $('room-settings-btn').onclick = () => { settingsOpen = !settingsOpen; render(); };

    const settings = (changes) => mcp.request({ type: 'settings', ...changes }).catch((err) => { fail(err); render(); });
    $('room-autoplay').onchange = (e) => settings({ autoplay: e.target.checked });
    $('room-limit').onchange = (e) => settings({ limit: Number(e.target.value) });
    $('queue-clear').onclick = () => queue('clear');
    const moveTo = (code) => {
      handledSeq = null;
      wasRemote = false;
      playing = null;
      settingsOpen = false;
      if (code) mcp.setRoom(code);
      else mcp.generateRoom();
    };
    $('join-form').onsubmit = (e) => {
      e.preventDefault();
      const code = $('join-code').value.trim();
      $('join-code').value = '';
      if (code) moveTo(code);
    };
    $('new-room').onclick = () => moveTo('');

    // Closing the room ends it for everybody, so every page in it goes on to a new, empty one.
    const leaveClosed = (message) => {
      if (player.state().playing) player.stop();
      for (const id of ['close-dialog', 'invite-dialog']) if ($(id).open) $(id).close();
      moveTo('');
      toast(message);
    };
    $('close-room').onclick = () => {
      const room = mcp.roomState;
      $('close-title').textContent = tr('closeTitle', { room: room.room });
      $('close-text').textContent = tr('closeText', { songs: room.songs.length, people: room.members.length });
      $('close-dialog').showModal();
    };
    $('close-cancel').onclick = () => $('close-dialog').close();
    $('close-confirm').onclick = async (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      try {
        await mcp.request({ type: 'close' });
        leaveClosed(tr('closeDone'));
      } catch (err) {
        $('close-dialog').close();
        fail(err);
      } finally {
        button.disabled = false;
      }
    };
    window.addEventListener('piano:room-closed', (e) => leaveClosed(tr('closedBy', { name: e.detail.by || tr('organiser') })));

    $('tap-to-start').onclick = () => {
      if ($('tap-to-start').dataset.cutOff) { // The music has gone on meanwhile, and only the sound is missing
        unlockAudio();
        return;
      }
      $('tap-to-start').hidden = true;
      unlockAudio();
      if (along.active) return;
      player.applyCommand({ action: 'play' }, 'ui').catch(fail);
    };

    // Password prompt for a private room
    $('lock-form').onsubmit = async (e) => {
      e.preventDefault();
      $('lock-error').textContent = '';
      try {
        await mcp.request({ type: 'auth', password: $('lock-password').value });
        $('lock-password').value = '';
      } catch (err) {
        $('lock-error').textContent = errorText(err);
        $('lock-password').select();
      }
    };
    $('lock-leave').onclick = () => { $('lock-dialog').close(); moveTo(''); };

    wide.addEventListener('change', layout);
  }

  window.addEventListener('piano:room-locked', (e) => {
    const { locked, room } = e.detail;
    const dialog = $('lock-dialog');
    if (locked) {
      $('lock-title').textContent = tr('lockTitle', { room });
      $('lock-error').textContent = '';
      if (!dialog.open) dialog.showModal();
      $('lock-password').focus();
    } else if (dialog.open) dialog.close();
  });
  window.addEventListener('piano:room-notice', (e) => {
    const { by, op, title } = e.detail;
    if (inKaraoke() && (!by || by !== mcp.singer)) toast(`${by || tr('guest')}: ${tr('n_' + op, { title, n: title })}`);
  });
  window.addEventListener('piano:remote-play', () => { if (inKaraoke()) toast(tr('alongOff')); });
  let lastRoom = mcp.getRoom();
  window.addEventListener('piano:mcp-status', () => {
    if (mcp.getRoom() !== lastRoom || mcp.expired) $('invite-dialog').close();
  });
  window.addEventListener('piano:room', (e) => {
    if (mcp.getRoom() !== lastRoom) {
      lastRoom = mcp.getRoom();
      handledSeq = null;
      wasRemote = false;
      playing = null;
    }
    if (e.detail) followRoom(e.detail);
    showRoomSong();
    render();
  });
  // The room may already hold a song when this page enters karaoke.
  let wasKaraoke = inKaraoke();
  window.addEventListener('piano:statechange', () => {
    const now = inKaraoke();
    if (now === wasKaraoke) return;
    wasKaraoke = now;
    const room = mcp.roomState;
    const song = room?.isStage && !room.idle && room.songs.find((s) => s.id === room.current);
    // A song opened for practice gives way to the one that the room is singing.
    if (now && song && (!player.state().loaded || practising)) loadSong(song, room.seq, false);
    if (now && mcp.isRemote() && !along.active && player.state().playing) player.stop();
    showRoomSong();
    render();
  });

  bind();
  render();
  showRoomSong();
  return { addFiles, addItems, openScores, canQueue, addDemo: (l) => queue('demo', { lang: l }), renderControls, render, openInvite, closeOverlay };
}
