(() => {
  'use strict';

  // DOM References
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');

  const alertFlash = document.getElementById('alertFlash');
  const emptyHint = document.getElementById('emptyHint');
  const hudBar = document.getElementById('hudBar');
  const statusDot = document.getElementById('statusDot');
  const statusPrimary = document.getElementById('statusPrimary');
  const statusSecondary = document.getElementById('statusSecondary');

  const btnWatch = document.getElementById('btnWatch');
  const btnMode = document.getElementById('btnMode');
  const btnLog = document.getElementById('btnLog');
  const logBadge = document.getElementById('logBadge');
  const btnClear = document.getElementById('btnClear');
  const btnFlip = document.getElementById('btnFlip');
  const btnFullscreen = document.getElementById('btnFullscreen');

  const hotspotPill = document.getElementById('hotspotPill');
  const hotspotText = document.getElementById('hotspotText');

  const watchBar = document.getElementById('watchBar');
  const watchTimer = document.getElementById('watchTimer');
  const watchHits = document.getElementById('watchHits');
  const watchLongHits = document.getElementById('watchLongHits');
  const btnWatchSound = document.getElementById('btnWatchSound');
  const btnWatchFlip = document.getElementById('btnWatchFlip');
  const unlockTrack = document.getElementById('unlockTrack');
  const unlockFill = document.getElementById('unlockFill');
  const unlockThumb = document.getElementById('unlockThumb');

  const countdownOverlay = document.getElementById('countdownOverlay');
  const countdownNum = document.getElementById('countdownNum');
  const btnCancelCountdown = document.getElementById('btnCancelCountdown');

  const drawerBackdrop = document.getElementById('drawerBackdrop');
  const logDrawer = document.getElementById('logDrawer');
  const btnCloseDrawer = document.getElementById('btnCloseDrawer');
  const deviceMeta = document.getElementById('deviceMeta');
  const kpiTotal = document.getElementById('kpiTotal');
  const kpiLong = document.getElementById('kpiLong');
  const kpiMaxHold = document.getElementById('kpiMaxHold');
  const kpiGhost = document.getElementById('kpiGhost');
  const faultBody = document.getElementById('faultBody');
  const thresholdGroup = document.getElementById('thresholdGroup');
  const chkSound = document.getElementById('chkSound');
  const chkHeatmap = document.getElementById('chkHeatmap');
  const btnExportPng = document.getElementById('btnExportPng');
  const btnCopyReport = document.getElementById('btnCopyReport');
  const btnDrawerClear = document.getElementById('btnDrawerClear');
  const logCountHint = document.getElementById('logCountHint');
  const logList = document.getElementById('logList');
  const toastEl = document.getElementById('toast');

  // App State
  const state = {
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 3),

    mode: 'touch', // 'touch' | 'grid'
    hudPosition: 'top', // 'top' | 'bottom'
    longPressThresholdMs: 500,
    soundEnabled: true,
    showHeatmap: true,

    watchMode: false,
    watchStartedAt: 0,
    watchEventCount: 0,
    watchLongCount: 0,
    countdownTimer: null,
    wakeLock: null,

    activeTouches: new Map(), // id -> touch record
    nextSeq: 1,
    lastTouchTime: 0,
    mouseActive: false,

    events: [], // Completed event records (most recent first, cap 500)
    trails: [], // Completed drag paths (cap 150)
    longPressPins: [], // Persistent pins for long-press spots (cap 120)
    heatPoints: [], // { x, y, weight, isLong, isGhost } (cap 1200)
    pings: [], // Temporary visual pings when user taps a log item

    // Grid Paint Mode
    gridCols: 10,
    gridRows: 18,
    gridCells: new Map(), // "col,row" -> { count, maxHoldMs, isLong }

    // Metrics
    totalCount: 0,
    longPressCount: 0,
    ghostCount: 0,
    maxHoldMs: 0,

    // Audio
    audioCtx: null,
    flashTimer: null,
    toastTimer: null
  };

  const TOUCH_COLORS = [
    '#22d3ee',
    '#38bdf8',
    '#a78bfa',
    '#34d399',
    '#f472b6',
    '#60a5fa',
    '#2dd4bf',
    '#818cf8'
  ];

  // Utility helpers
  function nowMs() {
    return performance.now();
  }

  function formatDuration(ms) {
    if (ms < 1000) return `${(ms / 1000).toFixed(2)}s`;
    if (ms < 60000) return `${(ms / 1000).toFixed(2)}s`;
    const mins = Math.floor(ms / 60000);
    const secs = ((ms % 60000) / 1000).toFixed(1).padStart(4, '0');
    return `${mins}m${secs}s`;
  }

  function formatClock(date) {
    const pad = (n, len = 2) => String(n).padStart(len, '0');
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
  }

  function formatElapsed(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const s = String(totalSec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function pctX(x) {
    return Math.max(0, Math.min(100, (x / state.width) * 100));
  }

  function pctY(y) {
    return Math.max(0, Math.min(100, (y / state.height) * 100));
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  function triggerAlertFlash() {
    alertFlash.classList.add('active');
    clearTimeout(state.flashTimer);
    state.flashTimer = setTimeout(() => alertFlash.classList.remove('active'), 360);
  }

  function ensureAudio() {
    if (!state.soundEnabled) return null;
    try {
      if (!state.audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) state.audioCtx = new AudioCtx();
      }
      if (state.audioCtx && state.audioCtx.state === 'suspended') {
        state.audioCtx.resume();
      }
      return state.audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playAlertBeep(kind = 'ghost') {
    if (!state.soundEnabled) return;
    const ac = ensureAudio();
    if (!ac) return;
    try {
      const t = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.connect(gain);
      gain.connect(ac.destination);

      if (kind === 'long') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(660, t);
        osc.frequency.exponentialRampToValueAtTime(980, t + 0.14);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        osc.start(t);
        osc.stop(t + 0.23);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.14, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        osc.start(t);
        osc.stop(t + 0.13);
      }
    } catch (_) {
      // Ignore audio errors on restricted devices
    }
  }

  function vibrateSafe(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch (_) {}
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !state.wakeLock) {
        state.wakeLock = await navigator.wakeLock.request('screen');
        state.wakeLock.addEventListener('release', () => {
          state.wakeLock = null;
        });
      }
    } catch (_) {}
  }

  function releaseWakeLock() {
    try {
      if (state.wakeLock) {
        state.wakeLock.release();
        state.wakeLock = null;
      }
    } catch (_) {}
  }

  // Canvas Sizing & Grid Computation
  function resizeCanvas() {
    state.width = window.innerWidth;
    state.height = window.innerHeight;
    state.dpr = Math.min(window.devicePixelRatio || 1, 3);

    canvas.width = Math.round(state.width * state.dpr);
    canvas.height = Math.round(state.height * state.dpr);
    canvas.style.width = `${state.width}px`;
    canvas.style.height = `${state.height}px`;

    // Recompute grid dimensions (~38px cells)
    state.gridCols = Math.max(8, Math.round(state.width / 38));
    state.gridRows = Math.max(12, Math.round(state.height / 38));

    updateDeviceMeta();
  }

  function updateDeviceMeta() {
    const physW = Math.round(state.width * (window.devicePixelRatio || 1));
    const physH = Math.round(state.height * (window.devicePixelRatio || 1));
    deviceMeta.textContent = `视口 ${state.width}×${state.height} · 物理约 ${physW}×${physH} · DPR ${(window.devicePixelRatio || 1).toFixed(2)}`;
  }

  // Hotspot clustering (buckets of ~30px radius)
  function computeHotspots() {
    const clusters = [];
    const radius = Math.max(24, Math.min(state.width, state.height) * 0.065);

    for (const pt of state.heatPoints) {
      let matched = null;
      let bestDist = Infinity;
      for (const c of clusters) {
        const d = Math.hypot(pt.x - c.x, pt.y - c.y);
        if (d <= radius && d < bestDist) {
          matched = c;
          bestDist = d;
        }
      }
      if (matched) {
        const totalW = matched.weight + pt.weight;
        matched.x = (matched.x * matched.weight + pt.x * pt.weight) / totalW;
        matched.y = (matched.y * matched.weight + pt.y * pt.weight) / totalW;
        matched.weight = totalW;
        matched.hits += 1;
        if (pt.isLong) matched.longHits += 1;
        if (pt.isGhost) matched.ghostHits += 1;
        if (pt.holdMs && pt.holdMs > matched.maxHoldMs) matched.maxHoldMs = pt.holdMs;
      } else {
        clusters.push({
          x: pt.x,
          y: pt.y,
          weight: pt.weight,
          hits: 1,
          longHits: pt.isLong ? 1 : 0,
          ghostHits: pt.isGhost ? 1 : 0,
          maxHoldMs: pt.holdMs || 0
        });
      }
    }

    // Include currently active long-pressed touches so live stuck touches show immediately!
    const now = nowMs();
    for (const t of state.activeTouches.values()) {
      const dur = now - t.startTime;
      if (dur >= state.longPressThresholdMs || t.inWatchMode) {
        let matched = null;
        for (const c of clusters) {
          if (Math.hypot(t.x - c.x, t.y - c.y) <= radius) {
            matched = c;
            break;
          }
        }
        if (matched) {
          matched.weight += 3;
          matched.maxHoldMs = Math.max(matched.maxHoldMs, dur);
          matched.activeNow = true;
        } else {
          clusters.push({
            x: t.x,
            y: t.y,
            weight: 3,
            hits: 1,
            longHits: dur >= state.longPressThresholdMs ? 1 : 0,
            ghostHits: t.inWatchMode ? 1 : 0,
            maxHoldMs: dur,
            activeNow: true
          });
        }
      }
    }

    clusters.sort((a, b) => {
      const scoreA = a.longHits * 4 + a.ghostHits * 3 + a.hits + (a.activeNow ? 5 : 0);
      const scoreB = b.longHits * 4 + b.ghostHits * 3 + b.hits + (b.activeNow ? 5 : 0);
      return scoreB - scoreA;
    });

    return clusters;
  }

  function paintGridCell(x, y, holdMs = 0, isLong = false) {
    const col = Math.max(0, Math.min(state.gridCols - 1, Math.floor((x / state.width) * state.gridCols)));
    const row = Math.max(0, Math.min(state.gridRows - 1, Math.floor((y / state.height) * state.gridRows)));
    const key = `${col},${row}`;
    const prev = state.gridCells.get(key);
    if (prev) {
      prev.count += 1;
      prev.maxHoldMs = Math.max(prev.maxHoldMs, holdMs);
      if (isLong) prev.isLong = true;
    } else {
      state.gridCells.set(key, { count: 1, maxHoldMs: holdMs, isLong });
    }
  }

  // Touch Lifecycle Management
  function startTouch(id, x, y, radiusX = 0, radiusY = 0, force = 0, inputType = 'touch') {
    const tNow = nowMs();
    const seq = state.nextSeq++;
    const color = TOUCH_COLORS[(seq - 1) % TOUCH_COLORS.length];

    emptyHint.classList.add('fade-out');

    const record = {
      id,
      seq,
      inputType,
      color,
      startX: x,
      startY: y,
      x,
      y,
      radiusX,
      radiusY,
      force,
      startTime: tNow,
      startClock: new Date(),
      points: [{ x, y, t: tNow }],
      maxDist: 0,
      longTriggered: false,
      inWatchMode: state.watchMode
    };

    state.activeTouches.set(id, record);
    state.totalCount += 1;

    if (state.mode === 'grid') {
      paintGridCell(x, y, 0, false);
    }

    if (state.watchMode) {
      state.watchEventCount += 1;
      state.ghostCount += 1;
      triggerAlertFlash();
      playAlertBeep('ghost');
      vibrateSafe(45);
    }

    // Immediate heat point for instant visibility even if touch never ends (stuck touch!)
    const heatPoint = {
      x,
      y,
      weight: state.watchMode ? 2.2 : 1,
      isLong: false,
      isGhost: state.watchMode,
      holdMs: 0
    };
    record.heatPoint = heatPoint;
    state.heatPoints.push(heatPoint);
    if (state.heatPoints.length > 1200) state.heatPoints.shift();

    updateHUD();
  }

  function moveTouch(id, x, y, radiusX = 0, radiusY = 0, force = 0) {
    const rec = state.activeTouches.get(id);
    if (!rec) return;

    const dx = x - rec.startX;
    const dy = y - rec.startY;
    const distFromStart = Math.hypot(dx, dy);
    if (distFromStart > rec.maxDist) rec.maxDist = distFromStart;

    const lastPt = rec.points[rec.points.length - 1];
    if (!lastPt || Math.hypot(x - lastPt.x, y - lastPt.y) >= 2.5) {
      rec.points.push({ x, y, t: nowMs() });
      if (rec.points.length > 400) rec.points.shift();
    }

    rec.x = x;
    rec.y = y;
    if (radiusX) rec.radiusX = radiusX;
    if (radiusY) rec.radiusY = radiusY;
    if (force) rec.force = force;

    if (state.mode === 'grid') {
      const hold = nowMs() - rec.startTime;
      paintGridCell(x, y, hold, rec.longTriggered);
    }
  }

  function endTouch(id, cancelled = false) {
    const rec = state.activeTouches.get(id);
    if (!rec) return;
    state.activeTouches.delete(id);

    const endTime = nowMs();
    const durationMs = Math.max(0, endTime - rec.startTime);
    if (durationMs > state.maxHoldMs) state.maxHoldMs = durationMs;

    const isLong = durationMs >= state.longPressThresholdMs || rec.longTriggered;
    if (isLong && !rec.longTriggered) {
      markLongPressTriggered(rec, durationMs);
    }

    const isDrag = rec.maxDist >= 18;
    let kind = 'tap';
    if (cancelled) kind = 'cancel';
    else if (isLong) kind = 'long';
    else if (isDrag) kind = 'drag';

    // Save trail
    if (rec.points.length > 1) {
      state.trails.push({
        points: rec.points,
        color: isLong || rec.inWatchMode ? '#f59e0b' : rec.color,
        isLong,
        isGhost: rec.inWatchMode
      });
      if (state.trails.length > 150) state.trails.shift();
    }

    // Update the touch's heat point in-place so each touch counts exactly once
    if (rec.heatPoint) {
      rec.heatPoint.x = rec.x;
      rec.heatPoint.y = rec.y;
      rec.heatPoint.weight = isLong ? 3.5 : (rec.inWatchMode ? 2 : 1);
      rec.heatPoint.isLong = isLong;
      rec.heatPoint.isGhost = rec.inWatchMode;
      rec.heatPoint.holdMs = durationMs;
    }

    // Update pin duration if long-press
    if (isLong) {
      const existingPin = state.longPressPins.find(p => p.seq === rec.seq);
      if (existingPin) {
        existingPin.durationMs = durationMs;
        existingPin.x = rec.x;
        existingPin.y = rec.y;
      } else {
        state.longPressPins.push({
          seq: rec.seq,
          x: rec.x,
          y: rec.y,
          durationMs,
          isGhost: rec.inWatchMode
        });
        if (state.longPressPins.length > 120) state.longPressPins.shift();
      }
    }

    // Log event
    const eventEntry = {
      seq: rec.seq,
      clock: formatClock(rec.startClock),
      kind,
      isLong,
      isGhost: rec.inWatchMode,
      durationMs,
      startX: Math.round(rec.startX),
      startY: Math.round(rec.startY),
      endX: Math.round(rec.x),
      endY: Math.round(rec.y),
      pctX: pctX(rec.x).toFixed(1),
      pctY: pctY(rec.y).toFixed(1),
      maxDist: Math.round(rec.maxDist),
      inputType: rec.inputType
    };

    state.events.unshift(eventEntry);
    if (state.events.length > 500) state.events.pop();

    updateHUD();
    updateDrawerIfOpen();
  }

  function markLongPressTriggered(rec, durationMs) {
    if (rec.longTriggered) return;
    rec.longTriggered = true;
    state.longPressCount += 1;
    if (rec.inWatchMode) state.watchLongCount += 1;

    // Also update live heat point immediately when long-press triggers
    if (rec.heatPoint) {
      rec.heatPoint.x = rec.x;
      rec.heatPoint.y = rec.y;
      rec.heatPoint.weight = 3.5;
      rec.heatPoint.isLong = true;
      rec.heatPoint.holdMs = durationMs;
    }

    state.longPressPins.push({
      seq: rec.seq,
      x: rec.x,
      y: rec.y,
      durationMs,
      isGhost: rec.inWatchMode
    });
    if (state.longPressPins.length > 120) state.longPressPins.shift();

    if (state.mode === 'grid') {
      paintGridCell(rec.x, rec.y, durationMs, true);
    }

    triggerAlertFlash();
    playAlertBeep('long');
    vibrateSafe([35, 35, 60]);
    updateHUD();
  }

  // Reconcile TouchEvent with authoritative e.touches list
  function isInteractiveTarget(target) {
    return !!(target && target.closest && target.closest('.ui-interactive'));
  }

  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    state.lastTouchTime = Date.now();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      startTouch(
        `t:${t.identifier}`,
        t.clientX,
        t.clientY,
        t.radiusX || 0,
        t.radiusY || 0,
        t.force || 0,
        'touch'
      );
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    state.lastTouchTime = Date.now();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      const id = `t:${t.identifier}`;
      if (!state.activeTouches.has(id)) {
        startTouch(id, t.clientX, t.clientY, t.radiusX || 0, t.radiusY || 0, t.force || 0, 'touch');
      } else {
        moveTouch(id, t.clientX, t.clientY, t.radiusX || 0, t.radiusY || 0, t.force || 0);
      }
    }
  }, { passive: false });

  function handleTouchFinish(e, cancelled) {
    e.preventDefault();
    state.lastTouchTime = Date.now();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      endTouch(`t:${t.identifier}`, cancelled);
    }
    // Reconcile against e.touches so no orphaned touch IDs leak
    const liveIds = new Set();
    for (let i = 0; i < e.touches.length; i++) {
      liveIds.add(`t:${e.touches[i].identifier}`);
    }
    for (const id of Array.from(state.activeTouches.keys())) {
      if (id.startsWith('t:') && !liveIds.has(id)) {
        endTouch(id, cancelled);
      }
    }
  }

  canvas.addEventListener('touchend', (e) => handleTouchFinish(e, false), { passive: false });
  canvas.addEventListener('touchcancel', (e) => handleTouchFinish(e, true), { passive: false });

  // Desktop Mouse Fallback (ignored right after touch events)
  canvas.addEventListener('mousedown', (e) => {
    if (Date.now() - state.lastTouchTime < 750) return;
    if (e.button !== 0) return;
    state.mouseActive = true;
    startTouch('mouse', e.clientX, e.clientY, 14, 14, 0.5, 'mouse');
  });

  window.addEventListener('mousemove', (e) => {
    if (!state.mouseActive) return;
    moveTouch('mouse', e.clientX, e.clientY, 14, 14, 0.5);
  });

  window.addEventListener('mouseup', () => {
    if (!state.mouseActive) return;
    state.mouseActive = false;
    endTouch('mouse', false);
  });

  window.addEventListener('contextmenu', (e) => {
    if (!isInteractiveTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('blur', () => {
    for (const id of Array.from(state.activeTouches.keys())) {
      endTouch(id, true);
    }
    state.mouseActive = false;
  });

  // HUD & UI Updates
  function updateHUD() {
    const activeCount = state.activeTouches.size;
    const now = nowMs();

    let maxActiveDur = 0;
    let hasActiveLong = false;
    for (const t of state.activeTouches.values()) {
      const dur = now - t.startTime;
      if (dur > maxActiveDur) maxActiveDur = dur;
      if (dur >= state.longPressThresholdMs) hasActiveLong = true;
    }

    statusDot.classList.remove('touching', 'alert');
    if (hasActiveLong) {
      statusDot.classList.add('alert');
      statusPrimary.textContent = `⚠️ 检测到长按中 · 触点 ${activeCount} · ${formatDuration(maxActiveDur)}`;
    } else if (activeCount > 0) {
      statusDot.classList.add('touching');
      statusPrimary.textContent = `触控监测中 · 当前触点 ${activeCount}`;
    } else if (state.mode === 'grid') {
      const totalCells = state.gridCols * state.gridRows;
      const covered = state.gridCells.size;
      const pct = totalCells ? Math.round((covered / totalCells) * 100) : 0;
      statusPrimary.textContent = `网格涂抹 · 已覆盖 ${covered}/${totalCells} (${pct}%)`;
    } else {
      statusPrimary.textContent = `待机监测中 · 触点 0`;
    }

    const thSec = (state.longPressThresholdMs / 1000).toFixed(1);
    statusSecondary.textContent = `长按阈值 ${thSec}s · 总计 ${state.totalCount} 次 · 长按 ${state.longPressCount} 次`;
    logBadge.textContent = String(state.events.length);

    // Watch bar live metrics
    if (state.watchMode) {
      watchTimer.textContent = `静置监测 ${formatElapsed(now - state.watchStartedAt)}`;
      watchHits.textContent = `异常 ${state.watchEventCount}`;
      watchLongHits.textContent = `长按 ${state.watchLongCount}`;
    }

    // Hotspot banner (show whenever a long-press or ghost touch or 3+ cluster exists)
    const clusters = computeHotspots();
    const top = clusters[0];
    if (top && (top.longHits > 0 || top.ghostHits > 0 || top.hits >= 3 || top.activeNow)) {
      const xP = pctX(top.x).toFixed(1);
      const yP = pctY(top.y).toFixed(1);
      const tag = top.activeNow
        ? '正在长按!'
        : (top.longHits > 0 ? `长按 ${top.longHits}次` : (top.ghostHits > 0 ? `静置误触 ${top.ghostHits}次` : `高频 ${top.hits}次`));
      hotspotText.textContent = `疑似异常点 (${Math.round(top.x)}, ${Math.round(top.y)}) [${xP}%, ${yP}%] · ${tag}`;
      hotspotPill.classList.remove('hidden');
    } else {
      hotspotPill.classList.add('hidden');
    }
  }

  function updateDrawer() {
    kpiTotal.textContent = String(state.totalCount);
    kpiLong.textContent = String(state.longPressCount);
    kpiMaxHold.textContent = formatDuration(state.maxHoldMs);
    kpiGhost.textContent = String(state.ghostCount);
    logCountHint.textContent = `${state.events.length} 条`;

    const clusters = computeHotspots();
    if (clusters.length === 0) {
      faultBody.textContent = '暂无足够数据。触摸屏幕或开启「静置监测」后将自动聚类分析高频点与长按点。';
    } else {
      const topList = clusters.slice(0, 3);
      faultBody.innerHTML = topList.map((c, idx) => {
        const xP = pctX(c.x).toFixed(1);
        const yP = pctY(c.y).toFixed(1);
        const region = describeRegion(pctX(c.x), pctY(c.y));
        const holdStr = c.maxHoldMs > 0 ? ` · 最长 ${formatDuration(c.maxHoldMs)}` : '';
        return `<div><strong>#${idx + 1} ${region}</strong>：<span class="mono">(${Math.round(c.x)}, ${Math.round(c.y)})</span> [<span class="mono">${xP}%X, ${yP}%Y</span>] · 触发 ${c.hits} 次 · 长按 ${c.longHits} 次${c.ghostHits ? ` · 静置误触 ${c.ghostHits} 次` : ''}${holdStr}</div>`;
      }).join('');
    }

    if (state.events.length === 0) {
      logList.innerHTML = '<div class="log-empty">尚无触控事件记录</div>';
      return;
    }

    const itemsHtml = state.events.slice(0, 120).map((ev) => {
      const tags = [];
      if (ev.isGhost) tags.push('<span class="tag tag-ghost">静置异常</span>');
      if (ev.kind === 'long' || ev.isLong) tags.push('<span class="tag tag-long">长按</span>');
      else if (ev.kind === 'cancel') tags.push('<span class="tag tag-cancel">系统中断</span>');
      else if (ev.kind === 'drag') tags.push('<span class="tag tag-drag">滑动</span>');
      else tags.push('<span class="tag tag-tap">点按</span>');

      return `
        <button type="button" class="log-item" data-x="${ev.endX}" data-y="${ev.endY}" data-seq="${ev.seq}">
          <div class="log-item-top">
            <span class="log-tags">${tags.join('')} <span class="mono">#${ev.seq}</span></span>
            <span class="log-time mono">${ev.clock}</span>
          </div>
          <div class="log-item-bottom mono">
            <span>位置 (${ev.endX}, ${ev.endY}) · ${ev.pctX}%X / ${ev.pctY}%Y</span>
            <span>时长 ${formatDuration(ev.durationMs)} · 移动 ${ev.maxDist}px</span>
          </div>
        </button>
      `;
    }).join('');
    logList.innerHTML = itemsHtml;
  }

  function updateDrawerIfOpen() {
    if (!logDrawer.classList.contains('hidden')) {
      updateDrawer();
    }
  }

  function describeRegion(xPct, yPct) {
    const h = xPct < 33.3 ? '左侧' : (xPct > 66.6 ? '右侧' : '中部');
    const v = yPct < 25 ? '顶部' : (yPct > 75 ? '底部' : (yPct < 50 ? '中上部' : '中下部'));
    return `${v}${h}`;
  }

  // Drawing Routines
  function drawScene(targetCtx, w, h, dpr, isExport = false) {
    targetCtx.save();
    targetCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Background
    targetCtx.fillStyle = '#070b12';
    targetCtx.fillRect(0, 0, w, h);

    // 2. Grid Mode Cells OR Precision Coordinate Grid
    if (state.mode === 'grid') {
      drawGridPaintLayer(targetCtx, w, h);
    } else {
      drawPrecisionGrid(targetCtx, w, h);
    }

    // 3. Heatmap & Historical Trails
    if (state.showHeatmap) {
      drawHeatmapLayer(targetCtx);
      drawTrailsLayer(targetCtx);
    }

    // 4. Persistent Long-Press Pins
    drawLongPressPins(targetCtx, w, h);

    // 5. Highlight Pings (from tapping log items)
    if (!isExport) {
      drawPings(targetCtx);
    }

    // 6. Active Touches (Live crosshairs, rings, timers, floating tags)
    drawActiveTouches(targetCtx, w, h);

    // 7. Export watermark & summary banner
    if (isExport) {
      drawExportFooter(targetCtx, w, h);
    }

    targetCtx.restore();
  }

  function drawPrecisionGrid(c, w, h) {
    // Minor 40px grid
    c.strokeStyle = 'rgba(30, 41, 59, 0.42)';
    c.lineWidth = 1;
    c.beginPath();
    for (let x = 40; x < w; x += 40) {
      c.moveTo(x + 0.5, 0);
      c.lineTo(x + 0.5, h);
    }
    for (let y = 40; y < h; y += 40) {
      c.moveTo(0, y + 0.5);
      c.lineTo(w, y + 0.5);
    }
    c.stroke();

    // Major 10% lines + edge percentage rulers
    c.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    c.fillStyle = 'rgba(148, 163, 184, 0.55)';
    c.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.beginPath();
    for (let i = 1; i < 10; i++) {
      const gx = Math.round((w * i) / 10) + 0.5;
      const gy = Math.round((h * i) / 10) + 0.5;
      c.moveTo(gx, 0);
      c.lineTo(gx, h);
      c.moveTo(0, gy);
      c.lineTo(w, gy);
    }
    c.stroke();

    // Center axes slightly stronger
    c.strokeStyle = 'rgba(56, 189, 248, 0.25)';
    c.beginPath();
    c.moveTo(Math.round(w / 2) + 0.5, 0);
    c.lineTo(Math.round(w / 2) + 0.5, h);
    c.moveTo(0, Math.round(h / 2) + 0.5);
    c.lineTo(w, Math.round(h / 2) + 0.5);
    c.stroke();

    // Ruler labels
    c.textAlign = 'left';
    c.textBaseline = 'top';
    for (let i = 1; i < 10; i++) {
      const gy = (h * i) / 10;
      c.fillText(`${i * 10}%`, 4, gy + 3);
    }
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    for (let i = 1; i < 10; i++) {
      if (i % 2 === 0) {
        const gx = (w * i) / 10;
        c.fillText(`${i * 10}%`, gx, h - 4);
      }
    }
  }

  function drawGridPaintLayer(c, w, h) {
    const cellW = w / state.gridCols;
    const cellH = h / state.gridRows;

    for (let r = 0; r < state.gridRows; r++) {
      for (let col = 0; col < state.gridCols; col++) {
        const x = col * cellW;
        const y = r * cellH;
        const info = state.gridCells.get(`${col},${r}`);
        if (info) {
          c.fillStyle = info.isLong
            ? 'rgba(239, 68, 68, 0.45)'
            : 'rgba(16, 185, 129, 0.34)';
          c.fillRect(x + 1, y + 1, cellW - 2, cellH - 2);
        }
        c.strokeStyle = 'rgba(148, 163, 184, 0.18)';
        c.lineWidth = 1;
        c.strokeRect(x + 0.5, y + 0.5, cellW, cellH);
      }
    }
  }

  function drawHeatmapLayer(c) {
    for (let i = 0; i < state.heatPoints.length; i++) {
      const pt = state.heatPoints[i];
      const radius = pt.isLong ? 42 : (pt.isGhost ? 34 : 24);
      const grad = c.createRadialGradient(pt.x, pt.y, 1, pt.x, pt.y, radius);
      if (pt.isLong || pt.isGhost) {
        grad.addColorStop(0, 'rgba(239, 68, 68, 0.34)');
        grad.addColorStop(0.5, 'rgba(245, 158, 11, 0.16)');
        grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
      } else {
        grad.addColorStop(0, 'rgba(34, 211, 238, 0.16)');
        grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
      }
      c.fillStyle = grad;
      c.beginPath();
      c.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      c.fill();
    }
  }

  function drawTrailsLayer(c) {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (let i = 0; i < state.trails.length; i++) {
      const tr = state.trails[i];
      if (tr.points.length < 2) continue;
      c.strokeStyle = tr.isLong || tr.isGhost
        ? 'rgba(245, 158, 11, 0.55)'
        : 'rgba(34, 211, 238, 0.38)';
      c.lineWidth = tr.isLong ? 2.5 : 1.8;
      c.beginPath();
      c.moveTo(tr.points[0].x, tr.points[0].y);
      for (let j = 1; j < tr.points.length; j++) {
        c.lineTo(tr.points[j].x, tr.points[j].y);
      }
      c.stroke();
    }
  }

  function drawLongPressPins(c, w, h) {
    const activeSeqs = new Set();
    for (const t of state.activeTouches.values()) {
      activeSeqs.add(t.seq);
    }
    for (let i = 0; i < state.longPressPins.length; i++) {
      const pin = state.longPressPins[i];
      if (activeSeqs.has(pin.seq)) continue;
      // Dashed ring
      c.save();
      c.setLineDash([4, 3]);
      c.strokeStyle = pin.isGhost ? 'rgba(239, 68, 68, 0.9)' : 'rgba(245, 158, 11, 0.85)';
      c.lineWidth = 1.6;
      c.beginPath();
      c.arc(pin.x, pin.y, 18, 0, Math.PI * 2);
      c.stroke();
      c.restore();

      // Center marker
      c.fillStyle = '#ef4444';
      c.beginPath();
      c.arc(pin.x, pin.y, 3.5, 0, Math.PI * 2);
      c.fill();

      // Compact duration tag
      const label = `长按 ${formatDuration(pin.durationMs)}`;
      c.font = '600 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const tw = c.measureText(label).width + 10;
      const lx = Math.max(6, Math.min(w - tw - 6, pin.x - tw / 2));
      const ly = pin.y < 36 ? pin.y + 22 : pin.y - 34;

      c.fillStyle = 'rgba(28, 12, 14, 0.88)';
      c.strokeStyle = 'rgba(239, 68, 68, 0.65)';
      c.lineWidth = 1;
      roundRect(c, lx, ly, tw, 17, 5);
      c.fill();
      c.stroke();

      c.fillStyle = '#fca5a5';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(label, lx + tw / 2, ly + 8.8);
    }
  }

  function drawPings(c) {
    const now = nowMs();
    for (let i = state.pings.length - 1; i >= 0; i--) {
      const p = state.pings[i];
      const age = now - p.start;
      if (age > 1600) {
        state.pings.splice(i, 1);
        continue;
      }
      const progress = age / 1600;
      const radius = 12 + progress * 64;
      const alpha = 1 - progress;
      c.strokeStyle = `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
      c.lineWidth = 3;
      c.beginPath();
      c.arc(p.x, p.y, radius, 0, Math.PI * 2);
      c.stroke();

      // Crosshair flash
      c.strokeStyle = `rgba(245, 158, 11, ${(alpha * 0.65).toFixed(2)})`;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(p.x, 0);
      c.lineTo(p.x, state.height);
      c.moveTo(0, p.y);
      c.lineTo(state.width, p.y);
      c.stroke();
    }
  }

  function drawActiveTouches(c, w, h) {
    const now = nowMs();

    for (const t of state.activeTouches.values()) {
      const dur = now - t.startTime;
      if (dur >= state.longPressThresholdMs && !t.longTriggered) {
        markLongPressTriggered(t, dur);
      }

      const isLong = t.longTriggered;
      const mainColor = isLong ? '#ef4444' : t.color;
      const pulse = (Math.sin(now / 120) + 1) * 0.5;

      // 1. Live drag trail for active touch
      if (t.points.length > 1) {
        c.strokeStyle = isLong ? 'rgba(239, 68, 68, 0.8)' : t.color;
        c.lineWidth = 2.5;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(t.points[0].x, t.points[0].y);
        for (let i = 1; i < t.points.length; i++) {
          c.lineTo(t.points[i].x, t.points[i].y);
        }
        c.stroke();
      }

      // 2. Full-screen crosshairs (CRITICAL for spotting edge/corner ghost touches!)
      c.save();
      c.setLineDash([6, 5]);
      c.strokeStyle = isLong ? 'rgba(239, 68, 68, 0.8)' : 'rgba(34, 211, 238, 0.52)';
      c.lineWidth = isLong ? 1.5 : 1;
      c.beginPath();
      c.moveTo(t.x, 0);
      c.lineTo(t.x, h);
      c.moveTo(0, t.y);
      c.lineTo(w, t.y);
      c.stroke();
      c.restore();

      // 3. Contact area ellipse if device reports radiusX/radiusY
      if (t.radiusX > 2 && t.radiusY > 2) {
        c.fillStyle = isLong ? 'rgba(239, 68, 68, 0.18)' : 'rgba(34, 211, 238, 0.14)';
        c.beginPath();
        c.ellipse(t.x, t.y, t.radiusX, t.radiusY, 0, 0, Math.PI * 2);
        c.fill();
      }

      // 4. Pulsing radar ring
      const outerR = isLong ? 34 + pulse * 14 : 26 + pulse * 6;
      c.strokeStyle = isLong
        ? `rgba(239, 68, 68, ${(0.85 - pulse * 0.4).toFixed(2)})`
        : 'rgba(34, 211, 238, 0.5)';
      c.lineWidth = isLong ? 2.5 : 1.5;
      c.beginPath();
      c.arc(t.x, t.y, outerR, 0, Math.PI * 2);
      c.stroke();

      // 5. Long-press progress arc
      const progress = Math.min(1, dur / state.longPressThresholdMs);
      c.strokeStyle = isLong ? '#ef4444' : '#f59e0b';
      c.lineWidth = 3.5;
      c.beginPath();
      c.arc(t.x, t.y, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      c.stroke();

      // 6. Core target dot
      c.fillStyle = mainColor;
      c.beginPath();
      c.arc(t.x, t.y, 6, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(t.x, t.y, 2.2, 0, Math.PI * 2);
      c.fill();

      // 7. Smart-positioned floating info card (never clips off screen edges!)
      const line1 = `#${t.seq} · ${isLong ? '长按中' : '触碰中'} ${formatDuration(dur)}`;
      const line2 = `(${Math.round(t.x)}, ${Math.round(t.y)}) · ${pctX(t.x).toFixed(1)}% / ${pctY(t.y).toFixed(1)}%`;

      c.font = '600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const w1 = c.measureText(line1).width;
      c.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      const w2 = c.measureText(line2).width;
      const boxW = Math.max(w1, w2) + 20;
      const boxH = 42;

      let bx = t.x + 24;
      let by = t.y - boxH - 18;
      if (bx + boxW > w - 8) bx = t.x - boxW - 24;
      if (bx < 8) bx = Math.max(8, Math.min(w - boxW - 8, t.x - boxW / 2));
      if (by < 64) by = t.y + 30;
      if (by + boxH > h - 10) by = h - boxH - 10;

      c.fillStyle = isLong ? 'rgba(42, 11, 14, 0.94)' : 'rgba(11, 18, 30, 0.92)';
      c.strokeStyle = isLong ? '#ef4444' : mainColor;
      c.lineWidth = 1.4;
      roundRect(c, bx, by, boxW, boxH, 9);
      c.fill();
      c.stroke();

      c.textAlign = 'left';
      c.textBaseline = 'top';
      c.fillStyle = isLong ? '#fecaca' : '#e0f2fe';
      c.font = '600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      c.fillText(line1, bx + 10, by + 6);

      c.fillStyle = '#94a3b8';
      c.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      c.fillText(line2, bx + 10, by + 23);
    }
  }

  function drawExportFooter(c, w, h) {
    const barH = 54;
    c.fillStyle = 'rgba(7, 11, 18, 0.9)';
    c.fillRect(0, h - barH, w, barH);
    c.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    c.beginPath();
    c.moveTo(0, h - barH + 0.5);
    c.lineTo(w, h - barH + 0.5);
    c.stroke();

    const clusters = computeHotspots();
    const top = clusters[0];
    const topDesc = top
      ? `热区: (${Math.round(top.x)}, ${Math.round(top.y)}) [${pctX(top.x).toFixed(1)}%, ${pctY(top.y).toFixed(1)}%]`
      : '无异常热区';

    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.fillStyle = '#e2e8f0';
    c.font = '600 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    c.fillText(
      `屏幕触控诊断图 · ${w}×${h} (DPR ${(window.devicePixelRatio || 1).toFixed(1)}) · ${new Date().toLocaleString()}`,
      12,
      h - barH + 9
    );
    c.fillStyle = '#94a3b8';
    c.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText(
      `总计 ${state.totalCount} | 长按 ${state.longPressCount} | 静置误触 ${state.ghostCount} | 最长 ${formatDuration(state.maxHoldMs)} | ${topDesc}`,
      12,
      h - barH + 29
    );
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  // Main Animation Loop
  let lastHudTick = 0;
  function tick(ts) {
    drawScene(ctx, state.width, state.height, state.dpr, false);

    if (state.activeTouches.size > 0 || state.watchMode) {
      if (ts - lastHudTick >= 100) {
        updateHUD();
        lastHudTick = ts;
      }
    }
    requestAnimationFrame(tick);
  }

  // Controls & Actions
  function clearAll(silent = false) {
    state.events = [];
    state.trails = [];
    state.longPressPins = [];
    state.heatPoints = [];
    state.pings = [];
    state.gridCells.clear();
    state.totalCount = 0;
    state.longPressCount = 0;
    state.ghostCount = 0;
    state.watchEventCount = 0;
    state.watchLongCount = 0;
    state.maxHoldMs = 0;
    state.nextSeq = 1;

    emptyHint.classList.remove('fade-out');
    updateHUD();
    updateDrawerIfOpen();
    if (!silent) showToast('已清空所有触控痕迹与日志');
  }

  function flipHudPosition() {
    state.hudPosition = state.hudPosition === 'top' ? 'bottom' : 'top';
    const isTop = state.hudPosition === 'top';
    hudBar.classList.toggle('pos-top', isTop);
    hudBar.classList.toggle('pos-bottom', !isTop);
    watchBar.classList.toggle('pos-top', isTop);
    watchBar.classList.toggle('pos-bottom', !isTop);
    hotspotPill.classList.toggle('pos-bottom', isTop);
    hotspotPill.classList.toggle('pos-top', !isTop);
    showToast(isTop ? '工具栏已移至顶部' : '工具栏已移至底部');
  }

  function toggleMode() {
    state.mode = state.mode === 'touch' ? 'grid' : 'touch';
    btnMode.textContent = state.mode === 'grid' ? '返回触控' : '网格涂抹';
    btnMode.classList.toggle('btn-active', state.mode === 'grid');
    if (state.mode === 'grid') {
      emptyHint.classList.add('fade-out');
      showToast('已切换到网格涂抹模式：滑动手指测试断触与死区');
    } else {
      showToast('已切换到触控与长按监测模式');
    }
    updateHUD();
  }

  function startWatchCountdown() {
    ensureAudio(); // Unlock Web Audio on user gesture
    let remaining = 3;
    countdownNum.textContent = String(remaining);
    countdownOverlay.classList.remove('hidden');

    clearInterval(state.countdownTimer);
    state.countdownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        countdownNum.textContent = String(remaining);
      } else {
        clearInterval(state.countdownTimer);
        state.countdownTimer = null;
        countdownOverlay.classList.add('hidden');
        enterWatchMode();
      }
    }, 1000);
  }

  function cancelCountdown() {
    clearInterval(state.countdownTimer);
    state.countdownTimer = null;
    countdownOverlay.classList.add('hidden');
  }

  function enterWatchMode() {
    // Switch to touch mode for cleanest ghost-touch visualization
    if (state.mode === 'grid') {
      state.mode = 'touch';
      btnMode.textContent = '网格涂抹';
      btnMode.classList.remove('btn-active');
    }
    // Clear previous manual touches so every recorded point in watch mode is 100% ghost touch
    clearAll(true);
    emptyHint.classList.add('fade-out');

    state.watchMode = true;
    state.watchStartedAt = nowMs();
    state.watchEventCount = 0;
    state.watchLongCount = 0;

    hudBar.classList.add('hidden');
    watchBar.classList.remove('hidden');
    resetUnlockSlider();
    requestWakeLock();
    updateHUD();
    showToast('静置监测已开启：请勿触碰屏幕');
  }

  function exitWatchMode() {
    state.watchMode = false;
    releaseWakeLock();
    watchBar.classList.add('hidden');
    hudBar.classList.remove('hidden');
    updateHUD();
    if (state.watchEventCount > 0) {
      showToast(`静置监测结束：共捕捉 ${state.watchEventCount} 次异常触控`);
      openDrawer();
    } else {
      showToast('静置监测结束：未检测到自动误触');
    }
  }

  // Slide-to-unlock logic for Watch Mode (immune to stationary ghost long-presses!)
  let sliderDragging = false;
  let sliderTouchId = null;
  let sliderStartX = 0;
  let sliderMaxTravel = 1;
  let sliderCurrentX = 0;

  function resetUnlockSlider() {
    sliderDragging = false;
    sliderTouchId = null;
    sliderCurrentX = 0;
    unlockThumb.style.transform = 'translateX(0px)';
    unlockFill.style.width = '0px';
    unlockTrack.setAttribute('aria-valuenow', '0');
  }

  function beginSlider(clientX, touchId = null) {
    sliderDragging = true;
    sliderTouchId = touchId;
    sliderStartX = clientX;
    sliderMaxTravel = Math.max(1, unlockTrack.clientWidth - unlockThumb.clientWidth - 6);
  }

  function moveSlider(clientX) {
    if (!sliderDragging) return;
    const dx = Math.max(0, Math.min(sliderMaxTravel, clientX - sliderStartX));
    sliderCurrentX = dx;
    const ratio = dx / sliderMaxTravel;
    unlockThumb.style.transform = `translateX(${dx}px)`;
    unlockFill.style.width = `${dx + unlockThumb.clientWidth / 2}px`;
    unlockTrack.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    if (ratio >= 0.86) {
      sliderDragging = false;
      sliderTouchId = null;
      exitWatchMode();
    }
  }

  function endSlider() {
    if (!sliderDragging) return;
    sliderDragging = false;
    sliderTouchId = null;
    if (sliderCurrentX / sliderMaxTravel < 0.86) {
      resetUnlockSlider();
    }
  }

  unlockThumb.addEventListener('touchstart', (e) => {
    e.stopPropagation();
    e.preventDefault();
    const t = e.changedTouches[0];
    if (t) beginSlider(t.clientX, t.identifier);
  }, { passive: false });

  window.addEventListener('touchmove', (e) => {
    if (!sliderDragging || sliderTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === sliderTouchId) {
        e.preventDefault();
        moveSlider(e.changedTouches[i].clientX);
        break;
      }
    }
  }, { passive: false });

  window.addEventListener('touchend', (e) => {
    if (!sliderDragging || sliderTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === sliderTouchId) {
        endSlider();
        break;
      }
    }
  }, { passive: true });

  window.addEventListener('touchcancel', (e) => {
    if (!sliderDragging || sliderTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === sliderTouchId) {
        endSlider();
        break;
      }
    }
  }, { passive: true });

  unlockThumb.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    beginSlider(e.clientX, null);
  });
  window.addEventListener('mousemove', (e) => {
    if (sliderDragging && sliderTouchId === null) moveSlider(e.clientX);
  });
  window.addEventListener('mouseup', () => {
    if (sliderDragging && sliderTouchId === null) endSlider();
  });

  // Drawer open/close
  function openDrawer() {
    updateDrawer();
    drawerBackdrop.classList.remove('hidden');
    logDrawer.classList.remove('hidden');
  }

  function closeDrawer() {
    drawerBackdrop.classList.add('hidden');
    logDrawer.classList.add('hidden');
  }

  // Export PNG Diagnostic Image
  function exportDiagnosticPng() {
    const off = document.createElement('canvas');
    const expDpr = Math.min(state.dpr, 2);
    off.width = Math.round(state.width * expDpr);
    off.height = Math.round(state.height * expDpr);
    const offCtx = off.getContext('2d');
    drawScene(offCtx, state.width, state.height, expDpr, true);

    try {
      const url = off.toDataURL('image/png');
      const a = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      a.href = url;
      a.download = `touch-diagnostic-${stamp}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('已导出诊断图 PNG');
    } catch (_) {
      showToast('导出失败，请直接系统截屏保存');
    }
  }

  // Copy Text Report
  function buildTextReport() {
    const clusters = computeHotspots().slice(0, 3);
    const lines = [
      '【手机屏幕触控 / 误触长按诊断报告】',
      `检测时间: ${new Date().toLocaleString()}`,
      `屏幕视口: ${state.width}×${state.height} (DPR ${(window.devicePixelRatio || 1).toFixed(2)})`,
      `长按阈值: ${(state.longPressThresholdMs / 1000).toFixed(1)}s`,
      `统计汇总: 总触发 ${state.totalCount} 次 | 长按 ${state.longPressCount} 次 | 静置误触 ${state.ghostCount} 次 | 最长按住 ${formatDuration(state.maxHoldMs)}`,
      ''
    ];

    if (clusters.length > 0) {
      lines.push('【疑似异常热区】');
      clusters.forEach((c, i) => {
        const xP = pctX(c.x).toFixed(1);
        const yP = pctY(c.y).toFixed(1);
        lines.push(
          `${i + 1}. ${describeRegion(pctX(c.x), pctY(c.y))} (${Math.round(c.x)}, ${Math.round(c.y)}) [${xP}%X, ${yP}%Y] - 触发${c.hits}次 / 长按${c.longHits}次 / 静置误触${c.ghostHits}次 / 最长${formatDuration(c.maxHoldMs)}`
        );
      });
      lines.push('');
    }

    if (state.events.length > 0) {
      lines.push('【最近异常/触控记录（最多20条）】');
      state.events.slice(0, 20).forEach((ev) => {
        const label = [
          ev.isGhost ? '静置异常' : '',
          ev.isLong ? '长按' : (ev.kind === 'drag' ? '滑动' : (ev.kind === 'cancel' ? '中断' : '点按'))
        ].filter(Boolean).join('+');
        lines.push(
          `#${ev.seq} [${ev.clock}] ${label} | (${ev.endX},${ev.endY}) [${ev.pctX}%,${ev.pctY}%] | 时长 ${formatDuration(ev.durationMs)} | 移动 ${ev.maxDist}px`
        );
      });
    }

    return lines.join('\n');
  }

  async function copyTextReport() {
    const text = buildTextReport();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast('已复制文字诊断报告');
        return;
      }
    } catch (_) {}

    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast('已复制文字诊断报告');
    } catch (_) {
      showToast('复制失败，请手动截屏');
    }
    ta.remove();
  }

  function toggleFullscreen() {
    const doc = document;
    const root = document.documentElement;
    if (!doc.fullscreenElement && !doc.webkitFullscreenElement) {
      const req = root.requestFullscreen || root.webkitRequestFullscreen;
      if (req) {
        Promise.resolve(req.call(root)).catch(() => {
          showToast('当前浏览器不支持全屏，可「添加到主屏幕」获得真全屏');
        });
      } else {
        showToast('iOS Safari 可通过「分享 → 添加到主屏幕」实现无边栏全屏检测');
      }
    } else {
      const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
      if (exit) exit.call(doc);
    }
  }

  // Event Bindings
  btnWatch.addEventListener('click', startWatchCountdown);
  btnCancelCountdown.addEventListener('click', cancelCountdown);
  btnMode.addEventListener('click', toggleMode);
  btnLog.addEventListener('click', openDrawer);
  hotspotPill.addEventListener('click', openDrawer);
  btnCloseDrawer.addEventListener('click', closeDrawer);
  drawerBackdrop.addEventListener('click', closeDrawer);
  btnClear.addEventListener('click', () => clearAll(false));
  btnDrawerClear.addEventListener('click', () => clearAll(false));
  btnFlip.addEventListener('click', flipHudPosition);
  btnWatchFlip.addEventListener('click', flipHudPosition);
  btnFullscreen.addEventListener('click', toggleFullscreen);
  btnExportPng.addEventListener('click', exportDiagnosticPng);
  btnCopyReport.addEventListener('click', copyTextReport);

  btnWatchSound.addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    chkSound.checked = state.soundEnabled;
    btnWatchSound.textContent = state.soundEnabled ? '🔊' : '🔇';
    if (state.soundEnabled) ensureAudio();
    showToast(state.soundEnabled ? '已开启异常提示音' : '已静音');
  });

  chkSound.addEventListener('change', () => {
    state.soundEnabled = chkSound.checked;
    btnWatchSound.textContent = state.soundEnabled ? '🔊' : '🔇';
    if (state.soundEnabled) ensureAudio();
  });

  chkHeatmap.addEventListener('change', () => {
    state.showHeatmap = chkHeatmap.checked;
  });

  thresholdGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    const ms = Number(btn.dataset.ms);
    if (!ms) return;
    state.longPressThresholdMs = ms;
    thresholdGroup.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    updateHUD();
    showToast(`长按判定阈值已设为 ${(ms / 1000).toFixed(1)}s`);
  });

  logList.addEventListener('click', (e) => {
    const item = e.target.closest('.log-item');
    if (!item) return;
    const x = Number(item.dataset.x);
    const y = Number(item.dataset.y);
    closeDrawer();
    state.pings.push({ x, y, start: nowMs() });
    showToast(`已在画布高亮定位 (${x}, ${y})`);
  });

  window.addEventListener('resize', resizeCanvas);
  window.addEventListener('orientationchange', () => {
    setTimeout(resizeCanvas, 150);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.watchMode) {
      requestWakeLock();
    }
  });

  // Init
  resizeCanvas();
  updateHUD();
  requestAnimationFrame(tick);
})();
