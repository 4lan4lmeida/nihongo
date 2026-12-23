// Backward-compatible State Manager (preserves nihongo.v3.state, nihongo.v3.theme, nihongo_v4_db)
// Fixes:
//  - IndexedDB boot race (awaits IDB BEFORE stamping Date.now() / saving defaults!)
//  - Reuses single cached IDBDatabase promise instead of leaking connections per write
//  - BroadcastChannel sync triggers full active-view refresh callback
//  - Strict Export / Import / Reset hygiene (clears custom:* entries & file input)

import { normalizeSRSRecord } from './srs.js';
import { todayISO } from './utils.js';

export const STATE_KEY = 'nihongo.v3.state';
export const THEME_KEY = 'nihongo.v3.theme';
export const IDB_NAME = 'nihongo_v4_db';
export const IDB_STORE = 'kv';
export const BC_NAME = 'nihongo-v4-sync';

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore quota / private mode failures
    }
  },
};

export function createDefaultState() {
  return {
    furigana: true,
    furiganaMode: 'on',
    srsMode: 'smart',
    lessons: {},
    srs: {},
    stats: { right: 0, wrong: 0 },
    activity: {},
    customItems: {},
    readingsDone: {},
    readingQuizDone: {},
    clozeCursor: {},
    conjStats: {},
    writeStats: {},
    roleplaysDone: {},
    mockHistory: [],
    studyMinutes: {},
    sessionMinutes: 15,
    timerState: null,
    updatedAt: 0,
  };
}

export function ensureStateShape(st) {
  const out = st && typeof st === 'object' ? st : createDefaultState();
  if (!out.lessons || typeof out.lessons !== 'object') out.lessons = {};
  if (!out.srs || typeof out.srs !== 'object') out.srs = {};
  if (!out.stats || typeof out.stats !== 'object') out.stats = { right: 0, wrong: 0 };
  if (typeof out.stats.right !== 'number') out.stats.right = 0;
  if (typeof out.stats.wrong !== 'number') out.stats.wrong = 0;
  if (!out.activity || typeof out.activity !== 'object') out.activity = {};
  if (!out.customItems || typeof out.customItems !== 'object') out.customItems = {};
  if (!out.readingsDone || typeof out.readingsDone !== 'object') out.readingsDone = {};
  if (!out.readingQuizDone || typeof out.readingQuizDone !== 'object') out.readingQuizDone = {};
  if (!out.clozeCursor || typeof out.clozeCursor !== 'object') out.clozeCursor = {};
  if (!out.conjStats || typeof out.conjStats !== 'object') out.conjStats = {};
  if (!out.writeStats || typeof out.writeStats !== 'object') out.writeStats = {};
  if (!out.roleplaysDone || typeof out.roleplaysDone !== 'object') out.roleplaysDone = {};
  if (!Array.isArray(out.mockHistory)) out.mockHistory = [];
  if (!out.studyMinutes || typeof out.studyMinutes !== 'object') out.studyMinutes = {};
  if (out.srsMode !== 'classic' && out.srsMode !== 'smart') out.srsMode = 'smart';
  if (![5, 10, 15, 30].includes(Number(out.sessionMinutes))) out.sessionMinutes = 15;
  if (!out.furiganaMode || !['on', 'auto', 'off'].includes(out.furiganaMode)) {
    out.furiganaMode = out.furigana === false ? 'off' : 'on';
  }
  out.furigana = out.furiganaMode !== 'off';
  if (typeof out.updatedAt !== 'number') out.updatedAt = 0;
  return out;
}

export function hydrateCustomItems(state, itemIndex) {
  Object.keys(itemIndex).forEach((id) => {
    if (id.startsWith('custom:')) delete itemIndex[id];
  });
  Object.keys(state.customItems || {}).forEach((id) => {
    const ci = state.customItems[id];
    if (ci && ci.id) {
      itemIndex[ci.id] = { lessonId: 'reading', phase: 0, ...ci };
    }
  });
}

let dbPromise = null;
let idbStatusText = 'IndexedDB: inicializando...';

export function getIDBStatusText() {
  return idbStatusText;
}

function getDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      idbStatusText = 'IndexedDB indisponível (usando localStorage)';
      reject(new Error('indisponível'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = (ev) => {
      const db = ev.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
    };
    req.onsuccess = () => {
      idbStatusText = 'IndexedDB ativo (espelho offline)';
      resolve(req.result);
    };
    req.onerror = () => {
      idbStatusText = 'IndexedDB indisponível (usando localStorage)';
      reject(req.error || new Error('erro IDB'));
    };
  });
  return dbPromise;
}

function idbSave(snapshot) {
  getDB()
    .then((db) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(snapshot, 'state');
      idbStatusText = 'IndexedDB ativo (espelho offline)';
    })
    .catch(() => {
      idbStatusText = 'IndexedDB indisponível (usando localStorage)';
    });
}

function idbLoad() {
  return getDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get('state');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      })
  );
}

let currentState = ensureStateShape(store.get(STATE_KEY, createDefaultState()));
const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(BC_NAME) : null;
let onExternalSync = null;

export function setExternalSyncHandler(fn) {
  onExternalSync = fn;
}

export function getState() {
  return currentState;
}

export function logActivity(n = 1, today = todayISO()) {
  currentState.activity[today] = (currentState.activity[today] || 0) + n;
}

export function logStudyMinutes(minutes, today = todayISO()) {
  if (!minutes || minutes <= 0) return;
  currentState.studyMinutes[today] = Math.round(((currentState.studyMinutes[today] || 0) + minutes) * 10) / 10;
}

export function saveState(silentBC = false) {
  currentState.updatedAt = Date.now();
  currentState.furigana = currentState.furiganaMode !== 'off';
  store.set(STATE_KEY, currentState);
  idbSave(currentState);
  if (bc && !silentBC) {
    try {
      bc.postMessage({ type: 'state-updated', updatedAt: currentState.updatedAt });
    } catch {
      // ignore BC errors
    }
  }
}

/**
 * Loads localStorage + awaits IndexedDB backup BEFORE normalizing or saving defaults,
 * preventing empty localStorage from overwriting a newer IndexedDB backup on boot.
 */
export async function initState(itemIndex) {
  const lsState = store.get(STATE_KEY, null);
  let idbState = null;
  try {
    idbState = await idbLoad();
  } catch {
    idbState = null;
  }

  const lsTime = lsState && typeof lsState.updatedAt === 'number' ? lsState.updatedAt : 0;
  const idbTime = idbState && typeof idbState.updatedAt === 'number' ? idbState.updatedAt : 0;

  if (idbState && typeof idbState === 'object' && idbState.srs && idbTime > lsTime) {
    currentState = ensureStateShape(idbState);
  } else if (lsState && typeof lsState === 'object') {
    currentState = ensureStateShape(lsState);
  } else {
    currentState = createDefaultState();
  }

  const today = todayISO();
  Object.keys(currentState.srs).forEach((id) => {
    currentState.srs[id] = normalizeSRSRecord(currentState.srs[id], id, today);
  });
  hydrateCustomItems(currentState, itemIndex);

  if (bc) {
    bc.onmessage = (ev) => {
      if (!ev.data || ev.data.type !== 'state-updated') return;
      if (ev.data.updatedAt && ev.data.updatedAt <= (currentState.updatedAt || 0)) return;
      const fresh = store.get(STATE_KEY, null);
      if (fresh) {
        currentState = ensureStateShape(fresh);
        hydrateCustomItems(currentState, itemIndex);
        if (onExternalSync) onExternalSync(currentState);
      }
    };
  }

  // Only persist after deciding whether IDB or localStorage won!
  if (!lsState || idbTime > lsTime) {
    saveState(true);
  } else {
    idbSave(currentState);
  }
  return currentState;
}

export function exportStateJSON() {
  return JSON.stringify(currentState, null, 2);
}

export function importStateJSON(rawText, itemIndex) {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'JSON inválido ou corrompido.' };
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    typeof parsed.srs !== 'object' ||
    typeof parsed.lessons !== 'object'
  ) {
    return { ok: false, error: 'Arquivo não é um backup válido do Nihongo v5 (ou v3/v4).' };
  }
  currentState = ensureStateShape(parsed);
  const today = todayISO();
  Object.keys(currentState.srs).forEach((id) => {
    currentState.srs[id] = normalizeSRSRecord(currentState.srs[id], id, today);
  });
  hydrateCustomItems(currentState, itemIndex);
  saveState();
  return { ok: true, state: currentState };
}

export function resetAllState(itemIndex) {
  currentState = createDefaultState();
  hydrateCustomItems(currentState, itemIndex);
  saveState();
  return currentState;
}

export function getTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'dark' || t === 'light') return t;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore storage failures
  }
}
