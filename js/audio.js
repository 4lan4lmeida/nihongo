// Hybrid Audio Engine for Nihongo v5.0:
// - Negative 404 cache (missing MP3s fail fast once, no repeated 404 storms)
// - Bounded LRU decoded AudioBuffer cache (max 60 files)
// - Slow playback (0.65x) via HTMLAudioElement + preservesPitch (no chipmunk/bass pitch drop!)
// - Dedicated #audio-keepalive element for Hands-Free silent WAV so stopSources() never kills it
// - Failsafe timeout on speechSynthesis so Android/Chrome never hangs Hands-Free queues
// - Tracks user-recorded Audio playback in stopAudio() so voices never overlap

import { $, el, toPlain, toReading } from './utils.js';

export const MEDIA_CACHE_NAME = 'nihongo-media-v1';
const MAX_LRU_ENTRIES = 60;
const SILENT_WAV =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let audioMap = {};
let jaVoice = null;
let audioGen = 0;
let toastTimer = null;
let audioCtx = null;
let activeSource = null;
let activeExternalAudio = null;

// LRU cache: Map preserves insertion order
const mp3Cache = new Map();
// Negative cache for missing 404 files on disk
const missingFiles = new Set();

export function setAudioManifest(map) {
  audioMap = map || {};
}

export function getAudioManifest() {
  return audioMap;
}

export function uniqueAudioFiles() {
  const seen = new Set();
  const out = [];
  Object.keys(audioMap).forEach((k) => {
    const f = audioMap[k];
    if (f && !seen.has(f)) {
      seen.add(f);
      out.push(f);
    }
  });
  return out;
}

function getAudioPlayer() {
  return $('audio-player');
}

function getKeepAliveEl() {
  return $('audio-keepalive');
}

export function setKeepAlive(active) {
  const ka = getKeepAliveEl();
  if (!ka) return;
  if (active) {
    if (!ka.src) ka.src = SILENT_WAV;
    ka.volume = 0.01;
    ka.loop = true;
    ka.play().catch(() => {});
  } else {
    try {
      ka.pause();
      ka.currentTime = 0;
    } catch {
      // ignore
    }
  }
}

export function detectVoice() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const voices = window.speechSynthesis.getVoices() || [];
  jaVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ja')) || null;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  detectVoice();
  window.speechSynthesis.onvoiceschanged = detectVoice;
}

export function trackExternalAudio(audioObj) {
  if (activeExternalAudio && activeExternalAudio !== audioObj) {
    try { activeExternalAudio.pause(); } catch {}
  }
  activeExternalAudio = audioObj;
}

export function stopSources() {
  if (activeSource) {
    try {
      activeSource.onended = null;
      activeSource.stop();
    } catch {
      // ignore
    }
    activeSource = null;
  }
  const player = getAudioPlayer();
  if (player) {
    try {
      player.onended = null;
      player.onerror = null;
      player.pause();
      player.currentTime = 0;
    } catch {
      // ignore
    }
  }
  if (activeExternalAudio) {
    try {
      activeExternalAudio.onended = null;
      activeExternalAudio.pause();
    } catch {
      // ignore
    }
    activeExternalAudio = null;
  }
}

export function stopAudio() {
  audioGen++;
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  stopSources();
  clearTimeout(toastTimer);
  const toast = $('audio-toast');
  if (toast) toast.hidden = true;
}

export function showAudioToast(msg, isErr = false) {
  const t = $('audio-toast');
  if (!t) return;
  t.textContent = '';
  t.appendChild(el('span', null, msg));
  const stopBtn = el('button', null, 'Parar');
  stopBtn.type = 'button';
  stopBtn.addEventListener('click', stopAudio);
  t.appendChild(stopBtn);
  t.className = isErr ? 'err' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.hidden = true;
  }, isErr ? 6500 : 8000);
}

export function lookupRecordedFiles(candidates) {
  for (let i = 0; i < candidates.length; i++) {
    const c = String(candidates[i] || '').replace(/＿/g, '').trim();
    if (!c) continue;
    const mapped = audioMap[c];
    if (mapped && !missingFiles.has(mapped)) return [mapped];
    const sents = c.match(/[^。]+。?/g);
    if (sents && sents.length > 1) {
      const queue = [];
      let ok = true;
      sents.forEach((s) => {
        const f = audioMap[s.trim()];
        if (!f || missingFiles.has(f)) ok = false;
        else queue.push(f);
      });
      if (ok && queue.length) return queue;
    }
  }
  return null;
}

function lruGet(file) {
  if (!mp3Cache.has(file)) return null;
  const val = mp3Cache.get(file);
  mp3Cache.delete(file);
  mp3Cache.set(file, val);
  return val;
}

function lruSet(file, promise) {
  if (mp3Cache.has(file)) mp3Cache.delete(file);
  mp3Cache.set(file, promise);
  if (mp3Cache.size > MAX_LRU_ENTRIES) {
    const oldest = mp3Cache.keys().next().value;
    mp3Cache.delete(oldest);
  }
}

function fetchMP3(file) {
  if (missingFiles.has(file)) return Promise.reject(new Error('cached-404'));
  return fetch(`assets/audio/${file}`).then((r) => {
    if (!r.ok) {
      if (r.status === 404) missingFiles.add(file);
      throw new Error(`HTTP ${r.status}`);
    }
    return r.arrayBuffer();
  });
}

function decodeMP3(file) {
  const cached = lruGet(file);
  if (cached) return cached;
  const p = fetchMP3(file).then(
    (buf) =>
      new Promise((resolve, reject) => {
        const res = audioCtx.decodeAudioData(buf, resolve, reject);
        if (res && res.catch) res.catch(reject);
      })
  );
  p.catch(() => mp3Cache.delete(file));
  lruSet(file, p);
  return p;
}

/**
 * Plays slow MP3s (0.65x) via HTMLAudioElement with preservesPitch=true so vocal pitch stays natural.
 */
function playSlowElement(files, display, ttsText, gen, onDone) {
  const player = getAudioPlayer();
  if (!player) {
    speakTTS(ttsText, true, gen, onDone);
    return;
  }
  const q = files.slice();
  const next = () => {
    if (gen !== audioGen) return;
    const f = q.shift();
    if (!f) {
      clearTimeout(toastTimer);
      const t = $('audio-toast');
      if (t) t.hidden = true;
      if (onDone) onDone();
      return;
    }
    if (missingFiles.has(f)) {
      speakTTS(ttsText, true, gen, onDone);
      return;
    }
    player.src = `assets/audio/${f}`;
    player.preservesPitch = true;
    player.mozPreservesPitch = true;
    player.webkitPreservesPitch = true;
    player.playbackRate = 0.65;
    player.onended = () => {
      if (gen === audioGen) next();
    };
    player.onerror = () => {
      missingFiles.add(f);
      if (gen === audioGen) speakTTS(ttsText, true, gen, onDone);
    };
    showAudioToast(`MP3 lento (0.65x): ${display}`, false);
    player.play().catch(() => {
      if (gen === audioGen) speakTTS(ttsText, true, gen, onDone);
    });
  };
  next();
}

function playRecorded(files, display, ttsText, slow, gen, onDone) {
  if (slow) {
    playSlowElement(files, display, ttsText, gen, onDone);
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !window.fetch) {
    speakTTS(ttsText, false, gen, onDone);
    return;
  }
  if (!audioCtx) audioCtx = new AC();
  const res = audioCtx.state === 'suspended' ? audioCtx.resume() : Promise.resolve();
  Promise.race([Promise.resolve(res), new Promise((r) => setTimeout(r, 450))])
    .then(() => {
      if (gen !== audioGen) return;
      const q = files.slice();
      const next = () => {
        if (gen !== audioGen) return;
        const f = q.shift();
        if (!f) {
          clearTimeout(toastTimer);
          const t = $('audio-toast');
          if (t) t.hidden = true;
          if (onDone) onDone();
          return;
        }
        decodeMP3(f)
          .then((buffer) => {
            if (gen !== audioGen) return;
            const src = audioCtx.createBufferSource();
            src.buffer = buffer;
            src.playbackRate.value = 1;
            src.connect(audioCtx.destination);
            activeSource = src;
            src.onended = () => {
              if (gen === audioGen) {
                activeSource = null;
                next();
              }
            };
            showAudioToast(`MP3: ${display}`, false);
            src.start();
          })
          .catch(() => {
            if (gen === audioGen) speakTTS(ttsText, false, gen, onDone);
          });
      };
      next();
    })
    .catch(() => {
      if (gen === audioGen) speakTTS(ttsText, false, gen, onDone);
    });
}

function speakTTS(spoken, slow, gen, onDone) {
  if (gen !== audioGen) return;
  if (!('speechSynthesis' in window)) {
    const bv = $('banner-voice');
    if (bv) bv.hidden = false;
    showAudioToast('Sem MP3 local e sem síntese de voz disponível.', true);
    if (onDone) setTimeout(onDone, 700);
    return;
  }
  detectVoice();
  if (!jaVoice) {
    const bv = $('banner-voice');
    if (bv) bv.hidden = false;
  }
  const synth = window.speechSynthesis;
  const u = new SpeechSynthesisUtterance(spoken);
  u.lang = 'ja-JP';
  u.rate = slow ? 0.65 : spoken.length <= 2 ? 0.85 : 0.92;
  if (jaVoice) u.voice = jaVoice;
  window.__nihongoUtt = u;

  let finished = false;
  const finishOnce = (errMsg) => {
    if (finished || gen !== audioGen) return;
    finished = true;
    clearTimeout(hangTimer);
    if (errMsg) {
      showAudioToast(errMsg, true);
      const bv = $('banner-voice');
      if (bv) bv.hidden = false;
    } else {
      clearTimeout(toastTimer);
      const t = $('audio-toast');
      if (t) t.hidden = true;
    }
    if (onDone) onDone();
  };

  // Failsafe prevents Chrome/Android speechSynthesis from hanging Hands-Free forever
  const maxWaitMs = Math.max(4500, spoken.length * 420 + 2500);
  const hangTimer = setTimeout(() => finishOnce(null), maxWaitMs);

  showAudioToast(`Voz${slow ? ' lenta (0.65x): ' : ': '}${spoken}`, false);
  u.onend = () => finishOnce(null);
  u.onerror = (ev) => {
    if (ev && (ev.error === 'interrupted' || ev.error === 'canceled')) {
      clearTimeout(hangTimer);
      return;
    }
    finishOnce('Falha no áudio. Verifique volume de mídia e voz ja-JP.');
  };

  const run = () => {
    if (gen !== audioGen) {
      clearTimeout(hangTimer);
      return;
    }
    if (synth.paused) synth.resume();
    synth.speak(u);
  };
  if (synth.speaking || synth.pending) {
    synth.cancel();
    setTimeout(run, 120);
  } else {
    run();
  }
}

export function speak(textOrItem, slow = false, onDone = null) {
  let cands = [];
  let ttsText = '';
  let display = '';
  if (typeof textOrItem === 'object' && textOrItem) {
    const plain = toPlain(textOrItem.text);
    const read = textOrItem.audio || textOrItem.reading || toReading(textOrItem.text);
    cands = [textOrItem.audio, plain, read];
    ttsText = String(read || plain).split('/')[0].replace(/[（()）〜]/g, '').trim();
    display = plain;
  } else {
    const s = String(textOrItem || '');
    cands = [toPlain(s), toReading(s)];
    ttsText = toReading(s).trim();
    display = toPlain(s).trim();
  }
  ttsText = ttsText.replace(/＿/g, '').trim();
  if (!ttsText) {
    if (onDone) onDone();
    return;
  }
  const gen = ++audioGen;
  stopSources();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  const files = lookupRecordedFiles(cands);
  if (files) {
    playRecorded(files, display, ttsText, !!slow, gen, onDone);
  } else {
    speakTTS(ttsText, !!slow, gen, onDone);
  }
}

export function speakAsync(textOrItem, slow = false) {
  return new Promise((resolve) => speak(textOrItem, slow, resolve));
}

export function preloadItemAudio(textOrItem) {
  let cands = [];
  if (typeof textOrItem === 'object' && textOrItem) {
    const plain = toPlain(textOrItem.text);
    const read = textOrItem.audio || textOrItem.reading || toReading(textOrItem.text);
    cands = [textOrItem.audio, plain, read];
  } else {
    const s = String(textOrItem || '');
    cands = [toPlain(s), toReading(s)];
  }
  const files = lookupRecordedFiles(cands);
  if (!files || !files.length) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !window.fetch) return;
  if (!audioCtx) audioCtx = new AC();
  files.forEach((f) => decodeMP3(f).catch(() => {}));
}

export function playIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'polygon');
  p.setAttribute('points', '6 4 20 12 6 20 6 4');
  svg.appendChild(p);
  return svg;
}

export function makeAudioBtn(target, label, slow = false) {
  const b = el('button', 'audio-btn');
  b.type = 'button';
  b.appendChild(playIcon());
  b.appendChild(document.createTextNode(label || (slow ? 'Devagar' : 'Ouvir')));
  b.addEventListener('click', () => speak(target, !!slow));
  return b;
}

export async function getCachedAudioCount() {
  const total = uniqueAudioFiles().length;
  if (!('caches' in window)) return { supported: false, cached: 0, total };
  try {
    const cache = await caches.open(MEDIA_CACHE_NAME);
    const keys = await cache.keys();
    const cached = keys.filter((req) => req.url.includes('/assets/audio/')).length;
    return { supported: true, cached, total };
  } catch {
    return { supported: false, cached: 0, total };
  }
}

/**
 * Downloads available MP3s into CacheStorage cleanly (single cache write via SW when active,
 * otherwise direct put; records 404s in negative cache and never overwrites completion summary).
 */
export async function downloadOfflineAudioPack(onProgress) {
  const files = uniqueAudioFiles();
  const total = files.length;
  let done = 0;
  let ok = 0;
  let skipped = 0;
  let missingOnServer = 0;
  let cursor = 0;
  const CONCURRENCY = 6;
  const swActive = !!(navigator.serviceWorker && navigator.serviceWorker.controller);

  const cache = await caches.open(MEDIA_CACHE_NAME);
  async function worker() {
    while (cursor < total) {
      const file = files[cursor++];
      const url = new URL(`./assets/audio/${file}`, document.baseURI).href;
      const hit = await cache.match(url);
      if (hit) {
        skipped++;
      } else if (missingFiles.has(file)) {
        missingOnServer++;
      } else {
        try {
          const resp = await fetch(url);
          if (resp && resp.ok) {
            ok++;
            if (!swActive) {
              await cache.put(url, resp);
            }
          } else {
            missingFiles.add(file);
            missingOnServer++;
          }
        } catch {
          missingOnServer++;
        }
      }
      done++;
      if (onProgress) onProgress({ done, total, saved: ok + skipped, missingOnServer });
    }
  }

  const workers = [];
  for (let w = 0; w < CONCURRENCY; w++) workers.push(worker());
  await Promise.all(workers);
  return { total, saved: ok + skipped, added: ok, skipped, missingOnServer };
}
