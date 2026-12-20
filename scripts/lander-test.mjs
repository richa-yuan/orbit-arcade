/**
 * End-to-end smoke test for LUNA LANDER (ORBIT ARCADE cabinet 05).
 * Serves the static site from memory, drives the game in headless Chrome and
 * checks flight physics, touchdowns, crashes, sites, persistence, real-time
 * input, mobile layout, touch controls and direct file:// loading.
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
const gameUrl = `${base}/lander/index.html?debug=1`;

let passed = 0;
function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
  passed++;
  console.log(`  ✓ ${message}`);
}
const pad6 = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');
const getState = (page) => page.evaluate(() => window.__LANDER_DEBUG__.getState());
const call = (page, fn, ...args) =>
  page.evaluate(({ fn, args }) => window.__LANDER_DEBUG__[fn](...args), { fn, args });
const waitMode = (page, mode, timeout = 6000) =>
  page.waitForFunction((wanted) => window.__LANDER_DEBUG__?.getState().mode === wanted, mode, {
    timeout,
    polling: 40,
  });
const FOOT = 0.98;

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
  console.log('\n[1/6] Boot, menu & launch');
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  watch(page, errors);
  await page.goto(gameUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForFunction(() => !!window.__LANDER_DEBUG__, null, { timeout: 10000 });
  await page.waitForTimeout(600);

  assert((await page.title()).includes('LUNA LANDER'), 'document title is set');
  assert(await page.evaluate(() => document.fonts.check('700 24px Orbitron')), 'local Orbitron font loaded');
  assert(await page.evaluate(() => document.fonts.check('600 24px Manrope')), 'local Manrope font loaded');
  let s = await getState(page);
  assert(s.mode === 'ready' && s.overlays.menu === true && s.site === 1 && s.lives === 3, 'game boots on its start menu with three landers');
  assert(s.hasRenderer === true && s.overlays.webgl === false, 'WebGL scene initialised');
  assert(Math.abs(s.lander.y - s.startY) < 1e-6 && s.fuel === 100 && s.phase === 'flying', 'lander waits at the launch altitude with a full tank');
  assert(
    await page.evaluate(() => {
      const r = document.querySelector('.menu-card').getBoundingClientRect();
      const b = document.getElementById('btn-start').getBoundingClientRect();
      return r.top >= 0 && b.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth + 1;
    }),
    'desktop menu card and start button fit the viewport'
  );
  assert((await page.locator('.life-pip').count()) === 3, 'HUD shows three life pips');
  assert((await page.locator('#score-value').textContent()) === '000000', 'score display starts at 000000');

  await page.click('#btn-start');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.overlays.menu === false && s.score === 0 && s.lives === 3 && s.site === 1, 'start button launches a clean run');
  assert(s.audio.state === 'running' && s.audio.ambientOn === true, 'Web Audio starts the ambient pad on the user gesture');

  /* ====================================================================== */
  console.log('\n[2/6] Flight — gravity, thrust & rotation');
  await call(page, 'setManual', true);
  await call(page, 'start');
  let a = await getState(page);
  await call(page, 'advance', 0.5);
  let b = await getState(page);
  assert(b.lander.y < a.lander.y && b.lander.vy < 0, 'gravity pulls the lander down');
  const g = a.gravity;
  assert(Math.abs(b.lander.vy - -g * 0.5) < 0.05, 'free-fall speed matches gravity × time');

  await call(page, 'start');
  a = await getState(page);
  await call(page, 'setInput', { thrust: true });
  b = await call(page, 'advance', 0.5);
  assert(b.audio.thruster === true, 'thruster audio is active while thrusting');
  assert(b.fuel < a.fuel - 5, 'thrusting burns fuel');
  assert(b.lander.vy > 0, 'thrust overcomes gravity and lifts the lander');
  await call(page, 'setInput', { thrust: false });
  const c = await call(page, 'advance', 0.5);
  assert(c.audio.thruster === false && c.lander.vy < b.lander.vy, 'releasing thrust turns the engine off and gravity resumes');

  await call(page, 'start');
  await call(page, 'setInput', { left: true });
  s = await call(page, 'advance', 0.3);
  assert(s.lander.angle > 0.4, 'holding left rotates the lander counter-clockwise');
  await call(page, 'setInput', { left: false, right: true });
  s = await call(page, 'advance', 0.6);
  assert(s.lander.angle < 0, 'holding right rotates the lander clockwise');
  await call(page, 'setInput', { right: false });

  /* ====================================================================== */
  console.log('\n[3/6] Touchdowns, crashes & sites');
  await call(page, 'start');
  await call(page, 'resetBest');
  s = await getState(page);
  let pad = s.pad;
  await call(page, 'teleport', pad.x, pad.y + FOOT + 0.03, 0, -0.25, 0);
  s = await call(page, 'advance', 0.3);
  assert(s.phase === 'cleared' && s.landings === 1 && s.perfectLandings === 1, 'a slow, upright touchdown on the pad counts as a perfect landing');
  assert(s.score >= 200 && s.best === s.score, 'perfect landing awards fuel + 100 base + 100 perfect bonus and updates best');
  assert(Math.abs(s.lander.y - (pad.y + FOOT)) < 1e-6 && s.lander.vy === 0, 'lander settles on the pad surface');
  assert(await page.locator('#toast').evaluate((el) => el.classList.contains('show')), 'landing toast is visible');
  assert((await page.locator('#toast-title').textContent()).startsWith('完美着陆'), 'toast announces a perfect landing');
  const scoreAfterLanding = s.score;
  const siteOnePadWidth = pad.width;
  s = await call(page, 'advance', 2.0);
  assert(s.site === 2 && s.phase === 'flying' && s.lander.y > s.pad.y + 10, 'after a short pause the next site begins higher up');
  assert(s.pad.width < siteOnePadWidth, 'the next landing pad is narrower');
  assert(s.fuel === 100 && s.lives === 3 && s.score === scoreAfterLanding, 'fuel refills and the score carries over to the new site');

  // crash on the pad with too much downward speed
  pad = s.pad;
  await call(page, 'teleport', pad.x, pad.y + FOOT + 0.5, 0, -3.2, 0);
  s = await call(page, 'advance', 0.3);
  assert(s.phase === 'crashed' && s.lives === 2 && s.mode === 'playing', 'landing too fast crashes and costs one lander');
  assert(s.score === scoreAfterLanding, 'crash does not change the score');
  s = await call(page, 'advance', 1.7);
  assert(s.phase === 'flying' && s.lives === 2 && s.site === 2, 'after a crash the same site is retried with one fewer lander');
  assert(Math.abs(s.lander.x - s.startX) < 0.5 && s.lander.y > s.startY - 1.5 && s.fuel === 100, 'respawn returns the lander to the launch position with a full tank');

  // tilted landing on the pad
  pad = s.pad;
  await call(page, 'teleport', pad.x, pad.y + FOOT + 0.05, 0, -0.2, 0.6);
  s = await call(page, 'advance', 0.2);
  assert(s.phase === 'crashed' && s.lives === 1, 'a tilted touchdown crashes even on the pad');
  s = await call(page, 'advance', 1.7);

  // landing away from the pad
  pad = s.pad;
  const offX = pad.x0 - 5;
  const offGround = await call(page, 'groundY', offX);
  await call(page, 'teleport', offX, offGround + FOOT + 0.05, 0, -0.2, 0);
  s = await call(page, 'advance', 0.25);
  assert(s.mode === 'over' && s.overlays.gameover === true && s.lives === 0, 'landing away from the pad crashes the last lander and ends the run');
  assert(await page.locator('#gameover-overlay').isVisible(), 'game over overlay is actually rendered');
  assert((await page.locator('#final-score').textContent()) === pad6(scoreAfterLanding), 'game over card shows the final score');
  assert((await page.locator('#final-landings').textContent()) === '1', 'game over card shows successful landings');
  assert((await page.locator('#final-site').textContent()) === '2', 'game over card shows the furthest site');
  assert((await page.locator('#final-perfects').textContent()) === '1', 'game over card shows perfect landings');
  assert(await page.locator('#record-badge').isVisible(), 'new record badge is shown');
  assert(
    await page.evaluate(() => localStorage.getItem('orbit-arcade.luna-lander.best') === String(window.__LANDER_DEBUG__.getState().best)),
    'best score is persisted to localStorage'
  );
  assert(await page.evaluate(() => document.activeElement?.id === 'btn-retry'), 'focus moves to retry on game over');

  await page.click('#btn-retry');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.score === 0 && s.lives === 3 && s.site === 1 && s.overlays.gameover === false, 'retry starts a fresh run from site one');
  assert(s.best === scoreAfterLanding, 'best score survives a retry');

  /* ====================================================================== */
  console.log('\n[4/6] Fuel, pause, mute & persistence');
  await call(page, 'setManual', true);
  await call(page, 'start');
  await call(page, 'setFuel', 0.6);
  await call(page, 'setInput', { thrust: true });
  s = await call(page, 'advance', 0.4);
  assert(s.fuel === 0 && s.audio.thruster === false, 'fuel runs out and the thruster cuts off');
  assert(s.lander.vy < 0, 'an empty tank cannot fight gravity');
  await call(page, 'setInput', { thrust: false });

  await page.keyboard.press('KeyP');
  await waitMode(page, 'paused');
  assert(await page.locator('#pause-overlay').isVisible(), 'pause overlay is rendered');
  const frozen = JSON.stringify((await getState(page)).lander);
  await page.waitForTimeout(320);
  assert(JSON.stringify((await getState(page)).lander) === frozen, 'paused game freezes the lander');
  await page.click('#btn-resume');
  await waitMode(page, 'playing');
  assert((await getState(page)).overlays.pause === false, 'resume button continues the run');

  await page.keyboard.press('KeyP');
  await waitMode(page, 'paused');
  await page.click('#btn-restart-pause');
  await waitMode(page, 'playing');
  s = await getState(page);
  assert(s.score === 0 && s.lives === 3 && s.site === 1 && s.fuel === 100, 'restart from pause begins a fresh run');

  await page.click('#btn-sound');
  s = await getState(page);
  assert(s.muted === true, 'sound button mutes');
  assert((await page.locator('#btn-sound').getAttribute('aria-label')) === '开启声音', 'mute button updates its accessible label');
  assert((await page.evaluate(() => localStorage.getItem('orbit-arcade.muted'))) === '1', 'mute preference is persisted');
  await page.click('#btn-sound');
  assert((await getState(page)).muted === false, 'sound button unmutes');

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__LANDER_DEBUG__, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  s = await getState(page);
  assert(s.mode === 'ready' && s.best === scoreAfterLanding, 'best score survives a full page reload');
  assert((await page.locator('#menu-best').textContent()) === pad6(scoreAfterLanding), 'menu shows the persisted best score');
  assert(errors.length === 0, `no runtime errors in the rules tests (${errors.length})`);
  await context.close();

  /* ====================================================================== */
  console.log('\n[5/6] Real-time loop & keyboard controls');
  const liveContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const live = await liveContext.newPage();
  const liveErrors = [];
  watch(live, liveErrors);
  await live.goto(gameUrl, { waitUntil: 'networkidle', timeout: 30000 });
  await live.waitForFunction(() => !!window.__LANDER_DEBUG__, null, { timeout: 10000 });
  await live.waitForTimeout(400);
  await live.click('#btn-start');
  await waitMode(live, 'playing');
  const yA = (await getState(live)).lander.y;
  await live.waitForTimeout(400);
  const falling = await getState(live);
  assert(falling.lander.y < yA && falling.lander.vy < 0, 'real-time loop applies gravity');
  await live.keyboard.down('Space');
  await live.waitForTimeout(320);
  await live.keyboard.up('Space');
  const thrusted = await getState(live);
  assert(thrusted.fuel < falling.fuel - 2, 'holding Space burns fuel in real time');
  assert(thrusted.lander.vy > falling.lander.vy, 'holding Space thrusts upward in real time');
  await live.keyboard.down('KeyA');
  await live.waitForTimeout(280);
  await live.keyboard.up('KeyA');
  const turned = await getState(live);
  assert(turned.lander.angle > 0.25, 'holding A rotates the lander in real time');
  await live.keyboard.press('KeyP');
  await waitMode(live, 'paused');
  const frozenLander = JSON.stringify((await getState(live)).lander);
  await live.waitForTimeout(300);
  assert(JSON.stringify((await getState(live)).lander) === frozenLander, 'real-time pause freezes flight');
  await live.keyboard.press('KeyP');
  await waitMode(live, 'playing');
  await live.waitForTimeout(220);
  assert(JSON.stringify((await getState(live)).lander) !== frozenLander, 'real-time resume continues the flight');
  assert(liveErrors.length === 0, `no runtime errors in real-time mode (${liveErrors.length})`);
  await liveContext.close();

  /* ====================================================================== */
  console.log('\n[6/6] Mobile layout, touch controls & file:// loading');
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
  await mobile.waitForFunction(() => !!window.__LANDER_DEBUG__, null, { timeout: 10000 });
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
        buttons.length === 3 &&
        buttons.every((b) => {
          const r = b.getBoundingClientRect();
          return r.width >= 60 && r.height >= 60 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
        })
      );
    }),
    'three touch buttons (left, thrust, right) are visible inside the mobile viewport'
  );
  assert(
    await mobile.evaluate(() => {
      const ids = ['btn-exit', 'btn-sound', 'btn-pause', 'score-value', 'alt-value', 'fuel-value'];
      return ids.every((id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
      });
    }),
    'mobile HUD controls and telemetry stay inside the viewport'
  );

  const thrustBox = await mobile.locator('[data-touch-action="thrust"]').boundingBox();
  await mobile.mouse.move(thrustBox.x + thrustBox.width / 2, thrustBox.y + thrustBox.height / 2);
  await mobile.mouse.down();
  await mobile.waitForTimeout(320);
  const heldThrust = await getState(mobile);
  await mobile.mouse.up();
  assert(heldThrust.input.thrust === true && heldThrust.fuel < 96, 'holding the thrust button burns fuel');
  assert(heldThrust.audio.thruster === true, 'holding the thrust button starts the thruster rumble');
  await mobile.waitForTimeout(150);
  assert((await getState(mobile)).audio.thruster === false, 'releasing the thrust button stops the thruster');

  const leftBox = await mobile.locator('[data-touch-action="left"]').boundingBox();
  await mobile.mouse.move(leftBox.x + leftBox.width / 2, leftBox.y + leftBox.height / 2);
  await mobile.mouse.down();
  await mobile.waitForTimeout(260);
  await mobile.mouse.up();
  assert((await getState(mobile)).lander.angle > 0.15, 'holding the left touch button rotates the lander');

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
  await call(mobile, 'setLives', 1);
  s = await getState(mobile);
  await call(mobile, 'teleport', s.pad.x0 - 5, (await call(mobile, 'groundY', s.pad.x0 - 5)) + FOOT + 0.05, 0, -0.2, 0);
  await call(mobile, 'advance', 0.25);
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
  assert((await getState(mobile)).lives === 3, 'mobile retry starts a fresh run');
  assert(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'mobile layout has no horizontal overflow'
  );
  assert(mobileErrors.length === 0, `no runtime errors on mobile (${mobileErrors.length})`);
  await mobileContext.close();

  const fileContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const filePage = await fileContext.newPage();
  const fileErrors = [];
  watch(filePage, fileErrors);
  await filePage.goto(`${pathToFileURL(path.join(root, 'lander', 'index.html')).href}?debug=1`, {
    waitUntil: 'load',
    timeout: 30000,
  });
  await filePage.waitForFunction(() => !!window.__LANDER_DEBUG__, null, { timeout: 10000 });
  await filePage.waitForTimeout(400);
  assert((await getState(filePage)).mode === 'ready', 'game boots from file:// with a live WebGL scene');
  await filePage.click('#btn-start');
  await waitMode(filePage, 'playing');
  await call(filePage, 'setManual', true);
  s = await getState(filePage);
  await call(filePage, 'teleport', s.pad.x, s.pad.y + FOOT + 0.03, 0, -0.25, 0);
  s = await call(filePage, 'advance', 0.3);
  assert(s.phase === 'cleared' && s.landings === 1, 'file:// build completes a perfect landing');
  assert(await filePage.evaluate(() => document.fonts.check('700 24px Orbitron')), 'file:// build uses local fonts');
  assert(fileErrors.length === 0, `no runtime errors when loaded via file:// (${fileErrors.length})`);
  await fileContext.close();

  console.log(`\nAll checks passed — ${passed} assertions.`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
