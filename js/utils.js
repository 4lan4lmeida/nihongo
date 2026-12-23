// Pure utilities + lightweight DOM helpers shared across Nihongo v5.0 modules.

export const RUBY_RE = /\{([^|{}]+)\|([^|{}]+)\}/g;

export function toPlain(text) {
  return String(text || '').replace(RUBY_RE, '$1');
}

export function toReading(text) {
  return String(text || '').replace(RUBY_RE, '$2');
}

export function hasKanji(text) {
  return /[\u4e00-\u9faf\u3400-\u4dbf]/.test(String(text || ''));
}

export function hiraToKata(str) {
  return String(str || '').replace(/[\u3041-\u3096]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) + 0x60)
  );
}

export function kataToHira(str) {
  return String(str || '').replace(/[\u30a1-\u30f6]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0x60)
  );
}

export function normalizeJp(s) {
  return String(s || '')
    .replace(/[\s　。、？！?!.,・〜～「」『』()（）＿_]/g, '')
    .trim();
}

export function shuffle(arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function todayISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return todayISO(dt);
}

export function fmtDate(iso) {
  if (!iso) return '';
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

export function debounce(fn, waitMs = 150) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), waitMs);
  };
}

export function haptic(kind) {
  try {
    if (typeof navigator === 'undefined' || !navigator.vibrate) return;
    if (kind === 'ok') navigator.vibrate(14);
    else if (kind === 'err') navigator.vibrate([22, 40, 22]);
    else if (kind === 'tap') navigator.vibrate(8);
  } catch {
    // ignore unsupported vibration API errors
  }
}

export function withTransition(fn) {
  fn();
}

export function $(id) {
  return document.getElementById(id);
}

export function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

// Race-safe Screen Wake Lock manager
const wakeHolders = new Set();
let wakeSentinel = null;
let wakeRequestId = 0;

function syncWakePill() {
  if (typeof document === 'undefined') return;
  const pill = $('wakelock-pill');
  if (pill) pill.hidden = !wakeSentinel;
}

export async function requestWakeLock(tag) {
  wakeHolders.add(tag);
  if (wakeSentinel || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
  const reqId = ++wakeRequestId;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    if (reqId !== wakeRequestId || wakeHolders.size === 0) {
      sentinel.release().catch(() => {});
      return;
    }
    wakeSentinel = sentinel;
    sentinel.addEventListener('release', () => {
      if (wakeSentinel === sentinel) wakeSentinel = null;
      syncWakePill();
    });
    syncWakePill();
  } catch {
    // ignore denied wake lock
  }
}

export function releaseWakeLock(tag) {
  wakeHolders.delete(tag);
  if (wakeHolders.size === 0) {
    wakeRequestId++;
    if (wakeSentinel) {
      const s = wakeSentinel;
      wakeSentinel = null;
      s.release().catch(() => {});
    }
    syncWakePill();
  }
}

export function releaseAllWakeLocks() {
  wakeHolders.clear();
  wakeRequestId++;
  if (wakeSentinel) {
    const s = wakeSentinel;
    wakeSentinel = null;
    s.release().catch(() => {});
  }
  syncWakePill();
}

/**
 * Word-level mastery map for dynamic Furigana AUTO mode.
 * Only hides furigana for the EXACT word/item mastered (interval >= 7d && reps >= 3)
 * so mastering 日本 never hides furigana on unrelated readings like 一日 or 明日.
 */
export function getMasteredWordsSet(state, itemIndex) {
  const mastered = new Set();
  const srs = (state && state.srs) || {};
  Object.keys(srs).forEach((id) => {
    const rec = srs[id];
    const it = itemIndex && itemIndex[id];
    if (!rec || !it) return;
    if ((rec.interval || 0) >= 7 && (rec.reps || 0) >= 3) {
      const plain = toPlain(it.text).replace(/[〜～・\s]/g, '').trim();
      if (plain && hasKanji(plain)) mastered.add(plain);
    }
  });
  return mastered;
}

export function countMasteredKanjiItems(state, itemIndex) {
  let count = 0;
  const srs = (state && state.srs) || {};
  Object.keys(srs).forEach((id) => {
    const rec = srs[id];
    const it = itemIndex && itemIndex[id];
    if (rec && it && it.kind === 'kanji' && (rec.interval || 0) >= 7 && (rec.reps || 0) >= 3) {
      count++;
    }
  });
  return count;
}

function makeRubyNode(base, reading, isAuto, mastered, interactivePeek) {
  if (!isAuto || !mastered) {
    const r = document.createElement('ruby');
    r.appendChild(document.createTextNode(base));
    const rt = document.createElement('rt');
    rt.textContent = reading;
    r.appendChild(rt);
    return r;
  }
  const span = document.createElement('span');
  span.className = 'ruby-mastered';
  span.textContent = base;
  span.dataset.reading = reading;
  span.title = `Dominado no SRS · leitura: ${reading}`;
  if (interactivePeek) {
    span.setAttribute('role', 'button');
    span.setAttribute('tabindex', '0');
    span.setAttribute('aria-label', `${base}, dominado no SRS. Toque para mostrar furigana`);
    const peek = (ev) => {
      ev.stopPropagation();
      const ruby = makeRubyNode(base, reading, false, false, false);
      span.replaceWith(ruby);
    };
    span.addEventListener('click', peek);
    span.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        peek(ev);
      }
    });
  }
  return span;
}

/**
 * Renders text containing {kanji|reading} markers into a DocumentFragment.
 * Options:
 *   mode: 'on' | 'auto' | 'off'
 *   masteredWords: Set<string>
 *   interactivePeek: boolean (false inside <button class="tok-btn"> to avoid nested interactive elements)
 */
export function renderRuby(text, options = {}) {
  const mode = options.mode || 'on';
  const masteredWords = options.masteredWords || new Set();
  const interactivePeek = options.interactivePeek !== false;
  const frag = document.createDocumentFragment();
  const s = String(text || '');
  const plainFull = toPlain(s).replace(/[〜～・\s]/g, '').trim();
  const isWholeWordMastered = mode === 'auto' && plainFull && masteredWords.has(plainFull);

  let last = 0;
  let match;
  RUBY_RE.lastIndex = 0;
  while ((match = RUBY_RE.exec(s)) !== null) {
    if (match.index > last) {
      frag.appendChild(document.createTextNode(s.slice(last, match.index)));
    }
    const base = match[1];
    const reading = match[2];
    if (mode === 'off') {
      frag.appendChild(document.createTextNode(base));
    } else {
      const mastered = isWholeWordMastered || (mode === 'auto' && masteredWords.has(base));
      frag.appendChild(makeRubyNode(base, reading, mode === 'auto', mastered, interactivePeek));
    }
    last = RUBY_RE.lastIndex;
  }
  if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
  return frag;
}
