// Pure SM-2+/FSRS-lite SRS engine with Undo, Leech detection,
// strict monotonicity (Again < Hard <= Good < Easy), 365d cap, and anti-over-promotion.

import { addDays, todayISO } from './utils.js';

export const LEGACY_INTERVALS = [1, 3, 7, 15, 30, 60];
export const MAX_INTERVAL_DAYS = 365;

export function normalizeSRSRecord(rec, id, today = todayISO()) {
  if (!rec) {
    return {
      id,
      reps: 0,
      lapses: 0,
      ease: 2.5,
      interval: 0,
      due: today,
      right: 0,
      wrong: 0,
      lastReviewed: '',
      lastFailed: '',
      sessionPenalizedDate: '',
    };
  }
  const out = { ...rec };
  out.id = id || out.id;
  if (typeof out.ease !== 'number' || Number.isNaN(out.ease)) {
    const lv = out.level || 0;
    out.reps = lv;
    out.lapses = out.wrong || 0;
    out.ease = Math.max(1.5, Math.min(2.6, 2.5 - (out.wrong || 0) * 0.12));
    out.interval = lv > 0 ? LEGACY_INTERVALS[Math.min(lv - 1, LEGACY_INTERVALS.length - 1)] : 0;
  }
  if (typeof out.right !== 'number' || Number.isNaN(out.right)) out.right = 0;
  if (typeof out.wrong !== 'number' || Number.isNaN(out.wrong)) out.wrong = 0;
  if (typeof out.reps !== 'number' || Number.isNaN(out.reps)) out.reps = 0;
  if (typeof out.lapses !== 'number' || Number.isNaN(out.lapses)) out.lapses = 0;
  if (typeof out.interval !== 'number' || Number.isNaN(out.interval)) out.interval = 0;
  if (!out.due) out.due = today;
  if (typeof out.lastReviewed !== 'string') out.lastReviewed = '';
  if (typeof out.lastFailed !== 'string') out.lastFailed = '';
  if (typeof out.sessionPenalizedDate !== 'string') out.sessionPenalizedDate = '';
  return out;
}

/**
 * Computes the next interval in days for ratings 1=Again, 2=Hard, 3=Good, 4=Easy.
 * Guarantees strict monotonicity: Again (0) < Hard <= Good < Easy, capped at MAX_INTERVAL_DAYS.
 */
export function previewNextInterval(rec, rating, today = todayISO()) {
  const r = normalizeSRSRecord(rec, rec && rec.id, today);
  if (rating === 1) return 0;

  let hard;
  let good;
  let easy;

  if (r.reps === 0) {
    hard = 1;
    good = 2;
    easy = 5;
  } else if (r.reps === 1) {
    const base = Math.max(2, r.interval || 2);
    good = Math.max(5, Math.round(base * 1.8));
    hard = Math.min(good, Math.max(2, Math.round(base * 1.2)));
    easy = Math.max(good + 2, Math.round(base * 2.5));
  } else {
    const base = Math.max(1, r.interval || 1);
    hard = Math.max(base + 1, Math.round(base * 1.2));
    good = Math.max(hard, Math.round(base * r.ease));
    easy = Math.max(good + 1, Math.round(base * r.ease * 1.3));
  }

  const chosen = rating === 2 ? hard : rating === 3 ? good : easy;
  return Math.min(MAX_INTERVAL_DAYS, chosen);
}

export function fmtInterval(days) {
  if (days <= 0) return 'Hoje';
  if (days < 30) return `${days}d`;
  const m = Math.round((days / 30) * 10) / 10;
  return `${m}m`;
}

export function isLeech(rec) {
  if (!rec) return false;
  const total = (rec.right || 0) + (rec.wrong || 0);
  if ((rec.lapses || 0) >= 3 && (rec.wrong || 0) / Math.max(1, total) >= 0.35) return true;
  if ((rec.wrong || 0) >= 3 && (rec.wrong || 0) > (rec.right || 0)) return true;
  return false;
}

/**
 * Applies an explicit SRS card rating (1=Again, 2=Hard, 3=Good, 4=Easy).
 * Returns { rec, undoSnapshot } so the caller can support Undo cleanly.
 */
export function applySRSRating(state, itemIndex, canonicalId, rating, options = {}) {
  const today = options.today || todayISO();
  const ok = rating >= 2;
  const prevRec = canonicalId && state.srs[canonicalId] ? { ...state.srs[canonicalId] } : null;
  const undoSnapshot = {
    canonicalId,
    hadRec: !!prevRec,
    prevRec,
    prevStats: { right: state.stats.right || 0, wrong: state.stats.wrong || 0 },
    today,
    prevActivityToday: state.activity[today] || 0,
    prevDue: null,
  };

  if (ok) state.stats.right = (state.stats.right || 0) + 1;
  else state.stats.wrong = (state.stats.wrong || 0) + 1;
  state.activity[today] = (state.activity[today] || 0) + 1;

  if (!canonicalId || (itemIndex && !itemIndex[canonicalId])) {
    return { rec: null, undoSnapshot };
  }

  const rec = normalizeSRSRecord(state.srs[canonicalId], canonicalId, today);
  state.srs[canonicalId] = rec;
  const nextDays = previewNextInterval(rec, rating, today);

  if (rating === 1) {
    rec.wrong++;
    rec.lapses = (rec.lapses || 0) + 1;
    rec.reps = 0;
    rec.interval = 0;
    // Prevent intra-session ease-hell collapse: apply ease penalty at most once per day per item
    if (rec.sessionPenalizedDate !== today) {
      rec.ease = Math.max(1.3, +(rec.ease - 0.2).toFixed(2));
      rec.sessionPenalizedDate = today;
    }
    rec.due = today;
    rec.lastFailed = today;
    rec.lastReviewed = today;
  } else {
    rec.right++;
    rec.reps = (rec.reps || 0) + 1;
    rec.interval = Math.min(MAX_INTERVAL_DAYS, nextDays);
    if (rating === 2) {
      rec.ease = Math.max(1.3, +(rec.ease - 0.1).toFixed(2));
    } else if (rating === 3 && rec.ease < 2.5) {
      // Gentle recovery prevents permanent ease hell
      rec.ease = Math.min(2.5, +(rec.ease + 0.03).toFixed(2));
    } else if (rating === 4) {
      rec.ease = Math.min(2.8, +(rec.ease + 0.15).toFixed(2));
    }
    rec.due = addDays(today, rec.interval);
    rec.lastReviewed = today;
  }

  return { rec, undoSnapshot };
}

export function restoreUndoSnapshot(state, snapshot) {
  if (!snapshot) return false;
  if (snapshot.canonicalId) {
    if (snapshot.hadRec && snapshot.prevRec) {
      state.srs[snapshot.canonicalId] = { ...snapshot.prevRec };
    } else {
      delete state.srs[snapshot.canonicalId];
    }
  }
  if (snapshot.prevStats) {
    state.stats.right = snapshot.prevStats.right;
    state.stats.wrong = snapshot.prevStats.wrong;
  }
  if (snapshot.today) {
    if (snapshot.prevActivityToday <= 0) delete state.activity[snapshot.today];
    else state.activity[snapshot.today] = snapshot.prevActivityToday;
  }
  return true;
}

/**
 * Records a non-SRS exercise result (Lesson practice, Pairs, Listen Quiz, Dictation, Cloze).
 * Prevents same-day over-promotion:
 *   - Failures always mark the item due today and set `lastFailed = today`.
 *   - Successes only advance the SRS interval if the item is currently due today
 *     AND hasn't already been reviewed or failed today!
 */
export function recordPracticeResult(state, itemIndex, canonicalId, ok, today = todayISO()) {
  if (ok) state.stats.right = (state.stats.right || 0) + 1;
  else state.stats.wrong = (state.stats.wrong || 0) + 1;
  state.activity[today] = (state.activity[today] || 0) + 1;

  if (!canonicalId || (itemIndex && !itemIndex[canonicalId])) return null;

  const rec = normalizeSRSRecord(state.srs[canonicalId], canonicalId, today);
  state.srs[canonicalId] = rec;

  if (!ok) {
    rec.wrong++;
    rec.lapses = (rec.lapses || 0) + 1;
    rec.reps = 0;
    rec.interval = 0;
    if (rec.sessionPenalizedDate !== today) {
      rec.ease = Math.max(1.3, +(rec.ease - 0.15).toFixed(2));
      rec.sessionPenalizedDate = today;
    }
    rec.due = today;
    rec.lastFailed = today;
    rec.lastReviewed = today;
    return rec;
  }

  // Only promote if actually due today and NOT already reviewed or failed today
  if (rec.due <= today && rec.lastReviewed !== today && rec.lastFailed !== today) {
    rec.right++;
    rec.reps = (rec.reps || 0) + 1;
    rec.interval = Math.min(MAX_INTERVAL_DAYS, previewNextInterval({ ...rec, reps: Math.max(0, rec.reps - 1) }, 3, today));
    rec.due = addDays(today, rec.interval);
    rec.lastReviewed = today;
  } else {
    rec.right++;
  }
  return rec;
}

/**
 * Re-inserts a failed card 2–3 slots ahead in the queue instead of repeating it immediately.
 */
export function requeueAgain(queue, currentIdx, rec) {
  const next = queue.slice();
  const insertAt = Math.min(next.length, currentIdx + 3);
  next.splice(insertAt, 0, rec);
  return next;
}

export function seedLessonIntoSRS(state, lic, today = todayISO()) {
  let added = 0;
  (lic.items || []).concat(lic.words || []).forEach((it) => {
    if (!state.srs[it.id]) {
      state.srs[it.id] = normalizeSRSRecord(null, it.id, today);
      added++;
    }
  });
  return added;
}

const SURVIVAL_PHASES = new Set([3, 4, 5, 6, 8]);

/**
 * Progressive multimodal SRS stage selector (MosaLingua-inspired):
 *   reps 0   -> Recognize JP + auto-audio
 *   reps 1   -> Listen first (audio only until reveal)
 *   reps 2   -> Produce (PT -> JP recall)
 *   reps 3+  -> Active typing via IME (or mastery PT -> JP for kanji/grammar)
 */
export function getSRSCardStage(rec, item, srsMode = 'smart') {
  if (srsMode === 'classic' || !item) {
    return { stage: 'classic', label: 'Clássico (JP → PT)', kind: 'jp-to-pt', autoPlay: false };
  }
  const reps = (rec && rec.reps) || 0;
  if (reps === 0) {
    return { stage: 'recognize', label: 'Etapa 1 · Reconhecer + Áudio', kind: 'jp-to-pt', autoPlay: true };
  }
  if (reps === 1) {
    return { stage: 'listen', label: 'Etapa 2 · Ouvir primeiro', kind: 'audio-first', autoPlay: true };
  }
  if (reps === 2) {
    return { stage: 'produce', label: 'Etapa 3 · Lembrar (PT → JP)', kind: 'pt-to-jp', autoPlay: false };
  }
  const isTypable =
    (item.kind === 'vocab' && !!item.reading) ||
    (item.kind === 'kana' && !!item.text);
  if (isTypable) {
    return { stage: 'type', label: 'Etapa 4 · Escrita ativa (IME)', kind: 'type-ime', autoPlay: false };
  }
  return { stage: 'mastery', label: 'Etapa 4 · Domínio (PT → JP)', kind: 'pt-to-jp', autoPlay: false };
}

export function getDueItems(state, itemIndex, options = {}) {
  const today = options.today || todayISO();
  const level = options.level || 'all';
  const weakOnly = !!options.weakOnly;
  const survivalOnly = !!options.survivalOnly;
  const limit = options.limit || 0;

  let list = Object.keys(state.srs || {})
    .map((id) => normalizeSRSRecord(state.srs[id], id, today))
    .filter((r) => {
      const it = itemIndex[r.id];
      if (!it) return false;
      if (level !== 'all' && it.level !== level) return false;
      if (survivalOnly) {
        const isSurvivalPhase = SURVIVAL_PHASES.has(Number(it.phase));
        const isCoreN5N4 = (it.level === 'N5' || it.level === 'N4') && (it.kind === 'vocab' || it.kind === 'grammar');
        const isRoleplayPhrase = String(r.id).startsWith('custom:rp:');
        if (!isSurvivalPhase && !isCoreN5N4 && !isRoleplayPhrase) return false;
      }
      if (weakOnly) return isLeech(r) || (r.wrong || 0) > 0;
      return r.due <= today;
    })
    .sort((a, b) => {
      if (weakOnly) {
        return (
          (isLeech(b) ? 1 : 0) - (isLeech(a) ? 1 : 0) ||
          (b.wrong - a.wrong) ||
          (a.ease - b.ease)
        );
      }
      return (b.lapses - a.lapses) || (a.ease - b.ease) || (a.interval - b.interval);
    });

  if (limit > 0) list = list.slice(0, limit);
  return list;
}

export function getLevelProgress(state, lessons) {
  const levels = ['N5', 'N4', 'N3', 'N2', 'N1'];
  const map = {};
  levels.forEach((lv) => {
    map[lv] = { level: lv, totalLessons: 0, doneLessons: 0, totalItems: 0, masteredItems: 0, srsRight: 0, srsWrong: 0 };
  });

  lessons.forEach((lic) => {
    const slot = map[lic.level];
    if (!slot) return;
    slot.totalLessons++;
    if (state.lessons[lic.id] && state.lessons[lic.id].learned) slot.doneLessons++;
    (lic.items || []).concat(lic.words || []).forEach((it) => {
      slot.totalItems++;
      const rec = state.srs[it.id];
      if (rec) {
        if ((rec.interval || 0) >= 7 && (rec.reps || 0) >= 3) slot.masteredItems++;
        slot.srsRight += rec.right || 0;
        slot.srsWrong += rec.wrong || 0;
      }
    });
  });

  return levels.map((lv) => {
    const s = map[lv];
    const totalAns = s.srsRight + s.srsWrong;
    return {
      ...s,
      lessonPct: s.totalLessons ? Math.round((s.doneLessons / s.totalLessons) * 100) : 0,
      masteryPct: s.totalItems ? Math.round((s.masteredItems / s.totalItems) * 100) : 0,
      retentionPct: totalAns ? Math.round((s.srsRight / totalAns) * 100) : null,
    };
  });
}
