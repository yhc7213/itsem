// Tunes the stage mode.
//   node tools/stages.mjs measure [games]   how much each kind of goal a player gets done in 12 turns
//   node tools/stages.mjs [lastStage] [games]   win rate and stars for every stage, for three kinds of bot
import * as Core from '../js/core.js';

const { ROWS, COLS, STONE, WILD, NUM, MAX_V } = Core;
const ORTHO = [[-1, 0], [0, 1], [1, 0], [0, -1]];

// how much a chain helps the goals that are still open
function worth(state, path, types) {
  const b = state.board;
  const len = path.length;
  let v = len * 0.01;
  for (const type of types) {
    if (type === 'score') v += (len * len) / 36;
    else if (type === 'tiles') v += len / 6;
    else if (type === 'long5') v += len >= 5 ? 1 : 0;
    else if (type === 'long6') v += len >= 6 ? 1 : 0;
    else if (type === 'streak') v += len >= 4 ? 1 : 0;
    else if (type === 'six') v += path.filter(([r, c]) => b[r][c].k === NUM && b[r][c].v === MAX_V).length;
    else if (type === 'star') v += 2 * path.filter(([r, c]) => b[r][c].k === WILD).length + (len >= 6 ? 1 : 0);
    else if (type === 'stone') {
      const hit = new Set();
      for (const [r, c] of path) for (const [dr, dc] of ORTHO) {
        const t = b[r + dr] && b[r + dr][c + dc];
        if (t && t.k === STONE) hit.add((r + dr) * COLS + c + dc);
      }
      v += hit.size;
    }
  }
  return v;
}

const open = (s) => s.missions.filter((m) => !m.done).map((m) => m.type);
const best = (s, list) => list.sort((a, b) => worth(s, b, open(s)) - worth(s, a, open(s)))[0];

const bots = {
  // takes the first chain it finds and never looks at the goal
  novice: (s, rng) => Core.searchPaths(s.board, s.target, { mode: 'first', rng }),
  // looks at a handful of chains and takes the one that helps the goal most
  casual: (s, rng) => best(s, Core.searchPaths(s.board, s.target, { mode: 'collect', limit: 10, nodeCap: 4000, rng })),
  // looks at many chains, the longest one included
  expert: (s, rng) => {
    const list = Core.searchPaths(s.board, s.target, { mode: 'collect', limit: 60, nodeCap: 20000, rng });
    const long = Core.searchPaths(s.board, s.target, { mode: 'longest', nodeCap: 20000, rng });
    if (long) list.push(long);
    return best(s, list);
  },
};

function play(state, bot, rng, onMove) {
  let n = 0;
  while (!state.over && n < 200) {
    const path = bot(state, rng) || Core.findPath(state.board, state.target);
    Core.applyPath(state, path);
    if (onMove) onMove(state);
    n += 1;
  }
  return state;
}

const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];

if (process.argv[2] === 'measure') {
  const games = Number(process.argv[3] || 150);
  const types = ['score', 'tiles', 'long5', 'long6', 'six', 'stone', 'streak', 'star'];
  console.log('progress reached in 12 turns; columns are the share of games that reached LESS than the value');
  for (const who of (process.argv[4] || 'novice,casual,expert').split(',')) {
    for (const type of types) {
      for (const level of [1, 6, 12]) {
        if (type === 'stone' && level < 3) continue; // stones only turn up from level 3
        const got = [];
        for (let g = 0; g < games; g++) {
          const config = { n: 1, level, turns: 12, goals: [{ type, goal: 1e9 }], stones: type === 'stone' ? 5 : 0 };
          const s = Core.newGame({ mode: 'stage', seed: 5000 + g, config });
          let top = 0;
          play(s, bots[who], Core.makeRng(900 + g), (st) => { top = Math.max(top, st.missions[0].prog); });
          got.push(top);
        }
        console.log(`${who.padEnd(7)}${type.padEnd(7)} L${String(level).padEnd(3)} 10%:${q(got, 0.1)}  25%:${q(got, 0.25)}  40%:${q(got, 0.4)}  55%:${q(got, 0.55)}  70%:${q(got, 0.7)}  85%:${q(got, 0.85)}`);
      }
    }
  }
} else {
  const last = Number(process.argv[2] || 60);
  const games = Number(process.argv[3] || 40);
  const text = (c) => c.goals.map((g) => `${g.type} ${g.goal}`).join(' + ');
  console.log('stage  goals                         novice        casual        expert      (win%, average stars when won)');
  for (let n = 1; n <= last; n++) {
    const cfg = Core.stageConfig(n);
    const cols = [];
    for (const who of ['novice', 'casual', 'expert']) {
      let wins = 0;
      let stars = 0;
      for (let g = 0; g < games; g++) {
        const s = play(Core.newGame({ mode: 'stage', seed: 7000 + n * 131 + g, stage: n }), bots[who], Core.makeRng(300 + g));
        if (s.won) { wins += 1; stars += s.stars; }
      }
      cols.push(`${String(Math.round((100 * wins) / games)).padStart(3)}% ${wins ? (stars / wins).toFixed(1) : ' - '}★`);
    }
    console.log(`${String(n).padStart(4)}   ${`L${cfg.level} T${cfg.turns} ${text(cfg)}`.padEnd(30)}${cols.join('     ')}`);
  }
}
