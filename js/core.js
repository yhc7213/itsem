// core.js — 잇셈 rules. Pure logic, no DOM, so it runs in the browser and in Node tests.

export const COLS = 6;
export const ROWS = 7;

export const NUM = 0;   // ordinary number tile, value 1..MAX_V
export const WILD = 1;  // star tile: counts as 0, doubles the score of its chain
export const STONE = 2; // cannot be linked; breaks when a tile next to it is cleared

export const MAX_V = 6;

export const RULES = {
  startMoves: 12,
  maxMoves: 20,
  clearsPerLevel: 6,
  levelBonus: 1,
  wildAt: 6,
  minLen: 2,
  maxStones: 5,
  streakLen: 4,   // a chain this long keeps the streak going
  startSwaps: 2,
  maxSwaps: 3,
};

const DIRS = [[-1, 0], [0, 1], [1, 0], [0, -1], [-1, 1], [1, 1], [1, -1], [-1, -1]];
const ORTHO = DIRS.slice(0, 4);

// ---------- random ----------

export function makeRng(seed) {
  let s = seed >>> 0;
  const rng = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.state = () => s;
  return rng;
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ---------- difficulty ----------

// How often each value 1..6 appears: early levels lean small, later levels lean large.
const EASY = [13, 16, 17, 15, 12, 9];
const HARD = [6, 9, 13, 17, 19, 19];

export function levelParams(level) {
  const L = Math.max(1, level);
  const t = Math.min(1, (L - 1) / 12);
  return {
    weights: EASY.map((e, i) => e + (HARD[i] - e) * t),
    stoneChance: L < 3 ? 0 : Math.min(0.1, 0.03 + (L - 3) * 0.012),
    tMin: 10 + Math.min(3, Math.floor((L - 1) / 3)),
    tMax: 14 + Math.min(4, Math.floor((L - 1) / 2)),
  };
}

export function refundFor(len) {
  return len >= 7 ? 3 : len === 6 ? 2 : len === 5 ? 1 : 0;
}

export function scoreFor(len, hasWild, streak = 0) {
  return Math.round(10 * len * len * (hasWild ? 2 : 1) * streakMult(streak));
}

// streak = how many chains of streakLen or more in a row, counting the current one
export function streakMult(streak) {
  return streak <= 1 ? 1 : 1 + 0.5 * Math.min(4, streak - 1);
}

// ---------- missions ----------
// Three are always active. Finishing one pays turns and a new one takes its slot.
// tier rises by one for every three missions handed out, and goals grow with it.
const MISSION_DEFS = {
  long5: { goal: (t) => Math.min(7, 4 + t), reward: 1 },
  long6: { goal: (t) => Math.min(4, 2 + Math.floor(t / 2)), reward: 1 },
  long7: { goal: () => 1, reward: 2, minTier: 1 },
  tiles: { goal: (t) => 40 + 15 * Math.min(4, t), reward: 1 },
  six: { goal: (t) => 5 + Math.min(5, t), reward: 1 },
  stone: { goal: (t) => 3 + Math.min(3, t), reward: 1, minLevel: 3 },
  star: { goal: () => 1, reward: 2, minTier: 1 },
  streak: { goal: (t) => 5 + Math.min(3, t), reward: 2 },
  score: { goal: (t) => 2500 + 1500 * Math.min(6, t), reward: 1 },
};
export const MISSION_TYPES = Object.keys(MISSION_DEFS);

function newMission(state, rng, exclude) {
  const tier = Math.floor(state.missionSeq / 3);
  const pool = MISSION_TYPES.filter((type) => {
    const d = MISSION_DEFS[type];
    return !exclude.includes(type) && tier >= (d.minTier || 0) && state.level >= (d.minLevel || 0);
  });
  const type = pool[Math.floor(rng() * pool.length)];
  const d = MISSION_DEFS[type];
  state.missionSeq += 1;
  return { type, goal: d.goal(tier), prog: 0, reward: d.reward };
}

// ---------- helpers ----------

export const linkable = (t) => !!t && t.k !== STONE;

export function adjacent(a, b) {
  const dr = Math.abs(a[0] - b[0]);
  const dc = Math.abs(a[1] - b[1]);
  return dr <= 1 && dc <= 1 && dr + dc > 0;
}

export function pathSum(board, path) {
  let s = 0;
  for (const [r, c] of path) s += board[r][c].v;
  return s;
}

function countStones(board) {
  let n = 0;
  for (const row of board) for (const t of row) if (t && t.k === STONE) n++;
  return n;
}

function randomTile(state, rng, allowStone) {
  const p = levelParams(state.level);
  if (allowStone && p.stoneChance > 0 && rng() < p.stoneChance && countStones(state.board) < RULES.maxStones) {
    return { id: state.nextId++, v: 0, k: STONE };
  }
  let total = 0;
  for (const w of p.weights) total += w;
  let x = rng() * total;
  let v = MAX_V;
  for (let i = 0; i < MAX_V; i++) {
    x -= p.weights[i];
    if (x < 0) { v = i + 1; break; }
  }
  return { id: state.nextId++, v, k: NUM };
}

function pickTarget(state, rng, avoid) {
  const p = levelParams(state.level);
  const span = p.tMax - p.tMin + 1;
  let t = p.tMin + Math.floor(rng() * span);
  if (t === avoid) t = p.tMin + ((t - p.tMin + 1 + Math.floor(rng() * (span - 1))) % span);
  return t;
}

// ---------- path search ----------

// mode 'first'  : stop at the first chain that sums to target
// mode 'longest': keep the longest chain seen within nodeCap
// mode 'collect': gather up to `limit` chains
export function searchPaths(board, target, { mode = 'first', nodeCap = 40000, limit = 12, rng = null } = {}) {
  const used = new Uint8Array(ROWS * COLS);
  const path = [];
  const found = [];
  let best = null;
  let nodes = 0;
  let stop = false;

  const starts = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (linkable(board[r][c])) starts.push([r, c]);
  if (rng) {
    for (let i = starts.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [starts[i], starts[j]] = [starts[j], starts[i]];
    }
  }

  // 'longest' spreads its budget evenly over the start cells so one busy corner cannot use it all up.
  const perStart = mode === 'longest' ? Math.max(200, Math.ceil(nodeCap / Math.max(1, starts.length))) : nodeCap;
  let capHit = false;

  function dfs(r, c, sum) {
    if (++nodes > perStart) {
      if (mode === 'longest') capHit = true; else stop = true;
      return;
    }
    if (sum === target && path.length >= RULES.minLen) {
      if (mode === 'first') { best = path.map((p) => p.slice()); stop = true; return; }
      if (mode === 'longest') {
        if (!best || path.length > best.length) best = path.map((p) => p.slice());
      } else {
        found.push(path.map((p) => p.slice()));
        if (found.length >= limit) { stop = true; return; }
      }
    }
    for (let d = 0; d < 8; d++) {
      const nr = r + DIRS[d][0];
      const nc = c + DIRS[d][1];
      if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) continue;
      const idx = nr * COLS + nc;
      if (used[idx]) continue;
      const t = board[nr][nc];
      if (!linkable(t)) continue;
      const ns = sum + t.v;
      if (ns > target) continue;
      used[idx] = 1;
      path.push([nr, nc]);
      dfs(nr, nc, ns);
      path.pop();
      used[idx] = 0;
      if (stop || capHit) return;
    }
  }

  for (const [r, c] of starts) {
    const t = board[r][c];
    if (t.v > target) continue;
    if (mode === 'longest') { nodes = 0; capHit = false; }
    used[r * COLS + c] = 1;
    path.push([r, c]);
    dfs(r, c, t.v);
    path.pop();
    used[r * COLS + c] = 0;
    if (stop) break;
  }

  if (mode === 'collect') return found;
  return best;
}

export const findPath = (board, target) => searchPaths(board, target, { mode: 'first' });

// ---------- game ----------

function shuffleBoard(board, rng) {
  const flat = [];
  for (const row of board) for (const t of row) flat.push(t);
  for (let i = flat.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [flat[i], flat[j]] = [flat[j], flat[i]];
  }
  let k = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) board[r][c] = flat[k++];
}

// Guarantees the current target can be made. Returns null when nothing had to change.
function ensureSolvable(state, rng) {
  if (findPath(state.board, state.target)) return null;
  for (let i = 0; i < 12; i++) {
    shuffleBoard(state.board, rng);
    if (findPath(state.board, state.target)) return { shuffled: true, retargeted: false, rebuilt: false };
  }
  const p = levelParams(state.level);
  for (let t = p.tMin; t <= p.tMax; t++) {
    if (findPath(state.board, t)) {
      state.target = t;
      return { shuffled: true, retargeted: true, rebuilt: false };
    }
  }
  for (;;) {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) state.board[r][c] = randomTile(state, rng, false);
    if (findPath(state.board, state.target)) return { shuffled: true, retargeted: false, rebuilt: true };
  }
}

export function newGame({ mode = 'classic', seed, dayKey = null }) {
  const state = {
    v: 2,
    mode,
    dayKey,
    seed: seed >>> 0,
    rngState: seed >>> 0,
    board: Array.from({ length: ROWS }, () => new Array(COLS).fill(null)),
    target: 0,
    next: 0,
    moves: RULES.startMoves,
    score: 0,
    level: 1,
    clears: 0,
    bestChain: 0,
    streak: 0,
    bestStreak: 0,
    swaps: RULES.startSwaps,
    missions: [],
    missionSeq: 0,
    missionsDone: 0,
    nextId: 1,
    over: false,
  };
  const rng = makeRng(state.rngState);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) state.board[r][c] = randomTile(state, rng, false);
  state.target = pickTarget(state, rng, 0);
  state.next = pickTarget(state, rng, state.target);
  for (let i = 0; i < 3; i++) state.missions.push(newMission(state, rng, state.missions.map((m) => m.type)));
  ensureSolvable(state, rng);
  state.rngState = rng.state();
  return state;
}

// Brings a game saved by the first version up to date; anything unknown comes back as null.
export function migrate(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.v === 2) return state;
  if (state.v !== 1) return null;
  const rng = makeRng(state.rngState);
  state.v = 2;
  state.streak = 0;
  state.bestStreak = 0;
  state.swaps = RULES.startSwaps;
  state.missions = [];
  state.missionSeq = 0;
  state.missionsDone = 0;
  for (let i = 0; i < 3; i++) state.missions.push(newMission(state, rng, state.missions.map((m) => m.type)));
  state.rngState = rng.state();
  return state;
}

// Spends one swap to trade the current target with the next one.
export function swapTarget(state) {
  if (state.over || state.swaps <= 0) return null;
  const rng = makeRng(state.rngState);
  [state.target, state.next] = [state.next, state.target];
  state.swaps -= 1;
  const fix = ensureSolvable(state, rng);
  if (fix && fix.retargeted && state.next === state.target) state.next = pickTarget(state, rng, state.target);
  state.rngState = rng.state();
  return { target: state.target, next: state.next, swaps: state.swaps, fix };
}

export function validatePath(state, path) {
  if (!Array.isArray(path) || path.length < RULES.minLen) return false;
  const seen = new Set();
  for (let i = 0; i < path.length; i++) {
    const [r, c] = path[i];
    if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return false;
    if (!linkable(state.board[r][c])) return false;
    const key = r * COLS + c;
    if (seen.has(key)) return false;
    seen.add(key);
    if (i > 0 && !adjacent(path[i - 1], path[i])) return false;
  }
  return pathSum(state.board, path) === state.target;
}

// Applies a valid chain and returns everything the screen needs to animate it.
export function applyPath(state, path) {
  if (state.over || !validatePath(state, path)) return null;
  const rng = makeRng(state.rngState);
  const board = state.board;
  const len = path.length;
  const hasWild = path.some(([r, c]) => board[r][c].k === WILD);
  state.streak = len >= RULES.streakLen ? state.streak + 1 : 0;
  state.bestStreak = Math.max(state.bestStreak, state.streak);
  const mult = streakMult(state.streak);
  const gained = scoreFor(len, hasWild, state.streak);
  const refund = refundFor(len);
  const movesBefore = state.moves;

  const removed = [];
  for (const [r, c] of path) {
    removed.push({ r, c, tile: board[r][c] });
    board[r][c] = null;
  }

  const broken = [];
  for (const [r, c] of path) {
    for (const [dr, dc] of ORTHO) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= ROWS || nc >= COLS) continue;
      const t = board[nr][nc];
      if (t && t.k === STONE) {
        broken.push({ r: nr, c: nc, tile: t });
        board[nr][nc] = null;
      }
    }
  }

  let wild = null;
  if (len >= RULES.wildAt) {
    const [r, c] = path[len - 1];
    const tile = { id: state.nextId++, v: 0, k: WILD };
    board[r][c] = tile;
    wild = { r, c, tile };
  }

  state.score += gained;
  state.clears += 1;
  state.bestChain = Math.max(state.bestChain, len);
  const newLevel = 1 + Math.floor(state.clears / RULES.clearsPerLevel);
  const levelUp = newLevel > state.level;
  state.level = newLevel;
  if (levelUp) state.swaps = Math.min(RULES.maxSwaps, state.swaps + 1);

  const falls = [];
  const spawns = [];
  for (let c = 0; c < COLS; c++) {
    let write = ROWS - 1;
    for (let r = ROWS - 1; r >= 0; r--) {
      const t = board[r][c];
      if (!t) continue;
      if (r !== write) {
        board[write][c] = t;
        board[r][c] = null;
        falls.push({ id: t.id, c, fromR: r, toR: write });
      }
      write--;
    }
    const n = write + 1;
    for (let r = write; r >= 0; r--) {
      const tile = randomTile(state, rng, true);
      board[r][c] = tile;
      spawns.push({ tile, c, fromR: r - n, toR: r });
    }
  }

  state.target = state.next;
  state.next = pickTarget(state, rng, state.target);

  // missions: count this move, pay out finished ones, refill their slots
  const sixes = removed.filter((it) => it.tile.k === NUM && it.tile.v === MAX_V).length;
  const stars = removed.filter((it) => it.tile.k === WILD).length;
  const completed = [];
  let reward = 0;
  state.missions.forEach((m, slot) => {
    if (m.type === 'long5') m.prog += len >= 5 ? 1 : 0;
    else if (m.type === 'long6') m.prog += len >= 6 ? 1 : 0;
    else if (m.type === 'long7') m.prog += len >= 7 ? 1 : 0;
    else if (m.type === 'tiles') m.prog += len;
    else if (m.type === 'six') m.prog += sixes;
    else if (m.type === 'stone') m.prog += broken.length;
    else if (m.type === 'star') m.prog += stars;
    else if (m.type === 'streak') m.prog = len >= RULES.streakLen ? m.prog + 1 : 0;
    else if (m.type === 'score') m.prog += gained;
    if (m.prog >= m.goal) completed.push({ slot, mission: { ...m, prog: m.goal } });
  });
  for (const c of completed) {
    reward += c.mission.reward;
    state.missionsDone += 1;
    c.next = newMission(state, rng, state.missions.map((m) => m.type));
    state.missions[c.slot] = c.next;
  }

  const bonus = levelUp ? RULES.levelBonus : 0;
  state.moves = Math.min(RULES.maxMoves, state.moves - 1 + refund + bonus + reward);
  state.over = state.moves <= 0;
  const fix = state.over ? null : ensureSolvable(state, rng);
  if (fix && fix.retargeted && state.next === state.target) state.next = pickTarget(state, rng, state.target);
  state.rngState = rng.state();

  return {
    path, len, hasWild, gained, refund, bonus, reward, movesBefore,
    mult, streak: state.streak, swaps: state.swaps, completed,
    moves: state.moves, score: state.score,
    removed, broken, wild, falls, spawns,
    levelUp, level: state.level, target: state.target, next: state.next,
    fix, over: state.over,
  };
}

export function todayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const dailySeed = (key) => hashString(`itsem:${key}`);
