// One headless 1P run of ORBITAL RICOCHET with a scripted strategy.   node tools/run.mjs <strategy> <seed> [json]
// Blind strategies (idle, wallhug, spin) drive the game with real keyboard / mouse events and never read its state.
// Aimed strategies (ai, human, direct) play a normal 1P game, damage on, through the showcase-AI hook.
import { boot, mulberry } from './harness.mjs';
const [strategy = 'idle', seedArg = '1', optArg = '{}'] = process.argv.slice(2);
const seed = Number(seedArg), opt = JSON.parse(optArg);
const g = await boot({ seed, patch: opt.patch });
const { H, step, key, mouseMove, mouseDown, toScreen, $ } = g, { state, P1 } = H;
const rnd = mulberry(seed * 104729 + 7);
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const MAX_T = opt.maxT || 900, MAX_SECTOR = opt.maxSector || 30;

// ---- aimed bots: stand in for the showcase AI inside a real 1P game ----
if (strategy === 'ai') globalThis.__BRAIN = H.demoBrain;
if (strategy === 'human' || strategy === 'skilled') {
  // A person playing the intended way: the traced aim solution with human error (an aim offset of `sigma`
  // degrees redrawn every 0.3 s, trigger pulled 0.1 s after a solution lines up).
  // 'human' keeps the showcase AI's simple drift; 'skilled' also dodges like a competent player:
  // backs away from anything close, sidesteps incoming orbs, keeps off the walls, dashes out of a pinch.
  const sigma = (opt.sigma ?? 2.5) * Math.PI / 180;
  let trueAngle = null, off = 0, offT = 0, linedT = 0;
  globalThis.__BRAIN = (p, dt) => {
    if (trueAngle !== null) p.angle = trueAngle;
    let [ax, az] = H.demoBrain(p, dt);
    trueAngle = p.angle;
    offT -= dt; if (offT <= 0) { offT = 0.3; off = gauss() * sigma; }
    p.angle = trueAngle + off;
    const onTarget = p.aiShot && Math.abs(wrap(p.aiAngle - trueAngle)) < 0.12;
    linedT = onTarget ? linedT + dt : 0;
    if (strategy === 'skilled') {
      ax = -p.x * 0.05; az = -p.z * 0.05;
      let near = null, nd = 1e9;
      for (const e of state.enemies) {
        if (e.dead) continue;
        const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz) || 0.01, R = e.type === 'boss' ? 10 : e.type === 'turret' ? 4 : 8;
        if (d < R) { const w = (R - d) / R * 3; ax += dx / d * w; az += dz / d * w; }
        if (e.type !== 'turret' && d < nd) { nd = d; near = e; }
      }
      for (const w of H.wallEdges) { const d = (p.x - w.ax) * w.nx + (p.z - w.az) * w.nz; if (d < 4.5) { ax += w.nx * (4.5 - d) * 0.9; az += w.nz * (4.5 - d) * 0.9; } }
      for (const pl of H.pillars) { const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz) || 0.01; if (d < pl.r + 2.5) { ax += dx / d; az += dz / d; } }
      if (near && nd < 2.4 && p.dashCd <= 0) H.dash(p, ax, az);
    }
    return [ax, az, linedT > 0.1];
  };
}
if (strategy === 'direct') {
  // Never banks: keeps the nearest enemy in the sights, holds fire, backs away from anything close.
  globalThis.__BRAIN = (p, dt) => {
    let best = null, bd = 1e9, ax = -p.x * 0.15, az = -p.z * 0.15;
    for (const e of state.enemies) {
      if (e.dead) continue; const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz);
      if (d < bd) { bd = d; best = e; }
      if (d < 6 && d > 0.01) { ax += dx / d * (6 - d); az += dz / d * (6 - d); }
    }
    if (best) p.angle += Math.max(-10 * dt, Math.min(10 * dt, wrap(Math.atan2(best.x - p.x, best.z - p.z) - p.angle)));
    return [ax, az, !!best];
  };
}

$('start-1p').click();
step(1);
const cx = innerWidth / 2, cy = innerHeight / 2;
let firstJam = null, jamTime = 0, shots = 0, lastBN = 0;
if (strategy === 'wallhug' || strategy === 'spin') mouseDown(cx, cy, 0); // hold fire for the whole run

// wallhug: run into a wall, keep firing at a point beyond it, wiggle along it.
const WALLS = { right: ['KeyD', 1, 0], left: ['KeyA', -1, 0], upright: ['KeyD', 0.5, -0.866, 'KeyW'], downleft: ['KeyA', -0.5, 0.866, 'KeyS'] };
const AIMS = { straight: 0, oblique: 0.6, steep: 1.2 };       // radians off the wall normal
let wig = 0;
function wallhug(t) {
  const [k1, nx, nz, k2] = WALLS[opt.wall || 'right'];
  key(k1, true); if (k2) key(k2, true);
  const a = Math.atan2(nx, nz) + (AIMS[opt.aim || 'straight']);
  const [sx, sy] = toScreen(nx * 40 + Math.sin(a) * 30, nz * 40 + Math.cos(a) * 30);   // a fixed point far outside the wall
  mouseMove(sx, sy);
  // wiggle along the wall every 0.45 s
  const along = Math.floor(t / 0.45) % 2;
  if (along !== wig) {
    wig = along;
    const [ka, kb] = Math.abs(nx) > 0.9 ? ['KeyW', 'KeyS'] : ['KeyA', 'KeyD'];
    if (!k2) { key(along ? ka : kb, true); key(along ? kb : ka, false); }
  }
}
// spin: never move, hold fire, sweep the cursor in a circle around the ship's starting spot.
function spin(t) {
  const [sx, sy] = toScreen(0, 2.5), w = opt.rate || 4;
  mouseMove(sx + Math.sin(t * w) * 220, sy + Math.cos(t * w) * 220);
}

let t = 0;
while (g.mode() === '1p' && t < MAX_T && state.wave < MAX_SECTOR) {
  if (strategy === 'wallhug') wallhug(t); else if (strategy === 'spin') spin(t);
  step(1); t += g.DT;
  if (P1.jam) { jamTime += g.DT; if (firstJam === null) firstJam = +t.toFixed(2); }
  const bn = H.bulletCount(); if (bn > lastBN) shots += bn - lastBN; lastBN = bn;
}
const died = g.mode() === 'over';
step(60); // let the results card render
const r = died ? g.results() : {};
console.log(JSON.stringify({
  strategy, seed, opt, died, time: +state.time.toFixed(1), sector: state.wave, score: Math.floor(state.score), kills: state.kills, bankKills: state.bankKills,
  bankPct: state.kills ? Math.round(100 * state.bankKills / state.kills) : 0, maxMult: state.maxMult, blocks: state.blocks, parries: state.parries,
  firstJam, jamPct: +(100 * jamTime / Math.max(t, 1e-9)).toFixed(1), hp: P1.hp,
  dom: { score: r['Final Score'], sector: r['Sector Reached'], bank: r['Bank Kills'], eyebrow: $('over-eyebrow').textContent }, errors: g.errors,
}));
