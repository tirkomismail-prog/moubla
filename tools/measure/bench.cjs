// Runs a benchmark mode in headless Chromium and saves its report
// (window.__benchReport) as JSON: the measurements of stage 4.6
// (src/benchmodes.js) and the benchmark itself (src/bench.js).
//
//   node tools/measure/bench.cjs <mode> [--url URL | --port PORT] [--out FILE]
//                                [--quick] [--seed N] [--balance N] [--hp]
//                                [--frames N] [--low] [--timeout MIN]
//
// <mode>: melee, falls, duel, balance, parts, corpses or all (the whole
// benchmark: bench.html with no mode). --hp, --frames N, --low: ?melee with the
// soldiers' real hit points, N simulated frames in each of its two passes.
// --out: where the JSON goes (by default bench-<mode>.json in the system's
// temporary directory, not in the repository). A run whose page failed
// saves its report too ({ error }) and exits with 1.
// It serves nothing itself: serve the repository first, e.g.
//   python3 -m http.server 8790 --bind 127.0.0.1 --directory .
// and give its port (default 8790) or the URL of bench.html. The browser
// draws in software (SwiftShader): frame times are the container's, not a
// laptop's; the geometry (?duel, the passes of ?melee and ?falls) and
// ?balance do not depend on it. Needs Playwright (require('playwright')).
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MODES = ['melee', 'falls', 'duel', 'balance', 'parts', 'corpses', 'all'];

const args = process.argv.slice(2);
const opt = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const mode = args[0] && !args[0].startsWith('--') ? args[0] : 'duel';
if (!MODES.includes(mode)) {
  console.error(`unknown mode "${mode}": one of ${MODES.join(', ')}\n(see the head of tools/measure/bench.cjs)`);
  process.exit(2);
}
const port = opt('port', '8790');
const base = opt('url', `http://127.0.0.1:${port}/bench.html`);
const query = [];
if (mode !== 'all') query.push(mode === 'balance' && opt('balance') ? `balance=${opt('balance')}` : mode);
if (args.includes('--quick')) query.push('quick');
if (opt('seed')) query.push(`seed=${opt('seed')}`);
if (args.includes('--hp')) query.push('hp');
if (args.includes('--low')) query.push('low');
if (opt('frames')) query.push(`frames=${opt('frames')}`);
const url = `${base}${query.length ? `${base.includes('?') ? '&' : '?'}${query.join('&')}` : ''}`;
const out = opt('out', path.join(os.tmpdir(), `bench-${mode}.json`));
const timeout = Number(opt('timeout', 60)) * 60000;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (e) => console.log('[pageerror]', e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 300));
    });
    const t0 = Date.now();
    console.log('open', url);
    await page.goto(url);
    // (the page's text as it goes, every half minute)
    const progress = setInterval(async () => {
      try {
        const text = await page.evaluate(() => ([...document.querySelectorAll('div')].find((d) => /^Бенчмарк битви/.test(d.innerText || '')) || {}).innerText || '');
        console.log(`${Math.round((Date.now() - t0) / 1000)} s:`, text.replace(/\s+/g, ' ').slice(0, 160));
      } catch {}
    }, 30000);
    try {
      await page.waitForFunction(() => window.__benchReport, null, { timeout, polling: 1000 });
    } finally {
      clearInterval(progress);
    }
    const report = await page.evaluate(() => window.__benchReport);
    fs.writeFileSync(out, JSON.stringify(report, null, 1));
    console.log(`saved ${out} after ${Math.round((Date.now() - t0) / 1000)} s`);
    if (report.error) {
      console.error('the page failed:', report.error);
      process.exitCode = 1;
    }
    if (report.summary) for (const line of report.summary) console.log(' ', line);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
