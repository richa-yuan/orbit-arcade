/**
 * End-to-end smoke test for ORBIT ARCADE.
 * Serves the static build from memory, drives it in headless Chrome and checks:
 * hub + five live cabinets, routing, all game rules, persistence, real-time
 * input, touch controls, responsive layout and file:// loading.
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
  '.jpg': 'image/jpeg',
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

let passed = 0;
function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT FAILED: ${message}`);
  passed++;
  console.log(`  ✓ ${message}`);
}

const getState = (page) => page.evaluate(() => window.__ORBIT_DEBUG__.getState());
const call = (page, fn, ...args) =>
  page.evaluate(({ fn, args }) => window.__ORBIT_DEBUG__[fn](...args), { fn, args });
const waitState = (page, state, timeout = 8000) =>
  page.waitForFunction(
    (wanted) => window.__ORBIT_DEBUG__?.getState().state === wanted,
    state,
    { timeout, polling: 40 }
  );
const pad6 = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');

async function waitForGameFrame(page, dir, debugName) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const frame = page.frames().find((item) => item.url().includes(`/${dir}/index.html`));
    if (frame) {
      try {
        await frame.waitForFunction((name) => !!window[name], debugName, { timeout: 1500 });
        return frame;
      } catch {
        /* iframe still booting — keep polling */
      }
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`${dir} iframe did not finish booting.`);
}

function watch(page, errors, external, allowedBase = base) {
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
  page.on('request', (request) => {
    const url = request.url();
    if (/^https?:\/\//.test(url) && !url.startsWith(allowedBase)) external.push(url);
  });
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: [
    '--ignore-gpu-blocklist',
    '--hide-scrollbars',
    '--autoplay-policy=no-user-gesture-required',
  ],
});

try {
  /* ====================================================================== */
  console.log('\n[1/6] Hub, five live cabinets, routing & embedded games');
  const hubContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const hub = await hubContext.newPage();
  const hubErrors = [];
  const hubExternal = [];
  watch(hub, hubErrors, hubExternal);
  await hub.goto(`${base}/?debug=1`, { waitUntil: 'networkidle', timeout: 30000 });
  await hub.waitForFunction(() => !!window.__ORBIT_DEBUG__, null, { timeout: 10000 });
  await hub.waitForTimeout(600);

  assert((await hub.title()).includes('ORBIT ARCADE'), 'document title is set');
  assert(await hub.evaluate(() => document.fonts.check('700 24px Orbitron')), 'local Orbitron font loaded');
  assert(await hub.evaluate(() => document.fonts.check('600 24px Fraunces')), 'local Fraunces font loaded');
  assert(await hub.evaluate(() => document.fonts.check('600 24px Manrope')), 'local Manrope font loaded');
  assert(await hub.locator('#hub-view').isVisible(), 'hub view is visible at boot');
  assert(await hub.locator('#game-view').isHidden(), 'game view is hidden at boot');
  assert((await hub.locator('.game-card').count()) === 5, 'hub renders exactly five game cards');
  assert((await hub.locator('.live-card').count()) === 5, 'five live playable game cards');
  assert((await hub.locator('.placeholder-card').count()) === 0, 'no pixel placeholder cards remain');
  assert(
    await hub.evaluate(() => {
      const rect = document.getElementById('orbit-canvas').getBoundingClientRect();
      return rect.width > 200 && rect.height > 200 && !document.getElementById('hero-visual').classList.contains('no-webgl');
    }),
    'hero Three.js canvas rendered in WebGL'
  );
  assert(
    await hub.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    'hub has no horizontal overflow at 1440px'
  );
  await hub.evaluate(() => document.getElementById('games').scrollIntoView({ block: 'start' }));
  await hub.waitForFunction(
    () => [...document.querySelectorAll('.live-cover')].every((cover) => cover.complete && cover.naturalWidth > 0),
    null,
    { timeout: 8000 }
  );
  assert(
    await hub.evaluate(() => {
      const covers = [...document.querySelectorAll('.live-cover')];
      return covers.length === 5 && covers.every((cover) => cover.complete && cover.naturalWidth > 0);
    }),
    'all five live game cover images loaded'
  );
  assert(hubExternal.length === 0, 'no external network requests on the hub');
  assert(
    (await hub.locator('.hero-stats dt').allTextContents()).slice(0, 2).join('/') === '05/00',
    'hero stats show five live cabinets and zero placeholders'
  );
  assert(
    (await hub.locator('.live-card').first().getAttribute('aria-labelledby')) === 'live-lander-title' &&
      (await hub.locator('.live-card').first().evaluate((card) => card.classList.contains('live-featured'))),
    'LUNA LANDER is the first and featured cabinet on the homepage'
  );
  assert((await hub.locator('#hero-play').textContent()).includes('月面着陆'), 'hero play button points at LUNA LANDER');

  await hub.click('#hero-play');
  await hub.waitForFunction(() => location.hash === '#/play/luna-lander', null, { timeout: 4000 });
  const heroLanderFrame = await waitForGameFrame(hub, 'lander', '__LANDER_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(
    (await heroLanderFrame.evaluate(() => window.__LANDER_DEBUG__.getState().mode)) === 'ready',
    'hero play button opens LUNA LANDER inside the iframe'
  );
  await hub.goBack();
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 4000 });
  assert((await getState(hub)).active === false, 'browser back from the featured lander returns to the hub');
  assert((await hub.evaluate(() => document.getElementById('lander-frame'))) === null, 'lander iframe is removed after browser back');

  // ---- Cabinet 02: NEON PINBALL embedded via iframe ----
  await hub.click('#pinball-play');
  await hub.waitForFunction(() => location.hash === '#/play/neon-pinball', null, { timeout: 4000 });
  let pinballFrame = await waitForGameFrame(hub, 'pinball', '__NEON_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(await hub.locator('#hub-view').isHidden(), 'hub hides when NEON PINBALL opens');
  assert(await hub.locator('#embed-view').isVisible(), 'NEON PINBALL iframe view is visible');
  assert((await hub.evaluate(() => document.activeElement?.id)) === 'pinball-frame', 'iframe receives keyboard focus after loading');
  assert((await pinballFrame.evaluate(() => window.__NEON_DEBUG__.getState().state)) === 'menu', 'NEON PINBALL boots to its own menu inside the iframe');

  await hub.keyboard.press('Enter');
  await pinballFrame.waitForFunction(() => window.__NEON_DEBUG__.getState().state === 'playing', null, { timeout: 5000 });
  await hub.keyboard.down('Space');
  await hub.waitForTimeout(420);
  await hub.keyboard.up('Space');
  await pinballFrame.waitForFunction(() => window.__NEON_DEBUG__.getState().stats.launches === 1, null, { timeout: 4000 });
  await pinballFrame.waitForFunction(() => window.__NEON_DEBUG__.getState().orbitLit.every(Boolean), null, { timeout: 8000 });
  const pinballState = await pinballFrame.evaluate(() => {
    const s = window.__NEON_DEBUG__.getState();
    return { score: s.score, launches: s.stats.launches, inPlay: s.inPlay };
  });
  assert(pinballState.launches === 1 && pinballState.inPlay && pinballState.score >= 1000, 'keyboard launch inside the iframe charges, fires and scores the orbit');

  await pinballFrame.click('#btn-exit');
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 5000 });
  assert((await hub.evaluate(() => location.hash)) !== '#/play/neon-pinball', 'pinball exit button posts back to the hub route');
  assert(await hub.locator('#embed-view').isHidden(), 'pinball view is hidden after exit');
  assert((await hub.evaluate(() => document.getElementById('pinball-frame'))) === null, 'pinball iframe is removed from the DOM after exit');
  assert((await getState(hub)).active === false, 'Orbit controller stays inactive while pinball is open');

  await hub.click('#pinball-play');
  pinballFrame = await waitForGameFrame(hub, 'pinball', '__NEON_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  await hub.goBack();
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 4000 });
  assert(await hub.locator('#embed-view').isHidden(), 'browser back from NEON PINBALL returns to the hub');

  await hub.goto(`${base}/?debug=1#/play/neon-pinball`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  pinballFrame = await waitForGameFrame(hub, 'pinball', '__NEON_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(await hub.locator('#hub-view').isHidden(), 'deep link opens NEON PINBALL directly');
  assert(await hub.locator('#embed-view').isVisible(), 'deep-linked pinball view is visible');
  await pinballFrame.click('#btn-exit-menu');
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 5000 });
  assert((await hub.evaluate(() => location.hash)) === '#games', 'deep-linked pinball exits to the games section');
  assert(await hub.locator('#embed-view').isHidden(), 'deep-linked pinball view unloads on exit');

  // ---- Cabinet 03: SKY STACK embedded via iframe ----
  await hub.click('#stack-play');
  await hub.waitForFunction(() => location.hash === '#/play/sky-stack', null, { timeout: 4000 });
  let stackFrame = await waitForGameFrame(hub, 'stack', '__STACK_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(await hub.locator('#embed-view').isVisible(), 'SKY STACK iframe view is visible');
  assert((await hub.locator('#embed-loading-title').textContent()) === '正在搭起第一块方块', 'loading overlay copy switches to the stack cabinet');
  assert((await stackFrame.evaluate(() => window.__STACK_DEBUG__.getState().mode)) === 'ready', 'SKY STACK boots to its own menu inside the iframe');
  await hub.keyboard.press('Enter');
  await stackFrame.waitForFunction(() => window.__STACK_DEBUG__.getState().mode === 'playing', null, { timeout: 5000 });
  await hub.waitForTimeout(450);
  await hub.keyboard.press('Space');
  await stackFrame.waitForFunction(() => window.__STACK_DEBUG__.getState().layers === 1, null, { timeout: 4000 });
  assert(true, 'Space drops the first slab inside the SKY STACK iframe');
  await stackFrame.click('#btn-exit');
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 5000 });
  assert((await hub.evaluate(() => location.hash)) !== '#/play/sky-stack', 'stack exit button posts back to the hub route');
  assert(await hub.locator('#embed-view').isHidden(), 'stack view is hidden after exit');
  assert((await hub.evaluate(() => document.getElementById('stack-frame'))) === null, 'stack iframe is removed from the DOM after exit');

  await hub.goto(`${base}/?debug=1#/play/sky-stack`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  stackFrame = await waitForGameFrame(hub, 'stack', '__STACK_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(await hub.locator('#hub-view').isHidden(), 'deep link opens SKY STACK directly');
  await stackFrame.click('#btn-exit-menu');
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 5000 });
  assert((await hub.evaluate(() => location.hash)) === '#games', 'deep-linked stack exits to the games section');
  assert(await hub.locator('#embed-view').isHidden(), 'deep-linked stack view unloads on exit');

  // ---- Cabinet 04: HYPER GATE embedded via iframe ----
  await hub.click('#gate-play');
  await hub.waitForFunction(() => location.hash === '#/play/hyper-gate', null, { timeout: 4000 });
  let gateFrame = await waitForGameFrame(hub, 'gate', '__GATE_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(await hub.locator('#embed-view').isVisible(), 'HYPER GATE iframe view is visible');
  assert((await hub.locator('#embed-loading-title').textContent()) === '正在校准星门', 'loading overlay copy switches to the gate cabinet');
  assert((await gateFrame.evaluate(() => window.__GATE_DEBUG__.getState().mode)) === 'ready', 'HYPER GATE boots to its own menu inside the iframe');
  await hub.keyboard.press('Enter');
  await gateFrame.waitForFunction(() => window.__GATE_DEBUG__.getState().mode === 'playing', null, { timeout: 5000 });
  const gateAngleA = await gateFrame.evaluate(() => window.__GATE_DEBUG__.getState().playerAngle);
  await hub.keyboard.down('KeyA');
  await hub.waitForTimeout(320);
  await hub.keyboard.up('KeyA');
  const gateAngleB = await gateFrame.evaluate(() => window.__GATE_DEBUG__.getState().playerAngle);
  assert(gateAngleB !== gateAngleA, 'holding A inside the iframe rotates the HYPER GATE orb');
  await gateFrame.click('#btn-exit');
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 5000 });
  assert((await hub.evaluate(() => location.hash)) !== '#/play/hyper-gate', 'gate exit button posts back to the hub route');
  assert(await hub.locator('#embed-view').isHidden(), 'gate view is hidden after exit');
  assert((await hub.evaluate(() => document.getElementById('gate-frame'))) === null, 'gate iframe is removed from the DOM after exit');

  await hub.goto(`${base}/?debug=1#/play/hyper-gate`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  gateFrame = await waitForGameFrame(hub, 'gate', '__GATE_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(await hub.locator('#hub-view').isHidden(), 'deep link opens HYPER GATE directly');
  await gateFrame.click('#btn-exit-menu');
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 5000 });
  assert((await hub.evaluate(() => location.hash)) === '#games', 'deep-linked gate exits to the games section');
  assert(await hub.locator('#embed-view').isHidden(), 'deep-linked gate view unloads on exit');

  // ---- Cabinet 05: LUNA LANDER embedded via iframe ----
  await hub.click('#lander-play');
  await hub.waitForFunction(() => location.hash === '#/play/luna-lander', null, { timeout: 4000 });
  let landerFrame = await waitForGameFrame(hub, 'lander', '__LANDER_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(await hub.locator('#embed-view').isVisible(), 'LUNA LANDER iframe view is visible');
  assert((await hub.locator('#embed-loading-title').textContent()) === '正在准备着陆舱', 'loading overlay copy switches to the lander cabinet');
  assert((await landerFrame.evaluate(() => window.__LANDER_DEBUG__.getState().mode)) === 'ready', 'LUNA LANDER boots to its own menu inside the iframe');
  await hub.keyboard.press('Enter');
  await landerFrame.waitForFunction(() => window.__LANDER_DEBUG__.getState().mode === 'playing', null, { timeout: 5000 });
  const landerBefore = await landerFrame.evaluate(() => {
    const s = window.__LANDER_DEBUG__.getState();
    return { fuel: s.fuel, vy: s.lander.vy };
  });
  await hub.keyboard.down('Space');
  await hub.waitForTimeout(360);
  await hub.keyboard.up('Space');
  const landerAfter = await landerFrame.evaluate(() => {
    const s = window.__LANDER_DEBUG__.getState();
    return { fuel: s.fuel, vy: s.lander.vy };
  });
  assert(landerAfter.fuel < landerBefore.fuel - 2, 'holding Space inside the iframe burns LUNA LANDER fuel');
  assert(landerAfter.vy > landerBefore.vy + 0.2, 'holding Space inside the iframe thrusts the lander upward');
  await landerFrame.click('#btn-exit');
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 5000 });
  assert((await hub.evaluate(() => location.hash)) !== '#/play/luna-lander', 'lander exit button posts back to the hub route');
  assert(await hub.locator('#embed-view').isHidden(), 'lander view is hidden after exit');
  assert((await hub.evaluate(() => document.getElementById('lander-frame'))) === null, 'lander iframe is removed from the DOM after exit');

  await hub.goto(`${base}/?debug=1#/play/luna-lander`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  landerFrame = await waitForGameFrame(hub, 'lander', '__LANDER_DEBUG__');
  await hub.waitForFunction(() => document.getElementById('embed-loading').hidden, null, { timeout: 6000 });
  assert(await hub.locator('#hub-view').isHidden(), 'deep link opens LUNA LANDER directly');
  await landerFrame.click('#btn-exit-menu');
  await hub.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 5000 });
  assert((await hub.evaluate(() => location.hash)) === '#games', 'deep-linked lander exits to the games section');
  assert(await hub.locator('#embed-view').isHidden(), 'deep-linked lander view unloads on exit');

  assert(hubErrors.length === 0, `no runtime errors while browsing the hub (${hubErrors.length})`);
  await hubContext.close();

  /* ====================================================================== */
  console.log('\n[2/6] Game rules — movement, cores, combos, shields & game over');
  const gameContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const game = await gameContext.newPage();
  const gameErrors = [];
  const gameExternal = [];
  watch(game, gameErrors, gameExternal);
  await game.goto(`${base}/?debug=1#/play/orbit-rush`, { waitUntil: 'networkidle', timeout: 30000 });
  await game.waitForFunction(() => !!window.__ORBIT_DEBUG__, null, { timeout: 10000 });
  await waitState(game, 'ready');
  await game.waitForTimeout(250);

  let s = await getState(game);
  assert(s.state === 'ready' && s.overlays.start === true, 'deep link opens the game on its start overlay');
  assert(s.hasWorld === true && s.worldError === null, 'WebGL game world initialised');
  assert((await game.locator('#hud-score').textContent()) === '000000', 'score starts at 000000');
  assert((await game.locator('#shield-meter .shield-pip:not(.lost)').count()) === 2, 'run starts with two shield pips');

  await call(game, 'setManual', true);
  await game.click('#btn-start');
  await waitState(game, 'playing');
  await game.evaluate(() => {
    const d = window.__ORBIT_DEBUG__;
    d.clearEntities();
    d.setSpawning(false);
  });
  await game.waitForTimeout(120);
  s = await getState(game);
  assert(s.state === 'playing' && s.score === 0 && s.shields === 2 && s.lane === 1, 'start button launches a clean run');
  assert(s.musicPlaying === true && s.audioState !== null, 'Web Audio starts the music loop on the user gesture');

  await game.keyboard.press('KeyD');
  s = await call(game, 'advance', 0.32);
  assert(s.targetLane === 2 && s.x > 1.5, 'D key switches one lane to the right');
  await game.keyboard.press('KeyA');
  s = await call(game, 'advance', 0.5);
  assert(s.targetLane === 1 && Math.abs(s.x) < 0.2, 'A key switches back to the centre lane');

  await game.keyboard.press('Space');
  s = await call(game, 'advance', 0.16);
  assert(s.grounded === false && s.jumpY > 0.5, 'Space launches the ship into a jump');
  s = await call(game, 'advance', 0.8);
  assert(s.grounded === true && s.jumpY === 0, 'ship lands cleanly after a jump');

  for (let i = 0; i < 4; i++) {
    await call(game, 'spawn', { type: 'core', lane: 1, z: 9 - 3 - i * 3, y: 1.7 });
  }
  s = await call(game, 'advance', 0.95);
  assert(s.cores === 4 && s.combo === 4 && s.multiplier === 2, 'four cores build a ×2 combo multiplier');
  assert(s.maxMultiplier === 2 && s.score >= 50, 'core points and max multiplier are tracked');
  assert(
    (await game.locator('#combo-pill').isVisible()) &&
      (await game.locator('#combo-value').textContent()) === '×2',
    'combo pill becomes visible with the current multiplier'
  );
  s = await call(game, 'advance', 4.5);
  assert(s.combo === 0 && s.multiplier === 1, 'combo expires after the collection window');
  assert(await game.locator('#combo-pill').isHidden(), 'combo pill hides when the combo expires');

  await call(game, 'spawn', { type: 'barrier', lane: 1, z: 9 - 4, y: 0 });
  await game.keyboard.press('Space');
  s = await call(game, 'advance', 0.85);
  assert(s.shields === 2 && s.state === 'playing', 'jumping clears an orange low barrier without damage');

  await call(game, 'spawn', { type: 'barrier', lane: 1, z: 9 - 3, y: 0 });
  s = await call(game, 'advance', 0.3);
  assert(s.shields === 1 && s.invuln > 0 && s.state === 'playing', 'hitting a low barrier costs one shield');
  await call(game, 'spawn', { type: 'wall', lane: 1, z: 9 - 3, y: 0 });
  s = await call(game, 'advance', 0.3);
  assert(s.shields === 1 && s.state === 'playing', 'invulnerability window protects from a second hit');

  await call(game, 'setInvuln', 0);
  await call(game, 'spawn', { type: 'wall', lane: 1, z: 9 - 3, y: 0 });
  s = await call(game, 'advance', 0.3);
  assert(s.shields === 0 && s.state === 'playing', 'losing the last shield does not end the run immediately');
  assert(s.overlays.over === false, 'game over overlay stays hidden while the run is alive');

  await call(game, 'setInvuln', 0);
  await call(game, 'spawn', { type: 'wall', lane: 1, z: 9 - 3, y: 0 });
  s = await call(game, 'advance', 0.3);
  assert(s.state === 'over' && s.overlays.over === true, 'next collision after shields reach zero ends the run');
  assert(s.best === s.score && s.score > 0, 'new high score is recorded');
  assert((await game.locator('#over-score').textContent()) === pad6(s.score), 'game over card shows the final score');
  assert(await game.locator('#new-record').isVisible(), 'new record badge appears on a record run');
  assert(
    await game.evaluate(() => {
      const stored = JSON.parse(localStorage.getItem('orbit-arcade.orbit-rush.best') || '{}');
      return stored.score === window.__ORBIT_DEBUG__.getState().score;
    }),
    'high score is persisted to localStorage'
  );
  const savedBest = s.best;

  await game.click('#btn-retry');
  await waitState(game, 'playing');
  await game.evaluate(() => {
    const d = window.__ORBIT_DEBUG__;
    d.clearEntities();
    d.setSpawning(false);
  });
  s = await getState(game);
  assert(s.score === 0 && s.shields === 2 && s.cores === 0 && s.state === 'playing', 'retry resets score, shields and collectibles');
  assert(s.best === savedBest, 'best score survives a retry');

  await call(game, 'setShields', 1);
  await call(game, 'spawn', { type: 'shield', lane: 1, z: 9 - 3, y: 1.85 });
  s = await call(game, 'advance', 0.3);
  assert(s.shields === 2 && s.state === 'playing', 'cyan shield pickup restores one shield');
  const scoreBeforeShield = s.score;
  await call(game, 'spawn', { type: 'shield', lane: 1, z: 9 - 3, y: 1.85 });
  s = await call(game, 'advance', 0.3);
  assert(s.shields === 2 && s.score >= scoreBeforeShield + 50, 'shield pickup with full shields converts to bonus points');

  await game.keyboard.press('KeyP');
  s = await getState(game);
  assert(s.state === 'paused' && s.overlays.pause === true, 'P key pauses the run');
  await game.click('#btn-resume');
  await waitState(game, 'playing');
  assert((await getState(game)).overlays.pause === false, 'resume button continues the run');

  await game.keyboard.press('KeyP');
  await waitState(game, 'paused');
  await game.click('#btn-restart-pause');
  await waitState(game, 'playing');
  await game.evaluate(() => {
    const d = window.__ORBIT_DEBUG__;
    d.clearEntities();
    d.setSpawning(false);
  });
  s = await getState(game);
  assert(s.score === 0 && s.shields === 2 && s.state === 'playing', 'restart from the pause menu starts a fresh run');

  const mutedBefore = s.muted;
  await game.click('#game-sound');
  s = await getState(game);
  assert(s.muted === !mutedBefore, 'sound button toggles mute state');
  assert((await game.locator('#game-sound').getAttribute('aria-label')) === '开启声音', 'mute button updates its accessible label');
  assert((await game.evaluate(() => localStorage.getItem('orbit-arcade.muted'))) === '1', 'mute preference is persisted');
  await game.click('#game-sound');
  s = await getState(game);
  assert(s.muted === false, 'sound button toggles back on');

  await call(game, 'setInvuln', 999);
  await call(game, 'setSpawning', true);
  await call(game, 'resetSpawnTimer', 0.1);
  s = await call(game, 'advance', 42);
  assert(s.state === 'playing' && s.distance > 900, '42-second spawner soak run keeps the game alive and moving');
  assert(s.speed > 30 && s.entities.length > 5, 'difficulty speed and procedural rows keep advancing');
  assert(s.shields === 2, 'invulnerable soak run does not consume shields');

  const bestBeforeExit = Math.max(s.best, s.score);
  await game.click('#game-exit');
  await game.waitForFunction(() => !document.getElementById('hub-view').hidden, null, { timeout: 4000 });
  assert((await game.evaluate(() => location.hash)) === '#games', 'deep-linked game exits to the games section');
  assert((await getState(game)).active === false, 'game controller stops after exit');

  await game.reload({ waitUntil: 'networkidle' });
  await game.waitForFunction(() => !!window.__ORBIT_DEBUG__, null, { timeout: 10000 });
  s = await getState(game);
  assert(s.best === bestBeforeExit, 'best score survives a full page reload');
  await game.click('#card-play');
  await waitState(game, 'ready');
  assert((await game.locator('#start-best').textContent()) === pad6(bestBeforeExit), 'start overlay shows the persisted best score');
  assert(gameErrors.length === 0, `no runtime errors during the rule tests (${gameErrors.length})`);
  assert(gameExternal.length === 0, 'no external network requests during the game');
  await gameContext.close();

  /* ====================================================================== */
  console.log('\n[3/6] Real-time loop and keyboard controls');
  const liveContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const live = await liveContext.newPage();
  const liveErrors = [];
  const liveExternal = [];
  watch(live, liveErrors, liveExternal);
  await live.goto(`${base}/?debug=1#/play/orbit-rush`, { waitUntil: 'networkidle', timeout: 30000 });
  await waitState(live, 'ready');
  await live.click('#btn-start');
  await waitState(live, 'playing');
  await live.waitForTimeout(650);
  s = await getState(live);
  assert(s.state === 'playing' && s.distance > 5 && s.score > 0, 'real-time loop advances distance and score');
  await live.keyboard.press('ArrowRight');
  await live.waitForTimeout(260);
  s = await getState(live);
  assert(s.targetLane === 2 && s.x > 1.0, 'real-time arrow key lane switch responds');
  await live.keyboard.press('Space');
  await live.waitForTimeout(110);
  s = await getState(live);
  assert(s.grounded === false && s.jumpY > 0.3, 'real-time Space jump lifts the ship');
  await live.waitForTimeout(950);
  s = await getState(live);
  assert(s.grounded === true, 'real-time jump lands');
  await live.keyboard.press('KeyP');
  await waitState(live, 'paused');
  const pausedAt = (await getState(live)).distance;
  await live.waitForTimeout(380);
  s = await getState(live);
  assert(Math.abs(s.distance - pausedAt) < 0.02 && s.overlays.pause === true, 'paused loop freezes the simulation');
  await live.click('#btn-resume');
  await waitState(live, 'playing');
  await live.waitForTimeout(280);
  s = await getState(live);
  assert(s.distance > pausedAt + 1, 'resumed loop continues from the paused position');
  assert(liveErrors.length === 0, `no runtime errors in real-time mode (${liveErrors.length})`);
  await liveContext.close();

  /* ====================================================================== */
  console.log('\n[4/6] Mobile layout, touch controls, swipes & overlays');
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const mobile = await mobileContext.newPage();
  const mobileErrors = [];
  const mobileExternal = [];
  watch(mobile, mobileErrors, mobileExternal);
  await mobile.goto(`${base}/?debug=1`, { waitUntil: 'networkidle', timeout: 30000 });
  await mobile.waitForFunction(() => !!window.__ORBIT_DEBUG__, null, { timeout: 10000 });
  await mobile.waitForTimeout(500);
  assert(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    'mobile hub has no horizontal overflow at 390px'
  );
  assert(
    await mobile.evaluate(() => document.querySelector('.hero h1').getBoundingClientRect().height < 120),
    'mobile hero headline stays on two lines'
  );
  assert((await mobile.locator('.game-card').count()) === 5, 'mobile hub shows all five cards');
  assert(
    await mobile.evaluate(() =>
      [...document.querySelectorAll('.live-card .btn-primary')].every((button) => {
        const rect = button.getBoundingClientRect();
        return rect.width > 100 && rect.left >= 0 && rect.right <= window.innerWidth + 1;
      })
    ),
    'all five live play buttons fit the mobile viewport width'
  );
  assert((await mobile.locator('.live-card').count()) === 5, 'mobile hub lists all five cabinets as live');

  await mobile.tap('#card-play');
  await waitState(mobile, 'ready');
  assert(await mobile.evaluate(() => document.body.classList.contains('touch-device')), 'touch-device mode is detected on mobile');
  assert(
    await mobile.evaluate(() => {
      const panel = document.querySelector('#start-overlay .overlay-panel').getBoundingClientRect();
      const btn = document.getElementById('btn-start').getBoundingClientRect();
      return panel.top >= 0 && btn.bottom <= window.innerHeight + 1;
    }),
    'mobile start panel and CTA fit within 844px height'
  );
  await mobile.tap('#btn-start');
  await waitState(mobile, 'playing');
  assert(
    await mobile.evaluate(() => getComputedStyle(document.querySelector('.touch-controls')).display === 'flex'),
    'touch controls become visible while playing on mobile'
  );
  assert(
    await mobile.evaluate(() =>
      [...document.querySelectorAll('[data-touch-action]')].every((button) => {
        const rect = button.getBoundingClientRect();
        return rect.width >= 60 && rect.height >= 60 && rect.bottom <= window.innerHeight && rect.left >= 0 && rect.right <= window.innerWidth;
      })
    ),
    'three touch buttons are fully visible inside the mobile viewport'
  );
  await mobile.tap('[data-touch-action="right"]');
  await mobile.waitForTimeout(260);
  s = await getState(mobile);
  assert(s.targetLane === 2 && s.x > 1.0, 'touch right button changes lane');
  await mobile.tap('[data-touch-action="jump"]');
  await mobile.waitForTimeout(100);
  s = await getState(mobile);
  assert(s.grounded === false && s.jumpY > 0.2, 'touch jump button launches a jump');
  await mobile.waitForTimeout(850);
  await mobile.tap('[data-touch-action="left"]');
  await mobile.tap('[data-touch-action="left"]');
  await mobile.waitForTimeout(450);
  s = await getState(mobile);
  assert(s.targetLane === 0 && s.x < -1.0, 'two touch left presses reach the left lane');

  await mobile.evaluate(() => {
    const canvas = document.getElementById('game-canvas');
    const make = (type, x, y) =>
      new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 77, pointerType: 'touch', clientX: x, clientY: y, isPrimary: true });
    canvas.dispatchEvent(make('pointerdown', 180, 470));
    canvas.dispatchEvent(make('pointerup', 255, 474));
  });
  await mobile.waitForTimeout(380);
  s = await getState(mobile);
  assert(s.targetLane === 1, 'horizontal swipe on the canvas changes lane');

  await mobile.tap('#game-pause');
  await waitState(mobile, 'paused');
  assert(
    await mobile.evaluate(() => {
      const panel = document.querySelector('#pause-overlay .overlay-panel').getBoundingClientRect();
      return panel.top >= 0 && panel.bottom <= window.innerHeight + 1;
    }),
    'mobile pause panel fits the viewport'
  );
  await mobile.tap('#btn-resume');
  await waitState(mobile, 'playing');

  await call(mobile, 'setManual', true);
  await mobile.evaluate(() => {
    const d = window.__ORBIT_DEBUG__;
    d.clearEntities();
    d.setSpawning(false);
    d.setInvuln(0);
  });
  await call(mobile, 'advance', 0.35);
  for (let i = 0; i < 3; i++) {
    await call(mobile, 'setInvuln', 0);
    await call(mobile, 'spawn', { type: 'wall', lane: 1, z: 9 - 3, y: 0 });
    await call(mobile, 'advance', 0.3);
  }
  s = await getState(mobile);
  assert(s.state === 'over' && s.overlays.over === true, 'mobile game over state appears after three collisions');
  assert(
    await mobile.evaluate(() => {
      const panel = document.querySelector('#over-overlay .overlay-panel').getBoundingClientRect();
      return panel.top >= -1 && panel.bottom <= window.innerHeight + 1;
    }),
    'mobile game over panel fits the viewport'
  );
  assert((await mobile.locator('#btn-retry').isVisible()) && (await mobile.locator('#btn-exit-over').isVisible()), 'mobile game over actions are visible');
  await mobile.tap('#btn-retry');
  await waitState(mobile, 'playing');
  assert(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    'mobile game view has no horizontal overflow'
  );
  assert(mobileErrors.length === 0, `no runtime errors on mobile (${mobileErrors.length})`);
  await mobileContext.close();

  /* ====================================================================== */
  console.log('\n[5/6] Direct file:// loading (no server required)');
  const fileContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const filePage = await fileContext.newPage();
  const fileErrors = [];
  watch(filePage, fileErrors, []);
  const fileUrl = `${pathToFileURL(path.join(root, 'index.html')).href}?debug=1#/play/orbit-rush`;
  await filePage.goto(fileUrl, { waitUntil: 'load', timeout: 30000 });
  await filePage.waitForFunction(() => !!window.__ORBIT_DEBUG__, null, { timeout: 10000 });
  await waitState(filePage, 'ready');
  s = await getState(filePage);
  assert(s.state === 'ready' && s.hasWorld === true, 'game boots from file:// with a live WebGL world');
  await filePage.click('#btn-start');
  await waitState(filePage, 'playing');
  await filePage.waitForTimeout(450);
  s = await getState(filePage);
  assert(s.distance > 0 && s.state === 'playing', 'file:// build plays in real time');
  assert(fileErrors.length === 0, `no runtime errors when loaded via file:// (${fileErrors.length})`);
  await fileContext.close();

  /* ====================================================================== */
  console.log('\n[6/6] Summary');
  console.log(`\nAll checks passed — ${passed} assertions.`);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
