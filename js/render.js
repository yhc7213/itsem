// render.js — draws the board on a canvas and runs every animation.
import { COLS, ROWS, WILD, STONE } from './core.js';

export const PALETTES = {
  light: {
    ramp: ['#E3F0EA', '#BFE0D3', '#8ECDBF', '#56AFB3', '#3B7FA3', '#2B4A80'],
    rampText: ['#16323A', '#16323A', '#12303A', '#0E2A33', '#FFFFFF', '#FFFFFF'],
    slot: 'rgba(29,36,51,0.05)',
    shadow: 'rgba(29,36,51,0.10)',
    ink: '#1D2433',
    inkText: '#FFFFFF',
    accent: '#FF6A47',
    accentText: '#FFFFFF',
    over: '#B9B4AA',
    overText: '#FFFFFF',
    wildFill: '#FFE6DD',
    wildMark: '#FF6A47',
    stoneFill: '#D5D0C5',
    stoneMark: '#BBB5A8',
    float: '#1D2433',
  },
  dark: {
    ramp: ['#25343B', '#2B4F52', '#2F7370', '#3F9C93', '#7CCFC0', '#D6F3EA'],
    rampText: ['#DCE8E8', '#E3EFEE', '#F1F8F7', '#FFFFFF', '#0E2A2C', '#0E2A2C'],
    slot: 'rgba(255,255,255,0.04)',
    shadow: 'rgba(0,0,0,0.35)',
    ink: '#F1F3F6',
    inkText: '#12161D',
    accent: '#FF7D5C',
    accentText: '#1A0F0B',
    over: '#4A5160',
    overText: '#C9CED8',
    wildFill: '#40261F',
    wildMark: '#FF7D5C',
    stoneFill: '#1B2029',
    stoneMark: '#2E3542',
    float: '#F1F3F6',
  },
};

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans KR", sans-serif';

export const EASE = {
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inBack: (t) => 2.70158 * t * t * t - 1.70158 * t * t,
  outBack: (t) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  // accelerate like a falling object, then a small bounce on landing
  fall: (t) => {
    if (t < 0.7) { const u = t / 0.7; return u * u; }
    const u = (t - 0.7) / 0.3;
    return 1 - 0.045 * Math.sin(u * Math.PI);
  },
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
    this.path = [];
    this.pathState = 'idle';
    this.selIds = new Set();
    this.pointer = null;
    this.hint = null;
    this.hintIds = new Set();
    this.hintGhost = false;
    this.hintT0 = 0;
    this.w = 0; this.h = 0; this.cell = 0; this.ox = 0; this.oy = 0; this.dpr = 1;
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
    this.cell = Math.floor(Math.min(w / COLS, h / ROWS));
    this.ox = Math.round((w - this.cell * COLS) / 2);
    this.oy = Math.round((h - this.cell * ROWS) / 2);
    this._placeChip();
    this.draw();
  }

  center(r, c) {
    return { x: this.ox + (c + 0.5) * this.cell, y: this.oy + (r + 0.5) * this.cell };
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

  // ---------- sprites ----------

  _add(tile, x, y, s = 1, a = 1) {
    const sp = { id: tile.id, tile, x, y, s, a, sel: 0 };
    this.sprites.set(tile.id, sp);
    return sp;
  }

  sync(board, { intro = false } = {}) {
    this.sprites.clear();
    this.tweens.length = 0;
    this.particles.length = 0;
    this.floaters.length = 0;
    this.setPath([], 'idle', 0);
    this.setHint(null);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = board[r][c];
        if (!t) continue;
        const sp = this._add(t, c, r, intro ? 0 : 1, intro ? 0 : 1);
        if (intro) this.tween(sp, { s: 1, a: 1 }, 320, { ease: EASE.outBack, delay: 40 + (r + c) * 22 });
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
          jobs.push(this.tween(sp, { x: c, y: r }, 420, { ease: EASE.outCubic }));
        }
      }
    }
    for (const sp of [...this.sprites.values()]) {
      if (alive.has(sp.id)) continue;
      jobs.push(this.tween(sp, { s: 0, a: 0 }, 180).then(() => this.sprites.delete(sp.id)));
    }
    return Promise.all(jobs);
  }

  // ---------- selection, hint ----------

  setPath(path, state, sum) {
    this.path = path.map((p) => p.slice());
    this.pathState = path.length ? state : 'idle';
    this.selIds = new Set();
    for (const [r, c] of this.path) {
      for (const sp of this.sprites.values()) {
        if (sp.x === c && sp.y === r) { this.selIds.add(sp.id); break; }
      }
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

  setHint(path, ghost = false) {
    this.hint = path && path.length ? path.map((p) => p.slice()) : null;
    this.hintGhost = ghost;
    this.hintT0 = performance.now();
    this.hintIds = new Set();
    if (this.hint) {
      for (const [r, c] of this.hint) {
        for (const sp of this.sprites.values()) {
          if (sp.x === c && sp.y === r) { this.hintIds.add(sp.id); break; }
        }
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

  burst(x, y, color, n = 7) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = this.cell * (1.6 + Math.random() * 3.2);
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - this.cell * 1.2,
        size: this.cell * (0.045 + Math.random() * 0.05),
        life: 0, max: 0.38 + Math.random() * 0.22, color,
      });
    }
  }

  float(text, x, y, color) {
    this.floaters.push({ text, x, y, t0: performance.now(), dur: 900, color });
    this.kick();
  }

  _colorOf(tile) {
    const P = this.palette;
    if (tile.k === STONE) return P.stoneMark;
    if (tile.k === WILD) return P.wildMark;
    return P.ramp[tile.v - 1];
  }

  // Plays one move: chain pops, stones crumble, tiles fall, new tiles drop in.
  async playResult(res) {
    const P = this.palette;
    const pops = [];
    res.removed.forEach((it, i) => {
      const sp = this.sprites.get(it.tile.id);
      if (!sp) return;
      const delay = i * 28;
      setTimeout(() => {
        const p = this.center(sp.y, sp.x);
        this.burst(p.x, p.y, it.tile.v >= 5 ? P.ramp[3] : this._colorOf(it.tile));
      }, delay + 60);
      pops.push(this.tween(sp, { s: 0, a: 0 }, 190, { ease: EASE.inBack, delay }).then(() => this.sprites.delete(sp.id)));
    });
    const tail = (res.removed.length - 1) * 28;
    for (const it of res.broken) {
      const sp = this.sprites.get(it.tile.id);
      if (!sp) continue;
      setTimeout(() => {
        const p = this.center(sp.y, sp.x);
        this.burst(p.x, p.y, P.stoneMark, 9);
      }, tail + 60);
      pops.push(this.tween(sp, { s: 0, a: 0 }, 200, { ease: EASE.inBack, delay: tail }).then(() => this.sprites.delete(sp.id)));
    }
    const lastCell = res.path[res.path.length - 1];
    const lp = this.center(lastCell[0], lastCell[1]);
    this.float(`+${res.gained}`, lp.x, lp.y - this.cell * 0.2, res.hasWild ? P.accent : P.float);
    await Promise.all(pops);

    if (res.wild) {
      const sp = this._add(res.wild.tile, res.wild.c, res.wild.r, 0, 1);
      this.tween(sp, { s: 1 }, 260, { ease: EASE.outBack });
    }

    const drops = [];
    for (const f of res.falls) {
      const sp = this.sprites.get(f.id);
      if (!sp) continue;
      drops.push(this.tween(sp, { y: f.toR }, 170 + 50 * (f.toR - f.fromR), { ease: EASE.fall }));
    }
    for (const s of res.spawns) {
      const sp = this._add(s.tile, s.c, s.fromR, 1, 1);
      drops.push(this.tween(sp, { y: s.toR }, 170 + 50 * (s.toR - s.fromR), { ease: EASE.fall, delay: 30 }));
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
    const dt = Math.min(0.05, (now - this.last) / 1000);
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
        sp.sel += (goal - sp.sel) * Math.min(1, dt * 20);
        if (Math.abs(goal - sp.sel) < 0.01) sp.sel = goal; else settling = true;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
      p.vy += this.cell * 9 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      if (now - this.floaters[i].t0 >= this.floaters[i].dur) this.floaters.splice(i, 1);
    }

    // A drawing error must never stop the loop: a frozen board would lock the whole game.
    try { this.draw(now); } catch (err) { console.error(err); }

    const busy = this.tweens.length || this.particles.length || this.floaters.length ||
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

    ctx.fillStyle = P.slot;
    const pad = cell * 0.06;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        roundRect(ctx, ox + c * cell + pad, oy + r * cell + pad, cell - pad * 2, cell - pad * 2, cell * 0.24);
        ctx.fill();
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox - 2, oy - 2, cell * COLS + 4, cell * ROWS + 4);
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const pulse = this.hint ? Math.sin((now - this.hintT0) / 240) : 0;
    for (const sp of this.sprites.values()) this._tile(sp, P, pulse);

    if (this.hint && !this.path.length) this._hint(P, now, pulse);
    if (this.path.length) this._chain(P);
    ctx.restore();

    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of this.floaters) {
      const k = Math.min(1, (now - f.t0) / f.dur);
      ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      ctx.fillStyle = f.color;
      ctx.font = `800 ${Math.round(cell * 0.36)}px ${FONT}`;
      const y = Math.max(cell * 0.3, f.y - EASE.outCubic(k) * cell * 0.9);
      ctx.fillText(f.text, Math.min(w - cell * 0.7, Math.max(cell * 0.7, f.x)), y);
    }
    ctx.globalAlpha = 1;
  }

  _tile(sp, P, pulse) {
    const { ctx, cell, ox, oy } = this;
    const t = sp.tile;
    let k = sp.s * (1 + 0.05 * sp.sel);
    const hinted = this.hintIds.has(sp.id) && !this.path.length;
    if (hinted) k *= 1 + 0.035 * pulse;
    const size = cell * 0.88 * k;
    if (size < 1 || sp.a <= 0.01) return;
    const cx = ox + (sp.x + 0.5) * cell;
    const cy = oy + (sp.y + 0.5) * cell;
    const x = cx - size / 2;
    const y = cy - size / 2;
    const rad = size * 0.27;

    ctx.globalAlpha = sp.a;
    ctx.fillStyle = P.shadow;
    roundRect(ctx, x, y + cell * 0.035, size, size, rad);
    ctx.fill();

    ctx.fillStyle = t.k === STONE ? P.stoneFill : t.k === WILD ? P.wildFill : P.ramp[t.v - 1];
    roundRect(ctx, x, y, size, size, rad);
    ctx.fill();

    if (hinted) {
      ctx.globalAlpha = sp.a * (0.55 + 0.35 * pulse);
      ctx.strokeStyle = P.accent;
      ctx.lineWidth = Math.max(2, cell * 0.045);
      roundRect(ctx, x, y, size, size, rad);
      ctx.stroke();
      ctx.globalAlpha = sp.a;
    }

    if (t.k === STONE) {
      ctx.strokeStyle = P.stoneMark;
      ctx.lineWidth = Math.max(1.5, cell * 0.05);
      ctx.lineCap = 'round';
      const d = size * 0.15;
      ctx.beginPath();
      ctx.moveTo(cx - d, cy - d); ctx.lineTo(cx + d, cy + d);
      ctx.moveTo(cx + d, cy - d); ctx.lineTo(cx - d, cy + d);
      ctx.stroke();
    } else if (!this.selIds.has(sp.id)) {
      this._face(t, cx, cy, size, t.k === WILD ? P.wildMark : P.rampText[t.v - 1]);
    }
    ctx.globalAlpha = 1;
  }

  _face(tile, cx, cy, size, color) {
    const { ctx } = this;
    ctx.fillStyle = color;
    if (tile.k === WILD) {
      star(ctx, cx, cy, size * 0.25);
      ctx.fill();
    } else {
      ctx.font = `700 ${Math.round(size * 0.46)}px ${FONT}`;
      ctx.fillText(String(tile.v), cx, cy + size * 0.03);
    }
  }

  _chain(P) {
    const { ctx, cell } = this;
    const st = this.pathState;
    const color = st === 'exact' ? P.accent : st === 'over' ? P.over : P.ink;
    const text = st === 'exact' ? P.accentText : st === 'over' ? P.overText : P.inkText;
    const pts = this.path.map(([r, c]) => this.center(r, c));

    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = cell * 0.2;
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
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
      if (sp) this._face(sp.tile, pts[i].x, pts[i].y, cell * 0.88, text);
    });
  }

  _spriteAt(r, c) {
    for (const sp of this.sprites.values()) if (sp.x === c && sp.y === r) return sp;
    return null;
  }

  _hint(P, now, pulse) {
    const { ctx, cell } = this;
    const pts = this.hint.map(([r, c]) => this.center(r, c));
    ctx.strokeStyle = P.accent;
    ctx.globalAlpha = 0.3 + 0.1 * pulse;
    ctx.lineWidth = cell * 0.07;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([cell * 0.02, cell * 0.16]);
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    if (this.hintGhost && pts.length > 1) {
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
