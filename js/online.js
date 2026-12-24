// online.js — talks to the ranking server (server/worker.js).
// With no address set, the game simply has no online ranking and nothing here is called.
import * as Core from './core.js';

// The address of the ranking server once it is deployed (server/README.md),
// for example 'https://itsem-rank.<account>.workers.dev'. Empty: no online ranking.
export const API = '';

const K = { player: 'itsem.player', outbox: 'itsem.outbox', api: 'itsem.api' };
const OUTBOX_MAX = 8;
const TIMEOUT = 8000;
const ID = /^[a-z0-9]{16,32}$/;
const KEY = /^[a-f0-9]{32,64}$/;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ } };
const drop = (key) => { try { localStorage.removeItem(key); } catch { /* storage unavailable */ } };

// A page opened on this computer may point at a server on this computer with ?api=http://localhost:8787
// (?api=off forgets it). Anywhere else only the address above is used.
function address() {
  let host = '';
  let search = '';
  try { host = location.hostname; search = location.search; } catch { return API; }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return API;
  const m = /[?&]api=([^&#]*)/.exec(search);
  if (m) {
    let v = '';
    try { v = decodeURIComponent(m[1]); } catch { v = ''; }
    if (v === 'off') drop(K.api);
    else if (LOCAL.test(v)) write(K.api, v);
  }
  const saved = read(K.api);
  return typeof saved === 'string' && LOCAL.test(saved) ? saved : API;
}

const base = address().replace(/\/+$/, '');

// This device's player: a random id the server lists scores under, and a secret key only this device holds.
function me(create) {
  const p = read(K.player);
  if (p && ID.test(p.id) && KEY.test(p.key)) return p;
  if (!create) return null;
  const bytes = new Uint8Array(28);
  try { crypto.getRandomValues(bytes); } catch { for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  const made = { id: hex.slice(0, 24), key: hex.slice(24) };
  write(K.player, made);
  return made;
}

async function request(path, body) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(base + path, body
      ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined }
      : { signal: ctl ? ctl.signal : undefined });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null }; // no connection, or the server did not answer in time
  } finally {
    clearTimeout(timer);
  }
}

// worth another try later: no connection, asked too quickly, or the server had a problem
const retryable = (status) => status === 0 || status === 429 || status >= 500;

const outbox = () => {
  const list = read(K.outbox);
  return Array.isArray(list) ? list.filter((r) => r && typeof r === 'object' && Array.isArray(r.log)) : [];
};

function keep(record) {
  const list = outbox();
  list.push(record);
  write(K.outbox, list.slice(-OUTBOX_MAX));
}

const send = (record, name) => request('/v1/submit', { ...me(true), name: name || '', ...record });

let flushing = false;

export const Online = {
  get ready() { return !!base; },

  // Which board a finished game goes on, or null when it does not count:
  // the daily puzzle always, an endless game only without items, a stage only when cleared.
  boardOf(game) {
    if (!game || !game.over || !Array.isArray(game.log)) return null;
    if (game.mode === 'daily') return 'daily';
    if (game.mode === 'classic') return Core.usedAny(game) ? null : 'endless';
    if (game.mode === 'stage') return game.won ? 'stage' : null;
    return null;
  },

  // Sends the game's moves for checking. Resolves to { board, score, improved, total, me: { rank, score, extra } },
  // or null when it could not be sent now (it is kept and sent again later) or was refused.
  async submit(game, name) {
    if (!base || !Online.boardOf(game)) return null;
    const record = {
      rules: Core.RULES_VERSION, mode: game.mode, seed: game.seed, dayKey: game.dayKey || null, stage: game.stage || 0, log: game.log.slice(),
    };
    const r = await send(record, name);
    if (r.status === 200) return r.data;
    if (retryable(r.status)) keep(record);
    return null;
  },

  // Sends whatever could not be sent earlier, one at a time.
  async flush(name) {
    if (!base || flushing) return;
    flushing = true;
    try {
      let list = outbox();
      while (list.length) {
        const r = await send(list[0], name);
        if (retryable(r.status)) break;
        // sent, or refused for good: either way it leaves the queue (re-read it, a game may have ended meanwhile)
        list = outbox().slice(1);
        write(K.outbox, list);
        if (list.length) await new Promise((done) => setTimeout(done, 1700));
      }
    } finally {
      flushing = false;
    }
  },

  // board: 'daily' | 'endless' | 'stage'. Resolves to { top: [{ rank, name, score, extra, me }], me, total }, or null.
  async top(board, day) {
    if (!base) return null;
    const p = me(false);
    const q = [`board=${encodeURIComponent(board)}`];
    if (board === 'daily') q.push(`day=${encodeURIComponent(day)}`);
    if (p) q.push(`id=${p.id}`);
    const r = await request(`/v1/top?${q.join('&')}`);
    return r.status === 200 ? r.data : null;
  },

  // Changes the name shown next to this device's scores. Does nothing before the first score is sent.
  async rename(name) {
    const p = me(false);
    if (!base || !p) return false;
    const r = await request('/v1/name', { ...p, name: name || '' });
    return r.status === 200;
  },
};
