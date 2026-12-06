/* ============ Lords of Catan — app ============ */
(() => {
  'use strict';

  const STORAGE_KEY = 'lordsOfCatan.v1';
  const PLAYERS = [
    { id: 'gurshaan', name: 'Gurshaan', short: 'GS', color: '#d7362a', text: '#ffffff' },
    { id: 'sahibjot', name: 'Sahibjot', short: 'SJ', color: '#2b6fd6', text: '#ffffff' },
    { id: 'gurman',   name: 'Gurman',   short: 'GM', color: '#f08a1c', text: '#2a1505' },
    { id: 'nirmal',   name: 'Nirmal',   short: 'NR', color: '#f3efe2', text: '#2a1505' },
  ];
  const PLAYER_BY_ID = Object.fromEntries(PLAYERS.map(p => [p.id, p]));
  const RANK_TITLES = ['Lord of Catan', 'Master Builder', 'Humble Settler', 'Keeper of Sheep'];
  const ORDINALS = ['1st', '2nd', '3rd', '4th'];
  const RESOURCES = ['🌲', '🧱', '🐑', '🌾', '🪨'];
  const TERRAIN = {
    forest:    { fill: '#2f7a35', icon: '🌲' },
    pasture:   { fill: '#8fcd47', icon: '🐑' },
    fields:    { fill: '#f1c63b', icon: '🌾' },
    hills:     { fill: '#cf6a3c', icon: '🧱' },
    mountains: { fill: '#8e96a3', icon: '🪨' },
    desert:    { fill: '#e6cf95', icon: '🌵' },
  };
  const icon = (id, cls = 'ico', vb = '0 0 24 24') => `<svg class="${cls}" viewBox="${vb}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const mulberry = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------------- State ---------------- */
  const defaultState = () => ({ history: [], sheep: [], lastLeaderId: null, sound: true });
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (s && Array.isArray(s.history)) return { ...defaultState(), ...s, sheep: Array.isArray(s.sheep) ? s.sheep : [] };
    } catch (e) { /* ignore */ }
    return defaultState();
  }
  let state = load();
  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  const histKey = h => String(h.date).slice(0, 10) + String(h.ts || 0).padStart(15, '0');
  const histSort = list => list.sort((a, b) => histKey(a).localeCompare(histKey(b)));

  /* ---------------- Cloud sync (Firebase Realtime Database, optional) ---------------- */
  const BOARD_KEY = 'lordsOfCatan.board';
  const sync = (() => {
    const cfg = window.CATAN_FIREBASE;
    const enabled = !!(cfg && cfg.databaseURL && cfg.apiKey && window.firebase);
    let ref = null, onRemote = null;
    const fromHash = (location.hash.match(/board=([A-Za-z0-9_-]{8,64})/) || [])[1];
    if (fromHash) localStorage.setItem(BOARD_KEY, fromHash);
    let boardId = localStorage.getItem(BOARD_KEY);
    if (enabled && !boardId) {
      boardId = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(BOARD_KEY, boardId);
    }
    if (enabled && !fromHash) history.replaceState(null, '', '#board=' + boardId);
    function setStatus(kind, text) { const pill = $('#syncPill'); pill.hidden = false; pill.className = 'sync-pill ' + kind; pill.textContent = text; }
    function start(handler) {
      onRemote = handler;
      if (!enabled) return;
      try {
        firebase.initializeApp(cfg);
        const db = firebase.database();
        ref = db.ref('boards/' + boardId + '/history');
        setStatus('off', '○ Connecting…');
        db.ref('.info/connected').on('value', s => s.val() ? setStatus('live', '● Live') : setStatus('off', '○ Offline'));
        let first = true;
        ref.on('value', snap => {
          const hist = histSort(Object.values(snap.val() || {}).filter(h => h && h.id && h.type));
          const wasFirst = first; first = false;
          if (wasFirst && !hist.length && state.history.length) { diff([], state.history); return; }
          onRemote(hist, wasFirst);
        }, err => { console.error(err); setStatus('err', '⚠ Sync error'); });
        $('#foot').textContent = 'Synced live across the family · Long may you reign';
      } catch (e) { console.error(e); setStatus('err', '⚠ Sync error'); }
    }
    function diff(before, after) {
      if (!ref) return;
      const a = new Map(before.map(h => [h.id, JSON.stringify(h)]));
      const b = new Map(after.map(h => [h.id, h]));
      const updates = {};
      for (const [id, h] of b) if (a.get(id) !== JSON.stringify(h)) updates[id] = JSON.parse(JSON.stringify(h));
      for (const id of a.keys()) if (!b.has(id)) updates[id] = null;
      if (Object.keys(updates).length) ref.update(updates).catch(err => { console.error(err); setStatus('err', '⚠ Not saved'); });
    }
    const shareLink = () => location.origin + location.pathname + '#board=' + boardId;
    return { enabled, start, diff, replaceAll: diff, shareLink };
  })();

  /* ---------------- Stats ---------------- */
  const gamePlayers = h => h.players || Object.keys(h.vp || {});
  const isWinAdjust = h => h.type === 'adjust' && h.kind === 'win';
  function computeStats() {
    const byId = {};
    PLAYERS.forEach(p => (byId[p.id] = { ...p, wins: 0, games: 0, roads: 0, armies: 0, sheep: 0 }));
    for (const h of state.history) {
      if (h.type === 'game') {
        gamePlayers(h).forEach(id => { if (byId[id]) byId[id].games++; });
        if (byId[h.winner]) byId[h.winner].wins++;
        if (byId[h.longestRoad]) byId[h.longestRoad].roads++;
        if (byId[h.largestArmy]) byId[h.largestArmy].armies++;
      } else if (isWinAdjust(h)) {
        if (byId[h.player]) byId[h.player].wins = Math.max(0, byId[h.player].wins + h.delta);
      }
    }
    (state.sheep || []).forEach(sh => { if (byId[sh.owner]) byId[sh.owner].sheep++; });
    const key = s => [s.wins, 0];
    const order = id => PLAYERS.findIndex(p => p.id === id);
    const list = Object.values(byId).sort((a, b) => {
      const ka = key(a), kb = key(b);
      return kb[0] - ka[0] || kb[1] - ka[1] || order(a.id) - order(b.id);
    });
    list.forEach((s, i) => {
      const prev = list[i - 1];
      s.rank = prev && key(prev)[0] === key(s)[0] && key(prev)[1] === key(s)[1] ? prev.rank : i + 1;
      s.primary = key(s)[0];
    });
    const top = list[0];
    const leader = top && top.primary > 0 && list.filter(s => s.rank === 1).length === 1 ? top : null;
    return { list, byId, leader };
  }

  /* ---------------- Sound (synthesised) ---------------- */
  const sound = (() => {
    let ctx = null;
    const ensure = () => {
      if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    };
    const on = () => state.sound && ensure();
    function tone(freq, start, dur, type = 'triangle', vol = 0.18) {
      const c = ctx, o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, c.currentTime + start);
      g.gain.setValueAtTime(0, c.currentTime + start);
      g.gain.linearRampToValueAtTime(vol, c.currentTime + start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + start + dur);
      o.connect(g).connect(c.destination); o.start(c.currentTime + start); o.stop(c.currentTime + start + dur + 0.05);
    }
    function noise(start, dur, vol = 0.25, freq = 1800, type = 'bandpass') {
      const c = ctx, len = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
      const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      f.type = type; f.frequency.value = freq; g.gain.value = vol;
      src.buffer = buf; src.connect(f).connect(g).connect(c.destination); src.start(c.currentTime + start);
    }
    return {
      unlock: ensure,
      click() { if (!on()) return; tone(660, 0, 0.08, 'square', 0.05); },
      plus() { if (!on()) return; tone(784, 0, 0.12, 'triangle', 0.15); tone(1047, 0.07, 0.18, 'triangle', 0.15); },
      minus() { if (!on()) return; tone(392, 0, 0.12, 'triangle', 0.15); tone(294, 0.07, 0.18, 'triangle', 0.15); },
      dice() { if (!on()) return; for (let i = 0; i < 9; i++) noise(i * 0.07 + Math.random() * 0.03, 0.05, 0.35, rand(1200, 3000)); },
      thud() { if (!on()) return; tone(90, 0, 0.35, 'sine', 0.5); noise(0, 0.12, 0.3, 300); },
      wave() { if (!on()) return; noise(0, 2.4, 0.12, 500, 'lowpass'); },
      cannon() { if (!on()) return; tone(55, 0, 0.6, 'sine', 0.55); noise(0, 0.5, 0.5, 400, 'lowpass'); },
      splash() { if (!on()) return; noise(0, 0.7, 0.3, 1200, 'bandpass'); },
      baa() {
        if (!on()) return;
        const c = ctx, t = c.currentTime, o = c.createOscillator(), lfo = c.createOscillator(), lg = c.createGain(), f = c.createBiquadFilter(), g = c.createGain();
        const base = rand(330, 430);
        o.type = 'sawtooth'; o.frequency.setValueAtTime(base, t); o.frequency.linearRampToValueAtTime(base * 0.86, t + 0.7);
        lfo.frequency.value = 9; lg.gain.value = 22; lfo.connect(lg).connect(o.frequency);
        f.type = 'lowpass'; f.frequency.value = 1400; f.Q.value = 4;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.13, t + 0.06); g.gain.setValueAtTime(0.13, t + 0.45); g.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
        o.connect(f).connect(g).connect(c.destination); o.start(t); lfo.start(t); o.stop(t + 0.85); lfo.stop(t + 0.85);
      },
      horn() { if (!on()) return; [196, 247, 294].forEach((f, i) => tone(f, i * 0.05, 1.6, 'sawtooth', 0.045)); tone(98, 0, 1.6, 'triangle', 0.2); },
      fanfare() {
        if (!on()) return;
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { tone(f, i * 0.13, 0.3, 'square', 0.07); tone(f, i * 0.13, 0.3, 'triangle', 0.14); });
        [523.25, 659.25, 783.99, 1046.5].forEach(f => { tone(f, 0.6, 1.4, 'triangle', 0.1); tone(f / 2, 0.6, 1.4, 'sawtooth', 0.03); });
        tone(65, 0.6, 1.2, 'sine', 0.5); noise(0.6, 0.8, 0.15, 6000);
      },
    };
  })();
  document.addEventListener('pointerdown', () => state.sound && sound.unlock(), { once: true });

  /* ---------------- Background tiles ---------------- */
  (function buildBg() {
    const wrap = $('#bgTiles'); const kinds = Object.values(TERRAIN);
    for (let i = 0; i < 14; i++) {
      const t = kinds[i % kinds.length], size = rand(70, 170);
      const el = document.createElement('div');
      el.className = 'bg-tile';
      el.style.cssText = `width:${size}px;height:${size * 1.155}px;left:${rand(-5, 95)}%;top:${rand(-5, 95)}%;background:${t.fill};` +
        `--dx:${rand(-80, 80)}px;--dy:${rand(-80, 80)}px;--dr:${rand(-40, 40)}deg;--t:${rand(18, 40)}s;animation-delay:${-rand(0, 30)}s`;
      wrap.appendChild(el);
    }
  })();

  /* =====================================================================
     VOYAGE — sail across a dusk sea, past resource islands, to Catan
     ===================================================================== */
  const voyage = (() => {
    const el = $('#voyage'), cv = $('#voyageCanvas'), ctx = cv.getContext('2d');
    const SHIP_D = 220;
    const TS = 92; // Catan tile size (world units)
    let W, H, DPR, HY, F, CAMH, SHIP_Y;
    let camZ = 0, camX = 0, p = 0, speed = 1, holding = false, raf = null, last = 0, t = 0, arrived = false, finish = null;
    let fx = [], nextShot = 0, flash = 0;

    const CATAN_ISLANDS = [
      { z: 1150, x: -560, r: 200, kind: 'forest', name: 'Isle of Timber' },
      { z: 1900, x: 600, r: 180, kind: 'fields', name: 'The Wheatlands' },
      { z: 2650, x: -600, r: 210, kind: 'hills', name: 'Brickshore' },
      { z: 3350, x: 580, r: 190, kind: 'pasture', name: 'Sheep Holm' },
      { z: 4050, x: -580, r: 220, kind: 'mountains', name: 'The Ore Peaks' },
    ];
    const ARCHIPELAGO = [
      { z: 1550, x: 540, r: 150, kind: 'gold', name: 'Doubloon Cay' },
      { z: 1950, x: -470, r: 115, kind: 'forest', name: 'Mistwood' },
      { z: 2300, x: 690, r: 90, kind: 'gold', name: '' },
      { z: 2750, x: -640, r: 175, kind: 'mountains', name: 'Skull Peak' },
      { z: 3100, x: 430, r: 105, kind: 'gold', name: 'Treasure Isle' },
      { z: 3450, x: -380, r: 85, kind: 'hills', name: 'Ember Islet' },
      { z: 3750, x: 660, r: 150, kind: 'pasture', name: 'Gull Rock' },
      { z: 4150, x: -560, r: 140, kind: 'gold', name: 'Blackwater Key' },
      { z: 4500, x: 520, r: 80, kind: 'forest', name: '' },
    ];
    const SCENES = {
      catan: {
        sailMs: 17000, zEnd: 5600 - 1050, catan: { x: 0, z: 5600 }, islands: CATAN_ISLANDS, night: false, fleet: [],
        dest: { name: 'Catan', x: 0, z: 5600 }, leagues: 'leagues to Catan', banner: 'Land ho!', brand: 'The voyage',
        routeEnd: 5600 - TS * 5.8,
        route: z => Math.sin(z / 650) * 140 * clamp((5600 - 900 - z) / 1600, 0, 1),
        captions: [
          [0.03, 0.19, 'Four settlers set sail at dusk…'],
          [0.23, 0.39, '…past islands of timber, wheat and brick…'],
          [0.44, 0.6, '…through waters where trades are struck and friendships are tested…'],
          [0.65, 0.84, '…toward the one island only a true Lord can rule.'],
        ],
      },
      pirates: {
        sailMs: 23000, zEnd: 5000, catan: { x: -700, z: 1150 }, islands: ARCHIPELAGO, night: true,
        fleet: [{ x: -270, z: 5560, k: 1, ph: 0 }, { x: 290, z: 5700, k: 1, ph: 2 }, { x: 0, z: 6150, k: 1.35, ph: 4 }],
        dest: { name: 'Pirate Waters', x: 0, z: 6000 }, leagues: 'leagues into the unknown', banner: 'Pirates!', brand: 'Beyond Catan',
        routeEnd: 5350,
        route: z => Math.sin(z / 520) * 170 * clamp(z / 900, 0, 1) * clamp((5600 - z) / 900, 0, 1),
        captions: [
          [0.02, 0.15, 'But the sea had more to tell…'],
          [0.19, 0.34, '…past Catan, into waters no map has charted…'],
          [0.38, 0.54, '…islands glittering with gold, and fog that hides more than rocks…'],
          [0.58, 0.72, '…until black sails rose out of the mist.'],
          [0.78, 0.97, 'Battle stations!'],
        ],
      },
    };
    let S = SCENES.catan;
    const ISLAND_FILL = { gold: '#e2c25a' };

    // ---- build islands' props (seeded so it's the same every time) ----
    const rng = mulberry(7);
    [...CATAN_ISLANDS, ...ARCHIPELAGO].forEach(is => {
      is.props = [];
      const n = Math.round({ forest: 16, fields: 10, hills: 8, pasture: 10, mountains: 5, gold: 7 }[is.kind] * Math.min(1, is.r / 170));
      for (let i = 0; i < n; i++) {
        const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * is.r * 0.62;
        const type = { forest: 'tree', fields: rng() < 0.15 ? 'hut' : 'wheat', hills: rng() < 0.3 ? 'kiln' : 'mound', pasture: rng() < 0.25 ? 'tree' : 'sheep', mountains: 'peak', gold: 'palm' }[is.kind];
        is.props.push({ x: is.x + Math.cos(a) * d, z: is.z + Math.sin(a) * d, type, k: 0.75 + rng() * 0.5 });
      }
      if (is.kind === 'mountains') is.props.push({ x: is.x, z: is.z, type: 'peak', k: 1.7 });
      if (is.kind === 'gold') is.props.push({ x: is.x + is.r * 0.15, z: is.z - is.r * 0.2, type: 'chest', k: 1.1 });
    });
    // Catan: 19 tiles
    const catanTiles = [], catanProps = [];
    (function buildCatan() {
      const terr = ['forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'pasture', 'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains'];
      for (let i = terr.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [terr[i], terr[j]] = [terr[j], terr[i]]; }
      let k = 0;
      for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) {
        if (Math.abs(q + r) > 2) continue;
        const kind = q === 0 && r === 0 ? 'desert' : terr[k++];
        // board seen "upright": axial r runs along depth
        const x = TS * Math.sqrt(3) * (q + r / 2), z = -TS * 1.5 * r;
        catanTiles.push({ x, z, kind });
        const propType = { forest: 'tree', pasture: 'sheep', fields: 'wheat', hills: 'mound', mountains: 'peak', desert: null }[kind];
        if (propType) {
          const cnt = propType === 'peak' ? 2 : 4;
          for (let i = 0; i < cnt; i++) {
            const a = rng() * Math.PI * 2, d = rng() * TS * 0.45;
            catanProps.push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, type: propType, k: propType === 'peak' ? 0.8 : 0.6 });
          }
        }
      }
      catanTiles.sort((a, b) => b.z - a.z);
    })();

    // waves, glints, birds, clouds
    let waves = [];
    const birds = Array.from({ length: 5 }, (_, i) => ({ x: rand(-0.2, 1), y: rand(0.08, 0.22), v: rand(0.012, 0.025), s: rand(0.7, 1.2), ph: rand(0, 6) }));
    const clouds = Array.from({ length: 6 }, () => ({ x: rand(0, 1), y: rand(0.04, 0.2), w: rand(0.25, 0.5), v: rand(0.002, 0.006) }));

    function resize() {
      DPR = Math.min(2, devicePixelRatio || 1);
      W = innerWidth; H = innerHeight;
      cv.width = W * DPR; cv.height = H * DPR;
      HY = H * 0.34;
      F = Math.max(W, H * 0.9) * 0.85;
      SHIP_Y = H * 0.8;
      CAMH = (SHIP_Y - HY) * SHIP_D / F;
    }
    function seedWaves() {
      waves = Array.from({ length: 280 }, () => ({ x: camX + rand(-1800, 1800), z: camZ + rand(60, 4200), w: rand(18, 55), ph: rand(0, 6) }));
    }
    const proj = (x, z, y = 0) => {
      const d = z - camZ; if (d < 20) return null;
      const s = F / d;
      return { x: W / 2 + (x - camX) * s, y: HY + (CAMH - y) * s, s, d };
    };
    const fogAlpha = d => clamp((3900 - d) / 1100, 0, 1);

    // ---- drawing helpers ----
    function drawSky() {
      const g = ctx.createLinearGradient(0, 0, 0, HY);
      if (S.night) { g.addColorStop(0, '#03050d'); g.addColorStop(0.5, '#0d1430'); g.addColorStop(0.85, '#232a58'); g.addColorStop(1, '#4a4f80'); }
      else { g.addColorStop(0, '#140f33'); g.addColorStop(0.4, '#3a2463'); g.addColorStop(0.72, '#a8456e'); g.addColorStop(0.9, '#ff8f62'); g.addColorStop(1, '#ffd27a'); }
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, HY + 1);
      if (flash > 0) { ctx.fillStyle = `rgba(220,230,255,${flash * 0.5})`; ctx.fillRect(0, 0, W, HY + 1); }
      // stars
      for (let i = 0; i < (S.night ? 110 : 40); i++) {
        const sx = (i * 137.5 % 100) / 100 * W, sy = (i * 61.8 % 100) / 100 * HY * 0.45;
        ctx.globalAlpha = 0.25 + 0.25 * Math.sin(t * 2 + i); ctx.fillStyle = '#fff'; ctx.fillRect(sx, sy, 1.5, 1.5);
      }
      ctx.globalAlpha = 1;
      // sun
      const sunR = Math.min(W, H) * (S.night ? 0.055 : 0.09), sx = S.night ? W * 0.68 : W / 2, sy = S.night ? HY * 0.42 : HY - sunR * 0.25;
      if (S.night) {
        const mg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sunR * 6);
        mg.addColorStop(0, 'rgba(200,215,255,.45)'); mg.addColorStop(1, 'rgba(200,215,255,0)');
        ctx.fillStyle = mg; ctx.fillRect(0, 0, W, HY);
        ctx.fillStyle = '#eef2ff'; ctx.beginPath(); ctx.arc(sx, sy, sunR, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(150,160,200,.35)'; ctx.beginPath(); ctx.arc(sx - sunR * 0.3, sy - sunR * 0.2, sunR * 0.22, 0, Math.PI * 2); ctx.arc(sx + sunR * 0.35, sy + sunR * 0.3, sunR * 0.15, 0, Math.PI * 2); ctx.fill();
      }
      const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, sunR * 5);
      if (S.night) glow.addColorStop(0, 'rgba(0,0,0,0)');
      glow.addColorStop(0, 'rgba(255,220,140,.75)'); glow.addColorStop(0.25, 'rgba(255,160,110,.35)'); glow.addColorStop(1, 'rgba(255,120,110,0)');
      if (!S.night) {
        ctx.fillStyle = glow; ctx.fillRect(0, 0, W, HY);
        ctx.fillStyle = '#ffe6a6'; ctx.beginPath(); ctx.arc(sx, sy, sunR, 0, Math.PI * 2); ctx.fill();
      }
      // clouds
      clouds.forEach(c => {
        c.x += c.v / 60; if (c.x > 1.3) c.x = -0.5;
        const cx = c.x * W, cy = c.y * HY * 2.2, cw = c.w * W;
        const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, cw / 2);
        cg.addColorStop(0, S.night ? 'rgba(120,130,170,.28)' : 'rgba(255,170,160,.32)'); cg.addColorStop(1, 'rgba(255,170,160,0)');
        ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.18); ctx.translate(-cx, -cy);
        ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(cx, cy, cw / 2, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      });
      // distant silhouettes on the horizon
      ctx.fillStyle = S.night ? 'rgba(10,14,34,.9)' : 'rgba(58,36,99,.85)';
      ctx.beginPath(); ctx.moveTo(W * 0.04, HY);
      ctx.quadraticCurveTo(W * 0.1, HY - H * 0.035, W * 0.17, HY - H * 0.012); ctx.quadraticCurveTo(W * 0.22, HY - H * 0.03, W * 0.29, HY); ctx.fill();
      ctx.beginPath(); ctx.moveTo(W * 0.74, HY); ctx.quadraticCurveTo(W * 0.82, HY - H * 0.04, W * 0.96, HY); ctx.fill();
    }
    function drawWater() {
      const g = ctx.createLinearGradient(0, HY, 0, H);
      if (S.night) { g.addColorStop(0, '#4a5585'); g.addColorStop(0.08, '#1f2a5a'); g.addColorStop(0.4, '#0d1a3e'); g.addColorStop(1, '#030a1c'); }
      else { g.addColorStop(0, '#ffb27a'); g.addColorStop(0.06, '#c4607a'); g.addColorStop(0.22, '#4a3a7a'); g.addColorStop(0.55, '#173d6e'); g.addColorStop(1, '#0a2444'); }
      ctx.fillStyle = g; ctx.fillRect(0, HY, W, H - HY);
      const gx = S.night ? W * 0.68 : W / 2;
      // sun glitter path
      for (let y = HY + 2; y < H; y += 5) {
        const k = (y - HY) / (H - HY);
        const w = (W * 0.05 + k * W * 0.22) * (0.5 + 0.5 * Math.sin(y * 0.9 + t * 6) * Math.sin(y * 0.23 - t * 2));
        if (w <= 2) continue;
        ctx.globalAlpha = (1 - k) * (S.night ? 0.4 : 0.55); ctx.fillStyle = S.night ? '#dfe8ff' : k < 0.3 ? '#ffe2a0' : '#ffb38a';
        ctx.fillRect(gx - w / 2 + Math.sin(y + t * 3) * 8, y, w * (S.night ? 0.6 : 1), 1.6 + k * 2);
      }
      ctx.globalAlpha = 1;
    }
    function drawWaves() {
      ctx.lineCap = 'round';
      waves.forEach(w => {
        if (w.z - camZ < 30) { w.z += 4200; w.x = camX + rand(-1800, 1800); }
        const p = proj(w.x, w.z); if (!p || p.x < -60 || p.x > W + 60) return;
        const len = w.w * p.s, a = clamp(1 - p.d / 4200, 0, 1) * 0.55 * (0.6 + 0.4 * Math.sin(t * 2 + w.ph));
        if (len < 1) return;
        ctx.strokeStyle = S.night ? `rgba(170,190,240,${a * 0.8})` : p.d > 2200 ? `rgba(255,200,180,${a})` : `rgba(210,235,255,${a})`;
        ctx.lineWidth = Math.max(0.6, 2.2 * p.s * 0.9);
        ctx.beginPath(); ctx.moveTo(p.x - len / 2, p.y); ctx.quadraticCurveTo(p.x, p.y - len * 0.12, p.x + len / 2, p.y); ctx.stroke();
      });
    }
    function poly(points) { ctx.beginPath(); points.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); }
    function ring(x, z, r, n = 28) {
      const pts = [];
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; const q = proj(x + Math.cos(a) * r, z + Math.sin(a) * r); if (!q) return null; pts.push(q); }
      return pts;
    }
    function drawProp(pr) {
      const p = proj(pr.x, pr.z); if (!p) return;
      const s = p.s * pr.k, x = p.x, y = p.y;
      if (s < 0.02) return;
      switch (pr.type) {
        case 'tree': {
          ctx.fillStyle = '#5a3114'; ctx.fillRect(x - 3 * s, y - 14 * s, 6 * s, 14 * s);
          ctx.fillStyle = '#1d5a25'; ctx.beginPath(); ctx.moveTo(x, y - 62 * s); ctx.lineTo(x + 20 * s, y - 12 * s); ctx.lineTo(x - 20 * s, y - 12 * s); ctx.fill();
          ctx.fillStyle = '#2f7a35'; ctx.beginPath(); ctx.moveTo(x, y - 62 * s); ctx.lineTo(x + 20 * s, y - 12 * s); ctx.lineTo(x, y - 18 * s); ctx.fill();
          break;
        }
        case 'peak': {
          ctx.fillStyle = '#6b7280'; ctx.beginPath(); ctx.moveTo(x - 55 * s, y); ctx.lineTo(x, y - 95 * s); ctx.lineTo(x + 55 * s, y); ctx.fill();
          ctx.fillStyle = '#9aa3b0'; ctx.beginPath(); ctx.moveTo(x, y - 95 * s); ctx.lineTo(x + 55 * s, y); ctx.lineTo(x + 8 * s, y); ctx.fill();
          ctx.fillStyle = '#f4f1e8'; ctx.beginPath(); ctx.moveTo(x, y - 95 * s); ctx.lineTo(x + 17 * s, y - 66 * s); ctx.lineTo(x + 4 * s, y - 72 * s); ctx.lineTo(x - 6 * s, y - 64 * s); ctx.lineTo(x - 17 * s, y - 66 * s); ctx.fill();
          break;
        }
        case 'wheat': {
          ctx.strokeStyle = '#c99a1e'; ctx.lineWidth = Math.max(1, 2.5 * s);
          for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * 6 * s, y); ctx.lineTo(x + i * 6 * s + Math.sin(t * 2 + i) * 3 * s, y - 22 * s); ctx.stroke(); }
          ctx.fillStyle = '#f6d35a'; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.ellipse(x + i * 6 * s + Math.sin(t * 2 + i) * 3 * s, y - 24 * s, 2.6 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill(); }
          break;
        }
        case 'hut': case 'kiln': {
          ctx.fillStyle = pr.type === 'hut' ? '#e9d7a8' : '#a24a26'; ctx.fillRect(x - 14 * s, y - 20 * s, 28 * s, 20 * s);
          ctx.fillStyle = pr.type === 'hut' ? '#8a5227' : '#5a2a14'; ctx.beginPath(); ctx.moveTo(x - 18 * s, y - 20 * s); ctx.lineTo(x, y - 36 * s); ctx.lineTo(x + 18 * s, y - 20 * s); ctx.fill();
          ctx.fillStyle = '#ffd27a'; ctx.fillRect(x - 4 * s, y - 13 * s, 8 * s, 8 * s);
          break;
        }
        case 'mound': {
          ctx.fillStyle = '#b4532c'; ctx.beginPath(); ctx.ellipse(x, y, 30 * s, 22 * s, 0, Math.PI, 0); ctx.fill();
          ctx.fillStyle = '#d97a4a'; ctx.beginPath(); ctx.ellipse(x - 6 * s, y - 4 * s, 16 * s, 12 * s, 0, Math.PI, 0); ctx.fill();
          break;
        }
        case 'palm': {
          const sway = Math.sin(t * 1.5 + pr.x) * 4 * s;
          ctx.strokeStyle = '#7a4a22'; ctx.lineWidth = Math.max(1, 5 * s); ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 8 * s, y - 30 * s, x + 4 * s + sway, y - 56 * s); ctx.stroke();
          ctx.fillStyle = '#2f8a3a';
          for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i - 2) * 0.62; ctx.beginPath(); ctx.ellipse(x + 4 * s + sway + Math.cos(a) * 16 * s, y - 56 * s + Math.sin(a) * 9 * s + 6 * s, 18 * s, 5 * s, a, 0, Math.PI * 2); ctx.fill(); }
          break;
        }
        case 'chest': {
          const gl = ctx.createRadialGradient(x, y - 14 * s, 0, x, y - 14 * s, 60 * s);
          gl.addColorStop(0, `rgba(255,214,90,${0.55 + 0.25 * Math.sin(t * 4)})`); gl.addColorStop(1, 'rgba(255,214,90,0)');
          ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y - 14 * s, 60 * s, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#7a4a22'; ctx.fillRect(x - 18 * s, y - 16 * s, 36 * s, 16 * s);
          ctx.fillStyle = '#5a3114'; ctx.beginPath(); ctx.ellipse(x, y - 16 * s, 18 * s, 9 * s, 0, Math.PI, 0); ctx.fill();
          ctx.fillStyle = '#f7c843'; ctx.fillRect(x - 3 * s, y - 14 * s, 6 * s, 8 * s);
          for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(x - 12 * s + i * 6 * s, y - 20 * s - (i % 2) * 3 * s, 3.5 * s, 0, Math.PI * 2); ctx.fill(); }
          break;
        }
        case 'sheep': {
          const bob = Math.sin(t * 3 + pr.x) * 1.5 * s;
          ctx.fillStyle = '#fbfaf3'; ctx.beginPath(); ctx.ellipse(x, y - 10 * s + bob, 13 * s, 9 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#2b1709'; ctx.beginPath(); ctx.ellipse(x + 12 * s, y - 13 * s + bob, 5 * s, 4.5 * s, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillRect(x - 7 * s, y - 3 * s, 2.5 * s, 4 * s); ctx.fillRect(x + 5 * s, y - 3 * s, 2.5 * s, 4 * s);
          break;
        }
      }
    }
    let labelBoxes = [];
    // island names: nearest first, and a name that would overlap a nearer one is left out
    function drawLabels() {
      const placed = [];
      ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,8,30,.8)'; ctx.fillStyle = '#fbf3dc';
      labelBoxes.sort((a, b) => a.d - b.d).forEach(L => {
        ctx.font = `900 ${L.fs}px Cinzel, Georgia, serif`;
        const w = ctx.measureText(L.text).width, b = { l: L.x - w / 2 - 8, r: L.x + w / 2 + 8, t: L.y - L.fs - 4, b: L.y + 6 };
        if (placed.some(o => o.l < b.r && b.l < o.r && o.t < b.b && b.t < o.b)) return;
        placed.push(b); ctx.globalAlpha = L.a;
        ctx.strokeText(L.text, L.x, L.y); ctx.fillText(L.text, L.x, L.y);
      });
      ctx.globalAlpha = 1;
    }
    function drawIsland(is) {
      const d = is.z - camZ; if (d < 60 || d > 3900) return;
      ctx.globalAlpha = fogAlpha(d);
      const shallow = ring(is.x, is.z, is.r * 1.4), sand = ring(is.x, is.z, is.r), land = ring(is.x, is.z, is.r * 0.82);
      if (!shallow || !sand || !land) { ctx.globalAlpha = 1; return; }
      ctx.fillStyle = 'rgba(120,220,220,.28)'; poly(shallow); ctx.fill();
      ctx.fillStyle = '#ecd9a0'; poly(sand); ctx.fill();
      ctx.fillStyle = ISLAND_FILL[is.kind] || TERRAIN[is.kind].fill; poly(land); ctx.fill();
      is.props.slice().sort((a, b) => b.z - a.z).forEach(drawProp);
      // name banner
      const c = proj(is.x, is.z, 160);
      if (c && d < 2700 && is.name) labelBoxes.push({ text: is.name.toUpperCase(), x: c.x, y: c.y, fs: clamp(c.s * 46, 10, 26), a: fogAlpha(d), d });
      ctx.globalAlpha = 1;
    }
    function hexPts(cx, cz, size) {
      const pts = [];
      for (let i = 0; i < 6; i++) { const a = Math.PI / 180 * (60 * i - 30); const q = proj(cx + size * Math.cos(a), cz + size * Math.sin(a)); if (!q) return null; pts.push(q); }
      return pts;
    }
    function drawCatan() {
      const C = S.catan, d = C.z - camZ; if (d > 6200) return;
      const R0 = TS * 5.6;
      ctx.globalAlpha = clamp((6200 - d) / 1600, 0, 1) * clamp((d - R0 * 1.15) / 260, 0, 1);
      if (ctx.globalAlpha <= 0) { ctx.globalAlpha = 1; return; }
      // sea ring + sand frame (flat-top big hex)
      const R = TS * 5.6, frame = [], frame2 = [];
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 3 * i;
        frame.push(proj(C.x + Math.cos(a) * R, C.z + Math.sin(a) * R));
        frame2.push(proj(C.x + Math.cos(a) * R * 1.12, C.z + Math.sin(a) * R * 1.12));
      }
      if (frame.some(q => !q) || frame2.some(q => !q)) { ctx.globalAlpha = 1; return; }
      ctx.fillStyle = 'rgba(120,220,230,.25)'; poly(frame2); ctx.fill();
      ctx.fillStyle = '#5a3114'; poly(frame); ctx.fill();
      const fcx = (frame[0].x + frame[3].x) / 2, fcy = (frame[0].y + frame[3].y) / 2;
      const inner = frame.map(q => ({ x: q.x + (fcx - q.x) * 0.03, y: q.y + (fcy - q.y) * 0.04 }));
      ctx.fillStyle = '#2d8fd0'; poly(inner); ctx.fill();
      catanTiles.forEach(tile => {
        const outer = hexPts(tile.x + C.x, tile.z + C.z, TS), face = hexPts(tile.x + C.x, tile.z + C.z, TS * 0.88);
        if (!outer || !face) return;
        ctx.fillStyle = '#ecd9a0'; poly(outer); ctx.fill();
        ctx.fillStyle = TERRAIN[tile.kind].fill; poly(face); ctx.fill();
      });
      catanProps.map(pr => ({ ...pr, x: pr.x + C.x, z: pr.z + C.z })).sort((a, b) => b.z - a.z).forEach(drawProp);
      // beacon on the desert — where the throne waits
      const b = proj(C.x, C.z, 0);
      if (b) {
        const s = b.s, pulse = 0.6 + 0.4 * Math.sin(t * 3);
        const g = ctx.createRadialGradient(b.x, b.y - 70 * s, 0, b.x, b.y - 70 * s, 160 * s);
        g.addColorStop(0, `rgba(255,226,140,${0.8 * pulse})`); g.addColorStop(1, 'rgba(255,200,120,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y - 70 * s, 160 * s, 0, Math.PI * 2); ctx.fill();
        // tower
        ctx.fillStyle = '#e9d7a8'; ctx.fillRect(b.x - 12 * s, b.y - 80 * s, 24 * s, 80 * s);
        ctx.fillStyle = '#5a3114'; for (let i = -1; i <= 1; i++) ctx.fillRect(b.x + i * 9 * s - 3 * s, b.y - 90 * s, 6 * s, 10 * s);
        ctx.fillStyle = '#ffd27a'; ctx.fillRect(b.x - 4 * s, b.y - 60 * s, 8 * s, 12 * s);
        // banner
        ctx.strokeStyle = '#341a08'; ctx.lineWidth = Math.max(1, 2 * s); ctx.beginPath(); ctx.moveTo(b.x, b.y - 90 * s); ctx.lineTo(b.x, b.y - 130 * s); ctx.stroke();
        ctx.fillStyle = '#f7c843'; ctx.beginPath(); ctx.moveTo(b.x, b.y - 130 * s);
        ctx.quadraticCurveTo(b.x + 15 * s, b.y - (126 + Math.sin(t * 6) * 4) * s, b.x + 30 * s, b.y - 124 * s); ctx.lineTo(b.x, b.y - 114 * s); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    function drawRoute() {
      for (let z = camZ + SHIP_D + 70; z < S.routeEnd; z += 60) {
        const q = proj(S.route(z), z); if (!q) continue;
        const a = clamp(1 - q.d / 4500, 0, 1) * 0.85;
        ctx.fillStyle = `rgba(255,244,220,${a})`;
        ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(0.8, 5 * q.s), 0, Math.PI * 2); ctx.fill();
      }
    }
    function drawBirds() {
      if (S.night) return;
      ctx.strokeStyle = 'rgba(30,20,50,.7)'; ctx.lineCap = 'round';
      birds.forEach(b => {
        b.x += b.v / 60; if (b.x > 1.15) { b.x = -0.15; b.y = rand(0.08, 0.22); }
        const x = b.x * W, y = b.y * H + Math.sin(t + b.ph) * 6, s = b.s * Math.min(W, H) / 60, f = Math.sin(t * 8 + b.ph) * 0.6;
        ctx.lineWidth = Math.max(1.2, s * 0.25);
        ctx.beginPath(); ctx.moveTo(x - s, y - s * f); ctx.quadraticCurveTo(x - s * 0.4, y - s * 0.5, x, y); ctx.quadraticCurveTo(x + s * 0.4, y - s * 0.5, x + s, y - s * f); ctx.stroke();
      });
    }
    function drawWake(u) {
      const sx = W / 2, sy = SHIP_Y + u * 0.08;
      ctx.lineCap = 'round';
      for (let side = -1; side <= 1; side += 2) {
        for (let k = 0; k < 3; k++) {
          ctx.setLineDash([u * 0.18, u * 0.12]); ctx.lineDashOffset = -t * u * 1.6 - k * 20;
          ctx.strokeStyle = `rgba(230,245,255,${0.45 - k * 0.12})`; ctx.lineWidth = u * (0.05 - k * 0.012);
          ctx.beginPath(); ctx.moveTo(sx + side * u * 0.3, sy);
          ctx.quadraticCurveTo(sx + side * u * (0.6 + k * 0.3), sy + (H - sy) * 0.5, sx + side * u * (1.4 + k * 0.7), H + 20); ctx.stroke();
        }
      }
      ctx.setLineDash([]);
      const foam = ctx.createRadialGradient(sx, sy, 0, sx, sy, u * 0.6);
      foam.addColorStop(0, 'rgba(255,255,255,.5)'); foam.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = foam; ctx.beginPath(); ctx.ellipse(sx, sy + u * 0.08, u * 0.6, u * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    }
    // One vessel, stern view. style: 'family' (striped sail) or 'pirate' (black sail + skull)
    function drawVessel(cx, cy, u, roll, style) {
      const pirate = style === 'pirate';
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(roll);
      ctx.fillStyle = 'rgba(10,20,40,.35)'; ctx.beginPath(); ctx.ellipse(0, u * 0.13, u * 0.62, u * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      const hull = ctx.createLinearGradient(0, -u * 0.4, 0, u * 0.14);
      hull.addColorStop(0, pirate ? '#4a3020' : '#a8662f'); hull.addColorStop(1, pirate ? '#1a0f08' : '#4a2810');
      ctx.fillStyle = hull; ctx.strokeStyle = '#2b1709'; ctx.lineWidth = u * 0.025;
      ctx.beginPath(); ctx.moveTo(-u * 0.56, -u * 0.38); ctx.quadraticCurveTo(-u * 0.6, u * 0.04, -u * 0.22, u * 0.12);
      ctx.lineTo(u * 0.22, u * 0.12); ctx.quadraticCurveTo(u * 0.6, u * 0.04, u * 0.56, -u * 0.38); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.lineWidth = u * 0.012;
      [-0.22, -0.08, 0.04].forEach(yy => { ctx.beginPath(); ctx.moveTo(-u * 0.55, u * yy); ctx.quadraticCurveTo(0, u * (yy + 0.06), u * 0.55, u * yy); ctx.stroke(); });
      ctx.strokeStyle = pirate ? '#a3261b' : '#f7c843'; ctx.lineWidth = u * 0.03; ctx.beginPath(); ctx.moveTo(-u * 0.56, -u * 0.38); ctx.lineTo(u * 0.56, -u * 0.38); ctx.stroke();
      const win = pirate ? '255,110,70' : '255,210,122';
      [-0.22, 0, 0.22].forEach(xx => {
        ctx.fillStyle = `rgb(${win})`; ctx.fillRect(u * xx - u * 0.05, -u * 0.31, u * 0.1, u * 0.08);
        const gl = ctx.createRadialGradient(u * xx, -u * 0.27, 0, u * xx, -u * 0.27, u * 0.18);
        gl.addColorStop(0, `rgba(${win},.45)`); gl.addColorStop(1, `rgba(${win},0)`); ctx.fillStyle = gl; ctx.fillRect(u * xx - u * 0.2, -u * 0.47, u * 0.4, u * 0.4);
      });
      ctx.fillStyle = '#3a2210'; ctx.fillRect(-u * 0.03, -u * 2.35, u * 0.06, u * 2.0);
      const flutter = Math.sin(t * 3.2 + cx * 0.01) * u * 0.025;
      const sail = () => { ctx.beginPath(); ctx.moveTo(-u * 0.62, -u * 1.72); ctx.quadraticCurveTo(0, -u * 1.64 + flutter, u * 0.62, -u * 1.72); ctx.lineTo(u * 0.68, -u * 0.62); ctx.quadraticCurveTo(0, -u * 0.46 + flutter, -u * 0.68, -u * 0.62); ctx.closePath(); };
      ctx.save(); sail(); ctx.clip();
      if (pirate) {
        ctx.fillStyle = '#16161c'; ctx.fillRect(-u * 0.7, -u * 1.8, u * 1.4, u * 1.4);
        // skull & crossbones
        ctx.strokeStyle = '#ece6d6'; ctx.lineWidth = u * 0.06; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-u * 0.3, -u * 0.82); ctx.lineTo(u * 0.3, -u * 1.38); ctx.moveTo(u * 0.3, -u * 0.82); ctx.lineTo(-u * 0.3, -u * 1.38); ctx.stroke();
        ctx.fillStyle = '#ece6d6'; ctx.beginPath(); ctx.arc(0, -u * 1.18, u * 0.2, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(-u * 0.11, -u * 1.04, u * 0.22, u * 0.12);
        ctx.fillStyle = '#16161c'; ctx.beginPath(); ctx.arc(-u * 0.08, -u * 1.2, u * 0.055, 0, Math.PI * 2); ctx.arc(u * 0.08, -u * 1.2, u * 0.055, 0, Math.PI * 2); ctx.fill();
      } else {
        PLAYERS.forEach((pl, i) => { ctx.fillStyle = pl.color; ctx.fillRect(-u * 0.7 + i * u * 0.35, -u * 1.8, u * 0.36, u * 1.4); });
      }
      const shade = ctx.createLinearGradient(-u * 0.7, 0, u * 0.7, 0);
      shade.addColorStop(0, 'rgba(0,0,0,.28)'); shade.addColorStop(0.5, 'rgba(255,255,255,.12)'); shade.addColorStop(1, 'rgba(0,0,0,.28)');
      ctx.fillStyle = shade; ctx.fillRect(-u * 0.7, -u * 1.8, u * 1.4, u * 1.4);
      ctx.restore();
      sail(); ctx.strokeStyle = '#2b1709'; ctx.lineWidth = u * 0.02; ctx.stroke();
      ctx.strokeStyle = '#3a2210'; ctx.lineWidth = u * 0.045;
      ctx.beginPath(); ctx.moveTo(-u * 0.7, -u * 1.74); ctx.lineTo(u * 0.7, -u * 1.74); ctx.stroke();
      ctx.fillStyle = pirate ? '#22222a' : '#f6e8c4'; ctx.beginPath(); ctx.moveTo(-u * 0.36, -u * 2.22); ctx.quadraticCurveTo(0, -u * 2.18 + flutter, u * 0.36, -u * 2.22);
      ctx.lineTo(u * 0.42, -u * 1.82); ctx.quadraticCurveTo(0, -u * 1.74 + flutter, -u * 0.42, -u * 1.82); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-u * 0.42, -u * 2.24); ctx.lineTo(u * 0.42, -u * 2.24); ctx.stroke();
      ctx.strokeStyle = 'rgba(43,23,9,.6)'; ctx.lineWidth = u * 0.008;
      [[-0.7, -1.74], [0.7, -1.74], [-0.42, -2.24], [0.42, -2.24]].forEach(([a, b2]) => { ctx.beginPath(); ctx.moveTo(u * a, u * b2); ctx.lineTo(u * a * 0.75, -u * 0.38); ctx.stroke(); });
      const fy = -u * 2.35;
      ctx.fillStyle = pirate ? '#0d0d10' : '#f7c843'; ctx.beginPath(); ctx.moveTo(0, fy);
      ctx.quadraticCurveTo(u * 0.25, fy + Math.sin(t * 7) * u * 0.05, u * 0.5, fy + u * 0.04 + Math.sin(t * 7 + 1) * u * 0.05);
      ctx.lineTo(0, fy + u * 0.14); ctx.fill();
      if (pirate) { ctx.fillStyle = '#ece6d6'; ctx.beginPath(); ctx.arc(u * 0.18, fy + u * 0.06, u * 0.03, 0, Math.PI * 2); ctx.fill(); }
      const lg = ctx.createRadialGradient(0, -u * 0.48, 0, 0, -u * 0.48, u * 0.3);
      lg.addColorStop(0, pirate ? 'rgba(255,90,60,.8)' : 'rgba(255,226,140,.9)'); lg.addColorStop(1, 'rgba(255,226,140,0)');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(0, -u * 0.48, u * 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    function drawShip(steer) {
      const u = Math.min(W * 0.13, H * 0.16);
      drawWake(u);
      drawVessel(W / 2, SHIP_Y + Math.sin(t * 2.1) * u * 0.03, u, Math.sin(t * 1.3) * 0.04 + steer * 0.45, 'family');
    }
    function drawPirate(ps) {
      const q = proj(ps.x, ps.z); if (!q) return;
      ctx.globalAlpha = clamp((3600 - q.d) / 900, 0, 1);
      if (ctx.globalAlpha <= 0) { ctx.globalAlpha = 1; return; }
      const u = 170 * ps.k * q.s;
      const foam = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, u * 0.8);
      foam.addColorStop(0, 'rgba(220,235,255,.35)'); foam.addColorStop(1, 'rgba(220,235,255,0)');
      ctx.fillStyle = foam; ctx.beginPath(); ctx.ellipse(q.x, q.y + u * 0.08, u * 0.8, u * 0.18, 0, 0, Math.PI * 2); ctx.fill();
      drawVessel(q.x, q.y + Math.sin(t * 1.8 + ps.ph) * u * 0.03, u, Math.sin(t * 1.1 + ps.ph) * 0.06, 'pirate');
      ctx.globalAlpha = 1;
    }
    // cannon fire: flashes at the pirates, splashes around us
    function fire() {
      const shooters = S.fleet.filter(ps => ps.z - camZ < 3000);
      if (!shooters.length) return;
      const ps = shooters[Math.floor(Math.random() * shooters.length)];
      const side = ps.x > camX ? -1 : 1;
      fx.push({ type: 'flash', x: ps.x + side * 90 * ps.k, z: ps.z, y: 40, t0: t });
      fx.push({ type: 'smoke', x: ps.x + side * 110 * ps.k, z: ps.z, y: 45, t0: t });
      fx.push({ type: 'splash', x: camX + rand(-260, 260), z: camZ + SHIP_D + rand(-40, 260), t0: t + 0.55, boom: true });
      sound.cannon();
    }
    function drawFx() {
      fx = fx.filter(f => t - f.t0 < 2);
      fx.forEach(f => {
        const age = t - f.t0; if (age < 0) return;
        const q = proj(f.x, f.z, f.y || 0); if (!q) return;
        if (f.type === 'flash' && age < 0.3) {
          const r = 120 * q.s * (1 + age * 3), a = 1 - age / 0.3;
          const g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r);
          g.addColorStop(0, `rgba(255,240,180,${a})`); g.addColorStop(0.4, `rgba(255,140,40,${a * 0.8})`); g.addColorStop(1, 'rgba(255,80,20,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, Math.PI * 2); ctx.fill();
        }
        if (f.type === 'smoke') {
          for (let i = 0; i < 4; i++) {
            const r = (30 + i * 12) * q.s * (0.5 + age), a = clamp(0.55 - age * 0.3, 0, 1);
            ctx.fillStyle = `rgba(190,195,210,${a})`; ctx.beginPath(); ctx.arc(q.x + i * 14 * q.s * (q.x > W / 2 ? -1 : 1), q.y - age * 40 * q.s - i * 8 * q.s, r, 0, Math.PI * 2); ctx.fill();
          }
        }
        if (f.type === 'splash') {
          if (f.boom && !f.done) { f.done = true; el.classList.remove('quake'); void el.offsetWidth; el.classList.add('quake'); sound.splash(); }
          const k = age / 1.1; if (k > 1) return;
          const hgt = Math.sin(k * Math.PI) * 220 * q.s, wid = 40 * q.s * (1 + k);
          ctx.fillStyle = `rgba(235,245,255,${0.85 * (1 - k)})`;
          ctx.beginPath(); ctx.moveTo(q.x - wid, q.y); ctx.quadraticCurveTo(q.x - wid * 0.3, q.y - hgt * 1.1, q.x, q.y - hgt); ctx.quadraticCurveTo(q.x + wid * 0.3, q.y - hgt * 1.1, q.x + wid, q.y); ctx.fill();
          ctx.beginPath(); ctx.ellipse(q.x, q.y, wid * 1.5, wid * 0.35, 0, 0, Math.PI * 2); ctx.fill();
        }
      });
    }
    function drawFog() {
      if (!S.night) return;
      for (let i = 0; i < 5; i++) {
        const y = HY + (H - HY) * (0.04 + i * 0.07), x = ((t * (12 + i * 5) + i * 300) % (W * 1.6)) - W * 0.3;
        const g = ctx.createRadialGradient(x, y, 0, x, y, W * 0.45);
        g.addColorStop(0, 'rgba(170,180,215,.16)'); g.addColorStop(1, 'rgba(170,180,215,0)');
        ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.12); ctx.translate(-x, -y);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, W * 0.45, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
    }

    // ---- HUD ----
    let lastCaption = -1;
    function hud() {
      const shipZ = camZ + SHIP_D;
      const next = S.islands.find(is => is.name && is.z > shipZ + 150);
      const target = next || S.dest;
      $('#vyNext').textContent = target.name;
      const ang = Math.atan2(target.x - camX, target.z - shipZ) * 180 / Math.PI;
      $('#vyNeedle').setAttribute('transform', `rotate(${ang.toFixed(1)} 32 32)`);
      $('#vyLeagues').textContent = Math.max(0, Math.ceil((S.zEnd - camZ) / 110));
      const ci = S.captions.findIndex(([a, b]) => p >= a && p <= b);
      if (ci !== lastCaption) {
        const cap = $('#vyCaption');
        cap.classList.remove('show');
        if (ci >= 0) setTimeout(() => { cap.textContent = S.captions[ci][2]; cap.classList.add('show'); }, lastCaption >= 0 ? 500 : 0);
        lastCaption = ci;
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now; t += dt;
      speed += ((holding ? 3.2 : 1) - speed) * Math.min(1, dt * 3);
      if (!arrived) {
        p = Math.min(1, p + dt * 1000 / S.sailMs * speed);
        camZ = S.zEnd * (0.5 - 0.5 * Math.cos(Math.PI * p));
        if (p >= 1) arrive();
      }
      if (S.fleet.length && p > 0.74 && t > nextShot) { fire(); nextShot = t + rand(0.7, 1.4); }
      if (S.night && Math.random() < dt * 0.12) flash = 1;
      flash = Math.max(0, flash - dt * 4);
      const shipZ = camZ + SHIP_D;
      camX = S.route(shipZ);
      const steer = (S.route(shipZ + 60) - S.route(shipZ)) / 60;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      labelBoxes = [];
      drawSky(); drawWater(); drawBirds(); drawWaves(); drawFog();
      const items = S.islands.map(is => ({ d: is.z - camZ, draw: () => drawIsland(is) }));
      items.push({ d: S.catan.z - camZ, draw: drawCatan });
      S.fleet.forEach(ps => items.push({ d: ps.z - camZ, draw: () => drawPirate(ps) }));
      items.sort((a, b) => b.d - a.d).forEach(it => it.draw());
      drawLabels();
      drawRoute();
      drawFx();
      drawShip(steer);
      hud();
      raf = requestAnimationFrame(frame);
    }

    async function arrive() {
      arrived = true; holding = false; el.classList.remove('holding');
      $('#vyCaption').classList.remove('show');
      $('#vyLandHo').classList.add('show');
      if (S.fleet.length) { fire(); setTimeout(fire, 350); setTimeout(fire, 700); } else sound.horn();
      await sleep(S.fleet.length ? 2300 : 1900);
      if (!finish) return;
      el.classList.add('arrive');
      const f = finish; finish = null; f('arrived');
    }

    function stop() { cancelAnimationFrame(raf); raf = null; el.classList.add('gone'); }

    function play(sceneName = 'catan') {
      return new Promise(res => {
        if (reducedMotion) return res('skip');
        S = SCENES[sceneName];
        resize();
        camZ = 0; p = 0; t = 0; speed = 1; arrived = false; holding = false; lastCaption = -1; fx = []; nextShot = 0; flash = 0;
        camX = S.route(SHIP_D); seedWaves();
        el.className = 'voyage' + (S.night ? ' night' : '');
        $('#vyLandHo').textContent = S.banner;
        $('.vy-brand small').textContent = S.brand;
        $('#vyLeaguesLabel').textContent = S.leagues;
        $('#vyLandHo').classList.remove('show'); $('#vyCaption').classList.remove('show');
        last = performance.now();
        cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
        finish = r => { res(r); setTimeout(stop, 1500); };
      });
    }
    function skip() { if (!finish) return; const f = finish; finish = null; stop(); f('skip'); }

    // controls
    addEventListener('resize', () => { if (raf) resize(); });
    const setHold = v => { if (arrived || !raf) return; holding = v; el.classList.toggle('holding', v); if (v) sound.wave(); };
    el.addEventListener('pointerdown', e => { if (!e.target.closest('button')) setHold(true); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => el.addEventListener(ev, () => setHold(false)));
    addEventListener('keydown', e => {
      if (!raf) return;
      if (e.key === 'Escape') skip();
      if (e.key === ' ' && !e.repeat) { e.preventDefault(); setHold(true); }
    });
    addEventListener('keyup', e => { if (e.key === ' ') setHold(false); });
    $('#voyageSkip').addEventListener('click', skip);
    return { play, isRunning: () => !!raf };
  })();

  /* =====================================================================
     BOARD INTRO — tiles drop in, tokens, robber, title, dice
     ===================================================================== */
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  function setDie(el, n) {
    if (!el.children.length) for (let i = 0; i < 9; i++) el.appendChild(document.createElement('i'));
    [...el.children].forEach((pip, i) => pip.classList.toggle('on', PIPS[n].includes(i)));
  }
  function hexPoints(size) {
    return Array.from({ length: 6 }, (_, i) => {
      const a = Math.PI / 180 * (60 * i - 30);
      return `${(size * Math.cos(a)).toFixed(1)},${(size * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
  }
  function buildIntroBoard() {
    const S = 58, R3 = Math.sqrt(3);
    const cells = [];
    for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) {
      if (Math.abs(q + r) > 2) continue;
      cells.push({ q, r, x: S * R3 * (q + r / 2), y: S * 1.5 * r });
    }
    cells.forEach(c => { c.ring = Math.max(Math.abs(c.q), Math.abs(c.r), Math.abs(c.q + c.r)); c.ang = Math.atan2(c.y, c.x); });
    cells.sort((a, b) => b.ring - a.ring || a.ang - b.ang);
    const terrains = ['forest', 'forest', 'forest', 'forest', 'pasture', 'pasture', 'pasture', 'pasture', 'fields', 'fields', 'fields', 'fields', 'hills', 'hills', 'hills', 'mountains', 'mountains', 'mountains'].sort(() => Math.random() - 0.5);
    const numbers = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];
    const pipCount = n => 6 - Math.abs(7 - n);
    const FR = S * 5.35;
    const frame = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 3 * i; return `${(FR * Math.cos(a)).toFixed(1)},${(FR * Math.sin(a)).toFixed(1)}`; }).join(' ');
    const frame2 = frame.split(' ').map(pt => pt.split(',').map(v => (v * 1.06).toFixed(1)).join(',')).join(' ');
    let tiles = '', tokens = '', ti = 0, ni = 0;
    cells.forEach((c, i) => {
      const center = c.ring === 0, kind = center ? 'desert' : terrains[ti++], t = TERRAIN[kind];
      tiles += `<g transform="translate(${c.x.toFixed(1)},${c.y.toFixed(1)})"><g class="ib-tile" style="--d:${(0.35 + i * 0.075).toFixed(2)}s">
        <polygon points="${hexPoints(S)}" fill="#ecd9a0"/><polygon points="${hexPoints(S - 5)}" fill="${t.fill}"/><polygon points="${hexPoints(S - 5)}" fill="url(#tileShade)"/>
        <text y="${center ? 14 : -14}" font-size="${center ? 40 : 30}" text-anchor="middle" dominant-baseline="middle">${t.icon}</text></g></g>`;
      if (!center) {
        const n = numbers[ni++], hot = n === 6 || n === 8, pc = pipCount(n);
        const pips = Array.from({ length: pc }, (_, k) => `<circle cx="${(k - (pc - 1) / 2) * 5}" cy="11" r="1.8" fill="${hot ? '#c0261b' : '#2b1709'}"/>`).join('');
        tokens += `<g transform="translate(${c.x.toFixed(1)},${(c.y + 16).toFixed(1)})"><g class="ib-token" style="--d:${(2.0 + ni * 0.045).toFixed(2)}s">
          <circle r="19" fill="#f6e8c4" stroke="#8a5227" stroke-width="2"/>
          <text y="-1" font-family="Cinzel, Georgia, serif" font-weight="900" font-size="${n >= 10 ? 15 : 18}" fill="${hot ? '#c0261b' : '#2b1709'}" text-anchor="middle" dominant-baseline="middle">${n}</text>${pips}</g></g>`;
      }
    });
    const robber = `<g transform="translate(0,-14)"><g class="ib-robber" style="--d:2.95s"><ellipse cx="0" cy="22" rx="16" ry="5" fill="rgba(0,0,0,.35)"/>
      <path d="M-14 20 Q-14 8 -8 2 Q-12 -4 -9 -10 Q-6 -15 0 -15 Q6 -15 9 -10 Q12 -4 8 2 Q14 8 14 20 Z" fill="#3b3f46" stroke="#14161a" stroke-width="2"/>
      <circle cx="0" cy="-20" r="9" fill="#3b3f46" stroke="#14161a" stroke-width="2"/><circle cx="-3" cy="-22" r="2.5" fill="rgba(255,255,255,.25)"/></g></g>`;
    $('#introBoard').innerHTML = `<svg viewBox="-340 -300 680 600" xmlns="http://www.w3.org/2000/svg">
      <defs><radialGradient id="tileShade" cx="35%" cy="25%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></radialGradient>
      <radialGradient id="seaGrad" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="#2d8fd0"/><stop offset="1" stop-color="#11527f"/></radialGradient></defs>
      <g class="ib-frame"><polygon points="${frame2}" fill="#5a3114" stroke="#2b1709" stroke-width="6"/><polygon points="${frame}" fill="url(#seaGrad)" stroke="#ecd9a0" stroke-width="5"/>
      <polygon class="ib-glow" points="${frame}" fill="none" stroke="#f7c843" stroke-width="2" stroke-opacity=".7"/></g>${tiles}${tokens}${robber}</svg>`;
  }

  let introRunning = false, introSkip = null;
  async function playIntro({ fromVoyage = false } = {}) {
    if (introRunning) return;
    introRunning = true;
    const intro = $('#intro');
    intro.className = 'intro' + (fromVoyage ? ' enter-flash' : '');
    $('#introRoll').className = 'intro-roll'; $('#introRoll').textContent = '';
    $('#introLeader').className = 'intro-leader'; $('#introLeader').innerHTML = '';
    let li = 0;
    $('#introH1').innerHTML = 'LORDS OF CATAN'.split(' ').map(word => `<span style="white-space:nowrap;display:inline-block">${
      [...word].map(ch => `<span class="ch" style="--i:${li++};--r:${rand(-25, 25).toFixed(0)}deg">${ch}</span>`).join('')}</span>`).join('<span style="display:inline-block;width:.3em"></span>');
    buildIntroBoard();
    setDie($('#die1'), 1); setDie($('#die2'), 1);
    let skipped = false;
    const done = new Promise(res => { introSkip = () => { skipped = true; res(); }; });
    const step = ms => Promise.race([sleep(ms), done]);
    const run = (async () => {
      await step(3550); if (skipped) return;
      intro.classList.add('phase-title');
      await step(1500); if (skipped) return;
      intro.classList.add('phase-dice');
      const d1 = $('#die1'), d2 = $('#die2');
      d1.classList.add('rolling'); d2.classList.add('rolling'); sound.dice();
      const spin = setInterval(() => { setDie(d1, 1 + (Math.random() * 6 | 0)); setDie(d2, 1 + (Math.random() * 6 | 0)); }, 90);
      await step(1300); clearInterval(spin); if (skipped) return;
      const a = 1 + (Math.random() * 6 | 0), b = 1 + (Math.random() * 6 | 0);
      setDie(d1, a); setDie(d2, b);
      d1.classList.remove('rolling'); d2.classList.remove('rolling'); d1.classList.add('landed'); d2.classList.add('landed');
      sound.thud();
      $('#introRoll').textContent = a + b === 7 ? '7 — The Robber stirs…' : `Rolled ${a + b} — let the games begin!`;
      $('#introRoll').classList.add('show');
      const { leader } = computeStats();
      const lead = $('#introLeader');
      if (leader) { lead.style.setProperty('--pc', leader.color); lead.innerHTML = `The realm bows to <b>${esc(leader.name)}</b>`; }
      else lead.innerHTML = state.history.length ? 'The throne is contested…' : 'The throne awaits its first ruler…';
      await step(600); if (skipped) return;
      lead.classList.add('show');
      await step(1900);
    })();
    await Promise.race([run, done]);
    intro.classList.add('exit');
    revealApp();
    await sleep(1000);
    intro.classList.add('gone');
    introRunning = false; introSkip = null;
  }
  $('#intro').addEventListener('click', () => introSkip && introSkip());

  async function playOpening() {
    const result = await voyage.play();
    if (result === 'skip') { $('#intro').classList.add('gone'); revealApp(); return; }
    await playIntro({ fromVoyage: true });
  }

  /* =====================================================================
     SECRET: the voyage continues → pirates → expansion reveal
     ===================================================================== */
  function shipSvg(color, pirate = false) {
    const sail = pirate ? '#16161c' : color;
    return `<svg viewBox="-34 -50 68 66" aria-hidden="true">
      <path d="M-30 0 H30 L22 13 H-22 Z" fill="${pirate ? '#3a2416' : '#8a5227'}" stroke="#2b1709" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M-26 4 H26" stroke="${pirate ? '#a3261b' : '#f7c843'}" stroke-width="2"/>
      <line x1="0" y1="-46" x2="0" y2="0" stroke="#2b1709" stroke-width="3"/>
      <path d="M-19 -38 Q0 -31 19 -38 L17 -8 Q0 -4 -17 -8 Z" fill="${sail}" stroke="#2b1709" stroke-width="2" stroke-linejoin="round"/>
      ${pirate ? '<circle cx="0" cy="-25" r="6" fill="#ece6d6"/><rect x="-3.5" y="-20" width="7" height="4" fill="#ece6d6"/><circle cx="-2.3" cy="-25.5" r="1.6" fill="#16161c"/><circle cx="2.3" cy="-25.5" r="1.6" fill="#16161c"/><path d="M-9 -12 L9 -18 M9 -12 L-9 -18" stroke="#ece6d6" stroke-width="2.2" stroke-linecap="round"/>' : ''}
      <path d="M0 -46 L13 -42 L0 -38 Z" fill="${pirate ? '#0d0d10' : '#f7c843'}"/>
    </svg>`;
  }
  function buildExpansionBoard() {
    const S = 46, R3 = Math.sqrt(3);
    const land = { '0,0': 'mountains', '1,-1': 'forest', '1,0': 'fields', '0,1': 'pasture', '-1,1': 'hills',
      '0,-2': 'hills', '2,0': 'pasture', '-2,2': 'mountains', '-2,0': 'gold', '2,-2': 'gold', '-1,-1': null };
    const cells = [];
    for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) {
      if (Math.abs(q + r) > 3) continue;
      const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
      const x = S * R3 * (q + r / 2), y = S * 1.5 * r;
      cells.push({ q, r, x, y, ring, ang: Math.atan2(y, x), kind: land[`${q},${r}`] || 'sea' });
    }
    cells.sort((a, b) => a.ring - b.ring || a.ang - b.ang);
    let tiles = '', coins = '';
    cells.forEach((c, i) => {
      const d = (0.25 + i * 0.045).toFixed(2);
      let face;
      if (c.kind === 'sea') {
        face = `<polygon points="${hexPoints(S - 3)}" fill="#1f6fb0"/><polygon points="${hexPoints(S - 3)}" fill="url(#exShade)"/>
          <g class="ex-wave" stroke="rgba(255,255,255,.35)" stroke-width="2" fill="none" stroke-linecap="round"><path d="M-20 -6 q6 -5 12 0 t12 0"/><path d="M-6 12 q6 -5 12 0 t12 0"/></g>`;
      } else if (c.kind === 'gold') {
        face = `<polygon points="${hexPoints(S)}" fill="#ecd9a0"/><polygon points="${hexPoints(S - 5)}" fill="#e2c25a"/><polygon points="${hexPoints(S - 5)}" fill="url(#exShade)"/>
          <path d="M-26 10 Q-8 -2 4 8 T28 -4" stroke="#f7e08a" stroke-width="6" fill="none" stroke-linecap="round"/>`;
        coins += `<g transform="translate(${c.x.toFixed(1)},${(c.y - 4).toFixed(1)})"><g class="ex-coin" style="--d:${(3.7 + coins.length % 3 * 0.15).toFixed(2)}s">
          <ellipse cx="-8" cy="6" rx="9" ry="4" fill="#a86e06"/><ellipse cx="-8" cy="3" rx="9" ry="4" fill="#f7c843" stroke="#8a5a07" stroke-width="1.5"/>
          <ellipse cx="8" cy="4" rx="9" ry="4" fill="#a86e06"/><ellipse cx="8" cy="0" rx="9" ry="4" fill="#f7c843" stroke="#8a5a07" stroke-width="1.5"/>
          <ellipse cx="0" cy="-5" rx="9" ry="4" fill="#ffe58a" stroke="#8a5a07" stroke-width="1.5"/></g></g>`;
      } else {
        const t = TERRAIN[c.kind];
        face = `<polygon points="${hexPoints(S)}" fill="#ecd9a0"/><polygon points="${hexPoints(S - 5)}" fill="${t.fill}"/><polygon points="${hexPoints(S - 5)}" fill="url(#exShade)"/>
          <text y="2" font-size="26" text-anchor="middle" dominant-baseline="middle">${t.icon}</text>`;
      }
      tiles += `<g transform="translate(${c.x.toFixed(1)},${c.y.toFixed(1)})"><g class="ex-tile" style="--d:${d}s">${face}</g></g>`;
    });
    const at = (q, r) => ({ x: S * R3 * (q + r / 2), y: S * 1.5 * r });
    const pir = at(-1, -1);
    const fleetSpots = [[3, -3, 1, -1], [-3, 3, -1, 1], [3, 0, 1, 0], [-3, 0, -1, 0]];
    const fleet = PLAYERS.map((pl, i) => {
      const [q, r, dx, dy] = fleetSpots[i], pt = at(q, r);
      return `<g transform="translate(${pt.x.toFixed(1)},${(pt.y + 6).toFixed(1)}) scale(.8)"><g class="ex-fleet" style="--d:${(2.9 + i * 0.18).toFixed(2)}s;--fx:${dx * 220}px;--fy:${dy * 120}px">${shipSvg(pl.color).replace(/<\/?svg[^>]*>/g, '')}</g></g>`;
    }).join('');
    const FR = S * 7.2;
    const frame = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 3 * i; return `${(FR * Math.cos(a)).toFixed(1)},${(FR * Math.sin(a)).toFixed(1)}`; }).join(' ');
    $('#exBoard').innerHTML = `<svg viewBox="-360 -320 720 640" xmlns="http://www.w3.org/2000/svg">
      <defs><radialGradient id="exShade" cx="35%" cy="25%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity=".25"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></radialGradient></defs>
      <g class="ib-frame"><polygon points="${frame}" fill="#3a2210" stroke="#ecd9a0" stroke-width="5"/></g>
      ${tiles}${coins}${fleet}
      <g transform="translate(${pir.x.toFixed(1)},${(pir.y + 8).toFixed(1)}) scale(1.25)"><g class="ex-pirate" style="--d:2.35s">${shipSvg('#000', true).replace(/<\/?svg[^>]*>/g, '')}</g></g>
    </svg>`;
  }

  let expansionSkip = null;
  async function playExpansion() {
    const ex = $('#expansion');
    ex.className = 'expansion';
    scrollTo(0, 0);
    let li = 0;
    const letters = txt => [...txt].map(ch => ch === ' ' ? '<span style="display:inline-block;width:.3em"></span>' : `<span class="ch" style="--i:${li++};--r:${rand(-25, 25).toFixed(0)}deg">${esc(ch)}</span>`).join('');
    $('#exLine1').innerHTML = letters('PIRATES');
    $('#exLine2').innerHTML = letters('& SEAFARERS');
    $('#exShips').innerHTML = PLAYERS.map(pl => shipSvg(pl.color)).join('');
    buildExpansionBoard();
    let skipped = false;
    const done = new Promise(res => { expansionSkip = () => { skipped = true; res(); }; });
    const step = ms => Promise.race([sleep(ms), done]);
    const run = (async () => {
      await step(2350); if (skipped) return;
      sound.thud();
      await step(1300); if (skipped) return;
      sound.plus();
      await step(1100); if (skipped) return;
      ex.classList.add('phase-title');
      await step(900); if (skipped) return;
      sound.fanfare(); confetti.burst('#2d8fd0', 'treasure');
      await step(7500);
    })();
    await Promise.race([run, done]);
    expansionSkip = null;
    confetti.stop();
    ex.classList.add('exit');
    await sleep(1000);
    ex.classList.add('gone');
  }
  $('#expansion').addEventListener('click', () => expansionSkip && expansionSkip());
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && expansionSkip) expansionSkip(); });

  let secretRunning = false;
  async function playSecret() {
    if (secretRunning || introRunning) return;
    secretRunning = true;
    sound.unlock();
    await voyage.play('pirates');
    await playExpansion();
    revealApp();
    secretRunning = false;
  }
  $('#secretBtn').addEventListener('click', playSecret);

  function revealApp() {
    const app = $('#app');
    app.classList.remove('pre', 'enter');
    void app.offsetWidth;
    app.classList.add('enter');
    setTimeout(() => app.classList.remove('enter'), 2400);
    renderRoad(true);
  }

  /* =====================================================================
     LEADERBOARD
     ===================================================================== */
  let lastShown = {};
  function render({ animateFrom } = {}) {
    const stats = computeStats();
    renderTiles(stats, animateFrom);
    renderRoad(false, stats);
    renderFeats(stats);
    renderHistory();
    $('#soundBtn').innerHTML = icon(state.sound ? 'sound' : 'mute');
  }

  // ---- Honeycomb tiles ----
  function ensureTiles() {
    const hc = $('#honeycomb');
    if (hc.children.length) return;
    PLAYERS.forEach((p, i) => {
      const t = document.createElement('article');
      t.className = 'tile'; t.dataset.id = p.id; t.dataset.slot = i;
      t.style.setProperty('--pc', p.color); t.style.setProperty('--pt', p.text); t.style.setProperty('--slot', i);
      t.innerHTML = `<div class="tile-rays"></div><div class="tile-hex"></div>
        <div class="tile-body"><div class="tile-rank"></div><h3 class="tile-name">${esc(p.name)}</h3>
          <div class="token-row">
            <button class="adj minus" data-adj="-1" data-id="${p.id}" aria-label="Take a win from ${esc(p.name)}">−</button>
            <div class="token"><b class="token-num">0</b><span class="token-unit"></span><span class="token-pips"></span></div>
            <button class="adj plus" data-adj="1" data-id="${p.id}" aria-label="Give ${esc(p.name)} a win">+</button>
          </div>
          <div class="tile-label"></div><div class="tile-stats"></div></div>
        <svg class="tile-crown" viewBox="0 0 64 48" aria-hidden="true"><use href="#i-crown"/></svg>`;
      hc.appendChild(t);
    });
  }
  function renderTiles({ list, leader }, animateFrom) {
    ensureTiles();
    const second = list[1];
    $('#realmTitle').textContent = leader ? `${leader.name} rules the realm` : state.history.length ? 'The throne is contested' : 'The throne awaits';
    list.forEach((s, i) => {
      const t = $(`.tile[data-id="${s.id}"]`);
      const isLeader = leader && leader.id === s.id;
      t.dataset.slot = i; t.style.setProperty('--slot', i);
      t.classList.toggle('leader', !!isLeader);
      const title = isLeader ? RANK_TITLES[0] : s.primary === 0 ? 'Aspiring Settler' : s.rank === 1 ? 'Co-Ruler' : RANK_TITLES[Math.min(s.rank - 1, 3)];
      $('.tile-rank', t).textContent = `${ORDINALS[s.rank - 1]} place`;
      $('.token-pips', t).innerHTML = '<i></i>'.repeat(6 - s.rank);
      const big = s.wins;
      $('.token-unit', t).textContent = s.wins === 1 ? 'win' : 'wins';
      $('.tile-label', t).textContent = title;
      let lead = '';
      if (isLeader && second) { const m = s.primary - second.primary; lead = m > 0 ? `leads by ${m} · ` : 'wins tiebreak · '; }
      $('.tile-stats', t).textContent = lead + `${s.games} game${s.games === 1 ? '' : 's'} · ${s.sheep} sheep`;
      const el = $('.token-num', t);
      const from = animateFrom && animateFrom[s.id] !== undefined ? animateFrom[s.id] : lastShown[s.id];
      if (from !== undefined && from !== big) {
        el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
        const t0 = performance.now(), dur = 700;
        const tick = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (big - from) * e); if (k < 1) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      } else el.textContent = big;
      lastShown[s.id] = big;
    });
  }

  // ---- Road to Victory ----
  const ROAD = (() => {
    const L = 30, R3 = Math.sqrt(3);
    const dirs = []; for (let i = 0; i < 4; i++) dirs.push(-30, 30, -30, -90);
    const start = { x: 52, y: 232 };
    const pts = [start];
    dirs.forEach(a => { const q = pts[pts.length - 1], r = a * Math.PI / 180; pts.push({ x: q.x + Math.cos(r) * L, y: q.y + Math.sin(r) * L }); });
    const lens = [0]; for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + L);
    const total = lens[lens.length - 1];
    const at = f => {
      const d = clamp(f, 0, 1) * total, i = Math.min(pts.length - 2, Math.floor(d / L)), k = (d - i * L) / L;
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k };
    };
    // hex grid aligned with the road: start is the bottom vertex of the hex centered at (start.x, start.y - L)
    const c0 = { x: start.x, y: start.y - L };
    const distToRoad = (x, y) => Math.min(...pts.map(q => Math.hypot(q.x - x, q.y - y)));
    const rng = mulberry(42);
    const kinds = ['forest', 'pasture', 'fields', 'hills', 'mountains', 'forest', 'pasture', 'fields'];
    let hexes = '';
    for (let r = -8; r <= 4; r++) for (let q = -6; q <= 12; q++) {
      const cx = c0.x + R3 * L * (q + r / 2), cy = c0.y + 1.5 * L * r;
      if (cx < -L || cx > 420 + L || cy < -L || cy > 280 + L) continue;
      const dd = distToRoad(cx, cy);
      if (dd > 78) continue;
      const kind = dd > 62 ? null : kinds[Math.floor(rng() * kinds.length)];
      const poly = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 180 * (60 * i - 30); return `${(cx + L * Math.cos(a)).toFixed(1)},${(cy + L * Math.sin(a)).toFixed(1)}`; }).join(' ');
      hexes += kind
        ? `<polygon points="${poly}" fill="${TERRAIN[kind].fill}" stroke="#ecd9a0" stroke-width="3" opacity=".92"/>`
        : `<polygon points="${poly}" fill="#ecd9a0" stroke="#ecd9a0" stroke-width="3" opacity=".9"/>`;
    }
    let road = '';
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, g = 4;
      road += `<line x1="${(a.x + ux * g).toFixed(1)}" y1="${(a.y + uy * g).toFixed(1)}" x2="${(b.x - ux * g).toFixed(1)}" y2="${(b.y - uy * g).toFixed(1)}" stroke="#341a08" stroke-width="9" stroke-linecap="round"/>
        <line x1="${(a.x + ux * g).toFixed(1)}" y1="${(a.y + uy * g).toFixed(1)}" x2="${(b.x - ux * g).toFixed(1)}" y2="${(b.y - uy * g).toFixed(1)}" stroke="#a8662f" stroke-width="5" stroke-linecap="round"/>`;
    }
    const end = pts[pts.length - 1];
    let waves = '';
    for (let i = 0; i < 14; i++) { const x = (i * 71) % 400 + 10, y = (i * 47) % 260 + 14; waves += `<path d="M${x} ${y} q6 -4 12 0 t12 0" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="1.5" stroke-linecap="round"/>`; }
    const svg = `<svg viewBox="0 0 420 280" role="img" aria-label="Each player's settlement travels the road toward the victory city">
      <defs><radialGradient id="roadSea" cx="50%" cy="40%" r="75%"><stop offset="0" stop-color="#2d8fd0"/><stop offset="1" stop-color="#0a3456"/></radialGradient></defs>
      <rect width="420" height="280" fill="url(#roadSea)"/>${waves}${hexes}${road}
      <g transform="translate(${start.x},${start.y})"><circle r="8" fill="#f6e8c4" stroke="#341a08" stroke-width="2"/><text y="22" class="marker-label">START</text></g>
      <g transform="translate(${end.x},${end.y})">
        <path d="M-16 4 V-12 H-11 V-7 H-5 V-12 H5 V-7 H11 V-12 H16 V4 Z" fill="#f7c843" stroke="#341a08" stroke-width="2"/>
        <rect x="-4" y="-4" width="8" height="8" fill="#341a08"/>
        <line x1="0" y1="-12" x2="0" y2="-30" stroke="#341a08" stroke-width="2"/><path d="M0 -30 L14 -26 L0 -21 Z" fill="#c0261b"/>
        <text y="-36" class="marker-label" id="roadFinish">VICTORY</text></g>
      <g id="roadMarkers"></g></svg>`;
    return { svg, at };
  })();
  const roadPos = {}; // id -> current fraction
  let roadAnim = null;
  function renderRoad(fromZero = false, stats = computeStats()) {
    const host = $('#road');
    if (!host.firstChild) {
      host.innerHTML = ROAD.svg;
      $('#roadMarkers').innerHTML = PLAYERS.map(p => `<g class="marker" data-id="${p.id}">
        <path d="M-11 8 V-3 L0 -13 L11 -3 V8 Z" fill="${p.color}" stroke="#2b1709" stroke-width="2" stroke-linejoin="round"/>
        <text y="5" text-anchor="middle" font-family="Cinzel, serif" font-weight="900" font-size="8" fill="${p.text}">${esc(p.short)}</text></g>`).join('');
    }
    const { list } = stats;
    const max = Math.max(0, ...list.map(s => s.primary));
    const unit = 'wins';
    const finish = Math.max(5, Math.ceil((max * 1.2) / 5) * 5);
    $('#roadFinish').textContent = `${finish} ${unit}`;
    $('#roadNote').textContent = `First to ${finish} ${unit} reaches the city`;
    $('#roadLegend').innerHTML = list.map((s, i) => {
      const gap = list[0].primary - s.primary;
      return `<li style="--pc:${s.color}"><i></i>${esc(s.name)}<span>${s.primary} ${unit}${i && gap ? ` · −${gap}` : i === 0 && s.primary ? ' · leads' : ''}</span></li>`;
    }).join('');
    const targets = {};
    list.forEach(s => { targets[s.id] = s.primary / finish; if (fromZero || roadPos[s.id] === undefined) roadPos[s.id] = fromZero ? 0 : targets[s.id]; });
    cancelAnimationFrame(roadAnim);
    const startPos = { ...roadPos }, t0 = performance.now(), dur = fromZero ? 1800 : 1000, delay = fromZero ? 900 : 0;
    const tick = now => {
      const k = clamp((now - t0 - delay) / dur, 0, 1), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      // group markers sharing a spot so they don't overlap
      const placed = [];
      list.forEach(s => {
        roadPos[s.id] = startPos[s.id] + (targets[s.id] - startPos[s.id]) * e;
        const pt = ROAD.at(roadPos[s.id]);
        const stack = placed.filter(q => Math.hypot(q.x - pt.x, q.y - pt.y) < 16).length;
        placed.push(pt);
        const g = $(`.marker[data-id="${s.id}"]`);
        g.setAttribute('transform', `translate(${(pt.x + stack * 16).toFixed(1)},${(pt.y - 6 - stack * 5).toFixed(1)})`);
      });
      if (k < 1) roadAnim = requestAnimationFrame(tick);
    };
    roadAnim = requestAnimationFrame(tick);
  }

  // ---- Hall of Records ----
  function renderFeats({ list }) {
    const games = state.history.filter(h => h.type === 'game');
    let streak = null;
    for (let i = games.length - 1; i >= 0; i--) {
      if (!streak) streak = { id: games[i].winner, n: 1 };
      else if (games[i].winner === streak.id) streak.n++;
      else break;
    }
    const most = key => {
      const top = Math.max(0, ...list.map(s => s[key]));
      if (!top) return null;
      const who = list.filter(s => s[key] === top);
      return { names: who.map(s => s.name).join(' & '), n: top };
    };
    const name = id => esc((PLAYER_BY_ID[id] || { name: '—' }).name);
    const roads = most('roads'), armies = most('armies'), flock = most('sheep');
    const feats = [
      ['sheep', 'Top shepherd', flock ? `<b>${esc(flock.names)}</b> · ${flock.n} sheep named` : 'No sheep yet'],
      ['flame', 'Win streak', streak ? `<b>${name(streak.id)}</b> · ${streak.n} in a row` : 'No games yet'],
      ['road', 'Road builder', roads ? `<b>${esc(roads.names)}</b> · ${roads.n}× longest road` : 'Unclaimed'],
      ['sword', 'Warlord', armies ? `<b>${esc(armies.names)}</b> · ${armies.n}× largest army` : 'Unclaimed'],
    ];
    $('#feats').innerHTML = feats.map(([ic, label, value]) => `<div class="feat"><div class="feat-ico">${icon(ic, '')}</div>
      <div class="feat-label">${label}</div><div class="feat-value">${value}</div></div>`).join('');
  }

  // ---- Ship's log ----
  let showAllHistory = false;
  function renderHistory() {
    const items = state.history.filter(h => h.type === 'game' || isWinAdjust(h)).reverse();
    const games = state.history.filter(h => h.type === 'game').length;
    $('#historyCount').textContent = `${games} game${games === 1 ? '' : 's'} recorded`;
    const list = $('#historyList');
    if (!items.length) {
      list.innerHTML = `<div class="empty">No voyages logged yet. Press <b>Log a Game</b> after your next match.</div>`;
      $('#historyMore').hidden = true; return;
    }
    const shown = showAllHistory ? items : items.slice(0, 10);
    list.innerHTML = shown.map(h => {
      const date = new Date(h.date + (String(h.date).length === 10 ? 'T12:00:00' : ''));
      const dateTxt = isNaN(date) ? '' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      if (h.type === 'adjust') {
        const p = PLAYER_BY_ID[h.player] || { name: '?', color: '#888' };
        return `<div class="h-item adjust-item"><div class="h-date">${dateTxt}</div>
          <div class="h-main"><i class="h-dot" style="--pc:${p.color}"></i><span><b>${esc(p.name)}</b> ${h.delta > 0 ? '+' : '−'}${Math.abs(h.delta)} win${Math.abs(h.delta) === 1 ? '' : 's'} (added by hand)</span></div>
          <button class="btn-quiet" data-del="${h.id}">Undo</button></div>`;
      }
      const w = PLAYER_BY_ID[h.winner];
      const vps = gamePlayers(h).filter(id => id !== h.winner).map(id => {
        const p = PLAYER_BY_ID[id]; if (!p) return '';
        return `<span class="h-vp" style="--pc:${p.color}"><i></i>${esc(p.name)}</span>`;
      }).join('');
      const awards = [
        h.longestRoad && PLAYER_BY_ID[h.longestRoad] ? `Longest road: ${esc(PLAYER_BY_ID[h.longestRoad].name)}` : '',
        h.largestArmy && PLAYER_BY_ID[h.largestArmy] ? `Largest army: ${esc(PLAYER_BY_ID[h.largestArmy].name)}` : '',
      ].filter(Boolean).join(' · ');
      return `<div class="h-item"><div class="h-date">${dateTxt}</div>
        <div class="h-main"><span class="h-winner"><svg viewBox="0 0 64 48" aria-hidden="true"><use href="#i-crown"/></svg>${w ? esc(w.name) : '—'}</span>${vps}${awards ? `<span class="h-award">${awards}</span>` : ''}</div>
        <button class="btn-quiet" data-del="${h.id}">Delete</button></div>`;
    }).join('');
    const more = $('#historyMore');
    more.hidden = items.length <= 10;
    more.textContent = showAllHistory ? 'Show less' : `Show all ${items.length}`;
  }

  /* ---------------- Mutations ---------------- */
  function commit(mutate, opts = {}) {
    const before = computeStats();
    const animateFrom = {};
    before.list.forEach(s => (animateFrom[s.id] = s.wins));
    const beforeHist = JSON.parse(JSON.stringify(state.history));
    mutate();
    sync.diff(beforeHist, state.history);
    const after = computeStats();
    let celebrate = null;
    if (after.leader && after.leader.id !== state.lastLeaderId) {
      if (!opts.silent) celebrate = after.leader;
      state.lastLeaderId = after.leader.id;
    }
    save();
    render({ animateFrom });
    if (celebrate) setTimeout(() => celebrateLeader(celebrate), 900);
  }

  function floatPoints(tile, delta) {
    const f = document.createElement('div');
    f.className = 'float-pts';
    f.textContent = (delta > 0 ? '+' : '−') + Math.abs(delta) + (Math.abs(delta) === 1 ? ' win' : ' wins');
    f.style.color = delta > 0 ? 'var(--success)' : 'var(--danger)';
    tile.appendChild(f); setTimeout(() => f.remove(), 1000);
  }

  $('#honeycomb').addEventListener('click', e => {
    const btn = e.target.closest('[data-adj]'); if (!btn) return;
    const delta = +btn.dataset.adj, id = btn.dataset.id;
    delta > 0 ? sound.plus() : sound.minus();
    const last = state.history[state.history.length - 1];
    commit(() => {
      if (last && isWinAdjust(last) && last.player === id && Date.now() - last.ts < 60000 && Math.sign(last.delta) === Math.sign(delta)) {
        last.delta += delta; last.ts = Date.now();
      } else {
        state.history.push({ id: uid(), type: 'adjust', kind: 'win', player: id, delta, date: new Date().toISOString(), ts: Date.now() });
      }
    });
    floatPoints(btn.closest('.tile'), delta);
  });

  $('#historyList').addEventListener('click', e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    const h = state.history.find(x => x.id === b.dataset.del); if (!h) return;
    const msg = h.type === 'game' ? 'Delete this game from the log? The win from it will be removed.' : 'Undo this win change?';
    if (!confirm(msg)) return;
    commit(() => { state.history = state.history.filter(x => x.id !== h.id); });
    toast(h.type === 'game' ? 'Game removed' : 'Change undone');
  });
  $('#historyMore').addEventListener('click', () => { showAllHistory = !showAllHistory; renderHistory(); });

  $('#soundBtn').addEventListener('click', () => { state.sound = !state.sound; save(); render(); if (state.sound) sound.click(); });

  /* ---------------- Menu ---------------- */
  const menu = $('#menu');
  $('#menuBtn').addEventListener('click', e => { e.stopPropagation(); menu.classList.toggle('open'); });
  document.addEventListener('click', e => { if (!e.target.closest('.menu-wrap')) menu.classList.remove('open'); });
  menu.addEventListener('click', e => {
    const b = e.target.closest('[data-menu]'); if (!b) return;
    menu.classList.remove('open');
    const act = b.dataset.menu;
    if (act === 'voyage') playOpening();
    if (act === 'intro') playIntro();
    if (act === 'celebrate') { const { leader } = computeStats(); leader ? celebrateLeader(leader) : toast('No single leader right now!'); }
    if (act === 'share') {
      if (!sync.enabled) { toast('Live sync isn\'t set up — see README'); return; }
      const link = sync.shareLink();
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast('Family link copied')).catch(() => prompt('Copy this link:', link));
    }
    if (act === 'export') {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `catan-leaderboard-${new Date().toISOString().slice(0, 10)}.json`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('Backup downloaded');
    }
    if (act === 'import') $('#importFile').click();
    if (act === 'reset') {
      if (!confirm('Erase ALL games and wins? Your named sheep stay in their field. This cannot be undone (download a backup first if unsure).')) return;
      sync.replaceAll(state.history, []);
      state = { ...defaultState(), sound: state.sound, sheep: state.sheep }; lastShown = {}; save(); render(); toast('The island has been reset');
    }
  });
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.history)) throw new Error('bad');
      if (!confirm('Replace the current leaderboard with this backup?')) return;
      const oldHist = state.history;
      state = { ...defaultState(), ...data, sheep: Array.isArray(data.sheep) ? data.sheep : state.sheep, history: histSort(data.history.filter(h => h && h.id && h.type)) }; lastShown = {};
      sync.replaceAll(oldHist, state.history);
      const { leader } = computeStats(); state.lastLeaderId = leader ? leader.id : null;
      save(); render(); toast('Backup restored');
    } catch (err) { toast('That file is not a valid backup'); }
  });

  /* ---------------- Log game modal ---------------- */
  const modal = $('#gameModal');
  let draft = null;
  function openGameModal() {
    sound.click();
    draft = { played: {}, winner: null, longestRoad: null, largestArmy: null };
    PLAYERS.forEach(p => { draft.played[p.id] = true; });
    $('#gameDate').value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    $('#gameErr').textContent = '';
    renderDraft();
    modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false');
  }
  function closeGameModal() { modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true'); }
  function renderDraft() {
    ['winner', 'longestRoad', 'largestArmy'].forEach(k => { if (draft[k] && !draft.played[draft[k]]) draft[k] = null; });
    $('#gameRows').innerHTML = PLAYERS.map(p => `
      <div class="g-row ${draft.played[p.id] ? '' : 'off'} ${draft.winner === p.id ? 'top' : ''}" style="--pc:${p.color}">
        <input type="checkbox" class="g-check" data-play="${p.id}" ${draft.played[p.id] ? 'checked' : ''} aria-label="${esc(p.name)} played" />
        <div class="g-name"><i></i>${esc(p.name)} ${draft.winner === p.id ? '<svg viewBox="0 0 64 48" aria-label="winner"><use href="#i-crown"/></svg>' : ''}</div>
        <span class="g-state">${draft.played[p.id] ? 'Played' : 'Sat out'}</span>
      </div>`).join('');
    const pills = (key, allowNone) => (allowNone ? `<button class="pill ${draft[key] === null ? 'on' : ''}" data-pill="${key}" data-id="">None</button>` : '') +
      PLAYERS.filter(p => draft.played[p.id]).map(p => `<button class="pill ${draft[key] === p.id ? 'on' : ''}" data-pill="${key}" data-id="${p.id}" style="--pc:${p.color};--pt:${p.text}">${esc(p.name)}</button>`).join('');
    $('#winnerPills').innerHTML = pills('winner', false);
    $('#roadPills').innerHTML = pills('longestRoad', true);
    $('#armyPills').innerHTML = pills('largestArmy', true);
  }
  modal.addEventListener('click', e => {
    if (e.target === modal || e.target.closest('[data-close]')) return closeGameModal();
    const pill = e.target.closest('[data-pill]');
    if (pill) {
      const key = pill.dataset.pill, id = pill.dataset.id || null;
      if (key === 'winner') draft.winner = id; else draft[key] = draft[key] === id ? null : id;
      sound.click(); renderDraft();
    }
  });
  modal.addEventListener('change', e => { const cb = e.target.closest('[data-play]'); if (!cb) return; draft.played[cb.dataset.play] = cb.checked; renderDraft(); });
  $('#saveGame').addEventListener('click', () => {
    const ids = PLAYERS.filter(p => draft.played[p.id]).map(p => p.id);
    const err = $('#gameErr');
    if (ids.length < 2) { err.textContent = 'At least two players need to have played.'; return; }
    if (!draft.winner) { err.textContent = 'Tap who won the game.'; return; }
    const entry = { id: uid(), type: 'game', date: $('#gameDate').value || new Date().toISOString().slice(0, 10), ts: Date.now(),
      players: ids, winner: draft.winner, longestRoad: draft.longestRoad, largestArmy: draft.largestArmy };
    closeGameModal();
    sound.dice();
    commit(() => { state.history.push(entry); histSort(state.history); });
    toast(`Game sealed — ${PLAYER_BY_ID[entry.winner].name} wins!`, { label: 'Name a sheep', fn: () => { hideLeader(); openSheepModal(entry.winner); } });
  });
  $('#logGameBtn').addEventListener('click', openGameModal);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if ($('#sheepModal').classList.contains('open')) return closeSheepModal();
    if ($('#sheepCard').classList.contains('show')) return hideSheepCard();
    if ($('#fields').classList.contains('open')) return closeFields();
    closeGameModal(); hideLeader();
  });

  /* ---------------- Leader celebration ---------------- */
  let leaderTimer = null;
  function celebrateLeader(p) {
    const ov = $('#leaderOverlay');
    const s = computeStats().byId[p.id];
    ov.classList.remove('show', 'hide');
    ov.style.setProperty('--pc', p.color);
    $('#loName').innerHTML = [...p.name.toUpperCase()].map((ch, i) => `<span style="--i:${i};--r:${rand(-50, 50).toFixed(0)}deg">${esc(ch)}</span>`).join('');
    $('#loSub').innerHTML = `has seized the lead with <b>${s.wins}</b> win${s.wins === 1 ? '' : 's'}!`;
    void ov.offsetWidth;
    ov.classList.add('show'); ov.setAttribute('aria-hidden', 'false');
    sound.fanfare();
    setTimeout(() => { document.body.classList.add('shake'); sound.thud(); }, 850);
    setTimeout(() => document.body.classList.remove('shake'), 1500);
    confetti.burst(p.color);
    clearTimeout(leaderTimer);
    leaderTimer = setTimeout(hideLeader, 7000);
  }
  function hideLeader() {
    const ov = $('#leaderOverlay');
    if (!ov.classList.contains('show') || ov.classList.contains('hide')) return;
    clearTimeout(leaderTimer);
    ov.classList.add('hide');
    confetti.stop();
    setTimeout(() => { ov.classList.remove('show', 'hide'); ov.setAttribute('aria-hidden', 'true'); }, 600);
  }
  $('#leaderOverlay').addEventListener('click', hideLeader);

  const confetti = (() => {
    const cv = $('#confetti'), ctx = cv.getContext('2d');
    let parts = [], raf = null, spawnUntil = 0, color = '#f7c843', treasure = false, tick = 0;
    const MAX = 110, sprites = {};
    const sprite = e => {
      if (sprites[e]) return sprites[e];
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d'); x.font = '48px serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(e, 32, 36);
      return (sprites[e] = c);
    };
    const resize = () => { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; };
    addEventListener('resize', resize); resize();
    function spawn(n, burst) {
      const W = innerWidth, H = innerHeight;
      n = Math.min(n, MAX - parts.length);
      for (let i = 0; i < n; i++) {
        const kind = Math.random();
        parts.push({ x: burst ? W / 2 : rand(0, W), y: burst ? H / 2 : -40,
          vx: burst ? rand(-14, 14) : rand(-1.5, 1.5), vy: burst ? rand(-18, -4) : rand(2, 5),
          r: rand(0, Math.PI * 2), vr: rand(-0.2, 0.2), size: rand(16, 34),
          type: treasure ? (kind < 0.65 ? 'coin' : 'hex') : kind < 0.45 ? 'emoji' : kind < 0.8 ? 'hex' : 'coin',
          emoji: RESOURCES[(Math.random() * RESOURCES.length) | 0], col: [color, '#f7c843', '#ffffff', color][(Math.random() * 4) | 0] });
      }
    }
    function hex(x, y, s) { ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = Math.PI / 3 * i + Math.PI / 6; ctx.lineTo(x + s * Math.cos(a), y + s * Math.sin(a)); } ctx.closePath(); }
    function frame() {
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      if (performance.now() < spawnUntil && ++tick % 4 === 0) spawn(1, false);
      parts.forEach(p => {
        p.vy += 0.32; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        if (p.type === 'emoji') ctx.drawImage(sprite(p.emoji), -p.size / 2, -p.size / 2, p.size, p.size);
        else if (p.type === 'hex') { hex(0, 0, p.size / 2.4); ctx.fillStyle = p.col; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke(); }
        else { ctx.scale(Math.cos(p.r * 3), 1); ctx.beginPath(); ctx.arc(0, 0, p.size / 3, 0, Math.PI * 2); ctx.fillStyle = '#f7c843'; ctx.fill(); ctx.strokeStyle = '#a86e06'; ctx.lineWidth = 2; ctx.stroke(); }
        ctx.restore();
      });
      parts = parts.filter(p => p.y < innerHeight + 60);
      if (parts.length || performance.now() < spawnUntil) raf = requestAnimationFrame(frame);
      else { raf = null; ctx.clearRect(0, 0, innerWidth, innerHeight); }
    }
    return {
      burst(c, mode) { color = c; treasure = mode === 'treasure'; spawnUntil = performance.now() + 2500; setTimeout(() => spawn(45, true), 850); if (!raf) raf = requestAnimationFrame(frame); },
      stop() { spawnUntil = 0; },
    };
  })();

  let toastT = null;
  function toast(msg, action) {
    const t = $('#toast'); t.textContent = msg;
    if (action) {
      const b = document.createElement('button'); b.textContent = action.label;
      b.addEventListener('click', () => { t.classList.remove('show'); action.fn(); });
      t.appendChild(b);
    }
    t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), action ? 9000 : 2400);
  }

  /* =====================================================================
     SHEEP FIELDS — every win names a sheep, and they all roam here
     ===================================================================== */
  const sheepSvg = () => `<svg class="sh-art" viewBox="-2 -2 108 82" aria-hidden="true"><g class="sh-flip">
      <g fill="#3b2f2a"><rect class="sh-leg a" x="26" y="52" width="7" height="22" rx="3"/><rect class="sh-leg b" x="38" y="54" width="7" height="20" rx="3"/>
        <rect class="sh-leg b" x="60" y="54" width="7" height="20" rx="3"/><rect class="sh-leg a" x="71" y="52" width="7" height="22" rx="3"/></g>
      <g class="sh-wool" fill="#fbf8ef" stroke="#d6ccb6" stroke-width="2">
        <circle cx="24" cy="46" r="13"/><circle cx="32" cy="32" r="16"/><circle cx="50" cy="26" r="18"/><circle cx="67" cy="30" r="16"/>
        <circle cx="76" cy="44" r="13"/><circle cx="36" cy="52" r="14"/><circle cx="56" cy="52" r="15"/><circle cx="50" cy="40" r="18" stroke="none"/>
        <path d="M74 30 Q84 38 80 54" fill="none" stroke="var(--oc)" stroke-width="6" stroke-linecap="round"/>
        <circle cx="80" cy="56" r="4.5" fill="#f7c843" stroke="#8a5a07" stroke-width="1.5"/>
      </g>
      <g class="sh-head">
        <ellipse cx="80" cy="25" rx="8" ry="3.6" fill="#2a201c" transform="rotate(-24 80 25)"/>
        <ellipse cx="89" cy="34" rx="11" ry="13" fill="#3b2f2a"/>
        <ellipse class="sh-jaw" cx="92" cy="45" rx="6" ry="3" fill="#2a201c"/>
        <circle cx="86" cy="23" r="7" fill="#fbf8ef" stroke="#d6ccb6" stroke-width="2"/>
        <circle cx="93" cy="32" r="2.6" fill="#fff"/><circle cx="93.8" cy="32.4" r="1.3" fill="#111"/>
      </g></g></svg>`;

  const fields = $('#fields'), pasture = $('#pasture');
  const flock = new Map(); // sheep id -> { el, x, y, tx, ty, v, mode, until }
  let fieldsRaf = null, fieldsLast = 0, flockFilter = null, pickedSheep = null;
  $('#fencePosts').innerHTML = Array.from({ length: 21 }, (_, i) => `<rect x="${i * 60 - 7}" y="4" width="14" height="54" rx="3"/>`).join('');

  const sheepList = () => (state.sheep || []).slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const fmtDate = d => { const x = new Date(String(d).length === 10 ? d + 'T12:00:00' : d); return isNaN(x) ? '' : x.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); };

  function placeSheep(f) {
    const W = pasture.clientWidth, H = pasture.clientHeight;
    const sc = 0.55 + 0.6 * f.y;
    f.el.style.transform = `translate(${(f.x * W).toFixed(1)}px, ${(f.y * H).toFixed(1)}px) translate(-50%, -100%) scale(${sc.toFixed(3)})`;
    f.el.style.zIndex = Math.round(f.y * 1000);
  }
  function pickTarget(f) {
    f.tx = clamp(f.x + rand(-0.35, 0.35), 0.06, 0.94);
    f.ty = clamp(f.y + rand(-0.3, 0.3), 0.14, 0.98);
    f.mode = 'walk'; f.el.classList.add('walking'); f.el.classList.remove('grazing');
    f.el.classList.toggle('left', f.tx < f.x);
  }
  function rest(f, now) {
    f.mode = Math.random() < 0.7 ? 'graze' : 'idle'; f.until = now + rand(2000, 7000);
    f.el.classList.remove('walking'); f.el.classList.toggle('grazing', f.mode === 'graze');
  }
  function addSheepEl(sh, arriving = false) {
    const p = PLAYER_BY_ID[sh.owner] || PLAYERS[0];
    const el = document.createElement('button');
    el.className = 'sheep' + (arriving ? ' arrive' : '');
    el.dataset.id = sh.id;
    el.style.setProperty('--oc', p.color); el.style.setProperty('--ot', p.text);
    el.setAttribute('aria-label', `${sh.name}, named by ${p.name}`);
    el.innerHTML = `<span class="sh-tag">${esc(sh.name)}</span>${sheepSvg()}`;
    pasture.appendChild(el);
    const f = { el, x: rand(0.08, 0.92), y: rand(0.18, 0.95), v: rand(0.045, 0.08), mode: 'idle', until: 0 };
    if (arriving) { f.x = rand(0.3, 0.7); f.y = rand(0.45, 0.75); }
    flock.set(sh.id, f);
    placeSheep(f);
    if (arriving) { rest(f, performance.now() + 1200); setTimeout(() => el.classList.remove('arrive'), 1200); }
    else if (Math.random() < 0.5) pickTarget(f); else rest(f, performance.now() - rand(0, 4000));
    return f;
  }
  function renderFlock() {
    const list = sheepList();
    const ids = new Set(list.map(s => s.id));
    flock.forEach((f, id) => { if (!ids.has(id)) { f.el.remove(); flock.delete(id); } });
    list.forEach(sh => { if (!flock.has(sh.id)) addSheepEl(sh); });
    fields.classList.toggle('has-sheep', list.length > 0);
    $('#fieldsCount').textContent = list.length ? `${list.length} sheep roam the pasture` : 'No sheep named yet';
    const counts = {}; list.forEach(s => (counts[s.owner] = (counts[s.owner] || 0) + 1));
    $('#flockFilter').innerHTML = `<button class="pill ${flockFilter ? '' : 'on'}" data-flock="">All ${list.length}</button>` +
      PLAYERS.map(p => `<button class="pill ${flockFilter === p.id ? 'on' : ''}" data-flock="${p.id}" style="--pc:${p.color};--pt:${p.text}"><i></i>${esc(p.name)} ${counts[p.id] || 0}</button>`).join('');
    $('#flockFilter').hidden = !list.length;
    flock.forEach((f, id) => { const sh = list.find(s => s.id === id); f.el.classList.toggle('dim', !!flockFilter && sh.owner !== flockFilter); });
  }
  function fieldsFrame(now) {
    const dt = Math.min(0.05, (now - fieldsLast) / 1000 || 0); fieldsLast = now;
    flock.forEach(f => {
      if (f.mode === 'walk') {
        const dx = f.tx - f.x, dy = (f.ty - f.y) * 1.6, d = Math.hypot(dx, dy);
        if (d < 0.01) rest(f, now);
        else { const step = Math.min(d, f.v * dt * (0.6 + 0.6 * f.y)); f.x += dx / d * step; f.y += dy / d * step / 1.6; placeSheep(f); }
      } else if (now > f.until && f !== pickedSheep) pickTarget(f);
    });
    fieldsRaf = requestAnimationFrame(fieldsFrame);
  }
  function openFields() {
    if (fields.classList.contains('open')) return;
    sound.click();
    fields.classList.remove('closing'); fields.classList.add('open'); fields.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    renderFlock();
    flock.forEach(placeSheep);
    fieldsLast = performance.now();
    if (!fieldsRaf && !reducedMotion) fieldsRaf = requestAnimationFrame(fieldsFrame);
  }
  function closeFields() {
    if (!fields.classList.contains('open')) return;
    hideSheepCard();
    fields.classList.add('closing');
    setTimeout(() => {
      fields.classList.remove('open', 'closing'); fields.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
      cancelAnimationFrame(fieldsRaf); fieldsRaf = null;
    }, 430);
  }
  function baa(f) {
    sound.baa();
    f.el.classList.remove('baa'); void f.el.offsetWidth; f.el.classList.add('baa');
    const b = document.createElement('span'); b.className = 'sheep-bubble'; b.textContent = 'Baa!';
    f.el.appendChild(b); setTimeout(() => b.remove(), 1200);
  }
  function showSheepCard(id) {
    const sh = (state.sheep || []).find(s => s.id === id), f = flock.get(id); if (!sh || !f) return;
    const p = PLAYER_BY_ID[sh.owner] || PLAYERS[0];
    if (pickedSheep) pickedSheep.el.classList.remove('picked');
    pickedSheep = f; f.el.classList.add('picked');
    rest(f, performance.now()); f.mode = 'idle'; f.el.classList.remove('grazing');
    baa(f);
    const card = $('#sheepCard');
    card.innerHTML = `<div class="f-kicker">A sheep of the realm</div><div class="sc-name">${esc(sh.name)}</div>
      <div class="sc-meta">Named by <b style="--pc:${p.color}"><i></i>${esc(p.name)}</b>${sh.date ? ` · ${fmtDate(sh.date)}` : ''}</div>
      <div class="sc-actions"><button class="btn-quiet" data-unsheep="${sh.id}">Remove</button><button class="btn" data-sheepclose>Close</button></div>`;
    card.classList.add('show');
  }
  function hideSheepCard() {
    $('#sheepCard').classList.remove('show');
    if (pickedSheep) { pickedSheep.el.classList.remove('picked'); pickedSheep.until = performance.now() + 800; pickedSheep = null; }
  }

  $('#sheepBtn').addEventListener('click', openFields);
  $('#fieldsBack').addEventListener('click', closeFields);
  $('#addSheepBtn').addEventListener('click', () => openSheepModal());
  pasture.addEventListener('click', e => {
    const el = e.target.closest('.sheep');
    if (el) showSheepCard(el.dataset.id); else hideSheepCard();
  });
  $('#flockFilter').addEventListener('click', e => {
    const b = e.target.closest('[data-flock]'); if (!b) return;
    sound.click(); flockFilter = b.dataset.flock || null; renderFlock();
  });
  $('#sheepCard').addEventListener('click', e => {
    if (e.target.closest('[data-sheepclose]')) return hideSheepCard();
    const rm = e.target.closest('[data-unsheep]'); if (!rm) return;
    const sh = state.sheep.find(s => s.id === rm.dataset.unsheep); if (!sh) return;
    if (!confirm(`Remove ${sh.name} from the flock?`)) return;
    hideSheepCard();
    state.sheep = state.sheep.filter(s => s.id !== sh.id); save(); renderFlock(); render();
    toast(`${sh.name} wandered off`);
  });

  // ---- Name-a-sheep form ----
  const sheepModal = $('#sheepModal');
  let sheepOwner = null;
  function renderSheepOwners() {
    $('#sheepOwnerPills').innerHTML = PLAYERS.map(p => `<button class="pill ${sheepOwner === p.id ? 'on' : ''}" data-owner="${p.id}" style="--pc:${p.color};--pt:${p.text}">${esc(p.name)}</button>`).join('');
  }
  function openSheepModal(owner) {
    sound.click();
    const lastGame = [...state.history].reverse().find(h => h.type === 'game');
    sheepOwner = owner || (lastGame && lastGame.winner) || null;
    $('#sheepName').value = ''; $('#sheepErr').textContent = '';
    $('#sheepDate').value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    renderSheepOwners();
    sheepModal.classList.add('open'); sheepModal.setAttribute('aria-hidden', 'false');
    setTimeout(() => $('#sheepName').focus(), 80);
  }
  function closeSheepModal() { sheepModal.classList.remove('open'); sheepModal.setAttribute('aria-hidden', 'true'); }
  sheepModal.addEventListener('click', e => {
    if (e.target === sheepModal || e.target.closest('[data-close]')) return closeSheepModal();
    const b = e.target.closest('[data-owner]'); if (!b) return;
    sheepOwner = b.dataset.owner; sound.click(); renderSheepOwners();
  });
  $('#sheepName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#saveSheep').click(); });
  $('#saveSheep').addEventListener('click', () => {
    const name = $('#sheepName').value.trim().replace(/\s+/g, ' ');
    const err = $('#sheepErr');
    if (!name) { err.textContent = 'Every sheep needs a name.'; return; }
    if (!sheepOwner) { err.textContent = 'Tap who named this sheep.'; return; }
    const sh = { id: uid(), name, owner: sheepOwner, date: $('#sheepDate').value || new Date().toISOString().slice(0, 10), ts: Date.now() };
    state.sheep = [...(state.sheep || []), sh];
    save(); render();
    closeSheepModal();
    openFields();
    flockFilter = null;
    const f = addSheepEl(sh, true);
    renderFlock();
    setTimeout(() => baa(f), 800);
    toast(`${name} joined the flock!`);
  });

  /* ---------------- Boot ---------------- */
  (function boot() {
    const { leader } = computeStats();
    if (leader && state.lastLeaderId !== leader.id) { state.lastLeaderId = leader.id; save(); }
    render();
    playOpening();
    sync.start((hist, first) => {
      if (JSON.stringify(hist) === JSON.stringify(state.history)) return;
      const before = computeStats();
      const animateFrom = {};
      before.list.forEach(s => (animateFrom[s.id] = s.wins));
      state.history = hist;
      const after = computeStats();
      let celebrate = null;
      if (after.leader && after.leader.id !== state.lastLeaderId) { if (!first) celebrate = after.leader; state.lastLeaderId = after.leader.id; }
      save(); render({ animateFrom });
      if (celebrate) setTimeout(() => celebrateLeader(celebrate), 700);
    });
  })();
})();
