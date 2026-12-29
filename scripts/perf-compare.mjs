#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function usage() {
  console.error('Usage: node scripts/perf-compare.mjs <before.json> <after.json>');
  process.exit(1);
}

const [, , beforePath, afterPath] = process.argv;
if (!beforePath || !afterPath) usage();

const before = JSON.parse(readFileSync(resolve(beforePath), 'utf8'));
const after = JSON.parse(readFileSync(resolve(afterPath), 'utf8'));

function fmtNum(v, digits = 2) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 'n/a';
  return digits === 0 ? String(Math.round(v)) : v.toFixed(digits);
}

function fmtDelta(a, b, lowerIsBetter = true, unit = '') {
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) {
    return 'n/a';
  }
  const diff = b - a;
  const pct = a !== 0 ? (diff / Math.abs(a)) * 100 : 0;
  const sign = diff > 0 ? '+' : '';
  const improved = lowerIsBetter ? diff < -1e-6 : diff > 1e-6;
  const regressed = lowerIsBetter ? diff > 1e-6 : diff < -1e-6;
  const badge = improved ? 'IMPROVED' : regressed ? 'REGRESSED' : 'FLAT';
  return `${sign}${diff.toFixed(2)}${unit} (${sign}${pct.toFixed(1)}%) [${badge}]`;
}

function printSection(title, rows) {
  console.log(`\n### ${title}\n`);
  console.log('| Metric | Before | After | Delta |');
  console.log('|---|---:|---:|---|');
  for (const [label, a, b, lowerIsBetter, unit, digits] of rows) {
    console.log(
      `| ${label} | ${fmtNum(a, digits)}${unit} | ${fmtNum(b, digits)}${unit} | ${fmtDelta(a, b, lowerIsBetter, unit)} |`
    );
  }
}

console.log(`# Performance Comparison`);
console.log(`- Before: \`${beforePath}\` (${before.meta?.gitHead || 'unknown'})`);
console.log(`- After:  \`${afterPath}\` (${after.meta?.gitHead || 'unknown'})`);

if (before.bundle && after.bundle) {
  printSection('Bundle Size (dist/assets)', [
    ['Initial JS (raw KB)', before.bundle.initialJsKb, after.bundle.initialJsKb, true, ' KB', 1],
    ['Initial JS (gzip KB)', before.bundle.initialJsGzipKb, after.bundle.initialJsGzipKb, true, ' KB', 1],
    ['CSS (gzip KB)', before.bundle.cssGzipKb, after.bundle.cssGzipKb, true, ' KB', 1],
    ['Fonts (raw KB)', before.bundle.fontsKb, after.bundle.fontsKb, true, ' KB', 1],
    ['Total Assets (raw KB)', before.bundle.totalAssetsKb, after.bundle.totalAssetsKb, true, ' KB', 1],
  ]);
}

for (const bootKey of ['coldStartEmpty', 'coldStartSeeded']) {
  const bBoot = before[bootKey];
  const aBoot = after[bootKey];
  if (!bBoot || !aBoot) continue;
  const label = bootKey === 'coldStartEmpty' ? 'Cold Start (Empty DB)' : `Cold Start (${aBoot.txCount ?? 3000} Transactions)`;
  printSection(label, [
    ['App Shell Mount (ms)', bBoot.appMountedMs, aBoot.appMountedMs, true, 'ms', 1],
    ['core.init Total (ms)', bBoot.coreInitMs, aBoot.coreInitMs, true, 'ms', 1],
    ['core.normalize (ms)', bBoot.normalizeMs, aBoot.normalizeMs, true, 'ms', 1],
    ['First Data Paint (ms)', bBoot.firstDataPaintMs, aBoot.firstDataPaintMs, true, 'ms', 1],
    ['Boot Settled (ms)', bBoot.bootSettledMs, aBoot.bootSettledMs, true, 'ms', 1],
    ['CDP ScriptDuration (ms)', bBoot.cdpScriptMs, aBoot.cdpScriptMs, true, 'ms', 1],
    ['CDP TaskDuration (ms)', bBoot.cdpTaskMs, aBoot.cdpTaskMs, true, 'ms', 1],
  ]);
}

const scenarioKeys = Array.from(
  new Set([...Object.keys(before.scenarios || {}), ...Object.keys(after.scenarios || {})])
);

for (const key of scenarioKeys) {
  const b = before.scenarios?.[key];
  const a = after.scenarios?.[key];
  if (!b || !a) continue;
  printSection(`Scenario: ${key}`, [
    ['Avg FPS', b.avgFps, a.avgFps, false, ' fps', 1],
    ['Frame P50 (ms)', b.p50Ms, a.p50Ms, true, 'ms', 2],
    ['Frame P95 (ms)', b.p95Ms, a.p95Ms, true, 'ms', 2],
    ['Frame P99 (ms)', b.p99Ms, a.p99Ms, true, 'ms', 2],
    ['Frame Max (ms)', b.maxMs, a.maxMs, true, 'ms', 2],
    ['> 8.33ms Rate (%)', b.over8_33msPct, a.over8_33msPct, true, '%', 1],
    ['> 16.67ms Count', b.over16_67msCount, a.over16_67msCount, true, '', 0],
    ['Dock Backdrop Captures', b.dockBackdropCaptures, a.dockBackdropCaptures, true, '', 0],
    ['Dock Backdrop Max (ms)', b.dockBackdropMaxMs, a.dockBackdropMaxMs, true, 'ms', 2],
    ['Dock WebGL Draw P95 (ms)', b.dockDrawP95Ms, a.dockDrawP95Ms, true, 'ms', 2],
    ['CDP LayoutCount', b.cdpLayoutCount, a.cdpLayoutCount, true, '', 0],
    ['CDP RecalcStyleCount', b.cdpRecalcStyleCount, a.cdpRecalcStyleCount, true, '', 0],
    ['CDP ScriptDuration (ms)', b.cdpScriptMs, a.cdpScriptMs, true, 'ms', 1],
    ['CDP LayoutDuration (ms)', b.cdpLayoutMs, a.cdpLayoutMs, true, 'ms', 1],
  ]);
}
