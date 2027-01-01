import { SCORE_ACCEPT } from './formats.js';
import { t } from './i18n.js';
import { songLabels } from './open-songs.js';
import { parseScoreBuffer } from './parser.js';
import { listScores, readScore, removeScore, saveScore } from './score-store.js';

const $ = id => document.getElementById(id);

async function checkShell() {
  const service = navigator.serviceWorker;
  if (!service) return false;
  // A returning reader may be completely offline. Do not wait on an update check.
  const installed = await service.getRegistration('/');
  if (!installed?.active) {
    const registration = await service.register('/sw.js', { updateViaCache: 'none' });
    const worker = registration.installing;
    if (worker) await new Promise((resolve, reject) => {
      const change = () => {
        if (worker.state === 'redundant') reject(new Error('Install failed'));
        else if (worker.state === 'activated') resolve();
      };
      worker.addEventListener('statechange', change);
      change();
    });
  }
  const { active } = await service.ready;
  return new Promise(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = event => resolve(event.data);
    active.postMessage('check-shell', [channel.port2]);
  });
}

export function initLibrary({ player, mcp, closeDrawer, lang }) {
  const tr = (key, vars) => t(key, lang(), vars);
  const dialog = $('library-dialog');
  const status = $('library-status');
  const local = mcp.localOnly;
  const installed = !!navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  let ready = null;
  let checking = false;
  let busy = false;
  const canSave = () => !!player.getSource() && player.view === 'score';
  const render = () => {
    $('library-save').hidden = !canSave();
    $('library-save').disabled = $('library-add').disabled = busy || ready !== true;
    $('library-practice').hidden = !local || !navigator.onLine;
    $('library-local').hidden = local;
    $('library-install').hidden = installed;
    $('library-ready').dataset.ready = String(ready);
    $('library-ready').textContent = tr(ready == null ? 'libraryPreparing' : ready ? 'libraryReady' : 'libraryUnavailable');
  };
  async function prepare() {
    if (checking) return;
    checking = true;
    ready = null;
    render();
    let timer;
    try {
      ready = await Promise.race([Promise.all([checkShell(), listScores()]).then(([ok]) => ok), new Promise(resolve => {
        timer = setTimeout(() => resolve(false), 30000);
      })]);
    } catch {
      ready = false;
    } finally {
      clearTimeout(timer);
      checking = false;
      render();
    }
  }
  const message = (text, error = false) => {
    status.textContent = text;
    status.dataset.error = String(error);
  };
  async function run(operation) {
    if (busy) return;
    busy = true;
    render();
    message('');
    try {
      await operation();
    } catch (error) {
      message(tr(error?.name === 'QuotaExceededError' ? 'libraryFull' : 'libraryError'), true);
    } finally {
      busy = false;
      render();
    }
  }
  async function open(id) {
    if (!local) {
      // A new, isolated reader never shares a local title or score with a live room.
      location.assign('/?library=1#saved=' + id);
      return;
    }
    const entry = await readScore(id);
    if (!entry) throw new Error('Missing score');
    const { score, data, filename, transpose } = entry;
    player.stop(true);
    player.loadParsed(score, { data, filename, offline: true }, transpose);
    dialog.close();
  }

  async function refresh() {
    const scores = (await listScores()).sort((a, b) => b.saved - a.saved);
    const labels = songLabels(scores);
    $('library-empty').hidden = scores.length > 0;
    $('library-list').replaceChildren(...scores.map(({ id, bars, saved }, i) => {
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.className = 'library-open';
      button.textContent = labels[i];
      const info = document.createElement('small');
      info.textContent = tr('libraryBars', { bars }) + ' · ' + new Date(saved).toLocaleDateString(lang());
      button.append(info);
      button.onclick = () => run(() => open(id));
      const remove = document.createElement('button');
      remove.className = 'library-remove';
      remove.textContent = tr('libraryRemove');
      remove.setAttribute('aria-label', tr('libraryRemove') + ' ' + labels[i]);
      remove.onclick = () => {
        if (!confirm(tr('libraryConfirm', { title: labels[i] }))) return;
        run(async () => {
          await removeScore(id);
          await refresh();
          message(tr('libraryRemoved'));
          $('library-close').focus();
        });
      };
      row.append(button, remove);
      return row;
    }));
  }

  function show() {
    closeDrawer();
    if (!dialog.open) dialog.showModal();
    if (!ready) prepare();
    run(refresh);
  }
  async function saveCurrent() {
    if (!ready || !canSave()) throw new Error('Open a score and wait for offline reading to be ready.');
    return saveScore(player.getSource(), player.getScore(), player.transpose);
  }
  // Local WebMCP only. Room agents must never see a member's private library.
  mcp.offlineScores = async ({ action, id }) => {
    if (action === 'show') { show(); return { ready }; }
    if (action === 'save') return { saved: await saveCurrent() };
    if (!local) throw new Error('Open the local reader first.');
    if (action === 'list') return { scores: await listScores() };
    if (action !== 'open' || !id) throw new Error('Choose a saved score ID.');
    await open(id);
    return { title: player.getScore().title };
  };
  $('library-btn').hidden = !local;
  $('library-btn').onclick = $('drawer-library').onclick = $('empty-library').onclick = show;
  $('library-close').onclick = () => dialog.close();
  $('library-save').onclick = () => run(async () => {
    await saveCurrent();
    await refresh();
    message(tr('librarySaved'));
  });
  const input = $('library-files');
  input.accept = SCORE_ACCEPT;
  $('library-add').onclick = () => input.click();
  input.onchange = () => {
    const files = [...input.files];
    input.value = '';
    run(async () => {
      const failed = [];
      for (const file of files) {
        message(tr('librarySaving', { name: file.name }));
        try {
          const data = await file.arrayBuffer();
          const score = await parseScoreBuffer(data.slice(0), file.name);
          await saveScore({ data, filename: file.name }, score);
        } catch (error) {
          if (error.name === 'QuotaExceededError') { await refresh(); throw error; }
          failed.push(file.name);
        }
      }
      await refresh();
      message(failed.length ? tr('libraryFailed', { names: failed.join(', ') }) : tr('librarySaved'), !!failed.length);
    });
  };
  $('library-practice').onsubmit = event => {
    event.preventDefault();
    location.assign('/practice/' + encodeURIComponent($('library-code').value));
  };
  window.addEventListener('online', () => { render(); if (!ready) prepare(); });
  window.addEventListener('offline', render);
  window.addEventListener('piano:loaded', render);
  window.addEventListener('piano:statechange', () => { if (dialog.open) render(); });
  prepare();
  if (local) {
    document.body.dataset.library = 'true';
    const id = new URLSearchParams(location.hash.slice(1)).get('saved');
    if (id) {
      history.replaceState(null, '', '/?library=1');
      dialog.showModal();
      run(async () => { await refresh(); await open(id); });
    } else show();
  }
}
