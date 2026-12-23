const STORAGE_KEY = 'piano.profiles.v1';

export const BUILTIN_PROFILES = [
  {
    id: 'choir-midi',
    name: 'Choir Rehearsal (MIDI)',
    nameZh: '合唱排练（MIDI）',
    builtin: true,
    view: 'score',
    notation: 'staff',
    output: 'midi',
    click: false,
    keyboard: true,
  },
  {
    id: 'choir-audio',
    name: 'Choir Practice (Speakers)',
    nameZh: '合唱练习（扬声器）',
    builtin: true,
    view: 'score',
    notation: 'staff',
    output: 'audio',
    click: false,
    keyboard: true,
  },
  {
    id: 'karaoke',
    name: 'Karaoke Sing-Along',
    nameZh: '卡拉OK 伴唱',
    builtin: true,
    view: 'karaoke',
    notation: 'staff',
    output: 'audio',
    click: false,
    keyboard: true,
  },
];

const BUILTIN_IDS = new Set(BUILTIN_PROFILES.map((p) => p.id));

function readStore() {
  if (typeof localStorage === 'undefined') return { activeId: 'choir-audio', custom: [] };
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return { activeId: 'choir-audio', custom: [] };
  try {
    const data = JSON.parse(raw);
    return {
      activeId: typeof data.activeId === 'string' ? data.activeId : 'choir-audio',
      custom: Array.isArray(data.custom) ? data.custom : [],
    };
  } catch {
    return { activeId: 'choir-audio', custom: [] };
  }
}

function writeStore(data) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function listProfiles() {
  const { custom } = readStore();
  return [
    ...BUILTIN_PROFILES.map((p) => ({ ...p })),
    ...custom.map((p) => ({ ...p, builtin: false, notation: 'staff', keyboard: true })),
  ];
}

export function getProfile(id) {
  return listProfiles().find((p) => p.id === id) || null;
}

export function saveProfile(profile) {
  const store = readStore();
  const baseName = (profile.name || 'Custom Profile').trim();
  let id = profile.id && !BUILTIN_IDS.has(profile.id) ? String(profile.id) : '';
  if (!id) {
    const slug = baseName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom';
    id = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }
  const clean = {
    id,
    name: baseName,
    builtin: false,
    view: profile.view === 'karaoke' ? 'karaoke' : 'score',
    notation: 'staff',
    output: ['auto', 'midi', 'audio'].includes(profile.output) ? profile.output : 'audio',
    click: !!profile.click,
    keyboard: true,
  };
  const idx = store.custom.findIndex((p) => p.id === id);
  if (idx >= 0) store.custom[idx] = clean;
  else store.custom.push(clean);
  writeStore(store);
  return clean;
}

export function deleteProfile(id) {
  if (BUILTIN_IDS.has(id)) return false;
  const store = readStore();
  const next = store.custom.filter((p) => p.id !== id);
  if (next.length === store.custom.length) return false;
  store.custom = next;
  if (store.activeId === id) store.activeId = 'choir-audio';
  writeStore(store);
  return true;
}

export function getActiveProfileId() {
  return readStore().activeId;
}

export function setActiveProfileId(id) {
  const store = readStore();
  store.activeId = id || 'choir-audio';
  writeStore(store);
  return store.activeId;
}
