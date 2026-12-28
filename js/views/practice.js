// Practice Tab (Prática — 8 focused, intelligent modes):
// 1. Revisão Inteligente (SRS): MosaLingua progressive multimodal stages (Recognize -> Listen -> PT→JP -> IME) + 80/20 survival filter + Undo + horizontal swipe
// 2. Treinador de Conjugação: hybrid Tap/IME, adaptive weakness weighting, rule explanations, Send to SRS
// 3. Escuta & Fala: homophone-free quiz, race-safe Voice Shadowing, stable Hands-Free keepalive
// 4. Escrita & Ditado: fixed IME dictation + offline Write It! guided KanjiVG stroke validator
// 5. Leitura Graduada: 20 texts, continuous playback, fixed Furigana AUTO tap, 2 comprehension questions
// 6. Dicionário Global: debounced fuzzy search, level/kind filters, preserved filter state, lesson jump
// 7. Diálogos Naturais (Roleplay): 10 N5-N1 scenarios comparing Fala Natural vs Livro Polido
// 8. Simulado JLPT (N5-N1): timed 4-section exam with sectional cutoffs and Send errors to SRS

import {
  makeAudioBtn,
  setKeepAlive,
  speak,
  speakAsync,
  stopAudio,
  trackExternalAudio,
} from '../audio.js';
import {
  CONJUGATION_FORMS,
  pickNextConjugationPrompt,
  recordConjugationResult,
} from '../conjugation.js';
import { pickDistractors } from '../exercises.js';
import { attachIME, convertRomaji, matchReadingAnswer } from '../ime.js';
import {
  applySRSRating,
  fmtInterval,
  getDueItems,
  getSRSCardStage,
  isLeech,
  normalizeSRSRecord,
  previewNextInterval,
  recordPracticeResult,
  requeueAgain,
  restoreUndoSnapshot,
} from '../srs.js';
import { getState, hydrateCustomItems, logActivity, saveState } from '../state.js';
import {
  $,
  debounce,
  el,
  getMasteredWordsSet,
  haptic,
  kataToHira,
  normalizeJp,
  releaseWakeLock,
  renderRuby,
  requestWakeLock,
  shuffle,
  toPlain,
  toReading,
  todayISO,
} from '../utils.js';
import { renderJLPTMockTool, stopJLPTMockTimer } from './jlpt-mock.js';
import { REFERENCE_GUIDES } from '../reference-data.js';
import { renderRoleplayTool, stopRoleplaySpeech } from './roleplay.js';
import { initTrace, refreshTraceTheme as refreshTraceOverlayTheme, stopTraceTimers } from './trace.js';

let activeTool = null;
let lastCtx = null;
let hubBound = false;

// Tool teardown state
let voiceGen = 0;
let activeStream = null;
let activeRec = null;
let activeSR = null;
let activeRecRAF = null;
let activeAudioCtxVoice = null;
let activeRecTimeout = null;
let hfRunning = false;
let hfGen = 0;
let readPlaying = false;
let readPlayGen = 0;
let dictFilterState = { mode: 'search', guideId: 'particles', q: '', level: 'all', kind: 'all' };
let readFilterState = { level: 'all', id: null };

export function stopAllPracticeMedia() {
  stopVoiceTools();
  stopHandsFree();
  stopReadPlayback();
  stopTraceTimers();
  stopRoleplaySpeech();
  stopJLPTMockTimer();
}

export function refreshTraceTheme() {
  if (activeTool === 'write' && !$('write-trace-area').hidden) {
    refreshTraceOverlayTheme();
  }
}

export function refreshActivePracticeForFurigana(ctx) {
  if (!activeTool) return;
  if (activeTool === 'read') renderReadTool(ctx, readFilterState.id);
  else if (activeTool === 'dict') renderDictTool(ctx, true);
  else if (activeTool === 'roleplay') renderRoleplayTool(ctx);
  else if (activeTool === 'listen' && !$('listen-shadow-area').hidden) initShadowing(ctx);
}

function stopVoiceTools() {
  voiceGen++;
  clearTimeout(activeRecTimeout);
  activeRecTimeout = null;
  if (activeRecRAF) {
    cancelAnimationFrame(activeRecRAF);
    activeRecRAF = null;
  }
  if (activeRec && activeRec.state !== 'inactive') {
    try { activeRec.onstop = null; activeRec.stop(); } catch {}
  }
  activeRec = null;
  if (activeStream) {
    activeStream.getTracks().forEach((tr) => { try { tr.stop(); } catch {} });
    activeStream = null;
  }
  if (activeAudioCtxVoice) {
    try { activeAudioCtxVoice.close(); } catch {}
    activeAudioCtxVoice = null;
  }
  if (activeSR) {
    try { activeSR.onend = null; activeSR.onerror = null; activeSR.stop(); } catch {}
    activeSR = null;
  }
}

function stopHandsFree() {
  hfRunning = false;
  hfGen++;
  setKeepAlive(false);
  releaseWakeLock('handsfree');
  if ('mediaSession' in navigator) {
    ['play', 'pause', 'previoustrack', 'nexttrack'].forEach((act) => {
      try { navigator.mediaSession.setActionHandler(act, null); } catch {}
    });
  }
}

function stopReadPlayback() {
  readPlaying = false;
  readPlayGen++;
  stopAudio();
  document.querySelectorAll('.read-sentence.playing').forEach((n) => n.classList.remove('playing'));
}

const ALL_TOOLS = ['srs', 'conj', 'listen', 'write', 'read', 'dict', 'roleplay', 'mock'];

function bindHubOnce(ctx) {
  if (hubBound) return;
  hubBound = true;
  document.querySelectorAll('#practice-hub .tool-card').forEach((btn) => {
    btn.addEventListener('click', () => openPracticeTool(lastCtx || ctx, btn.dataset.tool));
  });
  document.querySelectorAll('[data-back-hub]').forEach((btn) => {
    btn.addEventListener('click', () => showPracticeHub(lastCtx || ctx));
  });
  // Listen sub-tabs
  const lTabs = [
    ['sub-listen-quiz', 'listen-quiz-area', () => initListenQuiz(lastCtx)],
    ['sub-listen-shadow', 'listen-shadow-area', () => initShadowing(lastCtx)],
    ['sub-listen-handsfree', 'listen-handsfree-area', () => initHandsFree(lastCtx)],
  ];
  lTabs.forEach(([bid, aid, initFn]) => {
    $(bid).addEventListener('click', () => {
      stopAudio();
      stopVoiceTools();
      stopHandsFree();
      lTabs.forEach(([b2, a2]) => {
        const on = b2 === bid;
        $(b2).classList.toggle('active', on);
        $(b2).setAttribute('aria-pressed', String(on));
        $(a2).hidden = !on;
      });
      initFn();
    });
  });
  // Write sub-tabs
  const wTabs = [
    ['sub-write-dict', 'write-dict-area', () => initDictation(lastCtx)],
    ['sub-write-trace', 'write-trace-area', () => initTrace(lastCtx)],
  ];
  wTabs.forEach(([bid, aid, initFn]) => {
    $(bid).addEventListener('click', () => {
      stopAudio();
      stopTraceTimers();
      wTabs.forEach(([b2, a2]) => {
        const on = b2 === bid;
        $(b2).classList.toggle('active', on);
        $(b2).setAttribute('aria-pressed', String(on));
        $(a2).hidden = !on;
      });
      initFn();
    });
  });
}

export function showPracticeHub(ctx) {
  lastCtx = ctx;
  bindHubOnce(ctx);
  stopAllPracticeMedia();
  stopAudio();
  ctx.setShortcutHandler(null);
  activeTool = null;

  const state = getState();
  const due = getDueItems(state, ctx.itemIndex).length;
  $('hub-srs-badge').textContent = `${due} vencidos`;

  $('practice-hub').hidden = false;
  ALL_TOOLS.forEach((t) => {
    const node = $(`tool-${t}`);
    if (node) node.hidden = true;
  });
}

export function openPracticeTool(ctx, name, opts = {}) {
  lastCtx = ctx;
  bindHubOnce(ctx);
  stopAllPracticeMedia();
  stopAudio();
  ctx.setShortcutHandler(null);
  activeTool = name;

  $('practice-hub').hidden = true;
  ALL_TOOLS.forEach((t) => {
    const node = $(`tool-${t}`);
    if (node) node.hidden = t !== name;
  });

  if (name === 'srs') renderSRS(ctx, opts);
  else if (name === 'conj') renderConjugation(ctx, opts);
  else if (name === 'listen') {
    const sub = opts.sub || 'quiz';
    ['quiz', 'shadow', 'handsfree'].forEach((s) => {
      const on = s === sub;
      $(`sub-listen-${s}`).classList.toggle('active', on);
      $(`sub-listen-${s}`).setAttribute('aria-pressed', String(on));
      $(`listen-${s}-area`).hidden = !on;
    });
    if (sub === 'handsfree') initHandsFree(ctx);
    else if (sub === 'shadow') initShadowing(ctx);
    else initListenQuiz(ctx);
  } else if (name === 'write') {
    const sub = opts.sub || 'dict';
    ['dict', 'trace'].forEach((s) => {
      const on = s === sub;
      $(`sub-write-${s}`).classList.toggle('active', on);
      $(`sub-write-${s}`).setAttribute('aria-pressed', String(on));
      $(`write-${s}-area`).hidden = !on;
    });
    if (sub === 'trace') initTrace(ctx, opts);
    else initDictation(ctx);
  } else if (name === 'read') {
    renderReadTool(ctx, opts.id || null);
  } else if (name === 'dict') {
    renderDictTool(ctx, false);
    const inp = document.querySelector('#dict-area input');
    if (inp) setTimeout(() => inp.focus(), 50);
  } else if (name === 'roleplay') {
    renderRoleplayTool(ctx, opts);
  } else if (name === 'mock') {
    renderJLPTMockTool(ctx, opts);
  }

  const head = $(`tool-${name}`).querySelector('h2');
  if (head) {
    head.tabIndex = -1;
    setTimeout(() => head.focus(), 30);
  }
}

/* =========================================================================
   TOOL 1: PROGRESSIVE MULTIMODAL SRS (MosaLingua-inspired + Undo + Swipe)
   ========================================================================= */
function renderSRS(ctx, opts = {}) {
  const area = $('srs-area');
  const state = getState();
  const levelFilter = opts.level || 'all';
  const queueKind = opts.queueKind || (opts.weakOnly ? 'weak' : opts.survivalOnly ? 'survival' : 'due');
  const limit = opts.limit || 0;
  const srsMode = state.srsMode || 'smart';

  let queue = getDueItems(state, ctx.itemIndex, {
    level: levelFilter,
    weakOnly: queueKind === 'weak',
    survivalOnly: queueKind === 'survival',
    limit,
  });
  let qIdx = 0;
  let lastUndo = null;
  let reviewedCount = 0;

  const paintShell = () => {
    area.textContent = '';

    // Progressive vs Classic toggle
    const modeSeg = el('div', 'segmented');
    modeSeg.setAttribute('role', 'group');
    modeSeg.setAttribute('aria-label', 'Estilo de revisão SRS');
    [['smart', 'Progressivo (Inteligente)'], ['classic', 'Clássico (JP → PT)']].forEach(([mKey, mLbl]) => {
      const b = el('button', srsMode === mKey ? 'active' : '', mLbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(srsMode === mKey));
      b.addEventListener('click', () => {
        state.srsMode = mKey;
        saveState();
        renderSRS(ctx, { level: levelFilter, queueKind, limit });
      });
      modeSeg.appendChild(b);
    });
    area.appendChild(modeSeg);

    // Filter row
    const filters = el('div', 'tool-filters');
    const selLvl = el('select');
    selLvl.setAttribute('aria-label', 'Filtrar revisões por nível JLPT');
    [['all', 'Todos os níveis'], ['N5', 'N5'], ['N4', 'N4'], ['N3', 'N3'], ['N2', 'N2'], ['N1', 'N1']].forEach(([v, lbl]) => {
      const o = el('option', null, lbl);
      o.value = v;
      if (v === levelFilter) o.selected = true;
      selLvl.appendChild(o);
    });
    selLvl.addEventListener('change', () => renderSRS(ctx, { level: selLvl.value, queueKind, limit }));

    const selMode = el('select');
    selMode.setAttribute('aria-label', 'Fila de revisão SRS');
    [['due', 'Vencidos hoje'], ['survival', 'Essenciais (80/20)'], ['weak', 'Pontos fracos / críticos']].forEach(([v, lbl]) => {
      const o = el('option', null, lbl);
      o.value = v;
      if (v === queueKind) o.selected = true;
      selMode.appendChild(o);
    });
    selMode.addEventListener('change', () => renderSRS(ctx, { level: levelFilter, queueKind: selMode.value, limit: 0 }));

    filters.appendChild(selLvl);
    filters.appendChild(selMode);
    area.appendChild(filters);

    const cardBox = el('div');
    area.appendChild(cardBox);

    const drawCard = () => {
      cardBox.textContent = '';
      if (qIdx >= queue.length) {
        ctx.setShortcutHandler(null);
        const done = el('div', 'stage');
        done.appendChild(el('div', 'med-jp', reviewedCount > 0 ? 'Sessão concluída!' : 'Tudo em dia'));
        done.appendChild(
          el(
            'p',
            'muted',
            reviewedCount > 0
              ? `Você revisou ${reviewedCount} cartão(ões) nesta sessão.`
              : queueKind === 'weak'
                ? 'Nenhum ponto fraco encontrado neste filtro.'
                : queueKind === 'survival'
                  ? 'Nenhum item essencial vencido hoje neste filtro.'
                  : 'Nenhum cartão vencido neste filtro. Experimente Conjugação, Diálogos ou Simulado JLPT!'
          )
        );
        const row = el('div', 'row center');
        if (lastUndo) {
          const bUndo = el('button', 'secondary', 'Desfazer último');
          bUndo.type = 'button';
          bUndo.addEventListener('click', () => {
            restoreUndoSnapshot(state, lastUndo.snapshot);
            saveState();
            queue = lastUndo.prevQueue;
            qIdx = lastUndo.prevIdx;
            reviewedCount = Math.max(0, reviewedCount - 1);
            lastUndo = null;
            drawCard();
          });
          row.appendChild(bUndo);
        }
        const bConj = el('button', 'primary', 'Treinar conjugação');
        bConj.type = 'button';
        bConj.addEventListener('click', () => openPracticeTool(ctx, 'conj'));
        row.appendChild(bConj);
        done.appendChild(row);
        cardBox.appendChild(done);
        return;
      }

      const rec = normalizeSRSRecord(state.srs[queue[qIdx].id] || queue[qIdx], queue[qIdx].id);
      const it = ctx.itemIndex[rec.id];
      if (!it) {
        qIdx++;
        drawCard();
        return;
      }

      const stageInfo = getSRSCardStage(rec, it, state.srsMode || 'smart');
      let revealed = false;

      const metaRow = el('div', 'row between');
      metaRow.style.marginTop = '0';
      metaRow.appendChild(el('span', 'small muted num', `Cartão ${qIdx + 1}/${queue.length} · Facilidade ${rec.ease.toFixed(2)}`));
      const rightMeta = el('div', 'row');
      rightMeta.style.margin = '0';
      rightMeta.appendChild(el('span', 'badge warn', stageInfo.label));
      if (isLeech(rec)) rightMeta.appendChild(el('span', 'badge err', 'Crítico'));
      if (it.level) rightMeta.appendChild(el('span', 'badge info', it.level));
      metaRow.appendChild(rightMeta);
      cardBox.appendChild(metaRow);

      const swipeCard = el('div', 'srs-swipe-card stage');
      swipeCard.dataset.srsStage = stageInfo.stage;
      swipeCard.setAttribute('aria-label', 'Cartão SRS. Deslize para a esquerda para Errei ou para a direita para Bom.');
      const swipeBadge = el('span', 'swipe-badge');
      swipeBadge.hidden = true;
      swipeCard.appendChild(swipeBadge);

      const frontBox = el('div');
      const back = el('div');
      back.hidden = true;

      const plainJp = toPlain(it.text);
      const expectedRead = it.reading || (it.kind === 'kana' ? plainJp : toReading(it.text));
      const targetScript = it.script === 'katakana' ? 'katakana' : it.script === 'hiragana' ? 'hiragana' : 'mixed';
      let typingCheckFb = null;

      if (stageInfo.kind === 'audio-first') {
        frontBox.appendChild(el('p', 'small muted', 'Ouça o áudio e tente lembrar a leitura e o significado:'));
        const aRow = el('div', 'row center');
        aRow.appendChild(makeAudioBtn(it, 'Ouvir (R)', false));
        aRow.appendChild(makeAudioBtn(it, 'Devagar', true));
        frontBox.appendChild(aRow);
        back.appendChild(el('div', it.kind === 'kana' || it.kind === 'kanji' ? 'big-jp jp' : 'med-jp jp', plainJp));
        if (it.sound) back.appendChild(el('div', 'meaning', `Som: ${it.sound}`));
        if (it.reading && it.kind !== 'kana') back.appendChild(el('div', 'muted jp', it.reading));
        if (it.meaning) back.appendChild(el('div', 'meaning', it.meaning));
      } else if (stageInfo.kind === 'pt-to-jp' || stageInfo.kind === 'type-ime') {
        frontBox.appendChild(el('p', 'small muted', stageInfo.kind === 'type-ime' ? 'Escreva em japonês (Romaji/IME):' : 'Como se diz em japonês?'));
        frontBox.appendChild(el('div', 'med-jp', it.meaning || it.sound || plainJp));
        if (stageInfo.kind === 'type-ime') {
          const inp = el('input', 'ime-input jp');
          inp.type = 'text';
          inp.setAttribute('enterkeyhint', 'done');
          inp.setAttribute('autocomplete', 'off');
          inp.setAttribute('autocapitalize', 'none');
          inp.setAttribute('aria-label', 'Digite a palavra em romaji ou kana');
          inp.placeholder = targetScript === 'katakana' ? 'Romaji → Katakana' : 'Romaji → Kana';
          attachIME(inp, () => (targetScript === 'katakana' ? 'katakana' : 'hiragana'));
          typingCheckFb = el('div');
          typingCheckFb.setAttribute('aria-live', 'polite');
          const bCheckType = el('button', 'secondary', 'Conferir digitação');
          bCheckType.type = 'button';
          bCheckType.addEventListener('click', () => {
            const res = matchReadingAnswer(inp.value, plainJp, expectedRead, targetScript);
            if (!res.ok) {
              inp.classList.remove('is-shake');
              void inp.offsetWidth;
              inp.classList.add('is-shake');
              setTimeout(() => inp.classList.remove('is-shake'), 380);
            }
            typingCheckFb.textContent = '';
            typingCheckFb.appendChild(
              el('div', `feedback ${res.ok ? 'ok' : 'err'}`, res.ok ? `Correto! ${plainJp}` : `Resposta: ${plainJp} (${expectedRead})`)
            );
            reveal();
          });
          inp.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') { ev.preventDefault(); bCheckType.click(); }
          });
          frontBox.appendChild(inp);
          const checkRow = el('div', 'row center');
          checkRow.appendChild(bCheckType);
          frontBox.appendChild(checkRow);
          frontBox.appendChild(typingCheckFb);
        }
        back.appendChild(el('div', it.kind === 'kana' || it.kind === 'kanji' ? 'big-jp jp' : 'med-jp jp', plainJp));
        if (it.reading && it.kind !== 'kana') back.appendChild(el('div', 'muted jp', it.reading));
        const aRow = el('div', 'row center');
        aRow.appendChild(makeAudioBtn(it, 'Ouvir', false));
        aRow.appendChild(makeAudioBtn(it, 'Devagar', true));
        back.appendChild(aRow);
      } else {
        // Default jp-to-pt (recognize or classic)
        const mainTxt = el('div', it.kind === 'kana' || it.kind === 'kanji' ? 'big-jp jp' : 'med-jp jp');
        mainTxt.setAttribute('lang', 'ja');
        mainTxt.textContent = plainJp;
        frontBox.appendChild(mainTxt);
        const aRow = el('div', 'row center');
        aRow.appendChild(makeAudioBtn(it, 'Ouvir', false));
        aRow.appendChild(makeAudioBtn(it, 'Devagar', true));
        frontBox.appendChild(aRow);
        if (it.sound) back.appendChild(el('div', 'meaning', `Som: ${it.sound}`));
        if (it.reading && it.kind !== 'kana') back.appendChild(el('div', 'muted jp', it.reading));
        if (it.meaning) back.appendChild(el('div', 'meaning', it.meaning));
      }

      if (it.formula) back.appendChild(el('p', 'note jp', it.formula));
      if (it.mnemonic) back.appendChild(el('p', 'note', it.mnemonic));
      swipeCard.appendChild(frontBox);
      swipeCard.appendChild(back);
      cardBox.appendChild(swipeCard);

      if (stageInfo.autoPlay) speak(it, false);

      const showBtn = el('button', 'primary btn-full', stageInfo.kind === 'type-ime' ? 'Pular / Mostrar resposta' : 'Mostrar resposta');
      showBtn.type = 'button';
      showBtn.style.maxWidth = '560px';
      showBtn.style.display = 'block';
      showBtn.style.margin = '10px auto';
      cardBox.appendChild(showBtn);

      const rateRow = el('div', 'srs-ratings');
      rateRow.hidden = true;

      const commitRating = (rating) => {
        const prevQueue = queue.slice();
        const prevIdx = qIdx;
        const { rec: updated, undoSnapshot } = applySRSRating(state, ctx.itemIndex, rec.id, rating);
        saveState();
        haptic(rating >= 2 ? 'ok' : 'err');
        lastUndo = { snapshot: undoSnapshot, prevQueue, prevIdx };
        reviewedCount++;
        if (rating === 1 && updated) {
          queue = requeueAgain(queue, qIdx, updated);
        }
        qIdx++;
        drawCard();
      };

      const ratingDefs = [
        [1, 'Errei', 'r-again'],
        [2, 'Difícil', 'r-hard'],
        [3, 'Bom', 'r-good'],
        [4, 'Fácil', 'r-easy'],
      ];
      const rateBtns = ratingDefs.map(([r, lbl, cls]) => {
        const b = el('button', cls);
        b.type = 'button';
        b.appendChild(document.createTextNode(lbl));
        b.appendChild(el('small', 'num', fmtInterval(previewNextInterval(rec, r))));
        b.addEventListener('click', () => commitRating(r));
        rateRow.appendChild(b);
        return b;
      });
      cardBox.appendChild(rateRow);

      const hintRow = el('div', 'row between');
      hintRow.style.maxWidth = '560px';
      hintRow.style.margin = '6px auto 0';
      hintRow.appendChild(el('span', 'small muted', 'Deslize: ← Errei · → Bom'));
      if (lastUndo) {
        const bUndo = el('button', 'secondary', 'Desfazer (Z)');
        bUndo.type = 'button';
        bUndo.style.minHeight = '36px';
        bUndo.style.fontSize = '0.82rem';
        bUndo.addEventListener('click', () => {
          restoreUndoSnapshot(state, lastUndo.snapshot);
          saveState();
          queue = lastUndo.prevQueue;
          qIdx = lastUndo.prevIdx;
          reviewedCount = Math.max(0, reviewedCount - 1);
          lastUndo = null;
          drawCard();
        });
        hintRow.appendChild(bUndo);
      }
      cardBox.appendChild(hintRow);

      const reveal = () => {
        if (revealed) return;
        revealed = true;
        back.hidden = false;
        showBtn.hidden = true;
        rateRow.hidden = false;
        if (rateBtns[2]) rateBtns[2].focus();
      };
      showBtn.addEventListener('click', reveal);

      // Horizontal-only swipe gesture (never fights vertical scrolling & ignores pointercancel!)
      let startX = 0;
      let startY = 0;
      let dragging = false;
      let axisLocked = null; // 'x' | 'y' | null

      swipeCard.addEventListener('pointerdown', (ev) => {
        if (!ev.isPrimary || ev.button !== 0 || ev.target.closest('button')) return;
        startX = ev.clientX;
        startY = ev.clientY;
        dragging = true;
        axisLocked = null;
      });
      swipeCard.addEventListener('pointermove', (ev) => {
        if (!dragging || !ev.isPrimary) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!axisLocked && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
          axisLocked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        }
        if (axisLocked !== 'x') return;
        swipeCard.classList.add('dragging');
        swipeCard.style.transform = `translateX(${dx}px) rotate(${dx * 0.02}deg)`;
        swipeCard.classList.toggle('swipe-left', dx < -35);
        swipeCard.classList.toggle('swipe-right', dx > 35);
        if (Math.abs(dx) > 35) {
          swipeBadge.hidden = false;
          swipeBadge.textContent = dx < 0 ? '← Errei' : 'Bom →';
          swipeBadge.style.background = dx < 0 ? 'var(--aka-solid)' : 'var(--matcha-solid)';
          swipeBadge.style.color = '#fff';
        } else {
          swipeBadge.hidden = true;
        }
      });
      const finishSwipe = (ev, cancelled) => {
        if (!dragging) return;
        dragging = false;
        const dx = cancelled ? 0 : ev.clientX - startX;
        swipeCard.classList.remove('dragging', 'swipe-left', 'swipe-right');
        swipeCard.style.transform = '';
        swipeBadge.hidden = true;
        if (!cancelled && axisLocked === 'x' && Math.abs(dx) >= 85) {
          if (!revealed) reveal();
          else commitRating(dx < 0 ? 1 : 3);
        }
        axisLocked = null;
      };
      swipeCard.addEventListener('pointerup', (ev) => finishSwipe(ev, false));
      swipeCard.addEventListener('pointercancel', (ev) => finishSwipe(ev, true));

      ctx.setShortcutHandler((ev) => {
        if (ev.key === 'r' || ev.key === 'R') speak(it);
        else if ((ev.key === 'z' || ev.key === 'Z') && lastUndo) {
          restoreUndoSnapshot(state, lastUndo.snapshot);
          saveState();
          queue = lastUndo.prevQueue;
          qIdx = lastUndo.prevIdx;
          reviewedCount = Math.max(0, reviewedCount - 1);
          lastUndo = null;
          drawCard();
        } else if (!revealed && (ev.key === 'Enter' || ev.key === ' ')) {
          ev.preventDefault();
          reveal();
        } else if (revealed && ['1', '2', '3', '4'].includes(ev.key)) {
          commitRating(Number(ev.key));
        }
      });
    };

    drawCard();
  };

  paintShell();
}

/* =========================================================================
   TOOL 2: ADAPTIVE CONJUGATION TRAINER (Hybrid Tap/IME + Rule Explanations)
   ========================================================================= */
function renderConjugation(ctx, opts = {}) {
  const area = $('conj-area');
  const state = getState();
  let mode = opts.mode || 'pick'; // 'pick' | 'type'
  let level = opts.level || 'all';
  let family = opts.family || 'all';
  let formFilter = opts.form || 'adaptive';
  let sessionRight = 0;
  let sessionTotal = 0;
  let sessionStreak = 0;
  let lastPairKey = '';
  let prompt = null;

  area.textContent = '';

  const seg = el('div', 'segmented');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Modo do treinador de conjugação');
  const bPick = el('button', mode === 'pick' ? 'active' : '', 'Toque (4 opções)');
  bPick.type = 'button';
  bPick.setAttribute('aria-pressed', String(mode === 'pick'));
  const bType = el('button', mode === 'type' ? 'active' : '', 'Digitar (IME)');
  bType.type = 'button';
  bType.setAttribute('aria-pressed', String(mode === 'type'));
  seg.appendChild(bPick);
  seg.appendChild(bType);
  area.appendChild(seg);

  const filters = el('div', 'tool-filters');
  const gLvl = el('div', 'field-group');
  const lLvl = el('label', 'field-label', 'Nível');
  lLvl.setAttribute('for', 'conj-level-filter');
  const selLvl = el('select');
  selLvl.id = 'conj-level-filter';
  [['all', 'Todos os níveis'], ['N5', 'N5'], ['N4', 'N4'], ['N3', 'N3']].forEach(([v, l]) => {
    const o = el('option', null, l); o.value = v; if (v === level) o.selected = true; selLvl.appendChild(o);
  });
  gLvl.appendChild(lLvl);
  gLvl.appendChild(selLvl);

  const gFam = el('div', 'field-group');
  const lFam = el('label', 'field-label', 'Classe');
  lFam.setAttribute('for', 'conj-family-filter');
  const selFam = el('select');
  selFam.id = 'conj-family-filter';
  [['all', 'Todas as classes'], ['godan', 'Godan (Grupo 1)'], ['ichidan', 'Ichidan (Grupo 2)'], ['irregular', 'Irregulares (する/来る)'], ['i-adj', 'Adjetivos い'], ['na-adj', 'Adjetivos な']].forEach(([v, l]) => {
    const o = el('option', null, l); o.value = v; if (v === family) o.selected = true; selFam.appendChild(o);
  });
  gFam.appendChild(lFam);
  gFam.appendChild(selFam);

  const gForm = el('div', 'field-group');
  const lForm = el('label', 'field-label', 'Forma');
  lForm.setAttribute('for', 'conj-form-filter');
  const selForm = el('select');
  selForm.id = 'conj-form-filter';
  const adaptOpt = el('option', null, 'Adaptativo (foca nos seus erros)');
  adaptOpt.value = 'adaptive';
  selForm.appendChild(adaptOpt);
  CONJUGATION_FORMS.forEach((f) => {
    const o = el('option', null, `${f.label} (${f.level})`);
    o.value = f.id;
    if (f.id === formFilter) o.selected = true;
    selForm.appendChild(o);
  });
  gForm.appendChild(lForm);
  gForm.appendChild(selForm);

  filters.appendChild(gLvl);
  filters.appendChild(gFam);
  filters.appendChild(gForm);
  area.appendChild(filters);

  const kpis = el('div', 'conj-kpis num');
  area.appendChild(kpis);
  const stageBox = el('div');
  area.appendChild(stageBox);

  const paintKpis = () => {
    const acc = sessionTotal ? `${Math.round((sessionRight / sessionTotal) * 100)}%` : '—';
    kpis.textContent = `Sessão: ${sessionRight}/${sessionTotal} (${acc}) · Sequência: ${sessionStreak}`;
  };

  const nextPrompt = () => {
    paintKpis();
    stageBox.textContent = '';
    prompt = pickNextConjugationPrompt(ctx.conjBank, state, {
      level,
      family,
      form: formFilter,
      avoidKey: lastPairKey,
    });
    if (!prompt) {
      stageBox.appendChild(el('p', 'muted', 'Nenhum verbo/adjetivo combina com esses filtros (ex.: adjetivos não têm forma potencial/passiva). Ajuste o filtro!'));
      return;
    }
    lastPairKey = prompt.pairKey;
    const rubyOpts = { mode: state.furiganaMode || 'on', masteredWords: getMasteredWordsSet(state, ctx.itemIndex) };
    let answered = false;

    const card = el('div', 'conj-card');
    const meta = el('div', 'conj-meta');
    meta.appendChild(el('span', 'badge info', prompt.entry.level));
    meta.appendChild(el('span', 'badge warn', prompt.form.label));
    if (prompt.entry.special === 'godan-iru-eru') meta.appendChild(el('span', 'badge err', 'Pegadinha -iru/-eru'));
    card.appendChild(meta);

    const wEl = el('div', 'big-jp jp');
    wEl.setAttribute('lang', 'ja');
    wEl.appendChild(renderRuby(prompt.entry.ruby || prompt.entry.dict, rubyOpts));
    card.appendChild(wEl);
    card.appendChild(el('div', 'muted small', `${prompt.entry.reading} · ${prompt.entry.meaning}`));
    if (prompt.entry.hint) {
      card.appendChild(el('p', 'small muted conj-hint-line', prompt.entry.hint));
    }
    const ar = el('div', 'row center');
    ar.appendChild(makeAudioBtn(prompt.entry.dict, 'Ouvir forma base', false));
    card.appendChild(ar);
    stageBox.appendChild(card);

    const fb = el('div');
    fb.setAttribute('aria-live', 'polite');
    const nextRow = el('div', 'row center');

    const finish = (ok) => {
      if (answered) return;
      answered = true;
      sessionTotal++;
      if (ok) { sessionRight++; sessionStreak++; } else sessionStreak = 0;
      recordConjugationResult(state, prompt.entry, prompt.form.id, ok);
      saveState();
      haptic(ok ? 'ok' : 'err');
      paintKpis();

      fb.textContent = '';
      const fBox = el('div', `feedback ${ok ? 'ok' : 'err'}`);
      fBox.textContent = ok
        ? `Correto! ${prompt.answer.kanji} (${prompt.answer.reading}). ${prompt.explanation}`
        : `Resposta certa: ${prompt.answer.kanji} (${prompt.answer.reading}). ${prompt.explanation}`;
      fb.appendChild(fBox);

      const bHear = makeAudioBtn(prompt.answer.kanji, 'Ouvir resposta', false);
      const customId = `custom:conj:${prompt.entry.id}:${prompt.form.id}`;
      const bSRS = el('button', 'secondary', state.srs[customId] ? 'Já está no SRS' : '+ Enviar para SRS');
      bSRS.type = 'button';
      bSRS.disabled = !!state.srs[customId];
      bSRS.addEventListener('click', () => {
        state.customItems[customId] = {
          id: customId,
          kind: 'grammar',
          level: prompt.entry.level,
          script: 'mixed',
          text: prompt.answer.kanji,
          reading: prompt.answer.reading,
          meaning: `${prompt.entry.meaning} (${prompt.form.label})`,
          formula: `${prompt.entry.dict} → ${prompt.answer.kanji}`,
        };
        hydrateCustomItems(state, ctx.itemIndex);
        state.srs[customId] = normalizeSRSRecord(null, customId, todayISO());
        logActivity(1);
        saveState();
        bSRS.textContent = 'Enviado ao SRS!';
        bSRS.disabled = true;
      });
      const bNext = el('button', 'primary', 'Próximo verbo');
      bNext.type = 'button';
      bNext.addEventListener('click', nextPrompt);
      nextRow.textContent = '';
      nextRow.appendChild(bHear);
      nextRow.appendChild(bSRS);
      nextRow.appendChild(bNext);
      setTimeout(() => bNext.focus(), 20);
      speak(prompt.answer.kanji, false);
    };

    if (mode === 'pick') {
      const oWrap = el('div', 'options');
      const btns = [];
      prompt.options.forEach((opt) => {
        const b = el('button', 'jp', opt);
        b.type = 'button';
        b.addEventListener('click', () => {
          if (answered) return;
          const ok = opt === prompt.answer.kanji;
          b.classList.add(ok ? 'correct' : 'wrong');
          if (!ok) btns.forEach((bx) => { if (bx.textContent === prompt.answer.kanji) bx.classList.add('correct'); });
          btns.forEach((bx) => { bx.disabled = true; });
          finish(ok);
        });
        btns.push(b);
        oWrap.appendChild(b);
      });
      stageBox.appendChild(oWrap);

      ctx.setShortcutHandler((ev) => {
        if (ev.key === 'r' || ev.key === 'R') speak(prompt.entry.dict);
        else if (['1', '2', '3', '4'].includes(ev.key) && !answered) {
          const b = btns[Number(ev.key) - 1];
          if (b) b.click();
        } else if (ev.key === 'Enter' && answered) nextPrompt();
      });
    } else {
      const inp = el('input', 'ime-input jp');
      inp.type = 'text';
      inp.setAttribute('enterkeyhint', 'done');
      inp.setAttribute('autocomplete', 'off');
      inp.setAttribute('autocapitalize', 'none');
      inp.setAttribute('aria-label', 'Digite a forma conjugada em romaji, hiragana ou kanji');
      inp.placeholder = 'Digite em romaji ou kana...';
      attachIME(inp, () => 'hiragana');
      const bCheck = el('button', 'primary', 'Conferir');
      bCheck.type = 'button';
      bCheck.addEventListener('click', () => {
        if (answered) return;
        const res = matchReadingAnswer(inp.value, prompt.answer.kanji, prompt.answer.reading, 'hiragana');
        if (!res.ok) {
          inp.classList.remove('is-shake');
          void inp.offsetWidth;
          inp.classList.add('is-shake');
          setTimeout(() => inp.classList.remove('is-shake'), 380);
        }
        inp.disabled = true;
        bCheck.disabled = true;
        finish(res.ok);
      });
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          if (!answered) bCheck.click();
          else nextPrompt();
        }
      });
      stageBox.appendChild(inp);
      const r = el('div', 'row center');
      r.appendChild(bCheck);
      stageBox.appendChild(r);
      setTimeout(() => inp.focus(), 40);
    }

    stageBox.appendChild(fb);
    stageBox.appendChild(nextRow);
  };

  bPick.addEventListener('click', () => {
    mode = 'pick';
    bPick.classList.add('active'); bPick.setAttribute('aria-pressed', 'true');
    bType.classList.remove('active'); bType.setAttribute('aria-pressed', 'false');
    nextPrompt();
  });
  bType.addEventListener('click', () => {
    mode = 'type';
    bType.classList.add('active'); bType.setAttribute('aria-pressed', 'true');
    bPick.classList.remove('active'); bPick.setAttribute('aria-pressed', 'false');
    nextPrompt();
  });
  selLvl.addEventListener('change', () => { level = selLvl.value; nextPrompt(); });
  selFam.addEventListener('change', () => { family = selFam.value; nextPrompt(); });
  selForm.addEventListener('change', () => { formFilter = selForm.value; nextPrompt(); });

  nextPrompt();

  const refDetails = el('details', 'conj-ref-details');
  const refSummary = el('summary');
  refSummary.appendChild(el('span', null, 'Tabela rápida de conjugação (G1/G2/G3 e Adj. い/な)'));
  refSummary.appendChild(el('span', 'phase-chev', '▾'));
  refDetails.appendChild(refSummary);

  const tableWrap = el('div', 'conj-table-wrap');
  const table = el('table', 'conj-table');
  const thead = el('thead');
  const hRow = el('tr');
  ['Forma', 'Godan (G1)', 'Ichidan (G2)', 'する / 来る (G3)', 'Adj. い (いい→よ-)', 'Adj. な'].forEach((h) => {
    hRow.appendChild(el('th', null, h));
  });
  thead.appendChild(hRow);
  table.appendChild(thead);

  const tbody = el('tbody');
  [
    ['〜ます (polido)', '-i + ます', 'tira る + ます', 'します / 来ます (きます)', '〜いです', '〜です'],
    ['〜て / 〜た', 'う/つ/る→って・む/ぶ/ぬ→んで・く→いて (行く→行って)・ぐ→いで・す→して', 'tira る + て / た', 'して・した / 来て・来た', 'くて / かった', 'で / だった・でした'],
    ['〜ない (neg.)', '-a + ない (う→わ)', 'tira る + ない', 'しない / 来ない (こない)', 'くない / くなかった', 'じゃない / じゃなかった'],
    ['Potencial', '-e + る', '+ られる / れる', 'できる / 来られる', '—', '—'],
    ['Volitiva', '-o + う', '+ よう', 'しよう / 来よう', '—', '—'],
    ['Passiva', '-a + れる', '+ られる', 'される / 来られる', '—', '—'],
    ['Causativa', '-a + せる', '+ させる', 'させる / 来させる', '—', '—'],
    ['Causativa-passiva', '-a + せられる / される (す→させられる)', '+ させられる', 'させられる / 来させられる', '—', '—'],
    ['Condicional', '〜ば: -e + ば / 〜たら: た + ら', '+ れば / たら', 'すれば・したら / 来れば・来たら', 'ければ / かったら', 'なら / だったら'],
  ].forEach((cols) => {
    const tr = el('tr');
    cols.forEach((txt, idx) => {
      const td = el('td', idx === 0 ? null : 'jp', txt);
      if (idx === 0) td.style.fontWeight = '700';
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  tableWrap.appendChild(table);
  refDetails.appendChild(tableWrap);
  area.appendChild(refDetails);
}

/* =========================================================================
   TOOL 3A: LISTEN QUIZ (Homophone-free distractors + Keyboard Shortcuts)
   ========================================================================= */
function initListenQuiz(ctx) {
  const area = $('listen-quiz-area');
  const state = getState();
  area.textContent = '';

  const selCat = el('select');
  selCat.setAttribute('aria-label', 'Filtrar categoria da escuta');
  [['all', 'Tudo (aprendido)'], ['hiragana', 'Hiragana'], ['katakana', 'Katakana'], ['vocab', 'Vocabulário']].forEach(([v, l]) => {
    const o = el('option', null, l); o.value = v; selCat.appendChild(o);
  });
  const fRow = el('div', 'tool-filters');
  fRow.appendChild(selCat);
  area.appendChild(fRow);
  const box = el('div');
  area.appendChild(box);

  const getPool = (cat) => {
    const learned = ctx.course.lessons
      .filter((l) => state.lessons[l.id] && state.lessons[l.id].learned)
      .flatMap((l) => (l.items || []).concat(l.words || []));
    const source = learned.length >= 6 ? learned : ctx.course.lessons.slice(0, 6).flatMap((l) => l.items || []);
    return source.filter((it) => {
      if (cat === 'hiragana') return it.kind === 'kana' && it.script === 'hiragana' && it.text.length === 1;
      if (cat === 'katakana') return it.kind === 'kana' && it.script === 'katakana' && it.text.length === 1;
      if (cat === 'vocab') return it.kind === 'vocab';
      return it.kind === 'vocab' || (it.kind === 'kana' && it.text.length === 1);
    });
  };

  const nextQ = () => {
    box.textContent = '';
    const pool = getPool(selCat.value);
    if (pool.length < 4) {
      box.appendChild(el('p', 'muted', 'Conclua mais lições dessa categoria para liberar a escuta filtrada.'));
      return;
    }
    const target = pool[Math.floor(Math.random() * pool.length)];
    const targetRead = normalizeJp(toReading(target.audio || target.reading || target.text));
    const targetPlain = normalizeJp(toPlain(target.text));
    const labelOf = (x) => (x.kind === 'kana' ? x.text : x.meaning);
    const distPool = pool
      .filter((x) => {
        if (x.id === target.id) return false;
        const r = normalizeJp(toReading(x.audio || x.reading || x.text));
        const p = normalizeJp(toPlain(x.text));
        return r !== targetRead && p !== targetPlain;
      })
      .map(labelOf);
    const ansLabel = labelOf(target);
    const opts = shuffle([ansLabel, ...pickDistractors(ansLabel, distPool, 3)]);
    let answered = false;

    const st = el('div', 'stage');
    st.appendChild(el('p', 'muted small', 'Ouça e escolha a opção correta:'));
    const ar = el('div', 'row center');
    ar.appendChild(makeAudioBtn(target, 'Ouvir (R)', false));
    ar.appendChild(makeAudioBtn(target, 'Devagar', true));
    st.appendChild(ar);
    box.appendChild(st);

    const oWrap = el('div', 'options');
    const btns = [];
    const fb = el('div');
    fb.setAttribute('aria-live', 'polite');
    const nRow = el('div', 'row center');

    opts.forEach((opt) => {
      const b = el('button', target.kind === 'kana' ? 'jp' : '', opt);
      b.type = 'button';
      b.addEventListener('click', () => {
        if (answered) return;
        answered = true;
        const ok = opt === ansLabel;
        recordPracticeResult(state, ctx.itemIndex, target.id, ok);
        saveState();
        b.classList.add(ok ? 'correct' : 'wrong');
        if (!ok) btns.forEach((bx) => { if (bx.textContent === ansLabel) bx.classList.add('correct'); });
        btns.forEach((bx) => { bx.disabled = true; });
        fb.appendChild(el('div', `feedback ${ok ? 'ok' : 'err'}`, ok ? `Correto! ${toPlain(target.text)}` : `Resposta: ${ansLabel} (${toPlain(target.text)}).`));
        const bn = el('button', 'primary', 'Próximo');
        bn.type = 'button';
        bn.addEventListener('click', nextQ);
        nRow.appendChild(bn);
        setTimeout(() => bn.focus(), 20);
      });
      btns.push(b);
      oWrap.appendChild(b);
    });
    box.appendChild(oWrap);
    box.appendChild(fb);
    box.appendChild(nRow);
    speak(target, false);

    ctx.setShortcutHandler((ev) => {
      if (ev.key === 'r' || ev.key === 'R') speak(target);
      else if (['1', '2', '3', '4'].includes(ev.key) && !answered) {
        const b = btns[Number(ev.key) - 1];
        if (b) b.click();
      } else if (ev.key === 'Enter' && answered) nextQ();
    });
  };

  selCat.addEventListener('change', nextQ);
  nextQ();
}

/* =========================================================================
   TOOL 3B: VOICE & SHADOWING (Safe teardown, iOS MIME, Multi-segment SR)
   ========================================================================= */
function initShadowing(ctx) {
  stopVoiceTools();
  const area = $('listen-shadow-area');
  const state = getState();
  area.textContent = '';

  const sents = ctx.course.lessons
    .filter((l) => (state.lessons[l.id] && state.lessons[l.id].learned) || l.phase <= 3)
    .flatMap((l) => l.sentences || []);
  const pool = sents.length ? sents : ctx.course.lessons[0].sentences || [];
  let idx = 0;

  const paint = () => {
    stopVoiceTools();
    area.textContent = '';
    const s = pool[idx % pool.length];
    const plain = toPlain(s.text);
    const read = toReading(s.text);
    const rubyOpts = { mode: state.furiganaMode || 'on', masteredWords: getMasteredWordsSet(state, ctx.itemIndex) };

    const st = el('div', 'stage');
    const txt = el('div', 'med-jp jp');
    txt.setAttribute('lang', 'ja');
    txt.appendChild(renderRuby(s.text, rubyOpts));
    st.appendChild(txt);
    st.appendChild(el('div', 'meaning', s.meaning));
    const aRow = el('div', 'row center');
    aRow.appendChild(makeAudioBtn(s.text, 'Ouvir normal', false));
    aRow.appendChild(makeAudioBtn(s.text, 'Devagar (0.65x)', true));
    st.appendChild(aRow);
    area.appendChild(st);

    const panel = el('div', 'voice-panel');
    panel.appendChild(el('strong', null, 'Grave e compare sua pronúncia'));
    const canvas = el('canvas', 'voice-meter');
    canvas.width = 480;
    canvas.height = 44;
    panel.appendChild(canvas);

    const recStatus = el('p', 'small muted', 'Toque em Gravar para comparar sua voz com o áudio nativo.');
    recStatus.setAttribute('aria-live', 'polite');
    panel.appendChild(recStatus);

    const ctrl = el('div', 'row');
    const bRec = el('button', 'primary', 'Gravar voz');
    bRec.type = 'button';
    const bPlayMine = el('button', 'secondary', 'Ouvir minha voz');
    bPlayMine.type = 'button';
    bPlayMine.disabled = true;
    const bSR = el('button', 'secondary', 'Avaliar fala (ja-JP)');
    bSR.type = 'button';
    const bNext = el('button', 'secondary', 'Próxima frase');
    bNext.type = 'button';
    ctrl.appendChild(bRec);
    ctrl.appendChild(bPlayMine);
    ctrl.appendChild(bSR);
    ctrl.appendChild(bNext);
    panel.appendChild(ctrl);
    area.appendChild(panel);

    let lastBlobUrl = null;
    bRec.addEventListener('click', async () => {
      if (activeRec && activeRec.state === 'recording') {
        activeRec.stop();
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        recStatus.textContent = 'Microfone indisponível neste navegador/contexto (exige HTTPS ou localhost).';
        return;
      }
      const myGen = ++voiceGen;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (myGen !== voiceGen) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        activeStream = stream;
        const chunks = [];
        const mime =
          typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported
            ? MediaRecorder.isTypeSupported('audio/webm')
              ? 'audio/webm'
              : MediaRecorder.isTypeSupported('audio/mp4')
                ? 'audio/mp4'
                : ''
            : '';
        const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        activeRec = rec;

        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          const ac = new AC();
          activeAudioCtxVoice = ac;
          const src = ac.createMediaStreamSource(stream);
          const analyser = ac.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const g = canvas.getContext('2d');
          const draw = () => {
            if (myGen !== voiceGen || !activeRec || activeRec.state !== 'recording') return;
            analyser.getByteFrequencyData(data);
            g.clearRect(0, 0, canvas.width, canvas.height);
            g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--aka').trim() || '#b91c22';
            const bw = canvas.width / data.length;
            for (let i = 0; i < data.length; i++) {
              const bh = Math.max(2, (data[i] / 255) * canvas.height);
              g.fillRect(i * bw, canvas.height - bh, bw - 2, bh);
            }
            activeRecRAF = requestAnimationFrame(draw);
          };
          draw();
        }

        rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
        rec.onstop = () => {
          stopVoiceTools();
          bRec.textContent = 'Gravar voz';
          if (chunks.length) {
            if (lastBlobUrl) URL.revokeObjectURL(lastBlobUrl);
            const blobType = rec.mimeType || mime || (chunks[0] && chunks[0].type) || 'audio/mp4';
            lastBlobUrl = URL.createObjectURL(new Blob(chunks, { type: blobType }));
            bPlayMine.disabled = false;
            recStatus.textContent = 'Gravação salva! Toque em "Ouvir minha voz" para comparar.';
          }
        };
        rec.start();
        bRec.textContent = 'Parar gravação';
        recStatus.textContent = '';
        recStatus.appendChild(el('span', 'rec-dot'));
        recStatus.appendChild(document.createTextNode('Gravando... repita a frase (máx. 12s).'));
        activeRecTimeout = setTimeout(() => { if (activeRec && activeRec.state === 'recording') activeRec.stop(); }, 12000);
      } catch {
        recStatus.textContent = 'Permissão de microfone negada ou indisponível.';
      }
    });

    bPlayMine.addEventListener('click', () => {
      if (!lastBlobUrl) return;
      stopAudio();
      const a = new Audio(lastBlobUrl);
      trackExternalAudio(a);
      a.play().catch(() => {});
    });

    bSR.addEventListener('click', () => {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        recStatus.textContent = 'Reconhecimento de fala (SpeechRecognition) não suportado neste navegador.';
        return;
      }
      stopVoiceTools();
      const sr = new SR();
      activeSR = sr;
      sr.lang = 'ja-JP';
      sr.interimResults = false;
      sr.maxAlternatives = 3;
      let finalSegments = [];
      let srErr = '';
      recStatus.textContent = 'Ouvindo japonês (ja-JP)...';

      sr.onresult = (ev) => {
        finalSegments = [];
        for (let i = 0; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (!res.isFinal) continue;
          const alts = [];
          for (let j = 0; j < res.length; j++) alts.push(res[j].transcript || '');
          finalSegments.push(alts);
        }
      };
      sr.onerror = (ev) => {
        srErr = ev && ev.error ? ev.error : 'desconhecido';
      };
      sr.onend = () => {
        activeSR = null;
        if (srErr && !finalSegments.length) {
          recStatus.textContent = srErr === 'not-allowed' ? 'Permissão de microfone negada.' : `Erro no reconhecimento: ${srErr}.`;
          return;
        }
        if (!finalSegments.length) {
          recStatus.textContent = 'Nenhuma fala japonesa detectada. Tente falar mais perto do microfone.';
          return;
        }
        const bestJoined = finalSegments.map((alts) => alts[0]).join('');
        const targetNorm = kataToHira(normalizeJp(read));
        const plainNorm = kataToHira(normalizeJp(plain));
        const allAlts = finalSegments.flatMap((alts) => alts);
        const exact = allAlts.some((a) => {
          const n = kataToHira(normalizeJp(a));
          return n === targetNorm || n === plainNorm;
        });
        logActivity(1);
        saveState();
        recStatus.textContent = exact
          ? `Excelente! Ouvido: "${bestJoined}"`
          : `Ouvido: "${bestJoined}" · Alvo: ${plain} (${read}).`;
      };
      sr.start();
    });

    bNext.addEventListener('click', () => { idx++; paint(); });
  };
  paint();
}

/* =========================================================================
   TOOL 3C: HANDS-FREE AUDIO (Dedicated keepalive + clean MediaSession teardown)
   ========================================================================= */
function initHandsFree(ctx) {
  stopHandsFree();
  const area = $('listen-handsfree-area');
  const state = getState();
  area.textContent = '';

  const selScope = el('select');
  selScope.setAttribute('aria-label', 'Fila do modo mãos livres');
  [['due', 'Itens SRS vencidos hoje'], ['learned', 'Lições concluídas'], ['n5', 'Iniciante (Fases 1–5)']].forEach(([v, l]) => {
    const o = el('option', null, l); o.value = v; selScope.appendChild(o);
  });
  const selPause = el('select');
  selPause.setAttribute('aria-label', 'Pausa para repetição');
  [['1500', 'Pausa 1,5s'], ['2500', 'Pausa 2,5s'], ['4000', 'Pausa 4s']].forEach(([v, l]) => {
    const o = el('option', null, l); o.value = v; if (v === '2500') o.selected = true; selPause.appendChild(o);
  });
  const fRow = el('div', 'tool-filters');
  fRow.appendChild(selScope);
  fRow.appendChild(selPause);
  area.appendChild(fRow);

  const stage = el('div', 'hf-stage');
  const notice = el('p', 'small muted', 'Escolha uma fila e toque em Iniciar.');
  notice.setAttribute('aria-live', 'polite');
  const big = el('div', 'med-jp jp', '—');
  const meaning = el('div', 'meaning', '');
  stage.appendChild(notice);
  stage.appendChild(big);
  stage.appendChild(meaning);

  const ctrls = el('div', 'hf-controls');
  const bPrev = el('button', 'secondary', '⏮ Anterior');
  bPrev.type = 'button';
  const bPlay = el('button', 'primary', '▶ Iniciar');
  bPlay.type = 'button';
  const bNext = el('button', 'secondary', 'Próximo ⏭');
  bNext.type = 'button';
  ctrls.appendChild(bPrev);
  ctrls.appendChild(bPlay);
  ctrls.appendChild(bNext);
  stage.appendChild(ctrls);
  area.appendChild(stage);

  let queue = [];
  let idx = 0;

  const buildQueue = () => {
    const scope = selScope.value;
    if (scope === 'due') {
      const due = getDueItems(state, ctx.itemIndex).map((r) => ctx.itemIndex[r.id]).filter(Boolean);
      if (due.length) {
        notice.textContent = `Fila: ${due.length} itens SRS vencidos.`;
        return due;
      }
      notice.textContent = 'Nenhum item SRS vencido hoje — usando amostra das primeiras lições.';
      return ctx.course.lessons.slice(0, 6).flatMap((l) => l.items || []);
    }
    if (scope === 'learned') {
      const learned = ctx.course.lessons.filter((l) => state.lessons[l.id] && state.lessons[l.id].learned).flatMap((l) => l.items || []);
      if (learned.length) {
        notice.textContent = `Fila: ${learned.length} itens concluídos.`;
        return learned;
      }
      notice.textContent = 'Nenhuma lição concluída ainda — usando amostra N5.';
    }
    return ctx.course.lessons.filter((l) => l.phase <= 5).flatMap((l) => l.items || []);
  };

  const updateMS = (it) => {
    if (!('mediaSession' in navigator) || !it) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: toPlain(it.text),
        artist: it.meaning || it.sound || 'Nihongo v5.0',
        album: 'Modo Mãos Livres',
      });
      navigator.mediaSession.setActionHandler('play', () => { if (!hfRunning) start(); });
      navigator.mediaSession.setActionHandler('pause', () => stop());
      navigator.mediaSession.setActionHandler('previoustrack', () => { idx = Math.max(0, idx - 1); playCurrent(); });
      navigator.mediaSession.setActionHandler('nexttrack', () => { idx = (idx + 1) % Math.max(1, queue.length); playCurrent(); });
    } catch {}
  };

  const playCurrent = async () => {
    if (!hfRunning || !queue.length) return;
    const myGen = ++hfGen;
    const it = queue[idx % queue.length];
    big.textContent = toPlain(it.text);
    meaning.textContent = it.meaning || it.sound || '';
    notice.textContent = `Item ${(idx % queue.length) + 1}/${queue.length}`;
    updateMS(it);

    await speakAsync(it, false);
    if (!hfRunning || myGen !== hfGen) return;
    const pauseMs = Number(selPause.value) || 2500;
    await new Promise((r) => setTimeout(r, pauseMs));
    if (!hfRunning || myGen !== hfGen) return;
    idx = (idx + 1) % queue.length;
    playCurrent();
  };

  const start = () => {
    queue = buildQueue();
    if (!queue.length) return;
    hfRunning = true;
    bPlay.textContent = '■ Parar';
    setKeepAlive(true);
    requestWakeLock('handsfree');
    playCurrent();
  };

  const stop = () => {
    stopHandsFree();
    stopAudio();
    bPlay.textContent = '▶ Iniciar';
  };

  bPlay.addEventListener('click', () => { if (hfRunning) stop(); else start(); });
  bPrev.addEventListener('click', () => { if (queue.length) { idx = (idx - 1 + queue.length) % queue.length; playCurrent(); } });
  bNext.addEventListener('click', () => { if (queue.length) { idx = (idx + 1) % queue.length; playCurrent(); } });
}

/* =========================================================================
   TOOL 4A: DICTATION (Fixed IME + Level Filter)
   ========================================================================= */
function initDictation(ctx) {
  const area = $('write-dict-area');
  const state = getState();
  area.textContent = '';

  const selLvl = el('select');
  selLvl.setAttribute('aria-label', 'Filtrar ditado por nível JLPT');
  [['all', 'Todos os níveis'], ['N5', 'N5'], ['N4', 'N4'], ['N3', 'N3'], ['N2', 'N2'], ['N1', 'N1']].forEach(([v, l]) => {
    const o = el('option', null, l); o.value = v; selLvl.appendChild(o);
  });
  const fRow = el('div', 'tool-filters');
  fRow.appendChild(selLvl);
  area.appendChild(fRow);
  const box = el('div');
  area.appendChild(box);

  const nextQ = () => {
    box.textContent = '';
    const lvl = selLvl.value;
    const pool = ctx.course.lessons
      .filter((l) => lvl === 'all' || l.level === lvl)
      .flatMap((l) => (l.items || []).concat(l.words || []))
      .filter((it) => it.kind === 'vocab' && it.reading);
    if (!pool.length) {
      box.appendChild(el('p', 'muted', 'Sem palavras para este filtro.'));
      return;
    }
    const it = pool[Math.floor(Math.random() * pool.length)];
    const expectedPlain = toPlain(it.text);
    const expectedRead = it.reading || toReading(it.text);
    const targetScript = it.script === 'katakana' ? 'katakana' : it.script === 'hiragana' ? 'hiragana' : 'mixed';
    let answered = false;

    const st = el('div', 'stage');
    st.appendChild(el('div', 'meaning', it.meaning));
    const ar = el('div', 'row center');
    ar.appendChild(makeAudioBtn(it, 'Ouvir (R)', false));
    ar.appendChild(makeAudioBtn(it, 'Devagar', true));
    st.appendChild(ar);
    box.appendChild(st);

    const inp = el('input', 'ime-input jp');
    inp.type = 'text';
    inp.setAttribute('enterkeyhint', 'done');
    inp.setAttribute('autocomplete', 'off');
    inp.setAttribute('autocapitalize', 'none');
    inp.setAttribute('aria-label', 'Digite a palavra ouvida em romaji ou kana');
    inp.placeholder = targetScript === 'katakana' ? 'Romaji → Katakana (ex.: ko-hi-)' : 'Romaji → Kana (ex.: tabemasu)';
    attachIME(inp, () => (targetScript === 'katakana' ? 'katakana' : 'hiragana'));
    box.appendChild(inp);

    const fb = el('div');
    fb.setAttribute('aria-live', 'polite');
    const row = el('div', 'row center');
    const bCheck = el('button', 'primary', 'Conferir');
    bCheck.type = 'button';
    bCheck.addEventListener('click', () => {
      if (answered) return;
      const res = matchReadingAnswer(inp.value, expectedPlain, expectedRead, targetScript);
      if (res.wrongScript) {
        inp.classList.remove('is-shake');
        void inp.offsetWidth;
        inp.classList.add('is-shake');
        setTimeout(() => inp.classList.remove('is-shake'), 380);
        fb.textContent = '';
        fb.appendChild(el('div', 'feedback soft', `Quase! Escreva em ${res.expectedScript === 'katakana' ? 'Katakana' : 'Hiragana'}.`));
        return;
      }
      if (!res.ok) {
        inp.classList.remove('is-shake');
        void inp.offsetWidth;
        inp.classList.add('is-shake');
        setTimeout(() => inp.classList.remove('is-shake'), 380);
      }
      answered = true;
      inp.disabled = true;
      bCheck.disabled = true;
      recordPracticeResult(state, ctx.itemIndex, it.id, res.ok);
      saveState();
      fb.textContent = '';
      fb.appendChild(el('div', `feedback ${res.ok ? 'ok' : 'err'}`, res.ok ? `Correto! ${expectedPlain} (${expectedRead})` : `Resposta: ${expectedPlain} (${expectedRead})`));
      const bn = el('button', 'primary', 'Próxima');
      bn.type = 'button';
      bn.addEventListener('click', nextQ);
      row.appendChild(bn);
      setTimeout(() => bn.focus(), 20);
    });
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (!answered) bCheck.click();
        else nextQ();
      }
    });
    row.appendChild(bCheck);
    box.appendChild(fb);
    box.appendChild(row);
    speak(it, false);
    setTimeout(() => inp.focus(), 40);
  };

  selLvl.addEventListener('change', nextQ);
  nextQ();
}

/* =========================================================================
   TOOL 5: GRADED READING (20 texts + continuous audio + fixed AUTO tap + 2 Qs)
   ========================================================================= */
function renderReadTool(ctx, initialId = null) {
  stopReadPlayback();
  const area = $('read-area');
  const state = getState();
  area.textContent = '';

  if (initialId && readFilterState.level !== 'all') {
    const targetDoc = ctx.readings.find((r) => r.id === initialId);
    if (targetDoc && targetDoc.level !== readFilterState.level) {
      readFilterState.level = 'all';
    }
  }

  const fRow = el('div', 'tool-filters');
  const gLvl = el('div', 'field-group');
  const lLvl = el('label', 'field-label', 'Nível');
  lLvl.setAttribute('for', 'read-level-filter');
  const selLvl = el('select');
  selLvl.id = 'read-level-filter';
  [['all', 'Todos (20)'], ['N5', 'N5 (4)'], ['N4', 'N4 (4)'], ['N3', 'N3 (4)'], ['N2', 'N2 (4)'], ['N1', 'N1 (4)']].forEach(([v, l]) => {
    const o = el('option', null, l); o.value = v; if (v === readFilterState.level) o.selected = true; selLvl.appendChild(o);
  });
  gLvl.appendChild(lLvl);
  gLvl.appendChild(selLvl);

  const gDoc = el('div', 'field-group');
  gDoc.style.flex = '1.6 1 220px';
  const lDoc = el('label', 'field-label', 'Texto');
  lDoc.setAttribute('for', 'read-doc-filter');
  const selDoc = el('select');
  selDoc.id = 'read-doc-filter';
  gDoc.appendChild(lDoc);
  gDoc.appendChild(selDoc);

  fRow.appendChild(gLvl);
  fRow.appendChild(gDoc);
  area.appendChild(fRow);

  const body = el('div');
  area.appendChild(body);
  const inspector = el('div', 'word-inspector');
  inspector.hidden = true;
  area.appendChild(inspector);

  const findTokenSRSId = (tok) => {
    const customId = `custom:read:${tok[0]}:${tok[1]}`;
    if (state.srs[customId]) return customId;
    const hit = Object.values(ctx.itemIndex).find(
      (it) => it && toPlain(it.text) === tok[0] && normalizeJp(toReading(it.reading || it.text)) === normalizeJp(tok[1])
    );
    return hit && state.srs[hit.id] ? hit.id : null;
  };

  const openInspector = (tok, btn) => {
    document.querySelectorAll('.tok-btn.selected').forEach((n) => n.classList.remove('selected'));
    btn.classList.add('selected');
    inspector.textContent = '';
    inspector.hidden = false;

    const head = el('div', 'row between');
    head.style.marginTop = '0';
    const title = el('div');
    title.appendChild(el('strong', 'jp', tok[0]));
    if (tok[1] && tok[1] !== tok[0]) title.appendChild(el('span', 'small muted', ` (${tok[1]})`));
    head.appendChild(title);
    const bClose = el('button', 'secondary', '✕');
    bClose.type = 'button';
    bClose.setAttribute('aria-label', 'Fechar inspetor de palavra');
    bClose.style.minHeight = '36px';
    bClose.addEventListener('click', () => { inspector.hidden = true; btn.classList.remove('selected'); });
    head.appendChild(bClose);
    inspector.appendChild(head);
    inspector.appendChild(el('p', 'small', `${tok[2]} ${tok[3] ? `· ${tok[3]}` : ''}`));

    const existingId = findTokenSRSId(tok);
    const act = el('div', 'row');
    act.appendChild(makeAudioBtn(tok[1] || tok[0], 'Ouvir', false));
    const bAdd = el('button', 'primary', existingId ? 'Já está no SRS' : '+ Enviar para SRS');
    bAdd.type = 'button';
    bAdd.disabled = !!existingId;
    bAdd.addEventListener('click', () => {
      const cid = `custom:read:${tok[0]}:${tok[1]}`;
      state.customItems[cid] = {
        id: cid,
        kind: 'vocab',
        script: 'mixed',
        text: tok[1] && tok[1] !== tok[0] ? `{${tok[0]}|${tok[1]}}` : tok[0],
        reading: tok[1] || tok[0],
        meaning: tok[2],
      };
      hydrateCustomItems(state, ctx.itemIndex);
      state.srs[cid] = normalizeSRSRecord(null, cid, todayISO());
      logActivity(1);
      saveState();
      btn.classList.add('in-srs');
      bAdd.textContent = 'Adicionado ao SRS!';
      bAdd.disabled = true;
    });
    act.appendChild(bAdd);
    inspector.appendChild(act);
  };

  const renderDoc = (doc) => {
    stopReadPlayback();
    readFilterState.id = doc.id;
    body.textContent = '';
    inspector.hidden = true;
    const masteredWords = getMasteredWordsSet(state, ctx.itemIndex);
    const fMode = state.furiganaMode || 'on';

    const head = el('div', 'row between');
    head.appendChild(el('div', null, `${doc.level} · ${doc.ptTitle} (${doc.title})`));
    const bFull = el('button', 'audio-btn', '▶ Ouvir texto completo');
    bFull.type = 'button';
    head.appendChild(bFull);
    body.appendChild(head);

    const sentNodes = [];
    doc.sentences.forEach((s) => {
      const card = el('div', 'read-sentence');
      const line = el('div', 'read-tokens jp');
      line.setAttribute('lang', 'ja');
      s.tokens.forEach((tok) => {
        if (!tok[1] && !tok[2]) {
          line.appendChild(el('span', 'tok-punct', tok[0]));
          return;
        }
        const b = el('button', 'tok-btn');
        b.type = 'button';
        if (findTokenSRSId(tok)) b.classList.add('in-srs');
        // CRITICAL FIX: interactivePeek:false inside <button> avoids nested focusable element & stopPropagation!
        if (tok[1] && tok[1] !== tok[0]) {
          b.appendChild(renderRuby(`{${tok[0]}|${tok[1]}}`, { mode: fMode, masteredWords, interactivePeek: false }));
        } else {
          b.textContent = tok[0];
        }
        b.addEventListener('click', () => openInspector(tok, b));
        line.appendChild(b);
      });
      card.appendChild(line);
      const pt = el('p', 'small muted', s.pt);
      pt.style.marginTop = '6px';
      const plainS = s.tokens.map((t) => t[0]).join('');
      const sRow = el('div', 'row between');
      sRow.appendChild(pt);
      sRow.appendChild(makeAudioBtn(plainS, 'Ouvir', false));
      card.appendChild(sRow);
      sentNodes.push({ card, plainS });
      body.appendChild(card);
    });

    bFull.addEventListener('click', async () => {
      if (readPlaying) {
        stopReadPlayback();
        bFull.textContent = '▶ Ouvir texto completo';
        return;
      }
      readPlaying = true;
      const myGen = ++readPlayGen;
      bFull.textContent = '■ Parar leitura';
      for (let i = 0; i < sentNodes.length; i++) {
        if (!readPlaying || myGen !== readPlayGen) break;
        sentNodes.forEach((n, j) => n.card.classList.toggle('playing', j === i));
        await speakAsync(sentNodes[i].plainS, false);
        if (!readPlaying || myGen !== readPlayGen) break;
        await new Promise((r) => setTimeout(r, 450));
      }
      sentNodes.forEach((n) => n.card.classList.remove('playing'));
      readPlaying = false;
      bFull.textContent = '▶ Ouvir texto completo';
    });

    // Comprehension Questions (2 per reading)
    const qWrap = el('div', 'read-quiz-box');
    qWrap.appendChild(el('h3', null, 'Compreensão do texto'));
    (doc.questions || []).forEach((qObj, qi) => {
      const qCard = el('div', 'read-q');
      qCard.appendChild(el('strong', 'small', `${qi + 1}. ${qObj.q}`));
      const oWrap = el('div', 'options');
      const fb = el('div');
      fb.setAttribute('aria-live', 'polite');
      const btns = [];
      const correctOptText = qObj.options[qObj.answer];
      const shuffledOpts = shuffle(qObj.options.slice());
      shuffledOpts.forEach((opt) => {
        const b = el('button', 'small', opt);
        b.type = 'button';
        b.addEventListener('click', () => {
          const ok = opt === correctOptText;
          b.classList.add(ok ? 'correct' : 'wrong');
          if (!ok) {
            btns.forEach((bx) => { if (bx.textContent === correctOptText) bx.classList.add('correct'); });
          }
          btns.forEach((bx) => { bx.disabled = true; });
          const qKey = `${doc.id}:${qi}`;
          if (!state.readingQuizDone[qKey]) {
            state.readingQuizDone[qKey] = true;
            if (ok) state.stats.right++; else state.stats.wrong++;
            logActivity(1);
            saveState();
          }
          fb.appendChild(el('div', `feedback ${ok ? 'ok' : 'err'}`, `${ok ? 'Correto!' : 'Quase!'} ${qObj.explanation}`));
        });
        btns.push(b);
        oWrap.appendChild(b);
      });
      qCard.appendChild(oWrap);
      qCard.appendChild(fb);
      qWrap.appendChild(qCard);
    });
    body.appendChild(qWrap);

    // Idempotent completion button (prevents infinite activity farming!)
    const doneRow = el('div', 'row center');
    const isDone = !!state.readingsDone[doc.id];
    const bDone = el('button', isDone ? 'secondary' : 'primary', isDone ? '✓ Leitura concluída' : 'Marcar leitura como concluída');
    bDone.type = 'button';
    bDone.disabled = isDone;
    bDone.addEventListener('click', () => {
      if (state.readingsDone[doc.id]) return;
      state.readingsDone[doc.id] = Date.now();
      logActivity(3);
      saveState();
      bDone.textContent = '✓ Leitura concluída';
      bDone.className = 'secondary';
      bDone.disabled = true;
    });
    doneRow.appendChild(bDone);
    body.appendChild(doneRow);
  };

  const populateDocs = (pickId) => {
    const filtered = ctx.readings.filter((r) => readFilterState.level === 'all' || r.level === readFilterState.level);
    selDoc.textContent = '';
    filtered.forEach((r) => {
      const done = state.readingsDone[r.id] ? ' ✓' : '';
      const o = el('option', null, `${r.level} · ${r.ptTitle}${done}`);
      o.value = r.id;
      selDoc.appendChild(o);
    });
    const chosen = filtered.find((r) => r.id === pickId) || filtered[0];
    if (chosen) {
      selDoc.value = chosen.id;
      renderDoc(chosen);
    }
  };

  selLvl.addEventListener('change', () => { readFilterState.level = selLvl.value; populateDocs(null); });
  selDoc.addEventListener('change', () => {
    const d = ctx.readings.find((r) => r.id === selDoc.value);
    if (d) renderDoc(d);
  });
  populateDocs(initialId || readFilterState.id);
}

/* =========================================================================
   TOOL 6: GLOBAL FUZZY DICTIONARY (Debounced, Romaji ー, Filters Preserved)
   ========================================================================= */
function renderDictTool(ctx, preserveFilters = false) {
  const area = $('dict-area');
  const state = getState();
  if (!preserveFilters) {
    dictFilterState = { mode: 'search', guideId: 'particles', q: '', level: 'all', kind: 'all' };
  }
  area.textContent = '';

  const seg = el('div', 'segmented');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Alternar entre busca no dicionário e guias de referência');
  const bSearch = el('button', dictFilterState.mode !== 'guides' ? 'active' : '', 'Busca Global');
  bSearch.type = 'button';
  bSearch.setAttribute('aria-pressed', String(dictFilterState.mode !== 'guides'));
  const bGuides = el('button', dictFilterState.mode === 'guides' ? 'active' : '', 'Guias de Referência');
  bGuides.type = 'button';
  bGuides.setAttribute('aria-pressed', String(dictFilterState.mode === 'guides'));
  seg.appendChild(bSearch);
  seg.appendChild(bGuides);
  area.appendChild(seg);

  const pane = el('div');
  area.appendChild(pane);

  const setMode = (nextMode) => {
    if (dictFilterState.mode === nextMode) return;
    dictFilterState.mode = nextMode;
    bSearch.classList.toggle('active', nextMode === 'search');
    bSearch.setAttribute('aria-pressed', String(nextMode === 'search'));
    bGuides.classList.toggle('active', nextMode === 'guides');
    bGuides.setAttribute('aria-pressed', String(nextMode === 'guides'));
    paintPane();
  };

  bSearch.addEventListener('click', () => setMode('search'));
  bGuides.addEventListener('click', () => setMode('guides'));

  const paintGuides = () => {
    pane.textContent = '';
    const fRow = el('div', 'tool-filters');
    const gSel = el('div', 'field-group');
    gSel.style.flex = '1 1 260px';
    const lSel = el('label', 'field-label', 'Tema do guia');
    lSel.setAttribute('for', 'ref-guide-select');
    const sel = el('select');
    sel.id = 'ref-guide-select';
    REFERENCE_GUIDES.forEach((g) => {
      const o = el('option', null, g.title);
      o.value = g.id;
      if (g.id === dictFilterState.guideId) o.selected = true;
      sel.appendChild(o);
    });
    gSel.appendChild(lSel);
    gSel.appendChild(sel);
    fRow.appendChild(gSel);
    pane.appendChild(fRow);

    const content = el('div');
    pane.appendChild(content);

    const drawGuide = (gid) => {
      const guide = REFERENCE_GUIDES.find((g) => g.id === gid) || REFERENCE_GUIDES[0];
      if (!guide) return;
      dictFilterState.guideId = guide.id;
      content.textContent = '';

      const masteredWords = getMasteredWordsSet(state, ctx.itemIndex);
      const fMode = state.furiganaMode || 'on';

      content.appendChild(el('p', 'muted small ref-guide-intro', guide.intro));
      const list = el('div', 'ref-guide-list');
      guide.entries.forEach((entry) => {
        const card = el('article', 'ref-entry');
        const head = el('div', 'ref-entry-head');
        head.appendChild(el('strong', null, entry.label));
        head.appendChild(makeAudioBtn(toPlain(entry.jp), 'Ouvir', false));
        card.appendChild(head);

        card.appendChild(el('p', 'small', entry.rule));

        const jpEl = el('div', 'ref-entry-jp jp');
        jpEl.setAttribute('lang', 'ja');
        jpEl.appendChild(renderRuby(entry.jp, { mode: fMode, masteredWords }));
        card.appendChild(jpEl);

        if (entry.pt) {
          card.appendChild(el('div', 'small muted', entry.pt));
        }
        if (entry.tip) {
          const tipEl = el('p', 'ref-entry-tip small');
          tipEl.appendChild(renderRuby(entry.tip, { mode: fMode, masteredWords }));
          card.appendChild(tipEl);
        }
        list.appendChild(card);
      });
      content.appendChild(list);
    };

    sel.addEventListener('change', () => drawGuide(sel.value));
    drawGuide(dictFilterState.guideId);
  };

  const paintSearch = () => {
    pane.textContent = '';
    const fRow = el('div', 'tool-filters');
    const gQ = el('div', 'field-group');
    gQ.style.flex = '1.5 1 220px';
    const lQ = el('label', 'field-label', 'Buscar termo');
    lQ.setAttribute('for', 'dict-search-input');
    const inp = el('input');
    inp.id = 'dict-search-input';
    inp.type = 'search';
    inp.setAttribute('enterkeyhint', 'search');
    inp.setAttribute('autocomplete', 'off');
    inp.setAttribute('autocapitalize', 'none');
    inp.value = dictFilterState.q;
    inp.placeholder = 'Ex.: tabemasu, ko-hi-, obrigado, 山';
    gQ.appendChild(lQ);
    gQ.appendChild(inp);

    const gLvl = el('div', 'field-group');
    const lLvl = el('label', 'field-label', 'Nível');
    lLvl.setAttribute('for', 'dict-level-filter');
    const selLvl = el('select');
    selLvl.id = 'dict-level-filter';
    [['all', 'Todos os níveis'], ['N5', 'N5'], ['N4', 'N4'], ['N3', 'N3'], ['N2', 'N2'], ['N1', 'N1']].forEach(([v, l]) => {
      const o = el('option', null, l); o.value = v; if (v === dictFilterState.level) o.selected = true; selLvl.appendChild(o);
    });
    gLvl.appendChild(lLvl);
    gLvl.appendChild(selLvl);

    const gKind = el('div', 'field-group');
    const lKind = el('label', 'field-label', 'Tipo');
    lKind.setAttribute('for', 'dict-kind-filter');
    const selKind = el('select');
    selKind.id = 'dict-kind-filter';
    [['all', 'Todos os tipos'], ['vocab', 'Vocabulário'], ['kanji', 'Kanji'], ['grammar', 'Gramática'], ['kana', 'Kana']].forEach(([v, l]) => {
      const o = el('option', null, l); o.value = v; if (v === dictFilterState.kind) o.selected = true; selKind.appendChild(o);
    });
    gKind.appendChild(lKind);
    gKind.appendChild(selKind);

    fRow.appendChild(gQ);
    fRow.appendChild(gLvl);
    fRow.appendChild(gKind);
    pane.appendChild(fRow);

    const countLbl = el('p', 'small muted');
    const list = el('div', 'dict-list');
    pane.appendChild(countLbl);
    pane.appendChild(list);

    // Pre-indexed lesson map (eliminates O(N*L) LESSONS.find inside keystroke loop!)
    const lessonById = new Map(ctx.course.lessons.map((l) => [l.id, l]));
    const entries = Object.values(ctx.itemIndex).filter((it) => it && it.id && it.text);

    const runSearch = () => {
      dictFilterState.q = inp.value;
      dictFilterState.level = selLvl.value;
      dictFilterState.kind = selKind.value;

      const rawQ = inp.value.trim().toLowerCase();
      const kanaQ = rawQ ? kataToHira(convertRomaji(rawQ, 'hiragana', true)) : '';
      const masteredWords = getMasteredWordsSet(state, ctx.itemIndex);
      const fMode = state.furiganaMode || 'on';

      const matches = entries.filter((it) => {
        if (dictFilterState.level !== 'all' && it.level !== dictFilterState.level) return false;
        if (dictFilterState.kind !== 'all' && it.kind !== dictFilterState.kind) return false;
        if (!rawQ) return true;
        const plain = toPlain(it.text).toLowerCase();
        const read = kataToHira(toReading(it.reading || it.text)).toLowerCase();
        const mean = String(it.meaning || it.sound || '').toLowerCase();
        return plain.includes(rawQ) || read.includes(rawQ) || read.includes(kanaQ) || plain.includes(kanaQ) || mean.includes(rawQ);
      });

      countLbl.textContent = `${matches.length} resultado(s)${matches.length > 60 ? ' (exibindo os primeiros 60)' : ''}.`;
      list.textContent = '';

      if (!matches.length) {
        const empty = el('div', 'empty-state');
        empty.appendChild(el('p', 'muted small', 'Nenhum termo encontrado para esta busca e filtros.'));
        const bClear = el('button', 'secondary', 'Limpar busca e filtros');
        bClear.type = 'button';
        bClear.addEventListener('click', () => {
          inp.value = '';
          selLvl.value = 'all';
          selKind.value = 'all';
          runSearch();
          inp.focus();
        });
        empty.appendChild(bClear);
        list.appendChild(empty);
        return;
      }

      matches.slice(0, 60).forEach((it) => {
        const row = el('div', 'dict-row');
        const left = el('div');
        const jp = el('strong', 'jp');
        jp.setAttribute('lang', 'ja');
        jp.appendChild(renderRuby(it.text, { mode: fMode, masteredWords }));
        left.appendChild(jp);
        if (it.reading && it.kind !== 'kana') left.appendChild(el('span', 'small muted', ` · ${it.reading}`));
        left.appendChild(el('div', 'small', it.meaning || it.sound || ''));
        row.appendChild(left);

        const right = el('div', 'row');
        right.style.margin = '0';
        if (it.level) right.appendChild(el('span', 'badge info', it.level));
        if (state.srs[it.id]) right.appendChild(el('span', 'badge ok', 'SRS'));
        right.appendChild(makeAudioBtn(it, 'Ouvir', false));
        const lic = lessonById.get(it.lessonId);
        if (lic) {
          const bJump = el('button', 'secondary', 'Lição');
          bJump.type = 'button';
          bJump.style.minHeight = '36px';
          bJump.addEventListener('click', () => ctx.dispatchAction({ actionType: 'lesson', payload: { id: lic.id } }));
          right.appendChild(bJump);
        }
        row.appendChild(right);
        list.appendChild(row);
      });
    };

    inp.addEventListener('input', debounce(runSearch, 150));
    selLvl.addEventListener('change', runSearch);
    selKind.addEventListener('change', runSearch);
    runSearch();
  };

  const paintPane = () => {
    if (dictFilterState.mode === 'guides') paintGuides();
    else paintSearch();
  };

  paintPane();
}
