// Headless host for the real ORBITAL RICOCHET game script (index.html) under Node 20+.
// The module script is loaded unmodified except for: the vendor imports (three.js is real; the WebGL renderer
// and the bloom passes are no-ops), one hook that lets a test bot stand in for the showcase AI in a normal 1P
// game (damage on), and an export of internals for the unit checks. Blind strategies use real input events only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

let boots = 0;
const allErrors = [];
process.on('uncaughtException', e => { allErrors.push(String(e && e.stack || e)); });
// opt: { seed, width, height, search, store, media: { coarse, anyFine }, index (another index.html), patch: [[from, to], ...] }
// env ORB_INDEX=<path> also selects another index.html (for example the pre-fix build).
export async function boot(opt = {}) {
  Math.random = mulberry((opt.seed || 1) * 7919 + 13);

  // ---- fake clock, timers, rAF ----
  let now = 1000, raf = null, timerId = 0; const timers = [];
  globalThis.performance = { now: () => now };
  globalThis.setTimeout = (fn, ms = 0) => { timers.push({ id: ++timerId, at: now + ms, fn }); return timerId; };
  globalThis.clearTimeout = id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); };
  globalThis.setInterval = () => 0;
  globalThis.requestAnimationFrame = fn => { raf = fn; return 1; };

  // ---- permissive DOM ----
  class ClassList { constructor() { this.s = new Set(); } add(...c) { c.forEach(x => this.s.add(x)); } remove(...c) { c.forEach(x => this.s.delete(x)); }
    contains(c) { return this.s.has(c); } toggle(c, f) { const on = f === undefined ? !this.s.has(c) : !!f; on ? this.s.add(c) : this.s.delete(c); return on; } }
  class El {
    constructor(id = '') { this.id = id; this.classList = new ClassList(); this.style = {}; this.dataset = {}; this.textContent = ''; this.innerHTML = ''; this.hidden = false; this.L = {}; this.onclick = null; this.lastChild = null; }
    addEventListener(t, f) { (this.L[t] = this.L[t] || []).push(f); }
    fire(t, e = {}) { (this.L[t] || []).forEach(f => f({ preventDefault() {}, currentTarget: this, target: this, ...e })); }
    click() { if (this.onclick) this.onclick({ preventDefault() {}, currentTarget: this, target: this }); this.fire('click'); }
    appendChild(c) { this.lastChild = c; return c; } append() {} blur() {} focus() {} setPointerCapture() {} releasePointerCapture() {}
    getContext() { return {}; } querySelectorAll() { return []; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
  }
  const els = {};
  const $ = id => els[id] || (els[id] = new El(id));
  const winL = {}, docL = {};
  const store = { ...(opt.store || {}) };
  const media = opt.media || { coarse: false, anyFine: true };
  globalThis.window = globalThis;
  globalThis.addEventListener = (t, f) => { (winL[t] = winL[t] || []).push(f); };
  globalThis.innerWidth = opt.width || 1280; globalThis.innerHeight = opt.height || 720; globalThis.devicePixelRatio = 1;
  globalThis.matchMedia = q => ({ matches: /any-pointer:\s*fine/.test(q) ? media.anyFine : /pointer:\s*coarse/.test(q) ? media.coarse : false, addEventListener() {} });
  globalThis.document = { hidden: false, body: new El('body'), activeElement: null, getElementById: $, createElement: () => new El(), addEventListener: (t, f) => { (docL[t] = docL[t] || []).push(f); } };
  globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  globalThis.location = { search: opt.search || '' };
  const padState = [null, null];
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => padState }, configurable: true });
  globalThis.__FakeRenderer = class { constructor() { this.domElement = new El('canvas'); } setPixelRatio() {} setSize() {} render() {} };
  globalThis.__FakePass = class { constructor() { this.enabled = true; } addPass() {} setSize() {} setPixelRatio() {} render() {} };
  const errors = allErrors; // shared by every boot in this process

  // ---- load the game script ----
  const html = fs.readFileSync(opt.index || process.env.ORB_INDEX || path.join(SITE, 'index.html'), 'utf8');
  let src = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
  const sub = (re, to, label) => { const before = src; src = src.replace(re, to); if (src === before) throw new Error('harness: could not find ' + label); };
  sub("import * as THREE from './vendor/three.module.min.js';", `import * as THREE from '${pathToFileURL(path.join(SITE, 'vendor/three.module.min.js')).href}';`, 'three import');
  sub(/import \{ (\w+) \} from '\.\/vendor\/postprocessing\/\w+\.js';/g, (_, n) => `const ${n} = globalThis.__FakePass;`, 'postprocessing imports');
  sub('new THREE.WebGLRenderer(', 'new globalThis.__FakeRenderer(', 'renderer');
  sub("if (m === 'demo') return demoBrain(p, dt);", "if (m === 'demo' || globalThis.__BRAIN) return (globalThis.__BRAIN || demoBrain)(p, dt);", 'AI hook');
  for (const [from, to] of opt.patch || []) sub(from, to, 'patch ' + from);   // mutation tests: re-introduce an old rule
  // Internals for the unit checks. Names missing from an older build export as undefined, so the same
  // harness can replay the pre-fix game for a baseline.
  const names = ['THREE', 'state', 'P1', 'P2', 'bullets', 'demoBrain', 'fire', 'dash', 'traceShot', 'TRACE', 'TRACE_BANK', 'muzzleDist', 'hitsWall', 'wallEdges', 'pillars', 'pads',
    'keys', 'touch', 'camera', 'addBullet', 'acquireEnemy', 'updateBullets', 'updatePlayer', 'waveGroups', 'lateSpeed', 'hexVerts', 'startGame', 'dotBatch', 'drawAimPreview', 'orbs', 'addOrb',
    'BOLT_SPEED', 'BOLT_LIFE', 'MUZZLE', 'BOLT_PAD', 'PILLAR_PAD', 'MIN_BANK_TRAVEL', 'MAX_BANKS', 'MAX_WALL_HITS', 'ARENA_R', 'HEAT_SHOT', 'TOUCH_ONLY', 'OVERTIME'];
  src += `\nglobalThis.__H = { bulletCount: () => bN, clearBullets: () => { bN = 0; }, orbCount: () => oN, ${names.map(n => `${n}: typeof ${n} !== 'undefined' ? ${n} : undefined`).join(', ')} };`;
  const tmp = path.join(os.tmpdir(), `orbital-harness-${process.pid}-${++boots}.mjs`);
  fs.writeFileSync(tmp, src);
  try { await import(pathToFileURL(tmp).href); } finally { fs.rmSync(tmp, { force: true }); }
  const H = globalThis.__H, THREE = H.THREE;
  const cv = $('canvas-wrap').lastChild;

  // ---- driving the game ----
  const DT = 1 / 60;
  function step(n = 1) {
    for (let i = 0; i < n; i++) {
      now += DT * 1000;
      for (let j = timers.length - 1; j >= 0; j--) if (timers[j].at <= now) timers.splice(j, 1)[0].fn();
      const f = raf; if (f) f(now);
    }
  }
  const v3 = new THREE.Vector3();
  return {
    H, THREE, $, els, store, padState, errors, DT, step, html,
    mode: () => document.body.dataset.mode,
    key: (code, down) => (winL[down ? 'keydown' : 'keyup'] || []).forEach(f => f({ code, repeat: false, preventDefault() {} })),
    mouseMove: (x, y) => (winL.pointermove || []).forEach(f => f({ pointerType: 'mouse', clientX: x, clientY: y })),
    mouseDown: (x, y, button = 0) => cv.fire('pointerdown', { pointerType: 'mouse', clientX: x, clientY: y, button }),
    mouseUp: () => (winL.pointerup || []).forEach(f => f({ pointerType: 'mouse', button: 0 })),
    touch: (type, e) => $('touch-ui').fire(type, { pointerType: 'touch', ...e }),
    winFire: (type, e = {}) => (winL[type] || []).forEach(f => f(e)),
    toScreen(x, z) { v3.set(x, 0.5, z).project(H.camera); return [(v3.x + 1) / 2 * innerWidth, (1 - v3.y) / 2 * innerHeight]; },
    results() { const o = {}; for (const m of $('results').innerHTML.matchAll(/<span>([^<]*)<\/span><b>([^<]*)<\/b>/g)) o[m[1]] = m[2]; return o; },
  };
}
