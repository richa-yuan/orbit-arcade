/**
 * End-to-end smoke test for NEON PINBALL (ORBIT ARCADE cabinet 02).
 * Serves the built game from memory, drives it in headless Chrome and checks
 * the physics, scoring, ball flow, pause, game over, responsive layout and
 * direct file:// loading.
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
const executablePath = chromeCandidates.find((p) => existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Chromium executable found. Set CHROME_PATH and retry.');
  process.exit(1);
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = path.resolve(root, rel);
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
  } catch (err) {
    res.writeHead(500);
    res.end('server error');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

let passed = 0;
function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
  passed++;
  console.log(`  ✓ ${message}`);
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--ignore-gpu-blocklist', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required'],
});

try {
  // -------------------------------------------------------------------------
  // Desktop gameplay
  // -------------------------------------------------------------------------
  console.log('\n[1/5] Desktop boot & launch');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') pageErrors.push(msg.text());
  });

  await page.goto(`${base}/pinball/index.html?debug=1`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForFunction(() => !!window.__NEON_DEBUG__, null, { timeout: 10000 });
  await page.waitForTimeout(500);

  const state = () => page.evaluate(() => window.__NEON_DEBUG__.getState());
  const dbg = (fn, ...args) =>
    page.evaluate(({ fn, args }) => window.__NEON_DEBUG__[fn](...args), { fn, args });
  const waitFor = (fn, timeout = 8000) => page.waitForFunction(fn, null, { timeout, polling: 40 });

  assert(await page.locator('#menu-overlay').evaluate((el) => !el.classList.contains('hidden')), 'menu overlay is visible at boot');
  assert((await page.title()).includes('NEON PINBALL'), 'document title is set');
  assert(await page.evaluate(() => document.fonts.check('800 32px Orbitron')), 'local Orbitron webfont loaded');

  await page.click('#btn-start');
  await waitFor(() => window.__NEON_DEBUG__.getState().state === 'playing');
  let s = await state();
  assert(s.ready && !s.inPlay && s.ballsLeft === 3, 'new game starts with ball ready at the plunger');

  await page.keyboard.down('Space');
  await page.waitForTimeout(450);
  s = await state();
  assert(s.charging && s.charge > 0.3, 'holding Space charges the plunger');
  await page.keyboard.up('Space');
  await waitFor(() => window.__NEON_DEBUG__.getState().stats.launches === 1);
  await waitFor(() => window.__NEON_DEBUG__.getState().orbitLit.every(Boolean), 8000);
  s = await state();
  assert(s.score >= 1000, 'launch travels through the top orbit and scores 1,000');
  assert(s.ballSave > 0, 'ball save shield starts on launch');

  await page.keyboard.press('KeyP');
  await waitFor(() => window.__NEON_DEBUG__.getState().state === 'paused');
  const frozenA = JSON.stringify((await state()).ball);
  await page.waitForTimeout(300);
  const frozenB = JSON.stringify((await state()).ball);
  assert(frozenA === frozenB, 'pause freezes the ball');
  assert(await page.locator('#pause-overlay').evaluate((el) => !el.classList.contains('hidden')), 'pause overlay is shown');
  await page.keyboard.press('KeyP');
  await waitFor(() => window.__NEON_DEBUG__.getState().state === 'playing');
  assert(true, 'resume returns to play');

  // -------------------------------------------------------------------------
  console.log('\n[2/5] Table toys, nudge & kickback');
  await dbg('start');
  await page.waitForTimeout(150);

  await dbg('setBall', -1.8, -6.95, 0, 6);
  await waitFor(() => window.__NEON_DEBUG__.getState().stats.bumpers >= 1);
  s = await state();
  assert(s.stats.bumpers >= 1 && s.score >= 100, 'pop bumper collision kicks the ball and scores');

  await dbg('setBall', -1.85, 5.05, -7, 0);
  await waitFor(() => window.__NEON_DEBUG__.getState().stats.slings >= 1);
  assert((await state()).score >= 180, 'slingshot collision kicks the ball and scores');

  await dbg('start');
  await page.waitForTimeout(150);
  await dbg('setBall', -0.5, 1.15, 0, 6);
  await waitFor(() => window.__NEON_DEBUG__.getState().score >= 200, 4000);
  assert((await state()).score === 200, 'warp spinner scores 200 on crossing');

  await dbg('start');
  await page.waitForTimeout(150);
  await dbg('launch', 1);
  await waitFor(() => window.__NEON_DEBUG__.getState().inPlay);
  await dbg('nudge');
  s = await state();
  assert(s.nudges === 2, 'nudge consumes one of three nudges');

  await dbg('start');
  await page.waitForTimeout(150);
  await dbg('setBall', -4.27, 8.0, 0, 6);
  await waitFor(() => window.__NEON_DEBUG__.getState().kickback === false, 4000);
  s = await state();
  assert(s.score >= 300 && s.ball.vz < 0, 'left outlane kickback fires at the pad and sends the ball upward');

  // -------------------------------------------------------------------------
  console.log('\n[3/5] Drop targets, NEON lanes & flippers');
  await dbg('start');
  await page.waitForTimeout(150);
  const targetXs = [-2.65, -1.25, 0.15, 1.55];
  for (let i = 0; i < 4; i++) {
    await dbg('setBall', targetXs[i], -1.68, 0, 7);
    await waitFor(new Function(`return window.__NEON_DEBUG__.getState().targets[${i}].dropped`), 5000);
  }
  s = await state();
  assert(s.targetsCleared === 4 && s.multiplier === 2, 'clearing all four drop targets raises the multiplier to ×2');
  assert(s.score >= 7000, 'target bank awards 500 × 4 plus the 5,000 all-clear bonus');
  // Park the ball at the plunger so it cannot re-hit the raising targets.
  await dbg('setBall', 4.125, 9.25, 0, 0);
  await waitFor(() => window.__NEON_DEBUG__.getState().ready, 3000);
  await waitFor(() => window.__NEON_DEBUG__.getState().targets.every((t) => t.state === 'up'), 9000);
  assert((await state()).targetsCleared === 0, 'drop targets reset after their timer');

  for (let i = 0; i < 4; i++) {
    await dbg('setBall', targetXs[i], -3.07, 0, 2.2);
    await waitFor(new Function(`return window.__NEON_DEBUG__.getState().lanes[${i}]`), 5000);
  }
  s = await state();
  assert(s.multiplier === 3, 'lighting all four NEON lanes raises the multiplier');
  await waitFor(() => window.__NEON_DEBUG__.getState().lanes.every((v) => !v), 6000);
  assert(true, 'NEON lanes reset after completion');

  await dbg('setBall', -1.7, 6.35, 0, 2);
  await dbg('setFlipper', 'left', true);
  await waitFor(() => window.__NEON_DEBUG__.getState().ball.vz < -6, 3000);
  s = await state();
  await dbg('setFlipper', 'left', false);
  assert(s.ball.vz < -6, 'left flipper launches a ball upward');
  await dbg('setBall', 0.62, 6.35, 0, 2);
  await dbg('setFlipper', 'right', true);
  await waitFor(() => window.__NEON_DEBUG__.getState().ball.vz < -6, 3000);
  await dbg('setFlipper', 'right', false);
  assert(true, 'right flipper launches a ball upward');

  // -------------------------------------------------------------------------
  console.log('\n[4/5] Ball save, drain, game over & restart');
  await dbg('start');
  await dbg('resetHighScore');
  await page.waitForTimeout(150);
  await dbg('target', 0);
  await waitFor(() => window.__NEON_DEBUG__.getState().targetsCleared >= 1);
  assert((await state()).score >= 500, 'target hit adds score before the ball-loss sequence');
  await dbg('setBall', -0.55, 8.5, 0, 6);
  await dbg('setBallSave', 6);
  await waitFor(() => window.__NEON_DEBUG__.getState().inPlay);
  await dbg('drain');
  await waitFor(() => window.__NEON_DEBUG__.getState().ready, 3000);
  s = await state();
  assert(s.ballsLeft === 3 && s.ballNumber === 1 && s.ballSave === 0, 'ball save returns the same ball to the plunger');

  for (let ball = 0; ball < 3; ball++) {
    await dbg('launch', 0.5);
    await waitFor(() => window.__NEON_DEBUG__.getState().inPlay);
    await dbg('setBallSave', 0);
    await dbg('drain');
    if (ball < 2) {
      await waitFor(() => {
        const t = window.__NEON_DEBUG__.getState();
        return t.ready && t.pendingServe === 0 && t.ballNumber === 4 - t.ballsLeft;
      }, 5000);
      s = await state();
      assert(s.ballsLeft === 2 - ball && s.ballNumber === ball + 2, `ball ${ball + 2} is served after a drain`);
    } else {
      await waitFor(() => window.__NEON_DEBUG__.getState().state === 'gameover', 5000);
    }
  }
  assert(await page.locator('#gameover-overlay').evaluate((el) => !el.classList.contains('hidden')), 'game over overlay is shown after the third ball');
  const finalText = await page.locator('#final-score').textContent();
  assert(finalText.includes('500'), 'final score is displayed on the game over card');
  assert(await page.locator('#record-badge').evaluate((el) => el.classList.contains('show')), 'new high score badge is shown');
  await page.click('#btn-again');
  await waitFor(() => window.__NEON_DEBUG__.getState().state === 'playing');
  s = await state();
  assert(s.ballsLeft === 3 && s.score === 0 && s.ready, 'play again starts a clean three-ball game');

  // Sound toggle.
  const beforeMute = await page.locator('#btn-sound').evaluate((el) => el.classList.contains('muted'));
  await page.click('#btn-sound');
  const afterMute = await page.locator('#btn-sound').evaluate((el) => el.classList.contains('muted'));
  assert(beforeMute !== afterMute, 'sound button toggles mute state');
  await page.click('#btn-sound');

  // High score survives a reload (localStorage).
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => !!window.__NEON_DEBUG__, null, { timeout: 10000 });
  await page.waitForTimeout(300);
  const storedBest = (await page.locator('#menu-best').textContent()).replace(/,/g, '');
  assert(Number(storedBest) >= 500, 'high score persists in localStorage after reload');
  assert(pageErrors.length === 0, `no runtime errors on desktop (${pageErrors.length})`);
  await page.close();

  // -------------------------------------------------------------------------
  console.log('\n[5/5] Mobile touch layout & direct file loading');
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
  });
  const mp = await mobile.newPage();
  const mobileErrors = [];
  mp.on('pageerror', (err) => mobileErrors.push(err.message));
  await mp.goto(`${base}/pinball/index.html?debug=1`, { waitUntil: 'networkidle', timeout: 30000 });
  await mp.waitForFunction(() => !!window.__NEON_DEBUG__, null, { timeout: 10000 });
  await mp.waitForTimeout(400);
  const menuMetrics = await mp.evaluate(() => {
    const c = document.querySelector('.menu-card').getBoundingClientRect();
    const b = document.querySelector('#btn-start').getBoundingClientRect();
    return { c: [c.x, c.y, c.width, c.height], b: [b.x, b.y, b.width, b.height], w: innerWidth, h: innerHeight };
  });
  assert(menuMetrics.c[0] >= 0 && menuMetrics.c[1] >= 0 && menuMetrics.c[0] + menuMetrics.c[2] <= menuMetrics.w + 1 && menuMetrics.c[1] + menuMetrics.c[3] <= menuMetrics.h + 1, 'mobile menu card fits the viewport');
  assert(menuMetrics.b[1] + menuMetrics.b[3] <= menuMetrics.h, 'mobile start button is fully on screen');

  await mp.locator('#btn-start').tap();
  await mp.waitForFunction(() => window.__NEON_DEBUG__.getState().state === 'playing', null, { timeout: 4000 });
  await mp.waitForTimeout(250);

  const mobileLayout = await mp.evaluate(() => {
    const sels = ['.brand', '.score-panel', '.top-actions', '.missions', '.charge-panel', '#touch-left', '#touch-right', '#touch-launch'];
    const out = {};
    for (const sel of sels) {
      const el = document.querySelector(sel);
      const r = el.getBoundingClientRect();
      out[sel] = [r.x, r.y, r.width, r.height];
    }
    const scoreEl = document.querySelector('#score-value');
    const bad = Object.entries(out).filter(([, [x, y, w, h]]) => x < -1 || y < -1 || x + w > innerWidth + 1 || y + h > innerHeight + 1);
    return {
      out,
      bad,
      touchDisplay: getComputedStyle(document.querySelector('.touch-controls')).display,
      desktopHints: getComputedStyle(document.querySelector('.desktop-hints')).display,
      scoreOverflow: scoreEl.scrollWidth > scoreEl.clientWidth + 1,
      docOverflow: document.documentElement.scrollWidth > innerWidth + 1,
    };
  });
  assert(mobileLayout.touchDisplay === 'flex', 'touch controls are visible on mobile');
  assert(mobileLayout.desktopHints === 'none', 'desktop key hints are hidden on mobile');
  assert(mobileLayout.bad.length === 0, 'all primary mobile HUD controls stay inside the viewport');
  assert(!mobileLayout.scoreOverflow && !mobileLayout.docOverflow, 'mobile score and document do not overflow horizontally');

  const launchBox = await mp.locator('#touch-launch').boundingBox();
  await mp.mouse.move(launchBox.x + launchBox.width / 2, launchBox.y + launchBox.height / 2);
  await mp.mouse.down();
  await mp.waitForTimeout(600);
  let ms = await mp.evaluate(() => window.__NEON_DEBUG__.getState());
  assert(ms.charging && ms.charge > 0.3, 'holding the touch launch button charges the plunger');
  await mp.mouse.up();
  await mp.waitForFunction(() => window.__NEON_DEBUG__.getState().stats.launches === 1, null, { timeout: 3000 });
  assert(true, 'releasing the touch launch button launches the ball');

  const leftBox = await mp.locator('#touch-left').boundingBox();
  await mp.mouse.move(leftBox.x + leftBox.width / 2, leftBox.y + leftBox.height / 2);
  await mp.mouse.down();
  await mp.waitForTimeout(120);
  ms = await mp.evaluate(() => window.__NEON_DEBUG__.getState());
  assert(ms.flippers[0].pressed && ms.flippers[0].angle < 0, 'holding the left touch pad flips the left flipper');
  await mp.mouse.up();
  await mp.waitForTimeout(120);
  ms = await mp.evaluate(() => window.__NEON_DEBUG__.getState());
  assert(!ms.flippers[0].pressed, 'releasing the left touch pad returns the flipper');

  // A tiny 320px screen must also keep the padded score inside its panel.
  const tiny = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const tp = await tiny.newPage();
  await tp.goto(`${base}/pinball/index.html?debug=1`, { waitUntil: 'networkidle', timeout: 30000 });
  await tp.waitForTimeout(500);
  await tp.locator('#btn-start').tap();
  await tp.waitForTimeout(250);
  const tinyScore = await tp.evaluate(() => {
    const e = document.querySelector('#score-value');
    return { sw: e.scrollWidth, cw: e.clientWidth };
  });
  assert(tinyScore.sw <= tinyScore.cw + 1, '320px viewport keeps the full score visible');
  await tiny.close();
  assert(mobileErrors.length === 0, 'no runtime errors on mobile');
  await mobile.close();

  // Direct file:// double-click check.
  const filePage = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const fileErrors = [];
  filePage.on('pageerror', (err) => fileErrors.push(err.message));
  filePage.on('console', (msg) => {
    if (msg.type() === 'error') fileErrors.push(msg.text());
  });
  await filePage.goto(`${pathToFileURL(path.join(root, 'pinball', 'index.html')).href}?debug=1`, { waitUntil: 'load', timeout: 30000 });
  await filePage.waitForFunction(() => !!window.__NEON_DEBUG__, null, { timeout: 10000 });
  await filePage.waitForTimeout(500);
  await filePage.click('#btn-start');
  await filePage.waitForFunction(() => window.__NEON_DEBUG__.getState().state === 'playing', null, { timeout: 4000 });
  await filePage.evaluate(() => window.__NEON_DEBUG__.launch(1));
  await filePage.waitForFunction(() => window.__NEON_DEBUG__.getState().orbitLit.every(Boolean), null, { timeout: 8000 });
  assert(await filePage.evaluate(() => document.fonts.check('800 32px Orbitron')), 'direct file:// load works with local fonts');
  assert(fileErrors.length === 0, 'no runtime errors when opened directly from disk');
  await filePage.close();

  console.log(`\nAll checks passed — ${passed} assertions.`);
} finally {
  await browser.close();
  server.close();
}
