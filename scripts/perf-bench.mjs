#!/usr/bin/env node
import { spawn, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
function getArg(name, fallback = null) {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}
function hasFlag(name) {
  return args.includes(`--${name}`);
}

const outPath = resolve(getArg('out', 'perf-result.json'));
const screenshotDir = getArg('screenshots', null) ? resolve(getArg('screenshots')) : null;
const port = Number(getArg('port', '4179'));
const txCount = Number(getArg('tx-count', '3000'));
const cpuThrottle = Number(getArg('cpu-throttle', '1'));
const bootRuns = Number(getArg('boot-runs', '3'));
const baseUrl = getArg('url', `http://127.0.0.1:${port}`);
const useExternalServer = Boolean(getArg('url', null));

function getGitHead() {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function measureBundleStats() {
  const distDir = resolve('dist');
  const assetsDir = join(distDir, 'assets');
  if (!existsSync(assetsDir)) return null;

  const html = existsSync(join(distDir, 'index.html'))
    ? readFileSync(join(distDir, 'index.html'), 'utf8')
    : '';
  const initialRefs = new Set();
  for (const m of html.matchAll(/(?:src|href)="\/?assets\/([^"]+)"/g)) {
    initialRefs.add(m[1]);
  }

  let initialJsRaw = 0;
  let initialJsGzip = 0;
  let cssGzip = 0;
  let fontsRaw = 0;
  let totalAssetsRaw = 0;
  const files = [];

  for (const file of readdirSync(assetsDir)) {
    const full = join(assetsDir, file);
    if (!statSync(full).isFile()) continue;
    const buf = readFileSync(full);
    const raw = buf.length;
    totalAssetsRaw += raw;
    const gz = file.endsWith('.js') || file.endsWith('.css') ? gzipSync(buf).length : raw;
    if (file.endsWith('.js') && initialRefs.has(file)) {
      initialJsRaw += raw;
      initialJsGzip += gz;
    } else if (file.endsWith('.css') && initialRefs.has(file)) {
      cssGzip += gz;
    } else if (/\.(woff2?|ttf|otf)$/i.test(file)) {
      fontsRaw += raw;
    }
    files.push({ file, rawKb: +(raw / 1024).toFixed(1), gzipKb: +(gz / 1024).toFixed(1), initial: initialRefs.has(file) });
  }

  return {
    initialJsKb: +(initialJsRaw / 1024).toFixed(1),
    initialJsGzipKb: +(initialJsGzip / 1024).toFixed(1),
    cssGzipKb: +(cssGzip / 1024).toFixed(1),
    fontsKb: +(fontsRaw / 1024).toFixed(1),
    totalAssetsKb: +(totalAssetsRaw / 1024).toFixed(1),
    files: files.sort((a, b) => b.rawKb - a.rawKb).slice(0, 15),
  };
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      void 0;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

function startPreviewServer() {
  const viteBin = resolve('node_modules/vite/bin/vite.js');
  const proc = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    stdio: 'ignore',
  });
  return proc;
}

function median(values) {
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (nums.length === 0) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

async function getCdpMetricsMap(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const map = {};
  for (const m of metrics) map[m.name] = m.value;
  return map;
}

function diffCdpMetrics(a, b) {
  return {
    cdpLayoutCount: Math.round((b.LayoutCount || 0) - (a.LayoutCount || 0)),
    cdpRecalcStyleCount: Math.round((b.RecalcStyleCount || 0) - (a.RecalcStyleCount || 0)),
    cdpScriptMs: +(((b.ScriptDuration || 0) - (a.ScriptDuration || 0)) * 1000).toFixed(2),
    cdpLayoutMs: +(((b.LayoutDuration || 0) - (a.LayoutDuration || 0)) * 1000).toFixed(2),
    cdpRecalcStyleMs: +(((b.RecalcStyleDuration || 0) - (a.RecalcStyleDuration || 0)) * 1000).toFixed(2),
    cdpTaskMs: +(((b.TaskDuration || 0) - (a.TaskDuration || 0)) * 1000).toFixed(2),
  };
}

async function seedDeterministicDb(page, totalTxs) {
  await page.evaluate(async (count) => {
    const openReq = indexedDB.open('hamsterStash_db', 2);
    const db = await new Promise((resolve, reject) => {
      openReq.onupgradeneeded = () => {
        const d = openReq.result;
        if (!d.objectStoreNames.contains('transactions')) {
          const s = d.createObjectStore('transactions', { keyPath: 'id' });
          s.createIndex('by_date', 'date');
          s.createIndex('by_account', 'accountId');
          s.createIndex('by_toAccount', 'toAccountId');
          s.createIndex('by_category', 'categoryId');
          s.createIndex('by_offset', 'offsetTransactionId');
          s.createIndex('by_relatedLoan', 'relatedLoanId');
          s.createIndex('by_voucherAttachment', 'voucher.attachmentId');
        }
        if (!d.objectStoreNames.contains('accounts')) {
          const s = d.createObjectStore('accounts', { keyPath: 'id' });
          s.createIndex('by_sortOrder', 'sortOrder');
        }
        if (!d.objectStoreNames.contains('categories')) {
          const s = d.createObjectStore('categories', { keyPath: 'id' });
          s.createIndex('by_type', 'type');
          s.createIndex('by_sortOrder', 'sortOrder');
        }
        if (!d.objectStoreNames.contains('plugin_data')) {
          const s = d.createObjectStore('plugin_data', { keyPath: 'id' });
          s.createIndex('by_plugin', 'pluginId');
          s.createIndex('by_plugin_collection', ['pluginId', 'collection']);
        }
        if (!d.objectStoreNames.contains('plugin_settings')) d.createObjectStore('plugin_settings', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('attachments')) d.createObjectStore('attachments', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('rollback_snapshots')) d.createObjectStore('rollback_snapshots', { keyPath: 'id' });
      };
      openReq.onsuccess = () => resolve(openReq.result);
      openReq.onerror = () => reject(openReq.error);
    });

    let seed = 20261229;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const now = new Date();
    const curY = now.getFullYear();
    const curM = now.getMonth() + 1;
    const pad2 = (n) => String(n).padStart(2, '0');
    const nowIso = now.toISOString();

    const accounts = [
      { id: 'acct_cash', name: '日常活钱', type: 'savings', balance: 286000, currency: 'CNY', icon: 'wallet', sortOrder: 1, createdAt: nowIso, updatedAt: nowIso },
      { id: 'acct_bank', name: '招商银行', type: 'savings', balance: 6850000, currency: 'CNY', icon: 'landmark', sortOrder: 2, createdAt: nowIso, updatedAt: nowIso },
      { id: 'acct_wx', name: '微信钱包', type: 'savings', balance: 92400, currency: 'CNY', icon: 'credit-card', sortOrder: 3, createdAt: nowIso, updatedAt: nowIso },
      { id: 'acct_ali', name: '支付宝', type: 'savings', balance: 145000, currency: 'CNY', icon: 'wallet', sortOrder: 4, createdAt: nowIso, updatedAt: nowIso },
      { id: 'acct_credit', name: '招商信用卡', type: 'credit', balance: -245000, creditLimit: 3000000, currency: 'CNY', icon: 'credit-card', sortOrder: 5, createdAt: nowIso, updatedAt: nowIso },
    ];

    const expenseCats = ['cat_food', 'cat_market', 'cat_transit', 'cat_shop', 'cat_home', 'cat_fun', 'cat_health', 'cat_other'];
    const incomeCats = ['cat_salary', 'cat_bonus', 'cat_invest', 'cat_parttime', 'cat_redpacket', 'cat_refund'];
    const notes = [
      '精品手冲拿铁', '盒马生鲜采购', '早高峰地铁通勤', '山姆超市会员日', '法式小馆双人晚餐',
      '极客数码配件', '月底房租与水电', '羽毛球馆场地费', '宠物猫粮囤货', '云盘年度会员',
      '独立开发副业结算', '日常午餐便当', '城市快线高铁票', '咖啡豆烘焙补货', '周末影院IMAX',
    ];

    const transactions = [];
    const currentMonthTarget = Math.min(180, Math.floor(count * 0.08));
    for (let i = 0; i < count; i++) {
      let y = curY;
      let m = curM;
      let day;
      if (i < currentMonthTarget) {
        day = Math.max(1, Math.min(28, (i % 28) + 1));
      } else {
        const monthOffset = 1 + ((i - currentMonthTarget) % 23);
        const d = new Date(curY, curM - 1 - monthOffset, 1);
        y = d.getFullYear();
        m = d.getMonth() + 1;
        day = Math.max(1, Math.min(28, Math.floor(rand() * 28) + 1));
      }
      const dateStr = `${y}-${pad2(m)}-${pad2(day)}`;
      const hr = pad2(8 + (i % 14));
      const min = pad2((i * 7) % 60);
      const sec = pad2(i % 60);
      const createdAt = `${dateStr}T${hr}:${min}:${sec}.000Z`;
      const r = rand();
      const acct = accounts[i % accounts.length].id;

      if (r < 0.12) {
        transactions.push({
          id: `tx_bench_${i}`,
          type: 'income',
          amount: Math.round((500 + rand() * 18000) * 100),
          accountId: acct,
          categoryId: incomeCats[i % incomeCats.length],
          date: dateStr,
          note: notes[i % notes.length],
          createdAt,
          updatedAt: createdAt,
        });
      } else if (r < 0.16) {
        const toAcct = accounts[(i + 1) % accounts.length].id;
        transactions.push({
          id: `tx_bench_${i}`,
          type: 'transfer',
          amount: Math.round((100 + rand() * 3000) * 100),
          accountId: acct,
          toAccountId: toAcct,
          categoryId: 'cat_transfer',
          date: dateStr,
          note: '账户内部调拨',
          createdAt,
          updatedAt: createdAt,
        });
      } else {
        const isAmort = i < 60 && i % 15 === 0;
        const isReimb = i % 29 === 0;
        const tx = {
          id: `tx_bench_${i}`,
          type: 'expense',
          amount: isAmort ? 600000 : Math.round((12 + rand() * 680) * 100),
          accountId: acct,
          categoryId: expenseCats[i % expenseCats.length],
          date: dateStr,
          note: `${notes[i % notes.length]} #${i}`,
          isReimbursable: isReimb,
          reimburseStatus: isReimb ? 'pending' : undefined,
          createdAt,
          updatedAt: createdAt,
        };
        if (isAmort) {
          tx.ext = { amortize: { enabled: true, months: 12, startMonth: `${y}-${pad2(m)}` } };
        }
        if (i < 40) {
          tx.ext = { ...(tx.ext || {}), 'owned-items': { itemId: `item_bench_${i}`, itemRole: 'buy', kind: i % 3 === 0 ? 'subscription' : 'physical' } };
        }
        transactions.push(tx);
      }
    }

    const pluginData = [];
    for (let i = 0; i < 40; i++) {
      pluginData.push({
        id: `owned-items_items_item_bench_${i}`,
        pluginId: 'owned-items',
        collection: 'items',
        data: {
          id: `item_bench_${i}`,
          name: `数字装备与订阅 #${i + 1}`,
          icon: i % 3 === 0 ? 'credit-card' : 'laptop',
          kind: i % 3 === 0 ? 'subscription' : 'physical',
          status: 'using',
          buyDate: `${curY}-${pad2(curM)}-01`,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    const storeNames = ['transactions', 'accounts', 'plugin_data', 'plugin_settings'];
    const tx = db.transaction(storeNames, 'readwrite');
    tx.objectStore('transactions').clear();
    for (const item of transactions) tx.objectStore('transactions').put(item);
    tx.objectStore('accounts').clear();
    for (const a of accounts) tx.objectStore('accounts').put(a);
    tx.objectStore('plugin_data').clear();
    for (const pd of pluginData) tx.objectStore('plugin_data').put(pd);
    tx.objectStore('plugin_settings').put({
      id: 'owned-items',
      settings: { enabled: true },
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, totalTxs);
}

async function measureColdStart(browser, url, options) {
  const { seedCount = 0, runs = 3 } = options;
  const samples = [];
  let webglRenderer = 'unknown';

  const context = await browser.newContext({
    viewport: { width: 402, height: 874 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });

  if (seedCount > 0) {
    const prep = await context.newPage();
    await prep.goto(`${url}/?perf=1`, { waitUntil: 'domcontentloaded' });
    await prep.evaluate(() => {
      localStorage.setItem('hamsterstash_ui_style_v1', 'modern');
      localStorage.setItem('hamsterstash_color_mode_v1', 'light');
    });
    await prep.waitForFunction(() => Boolean(window.__HAMSTER_PERF__?.getReport()?.marks?.['boot.settled']), {
      timeout: 20000,
    });
    await seedDeterministicDb(prep, seedCount);
    await prep.close();
  }

  for (let i = 0; i < runs; i++) {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    if (cpuThrottle > 1) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
    }
    if (seedCount === 0) {
      await page.addInitScript(() => {
        localStorage.setItem('hamsterstash_ui_style_v1', 'modern');
        localStorage.setItem('hamsterstash_color_mode_v1', 'light');
      });
    }

    const cdpBefore = await getCdpMetricsMap(cdp);
    await page.goto(`${url}/?perf=1`, { waitUntil: 'load' });
    await page.waitForFunction(
      () => {
        const rep = window.__HAMSTER_PERF__?.getReport?.();
        return Boolean(rep?.marks?.['boot.firstDataPaint'] && rep?.marks?.['boot.settled']);
      },
      { timeout: 25000 }
    );
    await page.waitForTimeout(120);
    const cdpAfter = await getCdpMetricsMap(cdp);
    const report = await page.evaluate(() => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      let renderer = 'none';
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
      }
      return { perf: window.__HAMSTER_PERF__.getReport(), renderer };
    });
    webglRenderer = report.renderer;
    const m = report.perf.marks || {};
    const s = report.perf.spans || {};
    const cdpDiff = diffCdpMetrics(cdpBefore, cdpAfter);
    samples.push({
      appMountedMs: m['app.mounted'] ?? null,
      coreInitMs: s['core.init']?.max ?? null,
      normalizeMs: s['core.normalize']?.max ?? null,
      firstDataPaintMs: m['boot.firstDataPaint'] ?? null,
      bootSettledMs: m['boot.settled'] ?? null,
      ...cdpDiff,
    });
    await page.close();
  }

  await context.close();

  const keys = Object.keys(samples[0] || {});
  const aggregated = { txCount: seedCount, runs };
  for (const k of keys) {
    aggregated[k] = median(samples.map((x) => x[k]));
  }
  return { result: aggregated, webglRenderer };
}

async function runScenario(page, cdp, name, actionFn) {
  await page.evaluate((label) => {
    window.__HAMSTER_PERF__.startFrameCapture(label);
  }, name);
  const cdpBefore = await getCdpMetricsMap(cdp);
  await actionFn();
  const cdpAfter = await getCdpMetricsMap(cdp);
  const frameStats = await page.evaluate(() => window.__HAMSTER_PERF__.stopFrameCapture());
  return {
    ...frameStats,
    ...diffCdpMetrics(cdpBefore, cdpAfter),
  };
}

async function captureDockScreenshots(page, dir) {
  mkdirSync(dir, { recursive: true });
  const clipDock = async () => {
    const box = await page.locator('#dock-shell').boundingBox();
    if (!box) return null;
    return {
      x: Math.max(0, Math.floor(box.x - 28)),
      y: Math.max(0, Math.floor(box.y - 24)),
      width: Math.min(402 - Math.max(0, Math.floor(box.x - 28)), Math.ceil(box.width + 56)),
      height: Math.min(874 - Math.max(0, Math.floor(box.y - 24)), Math.ceil(box.height + 48)),
    };
  };

  // Scroll slightly so colorful transaction rows sit directly behind the dock
  await page.evaluate(() => {
    const scroller = document.querySelector('[data-tab-panel-active="true"] .main-scroll-content');
    if (scroller) scroller.scrollTop = 260;
  });
  await page.waitForTimeout(350);

  const restClip = await clipDock();
  if (restClip) {
    await page.screenshot({ path: join(dir, 'dock-light-rest.png'), clip: restClip });
  }

  // Press & hold mid-drag slicing right across tab 0/1 icons & labels to verify menu + bg dispersion
  const box = await page.locator('#dock-shell').boundingBox();
  if (box && restClip) {
    const startX = box.x + box.width * 0.14;
    const sliceX = box.x + box.width * 0.27;
    const midX = box.x + box.width * 0.36;
    const y = box.y + box.height * 0.5;
    await page.mouse.move(startX, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(startX + ((sliceX - startX) * i) / 6, y);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(dir, 'dock-light-slice.png'), clip: restClip });
    for (let i = 1; i <= 5; i++) {
      await page.mouse.move(sliceX + ((midX - sliceX) * i) / 5, y);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(dir, 'dock-light-drag.png'), clip: restClip });
    await page.mouse.up();
    await page.waitForTimeout(500);
  }

  // Switch to dark mode via DOM/storage reload to capture dark liquid glass accurately
  await page.evaluate(() => {
    localStorage.setItem('hamsterstash_color_mode_v1', 'dark');
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.__HAMSTER_PERF__?.getReport()?.marks?.['boot.settled']), {
    timeout: 20000,
  });
  await page.evaluate(() => {
    const scroller = document.querySelector('[data-tab-panel-active="true"] .main-scroll-content');
    if (scroller) scroller.scrollTop = 260;
  });
  await page.waitForTimeout(350);

  const darkClip = await clipDock();
  if (darkClip) {
    await page.screenshot({ path: join(dir, 'dock-dark-rest.png'), clip: darkClip });
  }
  const darkBox = await page.locator('#dock-shell').boundingBox();
  if (darkBox && darkClip) {
    const startX = darkBox.x + darkBox.width * 0.14;
    const sliceX = darkBox.x + darkBox.width * 0.27;
    const midX = darkBox.x + darkBox.width * 0.36;
    const y = darkBox.y + darkBox.height * 0.5;
    await page.mouse.move(startX, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(startX + ((sliceX - startX) * i) / 6, y);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(dir, 'dock-dark-slice.png'), clip: darkClip });
    for (let i = 1; i <= 5; i++) {
      await page.mouse.move(sliceX + ((midX - sliceX) * i) / 5, y);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(dir, 'dock-dark-drag.png'), clip: darkClip });
    await page.mouse.up();
    await page.waitForTimeout(300);
  }
}

async function main() {
  const serverProc = useExternalServer ? null : startPreviewServer();
  let browser = null;
  try {
    await waitForServer(baseUrl);
    const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const launchOpts = {
      headless: !hasFlag('headed'),
      args: [
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--use-gl=angle',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
      ],
    };
    if (existsSync(chromePath)) {
      launchOpts.executablePath = chromePath;
    }

    browser = await chromium.launch(launchOpts);

    const bundle = measureBundleStats();
    const emptyBoot = await measureColdStart(browser, baseUrl, { seedCount: 0, runs: bootRuns });
    const seededBoot = await measureColdStart(browser, baseUrl, { seedCount: txCount, runs: bootRuns });

    // Interactive scenarios on a fresh seeded context
    const context = await browser.newContext({
      viewport: { width: 402, height: 874 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/?perf=1`, { waitUntil: 'load' });
    await page.evaluate(() => {
      localStorage.setItem('hamsterstash_ui_style_v1', 'modern');
      localStorage.setItem('hamsterstash_color_mode_v1', 'light');
    });
    await page.waitForFunction(() => Boolean(window.__HAMSTER_PERF__?.getReport()?.marks?.['boot.settled']), {
      timeout: 20000,
    });
    await seedDeterministicDb(page, txCount);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.__HAMSTER_PERF__?.getReport()?.marks?.['boot.settled']), {
      timeout: 20000,
    });
    await page.waitForTimeout(450);

    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    if (cpuThrottle > 1) {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
    }

    const scenarios = {};

    // Scenario 1: High-speed Ledger scroll + Liquid Glass Dock refraction
    scenarios.ledgerScrollWithDock = await runScenario(page, cdp, 'ledgerScrollWithDock', async () => {
      await page.evaluate(async () => {
        const scroller = document.querySelector('[data-tab-panel-active="true"] .main-scroll-content');
        if (!scroller) return;
        const start = performance.now();
        await new Promise((resolve) => {
          const step = (now) => {
            const elapsed = now - start;
            if (elapsed >= 2200) {
              resolve();
              return;
            }
            const phase = elapsed / 2200;
            const maxScroll = Math.max(1200, scroller.scrollHeight - scroller.clientHeight);
            const target =
              phase < 0.65
                ? (phase / 0.65) * Math.min(maxScroll, 2800)
                : ((1 - phase) / 0.35) * Math.min(maxScroll, 2800);
            scroller.scrollTop = target;
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        });
      });
      await page.waitForTimeout(250);
    });

    // Scenario 2: Liquid Glass Dock press + drag across all tabs + release spring
    scenarios.dockDragAndRelease = await runScenario(page, cdp, 'dockDragAndRelease', async () => {
      const box = await page.locator('#dock-shell').boundingBox();
      if (!box) return;
      const y = box.y + box.height * 0.5;
      const x0 = box.x + box.width * 0.12;
      const x1 = box.x + box.width * 0.88;
      await page.mouse.move(x0, y);
      await page.mouse.down();
      for (let i = 1; i <= 24; i++) {
        await page.mouse.move(x0 + ((x1 - x0) * i) / 24, y);
        await page.waitForTimeout(16);
      }
      for (let i = 1; i <= 24; i++) {
        await page.mouse.move(x1 - ((x1 - x0) * i) / 24, y);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      await page.waitForTimeout(550);
    });

    // Scenario 3: Open AddTransactionModal + 15 rapid keypad clicks + Save & Dismiss
    scenarios.modalOpenKeypadSave = await runScenario(page, cdp, 'modalOpenKeypadSave', async () => {
      const fab = page.locator('.floating-action-btn');
      await fab.click();
      await page.locator('.keypad-tray').waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(280);
      const keys = ['1', '2', '8', '.', '5', '+', '4', '2', '.', '5', '+', '9', '9', '0'];
      for (const k of keys) {
        const btn = page.locator('.keypad-tray button', {
          hasText: k === '+' ? /^\+\/×$/ : new RegExp(`^${k.replace('.', '\\.')}$`),
        });
        await btn.first().click();
        await page.waitForTimeout(25);
      }
      await page.locator('.keypad-tray button', { hasText: /^完成$/ }).click();
      await page.waitForTimeout(450);
    });

    // Scenario 4: Tab switch cycle (ledger -> stats -> items -> assets -> ledger)
    scenarios.tabSwitchCycle = await runScenario(page, cdp, 'tabSwitchCycle', async () => {
      const box = await page.locator('#dock-shell').boundingBox();
      if (!box) return;
      const y = box.y + box.height * 0.5;
      const fracs = [0.37, 0.62, 0.87, 0.12];
      for (const f of fracs) {
        await page.mouse.click(box.x + box.width * f, y);
        await page.waitForTimeout(450);
      }
    });

    // Scenario 5: SubPage open (Assets -> Settings) & close
    scenarios.subPageTransition = await runScenario(page, cdp, 'subPageTransition', async () => {
      const box = await page.locator('#dock-shell').boundingBox();
      if (!box) return;
      await page.mouse.click(box.x + box.width * 0.87, box.y + box.height * 0.5);
      await page.waitForTimeout(400);
      await page.getByRole('button', { name: /设置/ }).first().click();
      await page.waitForTimeout(450);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      await page.mouse.click(box.x + box.width * 0.12, box.y + box.height * 0.5);
      await page.waitForTimeout(350);
    });

    // Scenario 6: TimeWheelPanel drag/flick inside PaperDatePickerModal
    scenarios.timeWheelFlick = await runScenario(page, cdp, 'timeWheelFlick', async () => {
      await page.locator('.floating-action-btn').click();
      await page.locator('.keypad-tray').waitFor({ state: 'visible', timeout: 5000 });
      await page.waitForTimeout(280);
      const dtBtn = page.getByRole('button', { name: /日期|时间|今天|\d{2}-\d{2}/ }).first();
      if (await dtBtn.isVisible().catch(() => false)) {
        await dtBtn.click();
        await page.waitForTimeout(260);
        const wheel = page.locator('.time-wheel-shell').first();
        if (await wheel.isVisible().catch(() => false)) {
          const wBox = await wheel.boundingBox();
          if (wBox) {
            const x = wBox.x + wBox.width * 0.25;
            const y0 = wBox.y + wBox.height * 0.75;
            const y1 = wBox.y + wBox.height * 0.15;
            await page.mouse.move(x, y0);
            await page.mouse.down();
            for (let i = 1; i <= 10; i++) {
              await page.mouse.move(x, y0 + ((y1 - y0) * i) / 10);
              await page.waitForTimeout(16);
            }
            await page.mouse.up();
            await page.waitForTimeout(650);
          }
        }
        await page.keyboard.press('Escape');
        await page.waitForTimeout(220);
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(320);
    });

    if (screenshotDir) {
      await captureDockScreenshots(page, screenshotDir);
    }

    await context.close();

    const output = {
      meta: {
        timestamp: new Date().toISOString(),
        gitHead: getGitHead(),
        txCount,
        cpuThrottle,
        bootRuns,
        viewport: '402x874@3x',
        webglRenderer: seededBoot.webglRenderer,
      },
      bundle,
      coldStartEmpty: emptyBoot.result,
      coldStartSeeded: seededBoot.result,
      scenarios,
    };

    writeFileSync(outPath, JSON.stringify(output, null, 2));
    console.log(`Saved benchmark report to ${outPath}`);
    console.log(JSON.stringify(output, null, 2));
  } finally {
    if (browser) await browser.close();
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGKILL');
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
