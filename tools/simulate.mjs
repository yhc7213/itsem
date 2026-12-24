// Plays many games with three kinds of bot to check the difficulty curve.
// Usage: node tools/simulate.mjs [games]
import * as Core from '../js/core.js';
import { earnFor } from '../js/meta.js';

const GAMES = Number(process.argv[2] || 200);

const bots = {
  // takes the first chain it stumbles on: a brand-new player
  novice: (s, rng) => Core.searchPaths(s.board, s.target, { mode: 'first', rng }),
  // looks at a handful of chains and takes the longest: an ordinary player
  casual: (s, rng) => {
    const list = Core.searchPaths(s.board, s.target, { mode: 'collect', limit: 8, nodeCap: 3000, rng });
    return list.sort((a, b) => b.length - a.length)[0];
  },
  // searches hard for the longest chain: a strong player
  expert: (s, rng) => Core.searchPaths(s.board, s.target, { mode: 'longest', nodeCap: 300000, rng }),
};

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)];

for (const [name, bot] of Object.entries(bots)) {
  const clears = [], scores = [], levels = [], lens = [], missions = [], streaks = [], beads = [];
  let capped = 0;
  for (let g = 0; g < GAMES; g++) {
    const s = Core.newGame({ seed: 1000 + g });
    const rng = Core.makeRng(77 + g);
    let n = 0;
    while (!s.over && n < 600) {
      const path = bot(s, rng) || Core.findPath(s.board, s.target);
      lens.push(path.length);
      Core.applyPath(s, path);
      n++;
    }
    if (!s.over) capped++;
    clears.push(s.clears);
    scores.push(s.score);
    levels.push(s.level);
    missions.push(s.missionsDone);
    streaks.push(s.bestStreak);
    beads.push(earnFor(s).total);
  }
  const hist = {};
  for (const l of lens) hist[Math.min(l, 7)] = (hist[Math.min(l, 7)] || 0) + 1;
  const dist = Object.keys(hist).map((k) => `${k}${k === '7' ? '+' : ''}:${Math.round((hist[k] / lens.length) * 100)}%`).join(' ');
  console.log(`        chain lengths ${dist}`);
  console.log(
    `${name.padEnd(7)} clears med ${median(clears)} (p10 ${pct(clears, 0.1)}, p90 ${pct(clears, 0.9)})` +
    ` | score med ${median(scores)} | level med ${median(levels)} | avg chain ${mean(lens).toFixed(2)}` +
    ` | missions med ${median(missions)} | best streak med ${median(streaks)} | beads med ${median(beads)} | hit 600-move cap: ${capped}/${GAMES}`
  );
}
