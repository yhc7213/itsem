// The ranking server, run for real against a local SQLite database: node --test tests/server.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Core from '../js/core.js';
import worker from '../server/worker.js';
import { openLocalD1 } from '../server/d1-local.mjs';

const ORIGIN = 'https://yhc7213.github.io';
const today = new Date().toISOString().slice(0, 10);
const dayFrom = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

const newEnv = (extra = {}) => ({ DB: openLocalD1(), ORIGINS: ORIGIN, MIN_GAP_MS: 0, ...extra });

const player = (n) => ({ id: `player${String(n).padStart(12, '0')}`, key: String(n).padStart(32, 'a') });

async function call(env, method, path, body, origin = ORIGIN) {
  const res = await worker.fetch(new Request(`https://rank.test${path}`, {
    method,
    headers: { origin, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
  return { status: res.status, headers: res.headers, data: res.status === 204 ? null : await res.json() };
}

// Plays a whole game; pick decides which of the chains found is taken.
function playOut(setup, pick = (list) => list[0], prepare = null) {
  const s = Core.newGame(setup);
  if (prepare) prepare(s);
  const rng = Core.makeRng(setup.seed ^ 0x5bd1e995);
  while (!s.over) {
    const list = Core.searchPaths(s.board, s.target, { mode: 'collect', limit: 12, nodeCap: 6000, rng });
    Core.applyPath(s, pick(list));
  }
  return s;
}

const shortest = (list) => list.slice().sort((a, b) => a.length - b.length)[0];
const longest = (list) => list.slice().sort((a, b) => b.length - a.length)[0];

const entry = (p, s, name = '') => ({
  ...p, name, rules: Core.RULES_VERSION, mode: s.mode, seed: s.seed, dayKey: s.dayKey, stage: s.stage || 0, log: s.log,
});

const dailySetup = (key = today) => ({ mode: 'daily', seed: Core.dailySeed(key), dayKey: key });

test('a daily score is checked by playing it back, then ranked', async () => {
  const env = newEnv();
  const weak = playOut(dailySetup(), shortest);
  const strong = playOut(dailySetup(), longest);
  assert.ok(strong.score > weak.score);

  let r = await call(env, 'POST', '/v1/submit', entry(player(1), weak, '가나다'));
  assert.equal(r.status, 200);
  assert.deepEqual({ board: r.data.board, score: r.data.score, rank: r.data.me.rank, total: r.data.total, improved: r.data.improved },
    { board: 'daily', score: weak.score, rank: 1, total: 1, improved: true });

  r = await call(env, 'POST', '/v1/submit', entry(player(2), strong, '라마바'));
  assert.equal(r.data.me.rank, 1);
  assert.equal(r.data.total, 2);

  // the claimed score is not even sent: what counts is what the moves add up to
  r = await call(env, 'POST', '/v1/submit', { ...entry(player(1), weak, '가나다'), score: 9999999 });
  assert.equal(r.data.score, weak.score);
  assert.equal(r.data.improved, false);
  assert.equal(r.data.me.rank, 2);

  const board = await call(env, 'GET', `/v1/top?board=daily&day=${today}&id=${player(1).id}`);
  assert.equal(board.status, 200);
  assert.deepEqual(board.data.top, [
    { rank: 1, name: '라마바', score: strong.score, extra: 0, me: false },
    { rank: 2, name: '가나다', score: weak.score, extra: 0, me: true },
  ]);
  assert.deepEqual(board.data.me, { rank: 2, score: weak.score, extra: 0 });
  assert.ok(!JSON.stringify(board.data).includes(player(2).id), 'other players\' ids are not handed out');

  // without an id the list still comes back
  const anon = await call(env, 'GET', `/v1/top?board=daily&day=${today}`);
  assert.equal(anon.data.me, null);
  assert.equal(anon.data.total, 2);
});

test('a record that does not play back is refused and leaves nothing behind', async () => {
  const env = newEnv();
  const s = playOut(dailySetup(), longest);
  const good = entry(player(1), s);
  const cases = [
    [{ ...good, log: [...s.log, s.log[0]] }, 422, 'replay'],
    [{ ...good, log: s.log.slice(0, -1) }, 422, 'unfinished'],
    [{ ...good, log: s.log.map((op, i) => (i === 2 ? 'pAB' : op)) }, 422, 'replay'],
    [{ ...good, seed: s.seed + 1 }, 422, 'seed'],
    [{ ...good, dayKey: dayFrom(-5), seed: Core.dailySeed(dayFrom(-5)) }, 422, 'day'],
    [{ ...good, dayKey: 'yesterday' }, 422, 'day'],
    [{ ...good, rules: Core.RULES_VERSION - 1 }, 409, 'rules'],
    [{ ...good, mode: 'duel' }, 400, 'bad_mode'],
    [{ ...good, log: 'pAB' }, 422, 'replay'],
    [{ ...good, id: 'short' }, 400, 'bad_player'],
    [{ ...good, key: 'not-hex' }, 400, 'bad_player'],
  ];
  for (const [body, status, code] of cases) {
    const r = await call(env, 'POST', '/v1/submit', body);
    assert.deepEqual([r.status, r.data.error], [status, code], code);
  }
  const bad = await worker.fetch(new Request('https://rank.test/v1/submit', { method: 'POST', body: '{nope' }), env);
  assert.equal(bad.status, 400);
  const board = await call(env, 'GET', `/v1/top?board=daily&day=${today}`);
  assert.equal(board.data.total, 0);
  assert.equal(await env.DB.prepare('SELECT COUNT(*) AS n FROM players').first('n'), 0);
});

test('yesterday and tomorrow by the server clock are still accepted, for players in other time zones', async () => {
  const env = newEnv();
  for (const [n, offset] of [[1, -1], [2, 1]]) {
    const key = dayFrom(offset);
    const r = await call(env, 'POST', '/v1/submit', entry(player(n), playOut(dailySetup(key), shortest)));
    assert.equal(r.status, 200, key);
    const board = await call(env, 'GET', `/v1/top?board=daily&day=${key}`);
    assert.equal(board.data.total, 1);
  }
});

test('only the device that made a player can post as it', async () => {
  const env = newEnv();
  const s = playOut(dailySetup(), shortest);
  assert.equal((await call(env, 'POST', '/v1/submit', entry(player(1), s, '주인'))).status, 200);
  const thief = { ...entry(player(1), playOut(dailySetup(), longest), '도둑'), key: 'b'.repeat(32) };
  const r = await call(env, 'POST', '/v1/submit', thief);
  assert.deepEqual([r.status, r.data.error], [403, 'wrong_key']);
  const board = await call(env, 'GET', `/v1/top?board=daily&day=${today}`);
  assert.deepEqual(board.data.top.map((x) => [x.name, x.score]), [['주인', s.score]]);
});

test('names are cleaned, can be changed, and an empty one is allowed', async () => {
  const env = newEnv();
  const s = playOut(dailySetup(), shortest);
  await call(env, 'POST', '/v1/submit', entry(player(1), s, '  <b>아주아주긴이름입니다</b> '));
  let board = await call(env, 'GET', `/v1/top?board=daily&day=${today}`);
  assert.equal(board.data.top[0].name, 'b아주아주긴이름', 'markup characters go, eight characters stay');
  let r = await call(env, 'POST', '/v1/name', { ...player(1), name: '새이름' });
  assert.deepEqual([r.status, r.data.name], [200, '새이름']);
  board = await call(env, 'GET', `/v1/top?board=daily&day=${today}`);
  assert.equal(board.data.top[0].name, '새이름');
  r = await call(env, 'POST', '/v1/name', { ...player(1), key: 'c'.repeat(32), name: '남의이름' });
  assert.equal(r.status, 403);
  r = await call(env, 'POST', '/v1/name', { ...player(9), name: '없는사람' });
  assert.deepEqual([r.status, r.data.error], [404, 'no_player']);
  r = await call(env, 'POST', '/v1/name', { ...player(1), name: '' });
  assert.equal(r.data.name, '');
});

test('the endless board takes only games played without items', async () => {
  const env = newEnv();
  // two clean games; whichever scored more goes in first
  const [worse, clean] = [playOut({ mode: 'classic', seed: 777 }, longest), playOut({ mode: 'classic', seed: 779 }, shortest)]
    .sort((a, b) => a.score - b.score);
  let r = await call(env, 'POST', '/v1/submit', entry(player(1), clean));
  assert.deepEqual([r.status, r.data.board, r.data.score, r.data.me.rank], [200, 'endless', clean.score, 1]);

  const helped = playOut({ mode: 'classic', seed: 778 }, longest, (s) => Core.useTurns(s));
  assert.ok(Core.usedAny(helped));
  r = await call(env, 'POST', '/v1/submit', entry(player(2), helped));
  assert.deepEqual([r.status, r.data.error], [422, 'items']);

  // a lower score later does not replace the best one
  assert.ok(worse.score < clean.score);
  r = await call(env, 'POST', '/v1/submit', entry(player(1), worse));
  assert.deepEqual([r.data.improved, r.data.me.score], [false, clean.score]);
});

test('the stage board adds up stars from cleared stages', async () => {
  const env = newEnv();
  const wins = [];
  for (let n = 1; n <= 3; n++) {
    let s = null;
    for (let seed = 1; seed < 60 && !(s && s.won); seed++) s = playOut({ mode: 'stage', seed: n * 1000 + seed, stage: n }, longest);
    assert.ok(s.won, `stage ${n} was cleared`);
    wins.push(s);
  }
  let stars = 0;
  for (const s of wins) {
    stars += s.stars;
    const r = await call(env, 'POST', '/v1/submit', entry(player(1), s, '별지기'));
    assert.deepEqual([r.status, r.data.board, r.data.score, r.data.me.extra], [200, 'stage', stars, s.stage]);
  }
  // clearing a stage again with no more stars changes nothing
  const again = await call(env, 'POST', '/v1/submit', entry(player(1), wins[0], '별지기'));
  assert.deepEqual([again.data.score, again.data.improved], [stars, false]);

  // a stage that ran out of turns is not a clear
  let lost = null;
  for (let seed = 1; seed < 200 && !(lost && !lost.won); seed++) lost = playOut({ mode: 'stage', seed, stage: 60 }, shortest);
  assert.ok(lost && !lost.won);
  const r = await call(env, 'POST', '/v1/submit', entry(player(2), lost));
  assert.deepEqual([r.status, r.data.error], [422, 'not_won']);

  const board = await call(env, 'GET', `/v1/top?board=stage&id=${player(1).id}`);
  assert.deepEqual(board.data.top, [{ rank: 1, name: '별지기', score: stars, extra: 3, me: true }]);
  assert.equal((await call(env, 'GET', '/v1/top?board=nope')).status, 400);
});

test('equal scores rank in the order they arrived, and the list stops at fifty', async () => {
  const env = newEnv();
  const s = playOut(dailySetup(), longest);
  for (let n = 1; n <= 53; n++) {
    const r = await call(env, 'POST', '/v1/submit', entry(player(n), s, `p${n}`));
    assert.equal(r.data.me.rank, n);
    await new Promise((done) => setTimeout(done, 2)); // the clock has to move on between two arrivals
  }
  const board = await call(env, 'GET', `/v1/top?board=daily&day=${today}&id=${player(53).id}`);
  assert.equal(board.data.top.length, 50);
  assert.deepEqual(board.data.top.slice(0, 3).map((x) => x.name), ['p1', 'p2', 'p3']);
  assert.deepEqual(board.data.me, { rank: 53, score: s.score, extra: 0 });
  assert.equal(board.data.total, 53);
});

test('posting again too quickly is turned away', async () => {
  const env = newEnv({ MIN_GAP_MS: 60000 });
  const s = playOut(dailySetup(), shortest);
  assert.equal((await call(env, 'POST', '/v1/submit', entry(player(1), s))).status, 200);
  const r = await call(env, 'POST', '/v1/submit', entry(player(1), s));
  assert.deepEqual([r.status, r.data.error], [429, 'too_fast']);
});

test('browsers on the game\'s page and on localhost may call it; others get no permission', async () => {
  const env = newEnv();
  const pre = await call(env, 'OPTIONS', '/v1/submit');
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(pre.headers.get('access-control-allow-headers'), /content-type/);
  const local = await call(env, 'GET', '/', null, 'http://localhost:5173');
  assert.equal(local.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.deepEqual(local.data, { ok: true, game: 'itsem', rules: Core.RULES_VERSION });
  const other = await call(env, 'GET', '/', null, 'https://example.com');
  assert.equal(other.headers.get('access-control-allow-origin'), null);
  assert.equal((await call(env, 'GET', '/nowhere')).status, 404);
  const big = await call(env, 'POST', '/v1/submit', { pad: 'x'.repeat(210000) });
  assert.deepEqual([big.status, big.data.error], [413, 'too_large']);
});
