// Progress Tab (Progresso): JLPT N5-N1 mastery bars, weak items & conjugation rules,
// 12-week heatmap, 7-day forecast, resilient offline audio pack, and hardened Backup/Import/Reset.

import { downloadOfflineAudioPack, getCachedAudioCount, uniqueAudioFiles } from '../audio.js';
import { getStreakDays, getWeakestConjugationRule } from '../coach.js';
import { CONJUGATION_FORMS } from '../conjugation.js';
import { getDueItems, getLevelProgress, isLeech } from '../srs.js';
import {
  exportStateJSON,
  getIDBStatusText,
  getState,
  importStateJSON,
  resetAllState,
} from '../state.js';
import {
  $,
  addDays,
  countMasteredKanjiItems,
  el,
  fmtDate,
  toPlain,
  todayISO,
} from '../utils.js';

let listenersBound = false;
let lastCtx = null;

function renderHeatmap(box, activity) {
  box.textContent = '';
  const today = todayISO();
  const NS = 'http://www.w3.org/2000/svg';
  const cell = 13;
  const gap = 3;
  const cols = 12;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${cols * (cell + gap)} ${7 * (cell + gap) + 18}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Calendário de estudo das últimas 12 semanas');

  const start = addDays(today, -(cols * 7 - 1));
  for (let i = 0; i < cols * 7; i++) {
    const dt = addDays(start, i);
    const col = Math.floor(i / 7);
    const row = i % 7;
    const val = activity[dt] || 0;
    const fill =
      val === 0
        ? 'var(--surface2)'
        : val < 5
          ? 'oklch(82% 0.08 142)'
          : val < 15
            ? 'oklch(68% 0.12 142)'
            : 'var(--matcha-solid)';
    const rect = document.createElementNS(NS, 'rect');
    rect.setAttribute('x', String(col * (cell + gap)));
    rect.setAttribute('y', String(row * (cell + gap)));
    rect.setAttribute('width', String(cell));
    rect.setAttribute('height', String(cell));
    rect.setAttribute('rx', '3');
    rect.setAttribute('fill', fill);
    const title = document.createElementNS(NS, 'title');
    title.textContent = `${fmtDate(dt)}: ${val} ação(ões)`;
    rect.appendChild(title);
    svg.appendChild(rect);
  }
  box.appendChild(svg);

  const legend = el('div', 'hm-legend');
  legend.appendChild(el('span', null, 'Menos'));
  ['var(--surface2)', 'oklch(82% 0.08 142)', 'oklch(68% 0.12 142)', 'var(--matcha-solid)'].forEach((c) => {
    const sw = el('span', 'hm-sw');
    sw.style.background = c;
    legend.appendChild(sw);
  });
  legend.appendChild(el('span', null, 'Mais'));
  box.appendChild(legend);
}

function renderForecast(box, state) {
  box.textContent = '';
  const today = todayISO();
  const counts = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, i);
    let n = 0;
    Object.values(state.srs || {}).forEach((rec) => {
      if (!rec || !rec.due) return;
      if (i === 0 ? rec.due <= d : rec.due === d) n++;
    });
    counts.push({ date: d, label: i === 0 ? 'Hoje' : fmtDate(d), n });
  }
  const maxVal = Math.max(0, ...counts.map((c) => c.n));
  const total7 = counts.reduce((acc, c) => acc + c.n, 0);
  const peakIdx = maxVal > 0 ? counts.findIndex((c) => c.n === maxVal) : -1;
  const hl = $('forecast-headline');
  if (hl) {
    hl.textContent = total7 === 0
      ? 'Nenhuma revisão agendada para os próximos 7 dias.'
      : `${total7} revisão(ões) nos próximos 7 dias — pico em ${counts[peakIdx].label} (${counts[peakIdx].n}).`;
  }
  const max = Math.max(1, maxVal);
  const NS = 'http://www.w3.org/2000/svg';
  const w = 360;
  const h = 115;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Previsão de revisões para os próximos 7 dias');

  counts.forEach((c, i) => {
    const x = i * 50 + 10;
    const bh = Math.round((c.n / max) * 68);
    const y = 84 - bh;
    const rect = document.createElementNS(NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', '34');
    rect.setAttribute('height', String(Math.max(3, bh)));
    rect.setAttribute('rx', '6');
    rect.setAttribute('fill', i === peakIdx ? 'var(--aka-solid)' : 'var(--color-border-strong)');
    svg.appendChild(rect);

    const num = document.createElementNS(NS, 'text');
    num.setAttribute('x', String(x + 17));
    num.setAttribute('y', String(Math.max(14, y - 5)));
    num.setAttribute('text-anchor', 'middle');
    num.setAttribute('fill', 'var(--ink)');
    num.setAttribute('font-size', '11');
    num.setAttribute('font-weight', '700');
    num.textContent = String(c.n);
    svg.appendChild(num);

    const lbl = document.createElementNS(NS, 'text');
    lbl.setAttribute('x', String(x + 17));
    lbl.setAttribute('y', '104');
    lbl.setAttribute('text-anchor', 'middle');
    lbl.setAttribute('fill', 'var(--muted)');
    lbl.setAttribute('font-size', '10.5');
    lbl.textContent = c.label;
    svg.appendChild(lbl);
  });
  box.appendChild(svg);
}

export function renderProgress(ctx) {
  lastCtx = ctx;
  const state = getState();
  const today = todayISO();
  const lessons = ctx.course.lessons;
  const doneCount = lessons.filter((l) => state.lessons[l.id] && state.lessons[l.id].learned).length;
  const due = getDueItems(state, ctx.itemIndex, { today });
  const totalAns = (state.stats.right || 0) + (state.stats.wrong || 0);

  $('st-lessons').textContent = `${doneCount}/${lessons.length}`;
  $('st-srs').textContent = String(Object.keys(state.srs || {}).length);
  $('st-due').textContent = String(due.length);
  $('st-acc').textContent = totalAns ? `${Math.round(((state.stats.right || 0) / totalAns) * 100)}%` : '—';

  // JLPT N5-N1 bars
  const barsBox = $('level-bars-box');
  barsBox.textContent = '';
  getLevelProgress(state, lessons).forEach((lp) => {
    const row = el('div', 'level-bar-row');
    const head = el('div', 'level-bar-head');
    head.appendChild(el('strong', null, `${lp.level} · ${lp.doneLessons}/${lp.totalLessons} lições`));
    const ret = lp.retentionPct != null ? ` · retenção ${lp.retentionPct}%` : '';
    head.appendChild(el('span', 'muted num', `${lp.masteredItems}/${lp.totalItems} dominados${ret}`));
    row.appendChild(head);
    const barWrap = el('div', 'progress matcha');
    const bar = el('div');
    bar.style.width = `${lp.lessonPct}%`;
    barWrap.appendChild(bar);
    row.appendChild(barWrap);
    barsBox.appendChild(row);
  });

  // Weak items + leeches
  const weakList = $('weak-list');
  weakList.textContent = '';
  const weak = Object.values(state.srs || {})
    .filter((r) => r && ctx.itemIndex[r.id] && ((r.wrong || 0) > 0 || isLeech(r)))
    .sort((a, b) => (isLeech(b) ? 1 : 0) - (isLeech(a) ? 1 : 0) || b.wrong - a.wrong)
    .slice(0, 8);

  const btnWeak = $('btn-practice-weak');
  btnWeak.hidden = weak.length === 0;
  btnWeak.onclick = () => ctx.dispatchAction({ actionType: 'srs', payload: { weakOnly: true, limit: 15 } });

  if (!weak.length) {
    const empty = el('div', 'empty-state');
    empty.appendChild(el('p', 'muted small', 'Nenhum item crítico registrado ainda. Conforme você pratica, os mais difíceis aparecem aqui.'));
    const bGo = el('button', 'secondary', 'Abrir Prática');
    bGo.type = 'button';
    bGo.addEventListener('click', () => ctx.dispatchAction({ actionType: 'srs', payload: {} }));
    empty.appendChild(bGo);
    weakList.appendChild(empty);
  } else {
    weak.forEach((r) => {
      const it = ctx.itemIndex[r.id];
      const row = el('div', 'weak-row');
      const left = el('div');
      left.appendChild(el('strong', 'jp', toPlain(it.text)));
      left.appendChild(el('span', 'small muted', ` · ${it.meaning || it.sound || ''}`));
      row.appendChild(left);
      const badgeTxt = isLeech(r) ? `Crítico · ${r.wrong} erros` : `${r.wrong} erro(s)`;
      row.appendChild(el('span', `badge ${isLeech(r) ? 'err' : 'warn'} num`, badgeTxt));
      weakList.appendChild(row);
    });
  }

  // Weak conjugation rules summary
  const conjBox = $('weak-conj-box');
  conjBox.textContent = '';
  const conjEntries = Object.keys(state.conjStats || {})
    .map((key) => {
      const s = state.conjStats[key];
      const total = (s.right || 0) + (s.wrong || 0);
      if (!total) return null;
      const [family, formId] = key.split(':');
      const f = CONJUGATION_FORMS.find((x) => x.id === formId);
      return { family, formId, label: `${f ? f.label : formId} (${family})`, right: s.right, wrong: s.wrong, total, acc: Math.round((s.right / total) * 100) };
    })
    .filter(Boolean)
    .sort((a, b) => a.acc - b.acc)
    .slice(0, 4);

  if (conjEntries.length) {
    conjBox.appendChild(el('h3', null, 'Regras de conjugação recentes'));
    conjEntries.forEach((ce) => {
      const row = el('div', 'weak-row');
      row.appendChild(el('span', 'small', ce.label));
      const b = el('button', 'secondary', `Treinar (${ce.acc}%)`);
      b.type = 'button';
      b.style.minHeight = '36px';
      b.addEventListener('click', () => ctx.dispatchAction({ actionType: 'conjugation', payload: { family: ce.family, form: ce.formId } }));
      row.appendChild(b);
      conjBox.appendChild(row);
    });
  }

  // Analytics KPIs + charts
  $('st-streak').textContent = `${getStreakDays(state, today)}d`;
  $('st-today-acts').textContent = String((state.activity && state.activity[today]) || 0);
  $('st-today-mins').textContent = `${(state.studyMinutes && state.studyMinutes[today]) || 0}m`;
  $('st-mastered-kj').textContent = String(countMasteredKanjiItems(state, ctx.itemIndex));
  renderHeatmap($('heatmap-box'), state.activity || {});
  renderForecast($('forecast-box'), state);

  // Diagnostics
  const diag = $('diag-box');
  diag.textContent = '';
  const uniqueMP3 = uniqueAudioFiles().length;
  const valErrors =
    ctx.validation.errors.length +
    ctx.readingValidation.errors.length +
    ctx.conjValidation.errors.length +
    (ctx.roleplayValidation ? ctx.roleplayValidation.errors.length : 0) +
    (ctx.strokesValidation ? ctx.strokesValidation.errors.length : 0);
  const weakWriteCount = Object.keys(state.writeStats || {}).filter((ch) => (state.writeStats[ch]?.mistakes || 0) > 0).length;
  const rpDone = Object.keys(state.roleplaysDone || {}).length;
  const lastMock = (state.mockHistory || [])[0];
  const lines = [
    `Integridade: ${valErrors === 0 ? 'OK' : `${valErrors} aviso(s)`} · ${ctx.course.lessons.length} lições · ${ctx.readings.length} leituras · ${ctx.conjBank.length} verbos/adjetivos · ${(ctx.roleplays || []).length} diálogos.`,
    `Traços offline KanjiVG: ${ctx.strokesValidation ? ctx.strokesValidation.totalChars : 0} caracteres embutidos · ${weakWriteCount} para reforçar.`,
    `Diálogos concluídos: ${rpDone}/${(ctx.roleplays || []).length}` + (lastMock ? ` · Último simulado: JLPT ${lastMock.level} (${lastMock.pct}%)` : ''),
    `Manifesto de áudio limpo: ${uniqueMP3} arquivos únicos mapeados (sem chaves órfãs v3).`,
    `Armazenamento local: ${getIDBStatusText()}.`,
  ];
  const weakRule = getWeakestConjugationRule(state);
  if (weakRule) lines.push(`Regra de conjugação que pede atenção: ${weakRule.formLabel} (${weakRule.accPct}%).`);
  lines.forEach((ln) => diag.appendChild(el('p', 'muted small', ln)));

  if (!listenersBound) {
    listenersBound = true;
    bindBackupAndPWA();
  }
  updatePWAStatus();
}

export async function updatePWAStatus(preserveAudioMsg = false) {
  const elStatus = $('pwa-status');
  if (elStatus) {
    const swTxt = 'serviceWorker' in navigator ? 'Service Worker suportado' : 'Service Worker indisponível';
    if (navigator.storage && navigator.storage.persisted && navigator.storage.estimate) {
      try {
        const [persisted, est] = await Promise.all([navigator.storage.persisted(), navigator.storage.estimate()]);
        const mb = est && est.usage ? (est.usage / (1024 * 1024)).toFixed(2) : '0.00';
        elStatus.textContent = `${swTxt} · Armazenamento: ${persisted ? 'Persistente' : 'Padrão'} · Uso: ${mb} MB.`;
      } catch {
        elStatus.textContent = swTxt;
      }
    } else {
      elStatus.textContent = swTxt;
    }
  }
  if (!preserveAudioMsg) {
    const elAud = $('offline-audio-status');
    if (elAud) {
      const info = await getCachedAudioCount();
      elAud.textContent = info.supported
        ? `Áudios MP3 em cache offline: ${info.cached} de ${info.total} arquivos do manifesto.`
        : 'Cache API indisponível neste contexto (use HTTPS ou localhost).';
    }
  }
}

function bindBackupAndPWA() {
  $('btn-cache-audio').addEventListener('click', async () => {
    const status = $('offline-audio-status');
    if (!('caches' in window) || !/^https?:$/.test(window.location.protocol)) {
      status.textContent = 'Disponível apenas via HTTPS (GitHub Pages) ou localhost.';
      return;
    }
    const btn = $('btn-cache-audio');
    const wrap = $('cache-progress-wrap');
    const bar = $('cache-progress-bar');
    btn.disabled = true;
    wrap.hidden = false;
    bar.style.width = '0%';
    try {
      const res = await downloadOfflineAudioPack(({ done, total, saved, missingOnServer }) => {
        bar.style.width = `${Math.round((done / Math.max(1, total)) * 100)}%`;
        status.textContent = `Baixando pacote offline: ${done}/${total} (${saved} disponíveis${missingOnServer ? `, ${missingOnServer} ainda não publicados` : ''})...`;
      });
      status.textContent =
        `Pacote offline pronto: ${res.saved}/${res.total} MP3s salvos sem internet` +
        (res.missingOnServer
          ? ` (${res.missingOnServer} ainda não publicados em assets/audio/; usam fallback TTS).`
          : ' (100% offline!).');
      // Preserve our detailed completion summary instead of overwriting it!
      updatePWAStatus(true);
    } catch {
      status.textContent = 'Erro ao baixar pacote offline. Verifique a conexão.';
    } finally {
      btn.disabled = false;
    }
  });

  $('btn-persist-storage').addEventListener('click', async () => {
    const p = $('pwa-status');
    if (!navigator.storage || !navigator.storage.persist) {
      p.textContent = 'Este navegador não suporta persistência automática. Use o Backup JSON.';
      return;
    }
    const granted = await navigator.storage.persist();
    p.textContent = granted
      ? 'Persistência blindada ativada! O navegador não vai apagar seu progresso automaticamente.'
      : 'Permissão negada (no celular, instale o app na Tela Inicial para liberar).';
  });

  $('btn-export').addEventListener('click', () => {
    const blob = new Blob([exportStateJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nihongo-v5-backup-${todayISO()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('backup-msg').textContent = 'Backup exportado com sucesso!';
  });

  $('btn-import').addEventListener('click', () => $('input-import').click());
  $('input-import').addEventListener('change', (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importStateJSON(String(reader.result || ''), lastCtx.itemIndex);
      ev.target.value = '';
      if (!res.ok) {
        $('backup-msg').textContent = res.error;
        return;
      }
      lastCtx.syncFuriganaBtn();
      renderProgress(lastCtx);
      $('backup-msg').textContent = 'Progresso importado e mesclado no Nihongo v5!';
    };
    reader.readAsText(file);
  });

  const modal = $('modal-reset');
  const bCancel = $('btn-reset-cancel');
  const bConfirm = $('btn-reset-confirm');
  if (modal && bCancel && bConfirm) {
    $('btn-reset-all').addEventListener('click', () => {
      if (typeof modal.showModal === 'function') modal.showModal();
      else {
        if (!confirm('Zerar todo o progresso local? Essa ação não pode ser desfeita.')) return;
        resetAllState(lastCtx.itemIndex);
        lastCtx.syncFuriganaBtn();
        renderProgress(lastCtx);
        $('backup-msg').textContent = 'Progresso local zerado.';
      }
    });
    bCancel.addEventListener('click', () => modal.close());
    modal.addEventListener('click', (ev) => {
      if (ev.target === modal) modal.close();
    });
    bConfirm.addEventListener('click', () => {
      modal.close();
      resetAllState(lastCtx.itemIndex);
      lastCtx.syncFuriganaBtn();
      renderProgress(lastCtx);
      $('backup-msg').textContent = 'Progresso local zerado.';
    });
  } else {
    $('btn-reset-all').addEventListener('click', () => {
      if (!confirm('Zerar todo o progresso local? Essa ação não pode ser desfeita.')) return;
      resetAllState(lastCtx.itemIndex);
      lastCtx.syncFuriganaBtn();
      renderProgress(lastCtx);
      $('backup-msg').textContent = 'Progresso local zerado.';
    });
  }
}
