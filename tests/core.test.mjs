import test from 'node:test';
import assert from 'node:assert/strict';
import * as Core from '../js/core.js';

const { COLS, ROWS, STONE, WILD, RULES } = Core;

function checkBoard(state) {
  const ids = new Set();
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = state.board[r][c];
      assert.ok(t, `empty cell at ${r},${c}`);
      assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
      ids.add(t.id);
      if (t.k === Core.NUM) assert.ok(t.v >= 1 && t.v <= Core.MAX_V);
      else assert.equal(t.v, 0);
    }
  }
}

test('rng is deterministic and resumable', () => {
  const a = Core.makeRng(42);
  const first = [a(), a(), a()];
  const b = Core.makeRng(42);
  assert.deepEqual([b(), b(), b()], first);
  const resumed = Core.makeRng(a.state());
  assert.equal(resumed(), a());
});

test('new game is full and solvable', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const s = Core.newGame({ seed });
    checkBoard(s);
    assert.ok(Core.findPath(s.board, s.target), `seed ${seed} unsolvable`);
    assert.notEqual(s.target, s.next);
    assert.equal(s.moves, RULES.startMoves);
  }
});

test('validatePath rejects bad chains', () => {
  const s = Core.newGame({ seed: 7 });
  const good = Core.findPath(s.board, s.target);
  assert.ok(Core.validatePath(s, good));
  assert.equal(Core.validatePath(s, [good[0]]), false);
  assert.equal(Core.validatePath(s, [good[0], good[0]]), false);
  assert.equal(Core.validatePath(s, [[0, 0], [3, 3]]), false);
  assert.equal(Core.validatePath(s, [[-1, 0], [0, 0]]), false);
  s.board[good[0][0]][good[0][1]] = { id: 9999, v: 0, k: STONE };
  assert.equal(Core.validatePath(s, good), false);
  assert.equal(Core.applyPath(s, good), null);
});

test('applyPath keeps the books straight', () => {
  const s = Core.newGame({ seed: 11 });
  const path = Core.searchPaths(s.board, s.target, { mode: 'longest' });
  const before = { moves: s.moves, score: s.score, next: s.next };
  const res = Core.applyPath(s, path);
  assert.equal(res.len, path.length);
  assert.equal(s.score, before.score + Core.scoreFor(path.length, false));
  assert.equal(s.moves, Math.min(RULES.maxMoves, before.moves - 1 + Core.refundFor(path.length) + res.reward + res.bonus));
  if (!res.fix || !res.fix.retargeted) assert.equal(s.target, before.next);
  assert.equal(res.removed.length, path.length);
  checkBoard(s);
});

test('same seed and same moves give the same game', () => {
  const play = () => {
    const s = Core.newGame({ seed: 20261224 });
    for (let i = 0; i < 40 && !s.over; i++) Core.applyPath(s, Core.findPath(s.board, s.target));
    return JSON.stringify(s);
  };
  assert.equal(play(), play());
});

test('saved state resumes identically', () => {
  const a = Core.newGame({ seed: 5 });
  for (let i = 0; i < 5; i++) Core.applyPath(a, Core.findPath(a.board, a.target));
  const b = JSON.parse(JSON.stringify(a));
  for (let i = 0; i < 5 && !a.over; i++) {
    const p = Core.findPath(a.board, a.target);
    Core.applyPath(a, p);
    Core.applyPath(b, p);
  }
  assert.deepEqual(b, a);
});

test('long random games never break invariants', () => {
  for (let seed = 100; seed < 140; seed++) {
    const s = Core.newGame({ seed });
    const pick = Core.makeRng(seed * 31);
    let guard = 0;
    while (!s.over && guard++ < 400) {
      const mode = pick() < 0.5 ? 'longest' : 'first';
      const path = Core.searchPaths(s.board, s.target, { mode, nodeCap: 5000, rng: pick });
      assert.ok(path, `seed ${seed}: no path for target ${s.target}`);
      const res = Core.applyPath(s, path);
      assert.ok(res);
      checkBoard(s);
      assert.ok(s.moves <= RULES.maxMoves && s.moves >= 0);
      if (!s.over) assert.ok(Core.findPath(s.board, s.target), 'left unsolvable');
      let stones = 0;
      for (const row of s.board) for (const t of row) if (t.k === STONE) stones++;
      assert.ok(stones <= RULES.maxStones);
    }
  }
});

test('stones break next to a cleared tile, wild appears on long chains', () => {
  const s = Core.newGame({ seed: 3 });
  // Hand-build a bottom row: six 2s summing to 12, with a stone above the first one.
  for (let c = 0; c < COLS; c++) s.board[ROWS - 1][c] = { id: 5000 + c, v: 2, k: Core.NUM };
  s.board[ROWS - 2][0] = { id: 6000, v: 0, k: STONE };
  s.target = 12;
  const path = Array.from({ length: COLS }, (_, c) => [ROWS - 1, c]);
  const res = Core.applyPath(s, path);
  assert.equal(res.broken.length, 1);
  assert.equal(res.broken[0].tile.id, 6000);
  assert.ok(res.wild);
  assert.equal(res.refund, Core.refundFor(COLS));
  let wilds = 0;
  for (const row of s.board) for (const t of row) if (t.k === WILD) wilds++;
  assert.equal(wilds, 1);
  checkBoard(s);
});

test('streak raises the score multiplier and a short chain resets it', () => {
  assert.equal(Core.streakMult(0), 1);
  assert.equal(Core.streakMult(1), 1);
  assert.equal(Core.streakMult(2), 1.5);
  assert.equal(Core.streakMult(5), 3);
  assert.equal(Core.streakMult(9), 3);
  const s = Core.newGame({ seed: 3 });
  const row = (r, v) => { for (let c = 0; c < COLS; c++) s.board[r][c] = { id: 7000 + r * 10 + c, v, k: Core.NUM }; };
  const four = (r) => [[r, 0], [r, 1], [r, 2], [r, 3]];
  row(ROWS - 1, 3); s.target = 12;
  let res = Core.applyPath(s, four(ROWS - 1));
  assert.equal(res.streak, 1);
  assert.equal(res.gained, 160);
  row(ROWS - 1, 3); s.target = 12;
  res = Core.applyPath(s, four(ROWS - 1));
  assert.equal(res.streak, 2);
  assert.equal(res.gained, 240);
  row(ROWS - 1, 6); s.target = 12;
  res = Core.applyPath(s, [[ROWS - 1, 0], [ROWS - 1, 1]]);
  assert.equal(res.streak, 0);
  assert.equal(res.gained, 40);
  assert.equal(s.bestStreak, 2);
});

test('missions pay turns when finished and are replaced', () => {
  const s = Core.newGame({ seed: 9 });
  assert.equal(s.missions.length, 3);
  assert.equal(new Set(s.missions.map((m) => m.type)).size, 3);
  s.missions[0] = { type: 'tiles', goal: 4, prog: 0, reward: 1 };
  s.missions[1] = { type: 'long7', goal: 1, prog: 0, reward: 2 };
  s.missions[2] = { type: 'six', goal: 99, prog: 0, reward: 1 };
  for (let c = 0; c < COLS; c++) s.board[ROWS - 1][c] = { id: 8000 + c, v: 3, k: Core.NUM };
  s.target = 12;
  const before = s.moves;
  const res = Core.applyPath(s, [[ROWS - 1, 0], [ROWS - 1, 1], [ROWS - 1, 2], [ROWS - 1, 3]]);
  assert.equal(res.completed.length, 1);
  assert.equal(res.completed[0].slot, 0);
  assert.equal(res.reward, 1);
  assert.equal(s.moves, before - 1 + 1);
  assert.equal(s.missionsDone, 1);
  assert.equal(s.missions.length, 3);
  assert.equal(new Set(s.missions.map((m) => m.type)).size, 3);
  assert.notEqual(s.missions[0].type, 'tiles');
  assert.equal(s.missions[1].prog, 0);
});

test('swap trades the target with the next one and uses a charge', () => {
  const s = Core.newGame({ seed: 21 });
  const { target, next, swaps } = s;
  const res = Core.swapTarget(s);
  if (!res.fix || !res.fix.retargeted) assert.equal(s.target, next);
  assert.equal(s.swaps, swaps - 1);
  assert.ok(Core.findPath(s.board, s.target));
  if (!res.fix) assert.equal(s.next, target);
  s.swaps = 0;
  assert.equal(Core.swapTarget(s), null);
});

test('a game saved by the first version is brought up to date', () => {
  const s = Core.newGame({ seed: 77 });
  const old = JSON.parse(JSON.stringify(s));
  old.v = 1;
  for (const k of ['streak', 'bestStreak', 'swaps', 'missions', 'missionSeq', 'missionsDone']) delete old[k];
  const m = Core.migrate(old);
  assert.equal(m.v, 2);
  assert.equal(m.missions.length, 3);
  assert.equal(new Set(m.missions.map((x) => x.type)).size, 3);
  assert.equal(m.swaps, RULES.startSwaps);
  const path = Core.findPath(m.board, m.target);
  assert.ok(Core.applyPath(m, path));
  assert.equal(Core.migrate({ v: 9 }), null);
  assert.equal(Core.migrate(null), null);
  assert.equal(Core.migrate(s), s);
});

test('daily seed depends only on the date', () => {
  assert.equal(Core.dailySeed('2026-12-24'), Core.dailySeed('2026-12-24'));
  assert.notEqual(Core.dailySeed('2026-12-24'), Core.dailySeed('2026-12-25'));
  assert.equal(Core.todayKey(new Date(2026, 11, 24)), '2026-12-24');
});
