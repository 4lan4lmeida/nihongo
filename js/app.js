// Nihongo v5.2 Main Entry Point (ES module, zero bundler, offline-first PWA)

import { setAudioManifest, speak, stopAudio } from './audio.js';
import { getState, getTheme, initState, saveState, setExternalSyncHandler, setTheme } from './state.js';
import { $, debounce, haptic, withTransition } from './utils.js';
import {
  validateConjugationBank,
  validateCourse,
  validateReadings,
  validateRoleplays,
  validateStrokesOffline,
} from './validator.js';
import { renderHome } from './views/home.js';
import { openLesson, renderLessonsView } from './views/lessons.js';
import {
  openPracticeTool,
  refreshActivePracticeForFurigana,
  refreshTraceTheme,
  showPracticeHub,
  stopAllPracticeMedia,
} from './views/practice.js';
import { renderProgress, updatePWAStatus } from './views/progress.js';

let currentView = 'home';
let activeShortcutHandler = null;
let waitingWorker = null;
let deferredInstallPrompt = null;

function buildItemIndex(course) {
  const idx = {};
  (course.lessons || []).forEach((lic) => {
    (lic.items || []).concat(lic.words || []).forEach((it) => {
      idx[it.id] = { lessonId: lic.id, lessonTitle: lic.title, level: lic.level, phase: lic.phase, ...it };
    });
  });
  return idx;
}

function syncThemeBtn() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const btn = $('btn-theme-toggle');
  btn.textContent = dark ? 'Escuro' : 'Claro';
  btn.setAttribute('aria-pressed', String(dark));
}

function syncFuriganaBtn() {
  const m = getState().furiganaMode || 'on';
  const btn = $('btn-furigana-toggle');
  btn.textContent = m === 'on' ? 'Furigana: ON' : m === 'auto' ? 'Furigana: AUTO' : 'Furigana: OFF';
  btn.setAttribute('aria-pressed', String(m !== 'off'));
  btn.title = m === 'auto'
    ? 'AUTO (SRS): oculta furigana apenas dos itens exatamente dominados no SRS.'
    : 'Alternar Furigana: ON → AUTO → OFF';
}

function syncNetPill() {
  const pill = $('net-pill');
  const online = navigator.onLine !== false;
  pill.hidden = online;
  pill.textContent = online ? 'Online' : 'Offline';
  pill.className = online ? 'net-pill' : 'net-pill offline';
}

async function boot() {
  let course;
  let readings;
  let audioManifest;
  let conjBank;
  let strokesOffline;
  let roleplays;

  try {
    const [cRes, rRes, aRes, cjRes, stRes, rpRes] = await Promise.all([
      fetch('./data/course-data.json'),
      fetch('./data/readings-data.json'),
      fetch('./data/audio-manifest.json'),
      fetch('./data/conjugation-data.json'),
      fetch('./data/strokes-offline.json'),
      fetch('./data/roleplay-data.json'),
    ]);
    if (!cRes.ok || !rRes.ok || !aRes.ok || !cjRes.ok || !stRes.ok || !rpRes.ok) {
      throw new Error('Falha ao carregar arquivos JSON em data/.');
    }
    [course, readings, audioManifest, conjBank, strokesOffline, roleplays] = await Promise.all([
      cRes.json(),
      rRes.json(),
      aRes.json(),
      cjRes.json(),
      stRes.json(),
      rpRes.json(),
    ]);
  } catch (err) {
    $('boot-loading').textContent = '';
    const msg = document.createElement('p');
    msg.textContent = `Erro ao iniciar o app via HTTP: ${err.message}. Use GitHub Pages ou "python3 gerar_audio.py --serve".`;
    $('boot-loading').appendChild(msg);
    return;
  }

  setAudioManifest(audioManifest);
  const itemIndex = buildItemIndex(course);
  await initState(itemIndex);

  const validation = validateCourse(course);
  const readingValidation = validateReadings(readings);
  const conjValidation = validateConjugationBank(conjBank);
  const roleplayValidation = validateRoleplays(roleplays);
  const strokesValidation = validateStrokesOffline(strokesOffline, course);
  const allErrors = [
    ...validation.errors,
    ...readingValidation.errors,
    ...conjValidation.errors,
    ...roleplayValidation.errors,
    ...strokesValidation.errors,
  ];
  if (allErrors.length) {
    const bVal = $('banner-validation');
    bVal.hidden = false;
    bVal.textContent = `Aviso de integridade: ${allErrors.slice(0, 4).join(' | ')}`;
  }

  const ctx = {
    course,
    readings,
    conjBank,
    strokesOffline,
    roleplays,
    itemIndex,
    validation,
    readingValidation,
    conjValidation,
    roleplayValidation,
    strokesValidation,
    syncFuriganaBtn,
    setShortcutHandler(fn) { activeShortcutHandler = fn; },
    dispatchAction(action) {
      if (!action) return;
      if (action.actionType === 'lesson') {
        showView('lessons');
        openLesson(ctx, action.payload.id, 'learn', true);
      } else if (action.actionType === 'srs') {
        showView('practice');
        openPracticeTool(ctx, 'srs', action.payload || {});
      } else if (action.actionType === 'conjugation') {
        showView('practice');
        openPracticeTool(ctx, 'conj', action.payload || {});
      } else if (action.actionType === 'read') {
        showView('practice');
        openPracticeTool(ctx, 'read', action.payload || {});
      } else if (action.actionType === 'listen') {
        showView('practice');
        openPracticeTool(ctx, 'listen', { sub: 'quiz' });
      } else if (action.actionType === 'handsfree') {
        showView('practice');
        openPracticeTool(ctx, 'listen', { sub: 'handsfree' });
      } else if (action.actionType === 'trace') {
        showView('practice');
        openPracticeTool(ctx, 'write', { sub: 'trace', ...(action.payload || {}) });
      } else if (action.actionType === 'roleplay') {
        showView('practice');
        openPracticeTool(ctx, 'roleplay', action.payload || {});
      } else if (action.actionType === 'mock') {
        showView('practice');
        openPracticeTool(ctx, 'mock', action.payload || {});
      }
    },
  };

  function syncTabIndicator(name) {
    const ind = $('tab-indicator');
    const nav = $('tabs');
    const activeBtn = nav ? nav.querySelector(`button[data-view="${name}"]`) : null;
    if (!ind || !nav || !activeBtn) return;
    const navRect = nav.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    if (!btnRect.width) return;
    const x = btnRect.left - navRect.left;
    ind.style.width = `${btnRect.width}px`;
    ind.style.transform = `translate3d(${x}px, 0, 0)`;
  }

  function showView(name) {
    const apply = () => {
      stopAllPracticeMedia();
      stopAudio();
      activeShortcutHandler = null;
      currentView = name;

      ['home', 'lessons', 'practice', 'progress'].forEach((v) => {
        $(`view-${v}`).hidden = v !== name;
      });
      document.querySelectorAll('#tabs button').forEach((btn) => {
        const on = btn.dataset.view === name;
        btn.classList.toggle('active', on);
        if (on) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
      });

      if (name === 'home') renderHome(ctx);
      else if (name === 'lessons') renderLessonsView(ctx);
      else if (name === 'practice') showPracticeHub(ctx);
      else if (name === 'progress') renderProgress(ctx);

      syncTabIndicator(name);
      window.scrollTo(0, 0);
    };
    withTransition(apply);
  }

  window.addEventListener('resize', debounce(() => syncTabIndicator(currentView), 80));

  setExternalSyncHandler(() => {
    syncFuriganaBtn();
    if (currentView === 'home') renderHome(ctx);
    else if (currentView === 'lessons') renderLessonsView(ctx);
    else if (currentView === 'practice') showPracticeHub(ctx);
    else if (currentView === 'progress') renderProgress(ctx);
  });

  $('btn-theme-toggle').addEventListener('click', () => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    syncThemeBtn();
    refreshTraceTheme();
    void root.offsetHeight;
    requestAnimationFrame(() => root.classList.remove('theme-switching'));
  });

  $('btn-furigana-toggle').addEventListener('click', () => {
    const order = ['on', 'auto', 'off'];
    const st = getState();
    const cur = order.indexOf(st.furiganaMode || 'on');
    st.furiganaMode = order[(cur + 1) % order.length];
    saveState();
    syncFuriganaBtn();
    haptic('tap');
    if (currentView === 'lessons' && !$('lessons-runner-pane').hidden) renderLessonsView(ctx);
    else if (currentView === 'practice') refreshActivePracticeForFurigana(ctx);
  });

  $('btn-quick-dict').addEventListener('click', () => {
    showView('practice');
    openPracticeTool(ctx, 'dict');
  });

  $('btn-voice-test').addEventListener('click', () => speak('こんにちは'));
  $('btn-voice-dismiss').addEventListener('click', () => { $('banner-voice').hidden = true; });

  document.querySelectorAll('#tabs button').forEach((btn) => {
    btn.addEventListener('click', () => showView(btn.dataset.view));
  });

  document.addEventListener('keydown', (ev) => {
    if (!activeShortcutHandler) return;
    const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    activeShortcutHandler(ev);
  });

  window.addEventListener('online', syncNetPill);
  window.addEventListener('offline', syncNetPill);
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    deferredInstallPrompt = ev;
    const btn = $('btn-install-pwa');
    if (btn) btn.hidden = false;
  });
  $('btn-install-pwa').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $('btn-install-pwa').hidden = true;
  });

  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          waitingWorker = reg.waiting;
          $('banner-update').hidden = false;
        }
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = nw;
              $('banner-update').hidden = false;
            }
          });
        });
        updatePWAStatus();
      })
      .catch(() => {});

    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !refreshing) {
        refreshing = true;
        window.location.reload();
      }
    });
  }
  $('btn-sw-update').addEventListener('click', () => {
    if (waitingWorker) waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    else window.location.reload();
  });

  setTheme(getTheme());
  syncThemeBtn();
  syncFuriganaBtn();
  syncNetPill();
  $('boot-loading').hidden = true;
  showView('home');
}

boot();
