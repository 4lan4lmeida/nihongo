// Home Tab (Início): Smart Study Coach + Configurable 5/10/15/30-min Timer + Quick Actions.

import { buildSessionPlan, buildSmartCoach } from '../coach.js';
import { getState, logActivity, logStudyMinutes, saveState } from '../state.js';
import { $, el, haptic, releaseWakeLock, requestWakeLock } from '../utils.js';

let timerInt = null;
let lastCtx = null;

function getTimerState(state) {
  const preset = [5, 10, 15, 30].includes(Number(state.sessionMinutes)) ? Number(state.sessionMinutes) : 15;
  const totalSec = preset * 60;
  const ts = state.timerState;
  if (!ts || ts.preset !== preset) {
    return { preset, remainingSec: totalSec, running: false, endAt: 0 };
  }
  if (ts.running && ts.endAt > Date.now()) {
    return {
      preset,
      remainingSec: Math.max(0, Math.ceil((ts.endAt - Date.now()) / 1000)),
      running: true,
      endAt: ts.endAt,
    };
  }
  if (ts.running && ts.endAt <= Date.now()) {
    return { preset, remainingSec: 0, running: false, endAt: 0, justFinished: true };
  }
  return { preset, remainingSec: Math.max(0, Math.min(totalSec, ts.remainingSec)), running: false, endAt: 0 };
}

function stopTimerLoop() {
  if (timerInt) {
    clearInterval(timerInt);
    timerInt = null;
  }
}

export function renderHome(ctx) {
  lastCtx = ctx;
  const state = getState();
  const coach = buildSmartCoach(state, ctx.course, ctx.readings, ctx.itemIndex);

  // --- Slot 1: Smart Study Coach ---
  const coachSlot = $('home-coach-slot');
  coachSlot.textContent = '';
  const coachCard = el('div', 'card coach-card');
  coachCard.appendChild(el('div', 'coach-sun'));

  const topRow = el('div', 'row between');
  topRow.style.marginTop = '0';
  const badge = el('span', coach.dueCount >= 15 ? 'badge today' : 'badge info', coach.dueCount > 0 ? `${coach.dueCount} revisões hoje` : 'Em dia');
  topRow.appendChild(badge);
  if (coach.streak > 0) {
    topRow.appendChild(el('span', 'small muted num', `Sequência: ${coach.streak}d`));
  }
  coachCard.appendChild(topRow);

  const h1 = el('h1', null, coach.headline);
  h1.style.marginTop = '10px';
  coachCard.appendChild(h1);
  coachCard.appendChild(el('p', 'muted small', coach.reason));

  const kpis = el('div', 'coach-kpis num');
  const k1 = el('span');
  k1.appendChild(el('strong', null, String(coach.todayActs)));
  k1.appendChild(document.createTextNode(' ações hoje'));
  const k2 = el('span');
  k2.appendChild(el('strong', null, `${coach.todayMinutes}m`));
  k2.appendChild(document.createTextNode(' estudados'));
  kpis.appendChild(k1);
  kpis.appendChild(k2);
  if (coach.leechCount > 0) {
    const k3 = el('span');
    k3.appendChild(el('strong', null, String(coach.leechCount)));
    k3.appendChild(document.createTextNode(' críticos'));
    kpis.appendChild(k3);
  }
  coachCard.appendChild(kpis);

  const primaryBtn = el('button', 'primary btn-full', coach.primaryAction.label);
  primaryBtn.type = 'button';
  primaryBtn.id = 'btn-coach-primary';
  primaryBtn.addEventListener('click', () => ctx.dispatchAction(coach.primaryAction));
  coachCard.appendChild(primaryBtn);

  if (coach.secondaryChips.length) {
    const chipRow = el('div', 'row');
    chipRow.style.marginTop = '10px';
    coach.secondaryChips.forEach((chip) => {
      const b = el('button', 'secondary', chip.label);
      b.type = 'button';
      b.style.fontSize = '0.875rem';
      b.style.minHeight = '40px';
      b.addEventListener('click', () => ctx.dispatchAction(chip));
      chipRow.appendChild(b);
    });
    coachCard.appendChild(chipRow);
  }
  coachSlot.appendChild(coachCard);

  // --- Slot 2: Configurable Session Timer (5 / 10 / 15 / 30 min) ---
  const timerSlot = $('home-timer-slot');
  timerSlot.textContent = '';
  const timerCard = el('div', 'card');

  const tHead = el('div', 'row between');
  tHead.style.marginTop = '0';
  const tTitle = el('h2', null, 'Sessão guiada');
  tTitle.style.margin = '0';
  tHead.appendChild(tTitle);
  const tDisplay = el('strong', 'num', '15:00');
  tDisplay.id = 'timer-display';
  tDisplay.style.fontSize = '1.35rem';
  tHead.appendChild(tDisplay);
  timerCard.appendChild(tHead);

  const presetBar = el('div', 'segmented');
  presetBar.setAttribute('role', 'group');
  presetBar.setAttribute('aria-label', 'Duração da sessão');
  presetBar.style.marginTop = '10px';
  const currentTs = getTimerState(state);
  [5, 10, 15, 30].forEach((min) => {
    const b = el('button', currentTs.preset === min ? 'active' : '', `${min} min`);
    b.type = 'button';
    b.dataset.preset = String(min);
    b.setAttribute('aria-pressed', String(currentTs.preset === min));
    b.addEventListener('click', () => {
      stopTimerLoop();
      releaseWakeLock('timer');
      state.sessionMinutes = min;
      state.timerState = { preset: min, remainingSec: min * 60, running: false, endAt: 0 };
      saveState();
      haptic('tap');
      renderHome(ctx);
    });
    presetBar.appendChild(b);
  });
  timerCard.appendChild(presetBar);

  const prog = el('div', 'progress');
  const progBar = el('div');
  progBar.id = 'timer-bar';
  prog.appendChild(progBar);
  timerCard.appendChild(prog);

  const tBtns = el('div', 'row');
  const bStart = el('button', 'primary', 'Iniciar');
  bStart.type = 'button';
  bStart.id = 'btn-timer-start';
  const bPause = el('button', 'secondary', 'Pausar');
  bPause.type = 'button';
  bPause.id = 'btn-timer-pause';
  const bReset = el('button', 'secondary', 'Reiniciar');
  bReset.type = 'button';
  bReset.id = 'btn-timer-reset';
  tBtns.appendChild(bStart);
  tBtns.appendChild(bPause);
  tBtns.appendChild(bReset);
  timerCard.appendChild(tBtns);

  const plan = buildSessionPlan(currentTs.preset, state, ctx.course, ctx.itemIndex);
  const blockList = el('ol', 'session-blocks');
  plan.forEach((blk, idx) => {
    const li = el('li');
    li.id = `blk-${idx}`;
    li.appendChild(el('span', 'small', blk.label));
    const open = el('button', 'secondary', 'Abrir');
    open.type = 'button';
    open.addEventListener('click', () => {
      if (blk.jump === 'lesson' && coach.nextLesson) {
        ctx.dispatchAction({ actionType: 'lesson', payload: { id: coach.nextLesson.id } });
      } else if (blk.jump === 'srs') {
        ctx.dispatchAction({ actionType: 'srs', payload: { limit: currentTs.preset === 5 ? 10 : 0, weakOnly: false } });
      } else if (blk.jump === 'conjugation') {
        ctx.dispatchAction({ actionType: 'conjugation', payload: { form: 'adaptive' } });
      } else if (blk.jump === 'listen') {
        ctx.dispatchAction({ actionType: 'listen', payload: {} });
      }
    });
    li.appendChild(open);
    blockList.appendChild(li);
  });
  timerCard.appendChild(blockList);
  timerSlot.appendChild(timerCard);

  const paintTimer = (ts) => {
    const total = ts.preset * 60;
    const m = Math.floor(ts.remainingSec / 60);
    const s = ts.remainingSec % 60;
    const disp = $('timer-display');
    const bar = $('timer-bar');
    if (disp) disp.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    const elapsed = total - ts.remainingSec;
    if (bar) bar.style.width = `${Math.min(100, (elapsed / Math.max(1, total)) * 100)}%`;
    plan.forEach((blk, idx) => {
      const node = $(`blk-${idx}`);
      if (node) node.classList.toggle('active', ts.running && elapsed >= blk.startSec && elapsed < blk.endSec);
    });
    const stBtn = $('btn-timer-start');
    const paBtn = $('btn-timer-pause');
    if (stBtn) stBtn.disabled = ts.running;
    if (paBtn) paBtn.disabled = !ts.running;
  };

  const completeSession = (preset) => {
    stopTimerLoop();
    releaseWakeLock('timer');
    logStudyMinutes(preset);
    logActivity(2);
    state.timerState = { preset, remainingSec: 0, running: false, endAt: 0 };
    saveState();
    haptic('ok');
    if (lastCtx) renderHome(lastCtx);
  };

  if (currentTs.justFinished) {
    completeSession(currentTs.preset);
    return;
  }

  paintTimer(currentTs);
  stopTimerLoop();
  if (currentTs.running) {
    timerInt = setInterval(() => {
      const tsNow = getTimerState(getState());
      paintTimer(tsNow);
      if (tsNow.justFinished || tsNow.remainingSec <= 0) {
        completeSession(tsNow.preset);
      }
    }, 500);
  }

  bStart.addEventListener('click', () => {
    const cur = getTimerState(getState());
    const rem = cur.remainingSec > 0 ? cur.remainingSec : cur.preset * 60;
    state.timerState = { preset: cur.preset, remainingSec: rem, running: true, endAt: Date.now() + rem * 1000 };
    saveState();
    requestWakeLock('timer');
    renderHome(ctx);
  });
  bPause.addEventListener('click', () => {
    const cur = getTimerState(getState());
    state.timerState = { preset: cur.preset, remainingSec: cur.remainingSec, running: false, endAt: 0 };
    saveState();
    stopTimerLoop();
    releaseWakeLock('timer');
    paintTimer(getTimerState(getState()));
  });
  bReset.addEventListener('click', () => {
    const cur = getTimerState(getState());
    state.timerState = { preset: cur.preset, remainingSec: cur.preset * 60, running: false, endAt: 0 };
    saveState();
    stopTimerLoop();
    releaseWakeLock('timer');
    paintTimer(getTimerState(getState()));
  });

  // --- Slot 3: Quick Shortcuts ---
  const shortSlot = $('home-shortcuts-slot');
  shortSlot.textContent = '';
  const scCard = el('div', 'card');
  const scHead = el('h2', null, 'Atalhos rápidos');
  scHead.style.marginTop = '0';
  scCard.appendChild(scHead);

  const list = el('div', 'quick-link-list');
  const addShortcut = (title, sub, action, badgeText, badgeCls) => {
    const btn = el('button', 'quick-link');
    btn.type = 'button';
    const left = el('div');
    left.appendChild(el('strong', null, title));
    left.appendChild(el('span', 'sub', sub));
    btn.appendChild(left);
    if (badgeText) btn.appendChild(el('span', `badge ${badgeCls || ''}`, badgeText));
    btn.addEventListener('click', () => ctx.dispatchAction(action));
    list.appendChild(btn);
  };

  if (coach.nextLesson) {
    addShortcut(
      coach.nextLesson.title,
      coach.nextLesson.subtitle,
      { actionType: 'lesson', payload: { id: coach.nextLesson.id } },
      coach.nextLesson.level,
      coach.nextLesson.level === 'N1' ? 'n1' : 'info'
    );
  }
  addShortcut(
    'Treinador de Conjugação',
    coach.weakConj ? `Foco sugerido: ${coach.weakConj.formLabel} (${coach.weakConj.accPct}%)` : 'Prática adaptativa com explicação da regra no erro',
    { actionType: 'conjugation', payload: { form: 'adaptive' } },
    coach.weakConj ? 'Reforçar' : 'Novo',
    coach.weakConj ? 'warn' : 'info'
  );
  if (coach.nextReading) {
    addShortcut(
      `Leitura: ${coach.nextReading.ptTitle}`,
      `${coach.nextReading.title} · ${coach.nextReading.sentences.length} frases + 2 perguntas`,
      { actionType: 'read', payload: { id: coach.nextReading.id } },
      coach.nextReading.level,
      'ok'
    );
  }
  scCard.appendChild(list);
  shortSlot.appendChild(scCard);
}
