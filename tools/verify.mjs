// Strategy simulation over many seeds: blind play must die early, aimed bank-shot play must excel.
//   node tools/verify.mjs [seeds=12] [--baseline <pre-fix index.html>]
// Each run is its own Node process (tools/run.mjs) with a seeded Math.random.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
const args = process.argv.slice(2);
const N = Number(args.find(a => /^\d+$/.test(a)) || 12);
const baseline = args.includes('--baseline') ? args[args.indexOf('--baseline') + 1] : null;
const runner = fileURLToPath(new URL('./run.mjs', import.meta.url));
const run = (strategy, seed, opt = {}, index = null) => new Promise((res, rej) => execFile(process.execPath, [runner, strategy, String(seed), JSON.stringify(opt)],
  { maxBuffer: 1 << 24, env: { ...process.env, ...(index ? { ORB_INDEX: index } : {}) } }, (err, stdout, stderr) => {
    try { res(JSON.parse(stdout.trim().split('\n').pop())); } catch (e) { rej(new Error(`${strategy}/${seed}: ${err || ''} ${stderr}`)); }
  }));
const width = Math.max(2, Math.min(12, os.cpus().length));
async function batch(strategy, opt, index) {
  const out = [];
  for (let i = 1; i <= N; i += width) out.push(...await Promise.all(Array.from({ length: Math.min(width, N - i + 1) }, (_, k) => run(strategy, i + k, opt, index))));
  return out;
}
const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const col = (rs, k) => rs.map(r => r[k]);
const line = (label, rs) => `${label.padEnd(30)} sector median ${String(med(col(rs, 'sector'))).padStart(2)} (${Math.min(...col(rs, 'sector'))}-${Math.max(...col(rs, 'sector'))})   score median ${String(med(col(rs, 'score'))).padStart(8)} (max ${Math.max(...col(rs, 'score'))})   survives ${med(col(rs, 'time')).toFixed(0).padStart(3)} s (max ${Math.max(...col(rs, 'time')).toFixed(0)})   bank kills ${String(med(col(rs, 'bankPct'))).padStart(3)}%   jammed ${med(col(rs, 'jamPct')).toFixed(0).padStart(2)}%   died ${rs.filter(r => r.died).length}/${rs.length}`;
let ok = true;
const check = (name, cond, detail = '') => { ok = ok && !!cond; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };

const WALLS = ['right', 'left', 'upright', 'downleft'], AIMS = ['straight', 'oblique', 'steep'], RATES = [1, 2.5, 4, 7, 12];
async function suite(index, cap) {
  const o = cap ? { maxSector: cap } : {};
  const r = { idle: await batch('idle', o, index), hug: {}, spin: {} };
  for (const wall of WALLS) for (const aim of AIMS) r.hug[`${wall}/${aim}`] = await batch('wallhug', { ...o, wall, aim }, index);
  for (const rate of RATES) r.spin[rate] = await batch('spin', { ...o, rate }, index);
  r.direct = await batch('direct', o, index);
  r.ai = await batch('ai', o, index);
  if (index) return r; // the skilled bots steer by the fixed build's aim solver, so they only apply to it
  r.skilled = await batch('skilled', { ...o, sigma: 2.5 }, index);
  r.skilled5 = await batch('skilled', { ...o, sigma: 5 }, index);
  return r;
}
function report(r) {
  console.log(line('idle', r.idle));
  for (const [k, v] of Object.entries(r.hug)) console.log(line(`wall hug ${k}`, v));
  for (const [k, v] of Object.entries(r.spin)) console.log(line(`stand still, spin ${k} rad/s`, v));
  console.log(line('aims direct only, never banks', r.direct));
  console.log(line('showcase AI aim, no dodging', r.ai));
  if (r.skilled) console.log(line('skilled: aim error 2.5 deg', r.skilled));
  if (r.skilled5) console.log(line('skilled: aim error 5 deg', r.skilled5));
}

console.log(`=== fixed build, ${N} seeds per row ===`);
const r = await suite(null, 0);
report(r);
const hugAll = Object.values(r.hug).flat(), spinAll = Object.values(r.spin).flat(), blind = [...hugAll, ...spinAll];
const all = [r.idle, hugAll, spinAll, r.direct, r.ai, r.skilled, r.skilled5].flat();
const blindBestMedian = Math.max(...Object.values(r.hug).map(v => med(col(v, 'score'))), ...Object.values(r.spin).map(v => med(col(v, 'score'))));
console.log('');
check('idle dies in about 12 s with nothing scored', r.idle.every(x => x.died && x.sector === 1 && x.score === 0 && x.time >= 8 && x.time <= 15), `death at ${Math.min(...col(r.idle, 'time'))}-${Math.max(...col(r.idle, 'time'))} s (median ${med(col(r.idle, 'time'))} s)`);
check(`wall hug x${hugAll.length}: every run dies, none past sector 5`, hugAll.every(x => x.died) && Math.max(...col(hugAll, 'sector')) <= 5 && med(col(hugAll, 'sector')) <= 3,
  `sector median ${med(col(hugAll, 'sector'))}, max ${Math.max(...col(hugAll, 'sector'))}; score median ${med(col(hugAll, 'score'))}, max ${Math.max(...col(hugAll, 'score'))}; longest run ${Math.max(...col(hugAll, 'time'))} s`);
check(`stand-still spin x${spinAll.length}: every run dies, none past sector 5`, spinAll.every(x => x.died) && Math.max(...col(spinAll, 'sector')) <= 5 && med(col(spinAll, 'sector')) <= 3,
  `sector median ${med(col(spinAll, 'sector'))}, max ${Math.max(...col(spinAll, 'sector'))}; score median ${med(col(spinAll, 'score'))}, max ${Math.max(...col(spinAll, 'score'))}; longest run ${Math.max(...col(spinAll, 'time'))} s`);
check('blind play never clears sector 15 and never sees more than the 4x double bank', Math.max(...col(blind, 'sector')) < 15 && Math.max(...col(blind, 'maxMult')) <= 4, `highest blind sector ${Math.max(...col(blind, 'sector'))}; highest multiplier in a blind run ${Math.max(...col(blind, 'maxMult'))}x (parried orbs, which blind play never produces, go to 16x)`);
check('aimed bank-shot play excels', med(col(r.skilled, 'sector')) >= 12 && med(col(r.skilled, 'score')) >= 20 * blindBestMedian && med(col(r.skilled, 'bankPct')) >= 85 && Math.min(...col(r.skilled, 'sector')) > Math.max(...col(blind, 'sector')),
  `skilled (2.5 deg aim error): sector median ${med(col(r.skilled, 'sector'))} (worst seed ${Math.min(...col(r.skilled, 'sector'))}), score median ${med(col(r.skilled, 'score'))} = ${(med(col(r.skilled, 'score')) / blindBestMedian).toFixed(0)}x the best blind median (${blindBestMedian}), ${med(col(r.skilled, 'bankPct'))}% bank kills, cannon jammed ${med(col(r.skilled, 'jamPct'))}% of the time`);
check('skill ladder: blind < direct-only < aim without dodging < skilled', blindBestMedian < med(col(r.direct, 'score')) && med(col(r.direct, 'score')) < med(col(r.ai, 'score')) && med(col(r.ai, 'score')) < med(col(r.skilled, 'score')),
  `median scores ${blindBestMedian} < ${med(col(r.direct, 'score'))} < ${med(col(r.ai, 'score'))} < ${med(col(r.skilled, 'score'))}`);
check('no run stalls (every strategy ends in a game over)', all.every(x => x.died), `${all.length} runs, longest ${Math.max(...col(all, 'time'))} s`);
check('results card matches the simulation', all.every(x => Number(x.dom.score) === x.score && x.dom.sector === 'SECTOR ' + String(x.sector).padStart(2, '0')), '');
check('no runtime errors', all.every(x => x.errors.length === 0), all.flatMap(x => x.errors).slice(0, 2).join(' | '));

if (baseline) {
  console.log(`\n=== pre-fix build (${baseline}), same bots, capped at sector 16 / 900 s ===`);
  const b = await suite(baseline, 16);
  report(b);
  const bHug = Object.values(b.hug).flat(), bSpin = Object.values(b.spin).flat();
  console.log(`\npre-fix: blind spin reached sector ${med(col(bSpin, 'sector'))} (median) with ${med(col(bSpin, 'score'))} points, wall hug up to sector ${Math.max(...col(bHug, 'sector'))} with ${Math.max(...col(bHug, 'score'))}, ${[...bHug, ...bSpin].filter(x => !x.died).length} blind runs never died`);
}
console.log(ok ? '\nORBITAL STRATEGY SIM: ALL PASS' : '\nORBITAL STRATEGY SIM: FAILURES');
process.exit(ok ? 0 : 1);
