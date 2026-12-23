// Built-in Romaji -> Kana IME converter and mixed-script answer matcher.
// Pure conversion functions are DOM-free so Node unit tests can import them directly.

import { hiraToKata, kataToHira, normalizeJp } from './utils.js';

export const ROMAJI_MAP = {
  // 4-char & 3-char combinations
  xtsu: 'っ', ltsu: 'っ',
  kya: 'きゃ', kyu: 'きゅ', kyo: 'きょ',
  gya: 'ぎゃ', gyu: 'ぎゅ', gyo: 'ぎょ',
  sha: 'しゃ', shu: 'しゅ', sho: 'しょ', she: 'しぇ',
  sya: 'しゃ', syu: 'しゅ', syo: 'しょ',
  cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', che: 'ちぇ',
  tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ',
  cya: 'ちゃ', cyu: 'ちゅ', cyo: 'ちょ',
  nya: 'にゃ', nyu: 'にゅ', nyo: 'にょ',
  hya: 'ひゃ', hyu: 'ひゅ', hyo: 'ひょ',
  bya: 'びゃ', byu: 'びゅ', byo: 'びょ',
  pya: 'ぴゃ', pyu: 'ぴゅ', pyo: 'ぴょ',
  mya: 'みゃ', myu: 'みゅ', myo: 'みょ',
  rya: 'りゃ', ryu: 'りゅ', ryo: 'りょ',
  jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  dya: 'ぢゃ', dyu: 'ぢゅ', dyo: 'ぢょ',
  shi: 'し', chi: 'ち', tsu: 'つ',
  tsa: 'つぁ', tsi: 'つぃ', tse: 'つぇ', tso: 'つぉ',
  xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ',
  lya: 'ゃ', lyu: 'ゅ', lyo: 'ょ',
  // 2-char combinations
  ja: 'じゃ', ju: 'じゅ', jo: 'じょ', je: 'じぇ',
  fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ',
  va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ',
  ti: 'てぃ', di: 'でぃ', du: 'どぅ',
  wi: 'うぃ', we: 'うぇ',
  ka: 'か', ki: 'き', ku: 'く', ke: 'け', ko: 'こ',
  ga: 'が', gi: 'ぎ', gu: 'ぐ', ge: 'げ', go: 'ご',
  sa: 'さ', si: 'し', su: 'す', se: 'せ', so: 'そ',
  za: 'ざ', zi: 'じ', ji: 'じ', zu: 'ず', ze: 'ぜ', zo: 'ぞ',
  ta: 'た', tu: 'つ', te: 'て', to: 'と',
  da: 'だ', de: 'で', do: 'ど',
  na: 'な', ni: 'に', nu: 'ぬ', ne: 'ね', no: 'の',
  ha: 'は', hi: 'ひ', fu: 'ふ', hu: 'ふ', he: 'へ', ho: 'ほ',
  ba: 'ば', bi: 'び', bu: 'ぶ', be: 'べ', bo: 'ぼ',
  pa: 'ぱ', pi: 'ぴ', pu: 'ぷ', pe: 'ぺ', po: 'ぽ',
  ma: 'ま', mi: 'み', mu: 'む', me: 'め', mo: 'も',
  ya: 'や', yu: 'ゆ', yo: 'よ',
  ra: 'ら', ri: 'り', ru: 'る', re: 'れ', ro: 'ろ',
  wa: 'わ', wo: 'を',
  xa: 'ぁ', xi: 'ぃ', xu: 'ぅ', xe: 'ぇ', xo: 'ぉ',
  la: 'ぁ', li: 'ぃ', lu: 'ぅ', le: 'ぇ', lo: 'ぉ',
  // 1-char vowels & syllabic n
  a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お',
  nn: 'ん',
};

const KEYS = Object.keys(ROMAJI_MAP).sort((a, b) => b.length - a.length);
const VOWELS = new Set(['a', 'i', 'u', 'e', 'o']);

/**
 * Converts ASCII romaji inside `str` into hiragana (or katakana when `targetScript === 'katakana'`).
 * Always maps `-` -> `ー` across hiragana, katakana, and mixed modes so loanwords always type cleanly.
 */
export function convertRomaji(str, targetScript = 'hiragana', commitTrailingN = false) {
  const toTarget = (kana) => (targetScript === 'katakana' ? hiraToKata(kana) : kana);
  const src = String(str || '');
  let out = '';
  let i = 0;

  while (i < src.length) {
    const raw = src[i];
    const ch = raw.toLowerCase();

    // Non-ASCII characters (already kana/kanji/punctuation) pass straight through
    if (raw.charCodeAt(0) > 127) {
      out += raw;
      i++;
      continue;
    }

    // Long vowel mark works in ALL modes (hiragana, katakana, mixed)
    if (ch === '-') {
      out += 'ー';
      i++;
      continue;
    }

    // Apostrophe explicitly commits pending 'n'
    if (ch === "'" && i > 0 && src[i - 1].toLowerCase() === 'n') {
      i++;
      continue;
    }

    // Geminate `tch` -> `っ` + `ch...` (e.g. matcha -> まっちゃ)
    if (ch === 't' && i + 2 < src.length && src[i + 1].toLowerCase() === 'c' && src[i + 2].toLowerCase() === 'h') {
      out += toTarget('っ');
      i++;
      continue;
    }

    // Double consonant (except 'n' which is handled below) -> small tsu
    if (
      i + 1 < src.length &&
      /[bcdfghjklmpqrstvwxyz]/.test(ch) &&
      ch !== 'n' &&
      src[i + 1].toLowerCase() === ch
    ) {
      out += toTarget('っ');
      i++;
      continue;
    }

    // Syllabic 'n'
    if (ch === 'n') {
      const next = i + 1 < src.length ? src[i + 1].toLowerCase() : '';
      if (next === 'n') {
        out += toTarget('ん');
        i += 2;
        continue;
      }
      if (next && !VOWELS.has(next) && next !== 'y' && /^[a-z]$/.test(next)) {
        out += toTarget('ん');
        i++;
        continue;
      }
      if (next === "'") {
        out += toTarget('ん');
        i += 2;
        continue;
      }
      if (next && !/[a-z]/.test(next)) {
        out += toTarget('ん');
        i++;
        continue;
      }
      if (!next && commitTrailingN) {
        out += toTarget('ん');
        i++;
        continue;
      }
    }

    let matched = null;
    for (let k = 0; k < KEYS.length; k++) {
      const key = KEYS[k];
      if (src.slice(i, i + key.length).toLowerCase() === key) {
        matched = key;
        break;
      }
    }

    if (matched) {
      out += toTarget(ROMAJI_MAP[matched]);
      i += matched.length;
    } else {
      out += raw;
      i++;
    }
  }
  return out;
}

/**
 * Checks whether a user's typed answer matches expected plain/reading text.
 * Supports:
 * - Exact kanji match (for native OS Japanese IME users)
 * - Exact kana match
 * - Kana-script-insensitive match for `mixed` / `hiragana` items (fixes トイレはどこですか loops!)
 */
export function matchReadingAnswer(typed, expectedPlain, expectedReading, targetScript = 'hiragana') {
  const normTyped = normalizeJp(typed);
  if (!normTyped) return { ok: false, wrongScript: false };

  const normPlain = normalizeJp(expectedPlain);
  const normRead = normalizeJp(expectedReading || expectedPlain);
  const converted = normalizeJp(convertRomaji(typed, targetScript, true));
  const convertedHira = kataToHira(converted);
  const typedHira = kataToHira(normTyped);
  const readHira = kataToHira(normRead);
  const plainHira = kataToHira(normPlain);

  // Strict script check ONLY when the entire expected target is pure katakana or pure hiragana
  const expectPureKata = /^[\u30a0-\u30ffー]+$/.test(normRead) && targetScript === 'katakana';
  const expectPureHira = /^[\u3040-\u309fー]+$/.test(normRead) && targetScript === 'hiragana';

  if (normTyped === normPlain || normTyped === normRead || converted === normRead || converted === normPlain) {
    return { ok: true, wrongScript: false };
  }

  if (expectPureKata) {
    if (typedHira === readHira || convertedHira === readHira) {
      return { ok: false, wrongScript: true, expectedScript: 'katakana' };
    }
    return { ok: false, wrongScript: false };
  }

  if (expectPureHira) {
    const typedIsKata = /^[\u30a0-\u30ffー]+$/.test(normTyped) && normTyped !== normRead;
    if (typedIsKata && (typedHira === readHira || convertedHira === readHira)) {
      return { ok: false, wrongScript: true, expectedScript: 'hiragana' };
    }
  }

  // Mixed script or kanji words: accept equivalent hiragana/katakana reading
  if (convertedHira === readHira || typedHira === readHira || typedHira === plainHira || convertedHira === plainHira) {
    return { ok: true, wrongScript: false };
  }

  return { ok: false, wrongScript: false };
}

/**
 * Attaches the built-in Romaji -> Kana IME to an `<input>`.
 * Guards against active OS native Japanese IME composition (`compositionstart`/`compositionend`)
 * and preserves cursor position during mid-string edits.
 */
export function attachIME(input, getScript) {
  let composing = false;

  const transform = (commitN) => {
    const script = typeof getScript === 'function' ? getScript() : getScript || 'hiragana';
    const prev = input.value;
    const selStart = typeof input.selectionStart === 'number' ? input.selectionStart : prev.length;
    const before = prev.slice(0, selStart);
    const after = prev.slice(selStart);
    const nextBefore = convertRomaji(before, script, commitN);
    const nextAfter = commitN ? convertRomaji(after, script, true) : after;
    const nextVal = nextBefore + nextAfter;
    if (nextVal !== prev) {
      input.value = nextVal;
      try {
        input.setSelectionRange(nextBefore.length, nextBefore.length);
      } catch {
        // ignore selection errors on unsupported input types
      }
    }
  };

  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    transform(false);
  });
  input.addEventListener('input', () => {
    if (composing) return;
    transform(false);
  });
  input.addEventListener('blur', () => {
    if (!composing) transform(true);
  });
}
