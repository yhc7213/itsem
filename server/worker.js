// worker.js — 잇셈's ranking server, written for Cloudflare Workers with a D1 database.
//
// It never trusts a score. A player sends the seed of the game and every move they made;
// the server plays the game again with the same rules the browser uses (../js/core.js)
// and records the score that comes out.
//
//   POST /v1/submit   { id, key, name, rules, mode, seed, dayKey, stage, log }
//   POST /v1/name     { id, key, name }
//   GET  /v1/top      ?board=daily|endless|stage [&day=YYYY-MM-DD] [&id=<player id>]
import * as Core from '../js/core.js';
import { cleanName } from '../js/meta.js';

const TOP = 50;
const MAX_BODY = 200000;      // bytes; a long game's record is a few kilobytes
const MAX_STAGE = 5000;
const DAILY_KEEP_DAYS = 14;   // daily boards older than this are cleared away
const ID = /^[a-z0-9]{16,32}$/;
const KEY = /^[a-f0-9]{32,64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

class Bad extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const json = (status, data, headers) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});

// The game's own page and local development pages may call this server from a browser.
function corsFor(request, env) {
  const origin = request.headers.get('origin') || '';
  const allowed = String(env.ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (!origin || !(local || allowed.includes(origin))) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Bad(413, 'too_large');
  let data;
  try { data = JSON.parse(text); } catch { throw new Bad(400, 'bad_json'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Bad(400, 'bad_json');
  return data;
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const dayKeyUTC = (ms) => new Date(ms).toISOString().slice(0, 10);

// A daily puzzle is named by the player's own calendar day, which is never more than a day away from UTC's.
function dayAllowed(key, now) {
  if (typeof key !== 'string' || !DAY.test(key)) return false;
  return [-1, 0, 1].some((d) => dayKeyUTC(now + d * 86400000) === key);
}

// Finds the player, or makes one the first time an id is seen. The key proves later calls come from the same device.
async function signIn(env, body, now, { create }) {
  const { id, key } = body;
  if (typeof id !== 'string' || !ID.test(id) || typeof key !== 'string' || !KEY.test(key)) throw new Bad(400, 'bad_player');
  const hash = await sha256(`${id}:${key}`);
  const name = cleanName(body.name);
  const row = await env.DB.prepare('SELECT key_hash, name, seen FROM players WHERE id = ?1').bind(id).first();
  if (!row) {
    if (!create) throw new Bad(404, 'no_player');
    await env.DB.prepare('INSERT INTO players (id, key_hash, name, created, seen) VALUES (?1, ?2, ?3, ?4, ?4)')
      .bind(id, hash, name, now).run();
    return { id, name };
  }
  if (row.key_hash !== hash) throw new Bad(403, 'wrong_key');
  const gap = Number(env.MIN_GAP_MS == null ? 1500 : env.MIN_GAP_MS);
  if (now - row.seen < gap) throw new Bad(429, 'too_fast');
  await env.DB.prepare('UPDATE players SET name = ?2, seen = ?3 WHERE id = ?1').bind(id, name, now).run();
  return { id, name };
}

// Plays the record back and says which board it belongs on and what it scored there.
function judge(body, now) {
  if (body.rules !== Core.RULES_VERSION) throw new Bad(409, 'rules');
  const { mode, seed, log } = body;
  if (!['daily', 'classic', 'stage'].includes(mode)) throw new Bad(400, 'bad_mode');
  const setup = { mode, seed, dayKey: null, stage: 0 };
  if (mode === 'daily') {
    if (!dayAllowed(body.dayKey, now)) throw new Bad(422, 'day');
    if (seed !== Core.dailySeed(body.dayKey)) throw new Bad(422, 'seed');
    setup.dayKey = body.dayKey;
  }
  if (mode === 'stage') {
    if (!Number.isInteger(body.stage) || body.stage < 1 || body.stage > MAX_STAGE) throw new Bad(400, 'bad_stage');
    setup.stage = body.stage;
  }
  const game = Core.replay(setup, log);
  if (!game) throw new Bad(422, 'replay');
  if (!game.over) throw new Bad(422, 'unfinished');
  if (mode === 'daily') return { board: `daily:${setup.dayKey}`, score: game.score };
  if (mode === 'classic') {
    if (Core.usedAny(game)) throw new Bad(422, 'items'); // the endless board is for games played without items
    return { board: 'endless', score: game.score };
  }
  if (!game.won) throw new Bad(422, 'not_won');
  return { board: 'stage', stage: setup.stage, stars: game.stars };
}

const UPSERT = 'INSERT INTO scores (board, player, score, extra, at) VALUES (?1, ?2, ?3, ?4, ?5) ' +
  'ON CONFLICT(board, player) DO UPDATE SET score = excluded.score, extra = excluded.extra, at = excluded.at ' +
  'WHERE excluded.score > scores.score';

async function standing(env, board, id) {
  const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE board = ?1').bind(board).first('n');
  const mine = id ? await env.DB.prepare('SELECT score, extra, at FROM scores WHERE board = ?1 AND player = ?2').bind(board, id).first() : null;
  if (!mine) return { total: Number(total), me: null };
  // a tie goes to whoever got there first
  const ahead = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE board = ?1 AND (score > ?2 OR (score = ?2 AND at < ?3))')
    .bind(board, mine.score, mine.at).first('n');
  return { total: Number(total), me: { rank: Number(ahead) + 1, score: mine.score, extra: mine.extra } };
}

async function submit(body, env, now) {
  const verdict = judge(body, now); // checked before anything is written, so a bad record leaves no trace
  const player = await signIn(env, body, now, { create: true });
  let score = verdict.score;
  let extra = 0;
  if (verdict.board === 'stage') {
    await env.DB.prepare('INSERT INTO stage_clears (player, stage, stars, at) VALUES (?1, ?2, ?3, ?4) ' +
      'ON CONFLICT(player, stage) DO UPDATE SET stars = excluded.stars, at = excluded.at WHERE excluded.stars > stage_clears.stars')
      .bind(player.id, verdict.stage, verdict.stars, now).run();
    const sum = await env.DB.prepare('SELECT COALESCE(SUM(stars), 0) AS stars, COALESCE(MAX(stage), 0) AS top FROM stage_clears WHERE player = ?1')
      .bind(player.id).first();
    score = Number(sum.stars); // the stage board ranks by stars; `extra` carries the furthest stage
    extra = Number(sum.top);
  }
  const res = await env.DB.prepare(UPSERT).bind(verdict.board, player.id, score, extra, now).run();
  if (verdict.board.startsWith('daily:') && now % 50 === 0) {
    const cutoff = `daily:${dayKeyUTC(now - DAILY_KEEP_DAYS * 86400000)}`;
    await env.DB.prepare("DELETE FROM scores WHERE board LIKE 'daily:%' AND board < ?1").bind(cutoff).run();
  }
  const s = await standing(env, verdict.board, player.id);
  return { ok: true, board: verdict.board.split(':')[0], score, improved: !!(res.meta && res.meta.changes), ...s };
}

async function rename(body, env, now) {
  const player = await signIn(env, body, now, { create: false });
  return { ok: true, name: player.name };
}

async function top(url, env, now) {
  const kind = url.searchParams.get('board');
  let board = kind;
  let day = null;
  if (kind === 'daily') {
    day = url.searchParams.get('day');
    if (!dayAllowed(day, now)) throw new Bad(422, 'day');
    board = `daily:${day}`;
  } else if (kind !== 'endless' && kind !== 'stage') throw new Bad(400, 'bad_board');
  const id = url.searchParams.get('id');
  const me = id && ID.test(id) ? id : null;
  const rows = await env.DB.prepare('SELECT s.player, s.score, s.extra, p.name FROM scores s JOIN players p ON p.id = s.player ' +
    'WHERE s.board = ?1 ORDER BY s.score DESC, s.at ASC LIMIT ?2').bind(board, TOP).all();
  // player ids stay on the server: a row only says whether it is the caller's own
  const list = rows.results.map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, extra: r.extra, me: r.player === me }));
  return { board: kind, day, top: list, ...(await standing(env, board, me)) };
}

export default {
  async fetch(request, env) {
    const cors = corsFor(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    const now = Date.now();
    try {
      if (request.method === 'GET' && url.pathname === '/v1/top') return json(200, await top(url, env, now), cors);
      if (request.method === 'POST' && url.pathname === '/v1/submit') return json(200, await submit(await readBody(request), env, now), cors);
      if (request.method === 'POST' && url.pathname === '/v1/name') return json(200, await rename(await readBody(request), env, now), cors);
      if (request.method === 'GET' && url.pathname === '/') return json(200, { ok: true, game: 'itsem', rules: Core.RULES_VERSION }, cors);
      return json(404, { error: 'not_found' }, cors);
    } catch (err) {
      if (err instanceof Bad) return json(err.status, { error: err.code }, cors);
      console.error(err);
      return json(500, { error: 'server' }, cors);
    }
  },
};
