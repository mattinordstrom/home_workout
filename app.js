/* Home workout timer — plain ES2020, no dependencies. */
(() => {
  'use strict';

  const el = {
    select:   document.getElementById('workout-select'),
    banner:   document.getElementById('banner'),
    context:  document.getElementById('context'),
    title:    document.getElementById('step-title'),
    timer:    document.getElementById('timer'),
    desc:     document.getElementById('step-desc'),
    nextUp:   document.getElementById('next-up'),
    cue:      document.getElementById('switch-cue'),
    icon:     document.getElementById('switch-icon'),
    bar:      document.getElementById('progress-bar'),
    start:    document.getElementById('start-btn'),
    prev:     document.getElementById('prev-btn'),
    next:     document.getElementById('next-btn'),
    restart:  document.getElementById('restart-btn'),
    reset:    document.getElementById('reset-btn'),
    sound:    document.getElementById('sound-toggle'),
    wake:     document.getElementById('wake-toggle'),
    listBtn:  document.getElementById('list-btn'),
    overlay:  document.getElementById('list-overlay'),
    listTitle: document.getElementById('list-title'),
    listBody: document.getElementById('list-body'),
    listClose: document.getElementById('list-close'),
    settingsBtn: document.getElementById('settings-btn'),
    settings: document.getElementById('settings-overlay'),
    settingsClose: document.getElementById('settings-close'),
    restInput: document.getElementById('rest-duration'),
  };

  const WARN_AT = 10;   // seconds remaining when the timer starts flashing
  const BEEP_AT = 3;    // beep on each of the final N seconds
  const SWITCH_CUE = 3;  // how many seconds the "switch side" cue stays up
  const SWITCH_LEAD = 2; // how many seconds before the handover the cue appears
  const DEFAULT_REST = 25;

  /* ---------------------------------------------------------------- state */

  const state = {
    steps: [],        // flattened steps across all blocks
    index: 0,
    remainingMs: 0,
    deadline: 0,      // performance.now() timestamp the current step ends at
    running: false,
    done: false,
    frame: null,
    lastShown: null,  // last whole second painted, so we only repaint on change
    switchBeeped: false,  // the side-switch cue has already sounded for this step
  };

  /* ------------------------------------------------------------ utilities */

  function showBanner(message, kind) {
    el.banner.textContent = message;
    el.banner.className = 'banner' + (kind === 'info' ? ' info' : '');
    el.banner.hidden = false;
  }

  function hideBanner() {
    el.banner.hidden = true;
  }

  /** Always a plain second count — a 90s step reads "90", never "1:30". */
  function formatTime(ms) {
    return String(Math.max(0, Math.ceil(ms / 1000)));
  }

  const totalDuration = () => state.steps.reduce((sum, s) => sum + s.duration, 0);

  /** Seconds-remaining at which a two-sided step hands over to the other side. */
  const switchSecond = (step) => (step && step.switchSide ? Math.floor(step.duration / 2) : -1);

  /** Seconds-remaining at which the cue goes up — SWITCH_LEAD ahead of the handover. */
  const switchCueSecond = (step) => {
    const at = switchSecond(step);
    return at < 0 ? -1 : at + SWITCH_LEAD;
  };

  /** True while the "switch side" cue should be on screen for the current step. */
  function switchCueActive() {
    if (state.done || !state.steps.length) return false;
    const from = switchCueSecond(state.steps[state.index]);
    if (from < 0) return false;
    const left = Math.ceil(state.remainingMs / 1000);
    return left > 0 && left <= from && left > from - SWITCH_CUE;
  }

  function elapsedSeconds() {
    let done = 0;
    for (let i = 0; i < state.index; i++) done += state.steps[i].duration;
    const step = state.steps[state.index];
    if (step) done += step.duration - Math.max(0, state.remainingMs / 1000);
    return done;
  }

  /* ---------------------------------------------------------------- audio */

  let audioCtx = null;
  let soundOn = localStorage.getItem('soundOn') !== 'false';

  function unlockAudio() {
    if (!soundOn) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (_) { /* audio is optional; never break the timer */ }
  }

  function beep(freq, durationMs, delayMs = 0) {
    if (!soundOn || !audioCtx || audioCtx.state !== 'running') return;
    try {
      const start = audioCtx.currentTime + delayMs / 1000;
      const end = start + durationMs / 1000;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      // short attack/release so the blip does not click
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.35, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    } catch (_) { /* ignore */ }
  }

  const countdownBeep = () => beep(660, 120);
  // two flat mid blips, deliberately unlike the phase and countdown tones
  const switchBeep = () => { beep(700, 150); beep(700, 150, 220); };
  const phaseBeep = (type) => {
    // exercise starts on a rising double blip, rest on a single lower one
    if (type === 'rest') {
      beep(440, 260);
    } else {
      beep(880, 140);
      beep(1180, 200, 170);
    }
  };

  function setSound(on) {
    soundOn = on;
    localStorage.setItem('soundOn', String(on));
    el.sound.setAttribute('aria-pressed', String(on));
    if (on) unlockAudio();
  }

  /* ------------------------------------------------------------ wake lock */

  let wakeLock = null;
  let wakeWanted = localStorage.getItem('wakeOn') !== 'false';
  const wakeSupported = 'wakeLock' in navigator;

  async function acquireWakeLock() {
    if (!wakeSupported || !wakeWanted || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (err) {
      wakeLock = null;
      showBanner(`Could not keep the screen awake: ${err.message}`, 'info');
    }
  }

  async function releaseWakeLock() {
    if (!wakeLock) return;
    try { await wakeLock.release(); } catch (_) { /* ignore */ }
    wakeLock = null;
  }

  function setWake(on) {
    wakeWanted = on;
    localStorage.setItem('wakeOn', String(on));
    el.wake.setAttribute('aria-pressed', String(on));
    if (on) acquireWakeLock(); else releaseWakeLock();
  }

  document.addEventListener('visibilitychange', () => {
    // the browser silently drops the lock when the page is hidden
    if (document.visibilityState === 'visible') acquireWakeLock();
  });
  window.addEventListener('pagehide', releaseWakeLock);

  /* -------------------------------------------------------- rest duration */

  const parseRest = (value) => {
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  let restDuration = parseRest(localStorage.getItem('restDuration')) || DEFAULT_REST;

  /** Apply a new default rest length to every rest step the JSON left without a duration. */
  function setRestDuration(seconds) {
    const delta = (seconds - restDuration) * 1000;
    restDuration = seconds;
    localStorage.setItem('restDuration', String(seconds));
    el.restInput.value = String(seconds);
    if (!delta) return;
    state.steps.forEach((step) => {
      if (step.usesRestSetting) step.duration = seconds;
    });
    const current = state.steps[state.index];
    if (!state.done && current && current.usesRestSetting) {
      state.remainingMs = Math.max(0, state.remainingMs + delta);
      if (state.running) state.deadline += delta;
    }
    render();
  }

  /* --------------------------------------------------------- data loading */

  function validate(data, file) {
    if (!Array.isArray(data)) throw new Error(`${file}: top level must be an array of blocks`);
    if (data.length === 0) throw new Error(`${file}: contains no blocks`);
    data.forEach((block, b) => {
      if (!block || typeof block !== 'object' || Array.isArray(block)) {
        throw new Error(`${file}: block ${b + 1} is not an object`);
      }
      if (typeof block.title !== 'string' || !block.title.trim()) {
        throw new Error(`${file}: block ${b + 1} is missing a title`);
      }
      if (!Array.isArray(block.steps) || block.steps.length === 0) {
        throw new Error(`${file}: block "${block.title}" has no steps`);
      }
      block.steps.forEach((step, s) => {
        const where = `${file}: "${block.title}" step ${s + 1}`;
        if (!step || typeof step !== 'object') throw new Error(`${where} is not an object`);
        if (typeof step.title !== 'string' || !step.title.trim()) throw new Error(`${where} is missing a title`);
        const restWithoutDuration = step.type === 'rest' && step.duration === undefined;
        if (!restWithoutDuration && (typeof step.duration !== 'number' || !Number.isFinite(step.duration) || step.duration <= 0)) {
          throw new Error(`${where} needs a positive numeric duration (got ${JSON.stringify(step.duration)})`);
        }
        if (step.type !== undefined && step.type !== 'rest' && step.type !== 'exercise') {
          throw new Error(`${where} has unknown type "${step.type}" (expected "rest" or "exercise")`);
        }
        if (step.switchSide !== undefined && typeof step.switchSide !== 'boolean') {
          throw new Error(`${where} has a non-boolean switchSide (got ${JSON.stringify(step.switchSide)})`);
        }
        if (step.switchSide === true && step.duration < 2) {
          throw new Error(`${where} is too short to split into two sides`);
        }
      });
    });
  }

  function flatten(blocks) {
    const steps = [];
    blocks.forEach((block, blockIndex) => {
      block.steps.forEach((step) => {
        const usesRestSetting = step.type === 'rest' && step.duration === undefined;
        steps.push({
          blockTitle: block.title,
          blockIndex,
          title: step.title,
          description: typeof step.description === 'string' ? step.description : '',
          duration: usesRestSetting ? restDuration : step.duration,
          usesRestSetting,
          type: step.type === 'rest' ? 'rest' : 'exercise',
          switchSide: step.switchSide === true,
        });
      });
    });
    return steps;
  }

  async function fetchJson(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    try {
      return await res.json();
    } catch (_) {
      throw new Error(`${url}: not valid JSON`);
    }
  }

  async function loadManifest() {
    try {
      const list = await fetchJson('workouts/index.json');
      if (!Array.isArray(list) || list.length === 0) throw new Error('workouts/index.json is empty');
      el.select.innerHTML = '';
      list.forEach((entry) => {
        const opt = document.createElement('option');
        opt.value = entry.file;
        opt.textContent = entry.name || entry.file;
        el.select.appendChild(opt);
      });
      const remembered = localStorage.getItem('workoutFile');
      if (remembered && list.some((e) => e.file === remembered)) el.select.value = remembered;
      await loadWorkout(el.select.value);
    } catch (err) {
      el.select.innerHTML = '<option>—</option>';
      showBanner(`Could not load the workout list. ${err.message}`);
    }
  }

  async function loadWorkout(file) {
    stop();
    try {
      const data = await fetchJson(`workouts/${file}`);
      validate(data, file);
      state.steps = flatten(data);
      state.index = 0;
      state.done = false;
      state.remainingMs = state.steps[0].duration * 1000;
      state.switchBeeped = false;
      localStorage.setItem('workoutFile', file);
      hideBanner();
      if (wakeSupported) {
        el.wake.disabled = false;
      } else {
        el.wake.disabled = true;
        el.wake.setAttribute('aria-pressed', 'false');
        showBanner('Screen wake lock is unavailable here — it needs https:// or localhost. See README.md.', 'info');
      }
      render();
    } catch (err) {
      state.steps = [];
      state.done = false;
      showBanner(err.message);
      render();
    }
  }

  /* -------------------------------------------------------------- drawing */

  function render() {
    const step = state.steps[state.index];

    if (!state.steps.length) {
      document.body.dataset.phase = 'idle';
      el.context.textContent = 'No workout loaded';
      el.title.textContent = 'Ready';
      el.icon.hidden = true;
      el.timer.textContent = '--';
      el.desc.textContent = '';
      el.desc.hidden = true;
      el.nextUp.textContent = '';
      el.bar.style.width = '0%';
    } else if (state.done) {
      document.body.dataset.phase = 'done';
      el.context.textContent = 'Workout complete';
      el.title.textContent = 'Done!';
      el.icon.hidden = true;
      el.timer.textContent = '0';
      el.desc.textContent = '💡 REMEMBER! Log activity in app';
      el.desc.hidden = false;
      el.nextUp.textContent = '';
      el.bar.style.width = '100%';
    } else {
      document.body.dataset.phase = step.type;
      el.context.textContent = `${step.blockTitle} · step ${state.index + 1} of ${state.steps.length}`;
      el.title.textContent = step.title;
      el.icon.hidden = !step.switchSide;
      el.timer.textContent = formatTime(state.remainingMs);
      el.desc.textContent = step.description;
      el.desc.hidden = !step.description;   // no empty bordered box
      const next = state.steps[state.index + 1];
      el.nextUp.textContent = next
        ? `Next: ${next.title}${next.switchSide ? ' \u21c4' : ''} · ${next.duration}s`
        : 'Last step';
      const total = totalDuration();
      el.bar.style.width = total ? `${(elapsedSeconds() / total) * 100}%` : '0%';
    }

    const secondsLeft = Math.ceil(state.remainingMs / 1000);
    const switching = switchCueActive();
    // Reserve the cue's box for the whole two-sided step (not just while it's
    // showing) so it can't push the layout around when it blinks on/off.
    el.cue.hidden = state.done || !step || !step.switchSide;
    el.cue.classList.toggle('visible', switching);
    el.timer.classList.toggle('switching', switching);
    el.timer.classList.toggle(
      'warning',
      !state.done && state.steps.length > 0 && state.running && secondsLeft <= WARN_AT && secondsLeft > 0
    );

    el.start.textContent = state.done ? 'Done' : state.running ? 'Pause' : 'Start';
    el.start.disabled = !state.steps.length || state.done;
    el.prev.disabled = !state.steps.length || state.index === 0;
    el.next.disabled = !state.steps.length || state.done;
    el.restart.disabled = !state.steps.length || state.done;
    el.reset.disabled = !state.steps.length;
    el.listBtn.disabled = !state.steps.length;
  }

  /* --------------------------------------------------------- exercise list */

  function openList() {
    if (!state.steps.length) return;
    el.listTitle.textContent = el.select.options[el.select.selectedIndex]?.textContent || 'Exercises';
    el.listBody.innerHTML = '';
    let list = null;
    let lastBlock = -1;
    let n = 0;
    let current = state.index;
    while (current >= 0 && state.steps[current].type === 'rest') current--;
    let currentLi = null;
    state.steps.forEach((step, i) => {
      if (step.type === 'rest') return;
      if (step.blockIndex !== lastBlock) {
        lastBlock = step.blockIndex;
        const h = document.createElement('h3');
        h.textContent = step.blockTitle;
        list = document.createElement('ol');
        el.listBody.append(h, list);
      }
      const li = document.createElement('li');
      const num = document.createElement('span');
      num.className = 'ex-num';
      num.textContent = `${++n}.`;
      const main = document.createElement('span');
      main.className = 'ex-main';
      main.textContent = step.title;
      if (step.switchSide) {
        const side = document.createElement('span');
        side.className = 'ex-side';
        side.title = 'Two-sided — switches halfway';
        side.textContent = '\u21c4';
        main.appendChild(side);
      }
      if (step.description) {
        const desc = document.createElement('span');
        desc.className = 'ex-desc';
        desc.textContent = step.description;
        main.appendChild(desc);
      }
      const dur = document.createElement('span');
      dur.className = 'ex-dur';
      dur.textContent = `${step.duration}s`;
      li.append(num, main, dur);
      if (i === current) {
        li.className = 'current';
        li.setAttribute('aria-current', 'step');
        currentLi = li;
      }
      list.appendChild(li);
    });
    el.overlay.hidden = false;
    currentLi?.scrollIntoView({ block: 'center' });
    el.listClose.focus();
  }

  function closeList() {
    el.overlay.hidden = true;
    el.listBtn.focus();
  }

  function openSettings() {
    el.settings.hidden = false;
    el.settingsClose.focus();
  }

  function closeSettings() {
    el.settings.hidden = true;
    el.settingsBtn.focus();
  }

  /* --------------------------------------------------------- timer engine */

  function tick() {
    if (!state.running) return;
    state.remainingMs = state.deadline - performance.now();

    if (state.remainingMs <= 0) {
      advance(true);
      return;
    }

    const shown = Math.ceil(state.remainingMs / 1000);
    if (shown !== state.lastShown) {
      state.lastShown = shown;
      if (!state.switchBeeped && shown <= switchCueSecond(state.steps[state.index])) {
        state.switchBeeped = true;
        switchBeep();
      }
      if (shown <= BEEP_AT) countdownBeep();
      render();
    }
    state.frame = requestAnimationFrame(tick);
  }

  function start() {
    if (state.done || !state.steps.length || state.running) return;
    unlockAudio();
    acquireWakeLock();
    state.running = true;
    state.deadline = performance.now() + state.remainingMs;
    state.lastShown = Math.ceil(state.remainingMs / 1000);
    cancelAnimationFrame(state.frame);
    state.frame = requestAnimationFrame(tick);
    render();
  }

  function pause() {
    if (!state.running) return;
    state.remainingMs = Math.max(0, state.deadline - performance.now());
    state.running = false;
    cancelAnimationFrame(state.frame);
    render();
  }

  function stop() {
    state.running = false;
    cancelAnimationFrame(state.frame);
  }

  /** Move to a step. autoStart keeps the timer rolling across a boundary. */
  function goTo(index, autoStart) {
    const wasRunning = state.running;
    stop();
    if (index >= state.steps.length) {
      state.done = true;
      state.index = Math.max(0, state.steps.length - 1);
      state.remainingMs = 0;
      state.switchBeeped = false;
      releaseWakeLock();
      phaseBeep('exercise');
      render();
      return;
    }
    state.index = Math.max(0, index);
    state.done = false;
    state.remainingMs = state.steps[state.index].duration * 1000;
    state.switchBeeped = false;
    if (autoStart || wasRunning) {
      phaseBeep(state.steps[state.index].type);
      start();
    } else {
      render();
    }
  }

  const advance = (auto) => goTo(state.index + 1, auto);

  function resetWorkout() {
    stop();
    state.index = 0;
    state.done = false;
    state.remainingMs = state.steps.length ? state.steps[0].duration * 1000 : 0;
    state.switchBeeped = false;
    render();
  }

  /** Reset is destructive, so confirm it — but never nag when there is nothing to lose. */
  function confirmReset() {
    if (!state.steps.length) return;
    const untouched = state.index === 0 && !state.running && !state.done
      && state.remainingMs === state.steps[0].duration * 1000;
    if (untouched) return;

    // Pause first: a modal dialog freezes rAF while the clock keeps running, so an
    // unconfirmed reset would otherwise come back to an expired step.
    const wasRunning = state.running;
    if (wasRunning) pause();

    if (window.confirm('Reset the workout back to the first step?')) {
      resetWorkout();
    } else if (wasRunning) {
      start();
    }
  }

  /* --------------------------------------------------------------- wiring */

  el.start.addEventListener('click', () => (state.running ? pause() : start()));
  el.prev.addEventListener('click', () => goTo(state.index - 1, false));
  el.next.addEventListener('click', () => goTo(state.index + 1, false));
  el.restart.addEventListener('click', () => {
    const wasRunning = state.running;
    stop();
    state.remainingMs = state.steps[state.index].duration * 1000;
    state.switchBeeped = false;
    if (wasRunning) start(); else render();
  });
  el.reset.addEventListener('click', confirmReset);

  el.sound.addEventListener('click', () => setSound(!soundOn));
  el.wake.addEventListener('click', () => setWake(!wakeWanted));

  el.select.addEventListener('change', () => loadWorkout(el.select.value));

  el.listBtn.addEventListener('click', openList);
  el.listClose.addEventListener('click', closeList);
  el.settingsBtn.addEventListener('click', openSettings);
  el.settingsClose.addEventListener('click', closeSettings);
  el.restInput.addEventListener('change', () => {
    setRestDuration(parseRest(el.restInput.value) || restDuration);
  });

  document.addEventListener('keydown', (e) => {
    if (!el.overlay.hidden) {
      if (e.code === 'Escape') closeList();
      return;
    }
    if (!el.settings.hidden) {
      if (e.code === 'Escape') closeSettings();
      else if (e.code === 'Enter' && e.target === el.restInput) el.restInput.blur();
      return;
    }
    if (e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); state.running ? pause() : start(); }
    else if (e.code === 'ArrowRight') goTo(state.index + 1, false);
    else if (e.code === 'ArrowLeft') goTo(state.index - 1, false);
  });

  /* ----------------------------------------------------------------- boot */

  el.sound.setAttribute('aria-pressed', String(soundOn));
  el.wake.setAttribute('aria-pressed', String(wakeSupported && wakeWanted));
  el.restInput.value = String(restDuration);
  render();
  loadManifest();
})();
