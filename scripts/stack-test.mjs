/**
 * End-to-end smoke test for SKY STACK (ORBIT ARCADE cabinet 03).
 * Serves the static site from memory, drives the game in headless Chrome and
 * checks the stacking rules, scoring, persistence, real-time input, mobile
 * layout, touch controls and direct file:// loading.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chromeCandidates = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) {
  console.error('No Chrome/Chromium executable found. Set CHROME_PATH and retry.');
  process.exit(1);
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const relative = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) && file !== root) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }
    if (!existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': mime[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
  } catch {
    res.writeHead(500);
    res.end('server error');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const gameUrl = `${base}/stack/index.html?debug=1`;

let passed = 0;
function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
  passed++;
  console.log(`  ✓ ${message}`);
}
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const pad6 = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');
const getState = (page) => page.evaluate(() => window.__STACK_DEBUG__.getState());
const call = (page, fn, ...args) =>
  page.evaluate(({ fn, args }) => window.__STACK_DEBUG__[fn](...args), { fn, args });
const waitMode = (page, mode, timeout = 6000) =>
  page.waitForFunction((wanted) => window.__STACK_DEBUG__?.getState().mode === wanted, mode, {
    timeout,
    polling: 40,
  });

function watch(page, errors) {
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('requestfailed', (request) => {
    errors.push(`requestfailed: ${request.url()} ${request.failure()?.errorText || ''}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) errors.push(`http ${response.status()}: ${response.url()}`);
  });
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--ignore-gpu-blocklist', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'],
});

try {
  /* ====================================================================== */
  console.log('\n[1/6] Boot, menu & first drop');
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  watch(page, errors);
  await page.goto(gameUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForFunction(() => !!window.__STACK_DEBUG__, null, { timeout: 10000 });
  await page.waitForTimeout(600);

  assert((await page.title()).includes('SKY STACK'), 'document title is set');
  assert(await page.evaluate(() => document.fonts.check('700 24px Orbitron')), 'local Orbitron font loaded');
  assert(await page.evaluate(() => document.fonts.check('600 24px Manrope')), 'local Manrope font loaded');
  assert(await page.evaluate(() => document.fonts.check('700 24px Rajdhani')), 'local Rajdhani font loaded');
  let s = await getState(page);
  assert(s.mode === 'ready' && s.overlays.menu === true && s.layers === 0, 'game boots on its start menu');
  assert(s.hasRenderer === true && s.overlays.webgl === false, 'WebGL scene initialised');
  assert(
    await page.evaluate(() => {
      const r = document.querySelector('.menu-card').getBoundingClientRect();
      const b = document.getElementById('btn-start').getBoundingClientRect();
      return r.top >= 0 && b.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth + 1;
    }),
    'desktop menu card and start button fit the viewport'
  );
  assert(
    await page.evaluate(() => {
      const card = document.querySelector('.menu-card').getBoundingClientRect();
      const canvas = document.getElementById('scene').getBoundingClientRect();
      return canvas.width === innerWidth && canvas.height === innerHeight && card.left < 640;
    }),
    'canvas fills the viewport and the menu sits on the left for the 3D tower'
  );

  await page.click('#btn-start');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.overlays.menu === false && s.layers === 0 && s.score === 0, 'start button launches a clean run');
  assert(s.axis === 'x' && s.dir === 1 && s.range > 4 && Math.abs(s.offset) <= s.range + 1e-6, 'first slab slides along the X axis within its range');
  assert(s.audio.state === 'running' && s.audio.ambientOn === true, 'Web Audio starts the ambient pad on the user gesture');
  assert((await page.locator('#score-value').textContent()) === '000000', 'score display starts at 000000');

  /* ====================================================================== */
  console.log('\n[2/6] Stacking rules — perfect, cut, tolerance, recovery');
  await call(page, 'setManual', true);
  await call(page, 'start');
  await call(page, 'setMovingOffset', 0);
  let r = await call(page, 'drop');
  s = await getState(page);
  assert(r.perfect === true && s.layers === 1 && s.streak === 1 && s.perfects === 1, 'a centred drop is judged perfect');
  assert(s.score === 25 && near(s.top.w, 4.2) && near(s.top.d, 4.2), 'first perfect scores 25 and keeps the full width');
  assert(near(s.top.y, 0.72), 'tower top rises by one block height (0.72)');
  assert(s.axis === 'z' && s.movingW === 4.2 && s.movingD === 4.2, 'movement axis alternates from X to Z for the next slab');
  assert(s.fallingCount === 0, 'no piece falls on a perfect drop');

  await call(page, 'setMovingOffset', 0.6);
  r = await call(page, 'drop');
  s = await getState(page);
  assert(r.perfect === false && r.layers === 2 && s.streak === 0, 'an off-centre drop cuts the overhang and resets the streak');
  assert(near(s.top.d, 3.6) && near(s.top.z, 0.3) && near(s.top.w, 4.2), 'Z dimension shrinks to the overlap (3.6) and recentres');
  assert(s.score === 35, 'normal placement adds 10 points');
  assert(s.fallingCount === 1, 'the sliced-off piece becomes a falling fragment');
  await call(page, 'advance', 2.6);
  s = await getState(page);
  assert(s.fallingCount === 0, 'falling fragment is cleaned up after fading');

  await call(page, 'start');
  await call(page, 'setMovingOffset', 0.2);
  r = await call(page, 'drop');
  s = await getState(page);
  assert(r.perfect === true && near(s.top.w, 4.2), 'offset inside the perfect tolerance snaps to centre with no loss');

  await call(page, 'start');
  await call(page, 'setMovingOffset', 0.6);
  await call(page, 'drop');
  for (let i = 0; i < 4; i++) {
    await call(page, 'setMovingOffset', 0);
    r = await call(page, 'drop');
  }
  s = await getState(page);
  assert(r.recovered === true && s.streak === 4, 'four perfect drops in a row trigger a width recovery');
  assert(near(s.top.w, 3.76) && s.score === 140, 'recovery adds +0.16 to the cut axis and scores 25/30/35/40');
  assert(s.perfects === 4 && s.bestStreak === 4, 'perfect counters and best streak are tracked');

  await call(page, 'start');
  for (let i = 0; i < 10; i++) {
    await call(page, 'setMovingOffset', 0);
    r = await call(page, 'drop');
  }
  s = await getState(page);
  assert(s.layers === 10 && r.milestone === true, 'every tenth layer is a milestone');
  assert(s.score === 575, 'ten perfect drops plus the +100 milestone bonus total 575');
  assert(s.best >= 575, 'live best score follows the run');
  assert(
    await page.evaluate(() => localStorage.getItem('orbit-arcade.sky-stack.best') === String(window.__STACK_DEBUG__.getState().best)),
    'best score is persisted to localStorage during play'
  );
  assert((await page.locator('#streak-pill').isVisible()) && (await page.locator('#streak-value').textContent()) === '×10', 'streak pill shows the current perfect streak');

  /* ====================================================================== */
  console.log('\n[3/6] Miss, game over, retry, pause & mute');
  await call(page, 'start');
  await call(page, 'resetBest');
  await call(page, 'setMovingOffset', 0);
  await call(page, 'drop');
  s = await getState(page);
  const missOffset = s.range;
  await call(page, 'setMovingOffset', missOffset);
  r = await call(page, 'drop');
  s = await getState(page);
  assert(r.missed === true && s.mode === 'over', 'a slab that misses the tower ends the run');
  assert(s.overlays.gameover === true && s.overlays.pause === false, 'game over overlay appears');
  assert(await page.locator('#gameover-overlay').isVisible(), 'game over overlay is actually rendered');
  assert(s.fallingCount === 1, 'the missed slab tumbles away');
  assert(s.best === 25 && s.score === 25, 'best score is recorded at game over');
  assert((await page.locator('#final-score').textContent()) === '000025', 'game over card shows the final score');
  assert((await page.locator('#final-best').textContent()) === '000025', 'game over card shows the best score');
  assert((await page.locator('#final-layers').textContent()) === '1', 'game over card shows the number of layers');
  assert((await page.locator('#final-alt').textContent()) === '0.7 m', 'game over card shows the final altitude');
  assert(await page.locator('#record-badge').isVisible(), 'new record badge is shown for a first best');
  assert(
    await page.evaluate(() => document.activeElement?.id === 'btn-retry'),
    'focus moves to the retry button on game over'
  );

  await page.click('#btn-retry');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.layers === 0 && s.score === 0 && s.streak === 0 && s.overlays.gameover === false, 'play again resets the run');
  assert(await page.locator('#gameover-overlay').isHidden(), 'game over overlay hides after retry');
  assert(s.best === 25, 'best score survives a retry');

  await page.keyboard.press('KeyP');
  await waitMode(page, 'paused');
  assert((await getState(page)).overlays.pause === true, 'P pauses the game and shows the pause overlay');
  assert(await page.locator('#pause-overlay').isVisible(), 'pause overlay is actually rendered');
  const pausedOffset = (await getState(page)).offset;
  await page.waitForTimeout(350);
  assert((await getState(page)).offset === pausedOffset, 'paused game freezes the sliding slab');
  await page.click('#btn-resume');
  await waitMode(page, 'playing');
  assert((await getState(page)).overlays.pause === false, 'resume button continues the run');

  await page.keyboard.press('KeyP');
  await waitMode(page, 'paused');
  await page.click('#btn-restart-pause');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.layers === 0 && s.score === 0 && s.overlays.pause === false, 'restart from pause begins a fresh tower');

  const mutedBefore = s.muted;
  await page.click('#btn-sound');
  s = await getState(page);
  assert(s.muted === !mutedBefore, 'sound button toggles mute');
  assert((await page.locator('#btn-sound').getAttribute('aria-label')) === '开启声音', 'mute button updates its accessible label');
  assert((await page.evaluate(() => localStorage.getItem('orbit-arcade.muted'))) === '1', 'mute preference is persisted');
  await page.click('#btn-sound');
  assert((await getState(page)).muted === false, 'sound button toggles back on');

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__STACK_DEBUG__, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  s = await getState(page);
  assert(s.mode === 'ready' && s.best === 25, 'best score survives a full page reload');
  assert((await page.locator('#menu-best').textContent()) === '000025', 'menu shows the persisted best score');
  assert(errors.length === 0, `no runtime errors in the rules tests (${errors.length})`);
  await context.close();

  /* ====================================================================== */
  console.log('\n[4/6] Real-time loop, keyboard & pointer input');
  const liveContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const live = await liveContext.newPage();
  const liveErrors = [];
  watch(live, liveErrors);
  await live.goto(gameUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await live.waitForFunction(() => !!window.__STACK_DEBUG__, null, { timeout: 10000 });
  await live.waitForTimeout(400);
  await live.click('#btn-start');
  await waitMode(live, 'playing');
  const offsetA = (await getState(live)).offset;
  await live.waitForTimeout(320);
  const offsetB = (await getState(live)).offset;
  assert(offsetB !== offsetA, 'real-time loop moves the sliding slab');
  await live.keyboard.press('Space');
  await live.waitForFunction(() => window.__STACK_DEBUG__.getState().layers === 1, null, { timeout: 3000 });
  assert((await getState(live)).mode === 'playing', 'Space drops a slab in real time');
  await live.waitForTimeout(520);
  const layersBeforeClick = (await getState(live)).layers;
  await live.mouse.click(900, 700);
  await live.waitForFunction((n) => window.__STACK_DEBUG__.getState().layers === n + 1, layersBeforeClick, { timeout: 3000 });
  assert(true, 'clicking the canvas drops the next slab');
  await live.keyboard.press('KeyP');
  await waitMode(live, 'paused');
  const frozen = (await getState(live)).offset;
  await live.waitForTimeout(300);
  assert((await getState(live)).offset === frozen, 'real-time pause freezes the slab');
  await live.keyboard.press('KeyP');
  await waitMode(live, 'playing');
  await live.waitForTimeout(200);
  assert((await getState(live)).offset !== frozen, 'real-time resume continues the motion');
  assert(liveErrors.length === 0, `no runtime errors in real-time mode (${liveErrors.length})`);
  await liveContext.close();

  /* ====================================================================== */
  console.log('\n[5/6] Mobile layout & touch controls');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileContext.newPage();
  const mobileErrors = [];
  watch(mobile, mobileErrors);
  await mobile.goto(gameUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await mobile.waitForFunction(() => !!window.__STACK_DEBUG__, null, { timeout: 10000 });
  await mobile.waitForTimeout(500);
  assert(
    await mobile.evaluate(() => {
      const card = document.querySelector('.menu-card').getBoundingClientRect();
      const btn = document.getElementById('btn-start').getBoundingClientRect();
      return card.left >= 0 && card.right <= innerWidth && btn.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth + 1;
    }),
    'mobile menu card and start button fit the 390px viewport'
  );
  await mobile.tap('#btn-start');
  await waitMode(mobile, 'playing');
  assert(await mobile.evaluate(() => document.body.classList.contains('touch-device')), 'touch-device mode is detected');
  assert(
    await mobile.evaluate(() => {
      const btn = document.getElementById('btn-drop').getBoundingClientRect();
      const hint = getComputedStyle(document.querySelector('.drop-hint')).display;
      return getComputedStyle(document.getElementById('btn-drop')).display !== 'none' && hint === 'none' && btn.bottom <= innerHeight && btn.left >= 0 && btn.right <= innerWidth;
    }),
    'mobile shows a touch drop button inside the viewport instead of keyboard hints'
  );
  assert(
    await mobile.evaluate(() => {
      const ids = ['btn-exit', 'btn-sound', 'btn-pause', 'score-value'];
      return ids.every((id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
      });
    }),
    'mobile HUD controls stay inside the viewport'
  );
  // wait until the slab is over the tower (at the very edges it would miss)
  await mobile.waitForFunction(
    () => {
      const st = window.__STACK_DEBUG__.getState();
      return st.mode === 'playing' && Math.abs(st.offset) < 1.6;
    },
    null,
    { timeout: 5000, polling: 20 }
  );
  await mobile.tap('#btn-drop');
  await mobile.waitForFunction(() => window.__STACK_DEBUG__.getState().layers === 1, null, { timeout: 3000 });
  assert(true, 'tapping the drop button places a slab');
  await mobile.waitForFunction(
    () => {
      const st = window.__STACK_DEBUG__.getState();
      return st.mode === 'playing' && st.layers === 1 && Math.abs(st.offset) < 1.8;
    },
    null,
    { timeout: 5000, polling: 20 }
  );
  const beforeTap = (await getState(mobile)).layers;
  await mobile.tap('#scene', { position: { x: 195, y: 520 } });
  await mobile.waitForFunction((n) => window.__STACK_DEBUG__.getState().layers === n + 1, beforeTap, { timeout: 3000 });
  assert(true, 'tapping the scene also drops the slab');
  await mobile.tap('#btn-pause');
  await waitMode(mobile, 'paused');
  assert(
    await mobile.evaluate(() => {
      const r = document.querySelector('#pause-overlay .dialog-card').getBoundingClientRect();
      return r.top >= -1 && r.bottom <= innerHeight + 1;
    }),
    'mobile pause dialog fits the viewport'
  );
  await mobile.tap('#btn-resume');
  await waitMode(mobile, 'playing');

  await call(mobile, 'setManual', true);
  await call(mobile, 'start');
  await call(mobile, 'setMovingOffset', (await getState(mobile)).range);
  await call(mobile, 'drop');
  s = await getState(mobile);
  assert(s.mode === 'over' && s.overlays.gameover === true, 'game over works in the touch layout');
  assert(
    await mobile.evaluate(() => {
      const r = document.querySelector('#gameover-overlay .dialog-card').getBoundingClientRect();
      return r.top >= -1 && r.bottom <= innerHeight + 1;
    }),
    'mobile game over card fits the viewport'
  );
  await mobile.tap('#btn-retry');
  await waitMode(mobile, 'playing');
  assert((await getState(mobile)).layers === 0, 'mobile retry starts a clean run');
  assert(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'mobile layout has no horizontal overflow'
  );
  assert(mobileErrors.length === 0, `no runtime errors on mobile (${mobileErrors.length})`);
  await mobileContext.close();

  const tinyContext = await browser.newContext({
    viewport: { width: 320, height: 568 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  const tiny = await tinyContext.newPage();
  await tiny.goto(gameUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await tiny.waitForFunction(() => !!window.__STACK_DEBUG__, null, { timeout: 10000 });
  await tiny.waitForTimeout(400);
  assert(
    await tiny.evaluate(() => {
      const btn = document.getElementById('btn-start').getBoundingClientRect();
      return btn.top >= 0 && btn.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth + 1;
    }),
    '320×568 viewport still shows the start button without horizontal overflow'
  );
  await tiny.close();
  await tinyContext.close();

  /* ====================================================================== */
  console.log('\n[6/6] Direct file:// loading');
  const fileContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const filePage = await fileContext.newPage();
  const fileErrors = [];
  watch(filePage, fileErrors);
  await filePage.goto(`${pathToFileURL(path.join(root, 'stack', 'index.html')).href}?debug=1`, {
    waitUntil: 'load',
    timeout: 30000,
  });
  await filePage.waitForFunction(() => !!window.__STACK_DEBUG__, null, { timeout: 10000 });
  await filePage.waitForTimeout(400);
  assert((await getState(filePage)).mode === 'ready', 'game boots from file:// with a live WebGL scene');
  await filePage.click('#btn-start');
  await waitMode(filePage, 'playing');
  await filePage.waitForTimeout(300);
  await filePage.keyboard.press('Space');
  await filePage.waitForFunction(() => window.__STACK_DEBUG__.getState().layers === 1, null, { timeout: 3000 });
  assert(true, 'file:// build plays in real time');
  assert(await filePage.evaluate(() => document.fonts.check('700 24px Orbitron')), 'file:// build uses local fonts');
  assert(fileErrors.length === 0, `no runtime errors when loaded via file:// (${fileErrors.length})`);
  await fileContext.close();

  console.log(`\nAll checks passed — ${passed} assertions.`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
