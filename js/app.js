// app.js — screens, input, saving. Rules live in core.js, drawing in render.js.
import * as Core from './core.js';
import { Renderer, makePalette, THEME_RAMPS, LINE_COLORS } from './render.js';
import { Sfx } from './audio.js';
import * as Meta from './meta.js';
import { Ads } from './ads.js';
import { Pay } from './pay.js';
import { Online } from './online.js';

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
  wallet: 'itsem.wallet',
};

const RING = 276.46;
const TUT_DONE = 3;
const fmt = (n) => Number(n).toLocaleString('ko-KR');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ranks follow the best classic score.
const RANKS = [
  { name: '실마리', at: 0 },
  { name: '매듭', at: 5000 },
  { name: '다리', at: 12000 },
  { name: '별자리', at: 20000 },
  { name: '은하', at: 32000 },
  { name: '우주', at: 50000 },
];

function rankOf(best) {
  let i = 0;
  while (i + 1 < RANKS.length && best >= RANKS[i + 1].at) i += 1;
  const next = RANKS[i + 1];
  return {
    i,
    name: RANKS[i].name,
    frac: next ? (best - RANKS[i].at) / (next.at - RANKS[i].at) : 1,
    text: next ? `${next.name}까지 ${fmt(next.at - best)}점` : '가장 높은 등급이에요',
  };
}

const MISSION_TEXT = {
  long5: { short: '5칸 이상', full: (g) => `5칸 이상 잇기 ${g}번` },
  long6: { short: '6칸 이상', full: (g) => `6칸 이상 잇기 ${g}번` },
  long7: { short: '7칸 이상', full: (g) => `7칸 이상 잇기 ${g}번` },
  tiles: { short: '타일', full: (g) => `타일 ${g}개 지우기` },
  six: { short: '숫자 6', full: (g) => `숫자 6을 ${g}개 지우기` },
  stone: { short: '돌 깨기', full: (g) => `돌 ${g}개 깨기` },
  star: { short: '별 쓰기', full: (g) => `별 타일 ${g}개 쓰기` },
  streak: { short: '연달아', full: (g) => `4칸 이상을 ${g}번 연달아 잇기` },
  score: { short: '점수', full: (g) => `${fmt(g)}점 얻기` },
};

const PRAISE = { 5: '좋아요!', 6: '멋져요!', 7: '대단해요!' };

const settings = Object.assign({ sound: true, haptic: true, theme: 'auto', name: '' }, store.get(K.settings, {}));
settings.name = Meta.cleanName(settings.name);
const wallet = Meta.loadWallet(store.get(K.wallet, null)); // beads, items and tile themes
Ads.init({ sound: settings.sound });
Pay.init();
const sfx = new Sfx();
Ads.hooks.before = () => { sfx.enabled = false; };
Ads.hooks.after = () => { sfx.enabled = settings.sound; };
const canvas = $('#board');
const renderer = new Renderer(canvas, $('#chip'));
const demo = new Renderer($('#demo-board'), null); // the board that plays by itself on the home screen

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
let demoRun = 0;
let duel = null;      // the challenge on offer or in play: { seed, score, name, code }
let armed = false;    // the hammer is waiting for a tile
let paid = null;      // the hint that was paid for, kept up until the board changes: { path, key }
let lastEarn = 0;     // beads paid for the game that just ended
let doubled = false;
let sinceBreak = 0;   // games finished since the last ad between games
let leaving = false;  // a result is being left, perhaps through an ad
let draw = null;      // the daily draw on the table: { prizes, picked }

const yesterdayKey = () => { const d = new Date(); d.setDate(d.getDate() - 1); return Core.todayKey(d); };
const rivalName = () => (state && state.rival && state.rival.name) || '친구';
const beadHtml = (n) => `<i class="bead"></i>${fmt(n)}`;

function paintBeads(bump) {
  for (const el of document.querySelectorAll('[data-beads]')) el.textContent = fmt(wallet.beads);
  if (bump) replay($('#btn-shop'), 'bump');
}

function saveWallet() {
  store.set(K.wallet, wallet);
  paintBeads();
}

// ---------- settings ----------

const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function applySettings() {
  sfx.enabled = settings.sound;
  sfx.haptics = settings.haptic;
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && !!darkQuery && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#meta-theme').setAttribute('content', dark ? '#0F131A' : '#F4F1EA');
  renderer.palette = makePalette(dark ? 'dark' : 'light', wallet.theme, wallet.line);
  demo.palette = renderer.palette;
  // progress bars and badges follow the tile theme
  const ramp = renderer.palette.ramp;
  for (let i = 1; i <= 3; i++) document.documentElement.style.setProperty(`--t${i}`, ramp[i]);
  renderer.draw();
  demo.draw();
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

// sheets that must be answered with one of their own buttons
const STICKY = new Set(['sheet-over', 'sheet-cont']);

function toast(text, ms = 2000) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}

// A rewarded ad the player asked for. Says why when nothing was earned.
async function watch(placement) {
  if (await Ads.rewarded(placement)) return true;
  toast(Ads.last === 'dismissed' ? '끝까지 봐야 보상을 받아요' : '지금은 볼 수 있는 광고가 없어요', 2200);
  return false;
}

// Leaving a result. Every few games an ad comes first (Meta.breakDue decides), then `go` runs.
async function leave(go) {
  if (leaving) return;
  leaving = true;
  try {
    if (Ads.ready && Meta.breakDue(wallet, { since: sinceBreak, at: Ads.lastAt }, Date.now())) {
      sinceBreak = 0;
      await Ads.between('next');
    }
  } finally { leaving = false; }
  go();
}

function replay(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function countUp(el, from, to, ms, done) {
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, Math.max(0, (now - t0) / ms));
    el.textContent = fmt(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(step);
    else if (done) done();
  };
  el.textContent = fmt(from);
  requestAnimationFrame(step);
}

// ---------- home ----------

function playable(s) {
  return !!s && s.v === 2 && !s.over && Array.isArray(s.board) && s.board.length === Core.ROWS &&
    s.board.every((row) => Array.isArray(row) && row.length === Core.COLS && row.every((t) => t && typeof t.id === 'number')) &&
    Array.isArray(s.missions) && (s.missions.length === 3 || s.mode === 'stage') &&
    (s.mode === 'classic' || (s.mode === 'daily' && s.dayKey === Core.todayKey()) ||
      (s.mode === 'duel' && !!s.rival && typeof s.rival.score === 'number') ||
      (s.mode === 'stage' && s.stage >= 1 && s.missions.length >= 1));
}

function loadSave(mode) {
  const raw = store.get(K.save(mode), null);
  let s = null;
  try { s = Core.migrate(raw); } catch { s = null; } // a game saved by the first version gets the new fields
  if (!playable(s) || s.mode !== mode) { if (raw) store.del(K.save(mode)); return null; }
  return s;
}

function paintRank(best, nameEl, nextEl, fillEl) {
  const r = rankOf(best);
  nameEl.textContent = r.name;
  nextEl.textContent = r.text;
  fillEl.style.width = `${Math.max(4, Math.round(r.frac * 100))}%`;
  return r;
}

function refreshHome() {
  paintBeads();
  const stageSave = loadSave('stage');
  const n = stageSave ? stageSave.stage : wallet.stage;
  $('#play-label').textContent = stageSave ? `스테이지 ${n} 이어하기` : `스테이지 ${n}`;
  $('#play-sub').textContent = goalText(stageSave ? stageSave.missions : Core.stageConfig(n).goals);
  $('#btn-stages').textContent = wallet.stage > 1 ? `스테이지 목록 · 별 ${Meta.starTotal(wallet)}개` : '스테이지 목록';
  const best = store.get(K.best, 0);
  $('#endless-sub').textContent = loadSave('classic') ? '하던 판 이어하기' : best > 0 ? `최고 ${fmt(best)}점` : '점수를 겨루는 판';
  $('#home-best').textContent = fmt(best);
  const r = paintRank(best, $('#rank-name'), $('#rank-next'), $('#rank-fill'));
  $('#rank-pill-name').textContent = r.name;
  const today = Core.todayKey();
  $('#btn-draw').classList.toggle('has', Meta.drawLeft(wallet, today).pick);
  const d = new Date();
  const daily = store.get(K.daily, {});
  if (loadSave('daily')) $('#daily-sub').textContent = '하던 판 이어하기';
  else if (daily[today] != null) $('#daily-sub').textContent = `오늘 ${fmt(daily[today])}점`;
  else $('#daily-sub').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 · 모두 같은 판`;
}

// "타일 53개 지우기 · 5칸 이상 잇기 4번"
function goalText(goals) {
  return goals.map((g) => MISSION_TEXT[g.type].full(g.goal)).join(' · ');
}

// The home screen's board keeps solving itself, so the rule is clear before the first tap.
async function runDemo() {
  const run = ++demoRun;
  const alive = () => run === demoRun && $('#home').classList.contains('is-active');
  const fresh = () => Core.newGame({ mode: 'classic', seed: Math.floor(Math.random() * 4294967296) });
  let s = fresh();
  demo.resize();
  demo.sync(s.board, { intro: true });
  await sleep(1100);
  while (alive()) {
    s.moves = 9; // the demo never runs out of turns
    const list = Core.searchPaths(s.board, s.target, { mode: 'collect', limit: 30, nodeCap: 20000, rng: Math.random });
    list.sort((a, b) => b.length - a.length);
    const p = list.find((x) => x.length <= 6) || list[0];
    if (!p) { s = fresh(); demo.sync(s.board, { intro: true }); await sleep(1100); continue; }
    for (let i = 1; i <= p.length && alive(); i++) {
      const part = p.slice(0, i);
      demo.setPath(part, i === p.length ? 'exact' : 'progress', Core.pathSum(s.board, part));
      await sleep(i === p.length ? 520 : 230);
    }
    demo.setPath([], 'idle', 0);
    if (!alive()) break;
    const res = Core.applyPath(s, p);
    if (!res) { s = fresh(); demo.sync(s.board, { intro: true }); await sleep(1100); continue; }
    await demo.playResult(res);
    if (res.fix) {
      if (res.fix.rebuilt) demo.sync(s.board, { intro: true });
      else await demo.reconcile(s.board);
    }
    await sleep(800);
  }
  demo.setPath([], 'idle', 0);
}

function goHome() {
  closeSheet();
  disarm();
  cancelHint();
  path = [];
  renderer.setPath([], 'idle', 0);
  refreshHome();
  show('home');
  runDemo();
  maybeAttend();
}

// ---------- HUD ----------

function setScore(v, animate) {
  cancelAnimationFrame(scoreAnim);
  const el = $('#score');
  if (!animate) { shownScore = v; el.textContent = fmt(v); return; }
  const from = shownScore;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, Math.max(0, (now - t0) / 480));
    shownScore = Math.round(from + (v - from) * (1 - Math.pow(1 - k, 3)));
    el.textContent = fmt(shownScore);
    if (k < 1) scoreAnim = requestAnimationFrame(step);
  };
  scoreAnim = requestAnimationFrame(step);
  replay(el, 'bump');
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
  if (animate) replay(num, 'swap-in');
  setRing(0, 'idle');
}

function setRing(sum, st) {
  const f = Math.min(1, sum / state.target);
  $('#ring').style.strokeDashoffset = String(RING * (1 - f));
  $('#target').dataset.state = st;
}

function setLevel() {
  $('#mode-label').textContent = state.mode === 'duel' ? `도전 · ${rivalName()} ${fmt(state.rival.score)}점`
    : state.mode === 'stage' ? `스테이지 ${state.stage}`
      : `${state.mode === 'daily' ? '오늘의 퍼즐' : '끝없이'} · 레벨 ${state.level}`;
  const pips = $('#pips');
  pips.classList.toggle('none', state.mode === 'stage'); // a stage has no levels inside it
  if (pips.children.length !== Core.RULES.clearsPerLevel) {
    pips.innerHTML = '';
    for (let i = 0; i < Core.RULES.clearsPerLevel; i++) pips.appendChild(document.createElement('i'));
  }
  const filled = state.clears % Core.RULES.clearsPerLevel;
  [...pips.children].forEach((el, i) => el.classList.toggle('on', i < filled));
}

function setStreak(bump) {
  const el = $('#streak');
  const n = state.streak;
  const mult = Core.streakMult(n);
  el.classList.toggle('on', n >= 1);
  el.classList.toggle('hot', mult >= 2);
  if (n >= 1) el.textContent = mult > 1 ? `연속 ${n} · ×${mult}` : `연속 ${n}`;
  if (bump && n >= 2) replay(el, 'bump');
}

function setSwaps() {
  const dots = $('#swap-charges').children;
  for (let i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i < state.swaps);
  $('#btn-swap').classList.toggle('empty', state.swaps <= 0);
}

// ---------- missions ----------

const missionEls = [];
for (let i = 0; i < 3; i++) {
  const el = document.createElement('button');
  el.className = 'mission';
  el.innerHTML = '<span class="m-name"></span><span class="m-count"></span><i class="m-bar"><b></b></i>';
  el.addEventListener('click', () => {
    const m = state && state.missions[i];
    if (!m) return;
    sfx.unlock();
    sfx.tap();
    toast(state.mode === 'stage' ? `목표 · ${MISSION_TEXT[m.type].full(m.goal)}` : `${MISSION_TEXT[m.type].full(m.goal)} · 보상 +${m.reward}턴`, 2600);
  });
  $('#missions').appendChild(el);
  missionEls.push(el);
}

function paintMission(el, m, done) {
  const staged = state.mode === 'stage';
  el.querySelector('.m-name').textContent = MISSION_TEXT[m.type].short;
  el.querySelector('.m-count').textContent = staged ? (done || m.done ? '완료' : `${fmt(m.prog)}/${fmt(m.goal)}`)
    : done ? `+${m.reward}턴`
      : m.type === 'score' ? `${Math.floor((100 * m.prog) / m.goal)}%` : `${m.prog}/${m.goal}`;
  el.querySelector('.m-bar b').style.width = `${Math.min(100, Math.round((100 * m.prog) / m.goal))}%`;
  el.classList.toggle('met', staged && !!m.done);
  el.setAttribute('aria-label', staged ? `목표, ${MISSION_TEXT[m.type].full(m.goal)}` : `${MISSION_TEXT[m.type].full(m.goal)}, 보상 ${m.reward}턴`);
}

// A finished mission flashes with its reward, then the next one slides into its slot.
function setMissions(completed = []) {
  const done = new Map(completed.map((c) => [c.slot, c]));
  $('#missions').dataset.n = String(state.missions.length); // a stage has one or two goals, the other modes three missions
  missionEls.forEach((el, i) => { el.hidden = i >= state.missions.length; });
  state.missions.forEach((m, i) => {
    const el = missionEls[i];
    const c = done.get(i);
    el.classList.remove('done', 'fresh');
    if (!c) { paintMission(el, m, false); return; }
    paintMission(el, c.mission, true);
    replay(el, 'done');
    setTimeout(() => {
      if (!state || state.missions[i] !== c.next) return;
      el.classList.remove('done');
      paintMission(el, c.next, false);
      replay(el, 'fresh');
    }, 1200);
  });
}

function refreshHud() {
  setScore(state.score, false);
  setMoves(state.moves);
  setTarget(false);
  setLevel();
  setStreak(false);
  setSwaps();
  setMissions();
  setBag();
}

function banner(main, sub) {
  $('#banner-main').textContent = main;
  $('#banner-sub').textContent = sub;
  replay($('#banner'), 'show');
}

// ---------- items ----------

const ICONS = {
  hammer: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 4.5l6 6-2.6 2.6-6-6z" /><path d="M12.2 9.2l-7.7 7.7a1.8 1.8 0 0 0 2.6 2.6l7.7-7.7" /></svg>',
  shuffle: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h2.5c4.5 0 6.5 10 11 10H20" /><path d="M4 17h2.5c1.6 0 2.9-1.3 4-3M13.5 10c1.1-1.7 2.4-3 4-3H20" /><path d="M17.5 4.5L20 7l-2.5 2.5M17.5 14.5L20 17l-2.5 2.5" /></svg>',
  turns: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.2" /><path d="M12 8.4v7.2M8.4 12h7.2" /></svg>',
  swap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8h11l-3-3M17 16H6l3 3" /></svg>',
  hint: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.3 17.6h5.4M10.4 20.4h3.2" /><path d="M12 3.6a5.9 5.9 0 0 0-3.5 10.6c.6.5.8 1 .8 1.7h5.4c0-.7.2-1.2.8-1.7A5.9 5.9 0 0 0 12 3.6z" /></svg>',
};

function itemRow(kind) {
  const el = document.createElement('button');
  el.className = 'item-row';
  el.innerHTML = `<span class="item-ic">${ICONS[kind]}</span>` +
    `<span class="item-text"><b>${Meta.ITEMS[kind].name}</b><span>${Meta.ITEMS[kind].desc}</span></span><span class="item-act"></span>`;
  return el;
}

const itemEls = {};
for (const kind of Core.ITEM_KINDS) {
  const el = itemRow(kind);
  el.addEventListener('click', () => { sfx.unlock(); useItem(kind); });
  $('#item-list').appendChild(el);
  itemEls[kind] = el;
}

// The bag in the corner: how many items are in hand, and a nudge when turns are nearly gone.
function setBag() {
  const b = $('#btn-items');
  const on = !!state && Core.itemsAllowed(state);
  const n = Core.ITEM_KINDS.reduce((sum, k) => sum + wallet.inv[k], 0);
  b.classList.toggle('off', !on);
  $('#btn-hint').classList.toggle('off', !on);
  $('#hint-count').textContent = wallet.inv.hint > 0 ? String(wallet.inv.hint) : '';
  $('#bag-count').textContent = n > 0 ? String(n) : '';
  b.classList.toggle('nudge', on && !state.over && state.moves <= 2 && n > 0 && Core.ITEM_KINDS.some((k) => Core.canUse(state, k)));
}

function paintItems() {
  for (const kind of Core.ITEM_KINDS) {
    const el = itemEls[kind];
    const act = el.querySelector('.item-act');
    act.className = 'item-act';
    let off = true;
    if (state.used[kind] >= Core.RULES.itemCap) { act.textContent = '이 판에서 다 썼어요'; act.classList.add('plain'); }
    else if (kind === 'turns' && state.moves >= Core.RULES.maxMoves) { act.textContent = '턴이 가득 찼어요'; act.classList.add('plain'); }
    else if (kind === 'swap' && state.swaps >= Core.RULES.maxSwaps) { act.textContent = '바꾸기가 가득 찼어요'; act.classList.add('plain'); }
    else if (wallet.inv[kind] > 0) { act.textContent = `쓰기 · ${wallet.inv[kind]}개`; act.classList.add('go'); off = false; }
    else {
      act.innerHTML = beadHtml(Meta.PRICES[kind]);
      act.classList.toggle('poor', wallet.beads < Meta.PRICES[kind]);
      off = false;
    }
    el.classList.toggle('is-off', off);
  }
}

function disarm() {
  armed = false;
  $('#board-wrap').classList.remove('aim');
  $('#aim').hidden = true;
}

function arm(on) {
  if (!on) { disarm(); idle(); return; }
  armed = true;
  cancelHint();
  $('#missions').hidden = true;
  $('#coach').hidden = true;
  $('#aim').hidden = false;
  $('#board-wrap').classList.add('aim');
}

const boughtNote = (kind, how) => {
  if (how === 'bought') toast(`구슬 ${fmt(Meta.PRICES[kind])}개로 ${Meta.ITEMS[kind].name} 아이템을 샀어요`, 2400);
};

async function useItem(kind) {
  if (locked || !state || state.over) return;
  if (!Core.canUse(state, kind)) { sfx.bad(); return; }
  if (wallet.inv[kind] <= 0 && wallet.beads < Meta.PRICES[kind]) {
    sfx.bad();
    toast(`구슬이 ${fmt(Meta.PRICES[kind] - wallet.beads)}개 모자라요`);
    return;
  }
  closeSheet();
  if (kind === 'hammer') { sfx.tap(); arm(true); return; } // paid for when a tile is picked
  const how = Meta.takeItem(wallet, kind);
  if (!how) return;
  cancelHint();
  if (kind === 'shuffle') {
    const res = Core.useShuffle(state);
    saveWallet();
    persist();
    locked = true;
    sfx.shuffle();
    sfx.vibrate(20);
    await renderer.reconcile(state.board);
    if (res) setTarget(false);
    locked = false;
  } else if (kind === 'swap') {
    Core.useSwap(state);
    saveWallet();
    persist();
    sfx.swap();
    sfx.vibrate(16);
    setSwaps();
    replay($('#btn-swap'), 'flip');
  } else {
    const res = Core.useTurns(state);
    saveWallet();
    persist();
    sfx.refund();
    sfx.vibrate(16);
    if (res) setMoves(res.moves, res.gain);
  }
  boughtNote(kind, how);
  setBag();
  idle();
}

async function hammerAt(r, c) {
  if (!Core.canUse(state, 'hammer')) { arm(false); return; }
  const how = Meta.takeItem(wallet, 'hammer');
  if (!how) { arm(false); return; }
  const res = Core.useHammer(state, r, c);
  if (!res) { // nothing was broken, so hand the item back
    if (how === 'inv') wallet.inv.hammer += 1; else wallet.beads += Meta.PRICES.hammer;
    return;
  }
  disarm();
  locked = true;
  saveWallet();
  persist();
  sfx.hammer();
  sfx.vibrate([30, 20, 40]);
  if (res.completed.length) { sfx.mission(); setMissions(res.completed); } else setMissions();
  await renderer.playHammer(res);
  sfx.land();
  if (res.won) { finish(); return; }
  if (res.fix) await settle(res.fix);
  boughtNote('hammer', how);
  locked = false;
  setBag();
  idle();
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
  $('#btn-hint').classList.remove('lit');
}

// The board as it stands now. A hint that was paid for is good until this changes.
const posKey = () => `${state.seed}:${state.rngState}:${state.target}:${state.clears}`;
const paidHere = () => !!paid && !!state && paid.key === posKey();

function showPaid() {
  clearTimeout(hintTimer);
  renderer.setHint(paid.path, true, true);
  $('#btn-hint').classList.add('lit');
}

// The lamp: shows the longest chain there is. Costs a hint, or beads when none are left.
async function payHint() {
  if (locked || !state || state.over || armed || activePointer !== null || Ads.busy) return;
  if (!Core.itemsAllowed(state)) { toast('오늘의 퍼즐과 도전은 힌트 없이 겨뤄요', 2400); return; }
  if (paidHere()) { showPaid(); toast(`${paid.path.length}칸짜리 길이 보이고 있어요`); return; }
  // no hint and no beads for one: an ad pays for it when there is an ad network
  const broke = wallet.inv.hint <= 0 && wallet.beads < Meta.PRICES.hint;
  if (broke && !Ads.ready) {
    sfx.bad();
    toast(`구슬이 ${fmt(Meta.PRICES.hint - wallet.beads)}개 모자라요`);
    return;
  }
  const best = Core.searchPaths(state.board, state.target, { mode: 'longest', nodeCap: 160000 });
  if (!best) return;
  const key = posKey();
  let how = 'ad';
  if (broke) {
    const game = state;
    if (!(await watch('hint'))) return;
    if (state !== game || state.over || posKey() !== key) return;
  } else {
    how = Meta.takeItem(wallet, 'hint');
    if (!how) return;
    saveWallet();
  }
  setBag();
  paid = { path: best, key };
  coach('');
  showPaid();
  sfx.swap();
  sfx.vibrate(14);
  const told = { bought: `구슬 ${Meta.PRICES.hint}개로 힌트를 봤어요 · ${best.length}칸`, ad: `광고로 힌트를 봤어요 · ${best.length}칸` };
  toast(told[how] || `가장 긴 길은 ${best.length}칸이에요`, 2200);
}

function coach(html) {
  const el = $('#coach');
  $('#missions').hidden = !!html;
  el.hidden = !html;
  if (html) el.innerHTML = html;
}

const COACH = [
  '숫자를 이어 합이 <b>목표</b>와 같아지면 손을 떼세요',
  '<b>5칸 이상</b> 이으면 턴을 돌려받아요',
  '<b>4칸 이상</b>을 연달아 이으면 점수가 배로 늘어요',
];

// Called whenever the board is waiting for the player.
function idle() {
  cancelHint();
  if (!state || state.over) return;
  coach(COACH[tutStep] || '');
  if (tutStep === 0) {
    renderer.setHint(findHint(true), true);
    return;
  }
  if (paidHere()) { showPaid(); return; }
  paid = null;
  // with only a chain or two on the board the free hint does not keep the player waiting
  const scarce = Core.searchPaths(state.board, state.target, { mode: 'collect', limit: 3, nodeCap: 6000 }).length < 3;
  hintTimer = setTimeout(() => {
    if (!locked && !path.length && state && !state.over) renderer.setHint(findHint(false), false);
  }, scarce ? 3500 : 10000);
}

// ---------- game flow ----------

function persist() {
  if (state && !state.over) store.set(K.save(state.mode), state);
}

function enterGame() {
  closeSheet();
  disarm();
  demoRun += 1;
  show('game');
  locked = false;
  path = [];
  renderer.resize();
  renderer.sync(state.board, { intro: true });
  refreshHud();
  persist();
  idle();
  if (state.mode === 'stage' && state.clears === 0) {
    setTimeout(() => { if (state && state.mode === 'stage' && state.clears === 0) banner(`스테이지 ${state.stage}`, goalText(state.missions)); }, 500);
  }
}

function startGame(mode, stage = 0) {
  const dayKey = Core.todayKey();
  let seed;
  if (mode === 'duel') {
    // a rematch reuses the challenge that was just played
    if (!duel && state && state.mode === 'duel') duel = { seed: state.seed, ...state.rival };
    if (!duel) { goHome(); return; }
    seed = duel.seed;
  } else if (mode === 'daily') seed = Core.dailySeed(dayKey);
  else {
    try { seed = crypto.getRandomValues(new Uint32Array(1))[0]; }
    catch { seed = Math.floor(Math.random() * 4294967296); }
  }
  state = Core.newGame({ mode, seed, dayKey: mode === 'daily' ? dayKey : null, stage });
  if (mode === 'duel') state.rival = { name: duel.name, score: duel.score, code: duel.code };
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
  sfx.vibrate(8 + Math.min(8, path.length));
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
  if (armed) { // the hammer takes whatever tile is under the finger, gaps included
    const pt = localPoint(e);
    const c = Math.floor((pt.x - renderer.ox) / renderer.cell);
    const r = Math.floor((pt.y - renderer.oy) / renderer.cell);
    if (r >= 0 && c >= 0 && r < Core.ROWS && c < Core.COLS) hammerAt(r, c);
    return;
  }
  activePointer = e.pointerId;
  try { canvas.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
  if (!paidHere()) cancelHint(); // a hint that was paid for stays up while it is traced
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

async function settle(fix) {
  sfx.shuffle();
  toast('이을 길이 없어서 판을 섞었어요');
  if (fix.rebuilt) renderer.sync(state.board, { intro: true });
  else await renderer.reconcile(state.board);
  setTarget(false);
}

async function play(chain) {
  locked = true;
  const res = Core.applyPath(state, chain);
  if (!res) { locked = false; idle(); return; }
  persist();

  // the longer the chain, the bigger the response
  sfx.clear(res.len);
  if (res.len >= 5) sfx.praise(res.len);
  if (res.streak >= 2) sfx.streak(res.streak);
  if (res.completed.length) sfx.mission();
  sfx.vibrate(res.len >= 6 ? [25, 35, 25, 35, 60] : res.len === 5 ? [20, 40, 30] : res.len === 4 ? [14, 30, 22] : 18);
  if (res.len >= 5) {
    const parts = [`${res.len}칸`];
    if (res.refund) parts.push(`+${res.refund}턴`);
    if (res.mult > 1) parts.push(`×${res.mult}`);
    banner(PRAISE[res.len] || '완벽해요!', parts.join(' · '));
    replay($('#board-wrap'), 'thump');
  }

  setScore(res.score, true);
  setMoves(res.moves, res.refund + res.bonus + res.reward);
  if (res.refund > 0) sfx.refund();
  setTarget(true);
  setLevel();
  setStreak(true);
  setSwaps();
  setMissions(res.completed);
  if (tutStep < TUT_DONE) { tutStep += 1; store.set(K.tut, tutStep); }
  coach('');

  await renderer.playResult(res);
  sfx.land();

  if (res.levelUp) {
    sfx.level();
    toast(`레벨 ${res.level} · 턴 +${res.bonus} · 바꾸기 +1`);
  }
  if (state.mode === 'duel' && !state.passed && state.score > state.rival.score) {
    state.passed = true;
    persist();
    sfx.win();
    toast(`${rivalName()}의 점수를 넘었어요!`, 2400);
  }
  setBag();
  if (res.won) { finish(); return; }
  if (res.over) { gameOver(); return; }
  if (res.fix) await settle(res.fix);
  locked = false;
  idle();
}

async function swap() {
  if (locked || !state || state.over || activePointer !== null) return;
  if (state.swaps <= 0) {
    sfx.bad();
    toast(Core.itemsAllowed(state) ? '바꾸기를 다 썼어요 · 가방에서 채울 수 있어요' : '바꾸기를 다 썼어요 · 레벨이 오르면 채워져요', 2400);
    return;
  }
  const res = Core.swapTarget(state);
  if (!res) return;
  persist();
  cancelHint();
  sfx.swap();
  sfx.vibrate(16);
  replay($('#btn-swap'), 'flip');
  setTarget(true);
  setSwaps();
  if (res.fix) {
    locked = true;
    await settle(res.fix);
    locked = false;
  }
  idle();
}

// Out of turns: offer one second wind when the player can pay for it, otherwise wrap up.
function gameOver() {
  locked = true;
  disarm();
  cancelHint();
  coach('');
  store.del(K.save(state.mode));
  const canBuy = wallet.beads >= Meta.PRICES.cont;
  if (!Core.canContinue(state) || (!canBuy && !Ads.ready)) { finish(); return; }
  $('#cont-score').textContent = fmt(state.score);
  $('#cont-price').textContent = fmt(Meta.PRICES.cont);
  $('#cont-buy').classList.toggle('poor', !canBuy);
  $('#cont-ad').hidden = !Ads.ready;
  sfx.bad();
  setTimeout(() => openSheet('#sheet-cont'), 450);
}

async function resume() {
  const res = Core.continueGame(state);
  if (!res) return;
  closeSheet();
  persist();
  sfx.level();
  sfx.vibrate([20, 30, 40]);
  setMoves(res.moves, res.moves);
  setBag();
  if (res.fix) await settle(res.fix);
  locked = false;
  idle();
}

function finish() {
  locked = true;
  disarm();
  cancelHint();
  coach('');
  store.del(K.save(state.mode));
  const staged = state.mode === 'stage';
  if (!(staged && state.won)) sfx.over();
  sfx.vibrate([40, 60, 40, 60, 80]);

  // beads: the game itself, then whatever this result adds on top (a stage pays for being cleared instead)
  const earn = Meta.earnFor(state);
  let lines = staged ? [] : [`점수 ${fmt(earn.score)}`];
  if (!staged && earn.missions) lines.push(`미션 ${earn.missions}`);
  let beads = staged ? 0 : earn.total;

  let isBest = false;
  let before = null;
  let after = null;
  let won = false;
  let title = '게임 끝';
  let stars = 0;
  if (staged) {
    $('#over-kicker').textContent = `스테이지 ${state.stage}`;
    if (state.won) {
      won = true;
      stars = state.stars;
      title = '목표 달성!';
      const paid = Meta.clearStage(wallet, state.stage, stars);
      beads = paid.beads;
      lines = paid.lines;
      $('#over-best').textContent = `턴 ${state.moves}개를 남겼어요`;
    } else {
      title = '턴이 모자랐어요';
      $('#over-best').textContent = state.missions.filter((m) => !m.done)
        .map((m) => `${MISSION_TEXT[m.type].short} ${fmt(m.prog)}/${fmt(m.goal)}`).join(' · ');
    }
  } else if (state.mode === 'daily') {
    const daily = store.get(K.daily, {});
    const prev = daily[state.dayKey];
    isBest = prev == null || state.score > prev;
    const best = isBest ? state.score : prev;
    daily[state.dayKey] = best;
    const keys = Object.keys(daily).sort();
    while (keys.length > 30) delete daily[keys.shift()];
    store.set(K.daily, daily);
    if (prev == null) { beads += Meta.BONUS.dailyFirst; lines.push(`첫 도전 ${Meta.BONUS.dailyFirst}`); }
    $('#over-kicker').textContent = `오늘의 퍼즐 · ${state.dayKey}`;
    $('#over-best').textContent = `오늘 최고 ${fmt(best)}점`;
  } else if (state.mode === 'duel') {
    const diff = state.score - state.rival.score;
    won = diff > 0;
    title = won ? '이겼어요!' : diff === 0 ? '비겼어요' : '아쉽게 졌어요';
    const code = state.rival.code;
    if (won && code && !wallet.duels.includes(code)) { // the win bonus pays once per challenge
      wallet.duels = [...wallet.duels, code].slice(-30);
      beads += Meta.BONUS.duelWin;
      lines.push(`승리 ${Meta.BONUS.duelWin}`);
    }
    $('#over-kicker').textContent = `도전 · ${rivalName()} ${fmt(state.rival.score)}점`;
    $('#over-best').textContent = won ? `${fmt(diff)}점 차이로 이겼어요` : diff === 0 ? '점수가 똑같아요' : `${fmt(-diff)}점이 모자랐어요`;
  } else {
    const prev = store.get(K.best, 0);
    isBest = state.score > prev;
    const best = Math.max(prev, state.score);
    store.set(K.best, best);
    before = rankOf(prev);
    after = rankOf(best);
    let bonus = 0;
    for (let i = before.i + 1; i <= after.i; i++) bonus += Meta.BONUS.rankUp * i;
    if (bonus) { beads += bonus; lines.push(`등급 상승 ${bonus}`); }
    $('#over-kicker').textContent = '끝없이';
    $('#over-best').textContent = `최고 점수 ${fmt(best)}점`;
  }
  wallet.games += 1;
  wallet.beads += beads;
  saveWallet();
  sinceBreak += 1;
  lastEarn = beads;
  doubled = false;
  postScore();

  $('#over-title').textContent = title;
  $('#over-badge').hidden = !isBest;
  $('#over-clears').textContent = String(state.clears);
  $('#over-chain').textContent = `${state.bestChain}칸`;
  $('#over-streak').textContent = `${state.bestStreak}번`;
  $('#over-missions').textContent = staged ? `${state.missions.filter((m) => m.done).length}/${state.missions.length}` : `${state.missionsDone}개`;
  $('#over-missions-label').textContent = staged ? '목표' : '미션';
  $('#over-score').textContent = '0';
  $('#over-beads').textContent = `+${fmt(beads)}`;
  $('#over-beads-sub').textContent = lines.join(' · ');
  $('#over-beads').closest('.over-beads').hidden = beads <= 0;
  $('#over-double').hidden = !Ads.ready || beads <= 0;
  const starEls = [...$('#over-stars').children];
  $('#over-stars').hidden = !(staged && state.won);
  starEls.forEach((el) => el.classList.remove('on'));
  if (staged) {
    // a cleared stage leads on to the next one; a failed one is tried again
    $('#over-again').textContent = state.won ? '다음 스테이지' : '다시 도전';
    $('#over-share').textContent = '다시 하기';
    $('#over-share').hidden = !state.won;
  } else {
    $('#over-again').textContent = '다시 하기';
    $('#over-share').hidden = false;
    // a game played without items can be sent on as a challenge
    $('#over-share').textContent = Core.usedAny(state) ? '결과 공유' : '도전장 보내기';
  }

  // the rank bar starts where it stood before this game and grows once the sheet is up
  const rankBox = $('#over-rank');
  rankBox.hidden = !after;
  if (after) {
    const up = after.i > before.i;
    $('#over-rank-name').textContent = after.name;
    $('#over-rank-next').textContent = after.text;
    $('#over-rank-up').hidden = !up;
    $('#over-rank-fill').style.width = up ? '0%' : `${Math.max(4, Math.round(before.frac * 100))}%`;
  }

  const final = state.score;
  if (staged && state.won) {
    renderer.confetti(renderer.w / 2, renderer.h * 0.45, 60);
    replay($('#board-wrap'), 'thump');
  } else renderer.drain();
  setTimeout(() => {
    openSheet('#sheet-over');
    starEls.forEach((el, i) => {
      if (i < stars) setTimeout(() => { el.classList.add('on'); sfx.coin(1); }, 350 + i * 260);
    });
    countUp($('#over-score'), 0, final, 900);
    setTimeout(() => { if (beads > 0) { sfx.coin(4); replay($('#over-beads').parentElement, 'bump'); } }, 950);
    if (won) sfx.win();
    if (after) {
      setTimeout(() => { $('#over-rank-fill').style.width = `${Math.max(4, Math.round(after.frac * 100))}%`; }, 350);
      if (after.i > before.i) setTimeout(() => { sfx.level(); sfx.vibrate([30, 40, 60]); }, 500);
    }
  }, 800);
}

async function share() {
  // inside the store app the page has no public address, so links point at the web game
  const base = (window.ItsemNative && window.ItsemNative.home) || location.origin + location.pathname;
  const clean = !Core.usedAny(state);
  let text;
  let url = base;
  if (clean) {
    // the link carries the board's seed and this score, so a friend starts from the same board
    url = `${base}?c=${Meta.encodeDuel({ seed: state.seed, score: state.score, name: settings.name })}`;
    const from = settings.name ? `${settings.name}의 ` : '';
    text = `${from}잇셈 도전장 · ${fmt(state.score)}점\n같은 판에서 시작해 이 점수를 넘어 보세요`;
  } else {
    const title = state.mode === 'daily' ? `잇셈 오늘의 퍼즐 ${state.dayKey}` : '잇셈';
    text = `${title}\n${fmt(state.score)}점 · 가장 긴 연결 ${state.bestChain}칸 · 최고 연속 ${state.bestStreak}번 · 미션 ${state.missionsDone}개`;
  }
  if (navigator.share) {
    try { await navigator.share({ title: '잇셈', text, url }); return; }
    catch (err) { if (err && err.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    toast(clean ? '도전장 링크를 복사했어요' : '결과를 복사했어요');
  } catch {
    toast('이 기기에서는 공유할 수 없어요');
  }
}

// ---------- shop ----------

const shopItemEls = {};
for (const kind of Meta.SHOP) {
  const el = itemRow(kind);
  el.addEventListener('click', () => {
    sfx.unlock();
    if (!Meta.buyItem(wallet, kind)) {
      sfx.bad();
      toast(`구슬이 ${fmt(Meta.PRICES[kind] - wallet.beads)}개 모자라요`);
      return;
    }
    sfx.buy();
    saveWallet();
    paintShop();
    replay(el.querySelector('.item-ic'), 'bump');
  });
  $('#shop-items').appendChild(el);
  shopItemEls[kind] = el;
}

let confirmTheme = null; // a tile theme or a line colour costs a lot, so it takes two taps
let confirmThemeTimer = 0;

function pickTheme(t) {
  if (wallet.theme === t.id) return;
  if (wallet.themes.includes(t.id)) {
    Meta.setTheme(wallet, t.id);
    sfx.swap();
  } else if (wallet.beads < t.price) {
    sfx.bad();
    toast(`구슬이 ${fmt(t.price - wallet.beads)}개 모자라요`);
    return;
  } else if (confirmTheme !== t.id) {
    confirmTheme = t.id;
    clearTimeout(confirmThemeTimer);
    confirmThemeTimer = setTimeout(() => { confirmTheme = null; paintShop(); }, 3000);
    sfx.tap();
    paintShop();
    return;
  } else {
    Meta.buyTheme(wallet, t.id);
    Meta.setTheme(wallet, t.id);
    sfx.buy();
    toast(`${t.name} 타일 색으로 바꿨어요`);
  }
  confirmTheme = null;
  saveWallet();
  applySettings();
  paintShop();
}

// Line colours work like tile themes: owned ones switch at once, new ones take two taps.
function pickLine(t) {
  const tag = `line:${t.id}`;
  if (wallet.line === t.id) return;
  if (wallet.lines.includes(t.id)) {
    Meta.setLine(wallet, t.id);
    sfx.swap();
  } else if (wallet.beads < t.price) {
    sfx.bad();
    toast(`구슬이 ${fmt(t.price - wallet.beads)}개 모자라요`);
    return;
  } else if (confirmTheme !== tag) {
    confirmTheme = tag;
    clearTimeout(confirmThemeTimer);
    confirmThemeTimer = setTimeout(() => { confirmTheme = null; paintShop(); }, 3000);
    sfx.tap();
    paintShop();
    return;
  } else {
    Meta.buyLine(wallet, t.id);
    Meta.setLine(wallet, t.id);
    sfx.buy();
    toast(`${t.name} 선으로 바꿨어요`);
  }
  confirmTheme = null;
  saveWallet();
  applySettings();
  paintShop();
}

function paintShop() {
  paintBeads();
  for (const kind of Meta.SHOP) {
    const el = shopItemEls[kind];
    el.querySelector('.item-text span').textContent = `${Meta.ITEMS[kind].desc} · ${wallet.inv[kind]}개 있어요`;
    const act = el.querySelector('.item-act');
    act.innerHTML = beadHtml(Meta.PRICES[kind]);
    act.classList.toggle('poor', wallet.beads < Meta.PRICES[kind]);
  }
  const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const box = $('#shop-themes');
  box.innerHTML = '';
  for (const t of Meta.THEMES) {
    const owned = wallet.themes.includes(t.id);
    const using = wallet.theme === t.id;
    const el = document.createElement('button');
    el.className = 'item-row';
    const chips = THEME_RAMPS[t.id][mode].ramp.map((c) => `<i style="background:${c}"></i>`).join('');
    el.innerHTML = `<span class="swatches">${chips}</span><span class="item-text"><b></b><span></span></span><span class="item-act"></span>`;
    el.querySelector('b').textContent = t.name;
    el.querySelector('.item-text span').textContent = using ? '지금 쓰는 색이에요' : owned ? '가지고 있어요' : '숫자 타일 색이 바뀌어요';
    const act = el.querySelector('.item-act');
    if (using) { act.textContent = '쓰는 중'; act.classList.add('plain'); }
    else if (owned) { act.textContent = '쓰기'; act.classList.add('go'); }
    else if (confirmTheme === t.id) { act.textContent = '한 번 더 눌러 사기'; act.classList.add('go'); }
    else { act.innerHTML = beadHtml(t.price); act.classList.toggle('poor', wallet.beads < t.price); }
    el.addEventListener('click', () => { sfx.unlock(); pickTheme(t); });
    box.appendChild(el);
  }
  const lines = $('#shop-lines');
  lines.innerHTML = '';
  for (const t of Meta.LINES) {
    const owned = wallet.lines.includes(t.id);
    const using = wallet.line === t.id;
    const el = document.createElement('button');
    el.className = 'item-row';
    el.innerHTML = `<span class="swatches line"><i style="background:${LINE_COLORS[t.id][mode][0]}"></i></span><span class="item-text"><b></b><span></span></span><span class="item-act"></span>`;
    el.querySelector('b').textContent = t.name;
    el.querySelector('.item-text span').textContent = using ? '지금 쓰는 선이에요' : owned ? '가지고 있어요' : '숫자를 잇는 선 색이 바뀌어요';
    const act = el.querySelector('.item-act');
    if (using) { act.textContent = '쓰는 중'; act.classList.add('plain'); }
    else if (owned) { act.textContent = '쓰기'; act.classList.add('go'); }
    else if (confirmTheme === `line:${t.id}`) { act.textContent = '한 번 더 눌러 사기'; act.classList.add('go'); }
    else { act.innerHTML = beadHtml(t.price); act.classList.toggle('poor', wallet.beads < t.price); }
    el.addEventListener('click', () => { sfx.unlock(); pickLine(t); });
    lines.appendChild(el);
  }
  const pay = $('#shop-pay');
  pay.hidden = !Pay.ready;
  $('#shop-pay-head').hidden = !Pay.ready;
  pay.innerHTML = '';
  for (const p of Pay.ready ? Meta.PRODUCTS : []) {
    const owned = p.once && wallet.owned.includes(p.id);
    const el = document.createElement('button');
    el.className = 'item-row';
    const n = Meta.PRODUCTS.filter((x) => !x.once).indexOf(p) + 1;
    const pic = p.once
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="12" rx="3" /><path d="M5 19L19 5" /></svg>'
      : `<span class="stack">${'<i class="bead"></i>'.repeat(n + 1)}</span>`;
    el.innerHTML = `<span class="pay-ic">${pic}</span><span class="item-text"><b></b><span></span></span><span class="item-act"></span>`;
    el.querySelector('b').textContent = p.name;
    el.querySelector('.item-text span').textContent = p.desc;
    const act = el.querySelector('.item-act');
    if (owned) { act.textContent = '가지고 있어요'; act.classList.add('plain'); }
    else { act.textContent = Pay.price(p.id) || `${fmt(p.won)}원`; act.classList.add('cash'); }
    el.addEventListener('click', () => { sfx.unlock(); sfx.tap(); if (!owned) buy(p); });
    pay.appendChild(el);
  }
  const ad = $('#shop-ad');
  const left = Meta.adLeft(wallet, Core.todayKey());
  ad.hidden = !Ads.ready;
  ad.classList.toggle('poor', left <= 0);
  ad.textContent = left > 0 ? `광고 보고 구슬 ${Meta.AD.beads}개 받기 · 오늘 ${left}번 남음` : '오늘 광고 보상을 다 받았어요';
}

// A real-money product. The store takes the money; the wallet is paid only for a finished purchase.
async function buy(p) {
  const res = await Pay.buy(p.id);
  if (!res) return;
  if (!Meta.grant(wallet, p.id, res.order)) return;
  saveWallet();
  paintShop();
  sfx.coin(6);
  paintBeads(true);
  toast(p.once ? `${p.name}를 샀어요 · 구슬 ${fmt(p.beads)}개도 받았어요` : `구슬 ${fmt(p.beads)}개를 받았어요`, 2600);
}

// ---------- the daily draw ----------

function prizeHtml(p) {
  if (p.item) return `${ICONS[p.item]}<em>${Meta.ITEMS[p.item].name}</em>`;
  return `<i class="bead"></i><b>${fmt(p.beads)}</b>`;
}
const prizeText = (p) => (p.item ? `${Meta.ITEMS[p.item].name} 아이템 1개` : `구슬 ${fmt(p.beads)}개`);

function paintDraw() {
  const left = Meta.drawLeft(wallet, Core.todayKey());
  const shown = !!draw && draw.picked >= 0;
  const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const look = THEME_RAMPS[wallet.theme][mode]; // the tiles lie face down in the player's own tile colours
  [...$('#draw-tiles').children].forEach((el, i) => {
    const back = el.querySelector('.back');
    back.style.background = look.ramp[i + 2];
    back.style.color = look.rampText[i + 2];
    el.classList.toggle('up', shown);
    el.classList.toggle('mine', shown && draw.picked === i);
    if (shown) el.querySelector('.face').innerHTML = prizeHtml(draw.prizes[i]);
  });
  $('#draw-tiles').classList.toggle('off', !shown && !left.pick);
  $('#draw-sub').textContent = shown ? `${prizeText(draw.prizes[draw.picked])}를 받았어요.`
    : left.pick ? '타일 하나를 골라 뒤집으세요.'
      : '오늘 뽑기는 다 했어요. 내일 다시 엎어 둘게요.';
  const ad = $('#draw-ad');
  ad.hidden = !Ads.ready || left.pick || left.ad <= 0;
  ad.textContent = `광고 보고 한 번 더 · 오늘 ${left.ad}번 남음`;
  $('#btn-draw').classList.toggle('has', left.pick);
}

function openDraw() {
  if (!draw || draw.picked >= 0) draw = Meta.drawLeft(wallet, Core.todayKey()).pick ? { prizes: Meta.rollDraw(), picked: -1 } : null;
  paintDraw();
  openSheet('#sheet-draw');
}

function pickDraw(i) {
  if (!draw || draw.picked >= 0) return;
  const got = Meta.claimDraw(wallet, Core.todayKey(), draw.prizes[i]);
  if (!got) { paintDraw(); return; }
  draw.picked = i;
  saveWallet();
  paintDraw();
  sfx.coin(got.item ? 3 : 5);
  sfx.vibrate([14, 30, 20]);
  setTimeout(() => paintBeads(true), 400);
}

// ---------- online ranking ----------

const LB_SUB = {
  daily: () => { const d = new Date(); return `${d.getMonth() + 1}월 ${d.getDate()}일 · 모두 같은 판에서 겨뤄요`; },
  endless: () => '아이템 없이 끝낸 판의 최고 점수예요',
  stage: () => '스테이지에서 모은 별이 많은 순서예요',
};
const LB_JOIN = {
  daily: '오늘의 퍼즐을 끝내면 순위에 올라요',
  endless: '끝없이를 아이템 없이 끝내면 순위에 올라요',
  stage: '스테이지를 깨면 순위에 올라요',
};
const LB_NAME = { daily: '오늘', endless: '끝없이', stage: '스테이지' };

let lbTab = 'daily';
let lbCall = 0;
let lbBack = null; // the sheet to go back to when the ranking was opened from it

function lbRow(board, r, mine) {
  const li = document.createElement(mine ? 'div' : 'li');
  li.className = `lb-row${r.rank <= 3 ? ` r${r.rank}` : ''}${r.me || mine ? ' me' : ''}`;
  li.style.animationDelay = `${Math.min(12, r.rank - 1) * 28}ms`;
  const rank = document.createElement('span');
  rank.className = 'lb-rank';
  rank.textContent = String(r.rank);
  const name = document.createElement('span');
  name.className = `lb-name${r.name ? '' : ' anon'}`;
  name.textContent = r.name || '익명'; // names come from other players: text only, never markup
  if (r.me || mine) name.appendChild(document.createElement('em')).textContent = '나';
  const score = document.createElement('span');
  score.className = 'lb-score';
  if (board === 'stage') {
    score.innerHTML = '<i class="star-ic"></i>';
    score.append(fmt(r.score));
    score.appendChild(document.createElement('small')).textContent = `${fmt(r.extra)}단계`;
  } else score.textContent = fmt(r.score);
  li.append(rank, name, score);
  return li;
}

async function loadBoard(tab) {
  lbTab = tab;
  for (const b of $('#lb-tabs').children) b.setAttribute('aria-checked', String(b.dataset.v === tab));
  $('#lb-sub').textContent = LB_SUB[tab]();
  $('#lb-total').textContent = '';
  $('#lb-mine').hidden = true;
  const list = $('#lb-list');
  list.innerHTML = '<li class="lb-row ghost"><span>0</span></li>'.repeat(5);
  const call = ++lbCall;
  const data = await Online.top(tab, Core.todayKey());
  if (call !== lbCall) return; // another tab was picked meanwhile
  list.innerHTML = '';
  const note = (text) => { const li = document.createElement('li'); li.className = 'lb-empty'; li.textContent = text; list.appendChild(li); };
  if (!data) { note('순위를 불러오지 못했어요.\n연결을 확인하고 다시 눌러 주세요.'); return; }
  $('#lb-total').textContent = data.total ? `${fmt(data.total)}명` : '';
  if (!data.top.length) note('아직 기록이 없어요.\n첫 기록을 남겨 보세요.');
  for (const r of data.top) list.appendChild(lbRow(tab, r, false));
  const mine = $('#lb-mine');
  mine.innerHTML = '';
  if (data.me && !data.top.some((r) => r.me)) { // further down than the list goes
    mine.appendChild(lbRow(tab, { ...data.me, name: settings.name }, true));
    mine.hidden = false;
  } else if (!data.me) {
    mine.appendChild(document.createElement('p')).textContent = LB_JOIN[tab];
    mine.hidden = false;
  }
}

function openBoard(tab, back = null) {
  lbBack = back;
  $('#lb-name').value = settings.name;
  openSheet('#sheet-lb');
  loadBoard(tab);
}

function closeBoard() {
  const back = lbBack;
  lbBack = null;
  if (back && state && state.over) openSheet(back); else closeSheet(); // back to the result it was opened from
}

// Sends the finished game off to be checked, and shows where it landed once the answer is back.
function postScore() {
  const btn = $('#over-lb');
  btn.hidden = true;
  const board = Online.ready ? Online.boardOf(state) : null;
  if (!board) return;
  const game = state;
  Online.submit(game, settings.name).then((r) => {
    if (!r || !r.me || state !== game) return;
    btn.dataset.v = board;
    btn.textContent = `${LB_NAME[board]} 순위 ${fmt(r.me.rank)}위 · ${fmt(r.total)}명 중`;
    btn.hidden = false;
  });
}

function setName(value) {
  const name = Meta.cleanName(value);
  $('#set-name').value = name;
  $('#lb-name').value = name;
  if (name === settings.name) return;
  settings.name = name;
  store.set(K.settings, settings);
  if (!Online.ready) return;
  Online.rename(name).then((ok) => { if (ok && openSheetEl && openSheetEl.id === 'sheet-lb') loadBoard(lbTab); });
}

// ---------- attendance ----------

function maybeAttend() {
  if (openSheetEl || wallet.games < 1) return; // the first visit goes straight to the game
  const a = Meta.attendance(wallet, Core.todayKey(), yesterdayKey());
  if (!a.due) return;
  const track = $('#attend-track');
  track.innerHTML = '';
  Meta.ATTEND.forEach((r, i) => {
    const el = document.createElement('div');
    el.className = `attend-day${i + 1 < a.day ? ' got' : i + 1 === a.day ? ' today' : ''}`;
    el.innerHTML = `<span>${i + 1}일</span><i class="bead"></i><b>${r.beads}</b><em>${r.item ? Meta.ITEMS[r.item].name : ''}</em>`;
    track.appendChild(el);
  });
  $('#attend-x2').hidden = !Ads.ready;
  $('#attend-sub').textContent = a.day > 1 ? `${a.day}일째 이어서 왔어요. 하루도 빠지지 않으면 보상이 커져요.` : '하루도 빠지지 않으면 보상이 점점 커져요.';
  openSheet('#sheet-attend');
}

// ---------- challenges ----------

// A challenge arrives as ?c=... on the address. It is read once and then taken off the address bar.
function readChallenge() {
  const m = /[?&]c=([^&#]*)/.exec(location.search);
  if (!m) return null;
  try { history.replaceState(null, '', location.pathname); } catch { /* not allowed here */ }
  const d = Meta.decodeDuel(m[1]);
  return d ? { ...d, code: Meta.encodeDuel(d) } : null;
}

function offerDuel(d) {
  duel = d;
  $('#duel-title').textContent = `${d.name || '친구'}의 ${fmt(d.score)}점`;
  openSheet('#sheet-duel');
}

// ---------- buttons ----------

function tap(sel, fn) {
  $(sel).addEventListener('click', () => { sfx.unlock(); sfx.tap(); fn(); });
}

function openMenu(inGame) {
  if (armed) arm(false);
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
  const save = loadSave('stage');
  if (save) { state = save; enterGame(); } else startGame('stage', wallet.stage);
});
tap('#btn-endless', () => {
  const save = loadSave('classic');
  if (save) { state = save; enterGame(); } else startGame('classic');
});
tap('#btn-stages', () => {
  const grid = $('#stage-grid');
  grid.innerHTML = '';
  for (let n = 1; n <= wallet.stage; n++) {
    const el = document.createElement('button');
    const got = wallet.stars[n - 1] || 0;
    el.className = `stage-cell${n === wallet.stage ? ' now' : ''}`;
    el.innerHTML = `${n}<span class="dots">${[1, 2, 3].map((k) => `<i${k <= got ? ' class="on"' : ''}></i>`).join('')}</span>`;
    el.setAttribute('aria-label', `스테이지 ${n}, 별 ${got}개`);
    el.addEventListener('click', () => { sfx.unlock(); sfx.tap(); startGame('stage', n); });
    grid.appendChild(el);
  }
  $('#stages-stars').textContent = String(Meta.starTotal(wallet));
  openSheet('#sheet-stages');
  const sheet = $('#sheet-stages');
  sheet.scrollTop = sheet.scrollHeight; // the newest stage is at the bottom
});
tap('#stages-close', closeSheet);
tap('#btn-daily', () => {
  const save = loadSave('daily');
  if (save) { state = save; enterGame(); } else startGame('daily');
});
tap('#btn-how', () => openSheet('#sheet-how'));
tap('#home-settings', () => openMenu(false));
tap('#btn-pause', () => { if (!locked || (state && state.over)) openMenu(true); });
tap('#menu-how', () => openSheet('#sheet-how'));
tap('#btn-shop', () => { confirmTheme = null; paintShop(); openSheet('#sheet-shop'); });
tap('#shop-close', closeSheet);
tap('#shop-ad', async () => {
  const today = Core.todayKey();
  if (Meta.adLeft(wallet, today) <= 0) { toast('내일 다시 받을 수 있어요'); return; }
  if (!(await watch('beads'))) return;
  const got = Meta.claimAd(wallet, today);
  saveWallet();
  paintShop();
  sfx.coin(4);
  toast(`구슬 ${got}개를 받았어요`);
});
tap('#items-close', closeSheet);
tap('#aim', () => arm(false));
tap('#cont-buy', () => {
  if (!Core.canContinue(state)) return;
  if (!Meta.spend(wallet, Meta.PRICES.cont)) {
    sfx.bad();
    toast(`구슬이 ${fmt(Meta.PRICES.cont - wallet.beads)}개 모자라요`);
    return;
  }
  saveWallet();
  resume();
});
tap('#cont-ad', async () => {
  if (!Core.canContinue(state)) return;
  if (await watch('continue')) resume();
});
tap('#cont-no', () => { if (Core.canContinue(state)) { closeSheet(); finish(); } });
tap('#over-double', async () => {
  if (doubled || lastEarn <= 0) return;
  if (!(await watch('double'))) return;
  if (doubled) return;
  doubled = true;
  wallet.beads += lastEarn;
  saveWallet();
  $('#over-beads').textContent = `+${fmt(lastEarn * 2)}`;
  $('#over-double').hidden = true;
  sfx.coin(6);
  replay($('#over-beads').parentElement, 'bump');
});
function claimAttend(double) {
  const got = Meta.claimAttendance(wallet, Core.todayKey(), yesterdayKey(), double);
  closeSheet();
  if (!got) return;
  saveWallet();
  paintBeads(true);
  sfx.coin(double ? 7 : 5);
  const item = got.reward.item ? ` · ${Meta.ITEMS[got.reward.item].name} 아이템 1개` : '';
  toast(`구슬 ${got.beads}개${item}를 받았어요`, 2600);
}
tap('#attend-claim', () => claimAttend(false));
tap('#attend-x2', async () => { if (await watch('attend')) claimAttend(true); });
tap('#btn-draw', openDraw);
tap('#draw-close', closeSheet);
tap('#draw-ad', async () => {
  const today = Core.todayKey();
  const left = Meta.drawLeft(wallet, today);
  if (left.pick || left.ad <= 0) return;
  if (!(await watch('draw'))) return;
  if (!Meta.openDraw(wallet, today)) return;
  saveWallet();
  draw = null;
  paintDraw(); // the tiles turn face down again before the new ones are dealt
  setTimeout(() => { draw = { prizes: Meta.rollDraw(), picked: -1 }; paintDraw(); }, 60);
});
[...$('#draw-tiles').children].forEach((el, i) => {
  el.addEventListener('click', () => { sfx.unlock(); pickDraw(i); });
});
tap('#duel-go', () => {
  if (!duel) { closeSheet(); return; }
  const save = loadSave('duel');
  if (save && save.seed === duel.seed && save.rival.score === duel.score) { state = save; enterGame(); } else startGame('duel');
});
tap('#duel-no', closeSheet);
$('#btn-items').addEventListener('click', () => {
  sfx.unlock();
  if (!state || state.over || locked) return;
  sfx.tap();
  if (!Core.itemsAllowed(state)) { toast('오늘의 퍼즐과 도전은 아이템 없이 겨뤄요', 2400); return; }
  if (armed) { arm(false); return; }
  paintItems();
  paintBeads();
  openSheet('#sheet-items');
});

$('#btn-hint').addEventListener('click', () => { sfx.unlock(); payHint(); });

for (const el of [$('#set-name'), $('#lb-name')]) {
  el.value = settings.name;
  el.addEventListener('change', () => setName(el.value));
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur(); });
}
$('#btn-lb').hidden = !Online.ready;
$('#how-lb').hidden = !Online.ready;
tap('#btn-lb', () => openBoard(lbTab));
tap('#lb-close', closeBoard);
tap('#over-lb', () => openBoard($('#over-lb').dataset.v || 'daily', '#sheet-over'));
for (const b of $('#lb-tabs').children) {
  b.addEventListener('click', () => { sfx.unlock(); sfx.tap(); loadBoard(b.dataset.v); });
}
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
  startGame(state.mode, state.stage || 0);
});
tap('#over-again', () => leave(() => {
  if (state.mode === 'stage') startGame('stage', state.won ? state.stage + 1 : state.stage);
  else startGame(state.mode);
}));
tap('#over-home', () => leave(goHome));
tap('#over-share', () => { if (state.mode === 'stage') leave(() => startGame('stage', state.stage)); else share(); });
tap('#set-sound', () => { settings.sound = !settings.sound; saveSettings(); Ads.sound(settings.sound); sfx.tap(); });
tap('#set-haptic', () => { settings.haptic = !settings.haptic; saveSettings(); sfx.vibrate(20); });
for (const b of $('#set-theme').children) {
  b.addEventListener('click', () => { settings.theme = b.dataset.v; saveSettings(); });
}
$('#btn-swap').addEventListener('click', () => { sfx.unlock(); swap(); });

// Closing a sheet from outside it. The ranking goes back to the result it was opened from.
function dismiss() {
  if (!openSheetEl || STICKY.has(openSheetEl.id)) return;
  if (openSheetEl.id === 'sheet-lb') closeBoard(); else closeSheet();
}

$('#scrim').addEventListener('click', dismiss);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismiss(); });

// ---------- boot ----------

function resizeAll() {
  renderer.resize();
  demo.resize();
}

window.addEventListener('resize', resizeAll);
window.addEventListener('orientationchange', () => setTimeout(resizeAll, 150));
if (darkQuery && darkQuery.addEventListener) darkQuery.addEventListener('change', applySettings);
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

applySettings();
refreshHome();
runDemo();

Online.flush(settings.name); // scores that could not be sent last time
Pay.owned().then((ids) => { if (Meta.restore(wallet, ids)) saveWallet(); }); // bought on another device

const incoming = readChallenge();
if (incoming) offerDuel(incoming); else maybeAttend();

// When this page is hosted as a Claude artifact, a republish reloads it: hand the game in progress across.
const hot = window.claude && window.claude.hot;
if (hot && typeof hot.snapshot === 'function') {
  hot.snapshot(() => (state && !state.over && $('#game').classList.contains('is-active') ? { game: state } : {}));
}
if (hot && typeof hot.ready === 'function') {
  hot.ready((data) => {
    let game = null;
    try { game = Core.migrate(data && data.game); } catch { game = null; }
    if (playable(game)) { state = game; enterGame(); }
  });
}

const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
if ('serviceWorker' in navigator && location.protocol === 'https:' && !local) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
