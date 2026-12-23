// Pure geometric SVG path parser and stroke-order evaluator for KanjiVG (0..109 space).
// Zero DOM dependency so Node unit tests can validate every single offline character!

import { todayISO } from './utils.js';

const CMD_RE = /[MmLlHhVvCcSsQqZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;

function cubicAt(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  return [
    mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
    mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1],
  ];
}

function quadAt(p0, p1, p2, t) {
  const mt = 1 - t;
  return [
    mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
    mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
  ];
}

function dist(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.hypot(dx, dy);
}

export function polylineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
  return len;
}

/**
 * Parses an SVG path `d` attribute (supporting M/m, L/l, H/h, V/v, C/c, S/s, Q/q, Z/z,
 * compact negative/decimal tokens, and implicit chained coordinate tuples) into polylines.
 */
export function parseSvgPathToPolylines(d) {
  const tokens = String(d || '').match(CMD_RE) || [];
  const polylines = [];
  let current = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrl = null;
  let lastCmd = '';
  let i = 0;

  const isCmd = (tok) => /^[MmLlHhVvCcSsQqZz]$/.test(tok);
  const nextNum = () => parseFloat(tokens[i++]);
  const hasNum = () => i < tokens.length && !isCmd(tokens[i]);

  let cmd = '';
  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
    } else if (!cmd) {
      break;
    }

    if (cmd === 'M' || cmd === 'm') {
      if (current.length) polylines.push(current);
      const x = cmd === 'm' ? cx + nextNum() : nextNum();
      const y = cmd === 'm' ? cy + nextNum() : nextNum();
      cx = x; cy = y; sx = x; sy = y;
      current = [[cx, cy]];
      lastCtrl = null;
      lastCmd = cmd;
      // Subsequent pairs after M/m are treated as implicit L/l
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      while (hasNum()) {
        const x = cmd === 'l' ? cx + nextNum() : nextNum();
        const y = cmd === 'l' ? cy + nextNum() : nextNum();
        cx = x; cy = y;
        current.push([cx, cy]);
        lastCtrl = null;
        lastCmd = cmd;
      }
    } else if (cmd === 'H' || cmd === 'h') {
      while (hasNum()) {
        cx = cmd === 'h' ? cx + nextNum() : nextNum();
        current.push([cx, cy]);
        lastCtrl = null;
        lastCmd = cmd;
      }
    } else if (cmd === 'V' || cmd === 'v') {
      while (hasNum()) {
        cy = cmd === 'v' ? cy + nextNum() : nextNum();
        current.push([cx, cy]);
        lastCtrl = null;
        lastCmd = cmd;
      }
    } else if (cmd === 'C' || cmd === 'c') {
      while (hasNum()) {
        const p0 = [cx, cy];
        const x1 = cmd === 'c' ? cx + nextNum() : nextNum();
        const y1 = cmd === 'c' ? cy + nextNum() : nextNum();
        const x2 = cmd === 'c' ? cx + nextNum() : nextNum();
        const y2 = cmd === 'c' ? cy + nextNum() : nextNum();
        const x = cmd === 'c' ? cx + nextNum() : nextNum();
        const y = cmd === 'c' ? cy + nextNum() : nextNum();
        const steps = 10;
        for (let s = 1; s <= steps; s++) {
          current.push(cubicAt(p0, [x1, y1], [x2, y2], [x, y], s / steps));
        }
        lastCtrl = [x2, y2];
        cx = x; cy = y;
        lastCmd = cmd;
      }
    } else if (cmd === 'S' || cmd === 's') {
      while (hasNum()) {
        const p0 = [cx, cy];
        let x1 = cx;
        let y1 = cy;
        if (lastCtrl && /[CcSs]/.test(lastCmd)) {
          x1 = 2 * cx - lastCtrl[0];
          y1 = 2 * cy - lastCtrl[1];
        }
        const x2 = cmd === 's' ? cx + nextNum() : nextNum();
        const y2 = cmd === 's' ? cy + nextNum() : nextNum();
        const x = cmd === 's' ? cx + nextNum() : nextNum();
        const y = cmd === 's' ? cy + nextNum() : nextNum();
        const steps = 10;
        for (let s = 1; s <= steps; s++) {
          current.push(cubicAt(p0, [x1, y1], [x2, y2], [x, y], s / steps));
        }
        lastCtrl = [x2, y2];
        cx = x; cy = y;
        lastCmd = cmd;
      }
    } else if (cmd === 'Q' || cmd === 'q') {
      while (hasNum()) {
        const p0 = [cx, cy];
        const x1 = cmd === 'q' ? cx + nextNum() : nextNum();
        const y1 = cmd === 'q' ? cy + nextNum() : nextNum();
        const x = cmd === 'q' ? cx + nextNum() : nextNum();
        const y = cmd === 'q' ? cy + nextNum() : nextNum();
        const steps = 8;
        for (let s = 1; s <= steps; s++) {
          current.push(quadAt(p0, [x1, y1], [x, y], s / steps));
        }
        lastCtrl = [x1, y1];
        cx = x; cy = y;
        lastCmd = cmd;
      }
    } else if (cmd === 'Z' || cmd === 'z') {
      if (current.length) current.push([sx, sy]);
      cx = sx; cy = sy;
      lastCtrl = null;
      lastCmd = cmd;
      cmd = '';
    } else {
      break;
    }
  }
  if (current.length) polylines.push(current);
  return polylines;
}

export function resamplePolyline(points, numPoints = 24) {
  if (!points || !points.length) return [];
  if (points.length === 1) return Array.from({ length: numPoints }, () => [points[0][0], points[0][1]]);
  const totalLen = polylineLength(points);
  if (totalLen <= 0.0001) return Array.from({ length: numPoints }, () => [points[0][0], points[0][1]]);

  const step = totalLen / (numPoints - 1);
  const out = [[points[0][0], points[0][1]]];
  let acc = 0;
  let idx = 1;
  let prev = points[0];

  while (idx < points.length && out.length < numPoints - 1) {
    const cur = points[idx];
    const segLen = dist(prev, cur);
    if (acc + segLen >= step) {
      const ratio = segLen > 0 ? (step - acc) / segLen : 0;
      const nx = prev[0] + (cur[0] - prev[0]) * ratio;
      const ny = prev[1] + (cur[1] - prev[1]) * ratio;
      const pt = [nx, ny];
      out.push(pt);
      prev = pt;
      acc = 0;
    } else {
      acc += segLen;
      prev = cur;
      idx++;
    }
  }
  while (out.length < numPoints) {
    const last = points[points.length - 1];
    out.push([last[0], last[1]]);
  }
  return out;
}

export function sampleSvgPath(d, numPoints = 24) {
  const polys = parseSvgPathToPolylines(d);
  const flat = polys.flat();
  return resamplePolyline(flat, numPoints);
}

export function normalizeUserStroke(canvasPoints, canvasSize, numPoints = 24) {
  const scale = 109 / Math.max(1, canvasSize);
  const kvgPts = (canvasPoints || []).map(([x, y]) => [x * scale, y * scale]);
  return resamplePolyline(kvgPts, numPoints);
}

/**
 * Evaluates a user stroke (in 0..109 KanjiVG coordinates) against the target resampled polyline.
 * Returns { ok, score, reason: 'ok' | 'too_short' | 'reversed' | 'wrong_start' | 'wrong_shape', feedback }.
 */
export function evaluateStroke(userPointsInKvg, targetPolyline) {
  if (!userPointsInKvg || !userPointsInKvg.length || !targetPolyline || !targetPolyline.length) {
    return { ok: false, score: 0, reason: 'too_short', feedback: 'Desenhe um traço completo sobre a guia.' };
  }
  const N = Math.min(userPointsInKvg.length, targetPolyline.length);
  const userLen = polylineLength(userPointsInKvg);
  const targetLen = polylineLength(targetPolyline);

  if (targetLen >= 12 && userLen < 5) {
    return { ok: false, score: 0, reason: 'too_short', feedback: 'Traço muito curto — tente desenhar o traço inteiro.' };
  }

  let fwdSum = 0;
  let revSum = 0;
  for (let i = 0; i < N; i++) {
    fwdSum += dist(userPointsInKvg[i], targetPolyline[i]);
    revSum += dist(userPointsInKvg[i], targetPolyline[N - 1 - i]);
  }
  const fwdDist = fwdSum / N;
  const revDist = revSum / N;
  const startDist = dist(userPointsInKvg[0], targetPolyline[0]);
  const endDist = dist(userPointsInKvg[N - 1], targetPolyline[N - 1]);

  // Direction cosine between overall start->end vectors
  const udx = userPointsInKvg[N - 1][0] - userPointsInKvg[0][0];
  const udy = userPointsInKvg[N - 1][1] - userPointsInKvg[0][1];
  const tdx = targetPolyline[N - 1][0] - targetPolyline[0][0];
  const tdy = targetPolyline[N - 1][1] - targetPolyline[0][1];
  const uMag = Math.hypot(udx, udy);
  const tMag = Math.hypot(tdx, tdy);
  const cosSim = uMag > 1 && tMag > 1 ? (udx * tdx + udy * tdy) / (uMag * tMag) : 1;

  if (targetLen >= 12 && (revDist + 4 < fwdDist || (cosSim < -0.35 && revDist < 38))) {
    return {
      ok: false,
      score: Math.max(0, Math.round(40 - revDist * 0.5)),
      reason: 'reversed',
      feedback: 'Direção invertida! Comece no ponto numerado e siga o sentido do traço.',
    };
  }

  if (startDist > 30) {
    return {
      ok: false,
      score: Math.max(0, Math.round(55 - startDist * 0.5)),
      reason: 'wrong_start',
      feedback: 'Comece mais perto do ponto inicial numerado.',
    };
  }

  if (fwdDist > 26 || endDist > 34) {
    return {
      ok: false,
      score: Math.max(0, Math.round(60 - fwdDist * 0.8)),
      reason: 'wrong_shape',
      feedback: 'Formato ou ordem diferente do traço esperado.',
    };
  }

  const score = Math.round(Math.max(60, Math.min(100, 100 - fwdDist * 1.4)));
  return {
    ok: true,
    score,
    reason: 'ok',
    feedback: score >= 88 ? 'Excelente traço!' : 'Traço correto!',
  };
}

export function recordWriteResult(state, ch, ok, perfect = false, today = todayISO()) {
  if (!state.writeStats) state.writeStats = {};
  const slot = state.writeStats[ch] || { attempts: 0, mistakes: 0, mastered: 0, lastAt: '' };
  slot.attempts++;
  if (!ok) slot.mistakes++;
  else if (perfect) slot.mastered++;
  slot.lastAt = today;
  state.writeStats[ch] = slot;
  state.activity[today] = (state.activity[today] || 0) + 1;
  return slot;
}

export function getWeakWriteChars(state, availableChars = null) {
  const stats = (state && state.writeStats) || {};
  return Object.keys(stats)
    .filter((ch) => {
      if (availableChars && !availableChars[ch]) return false;
      const s = stats[ch];
      return s && (s.mistakes || 0) > 0;
    })
    .sort((a, b) => (stats[b].mistakes || 0) - (stats[a].mistakes || 0));
}
