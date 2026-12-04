// Rule-level checks on the real game script (see harness.mjs).   node tools/unit.mjs
// Works on any build: ORB_INDEX=<old index.html> node tools/unit.mjs shows which checks the pre-fix game fails.
import { boot, mulberry } from './harness.mjs';

let ok = true;
const check = (name, cond, detail = '') => { ok = ok && !!cond; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
const rnd = mulberry(4242);
const TAU = Math.PI * 2;
const wrap = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

// A 1P game with the wave director parked and an empty arena.
async function fresh(opt = {}) {
  const g = await boot({ seed: 3, ...opt });
  g.$('start-1p').click(); g.step(1);
  const { state } = g.H; state.waveState = 'idle'; state.queue.length = 0; state.enemies.length = 0;
  return g;
}
const g = await fresh();
const { H } = g, { state, P1, wallEdges, pillars } = H;
const wallDist = (x, z) => Math.min(...wallEdges.map(w => (x - w.ax) * w.nx + (z - w.az) * w.nz));
const pillarDist = (x, z) => Math.min(...pillars.map(p => Math.hypot(x - p.x, z - p.z) - p.r));
const SHIP_PAD = 0.95, SHIP_PILLAR_PAD = 0.85;
const shipOk = (x, z) => wallDist(x, z) >= SHIP_PAD - 1e-9 && pillarDist(x, z) >= SHIP_PILLAR_PAD - 1e-9;
function randomSpot() { for (;;) { const x = (rnd() * 2 - 1) * 16, z = (rnd() * 2 - 1) * 16; if (shipOk(x, z)) return [x, z]; } }
// A ship pressed as hard against a wall (or a pillar) as the game allows.
function huggingSpot() {
  for (;;) {
    let [x, z] = randomSpot();
    if (rnd() < 0.75) { const w = wallEdges[Math.floor(rnd() * 6)], d = (x - w.ax) * w.nx + (z - w.az) * w.nz; x -= w.nx * (d - SHIP_PAD); z -= w.nz * (d - SHIP_PAD); }
    else { const p = pillars[Math.floor(rnd() * pillars.length)], a = rnd() * TAU, r = p.r + SHIP_PAD_P(); x = p.x + Math.cos(a) * r; z = p.z + Math.sin(a) * r; }
    if (shipOk(x, z)) return [x, z];
  }
}
function SHIP_PAD_P() { return SHIP_PILLAR_PAD; }
function shoot(x, z, angle, vx = 0, vz = 0) {
  H.clearBullets(); P1.x = x; P1.z = z; P1.vx = vx; P1.vz = vz; P1.angle = angle; P1.cd = 0; P1.heat = 0; P1.jam = false; P1.alive = true;
  H.fire(P1); return H.bullets[0];
}
// Flies the only bolt in the pool to its end with the game's own updateBullets; reports every reflection.
function fly(b, dt = 1 / 240) {
  const path = [[b.x, b.z]]; let seg = 0, t = 0, maxB = 0; const banks = [], reflections = [];
  while (H.bulletCount() > 0 && t < 10) {
    const vx = b.vx, vz = b.vz, b0 = b.bounces, sp = Math.hypot(vx, vz);
    H.updateBullets(dt); t += dt;
    if (H.bulletCount() === 0) break;
    path.push([b.x, b.z]); seg += sp * dt; maxB = Math.max(maxB, b.bounces);
    if (Math.abs(b.vx - vx) + Math.abs(b.vz - vz) > 1e-9) { reflections.push(seg); if (b.bounces > b0) banks.push(seg); seg = 0; }
  }
  return { path, life: t, maxB, banks, reflections };
}

// ---- 1. bolt spawn is inside the arena ---------------------------------------------------------
{
  let minWall = 1e9, minPil = 1e9, n = 0;
  for (let i = 0; i < 1500; i++) {
    const [x, z] = i % 3 ? huggingSpot() : randomSpot();
    for (let k = 0; k < 24; k++) { const b = shoot(x, z, rnd() * TAU, (rnd() - 0.5) * 40, (rnd() - 0.5) * 40); minWall = Math.min(minWall, wallDist(b.x, b.z)); minPil = Math.min(minPil, pillarDist(b.x, b.z)); n++; }
  }
  check('bolt spawn is clamped inside the hex (>= 0.35 from every wall, clear of pillars)', minWall >= 0.35 - 1e-9 && minPil >= 0.32 - 1e-9,
    `${n} shots, 2/3 from ships hugging a wall or pillar: closest spawn ${minWall.toFixed(3)} from a wall, ${minPil.toFixed(3)} from a pillar`);
}

// ---- 2. no free bank from a wall hug; 3. bank cap and bolt life -------------------------------------
{
  let instant = 0, hugShots = 0, minBank = 1e9, maxB = 0, maxLife = 0, shots = 0, uncharged = 0;
  for (let i = 0; i < 900; i++) {
    const hug = i % 3 !== 0, [x, z] = hug ? huggingSpot() : randomSpot();
    let a = rnd() * TAU;
    if (hug) { // aim into the nearest wall, up to 80 degrees off its normal
      const w = wallEdges.reduce((m, w) => ((x - w.ax) * w.nx + (z - w.az) * w.nz < (x - m.ax) * m.nx + (z - m.az) * m.nz ? w : m));
      a = Math.atan2(-w.nx, -w.nz) + (rnd() * 2 - 1) * 1.4;
    }
    const r = fly(shoot(x, z, a)); shots++;
    maxB = Math.max(maxB, r.maxB); maxLife = Math.max(maxLife, r.life);
    for (const s of r.banks) minBank = Math.min(minBank, s);
    if (hug) { hugShots++; if (r.reflections.length && r.reflections[0] < 2.0) { if (r.banks.length && r.banks[0] === r.reflections[0]) instant++; else uncharged++; } }
  }
  check('wall hug gives no free bank (a wall only charges a bolt after >= 2.2 units of flight)', instant === 0 && minBank >= 2.2 - 0.13,
    `${hugShots} point-blank wall shots: ${instant} charged on the first reflection, ${uncharged} reflected uncharged; shortest flight before any charge ${minBank.toFixed(2)} units`);
  check('bank cap is 2 (2x then 4x)', maxB === 2, `highest bounce count seen on ${shots} bolts: ${maxB}`);
  check('bolt lifetime is 1.45 s', maxLife <= 1.45 + 1 / 240 + 1e-9 && maxLife > 1.4, `longest-lived bolt ${maxLife.toFixed(3)} s`);
}

// ---- 2b. a point-blank wall reflection still cannot pierce a shield -------------------------------
{
  const w = wallEdges.find(w => w.nx < -0.9) || wallEdges[0];                       // the +x wall
  const x = w.ax + w.nx * SHIP_PAD, z = 0;
  const e = H.acquireEnemy('aegis', x + w.nx * 6, z); e.spawnT = 1; e.grace = 0; e.face = Math.atan2(-w.nx, -w.nz); state.enemies.push(e); // shield faces the wall
  const blocks0 = state.blocks, kills0 = state.kills;
  const r = fly(shoot(x, z, Math.atan2(-w.nx, -w.nz)));                             // straight into the wall, back out at the drone
  check('wall-hug shot reflected point-blank is stopped by the shield', state.blocks === blocks0 + 1 && state.kills === kills0 && !e.dead && r.maxB === 0,
    `blocks +${state.blocks - blocks0}, kills +${state.kills - kills0}, bolt bounces ${r.maxB}`);
  state.enemies.length = 0;
}

// ---- 4. the dotted aim line is the bolt's real path ---------------------------------------------------
{
  const dots = []; const add = H.dotBatch.add; H.dotBatch.add = (x, y, z) => { dots.push([x, z]); };
  const segD = (p, a, b) => { const sx = b[0] - a[0], sz = b[1] - a[1], L = sx * sx + sz * sz || 1e-12, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * sx + (p[1] - a[1]) * sz) / L)); return Math.hypot(a[0] + sx * u - p[0], a[1] + sz * u - p[1]); };
  let worst = 0, worstCase = '', nDots = 0, worstGap = 0, cases = 0;
  for (let i = 0; i < 600; i++) {
    const [x, z] = i % 3 === 0 ? huggingSpot() : randomSpot(), a = rnd() * TAU, va = rnd() * TAU, sp = i % 4 === 0 ? 0 : 6 + rnd() * 16; // strafing up to top speed
    H.clearBullets(); P1.x = x; P1.z = z; P1.vx = Math.sin(va) * sp; P1.vz = Math.cos(va) * sp; P1.angle = a; P1.cd = 0; P1.heat = 0; P1.jam = false;
    dots.length = 0; H.drawAimPreview(P1, H.BOLT_LIFE ? H.BOLT_LIFE * H.BOLT_SPEED : 34, 0.24, 0.95, 1);
    const shown = dots.map(d => d.slice());
    H.fire(P1); const r = fly(H.bullets[0], 1 / 600); cases++;
    let pathLen = 0; for (let k = 1; k < r.path.length; k++) pathLen += Math.hypot(r.path[k][0] - r.path[k - 1][0], r.path[k][1] - r.path[k - 1][1]);
    // every dot the player sees (as far as the bolt actually flies) must lie on the flown path
    let run = 0, k = 1;
    for (const d of shown) {
      let best = 1e9; for (let j = 1; j < r.path.length; j++) { const dd = segD(d, r.path[j - 1], r.path[j]); if (dd < best) best = dd; }
      nDots++;
      if (best > worst) { worst = best; worstCase = `ship (${x.toFixed(1)}, ${z.toFixed(1)}) speed ${sp.toFixed(0)}`; }
    }
    // and the line must run to where the bolt ends
    if (shown.length) worstGap = Math.max(worstGap, Math.hypot(shown[shown.length - 1][0] - r.path[r.path.length - 1][0], shown[shown.length - 1][1] - r.path[r.path.length - 1][1]));
  }
  H.dotBatch.add = add;
  check('dotted aim line = real bolt path (while strafing, and against walls)', worst < 0.03,
    `${cases} shots, ${nDots} dots: the farthest dot is ${worst.toFixed(4)} units off the flown path (${worstCase}); a drone's radius is 0.85`);
  check('dotted aim line runs to the end of the flight', worstGap < 0.8, `largest gap between the last dot and the bolt's last position ${worstGap.toFixed(2)} units (dot spacing 0.75)`);
}

// ---- 5. weapon heat ----------------------------------------------------------------------------
{
  const g = await fresh(), { state, P1 } = g.H;
  const [sx, sy] = g.toScreen(8, 2.5); g.mouseMove(sx, sy); g.mouseDown(sx, sy, 0);
  let shots = 0, tJam = null, tResume = null, t = 0, last = P1.cd, calloutAtJam = '', bar = '';
  for (; t < 12 && tResume === null; t += g.DT) {
    g.step(1);
    if (P1.cd > last + 1e-9) shots++; last = P1.cd;
    if (P1.jam && tJam === null) { tJam = t; calloutAtJam = g.$('callout').textContent; bar = g.$('p1-heat').style.width + (g.$('p1-heat').classList.contains('jam') ? ' jam' : ''); }
    if (!P1.jam && tJam !== null) tResume = t;
  }
  check('blind spray overheats the cannon', tJam !== null && tJam < 2.5 && shots >= 8 && shots <= 14 && tResume - tJam > 1.2 && /OVERHEATED/.test(calloutAtJam) && bar === '100.0% jam',
    `holding fire on empty space: jam after ${shots} shots (${tJam?.toFixed(2)} s), locked for ${(tResume - tJam).toFixed(2)} s, callout "${calloutAtJam}", heat bar "${bar}"`);

  const g2 = await fresh(), s2 = g2.H.state, p2 = g2.H.P1;
  const e = g2.H.acquireEnemy('turret', 0, -6); e.spawnT = 1; e.hp = e.maxHp = 1e6; s2.enemies.push(e);
  const [tx, ty] = g2.toScreen(0, -6); g2.mouseMove(tx, ty); g2.mouseDown(tx, ty, 0);
  let maxHeat = 0, jams = 0, shots2 = 0; last = p2.cd;
  for (let t = 0; t < 20; t += g2.DT) { e.fireT = 99; p2.hp = 100; g2.step(1); if (p2.cd > last + 1e-9) shots2++; last = p2.cd; maxHeat = Math.max(maxHeat, p2.heat); if (p2.jam) jams++; }
  check('aimed fire never overheats', jams === 0 && maxHeat < 0.6 && shots2 > 100, `20 s of continuous fire on a target: ${shots2} shots, peak heat ${(maxHeat * 100).toFixed(0)}%, jammed frames ${jams}`);
}

// ---- 6. gamepad dash pressed during hitstop is kept ---------------------------------------------------
{
  const g = await fresh(), { state, P1 } = g.H;
  const btn = () => ({ pressed: false, value: 0 });
  const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, btn) };
  g.padState[0] = pad; g.step(3);
  state.hitstop = 0.12; g.step(2);                       // inside hitstop
  pad.buttons[1].pressed = true; g.step(2);              // press...
  pad.buttons[1].pressed = false; g.step(1);             // ...and release, still inside hitstop
  const during = state.hitstop > 0, cdDuring = P1.dashCd;
  g.step(8);
  check('gamepad dash pressed during hitstop fires when the hitstop ends', during && cdDuring === 0 && P1.dashCd > 0, `press and release inside hitstop: dash cooldown after hitstop ${P1.dashCd.toFixed(2)} s (0 = the press was swallowed)`);
}

// ---- 7. touch aim does not jump when a tap becomes a drag ---------------------------------------------
{
  const g = await fresh({ media: { coarse: true, anyFine: false } }), { P1 } = g.H;
  g.touch('pointerdown', { pointerId: 7, clientX: 980, clientY: 160 }); g.step(40);        // tap up-right and let the aim settle
  let maxStep = 0, prev = P1.angle;
  for (let px = 2; px <= 90; px += 2) {                                                     // drag the other way, 2 px per frame
    g.touch('pointermove', { pointerId: 7, clientX: 980 - px * 0.707, clientY: 160 + px * 0.707 }); g.step(1);
    maxStep = Math.max(maxStep, Math.abs(wrap(P1.angle - prev))); prev = P1.angle;
  }
  g.step(30);
  const want = Math.atan2(-0.707, 0.707);
  check('touch aim: tap-to-drag hand-over is smooth', maxStep < 0.26 && Math.abs(wrap(P1.angle - want)) < 0.05,
    `largest aim change in one frame while dragging ${(maxStep * 180 / Math.PI).toFixed(1)} deg; ends on the drag direction (off by ${(Math.abs(wrap(P1.angle - want)) * 180 / Math.PI).toFixed(1)} deg)`);
}

// ---- 8. 2P duel is not offered on a touch-only device ---------------------------------------------------
{
  // one game at a time: every boot replaces the global document
  const t = await boot({ media: { coarse: true, anyFine: false } });
  const hiddenAtLoad = t.$('start-2p').hidden; t.$('start-2p').click(); t.step(2); const afterClick = t.mode() || "menu";
  t.winFire('gamepadconnected'); const afterPad = t.$('start-2p').hidden; t.$('start-2p').click(); t.step(2); const afterPadMode = t.mode();
  const q = await boot({ media: { coarse: true, anyFine: false }, search: '?mode=2p' }); q.step(2); const queryMode = q.mode() || "menu";
  const d = await boot({ media: { coarse: false, anyFine: true } }); const deskHidden = d.$('start-2p').hidden; d.$('start-2p').click(); d.step(2); const deskMode = d.mode();
  const h = await boot({ media: { coarse: true, anyFine: true } }); const hybridHidden = h.$('start-2p').hidden;
  check('2P duel hidden on touch-only devices, offered everywhere else', hiddenAtLoad === true && afterClick !== '2p' && queryMode !== '2p' && afterPad === false && afterPadMode === '2p' && deskHidden === false && deskMode === '2p' && hybridHidden === false,
    `touch-only: button hidden ${hiddenAtLoad}, start refused (mode "${afterClick}"), ?mode=2p ignored (mode "${queryMode}"); once a gamepad connects it is offered and starts (mode "${afterPadMode}"); desktop and touch-laptop: offered (mode "${deskMode}")`);
}

// ---- 9. shipped page ----------------------------------------------------------------------------
{
  const html = g.html;
  check('no debug hook on window', !/window\.__|__ORB/.test(html) && !Object.keys(globalThis).some(k => /^__ORB/.test(k)), '');
  check('inline SVG favicon', /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/.test(html), '');
  check("no unloaded 'Inter' font reference", !/Inter\b/.test(html.match(/<style>[\s\S]*?<\/style>/)[0]), '');
}

// ---- 10. late sectors keep growing; overtime hunters ---------------------------------------------------
{
  const total = n => H.waveGroups(n).reduce((s, x) => s + x[1], 0);
  const seq = [11, 14, 19, 24, 29, 34].map(total);
  check('enemy counts keep climbing past sector 12-15', seq.every((v, i) => i === 0 || v > seq[i - 1]), `sectors 11/14/19/24/29/34 spawn ${seq.join('/')} enemies; enemy speed x${H.lateSpeed ? H.lateSpeed(24).toFixed(2) : '1.00'} at sector 24`);

  const g = await boot({ seed: 5 }), { state, P1 } = g.H; g.$('start-1p').click(); g.step(1);
  P1.hp = 1e6; state.queue.length = 0;
  const t = g.H.acquireEnemy('turret', 9, -9); t.hp = t.maxHp = 1e6; state.enemies.push(t);       // a sector that cannot be finished
  let firstHunter = null, hunters = 0, score0 = null;
  for (let s = 0; s < 70; s += g.DT) {
    t.fireT = 99; g.step(1);
    const hs = state.enemies.filter(e => e.type === 'drone' && e.pts === 0);
    if (hs.length && firstHunter === null) { firstHunter = s; score0 = state.score; }
    hunters = Math.max(hunters, hs.length);
  }
  check('a sector that drags on draws hunter drones worth no points', firstHunter !== null && firstHunter > 39 && firstHunter < 43 && hunters >= 2,
    `first hunters at ${firstHunter?.toFixed(1)} s into the sector, up to ${hunters} alive at once, each worth 0 points`);
}

// ---- 11. 2P duel still works under the new bolt rules ---------------------------------------------------
{
  const d = await boot({ seed: 9 }); d.$('start-2p').click(); d.step(90);        // past the round-start freeze
  const { P1, P2, state } = d.H;
  P1.x = -6; P1.z = 0; P2.x = 6; P2.z = 0; P1.vx = P1.vz = P2.vx = P2.vz = 0; P2.invuln = 0; P1.angle = Math.PI / 2; P1.cd = 0;
  const hp0 = P2.hp; d.H.fire(P1); for (let i = 0; i < 40; i++) d.H.updateBullets(1 / 60);
  check('2P duel: a direct hit still lands for 12', hp0 - P2.hp === 12, `P2 hull ${hp0} -> ${P2.hp}`);
  if (d.H.TRACE_BANK) {
    // find a one-bank line from P1 to P2 with the game's own tracer, then fire it
    const reset = () => { d.H.clearBullets(); P1.x = -6; P1.z = 0; P2.x = 6; P2.z = 0; P1.vx = P1.vz = P2.vx = P2.vz = 0; P1.hp = P2.hp = 100; P1.invuln = P2.invuln = 0; P1.dashT = P2.dashT = 0; P1.cd = 0; P1.heat = 0; P1.jam = false; };
    reset();
    let bankAngle = null;
    for (let k = 0; k < 3600 && bankAngle === null; k++) {
      const a = k / 3600 * TAU, dx = Math.sin(a), dz = Math.cos(a), m = d.H.muzzleDist(P1, dx, dz), n = d.H.traceShot(P1.x + dx * m, P1.z + dz * m, dx, dz, 43);
      for (let sgm = 0; sgm < n - 1; sgm++) {
        const x0 = d.H.TRACE[sgm * 2], z0 = d.H.TRACE[sgm * 2 + 1], x1 = d.H.TRACE[sgm * 2 + 2], z1 = d.H.TRACE[sgm * 2 + 3], sx = x1 - x0, sz = z1 - z0;
        const u = Math.max(0, Math.min(1, ((P2.x - x0) * sx + (P2.z - z0) * sz) / (sx * sx + sz * sz || 1)));
        const near = Math.hypot(x0 + sx * u - P2.x, z0 + sz * u - P2.z) < 0.3;
        if (near) { if (d.H.TRACE_BANK[sgm] === 1) bankAngle = a; break; }
      }
    }
    P1.angle = bankAngle; d.H.fire(P1); for (let i = 0; i < 90 && P2.hp === 100; i++) d.H.updateBullets(1 / 60);
    check('2P duel: a one-bank shot lands for 24 (2x)', P2.hp === 76, `aimed ${(bankAngle * 180 / Math.PI).toFixed(1)} deg off a wall: P2 hull 100 -> ${P2.hp}`);
    reset(); P1.angle = Math.PI / 2; d.H.fire(P1); P2.dashT = 0.24;
    for (let i = 0; i < 120 && P1.hp === 100; i++) { P2.dashT = i < 30 ? 0.24 : 0; d.H.updateBullets(1 / 60); }
    check('2P duel: a dash-parry sends the bolt back for 48 (4x)', P1.hp === 52 && P2.hp === 100 && state.parries >= 1, `P1 hull 100 -> ${P1.hp}, P2 untouched (${P2.hp})`);
  }
}

check('no runtime errors in any harness game', g.errors.length === 0, g.errors.slice(0, 2).join(' | '));
console.log(ok ? '\nORBITAL UNIT CHECKS: ALL PASS' : '\nORBITAL UNIT CHECKS: FAILURES');
process.exit(ok ? 0 : 1);
