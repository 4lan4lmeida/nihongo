// Write It! Japanese-inspired Guided Stroke Validator (100% offline KanjiVG for 268 Kana & N5-N1 Kanji).
// Modes: Guiado (start point + soft guide), Teste (hidden guide; hint after 2 misses), Livre (free draw).

import { makeAudioBtn, speak } from '../audio.js';
import { getState, saveState } from '../state.js';
import {
  evaluateStroke,
  getWeakWriteChars,
  normalizeUserStroke,
  recordWriteResult,
  sampleSvgPath,
} from '../stroke-eval.js';
import { $, el, haptic, toPlain } from '../utils.js';

let traceAnimTimers = [];
let traceRedrawFn = null;

export function stopTraceTimers() {
  traceAnimTimers.forEach((t) => clearTimeout(t));
  traceAnimTimers = [];
}

export function refreshTraceTheme() {
  if (traceRedrawFn) traceRedrawFn();
}

export function initTrace(ctx, opts = {}) {
  stopTraceTimers();
  const area = $('write-trace-area');
  const state = getState();
  area.textContent = '';

  const offlineChars = (ctx.strokesOffline && ctx.strokesOffline.chars) || {};
  const charMetaMap = {};
  const getLessonChars = (lic) => {
    const out = [];
    (lic.items || []).forEach((it) => {
      const ch = toPlain(it.text).trim();
      if (ch.length === 1 && !['っ', 'ッ', 'ー'].includes(ch)) {
        const meta = { ch, meaning: it.meaning || it.sound || '', reading: it.reading || '' };
        charMetaMap[ch] = meta;
        out.push(meta);
      }
    });
    return out;
  };
  const drawableLessons = ctx.course.lessons.filter(
    (l) => (l.kind === 'kanji' || l.kind === 'kana') && getLessonChars(l).length > 0
  );

  // Mode selector: Guiado | Teste | Livre
  let traceMode = 'guided'; // 'guided' | 'test' | 'free'
  const modeSeg = el('div', 'segmented');
  modeSeg.setAttribute('role', 'group');
  modeSeg.setAttribute('aria-label', 'Modo de treino de escrita');
  const modeBtns = [
    ['guided', 'Guiado'],
    ['test', 'Sem guia'],
    ['free', 'Livre'],
  ].map(([id, lbl]) => {
    const b = el('button', id === traceMode ? 'active' : '', lbl);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(id === traceMode));
    b.addEventListener('click', () => {
      traceMode = id;
      modeBtns.forEach((bx) => {
        const on = bx.dataset.mode === id;
        bx.classList.toggle('active', on);
        bx.setAttribute('aria-pressed', String(on));
      });
      resetCharAttempt();
    });
    b.dataset.mode = id;
    modeSeg.appendChild(b);
    return b;
  });
  area.appendChild(modeSeg);

  // Dropdown (includes personalized weak-characters review queue when errors exist)
  const selLes = el('select');
  selLes.setAttribute('aria-label', 'Escolher lição ou revisão de traços');
  const weakList = getWeakWriteChars(state, offlineChars);
  if (weakList.length > 0) {
    const oWeak = el('option', null, `Revisão personalizada (${weakList.length} com erro)`);
    oWeak.value = '__review__';
    selLes.appendChild(oWeak);
  }
  drawableLessons.forEach((l) => {
    const o = el('option', null, `${l.level} · ${l.title}`);
    o.value = l.id;
    selLes.appendChild(o);
  });
  if (opts.mode === 'review' && weakList.length > 0) selLes.value = '__review__';

  const fRow = el('div', 'tool-filters');
  fRow.appendChild(selLes);
  area.appendChild(fRow);

  let chars = [];
  let cIdx = 0;
  let paths = []; // array of SVG `d` strings
  let sampled = []; // array of resampled 24-pt polylines in 0..109
  let completedCount = 0;
  let missStreak = 0;
  let hadMistakeOnChar = false;
  let hintActive = false;
  let freeStrokes = [];
  let currentStroke = null;
  let charDone = false;

  const wrap = el('div', 'draw-wrap');
  const titleLbl = el('div', 'meaning');
  const subLbl = el('p', 'small muted');
  const progRow = el('div', 'row between');
  progRow.style.margin = '4px 0';
  const strokeCounter = el('span', 'badge info num', 'Traço 0/0');
  const statusPill = el('span', 'small muted', 'Desenhe o traço 1');
  statusPill.setAttribute('aria-live', 'polite');
  progRow.appendChild(strokeCounter);
  progRow.appendChild(statusPill);

  const stage = el('div', 'canvas-stage');
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.id = 'kvg-overlay';
  svg.setAttribute('viewBox', '0 0 109 109');
  const canvas = el('canvas');
  canvas.id = 'trace-canvas';
  canvas.width = 640;
  canvas.height = 640;
  stage.appendChild(svg);
  stage.appendChild(canvas);

  const fbBox = el('div');
  fbBox.setAttribute('aria-live', 'polite');

  const nav = el('div', 'row center');
  const bPrev = el('button', 'secondary', '←');
  bPrev.type = 'button';
  bPrev.setAttribute('aria-label', 'Caractere anterior');
  const bAnim = el('button', 'secondary', 'Animar');
  bAnim.type = 'button';
  const bAudio = el('button', 'audio-btn', 'Ouvir');
  bAudio.type = 'button';
  const bNext = el('button', 'primary', '→');
  bNext.type = 'button';
  bNext.setAttribute('aria-label', 'Próximo caractere');
  nav.appendChild(bPrev);
  nav.appendChild(bAnim);
  nav.appendChild(bAudio);
  nav.appendChild(bNext);

  const tools = el('div', 'row center');
  const bUndo = el('button', 'secondary', 'Desfazer');
  bUndo.type = 'button';
  const bClear = el('button', 'secondary', 'Reiniciar letra');
  bClear.type = 'button';
  tools.appendChild(bUndo);
  tools.appendChild(bClear);

  const attrib = el('p', 'muted small');
  attrib.style.fontSize = '0.78rem';
  attrib.style.marginTop = '8px';
  attrib.textContent = 'Ordem de traços offline: KanjiVG (CC BY-SA 3.0 · Ulrich Apel).';

  wrap.appendChild(titleLbl);
  wrap.appendChild(subLbl);
  wrap.appendChild(progRow);
  wrap.appendChild(stage);
  wrap.appendChild(fbBox);
  wrap.appendChild(nav);
  wrap.appendChild(tools);
  wrap.appendChild(attrib);
  area.appendChild(wrap);

  const g = canvas.getContext('2d');

  const redrawCanvas = () => {
    g.clearRect(0, 0, canvas.width, canvas.height);
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#222';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = ink;
    g.lineWidth = 18;
    const drawList = traceMode === 'free' ? freeStrokes : currentStroke ? [currentStroke] : [];
    drawList.forEach((pts) => {
      if (!pts.length) return;
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.stroke();
    });
  };

  const setStatus = (msg, kind = '') => {
    fbBox.textContent = '';
    if (!msg) return;
    if (kind === 'ok' || kind === 'err' || kind === 'soft') {
      fbBox.appendChild(el('div', `feedback ${kind}`, msg));
    }
  };

  const updateCounter = () => {
    const total = paths.length;
    if (traceMode === 'free') {
      strokeCounter.textContent = `Livre · ${total} traços`;
      statusPill.textContent = 'Desenhe livremente';
      return;
    }
    if (charDone && total > 0) {
      strokeCounter.textContent = `Concluído ${total}/${total}`;
      statusPill.textContent = 'Letra concluída!';
    } else if (total > 0) {
      strokeCounter.textContent = `Traço ${completedCount}/${total}`;
      statusPill.textContent = `Desenhe o traço ${completedCount + 1}`;
    } else {
      strokeCounter.textContent = 'Sem guia vetorial';
      statusPill.textContent = 'Modo livre';
    }
  };

  const renderOverlay = (animateAll = false, animateOnlyIdx = -1) => {
    stopTraceTimers();
    svg.textContent = '';
    const lineCol = getComputedStyle(document.documentElement).getPropertyValue('--line').trim() || '#ccc';
    const guideCol = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#888';
    const accentCol = getComputedStyle(document.documentElement).getPropertyValue('--ai').trim() || '#1d4d8f';
    const accentSolid = getComputedStyle(document.documentElement).getPropertyValue('--ai-solid').trim() || '#1d4d8f';
    const okCol = getComputedStyle(document.documentElement).getPropertyValue('--matcha').trim() || '#215c1d';

    // Reference grid crosshair
    [[54.5, 0, 54.5, 109], [0, 54.5, 109, 54.5]].forEach(([x1, y1, x2, y2]) => {
      const ln = document.createElementNS(NS, 'line');
      ln.setAttribute('x1', x1); ln.setAttribute('y1', y1);
      ln.setAttribute('x2', x2); ln.setAttribute('y2', y2);
      ln.setAttribute('stroke', lineCol); ln.setAttribute('stroke-dasharray', '3 3');
      ln.setAttribute('stroke-width', '0.8');
      svg.appendChild(ln);
    });

    const cur = chars[cIdx];
    if (!cur) return;

    if (!paths.length) {
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', '54.5'); t.setAttribute('y', '78');
      t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '74');
      t.setAttribute('fill', lineCol); t.setAttribute('opacity', '0.6');
      t.textContent = cur.ch;
      svg.appendChild(t);
      return;
    }

    // 1. Background faint guide (shown in guided/free modes, hidden in test mode unless hint triggered)
    const showBgGuide = traceMode === 'guided' || traceMode === 'free' || animateAll;
    if (showBgGuide) {
      paths.forEach((d) => {
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', guideCol);
        p.setAttribute('stroke-opacity', '0.24');
        p.setAttribute('stroke-width', '4');
        p.setAttribute('stroke-linecap', 'round');
        svg.appendChild(p);
      });
    }

    // 2. Completed strokes locked in matcha green
    if (traceMode !== 'free' && !animateAll) {
      for (let i = 0; i < completedCount; i++) {
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', paths[i]);
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', okCol);
        p.setAttribute('stroke-width', '4.6');
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(p);
      }
    }

    // 3. Full sequential animation
    if (animateAll) {
      const nodes = paths.map((d) => {
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', d);
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', accentCol);
        p.setAttribute('stroke-width', '4.4');
        p.setAttribute('stroke-linecap', 'round');
        svg.appendChild(p);
        const len = p.getTotalLength();
        p.style.strokeDasharray = `${len}`;
        p.style.strokeDashoffset = `${len}`;
        p.style.transition = 'none';
        return { p, len };
      });
      nodes.forEach((node, i) => {
        const timer = setTimeout(() => {
          node.p.style.transition = 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)';
          node.p.style.strokeDashoffset = '0';
        }, i * 500 + 60);
        traceAnimTimers.push(timer);
      });
      return;
    }

    // 4. Current stroke hint: numbered start point circle (+ stroke path when guided or hintActive)
    if (traceMode !== 'free' && completedCount < paths.length) {
      const poly = sampled[completedCount];
      const showCurrentStrokeLine = traceMode === 'guided' || hintActive || animateOnlyIdx === completedCount;
      if (showCurrentStrokeLine) {
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', paths[completedCount]);
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', accentCol);
        p.setAttribute('stroke-opacity', animateOnlyIdx === completedCount ? '0.95' : '0.45');
        p.setAttribute('stroke-width', '4');
        p.setAttribute('stroke-dasharray', animateOnlyIdx === completedCount ? 'none' : '2 3');
        p.setAttribute('stroke-linecap', 'round');
        svg.appendChild(p);
        if (animateOnlyIdx === completedCount) {
          const len = p.getTotalLength();
          p.style.strokeDasharray = `${len}`;
          p.style.strokeDashoffset = `${len}`;
          const t = setTimeout(() => {
            p.style.transition = 'stroke-dashoffset 480ms ease-out';
            p.style.strokeDashoffset = '0';
          }, 40);
          traceAnimTimers.push(t);
        }
      }

      if (poly && poly.length && (traceMode === 'guided' || hintActive)) {
        const startPt = poly[0];
        const grp = document.createElementNS(NS, 'g');
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', String(startPt[0]));
        dot.setAttribute('cy', String(startPt[1]));
        dot.setAttribute('r', '5.6');
        dot.setAttribute('fill', accentSolid);
        grp.appendChild(dot);
        const num = document.createElementNS(NS, 'text');
        num.setAttribute('x', String(startPt[0]));
        num.setAttribute('y', String(startPt[1] + 2.3));
        num.setAttribute('text-anchor', 'middle');
        num.setAttribute('font-size', '6.6');
        num.setAttribute('font-weight', '800');
        num.setAttribute('fill', '#fff');
        num.textContent = String(completedCount + 1);
        grp.appendChild(num);
        svg.appendChild(grp);
      }
    }
  };

  traceRedrawFn = () => {
    redrawCanvas();
    renderOverlay(false);
  };

  const resetCharAttempt = () => {
    stopTraceTimers();
    completedCount = 0;
    missStreak = 0;
    hadMistakeOnChar = false;
    hintActive = false;
    charDone = false;
    freeStrokes = [];
    currentStroke = null;
    setStatus('');
    redrawCanvas();
    renderOverlay(false);
    updateCounter();
  };

  const loadChar = async () => {
    stopTraceTimers();
    const cur = chars[cIdx];
    if (!cur) return;
    titleLbl.textContent = `${cur.ch} (${cIdx + 1}/${chars.length}) · ${cur.meaning}`;
    subLbl.textContent = cur.reading ? `Leitura: ${cur.reading}` : 'Siga a ordem dos traços.';
    paths = Array.isArray(offlineChars[cur.ch]) ? offlineChars[cur.ch].slice() : [];
    sampled = paths.map((d) => sampleSvgPath(d, 24));
    resetCharAttempt();

    // Online fallback ONLY if character wasn't bundled offline
    if (!paths.length) {
      const code = cur.ch.codePointAt(0).toString(16).padStart(5, '0');
      try {
        const resp = await fetch(`https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/${code}.svg`);
        if (resp.ok) {
          const txt = await resp.text();
          const doc = new DOMParser().parseFromString(txt, 'image/svg+xml');
          paths = Array.from(doc.querySelectorAll('path')).map((p) => p.getAttribute('d')).filter(Boolean);
          sampled = paths.map((d) => sampleSvgPath(d, 24));
          resetCharAttempt();
        }
      } catch {
        // offline fallback keeps faint text guide
      }
    }
  };

  const loadLesson = () => {
    if (selLes.value === '__review__') {
      const weak = getWeakWriteChars(state, offlineChars);
      chars = weak.map((ch) => charMetaMap[ch] || { ch, meaning: 'Revisão de traços', reading: '' });
    } else {
      const lic = drawableLessons.find((l) => l.id === selLes.value) || drawableLessons[0];
      if (!lic) return;
      chars = getLessonChars(lic);
    }
    cIdx = 0;
    loadChar();
  };

  const getPos = (ev) => {
    const r = canvas.getBoundingClientRect();
    return [((ev.clientX - r.left) / r.width) * canvas.width, ((ev.clientY - r.top) / r.height) * canvas.height];
  };

  canvas.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary) return;
    ev.preventDefault();
    if (traceMode !== 'free' && charDone) return;
    currentStroke = [getPos(ev)];
    if (traceMode === 'free') freeStrokes.push(currentStroke);
    redrawCanvas();
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (!currentStroke || !ev.isPrimary) return;
    currentStroke.push(getPos(ev));
    redrawCanvas();
  });

  const endStroke = () => {
    if (!currentStroke) return;
    const pts = currentStroke;
    currentStroke = null;
    if (traceMode === 'free' || !paths.length) {
      redrawCanvas();
      return;
    }

    const userNorm = normalizeUserStroke(pts, canvas.width, 24);
    const targetPoly = sampled[completedCount];
    const result = evaluateStroke(userNorm, targetPoly);
    redrawCanvas(); // clear raw ink; valid stroke snaps to green SVG overlay

    const cur = chars[cIdx];
    if (result.ok) {
      haptic('ok');
      completedCount++;
      missStreak = 0;
      hintActive = false;
      if (completedCount >= paths.length) {
        charDone = true;
        recordWriteResult(state, cur.ch, true, !hadMistakeOnChar);
        saveState();
        setStatus(
          !hadMistakeOnChar
            ? `Perfeito! Todos os ${paths.length} traços de「${cur.ch}」corretos de primeira!`
            : `「${cur.ch}」concluído! Agendado na revisão personalizada para reforço.`,
          'ok'
        );
        speak(cur.ch, false);
      } else {
        setStatus(`${result.feedback} (${result.score}%)`, 'ok');
      }
      renderOverlay(false);
      updateCounter();
    } else {
      haptic('err');
      missStreak++;
      hadMistakeOnChar = true;
      recordWriteResult(state, cur.ch, false, false);
      saveState();
      if (missStreak >= 2) {
        hintActive = true;
        setStatus(`${result.feedback} Dica animada do traço ${completedCount + 1}.`, 'soft');
        renderOverlay(false, completedCount);
      } else {
        setStatus(result.feedback, 'err');
        renderOverlay(false);
      }
      updateCounter();
    }
  };

  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);

  bPrev.addEventListener('click', () => { if (chars.length) { cIdx = (cIdx - 1 + chars.length) % chars.length; loadChar(); } });
  bNext.addEventListener('click', () => { if (chars.length) { cIdx = (cIdx + 1) % chars.length; loadChar(); } });
  bAnim.addEventListener('click', () => renderOverlay(true));
  bAudio.addEventListener('click', () => { if (chars[cIdx]) speak(chars[cIdx].ch, false); });
  bUndo.addEventListener('click', () => {
    if (traceMode === 'free') { freeStrokes.pop(); redrawCanvas(); }
    else if (completedCount > 0) { completedCount--; charDone = false; renderOverlay(false); updateCounter(); }
  });
  bClear.addEventListener('click', resetCharAttempt);
  selLes.addEventListener('change', loadLesson);
  loadLesson();
}
