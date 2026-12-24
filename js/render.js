// render.js — draws the board on a canvas and runs every animation.
import { COLS, ROWS, WILD, STONE } from './core.js';

const FACE = 0.86;   // tile face size, as a fraction of a cell
const DEPTH = 0.08;  // thickness of the tile's lower edge; a selected tile sinks into it
const MARGIN = 8;    // px of tray showing around the tiles
const PAD = 2;       // px of breathing room inside each cached tile image

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", sans-serif';
const FONT_NUM = `ui-rounded, "SF Pro Rounded", ${FONT}`;

// amt < 0 darkens toward black, amt > 0 lightens toward white
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const to = amt < 0 ? 0 : 255;
  const k = Math.abs(amt);
  const ch = (v) => Math.round(v + (to - v) * k);
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

// Everything except the six tile colours is shared by all tile themes.
const BASE = {
  light: {
    dark: false,
    lipShade: -0.2,
    gloss: 0.3,
    tray: 'rgba(255,255,255,0.66)',
    slot: 'rgba(29,36,51,0.05)',
    ink: '#1D2433',
    inkText: '#FFFFFF',
    accent: '#FF6A47',
    accentText: '#FFFFFF',
    over: '#B9B4AA',
    overText: '#FFFFFF',
    wild: ['#FFA07A', '#FF6A47'],
    wildLip: '#D9502F',
    wildMark: '#FFFFFF',
    stone: '#D2CDC2',
    stoneLip: '#B3AD9F',
    stoneMark: '#A9A294',
    float: '#1D2433',
  },
  dark: {
    dark: true,
    lipShade: -0.34,
    gloss: 0.12,
    tray: 'rgba(255,255,255,0.035)',
    slot: 'rgba(255,255,255,0.04)',
    ink: '#F1F3F6',
    inkText: '#12161D',
    accent: '#FF7D5C',
    accentText: '#1A0F0B',
    over: '#4A5160',
    overText: '#C9CED8',
    wild: ['#FF9A76', '#F2603F'],
    wildLip: '#B8442A',
    wildMark: '#FFFFFF',
    stone: '#272D39',
    stoneLip: '#171B24',
    stoneMark: '#3D4556',
    float: '#F1F3F6',
  },
};

// Tile themes: the colour of 1 through 6, and the colour of the digit on each.
// Light screens run pale to deep; dark screens run deep to bright.
export const THEME_RAMPS = {
  default: {
    light: { ramp: ['#DCF3E6', '#A9E4D1', '#77CCDD', '#5E9FE8', '#6C73E0', '#4B3FA8'], rampText: ['#14403A', '#0F3F3B', '#0B3442', '#FFFFFF', '#FFFFFF', '#FFFFFF'] },
    dark: { ramp: ['#21403B', '#1F5F58', '#1F7F92', '#3F7FD8', '#7C84F2', '#BBAEFF'], rampText: ['#D8EFE9', '#E6F7F3', '#FFFFFF', '#FFFFFF', '#10122E', '#16123A'] },
  },
  forest: {
    light: { ramp: ['#EEF5D6', '#CFE8A9', '#9DD67E', '#5DB075', '#2F8F6B', '#1F5E50'], rampText: ['#2C4012', '#27420F', '#17400F', '#FFFFFF', '#FFFFFF', '#FFFFFF'] },
    dark: { ramp: ['#23372A', '#2A5238', '#2F7548', '#3F9A5E', '#74C485', '#BEEBB5'], rampText: ['#DDF0DF', '#E9F7EA', '#FFFFFF', '#FFFFFF', '#0F2A17', '#10301A'] },
  },
  sand: {
    light: { ramp: ['#FBF3E0', '#F2E0B8', '#E3C58B', '#C99F5F', '#9C7440', '#5F4426'], rampText: ['#4A3716', '#463311', '#3D2B0C', '#FFFFFF', '#FFFFFF', '#FFFFFF'] },
    dark: { ramp: ['#3A3022', '#55442C', '#775C36', '#A07C45', '#CFA868', '#F2DDAE'], rampText: ['#F0E6D2', '#F7EEDD', '#FFFFFF', '#FFFFFF', '#2E210D', '#33250F'] },
  },
  blossom: {
    light: { ramp: ['#FFF0F3', '#FFD6E0', '#FFB3C7', '#F78FB0', '#D9609A', '#9C3B7D'], rampText: ['#5A2236', '#561C31', '#4E162B', '#FFFFFF', '#FFFFFF', '#FFFFFF'] },
    dark: { ramp: ['#3D2530', '#5E2F45', '#86395E', '#B5497A', '#E478A4', '#FFC2D8'], rampText: ['#F5DCE6', '#FBE8EF', '#FFFFFF', '#FFFFFF', '#35101F', '#3A1223'] },
  },
  sea: {
    light: { ramp: ['#E6F2F5', '#B8DDE6', '#7FBCCF', '#4A8FB0', '#2D6189', '#1B3558'], rampText: ['#143A46', '#103743', '#0A2F3B', '#FFFFFF', '#FFFFFF', '#FFFFFF'] },
    dark: { ramp: ['#1C2C3A', '#1F4257', '#256080', '#3384AD', '#6DB4D6', '#BFE4F2'], rampText: ['#D9E8F0', '#E6F2F7', '#FFFFFF', '#FFFFFF', '#0C2532', '#0E2A38'] },
  },
};

// The colour of the line while a chain is being drawn: [line, number on it]. 'ink' is the plain one.
export const LINE_COLORS = {
  ink: { light: [BASE.light.ink, BASE.light.inkText], dark: [BASE.dark.ink, BASE.dark.inkText] },
  sky: { light: ['#2F86E0', '#FFFFFF'], dark: ['#6DB6FF', '#06203A'] },
  grape: { light: ['#7B55E0', '#FFFFFF'], dark: ['#B59CFF', '#1C0F45'] },
  mint: { light: ['#0FA380', '#FFFFFF'], dark: ['#52D9B5', '#06281F'] },
};

const made = new Map();

// mode is 'light' or 'dark'; theme is a key of THEME_RAMPS, line a key of LINE_COLORS
export function makePalette(mode, theme = 'default', line = 'ink') {
  const m = mode === 'dark' ? 'dark' : 'light';
  const t = THEME_RAMPS[theme] ? theme : 'default';
  const l = LINE_COLORS[line] ? line : 'ink';
  const name = `${m}-${t}-${l}`;
  if (!made.has(name)) {
    const p = { ...BASE[m], ...THEME_RAMPS[t][m], name };
    [p.ink, p.inkText] = LINE_COLORS[l][m];
    p.lip = p.ramp.map((c) => shade(c, p.lipShade));
    p.confetti = [p.accent, p.ramp[3], p.ramp[2], p.ramp[4], '#FFC24D'];
    made.set(name, p);
  }
  return made.get(name);
}

export const PALETTES = { light: makePalette('light'), dark: makePalette('dark') };

export const EASE = {
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inQuad: (t) => t * t,
  inBack: (t) => 2.70158 * t * t * t - 1.70158 * t * t,
  outBack: (t) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx, cx, cy, R) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? R : R * 0.4;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

const keyOf = (tile) => (tile.k === STONE ? 's' : tile.k === WILD ? 'w' : `n${tile.v}`);

export class Renderer {
  constructor(canvas, chip) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.chip = chip;
    this.palette = PALETTES.light;
    this.sprites = new Map();
    this.tweens = [];
    this.particles = [];
    this.floaters = [];
    this.rings = [];
    this.path = [];
    this.pathState = 'idle';
    this.selIds = new Set();
    this.pointer = null;
    this.hint = null;
    this.hintIds = new Set();
    this.hintGhost = false;
    this.hintSticky = false;
    this.hintT0 = 0;
    this.w = 0; this.h = 0; this.cell = 0; this.ox = 0; this.oy = 0; this.dpr = 1;
    this.atlas = null;
    this.atlasKey = '';
    this.running = false;
    this.last = 0;
    this._frame = this._frame.bind(this);
  }

  // ---------- layout ----------

  resize() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.floor(box.width);
    const h = Math.floor(box.height);
    if (w <= 0 || h <= 0) return;
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.w = w; this.h = h;
    this.cell = Math.max(8, Math.floor(Math.min((w - MARGIN * 2) / COLS, (h - MARGIN * 2) / ROWS)));
    this.ox = Math.round((w - this.cell * COLS) / 2);
    this.oy = Math.round((h - this.cell * ROWS) / 2);
    this._placeChip();
    this.draw();
  }

  center(r, c) {
    return { x: this.ox + (c + 0.5) * this.cell, y: this.oy + (r + 0.5) * this.cell };
  }

  // where a selected tile's face sits once it has sunk
  node(r, c) {
    const p = this.center(r, c);
    p.y += this.cell * DEPTH * 0.3;
    return p;
  }

  // Returns the cell under a point, or null in the gaps between tiles so diagonal drags stay clean.
  cellAt(x, y) {
    if (!this.cell) return null;
    const c = Math.floor((x - this.ox) / this.cell);
    const r = Math.floor((y - this.oy) / this.cell);
    if (r < 0 || c < 0 || r >= ROWS || c >= COLS) return null;
    const p = this.center(r, c);
    const reach = this.cell * 0.4;
    if ((x - p.x) ** 2 + (y - p.y) ** 2 > reach * reach) return null;
    return [r, c];
  }

  // ---------- cached tile images ----------
  // Every kind of tile is painted once into a small canvas, then stamped each frame.

  _atlas() {
    const key = `${this.cell}|${this.dpr}|${this.palette.name}`;
    if (this.atlasKey === key && this.atlas) return this.atlas;
    const P = this.palette;
    const S = this.cell * FACE;
    const D = this.cell * DEPTH;
    const rad = S * 0.27;
    const W = Math.ceil((S + PAD * 2) * this.dpr);
    const H = Math.ceil((S + D + PAD * 2) * this.dpr);
    const make = (paint) => {
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const g = c.getContext('2d');
      g.scale(this.dpr, this.dpr);
      g.translate(PAD, PAD);
      paint(g);
      return c;
    };
    const lip = (color) => make((g) => {
      g.fillStyle = color;
      roundRect(g, 0, D, S, S, rad);
      g.fill();
    });
    const face = (fill, mark) => make((g) => {
      if (Array.isArray(fill)) {
        const grad = g.createLinearGradient(0, 0, S, S);
        grad.addColorStop(0, fill[0]);
        grad.addColorStop(1, fill[1]);
        g.fillStyle = grad;
      } else g.fillStyle = fill;
      roundRect(g, 0, 0, S, S, rad);
      g.fill();
      const gloss = g.createLinearGradient(0, 0, 0, S * 0.62);
      gloss.addColorStop(0, `rgba(255,255,255,${P.gloss})`);
      gloss.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gloss;
      roundRect(g, 0, 0, S, S, rad);
      g.fill();
      if (mark) mark(g);
    });
    const digit = (v, color) => (g) => {
      g.fillStyle = color;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `800 ${Math.round(S * 0.5)}px ${FONT_NUM}`;
      g.fillText(String(v), S / 2, S / 2 + S * 0.035);
    };
    const a = { lip: {}, face: {}, blank: {} };
    P.ramp.forEach((color, i) => {
      const k = `n${i + 1}`;
      a.lip[k] = lip(P.lip[i]);
      a.face[k] = face(color, digit(i + 1, P.rampText[i]));
      a.blank[k] = face(color, null);
    });
    a.lip.w = lip(P.wildLip);
    a.face.w = face(P.wild, (g) => { g.fillStyle = P.wildMark; star(g, S / 2, S / 2, S * 0.27); g.fill(); });
    a.blank.w = face(P.wild, null);
    a.lip.s = lip(P.stoneLip);
    a.face.s = face(P.stone, (g) => {
      g.strokeStyle = P.stoneMark;
      g.lineWidth = Math.max(1.5, S * 0.07);
      g.lineCap = 'round';
      const d = S * 0.15;
      g.beginPath();
      g.moveTo(S / 2 - d, S / 2 - d); g.lineTo(S / 2 + d, S / 2 + d);
      g.moveTo(S / 2 + d, S / 2 - d); g.lineTo(S / 2 - d, S / 2 + d);
      g.stroke();
    });
    a.blank.s = a.face.s;
    this.atlas = a;
    this.atlasKey = key;
    return a;
  }

  // ---------- sprites ----------

  _add(tile, x, y, s = 1, a = 1) {
    const sp = { id: tile.id, tile, x, y, s, a, sel: 0, sq: 0 };
    this.sprites.set(tile.id, sp);
    return sp;
  }

  sync(board, { intro = false } = {}) {
    this.sprites.clear();
    this.tweens.length = 0;
    this.particles.length = 0;
    this.floaters.length = 0;
    this.rings.length = 0;
    this.setPath([], 'idle', 0);
    this.setHint(null);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = board[r][c];
        if (!t) continue;
        const sp = this._add(t, c, r, intro ? 0 : 1, intro ? 0 : 1);
        if (intro) this.tween(sp, { s: 1, a: 1 }, 340, { ease: EASE.outBack, delay: 40 + (r + c) * 24 });
      }
    }
    this.kick();
  }

  // Moves every sprite to where the board says it is now (used after a shuffle).
  reconcile(board) {
    const jobs = [];
    const alive = new Set();
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = board[r][c];
        if (!t) continue;
        alive.add(t.id);
        let sp = this.sprites.get(t.id);
        if (!sp) {
          sp = this._add(t, c, r, 0, 0);
          jobs.push(this.tween(sp, { s: 1, a: 1 }, 300, { ease: EASE.outBack, delay: 120 }));
        } else if (sp.x !== c || sp.y !== r) {
          jobs.push(this.tween(sp, { x: c, y: r }, 440, { ease: EASE.outCubic }));
        }
      }
    }
    for (const sp of [...this.sprites.values()]) {
      if (alive.has(sp.id)) continue;
      jobs.push(this.tween(sp, { s: 0, a: 0 }, 180).then(() => this.sprites.delete(sp.id)));
    }
    return Promise.all(jobs);
  }

  // Tiles sink away one after another: the end of a game.
  drain() {
    const jobs = [];
    for (const sp of this.sprites.values()) {
      jobs.push(this.tween(sp, { s: 0.72, a: 0.3 }, 420, { ease: EASE.outCubic, delay: (sp.x + (ROWS - sp.y)) * 26 }));
    }
    return Promise.all(jobs);
  }

  _spriteAt(r, c) {
    for (const sp of this.sprites.values()) if (sp.x === c && sp.y === r) return sp;
    return null;
  }

  // ---------- selection, hint ----------

  setPath(path, state, sum) {
    const grew = path.length > this.path.length;
    this.path = path.map((p) => p.slice());
    this.pathState = path.length ? state : 'idle';
    this.selIds = new Set();
    for (const [r, c] of this.path) {
      const sp = this._spriteAt(r, c);
      if (sp) this.selIds.add(sp.id);
    }
    if (grew && this.cell) {
      const [r, c] = this.path[this.path.length - 1];
      const p = this.node(r, c);
      const P = this.palette;
      this.ring(p.x, p.y, this.cell * 0.3, this.cell * 0.62, state === 'exact' ? P.accent : state === 'over' ? P.over : P.ink, 260, this.cell * 0.07);
    }
    if (this.chip) {
      if (this.path.length) {
        this.chip.textContent = String(sum);
        this.chip.dataset.state = state;
        this.chip.classList.add('on');
        this._placeChip();
      } else {
        this.chip.classList.remove('on');
      }
    }
    this.kick();
  }

  _placeChip() {
    if (!this.chip || !this.path.length) return;
    const [r, c] = this.path[this.path.length - 1];
    const p = this.center(r, c);
    this.chip.style.left = `${p.x}px`;
    this.chip.style.top = `${p.y - this.cell * 0.98}px`;
  }

  setPointer(pt) {
    this.pointer = pt;
    this.kick();
  }

  // ghost: a dot runs along the hint. sticky: the hint stays up while a chain is being drawn.
  setHint(path, ghost = false, sticky = false) {
    this.hint = path && path.length ? path.map((p) => p.slice()) : null;
    this.hintGhost = ghost;
    this.hintSticky = sticky && !!this.hint;
    this.hintT0 = performance.now();
    this.hintIds = new Set();
    if (this.hint) {
      for (const [r, c] of this.hint) {
        const sp = this._spriteAt(r, c);
        if (sp) this.hintIds.add(sp.id);
      }
    }
    this.kick();
  }

  shake() {
    const el = this.canvas;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  // ---------- animation ----------

  tween(obj, to, dur, { ease = EASE.outCubic, delay = 0 } = {}) {
    return new Promise((res) => {
      this.tweens.push({ obj, to, from: null, t0: performance.now() + delay, dur, ease, res });
      this.kick();
    });
  }

  ring(x, y, r0, r1, color, dur = 420, width = 3) {
    this.rings.push({ x, y, r0, r1, color, t0: performance.now(), dur, width });
    this.kick();
  }

  burst(x, y, color, n = 7) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = this.cell * (1.6 + Math.random() * 3.4);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - this.cell * 1.2,
        size: this.cell * (0.045 + Math.random() * 0.05),
        life: 0, max: 0.38 + Math.random() * 0.24, color, rect: false, rot: 0, spin: 0,
      });
    }
  }

  confetti(x, y, n) {
    const colors = this.palette.confetti;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
      const v = this.cell * (4 + Math.random() * 7);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        size: this.cell * (0.07 + Math.random() * 0.06),
        life: 0, max: 0.8 + Math.random() * 0.6,
        color: colors[i % colors.length], rect: true,
        rot: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 18,
      });
    }
  }

  float(text, x, y, color, big = false) {
    this.floaters.push({ text, x, y, t0: performance.now(), dur: big ? 1100 : 900, color, big });
    this.kick();
  }

  _colorOf(tile) {
    const P = this.palette;
    if (tile.k === STONE) return P.stoneMark;
    if (tile.k === WILD) return P.wild[1];
    return tile.v >= 5 ? P.ramp[3] : P.ramp[Math.max(1, tile.v - 1)];
  }

  // Plays one move: the chain pops, stones crumble, tiles fall and squash, new tiles drop in.
  async playResult(res) {
    const P = this.palette;
    const cell = this.cell;
    const pops = [];
    res.removed.forEach((it, i) => {
      const sp = this.sprites.get(it.tile.id);
      if (!sp) return;
      const delay = i * 28;
      setTimeout(() => {
        const p = this.center(sp.y, sp.x);
        this.burst(p.x, p.y, this._colorOf(it.tile));
        this.ring(p.x, p.y, cell * 0.25, cell * 0.7, this._colorOf(it.tile), 320, cell * 0.06);
      }, delay + 70);
      pops.push(this.tween(sp, { s: 0, a: 0 }, 190, { ease: EASE.inBack, delay }).then(() => this.sprites.delete(sp.id)));
    });
    const tail = (res.removed.length - 1) * 28;
    for (const it of res.broken) {
      const sp = this.sprites.get(it.tile.id);
      if (!sp) continue;
      setTimeout(() => {
        const p = this.center(sp.y, sp.x);
        this.burst(p.x, p.y, P.stoneMark, 10);
      }, tail + 60);
      pops.push(this.tween(sp, { s: 0, a: 0 }, 200, { ease: EASE.inBack, delay: tail }).then(() => this.sprites.delete(sp.id)));
    }

    const lastCell = res.path[res.path.length - 1];
    const lp = this.center(lastCell[0], lastCell[1]);
    const strong = res.len >= 5;
    const label = res.mult > 1 ? `+${res.gained}  ×${res.mult}` : `+${res.gained}`;
    this.float(label, lp.x, lp.y - cell * 0.2, res.hasWild || res.mult > 1 ? P.accent : P.float, strong);
    if (strong) {
      setTimeout(() => {
        this.ring(lp.x, lp.y, cell * 0.4, cell * (1.3 + 0.3 * res.len), P.accent, 620, cell * 0.09);
      }, tail + 40);
    }
    if (res.len >= 6) {
      let cx = 0, cy = 0;
      for (const [r, c] of res.path) { const p = this.center(r, c); cx += p.x; cy += p.y; }
      setTimeout(() => this.confetti(cx / res.len, cy / res.len, 14 + res.len * 3), tail + 40);
    }
    await Promise.all(pops);

    if (res.wild) {
      const sp = this._add(res.wild.tile, res.wild.c, res.wild.r, 0, 1);
      this.tween(sp, { s: 1 }, 280, { ease: EASE.outBack });
    }
    await this._drop(res);
  }

  // The hammer: one tile cracks, then the column settles.
  async playHammer(res) {
    const it = res.removed[0];
    const sp = this.sprites.get(it.tile.id);
    if (sp) {
      const p = this.center(sp.y, sp.x);
      const color = this._colorOf(it.tile);
      this.ring(p.x, p.y, this.cell * 0.2, this.cell * 1.1, this.palette.accent, 420, this.cell * 0.09);
      this.burst(p.x, p.y, color, 14);
      await this.tween(sp, { s: 0, a: 0 }, 170, { ease: EASE.inBack });
      this.sprites.delete(sp.id);
    }
    await this._drop(res);
  }

  async _drop(res) {
    const land = (sp, dist) => {
      sp.sq = Math.min(0.17, 0.07 + 0.03 * dist);
      this.tween(sp, { sq: 0 }, 300, { ease: EASE.outBack });
    };
    const drops = [];
    for (const f of res.falls) {
      const sp = this.sprites.get(f.id);
      if (!sp) continue;
      const dist = f.toR - f.fromR;
      drops.push(this.tween(sp, { y: f.toR }, 130 + 42 * dist, { ease: EASE.inQuad }).then(() => land(sp, dist)));
    }
    for (const s of res.spawns) {
      const sp = this._add(s.tile, s.c, s.fromR, 1, 1);
      const dist = s.toR - s.fromR;
      drops.push(this.tween(sp, { y: s.toR }, 130 + 42 * dist, { ease: EASE.inQuad, delay: 30 }).then(() => land(sp, dist)));
    }
    await Promise.all(drops);
  }

  kick() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this._frame);
  }

  _frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;

    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      if (now < tw.t0) continue;
      if (!tw.from) {
        tw.from = {};
        for (const k in tw.to) tw.from[k] = tw.obj[k];
      }
      const k = tw.dur <= 0 ? 1 : Math.min(1, (now - tw.t0) / tw.dur);
      const e = tw.ease(k);
      for (const key in tw.to) tw.obj[key] = tw.from[key] + (tw.to[key] - tw.from[key]) * e;
      if (k >= 1) {
        for (const key in tw.to) tw.obj[key] = tw.to[key];
        this.tweens.splice(i, 1);
        tw.res();
      }
    }

    let settling = false;
    for (const sp of this.sprites.values()) {
      const goal = this.selIds.has(sp.id) ? 1 : 0;
      if (sp.sel !== goal) {
        sp.sel += (goal - sp.sel) * Math.min(1, dt * 22);
        if (Math.abs(goal - sp.sel) < 0.01) sp.sel = goal; else settling = true;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
      p.vy += this.cell * (p.rect ? 16 : 9) * dt;
      if (p.rect) { p.vx *= 1 - 1.6 * dt; p.rot += p.spin * dt; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      if (now - this.floaters[i].t0 >= this.floaters[i].dur) this.floaters.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      if (now - this.rings[i].t0 >= this.rings[i].dur) this.rings.splice(i, 1);
    }

    // A drawing error must never stop the loop: a frozen board would lock the whole game.
    try { this.draw(now); } catch (err) { console.error(err); }

    const busy = this.tweens.length || this.particles.length || this.floaters.length || this.rings.length ||
      this.path.length || this.hint || settling;
    if (busy) requestAnimationFrame(this._frame);
    else this.running = false;
  }

  // ---------- drawing ----------

  draw(now = performance.now()) {
    const { ctx, dpr, w, h, cell, ox, oy } = this;
    const P = this.palette;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!cell) return;
    const A = this._atlas();

    // tray and empty slots
    ctx.fillStyle = P.tray;
    roundRect(ctx, ox - MARGIN, oy - MARGIN, cell * COLS + MARGIN * 2, cell * ROWS + MARGIN * 2, cell * 0.36);
    ctx.fill();
    ctx.fillStyle = P.slot;
    const inset = cell * (1 - FACE) / 2;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        roundRect(ctx, ox + c * cell + inset, oy + r * cell + inset, cell - inset * 2, cell - inset * 2, cell * 0.23);
        ctx.fill();
      }
    }

    ctx.save();
    roundRect(ctx, ox - MARGIN, oy - MARGIN, cell * COLS + MARGIN * 2, cell * ROWS + MARGIN * 2, cell * 0.36);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const pulse = this.hint ? Math.sin(Math.max(0, now - this.hintT0) / 240) : 0;
    for (const sp of this.sprites.values()) this._tile(sp, P, A, pulse);

    if (this.hint && (!this.path.length || this.hintSticky)) this._hint(P, now, pulse);
    if (this.path.length) this._chain(P);
    ctx.restore();

    for (const g of this.rings) {
      const k = Math.min(1, Math.max(0, (now - g.t0) / g.dur));
      ctx.globalAlpha = (1 - k) * 0.7;
      ctx.strokeStyle = g.color;
      ctx.lineWidth = g.width * (1 - k * 0.6);
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.r0 + (g.r1 - g.r0) * EASE.outCubic(k), 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
      ctx.fillStyle = p.color;
      if (p.rect) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size * 0.3, p.size, p.size * 0.6);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of this.floaters) {
      const k = Math.min(1, Math.max(0, (now - f.t0) / f.dur));
      const pop = k < 0.18 ? EASE.outBack(k / 0.18) : 1;
      ctx.globalAlpha = k < 0.65 ? 1 : 1 - (k - 0.65) / 0.35;
      ctx.font = `800 ${Math.round(cell * (f.big ? 0.46 : 0.36) * pop)}px ${FONT_NUM}`;
      const half = ctx.measureText(f.text).width / 2 + cell * 0.12; // keep the whole label on the board
      const x = Math.min(w - half, Math.max(half, f.x));
      const y = Math.max(cell * 0.35, f.y - EASE.outCubic(k) * cell * 0.95);
      ctx.lineJoin = 'round';
      ctx.lineWidth = cell * 0.1;
      ctx.strokeStyle = P.dark ? 'rgba(15,19,26,0.85)' : 'rgba(255,255,255,0.9)';
      ctx.strokeText(f.text, x, y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  _tile(sp, P, A, pulse) {
    const { ctx, cell, ox, oy } = this;
    const hinted = this.hintIds.has(sp.id) && (!this.path.length || this.hintSticky);
    const k = sp.s * (hinted ? 1 + 0.035 * pulse : 1);
    if (k < 0.02 || sp.a <= 0.01) return;
    const S = cell * FACE;
    const D = cell * DEPTH;
    const kx = k * (1 + sp.sq);
    const ky = k * (1 - sp.sq);
    const cx = ox + (sp.x + 0.5) * cell;
    const cy = oy + (sp.y + 0.5) * cell;
    const bottom = cy + ((S + D) / 2) * k; // the base stays planted while the tile squashes
    const w = (S + PAD * 2) * kx;
    const h = (S + D + PAD * 2) * ky;
    const x = cx - w / 2;
    const y = bottom + PAD * ky - h;
    const press = D * ky * 0.8 * sp.sel;
    const key = keyOf(sp.tile);

    ctx.globalAlpha = sp.a;
    ctx.drawImage(A.lip[key], x, y, w, h);
    ctx.drawImage(this.selIds.has(sp.id) ? A.blank[key] : A.face[key], x, y + press, w, h);
    if (hinted) {
      ctx.globalAlpha = sp.a * (0.6 + 0.35 * pulse);
      ctx.strokeStyle = P.accent;
      ctx.lineWidth = Math.max(2, cell * 0.05);
      roundRect(ctx, cx - (S * kx) / 2, y + PAD * ky, S * kx, S * ky, S * 0.27 * k);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  _glyph(tile, cx, cy, color) {
    const { ctx, cell } = this;
    const S = cell * FACE;
    ctx.fillStyle = color;
    if (tile.k === WILD) {
      star(ctx, cx, cy, S * 0.25);
      ctx.fill();
    } else {
      ctx.font = `800 ${Math.round(S * 0.48)}px ${FONT_NUM}`;
      ctx.fillText(String(tile.v), cx, cy + S * 0.035);
    }
  }

  _chain(P) {
    const { ctx, cell } = this;
    const st = this.pathState;
    const color = st === 'exact' ? P.accent : st === 'over' ? P.over : P.ink;
    const text = st === 'exact' ? P.accentText : st === 'over' ? P.overText : P.inkText;
    const pts = this.path.map(([r, c]) => this.node(r, c));
    const trace = () => {
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    };

    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (st === 'exact') {
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = cell * 0.42;
      trace();
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = cell * 0.2;
    trace();
    ctx.stroke();

    if (this.pointer) {
      const lastPt = pts[pts.length - 1];
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = cell * 0.1;
      ctx.beginPath();
      ctx.moveTo(lastPt.x, lastPt.y);
      ctx.lineTo(this.pointer.x, this.pointer.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.fillStyle = color;
    this.path.forEach(([r, c], i) => {
      const sp = this._spriteAt(r, c);
      const k = sp ? sp.sel : 1;
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, cell * 0.31 * (0.6 + 0.4 * k), 0, Math.PI * 2);
      ctx.fill();
    });
    this.path.forEach(([r, c], i) => {
      const sp = this._spriteAt(r, c);
      if (sp) this._glyph(sp.tile, pts[i].x, pts[i].y, text);
    });
  }

  _hint(P, now, pulse) {
    const { ctx, cell } = this;
    const pts = this.hint.map(([r, c]) => this.center(r, c));
    ctx.strokeStyle = P.accent;
    ctx.globalAlpha = 0.34 + 0.1 * pulse;
    ctx.lineWidth = cell * 0.07;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([cell * 0.02, cell * 0.16]);
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    if (this.hintSticky) { // where the chain starts
      ctx.fillStyle = P.accent;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, cell * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (this.hintGhost && pts.length > 1 && !this.path.length) {
      const seg = 380;
      const travel = (pts.length - 1) * seg;
      // a frame's timestamp can be a hair earlier than the moment the hint was set
      const u = Math.max(0, now - this.hintT0) % (travel + 900);
      const f = Math.min(pts.length - 1, u / seg);
      const i = Math.min(pts.length - 2, Math.floor(f));
      const k = EASE.outCubic(Math.min(1, f - i));
      const x = pts[i].x + (pts[i + 1].x - pts[i].x) * k;
      const y = pts[i].y + (pts[i + 1].y - pts[i].y) * k;
      const fade = u > travel ? Math.max(0, 1 - (u - travel) / 500) : Math.min(1, u / 200);
      ctx.globalAlpha = 0.9 * fade;
      ctx.fillStyle = P.accent;
      ctx.beginPath();
      ctx.arc(x, y, cell * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.25 * fade;
      ctx.beginPath();
      ctx.arc(x, y, cell * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
}
