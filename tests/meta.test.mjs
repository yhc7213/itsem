import test from 'node:test';
import assert from 'node:assert/strict';
import * as Core from '../js/core.js';
import * as Meta from '../js/meta.js';

const { COLS, ROWS, RULES } = Core;

const ids = (s) => s.board.flat().map((t) => t.id).sort((a, b) => a - b);

function full(state) {
  const seen = new Set();
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const t = state.board[r][c];
    assert.ok(t, `empty cell at ${r},${c}`);
    assert.ok(!seen.has(t.id), `duplicate id ${t.id}`);
    seen.add(t.id);
  }
}

// ---------- items (rules) ----------

test('hammer breaks one tile, refills the board and costs no turn', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const s = Core.newGame({ seed });
    const r = seed % ROWS;
    const c = seed % COLS;
    const victim = s.board[r][c].id;
    const before = { moves: s.moves, score: s.score, streak: s.streak, clears: s.clears };
    const res = Core.useHammer(s, r, c);
    assert.ok(res);
    assert.equal(res.removed[0].tile.id, victim);
    assert.ok(!ids(s).includes(victim));
    full(s);
    assert.deepEqual({ moves: s.moves, score: s.score, streak: s.streak, clears: s.clears }, before);
    assert.ok(Core.findPath(s.board, s.target), 'still solvable');
    assert.equal(s.used.hammer, 1);
  }
});

test('shuffle keeps the same tiles and stays solvable', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const s = Core.newGame({ seed });
    const before = ids(s);
    assert.ok(Core.useShuffle(s));
    assert.deepEqual(ids(s), before);
    assert.ok(Core.findPath(s.board, s.target));
  }
});

test('turn item adds turns up to the cap and is refused when full', () => {
  const s = Core.newGame({ seed: 5 });
  const res = Core.useTurns(s);
  assert.equal(res.gain, RULES.itemTurns);
  assert.equal(s.moves, RULES.startMoves + RULES.itemTurns);
  s.moves = RULES.maxMoves - 1;
  assert.equal(Core.useTurns(s).gain, 1);
  assert.equal(s.moves, RULES.maxMoves);
  assert.equal(Core.useTurns(s), null);
  assert.equal(s.used.turns, 2);
});

test('each item stops after the per-game cap', () => {
  const s = Core.newGame({ seed: 9 });
  for (let i = 0; i < RULES.itemCap; i++) assert.ok(Core.useShuffle(s));
  assert.equal(Core.useShuffle(s), null);
  for (let i = 0; i < RULES.itemCap; i++) assert.ok(Core.useHammer(s, 0, i));
  assert.equal(Core.useHammer(s, 0, 0), null);
  assert.ok(Core.usedAny(s));
});

test('items and continues are refused in the daily puzzle and in challenges', () => {
  for (const mode of ['daily', 'duel']) {
    const s = Core.newGame({ mode, seed: 3, dayKey: mode === 'daily' ? '2026-01-01' : null });
    assert.equal(Core.useHammer(s, 0, 0), null);
    assert.equal(Core.useShuffle(s), null);
    assert.equal(Core.useTurns(s), null);
    s.over = true;
    s.moves = 0;
    assert.equal(Core.continueGame(s), null);
    assert.ok(!Core.usedAny(s));
  }
});

test('a finished classic game can be continued exactly once', () => {
  const s = Core.newGame({ seed: 21 });
  assert.equal(Core.continueGame(s), null, 'not over yet');
  while (!s.over) Core.applyPath(s, Core.findPath(s.board, s.target));
  assert.ok(Core.canContinue(s));
  const res = Core.continueGame(s);
  assert.equal(res.moves, RULES.contMoves);
  assert.ok(!s.over);
  assert.ok(Core.findPath(s.board, s.target));
  while (!s.over) Core.applyPath(s, Core.findPath(s.board, s.target));
  assert.ok(!Core.canContinue(s));
  assert.equal(Core.continueGame(s), null);
});

test('a challenge started from the same seed opens on the same board', () => {
  const a = Core.newGame({ mode: 'classic', seed: 123456 });
  const b = Core.newGame({ mode: 'duel', seed: 123456 });
  assert.deepEqual(b.board, a.board);
  assert.equal(b.target, a.target);
  assert.equal(b.next, a.next);
  // and the same moves lead to the same game
  for (let i = 0; i < 8; i++) {
    const p = Core.findPath(a.board, a.target);
    Core.applyPath(a, p);
    Core.applyPath(b, p);
  }
  assert.deepEqual(b.board, a.board);
  assert.equal(b.score, a.score);
});

test('a game saved before items existed gains the item fields', () => {
  const s = Core.newGame({ seed: 4 });
  delete s.used;
  delete s.cont;
  const m = Core.migrate(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(m.used, { hammer: 0, shuffle: 0, turns: 0, swap: 0 });
  assert.equal(m.cont, 0);
  assert.ok(Core.useShuffle(m));
});

// ---------- beads and the shop ----------

test('beads earned follow score and missions', () => {
  assert.deepEqual(Meta.earnFor({ score: 10150, missionsDone: 5 }), { score: 50, missions: 15, total: 65 });
  assert.deepEqual(Meta.earnFor({ score: 199, missionsDone: 0 }), { score: 0, missions: 0, total: 0 });
});

test('a damaged wallet loads as a sane one', () => {
  assert.deepEqual(Meta.loadWallet(null), Meta.newWallet());
  const w = Meta.loadWallet({ beads: -5, inv: { hammer: 'x', shuffle: 2.9 }, themes: ['sea', 'nope'], theme: 'forest', run: 99, duels: [1, 'a'] });
  assert.equal(w.beads, 0);
  assert.deepEqual(w.inv, { hammer: 0, shuffle: 2, turns: 1, swap: 1, hint: 3 }, 'items it never held keep the starting amount');
  assert.deepEqual(w.themes, ['default', 'sea']);
  assert.equal(w.theme, 'default', 'a theme that is not owned cannot be active');
  assert.equal(w.run, Meta.ATTEND.length);
  assert.deepEqual(w.duels, ['a']);
});

test('buying takes beads and is refused without enough', () => {
  const w = Meta.newWallet();
  w.beads = Meta.PRICES.hammer + 10;
  assert.ok(Meta.buyItem(w, 'hammer'));
  assert.equal(w.inv.hammer, 2);
  assert.equal(w.beads, 10);
  assert.ok(!Meta.buyItem(w, 'shuffle'));
  assert.equal(w.beads, 10);
  assert.ok(!Meta.buyItem(w, 'nothing'));
});

test('using an item takes it from the inventory first, then buys one', () => {
  const w = Meta.newWallet();
  w.beads = Meta.PRICES.turns;
  assert.equal(Meta.takeItem(w, 'turns'), 'inv');
  assert.equal(w.beads, Meta.PRICES.turns);
  assert.equal(Meta.takeItem(w, 'turns'), 'bought');
  assert.equal(w.beads, 0);
  assert.equal(Meta.takeItem(w, 'turns'), null);
});

test('tile themes are bought once and only owned ones can be set', () => {
  const w = Meta.newWallet();
  assert.ok(!Meta.setTheme(w, 'forest'));
  assert.ok(!Meta.buyTheme(w, 'forest'), 'cannot afford');
  w.beads = 1000;
  assert.ok(Meta.buyTheme(w, 'forest'));
  assert.equal(w.beads, 500);
  assert.ok(!Meta.buyTheme(w, 'forest'), 'already owned');
  assert.ok(Meta.setTheme(w, 'forest'));
  assert.equal(w.theme, 'forest');
});

test('attendance climbs on consecutive days, restarts after a gap, wraps after seven', () => {
  const w = Meta.newWallet();
  w.beads = 0;
  const day = (n) => `2026-03-${String(n).padStart(2, '0')}`;
  let total = 0;
  for (let n = 1; n <= 7; n++) {
    const got = Meta.claimAttendance(w, day(n), day(n - 1));
    assert.equal(got.day, n);
    total += Meta.ATTEND[n - 1].beads;
  }
  assert.equal(w.beads, total);
  assert.equal(w.inv.turns, 2, 'day seven hands out an item');
  assert.equal(Meta.claimAttendance(w, day(7), day(6)), null, 'once a day');
  assert.equal(Meta.claimAttendance(w, day(8), day(7)).day, 1, 'wraps to day one');
  assert.equal(Meta.claimAttendance(w, day(9), day(8)).day, 2);
  assert.equal(Meta.claimAttendance(w, day(12), day(11)).day, 1, 'a missed day starts over');
});

test('ad rewards stop at the daily limit and come back the next day', () => {
  const w = Meta.newWallet();
  w.beads = 0;
  for (let i = 0; i < Meta.AD.perDay; i++) assert.equal(Meta.claimAd(w, '2026-03-01'), Meta.AD.beads);
  assert.equal(Meta.claimAd(w, '2026-03-01'), 0);
  assert.equal(w.beads, Meta.AD.beads * Meta.AD.perDay);
  assert.equal(Meta.adLeft(w, '2026-03-02'), Meta.AD.perDay);
});

// ---------- challenge links ----------

test('challenge codes survive a round trip, awkward names included', () => {
  for (const name of ['', '잇셈이', 'a.b', '100%', 'two words', '<b>x</b>', '아주아주아주긴이름입니다']) {
    const code = Meta.encodeDuel({ seed: 4294967295, score: 24810, name });
    assert.match(code, /^[0-9A-Za-z.%_~!*'()-]+$/, 'safe to put in an address');
    const d = Meta.decodeDuel(code);
    assert.equal(d.seed, 4294967295);
    assert.equal(d.score, 24810);
    assert.equal(d.name, Meta.cleanName(name));
    assert.ok(d.name.length <= 8);
    assert.ok(!/[<>]/.test(d.name));
  }
});

test('broken challenge codes are refused', () => {
  for (const bad of [null, '', 'abc', '.', 'zzzzzzzz.1', '1.zzzzzz', '-1.5', '1.5.%E0%A4%A', 'a b.c', 'x'.repeat(200)]) {
    assert.equal(Meta.decodeDuel(bad), null, String(bad));
  }
});

// ---------- stages ----------

test('stage definitions are fixed, sane and never repeat a goal inside a block', () => {
  let prevTypes = [];
  for (let n = 1; n <= 300; n++) {
    const a = Core.stageConfig(n);
    assert.deepEqual(Core.stageConfig(n), a, 'same every time');
    assert.equal(a.goals.length, n % 5 === 0 ? 2 : 1);
    assert.equal(a.turns, n % 5 === 0 ? 14 : 12);
    assert.ok(a.level >= 1 && a.level <= 12);
    const types = a.goals.map((g) => g.type);
    assert.equal(new Set(types).size, types.length);
    for (const g of a.goals) assert.ok(g.goal >= 1 && Number.isInteger(g.goal), `stage ${n} ${g.type} ${g.goal}`);
    if (types.includes('stone')) assert.ok(a.level >= 3 && a.stones >= 1, 'stone goals need stones on the board');
    if (n > 5 && (n - 1) % 5 !== 0 && n % 5 !== 0) assert.ok(!prevTypes.includes(types[0]), `stage ${n} repeats ${types[0]}`);
    prevTypes = types;
  }
  assert.ok(Core.stagePressure(1) === 0);
  for (let n = 2; n <= 400; n++) assert.ok(Core.stagePressure(n) >= Core.stagePressure(n - 1), 'never gets easier');
  assert.ok(Core.stagePressure(400) <= 1);
});

test('a stage is won when its goals are met and keeps its level', () => {
  const config = { n: 7, level: 4, turns: 12, goals: [{ type: 'tiles', goal: 9 }], stones: 0 };
  const s = Core.newGame({ mode: 'stage', seed: 11, config });
  assert.equal(s.moves, 12);
  assert.equal(s.level, 4);
  assert.equal(s.missions.length, 1);
  let last;
  while (!s.over) last = Core.applyPath(s, Core.findPath(s.board, s.target));
  assert.ok(s.won && last.won);
  assert.equal(s.level, 4, 'no level-ups inside a stage');
  assert.equal(s.missions.length, 1);
  assert.ok(s.missions[0].done);
  assert.equal(s.missions[0].prog, 9);
  assert.equal(s.stars, Core.stageStars(s.moves));
  assert.equal(last.stars, s.stars);
  assert.ok(!Core.canContinue(s), 'a won stage has nothing to continue');
  assert.equal(Core.applyPath(s, [[0, 0], [0, 1]]), null);
});

test('a stage that runs out of turns is lost and can be continued once', () => {
  const config = { n: 3, level: 1, turns: 3, goals: [{ type: 'score', goal: 1e9 }], stones: 0 };
  const s = Core.newGame({ mode: 'stage', seed: 12, config });
  while (!s.over) Core.applyPath(s, Core.searchPaths(s.board, s.target, { mode: 'collect' }).sort((a, b) => a.length - b.length)[0]);
  assert.ok(!s.won);
  assert.equal(s.stars, 0);
  assert.ok(Core.canContinue(s));
  assert.equal(Core.continueGame(s).moves, RULES.contMoves);
  while (!s.over) Core.applyPath(s, Core.searchPaths(s.board, s.target, { mode: 'collect' }).sort((a, b) => a.length - b.length)[0]);
  assert.ok(!Core.canContinue(s));
});

test('stage stones are placed, and the hammer counts toward stage goals', () => {
  const config = { n: 20, level: 4, turns: 12, goals: [{ type: 'stone', goal: 2 }], stones: 4 };
  const s = Core.newGame({ mode: 'stage', seed: 13, config });
  const stones = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (s.board[r][c].k === Core.STONE) stones.push([r, c]);
  assert.equal(stones.length, 4);
  assert.ok(Core.findPath(s.board, s.target));
  // lowest stone first, so the other one does not move when the column settles
  stones.sort((a, b) => b[0] - a[0]);
  const first = Core.useHammer(s, stones[0][0], stones[0][1]);
  assert.equal(s.missions[0].prog, 1);
  assert.ok(!first.won);
  const second = stones.find(([r, c]) => s.board[r][c].k === Core.STONE);
  const res = Core.useHammer(s, second[0], second[1]);
  assert.ok(res.won && s.won && s.over);
  assert.equal(res.completed.length, 1);
});

test('stage clears pay for the first clear, new stars and every tenth stage', () => {
  const w = Meta.newWallet();
  let r = Meta.clearStage(w, 1, 2);
  assert.equal(r.beads, Meta.STAGE_PAY.first + 2 * Meta.STAGE_PAY.star);
  assert.equal(w.stage, 2);
  assert.deepEqual(w.stars, [2]);
  r = Meta.clearStage(w, 1, 1);
  assert.equal(r.beads, Meta.STAGE_PAY.again, 'no new star');
  assert.deepEqual(w.stars, [2]);
  r = Meta.clearStage(w, 1, 3);
  assert.equal(r.beads, Meta.STAGE_PAY.star);
  assert.deepEqual(w.stars, [3]);
  r = Meta.clearStage(w, 10, 1);
  assert.equal(r.beads, Meta.STAGE_PAY.first + Meta.STAGE_PAY.tenth + Meta.STAGE_PAY.star);
  assert.equal(w.stage, 11);
  assert.equal(Meta.starTotal(w), 4);
  const back = Meta.loadWallet(JSON.parse(JSON.stringify(w)));
  assert.equal(back.stage, 11);
  assert.equal(Meta.starTotal(back), 4);
});

test('endless, daily and challenge games are untouched by the stage rules', () => {
  const s = Core.newGame({ seed: 77 });
  assert.equal(s.missions.length, 3);
  assert.equal(s.stage, undefined);
  for (let i = 0; i < 12 && !s.over; i++) {
    const res = Core.applyPath(s, Core.findPath(s.board, s.target));
    assert.equal(res.won, false);
  }
  assert.equal(s.missions.length, 3);
});

test('hints and swap refills are bought and held like the other items', () => {
  const w = Meta.newWallet();
  assert.equal(w.inv.hint, 3);
  assert.equal(Meta.takeItem(w, 'hint'), 'inv');
  w.inv.hint = 0;
  w.beads = Meta.PRICES.hint;
  assert.equal(Meta.takeItem(w, 'hint'), 'bought');
  assert.equal(w.beads, 0);
  assert.equal(Meta.takeItem(w, 'hint'), null);
  w.beads = Meta.PRICES.swap;
  assert.ok(Meta.buyItem(w, 'swap'));
  assert.equal(w.inv.swap, 2);
  for (const kind of Meta.SHOP) assert.ok(Meta.ITEMS[kind] && Meta.PRICES[kind] > 0, kind);
  for (const kind of Core.ITEM_KINDS) assert.ok(Meta.SHOP.includes(kind), kind);
  // a wallet from before these items existed gets the starting amount
  const old = Meta.loadWallet({ beads: 40, inv: { hammer: 2, shuffle: 0, turns: 1 } });
  assert.deepEqual(old.inv, { hammer: 2, shuffle: 0, turns: 1, swap: 1, hint: 3 });
});

test('line colours are bought once and only owned ones can be used', () => {
  const w = Meta.newWallet();
  w.beads = 350;
  assert.ok(!Meta.setLine(w, 'sky'));
  assert.ok(Meta.buyLine(w, 'sky'));
  assert.equal(w.beads, 50);
  assert.ok(!Meta.buyLine(w, 'sky'), 'already owned');
  assert.ok(!Meta.buyLine(w, 'grape'), 'not enough beads');
  assert.ok(!Meta.buyLine(w, 'nope'));
  assert.ok(Meta.setLine(w, 'sky'));
  const back = Meta.loadWallet(JSON.parse(JSON.stringify(w)));
  assert.equal(back.line, 'sky');
  assert.deepEqual(back.lines, ['ink', 'sky']);
  assert.equal(Meta.loadWallet({ lines: ['ink'], line: 'mint' }).line, 'ink');
});

test('an attendance reward doubled by an ad pays the beads twice and the item once', () => {
  const w = Meta.newWallet();
  w.beads = 0;
  const hints = w.inv.hint;
  Meta.claimAttendance(w, '2026-05-01', '2026-04-30');
  const got = Meta.claimAttendance(w, '2026-05-02', '2026-05-01', true);
  assert.equal(got.day, 2);
  assert.equal(got.beads, Meta.ATTEND[1].beads * 2);
  assert.equal(w.beads, Meta.ATTEND[0].beads + Meta.ATTEND[1].beads * 2);
  assert.equal(w.inv.hint, hints + 1, 'day two hands out one hint, not two');
  assert.equal(Meta.claimAttendance(w, '2026-05-02', '2026-05-01', true), null, 'still once a day');
});

test('the daily draw gives one free pick a day and ads open two more', () => {
  const w = Meta.newWallet();
  w.beads = 0;
  const day = '2026-05-01';
  assert.deepEqual(Meta.drawLeft(w, day), { free: 1, ad: 2, open: false, pick: true });
  assert.deepEqual(Meta.claimDraw(w, day, { beads: 50 }), { beads: 50 });
  assert.equal(w.beads, 50);
  assert.equal(Meta.drawLeft(w, day).pick, false);
  assert.equal(Meta.claimDraw(w, day, { beads: 150 }), null, 'no second free pick');
  assert.equal(w.beads, 50);

  assert.equal(Meta.openDraw(w, day), true);
  assert.equal(Meta.openDraw(w, day), false, 'one open pick at a time');
  const kept = Meta.loadWallet(JSON.parse(JSON.stringify(w)));
  assert.equal(Meta.drawLeft(kept, day).pick, true, 'an opened pick survives a reload');
  const hammers = w.inv.hammer;
  assert.deepEqual(Meta.claimDraw(w, day, { item: 'hammer' }), { item: 'hammer' });
  assert.equal(w.inv.hammer, hammers + 1);
  assert.equal(Meta.openDraw(w, day), true);
  Meta.claimDraw(w, day, { beads: 20 });
  assert.equal(Meta.openDraw(w, day), false, 'two ad picks a day');
  assert.deepEqual(Meta.drawLeft(w, day), { free: 0, ad: 0, open: false, pick: false });

  assert.deepEqual(Meta.drawLeft(w, '2026-05-02'), { free: 1, ad: 2, open: false, pick: true }, 'a new day starts over');
  assert.equal(Meta.claimDraw(w, '2026-05-02', { beads: 9999 }), null, 'a prize that is not on the table is refused');
  assert.equal(Meta.drawLeft(w, '2026-05-02').pick, true);
});

test('a draw deals three different prizes from the table', () => {
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const key = (p) => (p.item ? `i:${p.item}` : `b:${p.beads}`);
  const table = new Set(Meta.DRAW_TABLE.map(key));
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const three = Meta.rollDraw(rand).map(key);
    assert.equal(new Set(three).size, 3);
    for (const k of three) { assert.ok(table.has(k)); seen.add(k); }
  }
  assert.equal(seen.size, table.size, 'every prize turns up');
  assert.equal(Meta.rollDraw(() => 0.999999).length, 3, 'the top of the range is handled');
});

test('ads between games wait for a few games and keep their distance', () => {
  const w = Meta.newWallet();
  const { firstGames, every, gapMs } = Meta.BREAK;
  const now = 10 * gapMs;
  w.games = firstGames;
  assert.equal(Meta.breakDue(w, { since: every, at: 0 }, now), false, 'not in the first games');
  w.games = firstGames + 1;
  assert.equal(Meta.breakDue(w, { since: every, at: 0 }, now), true);
  assert.equal(Meta.breakDue(w, { since: every - 1, at: 0 }, now), false, 'not every game');
  assert.equal(Meta.breakDue(w, { since: every, at: now - gapMs + 1 }, now), false, 'not right after another ad');
  Meta.grant(w, 'noads', 'order-1');
  assert.equal(Meta.breakDue(w, { since: 99, at: 0 }, now), false, 'never once ads are bought off');
});

test('a purchase pays once, and a kept product comes back without paying again', () => {
  const w = Meta.newWallet();
  w.beads = 0;
  const pack = Meta.PRODUCTS.find((p) => p.id === 'beads2');
  assert.equal(Meta.grant(w, 'beads2', 'A1'), pack);
  assert.equal(w.beads, pack.beads);
  assert.equal(Meta.grant(w, 'beads2', 'A1'), null, 'the same order never pays twice');
  assert.equal(Meta.grant(w, 'beads2', ''), null, 'an order id is required');
  assert.equal(Meta.grant(w, 'nothing', 'A2'), null);
  assert.equal(w.beads, pack.beads);
  assert.equal(Meta.grant(w, 'beads2', 'A3'), pack, 'a pack can be bought again');

  assert.equal(Meta.noAds(w), false);
  const before = w.beads;
  assert.ok(Meta.grant(w, 'noads', 'B1'));
  assert.equal(Meta.noAds(w), true);
  assert.equal(w.beads, before + Meta.PRODUCTS.find((p) => p.id === 'noads').beads);
  assert.equal(Meta.grant(w, 'noads', 'B2'), null, 'bought once');

  const back = Meta.loadWallet(JSON.parse(JSON.stringify(w)));
  assert.equal(Meta.noAds(back), true);
  assert.equal(Meta.grant(back, 'beads2', 'A3'), null, 'paid orders are remembered across a reload');

  const fresh = Meta.newWallet();
  assert.equal(Meta.restore(fresh, ['noads', 'beads1', 'x']), 1, 'only kept products are restored');
  assert.equal(Meta.noAds(fresh), true);
  assert.equal(fresh.beads, Meta.newWallet().beads, 'restoring pays nothing');
  assert.equal(Meta.restore(fresh, ['noads']), 0);

  const junk = Meta.loadWallet({ owned: ['noads', 'beads1', 5], orders: [1, 'ok'], drawFree: 99, drawAd: -3, drawOpen: 'yes' });
  assert.deepEqual(junk.owned, ['noads']);
  assert.deepEqual(junk.orders, ['ok']);
  assert.deepEqual([junk.drawFree, junk.drawAd, junk.drawOpen], [1, 0, false]);
});
