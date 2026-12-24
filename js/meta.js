// meta.js — everything that outlives a single game: beads, the shop, attendance, challenge links.
// Pure logic with no DOM, so Node can test it.

export const PRICES = { hammer: 90, shuffle: 60, turns: 120, swap: 40, hint: 15, cont: 150 };

export const ITEMS = {
  hammer: { name: '망치', desc: '타일 하나를 골라 깨요' },
  shuffle: { name: '섞기', desc: '판 전체를 다시 섞어요' },
  turns: { name: '턴 +3', desc: '남은 턴을 3 늘려요' },
  swap: { name: '바꾸기 +1', desc: '목표 바꾸기를 1번 채워요' },
  hint: { name: '힌트', desc: '가장 길게 이을 길을 보여 줘요' },
};

// the order the shop lists them in; the hint is not used from the bag but from its own button
export const SHOP = ['hint', 'shuffle', 'hammer', 'turns', 'swap'];

export const THEMES = [
  { id: 'default', name: '기본', price: 0 },
  { id: 'forest', name: '숲', price: 500 },
  { id: 'sand', name: '모래', price: 500 },
  { id: 'blossom', name: '벚꽃', price: 800 },
  { id: 'sea', name: '밤바다', price: 800 },
];

// the colour of the line a chain is drawn with
export const LINES = [
  { id: 'ink', name: '먹색', price: 0 },
  { id: 'sky', name: '하늘', price: 300 },
  { id: 'grape', name: '포도', price: 300 },
  { id: 'mint', name: '민트', price: 300 },
];

// seven days in a row, then the track starts over
export const ATTEND = [
  { beads: 30 },
  { beads: 40, item: 'hint' },
  { beads: 50, item: 'shuffle' },
  { beads: 60, item: 'hint' },
  { beads: 80, item: 'hammer' },
  { beads: 100, item: 'swap' },
  { beads: 200, item: 'turns' },
];

export const AD = { beads: 50, perDay: 3 };
export const BONUS = { dailyFirst: 50, duelWin: 30, rankUp: 100 };

export function newWallet() {
  return {
    v: 1,
    beads: 100,
    inv: { hammer: 1, shuffle: 1, turns: 1, swap: 1, hint: 3 },
    themes: ['default'],
    theme: 'default',
    lines: ['ink'],
    line: 'ink',
    day: null,   // last day attendance was claimed
    run: 0,      // position on the seven-day track
    adDay: null,
    adN: 0,
    x2Day: null,   // the day the attendance reward was doubled with an ad
    drawDay: null, // the daily draw: the day these counts belong to
    drawFree: 0,   // free picks taken that day
    drawAd: 0,     // extra picks opened with an ad that day
    drawOpen: false, // an extra pick that was opened and not taken yet
    owned: [],     // paid products that are bought once and kept
    orders: [],    // purchases already paid out, so none pays twice
    games: 0,    // finished games, any mode
    duels: [],   // challenge codes already won, so the bonus pays once each
    stage: 1,    // the furthest stage that is open
    stars: [],   // best stars per stage; stars[0] is stage 1
  };
}

const whole = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

// Whatever is in storage becomes a wallet with every field in range.
export function loadWallet(raw) {
  const w = newWallet();
  if (!raw || typeof raw !== 'object') return w;
  w.beads = whole(raw.beads);
  // an item this wallet has never heard of keeps the starting amount, so older players get it too
  for (const k of Object.keys(w.inv)) if (raw.inv && k in raw.inv) w.inv[k] = whole(raw.inv[k]);
  const known = THEMES.map((t) => t.id);
  if (Array.isArray(raw.themes)) w.themes = known.filter((id) => id === 'default' || raw.themes.includes(id));
  w.theme = w.themes.includes(raw.theme) ? raw.theme : 'default';
  if (Array.isArray(raw.lines)) w.lines = LINES.map((t) => t.id).filter((id) => id === 'ink' || raw.lines.includes(id));
  w.line = w.lines.includes(raw.line) ? raw.line : 'ink';
  w.day = typeof raw.day === 'string' ? raw.day : null;
  w.run = Math.min(ATTEND.length, whole(raw.run));
  w.adDay = typeof raw.adDay === 'string' ? raw.adDay : null;
  w.adN = whole(raw.adN);
  w.x2Day = typeof raw.x2Day === 'string' ? raw.x2Day : null;
  w.drawDay = typeof raw.drawDay === 'string' ? raw.drawDay : null;
  w.drawFree = Math.min(DRAW.free, whole(raw.drawFree));
  w.drawAd = Math.min(DRAW.adPerDay, whole(raw.drawAd));
  w.drawOpen = raw.drawOpen === true;
  if (Array.isArray(raw.owned)) w.owned = PRODUCTS.filter((p) => p.once && raw.owned.includes(p.id)).map((p) => p.id);
  if (Array.isArray(raw.orders)) w.orders = raw.orders.filter((x) => typeof x === 'string').slice(-ORDER_KEEP);
  w.games = whole(raw.games);
  if (Array.isArray(raw.duels)) w.duels = raw.duels.filter((x) => typeof x === 'string').slice(-30);
  w.stage = Math.max(1, whole(raw.stage));
  if (Array.isArray(raw.stars)) w.stars = raw.stars.slice(0, w.stage).map((x) => Math.min(3, whole(x)));
  return w;
}

// Beads for a finished game: 1 per 200 points and 3 per mission.
export function earnFor(game) {
  const score = Math.floor(whole(game.score) / 200);
  const missions = 3 * whole(game.missionsDone);
  return { score, missions, total: score + missions };
}

// ---------- stages ----------

export const STAGE_PAY = { first: 20, star: 10, again: 3, tenth: 50 };

export const starTotal = (wallet) => wallet.stars.reduce((a, b) => a + (b || 0), 0);

// Records a cleared stage and says what it pays (the caller adds the beads):
// the first clear, each star not held before, every tenth stage.
export function clearStage(wallet, n, stars) {
  const had = wallet.stars[n - 1] || 0;
  const lines = [];
  let beads = 0;
  if (!had) {
    beads += STAGE_PAY.first;
    lines.push(`첫 완료 ${STAGE_PAY.first}`);
    if (n % 10 === 0) { beads += STAGE_PAY.tenth; lines.push(`${n}단계 돌파 ${STAGE_PAY.tenth}`); }
  }
  if (stars > had) {
    beads += STAGE_PAY.star * (stars - had);
    lines.push(`별 ${stars - had}개 ${STAGE_PAY.star * (stars - had)}`);
    for (let i = wallet.stars.length; i < n - 1; i++) wallet.stars[i] = 0;
    wallet.stars[n - 1] = stars;
  }
  if (!beads) { beads = STAGE_PAY.again; lines.push(`다시 완료 ${STAGE_PAY.again}`); }
  wallet.stage = Math.max(wallet.stage, n + 1);
  return { beads, lines, first: !had, best: Math.max(had, stars) };
}

// ---------- attendance ----------

export function attendance(wallet, today, yesterday) {
  if (wallet.day === today) return { due: false, day: Math.max(1, wallet.run) };
  const day = wallet.day === yesterday ? (wallet.run % ATTEND.length) + 1 : 1;
  return { due: true, day };
}

// `double` is the reward for watching an ad first: the beads pay twice, the item once.
export function claimAttendance(wallet, today, yesterday, double = false) {
  const a = attendance(wallet, today, yesterday);
  if (!a.due) return null;
  const reward = ATTEND[a.day - 1];
  const beads = reward.beads * (double ? 2 : 1);
  wallet.day = today;
  wallet.run = a.day;
  wallet.beads += beads;
  if (double) wallet.x2Day = today;
  if (reward.item) wallet.inv[reward.item] += 1;
  return { day: a.day, reward, beads };
}

// ---------- spending ----------

export function spend(wallet, n) {
  if (!(n >= 0) || wallet.beads < n) return false;
  wallet.beads -= n;
  return true;
}

export function buyItem(wallet, kind) {
  if (!(kind in wallet.inv) || !spend(wallet, PRICES[kind])) return false;
  wallet.inv[kind] += 1;
  return true;
}

// Takes one from the inventory, or buys one on the spot when there is none.
export function takeItem(wallet, kind) {
  if (!(kind in wallet.inv)) return null;
  if (wallet.inv[kind] > 0) { wallet.inv[kind] -= 1; return 'inv'; }
  return spend(wallet, PRICES[kind]) ? 'bought' : null;
}

export function buyTheme(wallet, id) {
  const t = THEMES.find((x) => x.id === id);
  if (!t || wallet.themes.includes(id) || !spend(wallet, t.price)) return false;
  wallet.themes.push(id);
  return true;
}

export function setTheme(wallet, id) {
  if (!wallet.themes.includes(id)) return false;
  wallet.theme = id;
  return true;
}

export function buyLine(wallet, id) {
  const t = LINES.find((x) => x.id === id);
  if (!t || wallet.lines.includes(id) || !spend(wallet, t.price)) return false;
  wallet.lines.push(id);
  return true;
}

export function setLine(wallet, id) {
  if (!wallet.lines.includes(id)) return false;
  wallet.line = id;
  return true;
}

// ---------- rewarded ads ----------

export function adLeft(wallet, today) {
  return wallet.adDay === today ? Math.max(0, AD.perDay - wallet.adN) : AD.perDay;
}

export function claimAd(wallet, today) {
  if (adLeft(wallet, today) <= 0) return 0;
  if (wallet.adDay !== today) { wallet.adDay = today; wallet.adN = 0; }
  wallet.adN += 1;
  wallet.beads += AD.beads;
  return AD.beads;
}

// ---------- the daily draw ----------
// Three tiles lie face down and the player turns one over. One pick a day is free; an ad opens another.

export const DRAW = { free: 1, adPerDay: 2 };
export const DRAW_TABLE = [
  { beads: 20, w: 30 },
  { beads: 30, w: 25 },
  { beads: 50, w: 18 },
  { beads: 80, w: 8 },
  { beads: 150, w: 3 },
  { item: 'hint', w: 8 },
  { item: 'shuffle', w: 4 },
  { item: 'swap', w: 3 },
  { item: 'hammer', w: 1 },
];

function drawToday(wallet, today) {
  if (wallet.drawDay === today) return;
  wallet.drawDay = today;
  wallet.drawFree = 0;
  wallet.drawAd = 0;
}

export function drawLeft(wallet, today) {
  const same = wallet.drawDay === today;
  const free = same ? Math.max(0, DRAW.free - wallet.drawFree) : DRAW.free;
  const ad = same ? Math.max(0, DRAW.adPerDay - wallet.drawAd) : DRAW.adPerDay;
  return { free, ad, open: wallet.drawOpen, pick: wallet.drawOpen || free > 0 };
}

// Three different prizes, picked by weight. `rand` returns a number in [0, 1).
export function rollDraw(rand = Math.random) {
  const pool = DRAW_TABLE.map((p) => ({ ...p }));
  const out = [];
  while (out.length < 3) {
    let at = rand() * pool.reduce((sum, p) => sum + p.w, 0);
    let i = 0;
    while (i < pool.length - 1 && at >= pool[i].w) { at -= pool[i].w; i += 1; }
    const [p] = pool.splice(i, 1);
    out.push(p.item ? { item: p.item } : { beads: p.beads });
  }
  return out;
}

// An ad was watched to the end: one more pick is waiting, and it keeps until it is taken.
export function openDraw(wallet, today) {
  drawToday(wallet, today);
  if (wallet.drawOpen || wallet.drawAd >= DRAW.adPerDay) return false;
  wallet.drawAd += 1;
  wallet.drawOpen = true;
  return true;
}

export function claimDraw(wallet, today, prize) {
  drawToday(wallet, today);
  const known = prize && DRAW_TABLE.some((p) => (p.item ? p.item === prize.item : p.beads === prize.beads));
  if (!known) return null;
  if (wallet.drawOpen) wallet.drawOpen = false;
  else if (wallet.drawFree < DRAW.free) wallet.drawFree += 1;
  else return null;
  if (prize.item) wallet.inv[prize.item] += 1; else wallet.beads += prize.beads;
  return prize;
}

// ---------- ads between games ----------
// A full-screen ad may come up when the player leaves a result, but never early in a first visit,
// never twice close together and never right after an ad the player chose to watch.

export const BREAK = { firstGames: 3, every: 3, gapMs: 150000 };

// `since` counts games finished since the last one, `at` is when any ad last ended.
export function breakDue(wallet, { since, at }, now) {
  if (noAds(wallet)) return false;
  return wallet.games > BREAK.firstGames && since >= BREAK.every && now - at >= BREAK.gapMs;
}

// ---------- paid products ----------
// What real money buys. `won` is the planned price; a store may show its own.

export const PRODUCTS = [
  { id: 'noads', name: '광고 없애기', desc: '판 사이 광고가 나오지 않아요 · 구슬 300개도 드려요', beads: 300, won: 3300, once: true },
  { id: 'beads1', name: '구슬 한 줌', desc: '구슬 500개', beads: 500, won: 1100 },
  { id: 'beads2', name: '구슬 한 주머니', desc: '구슬 1,800개 · 한 줌보다 20% 더', beads: 1800, won: 3300 },
  { id: 'beads3', name: '구슬 한 상자', desc: '구슬 5,000개 · 한 줌보다 43% 더', beads: 5000, won: 7700 },
];
const ORDER_KEEP = 60;

export const noAds = (wallet) => wallet.owned.includes('noads');

// Pays out a finished purchase. `order` is the store's id for it, so the same purchase never pays twice.
export function grant(wallet, id, order) {
  const p = PRODUCTS.find((x) => x.id === id);
  if (!p || typeof order !== 'string' || !order || wallet.orders.includes(order)) return null;
  if (p.once && wallet.owned.includes(id)) return null;
  wallet.orders = [...wallet.orders, order].slice(-ORDER_KEEP);
  if (p.once) wallet.owned = [...wallet.owned, id];
  wallet.beads += p.beads;
  return p;
}

// What the store says this account already owns (a new phone, a cleared browser). Nothing is paid out again.
export function restore(wallet, ids) {
  let n = 0;
  for (const p of PRODUCTS) {
    if (!p.once || !Array.isArray(ids) || !ids.includes(p.id) || wallet.owned.includes(p.id)) continue;
    wallet.owned = [...wallet.owned, p.id];
    n += 1;
  }
  return n;
}

// ---------- challenge links ----------
// A challenge is "start from this seed and beat this score": seed.score.name, the numbers in base 36.

const MAX_SCORE = 9999999;
const NAME_LEN = 8;

export function cleanName(name) {
  return String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, NAME_LEN);
}

export function encodeDuel({ seed, score, name }) {
  const parts = [(seed >>> 0).toString(36), Math.min(MAX_SCORE, whole(score)).toString(36)];
  const n = cleanName(name);
  if (n) parts.push(encodeURIComponent(n).replace(/\./g, '%2E'));
  return parts.join('.');
}

export function decodeDuel(code) {
  if (typeof code !== 'string' || code.length > 120) return null;
  const parts = code.split('.');
  if (parts.length < 2) return null;
  if (!/^[0-9a-z]{1,7}$/.test(parts[0]) || !/^[0-9a-z]{1,5}$/.test(parts[1])) return null;
  const seed = parseInt(parts[0], 36);
  const score = parseInt(parts[1], 36);
  if (!(seed >= 0 && seed <= 0xFFFFFFFF) || !(score >= 0 && score <= MAX_SCORE)) return null;
  let name = '';
  if (parts.length > 2) {
    try { name = cleanName(decodeURIComponent(parts.slice(2).join('.'))); } catch { return null; }
  }
  return { seed, score, name };
}
