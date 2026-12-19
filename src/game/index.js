/**
 * ORBIT RUSH — game controller.
 * Owns the rules, scoring, input, HUD and the game loop.
 */
import { ArcadeAudio } from '../audio.js';
import { createGameWorld, LANES, PLAYER_Z, SPAWN_Z, SHIP_BASE_Y } from './world.js';

const BEST_KEY = 'orbit-arcade.orbit-rush.best';
const START_SPEED = 17;
const MAX_SPEED = 37;
const JUMP_VELOCITY = 11.5;
const GRAVITY = 30;
const COMBO_WINDOW = 4.0;
const SHIELD_MAX = 2;
const HIT_PLANE = PLAYER_Z - 0.25;
const TAU = Math.PI * 2;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const pad6 = (value) => String(Math.max(0, Math.floor(value))).padStart(6, '0');

function loadBest() {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'number') return Math.max(0, Math.floor(parsed));
    return Math.max(0, Math.floor(Number(parsed && parsed.score) || 0));
  } catch {
    return 0;
  }
}

function persistBest(score) {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify({ score: Math.max(0, Math.floor(score)), at: Date.now() }));
  } catch {
    /* private mode / disabled storage — the run still works */
  }
}

function shuffle3() {
  const arr = [0, 1, 2];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function initGame({ onExit = () => {}, debug = false } = {}) {
  const $ = (id) => document.getElementById(id);
  const els = {
    gameView: $('game-view'),
    canvas: $('game-canvas'),
    exit: $('game-exit'),
    hudScore: $('hud-score'),
    hudBest: $('hud-best'),
    hudSpeed: $('hud-speed'),
    hudDistance: $('hud-distance'),
    hudMaxcombo: $('hud-maxcombo'),
    shieldMeter: $('shield-meter'),
    shieldPips: Array.from(document.querySelectorAll('.shield-pip')),
    soundBtn: $('game-sound'),
    pauseBtn: $('game-pause'),
    comboPill: $('combo-pill'),
    comboValue: $('combo-value'),
    comboFill: $('combo-fill'),
    popups: $('game-popups'),
    hint: $('game-hint'),
    flash: $('game-flash'),
    announcer: $('game-announcer'),
    startOverlay: $('start-overlay'),
    pauseOverlay: $('pause-overlay'),
    overOverlay: $('over-overlay'),
    fallbackOverlay: $('webgl-fallback'),
    startBtn: $('btn-start'),
    startBest: $('start-best'),
    resumeBtn: $('btn-resume'),
    restartPauseBtn: $('btn-restart-pause'),
    exitPauseBtn: $('btn-exit-pause'),
    newRecord: $('new-record'),
    overSub: $('over-sub'),
    overScore: $('over-score'),
    overBest: $('over-best'),
    overDistance: $('over-distance'),
    overCores: $('over-cores'),
    overMult: $('over-mult'),
    overTime: $('over-time'),
    retryBtn: $('btn-retry'),
    exitOverBtn: $('btn-exit-over'),
    fallbackExitBtn: $('btn-fallback-exit'),
    touchButtons: Array.from(document.querySelectorAll('[data-touch-action]')),
  };

  const audio = new ArcadeAudio();
  let best = loadBest();

  let world = null;
  let worldError = null;
  let active = false;
  let state = 'ready'; // ready | playing | paused | over | error
  let manual = false;
  let spawnPaused = false;
  let running = false;
  let rafId = null;
  let lastFrame = 0;

  let time = 0;
  let previewDistance = 0;
  let runTime = 0;
  let distance = 0;
  let speed = START_SPEED;
  let scoreFloat = 0;
  let score = 0;
  let shields = SHIELD_MAX;
  let invuln = 0;
  let combo = 0;
  let comboTimer = 0;
  let multiplier = 1;
  let maxMultiplier = 1;
  let cores = 0;
  let spawnCountdown = 10;
  let nextShieldDistance = 165;
  let overSlow = 0;
  let hintFade = 0;

  const player = {
    lane: 1,
    targetLane: 1,
    x: 0,
    vx: 0,
    jumpY: 0,
    vy: 0,
    grounded: true,
  };

  let swipe = null;
  let toastTimer = null;
  const textCache = new WeakMap();

  /* ---------------------------------------------------------------------- */
  /* tiny DOM helpers                                                        */
  /* ---------------------------------------------------------------------- */

  function setText(el, text) {
    if (!el) return;
    if (textCache.get(el) !== text) {
      textCache.set(el, text);
      el.textContent = text;
    }
  }

  function showPopup(text, sub = '', cls = '') {
    if (!els.popups) return;
    while (els.popups.children.length >= 4) {
      els.popups.firstElementChild.remove();
    }
    const el = document.createElement('span');
    el.className = `score-popup${cls ? ` ${cls}` : ''}`;
    el.textContent = text;
    if (sub) {
      const small = document.createElement('small');
      small.textContent = sub;
      el.appendChild(small);
    }
    els.popups.appendChild(el);
    window.setTimeout(() => el.remove(), 900);
  }

  function flash(kind = 'hit') {
    if (!els.flash) return;
    els.flash.classList.remove('is-hit', 'is-gold');
    // force a reflow so the CSS animation can restart immediately
    void els.flash.offsetWidth;
    els.flash.classList.add(kind === 'gold' ? 'is-gold' : 'is-hit');
  }

  function announce(message) {
    if (!els.announcer) return;
    els.announcer.textContent = '';
    window.setTimeout(() => {
      if (els.announcer) els.announcer.textContent = message;
    }, 30);
  }

  function updateShieldUI() {
    els.shieldPips.forEach((pip, index) => {
      pip.classList.toggle('lost', index >= shields);
    });
    if (els.shieldMeter) {
      els.shieldMeter.setAttribute('aria-label', `剩余护盾 ${Math.max(0, shields)} 层`);
    }
  }

  function updateBestLabels() {
    setText(els.startBest, pad6(best));
    setText(els.overBest, pad6(best));
    setText(els.hudBest, pad6(Math.max(best, score)));
  }

  function syncSoundButton() {
    els.soundBtn.classList.toggle('is-muted', audio.muted);
    els.soundBtn.setAttribute('aria-pressed', String(audio.muted));
    els.soundBtn.setAttribute('aria-label', audio.muted ? '开启声音' : '关闭声音');
  }

  function updateHUD(force = false) {
    score = Math.floor(scoreFloat);
    setText(els.hudScore, pad6(score));
    setText(els.hudBest, pad6(Math.max(best, score)));
    setText(els.hudSpeed, String(Math.round(speed)));
    setText(els.hudDistance, String(Math.floor(distance)));
    setText(els.hudMaxcombo, `×${maxMultiplier}`);
    const showCombo = state === 'playing' && multiplier > 1;
    if (els.comboPill) {
      els.comboPill.hidden = !showCombo;
      if (showCombo) {
        setText(els.comboValue, `×${multiplier}`);
        const pct = clamp(comboTimer / COMBO_WINDOW, 0, 1) * 100;
        els.comboFill.style.width = `${pct.toFixed(1)}%`;
      }
    }
    if (force) updateBestLabels();
  }

  function setState(next) {
    state = next;
    els.gameView.dataset.state = next;
    els.startOverlay.hidden = next !== 'ready';
    els.pauseOverlay.hidden = next !== 'paused';
    els.overOverlay.hidden = next !== 'over';
    els.fallbackOverlay.hidden = next !== 'error';
    if (next !== 'playing' && els.comboPill) els.comboPill.hidden = true;
    if (next === 'paused') {
      announce('游戏已暂停');
      window.requestAnimationFrame(() => {
        if (state === 'paused' && els.resumeBtn) els.resumeBtn.focus({ preventScroll: true });
      });
    } else if (next === 'over') {
      window.requestAnimationFrame(() => {
        if (state === 'over' && els.retryBtn) els.retryBtn.focus({ preventScroll: true });
      });
    }
  }

  /* ---------------------------------------------------------------------- */
  /* world / lifecycle                                                       */
  /* ---------------------------------------------------------------------- */

  function ensureWorld() {
    if (world) return true;
    if (worldError) return false;
    try {
      world = createGameWorld(els.canvas);
    } catch (err) {
      worldError = err;
      // eslint-disable-next-line no-console
      console.warn('ORBIT RUSH: WebGL is not available on this device.', err);
      return false;
    }
    return true;
  }

  function detectTouch() {
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const touchPoints = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
    const hoverNone = window.matchMedia && window.matchMedia('(hover: none)').matches;
    document.body.classList.toggle('touch-device', Boolean(touchPoints && (coarse || hoverNone)));
  }

  function resizeGame() {
    if (!active || !world) return;
    detectTouch();
    const width = els.gameView.clientWidth || window.innerWidth;
    const height = els.gameView.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, width < 760 ? 1.6 : 1.75);
    world.resize(width, height, dpr);
    if (state !== 'playing') world.snapCamera(player.x);
  }

  function commitBest() {
    const current = Math.max(score, Math.floor(scoreFloat));
    if (current > best) {
      best = current;
      persistBest(best);
      updateBestLabels();
    }
  }

  function resetPlayer() {
    player.lane = 1;
    player.targetLane = 1;
    player.x = 0;
    player.vx = 0;
    player.jumpY = 0;
    player.vy = 0;
    player.grounded = true;
  }

  function resetRun(nextState = 'ready') {
    if (!world) return;
    world.reset();
    time = 0;
    previewDistance = 0;
    runTime = 0;
    distance = 0;
    speed = START_SPEED;
    scoreFloat = 0;
    score = 0;
    shields = SHIELD_MAX;
    invuln = 0;
    combo = 0;
    comboTimer = 0;
    multiplier = 1;
    maxMultiplier = 1;
    cores = 0;
    spawnCountdown = 10;
    nextShieldDistance = 165;
    overSlow = 0;
    hintFade = 0;
    spawnPaused = false;
    resetPlayer();
    if (els.hint) els.hint.classList.remove('is-faded');
    spawnInitialRows();
    updateShieldUI();
    updateHUD(true);
    world.setTrackDistance(0, 0);
    world.updateShipVisual({
      x: 0,
      jumpY: 0,
      vx: 0,
      vy: 0,
      speed: 4.5,
      time: 0,
      dt: 0.016,
      invuln: 0,
      state: nextState,
    });
    world.snapCamera(0);
  }

  function enter() {
    if (active) return;
    active = true;
    document.body.classList.add('in-game');
    els.gameView.hidden = false;
    if (!ensureWorld()) {
      setState('error');
      return;
    }
    resizeGame();
    resetRun('ready');
    setState('ready');
    updateBestLabels();
    startLoop();
  }

  function leave() {
    if (!active) return;
    if (state === 'playing' || state === 'paused') commitBest();
    active = false;
    audio.stopMusic();
    stopLoop();
    els.gameView.hidden = true;
    document.body.classList.remove('in-game');
    swipe = null;
    clearPressedTouch();
  }

  function exitGame() {
    if (!active) return;
    if (state === 'playing' || state === 'paused') commitBest();
    audio.stopMusic();
    onExit();
  }

  function startGame() {
    if (!active) return;
    if (!ensureWorld()) {
      setState('error');
      return;
    }
    audio.ensure();
    audio.playStart();
    audio.startMusic();
    resetRun('playing');
    hintFade = 8.5;
    setState('playing');
    announce('游戏开始');
    lastFrame = performance.now();
    updateHUD(true);
  }

  function pauseGame() {
    if (state !== 'playing') return;
    commitBest();
    audio.stopMusic();
    audio.playPause();
    setState('paused');
  }

  function resumeGame() {
    if (state !== 'paused') return;
    audio.ensure();
    audio.playResume();
    audio.startMusic();
    setState('playing');
    announce('继续飞行');
    lastFrame = performance.now();
  }

  function restartGame() {
    if (state !== 'paused' && state !== 'over') return;
    audio.ensure();
    audio.playStart();
    audio.startMusic();
    resetRun('playing');
    hintFade = 8.5;
    setState('playing');
    announce('游戏开始');
    lastFrame = performance.now();
  }

  function toggleSound() {
    audio.ensure();
    audio.toggleMuted();
    syncSoundButton();
  }

  /* ---------------------------------------------------------------------- */
  /* spawning                                                                */
  /* ---------------------------------------------------------------------- */

  function addCore(lane, z, y = 1.7) {
    return world.addEntity('core', { lane, x: LANES[lane], y, z });
  }

  function addShield(lane, z) {
    return world.addEntity('shield', { lane, x: LANES[lane], y: 1.85, z });
  }

  function addBarrier(lane, z) {
    return world.addEntity('barrier', { lane, x: LANES[lane], y: 0, z });
  }

  function addWall(lane, z) {
    return world.addEntity('wall', { lane, x: LANES[lane], y: 0, z });
  }

  function addDrone(lane, z) {
    return world.addEntity('drone', { lane, x: LANES[lane], y: 1.72, z });
  }

  function addCoreLine(lane, centerZ, offsets, ys) {
    for (let i = 0; i < offsets.length; i++) {
      addCore(lane, centerZ + offsets[i], ys ? ys[i] : 1.7);
    }
  }

  function choosePattern(tier) {
    if (tier < 0) return Math.random() < 0.5 ? 'low' : 'wall';
    const t = clamp(tier, 0, 1);
    const entries = [
      ['low', 1.05],
      ['wall', 1.05],
      ['doubleLow', 0.7 + t * 0.25],
      ['wallLow', 0.65 + t * 0.3],
      ['doubleWall', 0.45 + t * 0.5],
      ['jumpRow', 0.5 + t * 0.35],
      ['drone', 0.35 + t * 0.55],
      ['doubleWallLow', t > 0.22 ? 0.3 + t * 0.4 : 0],
    ];
    const total = entries.reduce((sum, entry) => sum + entry[1], 0);
    let roll = Math.random() * total;
    for (const [name, weight] of entries) {
      roll -= weight;
      if (roll <= 0) return name;
    }
    return 'low';
  }

  function spawnRow(z, tier = 0) {
    const [a, b, c] = shuffle3();
    const pattern = choosePattern(tier);
    const jumpSpan = clamp(speed * 0.36, 6.2, 13.5);
    const jumpOffsets = [jumpSpan, jumpSpan / 2, 0, -jumpSpan / 2, -jumpSpan];
    const jumpYs = [1.7, 2.72, 3.35, 2.72, 1.7];
    const lineSpan = clamp(speed * 0.3, 5.5, 10);
    const lineOffsets = [lineSpan, lineSpan / 2, 0, -lineSpan / 2, -lineSpan];

    switch (pattern) {
      case 'low':
        addBarrier(b, z);
        addCoreLine(a, z, lineOffsets);
        break;
      case 'wall':
        addWall(b, z);
        addCoreLine(a, z, lineOffsets);
        break;
      case 'doubleLow':
        addBarrier(b, z);
        addBarrier(c, z);
        addCoreLine(a, z, lineOffsets);
        break;
      case 'wallLow':
        addWall(b, z);
        addBarrier(c, z);
        addCoreLine(a, z, lineOffsets);
        break;
      case 'doubleWall':
        addWall(b, z);
        addWall(c, z);
        addCoreLine(a, z, lineOffsets);
        break;
      case 'jumpRow':
        addBarrier(a, z);
        addBarrier(b, z);
        addBarrier(c, z);
        addCoreLine(a, z, jumpOffsets, jumpYs);
        break;
      case 'drone':
        addDrone(b, z);
        addBarrier(c, z);
        addCoreLine(a, z, lineOffsets);
        break;
      case 'doubleWallLow':
      default:
        addWall(a, z);
        addWall(b, z);
        addBarrier(c, z);
        addCoreLine(c, z, jumpOffsets, jumpYs);
        break;
    }

    if (distance >= nextShieldDistance) {
      const gap = Math.max(17, speed * 0.92);
      const shieldLane = pattern === 'doubleWallLow' ? a : pattern === 'jumpRow' ? b : a;
      const shieldOffset = Math.min(gap - 4, jumpSpan + 4);
      addShield(shieldLane, z - shieldOffset);
      nextShieldDistance = distance + 230;
    }
  }

  function spawnInitialRows() {
    const rows = [-30, -52, -74, -96, -118, -140];
    rows.forEach((z, index) => spawnRow(z, index < 2 ? -1 : 0));
  }

  /* ---------------------------------------------------------------------- */
  /* rules                                                                   */
  /* ---------------------------------------------------------------------- */

  function moveLane(dir) {
    if (state !== 'playing') return;
    const next = clamp(player.targetLane + dir, 0, 2);
    if (next === player.targetLane) return;
    player.targetLane = next;
    player.lane = next;
    audio.playLane();
  }

  function tryJump() {
    if (state !== 'playing' || !player.grounded) return;
    player.grounded = false;
    player.vy = JUMP_VELOCITY;
    audio.playJump();
    world.burst({ x: player.x, y: 0.2, z: PLAYER_Z + 0.6 }, 0x69e7ff, 5, {
      speed: 2.4,
      life: 0.3,
      size: 0.42,
      gravity: 0.4,
      up: 0.2,
    });
  }

  function collectCore(entity) {
    cores += 1;
    combo += 1;
    comboTimer = COMBO_WINDOW;
    const nextMultiplier = Math.min(5, 1 + Math.floor(combo / 4));
    const leveledUp = nextMultiplier > multiplier;
    multiplier = nextMultiplier;
    maxMultiplier = Math.max(maxMultiplier, multiplier);
    const points = 10 * multiplier;
    scoreFloat += points;
    score = Math.floor(scoreFloat);
    world.burst({ x: entity.x, y: entity.baseY, z: entity.z }, 0xd7ff45, 9, {
      speed: 4.6,
      life: 0.42,
      size: 0.52,
      gravity: 0.6,
      up: 0.7,
    });
    world.removeEntity(entity);
    if (leveledUp) {
      audio.playComboUp(multiplier);
      flash('gold');
      showPopup(`倍率 ×${multiplier}`, `连击 ${combo}`);
    } else {
      audio.playPickup(multiplier);
      showPopup(`+${points}`, combo >= 4 ? `连击 ${combo}` : '');
    }
    updateHUD(true);
  }

  function collectShield(entity) {
    const before = shields;
    shields = Math.min(SHIELD_MAX, shields + 1);
    world.burst({ x: entity.x, y: entity.baseY, z: entity.z }, 0x69e7ff, 15, {
      speed: 5.6,
      life: 0.56,
      size: 0.65,
      gravity: 0.4,
      up: 0.8,
    });
    world.removeEntity(entity);
    audio.playShield();
    flash('gold');
    if (shields > before) {
      showPopup('+1 护盾', 'SHIELD', 'cyan');
    } else {
      scoreFloat += 50;
      score = Math.floor(scoreFloat);
      showPopup('+50', '护盾已满', 'cyan');
    }
    updateShieldUI();
    updateHUD(true);
  }

  function hitObstacle(entity) {
    const pos = {
      x: entity.x,
      y: entity.type === 'barrier' ? 0.55 : Math.min(entity.baseY || 1.2, 2.0),
      z: entity.z,
    };
    if (invuln > 0) {
      world.burst(pos, 0x69e7ff, 6, { speed: 4, life: 0.35, size: 0.45, gravity: 0.5, up: 0.4 });
      world.removeEntity(entity);
      return;
    }
    shields -= 1;
    invuln = 1.8;
    combo = 0;
    comboTimer = 0;
    multiplier = 1;
    world.burst(pos, 0xff6b4a, 18, { speed: 7, life: 0.62, size: 0.8, gravity: 4, up: 1.0 });
    world.burst(pos, 0xffc35a, 10, { speed: 4, life: 0.46, size: 0.55, gravity: 2, up: 0.6 });
    world.triggerShake(shields >= 0 ? 0.95 : 1.35);
    audio.playHit();
    flash('hit');
    world.removeEntity(entity);
    updateShieldUI();
    if (shields < 0) {
      gameOver();
      return;
    }
    showPopup('护盾 -1', shields === 0 ? '护盾耗尽' : `剩余 ${shields} 层`, 'warn');
    updateHUD(true);
  }

  function handleCollisions() {
    const shipCenterY = SHIP_BASE_Y + player.jumpY + 0.2;
    for (const entity of [...world.entities]) {
      if (entity.checked || entity.z < HIT_PLANE) continue;
      entity.checked = true;
      if (entity.z > PLAYER_Z + 2.0) continue;

      if (entity.type === 'core') {
        if (Math.abs(entity.x - player.x) < 1.12 && Math.abs(entity.baseY - shipCenterY) < 1.15) {
          collectCore(entity);
        }
      } else if (entity.type === 'shield') {
        if (Math.abs(entity.x - player.x) < 1.15 && Math.abs(entity.baseY - shipCenterY) < 1.3) {
          collectShield(entity);
        }
      } else if (entity.type === 'barrier') {
        if (Math.abs(entity.x - player.x) < 0.98 && player.jumpY < 0.95) {
          hitObstacle(entity);
          if (state !== 'playing') return;
        }
      } else if (entity.type === 'wall' || entity.type === 'drone') {
        if (Math.abs(entity.x - player.x) < 0.98) {
          hitObstacle(entity);
          if (state !== 'playing') return;
        }
      }
    }
  }

  function gameOver() {
    if (state !== 'playing') return;
    score = Math.floor(scoreFloat);
    const previousBest = best;
    const isRecord = score > previousBest;
    if (isRecord) {
      best = score;
      persistBest(best);
    }
    audio.stopMusic();
    audio.playGameOver(isRecord);

    const shipPos = { x: player.x, y: SHIP_BASE_Y + player.jumpY + 0.2, z: PLAYER_Z };
    world.burst(shipPos, 0xff6b4a, 36, { speed: 10, life: 0.86, size: 1.0, gravity: 4.5, up: 1.2 });
    world.burst(shipPos, 0x69e7ff, 22, { speed: 8, life: 0.72, size: 0.8, gravity: 1.5, up: 0.8 });
    world.burst(shipPos, 0xffffff, 12, { speed: 5, life: 0.46, size: 0.58, gravity: 0, up: 0.5 });
    world.setShipVisible(false);
    world.triggerShake(1.25);
    flash('hit');

    overSlow = speed;
    els.newRecord.hidden = !isRecord;
    setText(els.overScore, pad6(score));
    setText(els.overBest, pad6(best));
    setText(els.overDistance, String(Math.floor(distance)));
    setText(els.overCores, String(cores));
    setText(els.overMult, `×${maxMultiplier}`);
    setText(els.overTime, runTime.toFixed(1));
    setText(
      els.overSub,
      isRecord
        ? '新纪录。星环今晚记住你了。'
        : distance >= 900
          ? '飞得够远。下一次，把星环甩在身后。'
          : distance >= 450
            ? '手感不错，再来一次也许就破纪录了。'
            : '星环会记得这一次。'
    );
    setState('over');
    announce(`航程结束，最终得分 ${score}`);
    updateBestLabels();
    updateHUD(true);
  }

  /* ---------------------------------------------------------------------- */
  /* simulation                                                              */
  /* ---------------------------------------------------------------------- */

  function simulate(dt) {
    time += dt;
    runTime += dt;

    const targetSpeed = Math.min(MAX_SPEED, START_SPEED + runTime * 0.44 + distance * 0.0035);
    speed += (targetSpeed - speed) * (1 - Math.exp(-1.6 * dt));
    const dz = speed * dt;
    distance += dz;
    scoreFloat += dz * 1.15;

    const targetX = LANES[player.targetLane];
    const previousX = player.x;
    player.x += (targetX - player.x) * (1 - Math.exp(-13.5 * dt));
    player.vx = (player.x - previousX) / Math.max(dt, 1e-4);

    if (!player.grounded) {
      player.vy -= GRAVITY * dt;
      player.jumpY += player.vy * dt;
      if (player.jumpY <= 0) {
        player.jumpY = 0;
        player.vy = 0;
        player.grounded = true;
      }
    }

    if (invuln > 0) invuln = Math.max(0, invuln - dt);
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) {
        comboTimer = 0;
        combo = 0;
        multiplier = 1;
      }
    }
    if (hintFade > 0) {
      hintFade -= dt;
      if (hintFade <= 0 && els.hint) els.hint.classList.add('is-faded');
    }

    if (!spawnPaused) {
      spawnCountdown -= dz;
      let guard = 0;
      while (spawnCountdown <= 0 && guard < 3) {
        spawnRow(SPAWN_Z, clamp(distance / 700, 0, 1));
        spawnCountdown += Math.max(17, speed * 0.92);
        guard++;
      }
    }

    world.moveEntities(dz, dt, time);
    handleCollisions();
    if (state !== 'playing') return;

    for (const entity of [...world.entities]) {
      if (entity.z > PLAYER_Z + 4.2) world.removeEntity(entity);
    }

    world.setTrackDistance(distance, time);
    world.updateBackdrop(dt, speed, time);
    world.updateShipVisual({
      x: player.x,
      jumpY: player.jumpY,
      vx: player.vx,
      vy: player.vy,
      speed,
      time,
      dt,
      invuln,
      state,
    });
    world.updateCamera(dt, player.x, speed, state);
    world.emitThruster(dt, speed);
    world.updateParticles(dt);

    score = Math.floor(scoreFloat);
    updateHUD();
  }

  function update(dt) {
    let remaining = Math.min(Math.max(dt, 0), 0.05);
    while (remaining > 1e-6 && state === 'playing') {
      const step = Math.min(remaining, 1 / 60);
      simulate(step);
      remaining -= step;
    }
  }

  function updateReady(dt) {
    time += dt;
    previewDistance += dt * 4.5;
    world.moveEntities(dt * 4.5, dt, time);
    for (const entity of [...world.entities]) {
      if (entity.z > PLAYER_Z + 4.2) world.removeEntity(entity);
    }
    world.setTrackDistance(previewDistance, time);
    world.updateBackdrop(dt, 4.5, time);
    world.updateShipVisual({
      x: 0,
      jumpY: 0,
      vx: 0,
      vy: 0,
      speed: 4.5,
      time,
      dt,
      invuln: 0,
      state: 'ready',
    });
    world.updateCamera(dt, 0, 4.5, 'ready');
    world.emitThruster(dt, 4.5);
    world.updateParticles(dt);
  }

  function updateOver(dt) {
    time += dt;
    overSlow = Math.max(0, overSlow - 17 * dt);
    const dz = overSlow * dt;
    distance += dz;
    world.moveEntities(dz, dt, time);
    for (const entity of [...world.entities]) {
      if (entity.z > PLAYER_Z + 4.2) world.removeEntity(entity);
    }
    world.setTrackDistance(distance, time);
    world.updateBackdrop(dt, Math.max(overSlow, 2.5), time);
    world.updateCamera(dt, player.x, Math.max(overSlow, 4), 'over');
    world.updateParticles(dt);
  }

  /* ---------------------------------------------------------------------- */
  /* animation loop                                                          */
  /* ---------------------------------------------------------------------- */

  function frame(now) {
    if (!running) return;
    rafId = window.requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
    lastFrame = now;
    if (!world) return;
    if (!manual) {
      if (state === 'playing') update(dt);
      else if (state === 'ready') updateReady(dt);
      else if (state === 'over') updateOver(dt);
    }
    world.render();
  }

  function startLoop() {
    if (running) return;
    running = true;
    lastFrame = performance.now();
    rafId = window.requestAnimationFrame(frame);
  }

  function stopLoop() {
    running = false;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  /* ---------------------------------------------------------------------- */
  /* input                                                                   */
  /* ---------------------------------------------------------------------- */

  function clearPressedTouch() {
    els.touchButtons.forEach((button) => button.classList.remove('is-pressed'));
  }

  function touchAction(action) {
    if (state !== 'playing') return;
    if (action === 'left') moveLane(-1);
    else if (action === 'right') moveLane(1);
    else if (action === 'jump') tryJump();
  }

  function onKeyDown(event) {
    if (!active) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    const onControl = target && target.closest && target.closest('button, a, input, textarea, select, dialog');
    const code = event.code;

    if (code === 'KeyM') {
      if (!event.repeat) toggleSound();
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (state === 'playing') {
        event.preventDefault();
        if (!event.repeat) pauseGame();
      } else if (state === 'paused') {
        event.preventDefault();
        if (!event.repeat) resumeGame();
      }
      return;
    }

    if (state === 'ready') {
      if ((code === 'Enter' || code === 'Space') && !event.repeat) {
        if (onControl) return;
        event.preventDefault();
        startGame();
      }
      return;
    }

    if (state === 'over') {
      if ((code === 'Enter' || code === 'KeyR') && !event.repeat) {
        if (onControl && code === 'Enter') return;
        event.preventDefault();
        restartGame();
      }
      return;
    }

    if (state !== 'playing') return;

    if (code === 'ArrowLeft' || code === 'KeyA') {
      event.preventDefault();
      if (!event.repeat) moveLane(-1);
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      event.preventDefault();
      if (!event.repeat) moveLane(1);
    } else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') {
      event.preventDefault();
      if (!event.repeat) tryJump();
    }
  }

  function bindEvents() {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', resizeGame);
    window.addEventListener('orientationchange', () => {
      window.setTimeout(resizeGame, 120);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state === 'playing') pauseGame();
    });
    window.addEventListener('pagehide', () => {
      if (active && (state === 'playing' || state === 'paused')) commitBest();
    });

    els.exit.addEventListener('click', exitGame);
    els.startBtn.addEventListener('click', startGame);
    els.pauseBtn.addEventListener('click', () => {
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
    });
    els.resumeBtn.addEventListener('click', resumeGame);
    els.restartPauseBtn.addEventListener('click', restartGame);
    els.exitPauseBtn.addEventListener('click', exitGame);
    els.retryBtn.addEventListener('click', restartGame);
    els.exitOverBtn.addEventListener('click', exitGame);
    els.fallbackExitBtn.addEventListener('click', exitGame);
    els.soundBtn.addEventListener('click', toggleSound);

    for (const button of els.touchButtons) {
      const action = button.getAttribute('data-touch-action');
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (state !== 'playing') return;
        button.classList.add('is-pressed');
        touchAction(action);
      });
      const release = () => button.classList.remove('is-pressed');
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('pointerleave', release);
      button.addEventListener('contextmenu', (event) => event.preventDefault());
    }

    els.canvas.addEventListener('pointerdown', (event) => {
      if (state !== 'playing' || event.pointerType === 'mouse') return;
      swipe = { x: event.clientX, y: event.clientY, id: event.pointerId };
      try {
        els.canvas.setPointerCapture(event.pointerId);
      } catch {
        /* not fatal */
      }
    });
    els.canvas.addEventListener('pointerup', (event) => {
      if (!swipe || swipe.id !== event.pointerId) return;
      const dx = event.clientX - swipe.x;
      const dy = event.clientY - swipe.y;
      swipe = null;
      if (state !== 'playing') return;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      if (Math.abs(dx) > Math.abs(dy)) moveLane(dx > 0 ? 1 : -1);
      else if (dy < 0) tryJump();
    });
    els.canvas.addEventListener('pointercancel', () => {
      swipe = null;
    });
  }

  /* ---------------------------------------------------------------------- */
  /* debug API                                                               */
  /* ---------------------------------------------------------------------- */

  function getDebugState() {
    return {
      active,
      state,
      score,
      scoreFloat,
      best,
      distance,
      runTime,
      speed,
      shields,
      invuln,
      combo,
      comboTimer,
      multiplier,
      maxMultiplier,
      cores,
      lane: player.lane,
      targetLane: player.targetLane,
      x: player.x,
      jumpY: player.jumpY,
      vy: player.vy,
      grounded: player.grounded,
      muted: audio.muted,
      audioState: audio.ctx ? audio.ctx.state : null,
      musicPlaying: audio.musicPlaying,
      manual,
      spawnPaused,
      hasWorld: Boolean(world),
      worldError: worldError ? String(worldError.message || worldError) : null,
      hash: window.location.hash,
      overlays: {
        start: !els.startOverlay.hidden,
        pause: !els.pauseOverlay.hidden,
        over: !els.overOverlay.hidden,
        fallback: !els.fallbackOverlay.hidden,
      },
      entities: world
        ? world.entities.map((entity) => ({
            id: entity.id,
            type: entity.type,
            lane: entity.lane,
            x: Number(entity.x.toFixed(3)),
            baseY: entity.baseY,
            z: Number(entity.z.toFixed(3)),
            checked: Boolean(entity.checked),
          }))
        : [],
    };
  }

  function installDebugApi() {
    window.__ORBIT_DEBUG__ = {
      getState: getDebugState,
      setManual(value) {
        manual = Boolean(value);
        lastFrame = performance.now();
        return manual;
      },
      advance(seconds) {
        let remaining = Math.max(0, Number(seconds) || 0);
        let guard = 0;
        while (remaining > 1e-6 && state === 'playing' && guard < 30000) {
          const step = Math.min(remaining, 1 / 60);
          simulate(step);
          remaining -= step;
          guard++;
        }
        return getDebugState();
      },
      start: startGame,
      pause: pauseGame,
      resume: resumeGame,
      restart: restartGame,
      exit: exitGame,
      clearEntities() {
        if (world) world.clearEntities();
        return getDebugState();
      },
      setSpawning(value) {
        spawnPaused = !value;
        return spawnPaused;
      },
      spawn({ type = 'core', lane = 1, z = PLAYER_Z - 3, y, x } = {}) {
        if (!world) return null;
        const entity = world.addEntity(type, {
          lane,
          x: x ?? LANES[clamp(lane, 0, 2)],
          y: y ?? (type === 'drone' ? 1.72 : type === 'core' ? 1.7 : type === 'shield' ? 1.85 : 0),
          z,
        });
        return entity.id;
      },
      setShields(value) {
        shields = clamp(Math.floor(Number(value) || 0), 0, SHIELD_MAX);
        updateShieldUI();
        updateHUD(true);
        return shields;
      },
      setBest(value) {
        best = Math.max(0, Math.floor(Number(value) || 0));
        persistBest(best);
        updateBestLabels();
        updateHUD(true);
        return best;
      },
      setInvuln(value) {
        invuln = Math.max(0, Number(value) || 0);
        return invuln;
      },
      resetSpawnTimer(value = 10) {
        spawnCountdown = Number(value) || 0;
        return spawnCountdown;
      },
    };
  }

  /* ---------------------------------------------------------------------- */
  /* boot                                                                    */
  /* ---------------------------------------------------------------------- */

  bindEvents();
  syncSoundButton();
  updateShieldUI();
  updateBestLabels();
  if (debug) installDebugApi();

  return {
    enter,
    leave,
    isActive: () => active,
    getState: getDebugState,
  };
}
