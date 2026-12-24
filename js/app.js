// app.js — screens, input, saving. Rules live in core.js, drawing in render.js.
import * as Core from './core.js';
import { Renderer, PALETTES } from './render.js';
import { Sfx } from './audio.js';

const $ = (s) => document.querySelector(s);

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } },
  del(key) { try { localStorage.removeItem(key); } catch { /* storage unavailable */ } },
};

const K = {
  save: (mode) => `itsem.save.v1.${mode}`, // one unfinished game is kept per mode
  best: 'itsem.best',
  daily: 'itsem.daily',
  settings: 'itsem.settings',
  tut: 'itsem.tut',
};

const RING = 276.46;
const fmt = (n) => Number(n).toLocaleString('ko-KR');

const settings = Object.assign({ sound: true, haptic: true, theme: 'auto' }, store.get(K.settings, {}));
const sfx = new Sfx();
const canvas = $('#board');
const renderer = new Renderer(canvas, $('#chip'));

let state = null;
let path = [];
let locked = false;
let activePointer = null;
let lastPt = null;
let hintTimer = 0;
let tutStep = store.get(K.tut, 0);
let shownScore = 0;
let scoreAnim = 0;
let toastTimer = 0;
let openSheetEl = null;

// ---------- settings ----------

const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function applySettings() {
  sfx.enabled = settings.sound;
  sfx.haptics = settings.haptic;
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && !!darkQuery && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#meta-theme').setAttribute('content', dark ? '#0F131A' : '#F4F1EA');
  renderer.palette = PALETTES[dark ? 'dark' : 'light'];
  renderer.draw();
  $('#set-sound').setAttribute('aria-checked', String(settings.sound));
  $('#set-haptic').setAttribute('aria-checked', String(settings.haptic));
  for (const b of $('#set-theme').children) b.setAttribute('aria-checked', String(b.dataset.v === settings.theme));
}

function saveSettings() {
  store.set(K.settings, settings);
  applySettings();
}

// ---------- screens, sheets, toast ----------

function show(id) {
  for (const el of document.querySelectorAll('.screen')) el.classList.toggle('is-active', el.id === id);
  $('#app').scrollTop = 0;
}

// Older browsers without `overflow: clip` can still be scrolled by focus changes; undo it at once.
$('#app').addEventListener('scroll', () => { $('#app').scrollTop = 0; });

function openSheet(id) {
  closeSheet();
  openSheetEl = $(id);
  openSheetEl.classList.add('open');
  $('#scrim').classList.add('on');
}

function closeSheet() {
  if (!openSheetEl) return;
  openSheetEl.classList.remove('open');
  openSheetEl = null;
  $('#scrim').classList.remove('on');
}

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 2000);
}

function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

// ---------- home ----------

function playable(s) {
  return !!s && s.v === 1 && !s.over && Array.isArray(s.board) && s.board.length === Core.ROWS &&
    s.board.every((row) => Array.isArray(row) && row.length === Core.COLS && row.every((t) => t && typeof t.id === 'number')) &&
    (s.mode === 'classic' || (s.mode === 'daily' && s.dayKey === Core.todayKey()));
}

function loadSave(mode) {
  const s = store.get(K.save(mode), null);
  if (!playable(s) || s.mode !== mode) { if (s) store.del(K.save(mode)); return null; }
  return s;
}

function refreshHome() {
  const save = loadSave('classic');
  $('#btn-play').textContent = save ? '이어하기' : '플레이';
  $('#btn-new').hidden = !save;
  $('#home-best').textContent = fmt(store.get(K.best, 0));
  const today = Core.todayKey();
  const d = new Date();
  const daily = store.get(K.daily, {});
  const badge = $('#daily-badge');
  if (loadSave('daily')) {
    $('#daily-sub').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 · 하던 판이 남아 있어요`;
    badge.textContent = '이어하기';
    badge.classList.remove('done');
  } else if (daily[today] != null) {
    $('#daily-sub').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 · 다시 도전할 수 있어요`;
    badge.textContent = `${fmt(daily[today])}점`;
    badge.classList.add('done');
  } else {
    $('#daily-sub').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 · 모두 같은 판으로 겨뤄요`;
    badge.textContent = '도전';
    badge.classList.remove('done');
  }
}

function goHome() {
  closeSheet();
  cancelHint();
  path = [];
  renderer.setPath([], 'idle', 0);
  refreshHome();
  show('home');
}

// ---------- HUD ----------

function setScore(v, animate) {
  cancelAnimationFrame(scoreAnim);
  const el = $('#score');
  if (!animate) { shownScore = v; el.textContent = fmt(v); return; }
  const from = shownScore;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 480);
    shownScore = Math.round(from + (v - from) * (1 - Math.pow(1 - k, 3)));
    el.textContent = fmt(shownScore);
    if (k < 1) scoreAnim = requestAnimationFrame(step);
  };
  scoreAnim = requestAnimationFrame(step);
}

function setMoves(v, gain = 0) {
  const el = $('#moves');
  el.textContent = String(v);
  el.classList.toggle('low', v <= 3);
  if (gain > 0) {
    const d = $('#moves-delta');
    d.textContent = `+${gain}`;
    replay(d, 'show');
    replay(el, 'bump');
  }
}

function setTarget(animate) {
  const num = $('#target-num');
  num.textContent = String(state.target);
  $('#next-num').textContent = String(state.next);
  if (animate) replay(num, 'swap');
  setRing(0, 'idle');
}

function setRing(sum, st) {
  const f = Math.min(1, sum / state.target);
  $('#ring').style.strokeDashoffset = String(RING * (1 - f));
  $('#target').dataset.state = st;
}

function setLevel() {
  $('#level-label').textContent = `레벨 ${state.level}`;
  const pips = $('#pips');
  if (pips.children.length !== Core.RULES.clearsPerLevel) {
    pips.innerHTML = '';
    for (let i = 0; i < Core.RULES.clearsPerLevel; i++) pips.appendChild(document.createElement('i'));
  }
  const filled = state.clears % Core.RULES.clearsPerLevel;
  [...pips.children].forEach((el, i) => el.classList.toggle('on', i < filled));
}

function refreshHud() {
  const d = state.dayKey ? state.dayKey.split('-') : null;
  $('#mode-label').textContent = state.mode === 'daily' ? `오늘의 퍼즐 · ${Number(d[1])}월 ${Number(d[2])}일` : '클래식';
  setScore(state.score, false);
  setMoves(state.moves);
  setTarget(false);
  setLevel();
}

// ---------- hints and first-game coaching ----------

function findHint(preferShort) {
  const list = Core.searchPaths(state.board, state.target, {
    mode: 'collect', limit: preferShort ? 40 : 6, nodeCap: 20000, rng: Math.random,
  });
  if (!list.length) return null;
  list.sort((a, b) => a.length - b.length);
  return list.find((p) => p.length >= 3) || list[0];
}

function cancelHint() {
  clearTimeout(hintTimer);
  renderer.setHint(null);
}

function coach(html) {
  const el = $('#coach');
  $('#level').hidden = !!html;
  el.hidden = !html;
  if (html) el.innerHTML = html;
}

// Called whenever the board is waiting for the player.
function idle() {
  cancelHint();
  if (!state || state.over) return;
  if (tutStep === 0) {
    coach('숫자를 이어 합이 <b>목표</b>와 같아지면 손을 떼세요');
    renderer.setHint(findHint(true), true);
    return;
  }
  coach(tutStep === 1 ? '<b>5칸 이상</b> 이으면 턴을 돌려받아요' : '');
  hintTimer = setTimeout(() => {
    if (!locked && !path.length && state && !state.over) renderer.setHint(findHint(false), false);
  }, 10000);
}

// ---------- game flow ----------

function persist() {
  if (state && !state.over) store.set(K.save(state.mode), state);
}

function enterGame() {
  closeSheet();
  show('game');
  locked = false;
  path = [];
  renderer.resize();
  renderer.sync(state.board, { intro: true });
  refreshHud();
  persist();
  idle();
}

function startGame(mode) {
  const dayKey = Core.todayKey();
  let seed;
  if (mode === 'daily') seed = Core.dailySeed(dayKey);
  else {
    try { seed = crypto.getRandomValues(new Uint32Array(1))[0]; }
    catch { seed = Math.floor(Math.random() * 4294967296); }
  }
  state = Core.newGame({ mode, seed, dayKey: mode === 'daily' ? dayKey : null });
  enterGame();
}

function selection() {
  const sum = Core.pathSum(state.board, path);
  const st = sum === state.target && path.length >= Core.RULES.minLen ? 'exact' : sum > state.target ? 'over' : 'progress';
  return { sum, st };
}

function showSelection(prev) {
  const { sum, st } = selection();
  renderer.setPath(path, st, sum);
  setRing(path.length ? sum : 0, path.length ? st : 'idle');
  if (st === 'exact' && prev !== 'exact') {
    sfx.exact(path.length);
    sfx.vibrate([12, 30, 18]);
  }
  return st;
}

function visit(cell) {
  const [r, c] = cell;
  const tile = state.board[r][c];
  const before = path.length ? selection().st : 'idle';
  if (!path.length) {
    if (!Core.linkable(tile)) return;
    path.push(cell);
    sfx.tick(0);
    sfx.vibrate(8);
    showSelection(before);
    return;
  }
  const last = path[path.length - 1];
  if (last[0] === r && last[1] === c) return;
  if (path.length >= 2) {
    const prev = path[path.length - 2];
    if (prev[0] === r && prev[1] === c) {
      path.pop();
      sfx.back();
      showSelection(before);
      return;
    }
  }
  if (path.some((p) => p[0] === r && p[1] === c)) return;
  if (!Core.adjacent(last, cell) || !Core.linkable(tile)) return;
  path.push(cell);
  sfx.tick(path.length - 1);
  sfx.vibrate(8);
  showSelection(before);
}

function localPoint(e) {
  const rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

// Samples along the finger's route so a fast swipe cannot skip a tile.
function trace(to) {
  const from = lastPt || to;
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(dist / Math.max(4, renderer.cell * 0.2)));
  for (let i = 1; i <= steps; i++) {
    const cell = renderer.cellAt(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    if (cell) visit(cell);
  }
  lastPt = to;
  renderer.setPointer(path.length ? to : null);
}

canvas.addEventListener('pointerdown', (e) => {
  sfx.unlock();
  if (locked || !state || state.over || activePointer !== null) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  activePointer = e.pointerId;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
  cancelHint();
  path = [];
  lastPt = null;
  trace(localPoint(e));
});

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== activePointer) return;
  e.preventDefault();
  trace(localPoint(e));
});

function release(e, commit) {
  sfx.unlock();
  if (e.pointerId !== activePointer) return;
  activePointer = null;
  lastPt = null;
  renderer.setPointer(null);
  const chain = path;
  path = [];
  if (commit && chain.length >= Core.RULES.minLen && Core.validatePath(state, chain)) {
    renderer.setPath([], 'idle', 0);
    setRing(0, 'idle');
    play(chain);
    return;
  }
  if (chain.length >= 2) {
    sfx.bad();
    sfx.vibrate(30);
    renderer.shake();
  }
  renderer.setPath([], 'idle', 0);
  setRing(0, 'idle');
  idle();
}

canvas.addEventListener('pointerup', (e) => release(e, true));
canvas.addEventListener('pointercancel', (e) => release(e, false));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

async function play(chain) {
  locked = true;
  const res = Core.applyPath(state, chain);
  if (!res) { locked = false; idle(); return; }
  persist();

  sfx.clear(res.len);
  sfx.vibrate(res.len >= 5 ? [20, 40, 30] : 20);
  setScore(res.score, true);
  const gain = res.refund + (res.levelUp ? Core.RULES.levelBonus : 0);
  setMoves(res.moves, gain);
  if (res.refund > 0) sfx.refund();
  setTarget(true);
  setLevel();
  if (tutStep < 2) { tutStep += 1; store.set(K.tut, tutStep); }
  coach('');

  await renderer.playResult(res);

  if (res.levelUp) {
    sfx.level();
    toast(`레벨 ${res.level} · 턴 +${Core.RULES.levelBonus}`);
  }
  if (res.over) { finish(); return; }
  if (res.fix) {
    sfx.shuffle();
    toast('이을 길이 없어서 판을 섞었어요');
    if (res.fix.rebuilt) renderer.sync(state.board, { intro: true });
    else await renderer.reconcile(state.board);
    setTarget(false);
  }
  locked = false;
  idle();
}

function finish() {
  locked = true;
  cancelHint();
  coach('');
  store.del(K.save(state.mode));
  sfx.over();
  sfx.vibrate([40, 60, 40, 60, 80]);

  let best;
  let isBest;
  if (state.mode === 'daily') {
    const daily = store.get(K.daily, {});
    const prev = daily[state.dayKey];
    isBest = prev == null || state.score > prev;
    best = isBest ? state.score : prev;
    daily[state.dayKey] = best;
    const keys = Object.keys(daily).sort();
    while (keys.length > 30) delete daily[keys.shift()];
    store.set(K.daily, daily);
    $('#over-kicker').textContent = `오늘의 퍼즐 · ${state.dayKey}`;
    $('#over-best').textContent = `오늘 최고 ${fmt(best)}점`;
  } else {
    const prev = store.get(K.best, 0);
    isBest = state.score > prev;
    best = Math.max(prev, state.score);
    store.set(K.best, best);
    $('#over-kicker').textContent = '클래식';
    $('#over-best').textContent = `최고 점수 ${fmt(best)}점`;
  }
  $('#over-score').textContent = fmt(state.score);
  $('#over-badge').hidden = !isBest;
  $('#over-clears').textContent = String(state.clears);
  $('#over-chain').textContent = `${state.bestChain}칸`;
  $('#over-level').textContent = String(state.level);
  setTimeout(() => openSheet('#sheet-over'), 650);
}

async function share() {
  const title = state.mode === 'daily' ? `잇셈 오늘의 퍼즐 ${state.dayKey}` : '잇셈';
  const text = `${title}\n${fmt(state.score)}점 · 가장 긴 연결 ${state.bestChain}칸 · 레벨 ${state.level}`;
  const url = location.href.split('#')[0];
  if (navigator.share) {
    try { await navigator.share({ title: '잇셈', text, url }); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast('결과를 복사했어요');
  } catch {
    toast('이 기기에서는 공유할 수 없어요');
  }
}

// ---------- buttons ----------

function tap(sel, fn) {
  $(sel).addEventListener('click', () => { sfx.unlock(); sfx.tap(); fn(); });
}

function openMenu(inGame) {
  $('#menu-title').textContent = inGame ? '일시정지' : '설정';
  $('#menu-actions').hidden = !inGame;
  $('#menu-close').hidden = inGame;
  resetConfirm();
  openSheet('#sheet-menu');
}

let confirmTimer = 0;
function resetConfirm() {
  clearTimeout(confirmTimer);
  const b = $('#menu-restart');
  b.textContent = '다시 시작';
  b.classList.remove('warn');
}

tap('#btn-play', () => {
  const save = loadSave('classic');
  if (save) { state = save; enterGame(); } else startGame('classic');
});
tap('#btn-new', () => startGame('classic'));
tap('#btn-daily', () => {
  const save = loadSave('daily');
  if (save) { state = save; enterGame(); } else startGame('daily');
});
tap('#btn-how', () => openSheet('#sheet-how'));
tap('#home-settings', () => openMenu(false));
tap('#btn-pause', () => { if (!locked || (state && state.over)) openMenu(true); });
tap('#btn-help', () => openSheet('#sheet-how'));
tap('#how-close', closeSheet);
tap('#menu-close', closeSheet);
tap('#menu-resume', closeSheet);
tap('#menu-home', goHome);
tap('#menu-restart', () => {
  const b = $('#menu-restart');
  if (!b.classList.contains('warn')) {
    b.textContent = '정말 다시 시작';
    b.classList.add('warn');
    confirmTimer = setTimeout(resetConfirm, 3000);
    return;
  }
  resetConfirm();
  startGame(state.mode);
});
tap('#over-again', () => startGame(state.mode));
tap('#over-home', goHome);
tap('#over-share', share);
tap('#set-sound', () => { settings.sound = !settings.sound; saveSettings(); sfx.tap(); });
tap('#set-haptic', () => { settings.haptic = !settings.haptic; saveSettings(); sfx.vibrate(20); });
for (const b of $('#set-theme').children) {
  b.addEventListener('click', () => { settings.theme = b.dataset.v; saveSettings(); });
}

$('#scrim').addEventListener('click', () => {
  if (openSheetEl && openSheetEl.id !== 'sheet-over') closeSheet();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openSheetEl && openSheetEl.id !== 'sheet-over') closeSheet();
});

// ---------- boot ----------

window.addEventListener('resize', () => renderer.resize());
window.addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 150));
if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', applySettings);
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

applySettings();
refreshHome();

// When this page is hosted as a Claude artifact, a republish reloads it: hand the game in progress across.
const hot = window.claude && window.claude.hot;
if (hot && typeof hot.snapshot === 'function') {
  hot.snapshot(() => (state && !state.over && $('#game').classList.contains('is-active') ? { game: state } : {}));
}
if (hot && typeof hot.ready === 'function') {
  hot.ready((data) => {
    if (data && playable(data.game)) { state = data.game; enterGame(); }
  });
}

const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if ('serviceWorker' in navigator && location.protocol === 'https:' && !local) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
