/**
 * End-to-end smoke test for HYPER GATE (ORBIT ARCADE cabinet 04).
 * Serves the static site from memory, drives the game in headless Chrome and
 * checks the gate rules, scoring, persistence, real-time input, mobile layout,
 * touch controls and direct file:// loading.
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
const gameUrl = `${base}/gate/index.html?debug=1`;

let passed = 0;
function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
  passed++;
  console.log(`  ✓ ${message}`);
}
const pad6 = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');
const getState = (page) => page.evaluate(() => window.__GATE_DEBUG__.getState());
const call = (page, fn, ...args) =>
  page.evaluate(({ fn, args }) => window.__GATE_DEBUG__[fn](...args), { fn, args });
const waitMode = (page, mode, timeout = 6000) =>
  page.waitForFunction((wanted) => window.__GATE_DEBUG__?.getState().mode === wanted, mode, {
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
  console.log('\n[1/6] Boot, menu & first gate');
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  watch(page, errors);
  await page.goto(gameUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForFunction(() => !!window.__GATE_DEBUG__, null, { timeout: 10000 });
  await page.waitForTimeout(600);

  assert((await page.title()).includes('HYPER GATE'), 'document title is set');
  assert(await page.evaluate(() => document.fonts.check('700 24px Orbitron')), 'local Orbitron font loaded');
  assert(await page.evaluate(() => document.fonts.check('600 24px Manrope')), 'local Manrope font loaded');
  let s = await getState(page);
  assert(s.mode === 'ready' && s.overlays.menu === true && s.hearts === 3, 'game boots on its start menu with three shields');
  assert(s.hasRenderer === true && s.overlays.webgl === false, 'WebGL scene initialised');
  assert(s.gates.length >= 4, 'preview gates float in the tunnel behind the menu');
  assert(
    await page.evaluate(() => {
      const r = document.querySelector('.menu-card').getBoundingClientRect();
      const b = document.getElementById('btn-start').getBoundingClientRect();
      return r.top >= 0 && b.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth + 1;
    }),
    'desktop menu card and start button fit the viewport'
  );
  assert((await page.locator('.heart-pip').count()) === 3, 'HUD shows three heart pips');
  assert((await page.locator('#score-value').textContent()) === '000000', 'score display starts at 000000');

  await page.click('#btn-start');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.overlays.menu === false && s.score === 0 && s.hearts === 3 && s.gatesPassed === 0, 'start button launches a clean run');
  assert(s.gates.length === 1 && s.gates[0].z < 0, 'first gate is spawned ahead of the player');
  assert(s.audio.state === 'running' && s.audio.ambientOn === true, 'Web Audio starts the ambient pad on the user gesture');

  /* ====================================================================== */
  console.log('\n[2/6] Gate rules — perfect, pass, hit & shields');
  await call(page, 'setManual', true);
  await call(page, 'start');
  await call(page, 'clearGates');
  await call(page, 'setSpawning', false);
  await call(page, 'setPlayerAngle', 0);
  await call(page, 'spawnGate', { z: -4, gapCenter: 0, gapArc: 1.4, omega: 0 });
  s = await call(page, 'advance', 0.4);
  assert(s.gatesPassed === 1 && s.perfects === 1 && s.perfectStreak === 1, 'threading the centre of the gap counts as perfect');
  assert(s.score === 30, 'perfect gate awards 10 + 20 points');
  assert(s.gates.length === 1 && s.gates[0].resolved === true, 'gate is marked resolved after crossing the player');
  s = await call(page, 'advance', 0.3);
  assert(s.gates.length === 0, 'resolved gate fades away and is disposed');

  await call(page, 'setPlayerAngle', 0.42);
  await call(page, 'spawnGate', { z: -4, gapCenter: 0, gapArc: 1.4, omega: 0 });
  s = await call(page, 'advance', 0.4);
  assert(s.gatesPassed === 2 && s.perfects === 1 && s.perfectStreak === 0, 'passing through the edge of the gap counts as a normal pass');
  assert(s.score === 40, 'normal gate adds 10 points');

  await call(page, 'setPlayerAngle', 0);
  await call(page, 'spawnGate', { z: -4, gapCenter: Math.PI, gapArc: 1.4, omega: 0 });
  s = await call(page, 'advance', 0.4);
  assert(s.hearts === 2 && s.mode === 'playing', 'hitting a closed part of the gate costs one shield');
  assert(s.invuln > 0 && s.score === 40 && s.perfectStreak === 0, 'hit triggers invulnerability, resets the streak and adds no score');

  await call(page, 'setPlayerAngle', 0);
  await call(page, 'spawnGate', { z: -4, gapCenter: Math.PI, gapArc: 1.4, omega: 0 });
  s = await call(page, 'advance', 0.4);
  assert(s.hearts === 2 && s.mode === 'playing', 'invulnerability window protects from a second hit');

  await call(page, 'setInvuln', 0);
  await call(page, 'spawnGate', { z: -4, gapCenter: Math.PI, gapArc: 1.4, omega: 0 });
  s = await call(page, 'advance', 0.4);
  assert(s.hearts === 1 && s.mode === 'playing', 'losing the second shield does not end the run yet');
  await call(page, 'setInvuln', 0);
  await call(page, 'spawnGate', { z: -4, gapCenter: Math.PI, gapArc: 1.4, omega: 0 });
  s = await call(page, 'advance', 0.4);
  assert(s.hearts === 0 && s.mode === 'over' && s.overlays.gameover === true, 'losing the last shield ends the run');
  assert(await page.locator('#gameover-overlay').isVisible(), 'game over overlay is actually rendered');
  assert((await page.locator('#final-score').textContent()) === '000040', 'game over card shows the final score');
  assert((await page.locator('#final-gates').textContent()) === '2', 'game over card shows gates passed');
  assert((await page.locator('#final-perfects').textContent()) === '1', 'game over card shows perfect count');
  assert(s.best === 40, 'best score is recorded');
  assert(await page.locator('#record-badge').isVisible(), 'new record badge is shown');
  assert(
    await page.evaluate(() => localStorage.getItem('orbit-arcade.hyper-gate.best') === '40'),
    'best score is persisted to localStorage'
  );
  assert(await page.evaluate(() => document.activeElement?.id === 'btn-retry'), 'focus moves to retry on game over');

  await page.click('#btn-retry');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.score === 0 && s.hearts === 3 && s.gatesPassed === 0 && s.overlays.gameover === false, 'retry starts a fresh run');
  assert(s.best === 40, 'best score survives a retry');

  /* ====================================================================== */
  console.log('\n[3/6] Streak, milestone, pause & mute');
  await call(page, 'setManual', true);
  await call(page, 'start');
  await call(page, 'clearGates');
  await call(page, 'setSpawning', false);
  for (let i = 0; i < 10; i++) {
    await call(page, 'setPlayerAngle', 0);
    await call(page, 'spawnGate', { z: -4, gapCenter: 0, gapArc: 1.4, omega: 0 });
    s = await call(page, 'advance', 0.4);
  }
  assert(s.gatesPassed === 10 && s.perfects === 10 && s.perfectStreak === 10, 'ten perfect gates in a row build a streak of ten');
  assert(s.score === 400, 'ten perfect gates (300) plus the +100 milestone total 400');
  assert(s.best === 400, 'live best score follows the run');
  assert(
    (await page.locator('#streak-pill').isVisible()) && (await page.locator('#streak-value').textContent()) === '×10',
    'streak pill shows the current perfect streak'
  );
  assert((await page.locator('#gate-count').textContent()) === '10', 'HUD gate counter updates');

  await page.keyboard.press('KeyP');
  await waitMode(page, 'paused');
  assert(await page.locator('#pause-overlay').isVisible(), 'pause overlay is rendered');
  const frozen = JSON.stringify((await getState(page)).gates);
  await page.waitForTimeout(320);
  assert(JSON.stringify((await getState(page)).gates) === frozen, 'paused game freezes gate motion');
  await page.click('#btn-resume');
  await waitMode(page, 'playing');
  assert((await getState(page)).overlays.pause === false, 'resume button continues the run');

  await page.keyboard.press('KeyP');
  await waitMode(page, 'paused');
  await page.click('#btn-restart-pause');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.score === 0 && s.hearts === 3 && s.gatesPassed === 0, 'restart from pause begins a fresh run');

  await page.click('#btn-sound');
  s = await getState(page);
  assert(s.muted === true, 'sound button mutes');
  assert((await page.locator('#btn-sound').getAttribute('aria-label')) === '开启声音', 'mute button updates its accessible label');
  assert((await page.evaluate(() => localStorage.getItem('orbit-arcade.muted'))) === '1', 'mute preference is persisted');
  await page.click('#btn-sound');
  assert((await getState(page)).muted === false, 'sound button unmutes');

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__GATE_DEBUG__, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  s = await getState(page);
  assert(s.mode === 'ready' && s.best === 400, 'best score survives a full page reload');
  assert((await page.locator('#menu-best').textContent()) === '000400', 'menu shows the persisted best score');
  assert(errors.length === 0, `no runtime errors in the rules tests (${errors.length})`);
  await context.close();

  /* ====================================================================== */
  console.log('\n[4/6] Real-time loop & keyboard rotation');
  const liveContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const live = await liveContext.newPage();
  const liveErrors = [];
  watch(live, liveErrors);
  await live.goto(gameUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await live.waitForFunction(() => !!window.__GATE_DEBUG__, null, { timeout: 10000 });
  await live.waitForTimeout(400);
  await live.click('#btn-start');
  await waitMode(live, 'playing');
  const zA = (await getState(live)).gates[0].z;
  await live.waitForTimeout(350);
  const zB = (await getState(live)).gates[0].z;
  assert(zB > zA, 'real-time loop moves gates toward the player');
  const angleA = (await getState(live)).playerAngle;
  await live.keyboard.down('KeyA');
  await live.waitForTimeout(320);
  await live.keyboard.up('KeyA');
  const angleB = (await getState(live)).playerAngle;
  assert(angleB !== angleA, 'holding A rotates the orb counter-clockwise');
  await live.waitForTimeout(400);
  const angleSettled = (await getState(live)).playerAngle;
  await live.waitForTimeout(300);
  const angleC = (await getState(live)).playerAngle;
  assert(Math.abs(angleC - angleSettled) < 0.03, 'releasing A stops the rotation');
  await live.keyboard.down('ArrowRight');
  await live.waitForTimeout(300);
  await live.keyboard.up('ArrowRight');
  const angleD = (await getState(live)).playerAngle;
  assert(angleD < angleC, 'holding the right arrow rotates clockwise');
  await live.keyboard.press('KeyP');
  await waitMode(live, 'paused');
  const frozenZ = (await getState(live)).gates[0].z;
  await live.waitForTimeout(300);
  assert((await getState(live)).gates[0].z === frozenZ, 'real-time pause freezes gate motion');
  await live.keyboard.press('KeyP');
  await waitMode(live, 'playing');
  await live.waitForTimeout(220);
  assert((await getState(live)).gates[0].z !== frozenZ, 'real-time resume continues the motion');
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
  await mobile.waitForFunction(() => !!window.__GATE_DEBUG__, null, { timeout: 10000 });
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
      const buttons = [...document.querySelectorAll('[data-touch-action]')];
      return (
        getComputedStyle(document.querySelector('.touch-controls')).display === 'flex' &&
        buttons.length === 2 &&
        buttons.every((b) => {
          const r = b.getBoundingClientRect();
          return r.width >= 60 && r.height >= 60 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        })
      );
    }),
    'two touch rotate buttons are visible inside the mobile viewport while playing'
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

  const leftBox = await mobile.locator('[data-touch-action="left"]').boundingBox();
  await mobile.mouse.move(leftBox.x + leftBox.width / 2, leftBox.y + leftBox.height / 2);
  await mobile.mouse.down();
  await mobile.waitForTimeout(300);
  const holdState = await getState(mobile);
  await mobile.mouse.up();
  assert(holdState.input.left === true, 'holding the left touch button sets the left input');
  await mobile.waitForTimeout(400);
  const angleSettledMobile = (await getState(mobile)).playerAngle;
  await mobile.waitForTimeout(300);
  assert(Math.abs((await getState(mobile)).playerAngle - angleSettledMobile) < 0.03, 'releasing the touch button stops the rotation');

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
  await call(mobile, 'clearGates');
  await call(mobile, 'setSpawning', false);
  await call(mobile, 'setPlayerAngle', 0);
  for (let i = 0; i < 3; i++) {
    await call(mobile, 'setInvuln', 0);
    await call(mobile, 'spawnGate', { z: -4, gapCenter: Math.PI, gapArc: 1.4, omega: 0 });
    await call(mobile, 'advance', 0.4);
  }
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
  assert((await getState(mobile)).hearts === 3, 'mobile retry starts a fresh run');
  assert(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'mobile layout has no horizontal overflow'
  );
  assert(mobileErrors.length === 0, `no runtime errors on mobile (${mobileErrors.length})`);
  await mobileContext.close();

  /* ====================================================================== */
  console.log('\n[6/6] Direct file:// loading');
  const fileContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const filePage = await fileContext.newPage();
  const fileErrors = [];
  watch(filePage, fileErrors);
  await filePage.goto(`${pathToFileURL(path.join(root, 'gate', 'index.html')).href}?debug=1`, {
    waitUntil: 'load',
    timeout: 30000,
  });
  await filePage.waitForFunction(() => !!window.__GATE_DEBUG__, null, { timeout: 10000 });
  await filePage.waitForTimeout(400);
  assert((await getState(filePage)).mode === 'ready', 'game boots from file:// with a live WebGL scene');
  await filePage.click('#btn-start');
  await waitMode(filePage, 'playing');
  await call(filePage, 'setManual', true);
  await call(filePage, 'clearGates');
  await call(filePage, 'setSpawning', false);
  await call(filePage, 'setPlayerAngle', 0);
  await call(filePage, 'spawnGate', { z: -4, gapCenter: 0, gapArc: 1.4, omega: 0 });
  s = await call(filePage, 'advance', 0.4);
  assert(s.gatesPassed === 1 && s.score === 30, 'file:// build plays a perfect gate');
  assert(await filePage.evaluate(() => document.fonts.check('700 24px Orbitron')), 'file:// build uses local fonts');
  assert(fileErrors.length === 0, `no runtime errors when loaded via file:// (${fileErrors.length})`);
  await fileContext.close();

  console.log(`\nAll checks passed — ${passed} assertions.`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
