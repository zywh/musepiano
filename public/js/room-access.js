// Public or private: who may join the room. The same control sits in the queue panel and in Setup.
import { t } from './i18n.js';

const newCode = () => String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));

export function createRoomAccess(box, { mcp, lang, onError, onSaved }) {
  const tr = (key) => t(key, lang());
  const el = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className, ...props });
  let editing = false;

  const title = el('h3', 'panel-label');
  const choice = el('div', 'seg-group seg-full');
  choice.setAttribute('role', 'group');
  const buttons = ['public', 'private'].map((access) => {
    const b = el('button', 'seg-btn', { type: 'button' });
    b.dataset.access = access;
    b.dataset.testid = `access-${access}`;
    return b;
  });
  choice.append(...buttons);
  const note = el('p', 'help-text');

  const form = el('form', 'inline-form');
  const input = el('input', 'input mono', { type: 'text', minLength: 4, maxLength: 64, required: true, autocomplete: 'off', spellcheck: false });
  input.dataset.testid = 'access-password';
  const save = el('button', 'btn btn-gold btn-sm', { type: 'submit' });
  save.dataset.testid = 'access-save';
  form.append(input, save);

  const current = el('div', 'access-current');
  const shown = el('span', '');
  shown.dataset.testid = 'access-shown';
  const change = el('button', 'btn btn-outline btn-sm', { type: 'button' });
  current.append(shown, change);
  box.append(title, choice, note, form, current);

  const edit = () => {
    editing = true;
    input.value = newCode();
    render();
    input.focus();
    input.select();
  };
  const send = async (settings) => {
    try {
      await mcp.request({ type: 'settings', ...settings });
      return true;
    } catch (err) {
      onError(err);
      return false;
    }
  };

  buttons[0].onclick = async () => {
    editing = false;
    if (mcp.roomState?.private) await send({ private: false });
    render();
  };
  buttons[1].onclick = () => { if (!mcp.roomState?.private && !editing) edit(); };
  change.onclick = edit;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!(await send({ private: true, password: input.value }))) return;
    editing = false;
    mcp.rememberPassword(input.value);
    onSaved();
    render();
  };

  function render() {
    const room = mcp.roomState;
    box.hidden = !room;
    if (!room) { editing = false; return; }
    const isPrivate = room.private;
    const pick = isPrivate || editing ? 'private' : 'public';
    title.textContent = tr('accessTitle');
    choice.setAttribute('aria-label', tr('accessTitle'));
    buttons.forEach((b) => {
      b.textContent = tr(b.dataset.access === 'public' ? 'accessPublic' : 'accessPrivate');
      b.setAttribute('aria-pressed', String(b.dataset.access === pick));
      b.disabled = !mcp.isHost;
    });
    const password = mcp.roomPassword;
    note.textContent = tr(editing ? 'accessChoose' : isPrivate ? 'accessPrivateNote' : 'accessPublicNote') + (mcp.isHost ? '' : ` ${tr('hostOnly')}`);
    form.hidden = !editing;
    input.setAttribute('aria-label', tr('passwordHint'));
    save.textContent = tr('setPassword');
    current.hidden = editing || !isPrivate || !mcp.isHost;
    shown.textContent = password ? `${tr('password')} ${password}` : '';
    change.textContent = tr('changePassword');
  }
  return render;
}
