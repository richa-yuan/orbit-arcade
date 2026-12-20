/**
 * ORBIT ARCADE — hub: hero 3D sculpture, placeholder dialog and hash routing.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PIXEL_GAMES, mountPixelSprites, renderPixelSprite } from './pixel-art.js';

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const bright = (hex, multiplier = 1.8) => new THREE.Color(hex).multiplyScalar(multiplier);

function makeRadialGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, 'rgba(255,255,255,0.85)');
  gradient.addColorStop(0.22, 'rgba(255,255,255,0.42)');
  gradient.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStageBackdropTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(256, 218, 10, 256, 256, 380);
  gradient.addColorStop(0, '#0d1b35');
  gradient.addColorStop(0.42, '#081224');
  gradient.addColorStop(0.78, '#050a15');
  gradient.addColorStop(1, '#04060e');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeroStage(canvas, wrap) {
  const reducedMotion =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setClearColor(0x070c19, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;

  const scene = new THREE.Scene();
  scene.background = makeStageBackdropTexture();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 80);
  camera.position.set(0, 0.45, 10.8);
  camera.lookAt(0, 0.05, 0);

  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    scene.environment = pmrem.fromScene(room, 0.04).texture;
    scene.environmentIntensity = 0.4;
    pmrem.dispose();
  } catch {
    /* optional */
  }

  scene.add(new THREE.HemisphereLight(0x8bd9ff, 0x1b1233, 0.8));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
  keyLight.position.set(4, 6, 6);
  scene.add(keyLight);
  const limeLight = new THREE.PointLight(0xd7ff45, 6, 12, 2);
  limeLight.position.set(0, 1.2, 2.5);
  scene.add(limeLight);
  const cyanLight = new THREE.PointLight(0x69e7ff, 7, 12, 2);
  cyanLight.position.set(-3.2, 0.2, 3);
  scene.add(cyanLight);
  const coralLight = new THREE.PointLight(0xff6b4a, 5, 12, 2);
  coralLight.position.set(3.4, -0.8, 1.6);
  scene.add(coralLight);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.22, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const glowTexture = makeRadialGlowTexture();
  const sculpture = new THREE.Group();
  sculpture.position.y = 0.1;
  scene.add(sculpture);

  /* backdrop stars --------------------------------------------------------- */
  const starPositions = new Float32Array(220 * 3);
  const starColors = new Float32Array(220 * 3);
  const starColor = new THREE.Color();
  const starPalette = [0xffffff, 0xbfe9ff, 0xd7ff45, 0xffc6df, 0xbda9ff];
  for (let i = 0; i < 220; i++) {
    starPositions[i * 3] = (Math.random() - 0.5) * 17;
    starPositions[i * 3 + 1] = (Math.random() - 0.5) * 12;
    starPositions[i * 3 + 2] = -5 - Math.random() * 8;
    starColor.set(starPalette[Math.floor(Math.random() * starPalette.length)]);
    starColors[i * 3] = starColor.r;
    starColors[i * 3 + 1] = starColor.g;
    starColors[i * 3 + 2] = starColor.b;
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const starPoints = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({
      size: 0.055,
      vertexColors: true,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false,
    })
  );
  scene.add(starPoints);

  /* central star core ------------------------------------------------------ */
  const coreGroup = new THREE.Group();
  coreGroup.position.y = 0.35;
  sculpture.add(coreGroup);

  const coreGeometry = new THREE.OctahedronGeometry(1.02, 0);
  const core = new THREE.Mesh(
    coreGeometry,
    new THREE.MeshStandardMaterial({
      color: 0xbfd93b,
      emissive: 0x435c00,
      emissiveIntensity: 0.45,
      metalness: 0.5,
      roughness: 0.28,
      flatShading: true,
    })
  );
  core.scale.set(1, 1.24, 1);
  const coreEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(coreGeometry),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })
  );
  coreEdges.scale.copy(core.scale);
  const coreInner = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.3, 0),
    new THREE.MeshBasicMaterial({ color: bright(0xffffff, 0.9) })
  );
  coreInner.scale.set(1, 1.24, 1);
  coreGroup.add(core, coreEdges, coreInner);

  const coreGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0x263311,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    })
  );
  coreGlow.scale.set(3.4, 3.4, 1);
  coreGlow.position.set(0, 0.2, -0.7);
  coreGlow.renderOrder = -1;
  sculpture.add(coreGlow);

  /* orbit rings ------------------------------------------------------------ */
  const limeMat = new THREE.MeshBasicMaterial({ color: bright(0xd7ff45, 1.35) });
  const cyanMat = new THREE.MeshBasicMaterial({ color: bright(0x69e7ff, 1.35) });
  const whiteMat = new THREE.MeshBasicMaterial({
    color: bright(0xf4efe4, 0.72),
    transparent: true,
    opacity: 0.3,
  });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.045, 12, 140), limeMat);
  ring1.rotation.set(1.18, 0.25, 0.35);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.82, 0.03, 10, 150), cyanMat);
  ring2.rotation.set(1.02, -0.15, -0.55);
  const ring3 = new THREE.Mesh(new THREE.TorusGeometry(3.36, 0.016, 8, 160), whiteMat);
  ring3.rotation.set(1.27, 0.45, 0.15);
  sculpture.add(ring1, ring2, ring3);

  /* dotted pixel ring ------------------------------------------------------ */
  const pixelTilt = new THREE.Group();
  pixelTilt.rotation.set(1.13, 0.3, 0.26);
  const pixelSpin = new THREE.Group();
  pixelTilt.add(pixelSpin);
  sculpture.add(pixelTilt);
  const pixelColors = [0xd7ff45, 0x69e7ff, 0xff6b4a, 0xf4efe4, 0xa991ff];
  const pixelMats = pixelColors.map((hex) => new THREE.MeshBasicMaterial({ color: bright(hex, 1.15) }));
  const pixelGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
  for (let i = 0; i < 30; i++) {
    const angle = (i / 30) * TAU;
    const cube = new THREE.Mesh(pixelGeo, pixelMats[i % pixelMats.length]);
    cube.position.set(Math.cos(angle) * 3.3, 0, Math.sin(angle) * 3.3);
    cube.rotation.set(i * 0.43, i * 0.61, i * 0.27);
    pixelSpin.add(cube);
  }

  /* platform --------------------------------------------------------------- */
  const platform = new THREE.Group();
  platform.position.y = -2.5;
  sculpture.add(platform);

  const platformMat = new THREE.MeshStandardMaterial({
    color: 0x0f182c,
    metalness: 0.82,
    roughness: 0.32,
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.46, 0.28, 56), platformMat);
  base.position.y = 0;
  const topDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(2.88, 2.88, 0.06, 56),
    new THREE.MeshStandardMaterial({ color: 0x0a1325, metalness: 0.86, roughness: 0.22 })
  );
  topDisc.position.y = 0.17;
  platform.add(base, topDisc);

  const platformRim = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.034, 8, 120), limeMat);
  platformRim.rotation.x = Math.PI / 2;
  platformRim.position.y = 0.21;
  platform.add(platformRim);
  const platformInner = new THREE.Mesh(
    new THREE.TorusGeometry(2.22, 0.018, 8, 110),
    new THREE.MeshBasicMaterial({ color: bright(0x69e7ff, 1.15), transparent: true, opacity: 0.78 })
  );
  platformInner.rotation.x = Math.PI / 2;
  platformInner.position.y = 0.21;
  platform.add(platformInner);

  const tickRing = new THREE.Group();
  tickRing.position.y = 0.215;
  platform.add(tickRing);
  const tickGeo = new THREE.BoxGeometry(0.035, 0.022, 0.22);
  const tickMat = new THREE.MeshBasicMaterial({ color: bright(0x69e7ff, 0.95) });
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * TAU;
    const tick = new THREE.Mesh(tickGeo, tickMat);
    tick.position.set(Math.cos(angle) * 2.58, 0, Math.sin(angle) * 2.58);
    tick.rotation.y = -angle;
    tickRing.add(tick);
  }

  const platformGlow = new THREE.Mesh(
    new THREE.CircleGeometry(3.8, 48),
    new THREE.MeshBasicMaterial({
      map: glowTexture,
      color: 0x1d4652,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  platformGlow.rotation.x = -Math.PI / 2;
  platformGlow.position.y = -0.22;
  platform.add(platformGlow);

  /* miniature ship orbiting the sculpture ---------------------------------- */
  const shipTilt = new THREE.Group();
  shipTilt.rotation.set(1.08, 0.2, 0.32);
  const shipRotor = new THREE.Group();
  shipTilt.add(shipRotor);
  sculpture.add(shipTilt);

  const miniShip = new THREE.Group();
  miniShip.position.set(2.86, 0, 0);
  shipRotor.add(miniShip);

  const miniHull = new THREE.MeshStandardMaterial({ color: 0xf1f4fb, metalness: 0.8, roughness: 0.22 });
  const miniDark = new THREE.MeshStandardMaterial({ color: 0x17223a, metalness: 0.82, roughness: 0.28 });
  const miniAccent = new THREE.MeshBasicMaterial({ color: bright(0x69e7ff, 1.7) });
  {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.42, 4, 8), miniHull);
    body.rotation.x = Math.PI / 2;
    body.scale.set(1, 1, 0.62);
    miniShip.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.36, 8), miniHull);
    nose.rotation.x = -Math.PI / 2;
    nose.scale.z = 0.62;
    nose.position.z = -0.42;
    miniShip.add(nose);
    const wingGeo = new THREE.BoxGeometry(0.4, 0.028, 0.17);
    const wingL = new THREE.Mesh(wingGeo, miniHull);
    wingL.position.set(-0.24, -0.02, 0.12);
    wingL.rotation.z = -0.12;
    const wingR = new THREE.Mesh(wingGeo, miniHull);
    wingR.position.set(0.24, -0.02, 0.12);
    wingR.rotation.z = 0.12;
    miniShip.add(wingL, wingR);
    const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.034, 0.045), miniDark);
    stripeL.position.set(-0.25, -0.02, 0.12);
    const stripeR = stripeL.clone();
    stripeR.position.x = 0.25;
    miniShip.add(stripeL, stripeR);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.2), miniDark);
    fin.position.set(0, 0.12, 0.25);
    miniShip.add(fin);
    const engine = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), miniAccent);
    engine.position.z = 0.37;
    miniShip.add(engine);
  }
  miniShip.scale.setScalar(1.2);

  /* floating little shapes -------------------------------------------------- */
  const floaterDefs = [
    { geo: new THREE.IcosahedronGeometry(0.21, 0), color: 0xff6b4a, radius: 3.7, speed: 0.28, phase: 0.4, baseY: 0.7, amp: 0.42, rotSpeed: 1.05 },
    { geo: new THREE.BoxGeometry(0.25, 0.25, 0.25), color: 0x69e7ff, radius: 3.86, speed: -0.22, phase: 2.1, baseY: -0.55, amp: 0.32, rotSpeed: 0.72 },
    { geo: new THREE.OctahedronGeometry(0.19, 0), color: 0xd7ff45, radius: 3.58, speed: 0.34, phase: 4.0, baseY: 1.25, amp: 0.3, rotSpeed: 1.25 },
    { geo: new THREE.BoxGeometry(0.17, 0.17, 0.17), color: 0xa991ff, radius: 3.8, speed: 0.18, phase: 5.2, baseY: -1.0, amp: 0.36, rotSpeed: 0.88 },
    { geo: new THREE.TetrahedronGeometry(0.22, 0), color: 0xf4efe4, radius: 3.66, speed: -0.3, phase: 1.15, baseY: 0.2, amp: 0.5, rotSpeed: 1.4 },
  ];
  const floaters = floaterDefs.map((def) => {
    const mesh = new THREE.Mesh(
      def.geo,
      new THREE.MeshBasicMaterial({ color: bright(def.color, 1.2), transparent: true, opacity: 0.95 })
    );
    sculpture.add(mesh);
    return { ...def, mesh };
  });

  /* pointer interaction ----------------------------------------------------- */
  const pointer = {
    dragging: false,
    lastX: 0,
    lastY: 0,
    dragYaw: 0,
    dragPitch: 0,
    pointerYaw: 0,
    pointerPitch: 0,
    targetYaw: 0,
    targetPitch: 0,
  };

  wrap.addEventListener('pointerdown', (event) => {
    pointer.dragging = true;
    pointer.lastX = event.clientX;
    pointer.lastY = event.clientY;
    wrap.classList.add('is-dragging');
    try {
      wrap.setPointerCapture(event.pointerId);
    } catch {
      /* not fatal */
    }
  });
  wrap.addEventListener('pointermove', (event) => {
    if (pointer.dragging) {
      const dx = event.clientX - pointer.lastX;
      const dy = event.clientY - pointer.lastY;
      pointer.lastX = event.clientX;
      pointer.lastY = event.clientY;
      pointer.dragYaw += dx * 0.008;
      pointer.dragPitch = clamp(pointer.dragPitch + dy * 0.0045, -0.55, 0.55);
    } else if (event.pointerType === 'mouse') {
      const rect = wrap.getBoundingClientRect();
      pointer.targetYaw = ((event.clientX - rect.left) / rect.width - 0.5) * 0.42;
      pointer.targetPitch = ((event.clientY - rect.top) / rect.height - 0.5) * 0.22;
    }
  });
  const endDrag = (event) => {
    pointer.dragging = false;
    wrap.classList.remove('is-dragging');
    if (event && event.pointerId !== undefined) {
      try {
        wrap.releasePointerCapture(event.pointerId);
      } catch {
        /* not captured */
      }
    }
  };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', endDrag);
  wrap.addEventListener('pointerleave', () => {
    if (!pointer.dragging) {
      pointer.targetYaw = 0;
      pointer.targetPitch = 0;
    }
  });

  /* resize ------------------------------------------------------------------ */
  function resize() {
    const width = wrap.clientWidth || 1;
    const height = wrap.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, width < 420 ? 1.6 : 1.8);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    bloom.strength = width < 420 ? 0.28 : 0.32;
  }

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
  }
  window.addEventListener('resize', resize);
  resize();

  /* animation --------------------------------------------------------------- */
  let active = true;
  let inView = true;
  let lastTime = 0;
  let clock = 0;
  let spinYaw = 0;
  let rafId = null;

  function update(dt, t) {
    const motion = reducedMotion ? 0.28 : 1;
    spinYaw += dt * 0.105 * motion;
    pointer.pointerYaw += (pointer.targetYaw - pointer.pointerYaw) * (1 - Math.exp(-4 * dt));
    pointer.pointerPitch += (pointer.targetPitch - pointer.pointerPitch) * (1 - Math.exp(-4 * dt));
    const yaw = spinYaw + pointer.dragYaw + pointer.pointerYaw;
    const pitch = pointer.dragPitch + pointer.pointerPitch;
    sculpture.rotation.y += (yaw - sculpture.rotation.y) * (1 - Math.exp(-6 * dt));
    sculpture.rotation.x += (pitch - sculpture.rotation.x) * (1 - Math.exp(-6 * dt));
    sculpture.position.y = 0.1 + Math.sin(t * 0.75) * 0.075 * motion;

    coreGroup.rotation.y += dt * 0.36 * motion;
    coreGroup.rotation.x = Math.sin(t * 0.45) * 0.14 * motion;
    coreGroup.position.y = 0.35 + Math.sin(t * 1.05) * 0.06 * motion;
    coreInner.rotation.y -= dt * 0.8 * motion;
    coreGlow.material.opacity = 0.15 + Math.sin(t * 1.4) * 0.025 * motion;

    ring1.rotation.y += dt * 0.16 * motion;
    ring2.rotation.y -= dt * 0.12 * motion;
    ring3.rotation.y += dt * 0.08 * motion;
    pixelSpin.rotation.y += dt * 0.15 * motion;
    tickRing.rotation.y -= dt * 0.06 * motion;
    shipRotor.rotation.y += dt * 0.44 * motion;

    for (const floater of floaters) {
      const angle = floater.phase + t * floater.speed * motion;
      floater.mesh.position.set(
        Math.cos(angle) * floater.radius,
        floater.baseY + Math.sin(t * 0.8 + floater.phase) * floater.amp * motion,
        Math.sin(angle) * floater.radius
      );
      floater.mesh.rotation.x += dt * floater.rotSpeed * motion;
      floater.mesh.rotation.y += dt * floater.rotSpeed * 0.7 * motion;
    }

    starPoints.rotation.y += dt * 0.012 * motion;
    limeLight.intensity = 6 + Math.sin(t * 1.7) * 1.2;
    cyanLight.intensity = 7 + Math.sin(t * 1.3 + 1.1) * 1.2;
    coralLight.intensity = 5 + Math.sin(t * 1.1 + 2.4) * 1.0;
  }

  function frame(now) {
    rafId = window.requestAnimationFrame(frame);
    if (!active || !inView || document.hidden) {
      lastTime = now;
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    clock += dt;
    update(dt, clock);
    composer.render();
  }
  lastTime = performance.now();
  rafId = window.requestAnimationFrame(frame);

  if (typeof IntersectionObserver !== 'undefined') {
    const observer = new IntersectionObserver(
      (entries) => {
        inView = entries.some((entry) => entry.isIntersecting);
      },
      { threshold: 0.02 }
    );
    observer.observe(wrap);
  }

  return {
    setActive(value) {
      active = Boolean(value);
      lastTime = performance.now();
    },
    setInView(value) {
      inView = Boolean(value);
    },
    dispose() {
      window.cancelAnimationFrame(rafId);
    },
  };
}

const EMBEDDED_GAMES = {
  'neon-pinball': {
    dir: 'pinball',
    frameId: 'pinball-frame',
    title: '霓虹弹球 NEON PINBALL — Three.js 3D 弹珠台',
    loadingTitle: '正在给弹珠台上电',
    loadingSub: 'NEON PINBALL · LOADING',
  },
  'sky-stack': {
    dir: 'stack',
    frameId: 'stack-frame',
    title: '叠叠高塔 SKY STACK — Three.js 3D 堆叠游戏',
    loadingTitle: '正在搭起第一块方块',
    loadingSub: 'SKY STACK · LOADING',
  },
};

export function initHub({ game }) {
  mountPixelSprites();

  const hubView = document.getElementById('hub-view');
  const heroVisual = document.getElementById('hero-visual');
  const orbitCanvas = document.getElementById('orbit-canvas');
  const stageWrap = orbitCanvas ? orbitCanvas.closest('.stage-canvas-wrap') : null;
  const dialog = document.getElementById('soon-dialog');
  const soonSprite = document.getElementById('soon-sprite');
  const soonKicker = document.getElementById('soon-kicker');
  const soonTitle = document.getElementById('soon-title');
  const soonEn = document.getElementById('soon-en');
  const soonDesc = document.getElementById('soon-desc');
  const heroPlay = document.getElementById('hero-play');
  const embedView = document.getElementById('embed-view');
  const embedHost = document.getElementById('embed-host');
  const embedLoading = document.getElementById('embed-loading');
  const embedLoadingTitle = document.getElementById('embed-loading-title');
  const embedLoadingSub = document.getElementById('embed-loading-sub');
  const debugEnabled = new URLSearchParams(window.location.search).has('debug');

  let heroStage = null;
  if (orbitCanvas && stageWrap) {
    try {
      heroStage = createHeroStage(orbitCanvas, stageWrap);
    } catch (err) {
      heroVisual.classList.add('no-webgl');
      // eslint-disable-next-line no-console
      console.warn('ORBIT ARCADE: hero WebGL scene unavailable, using CSS fallback.', err);
    }
  }

  let pushedByUs = false;
  let returnFocus = null;
  let embedActive = false;
  let embedRoute = null;
  let embedFrame = null;
  let loadingHideTimer = null;

  function routeFromHash() {
    const match = /^#\/play\/([a-z0-9-]+)$/.exec(window.location.hash);
    if (!match) return null;
    const key = match[1];
    if (key === 'orbit-rush' || EMBEDDED_GAMES[key]) return key;
    return null;
  }

  function hideEmbed() {
    if (!embedView) return;
    embedActive = false;
    embedRoute = null;
    if (loadingHideTimer) {
      window.clearTimeout(loadingHideTimer);
      loadingHideTimer = null;
    }
    embedView.hidden = true;
    embedView.removeAttribute('data-game');
    // Removing the iframe drops its joint session-history entries too, so the
    // browser Back button always returns to the hub instead of stepping
    // through iframe loads.
    if (embedFrame) {
      embedFrame.remove();
      embedFrame = null;
    }
    if (embedLoading) {
      embedLoading.hidden = false;
      embedLoading.classList.remove('is-hiding');
    }
  }

  function showEmbed(route) {
    const def = EMBEDDED_GAMES[route];
    if (!embedView || !embedHost || !def || embedActive) return;
    embedActive = true;
    embedRoute = route;
    embedView.hidden = false;
    embedView.dataset.game = route;
    embedView.setAttribute('aria-label', def.title);
    if (embedLoadingTitle) embedLoadingTitle.textContent = def.loadingTitle;
    if (embedLoadingSub) embedLoadingSub.textContent = def.loadingSub;
    if (embedLoading) {
      embedLoading.hidden = false;
      embedLoading.classList.remove('is-hiding');
    }
    const frame = document.createElement('iframe');
    frame.id = def.frameId;
    frame.className = 'embed-frame';
    frame.title = def.title;
    frame.allow = 'autoplay; fullscreen';
    frame.tabIndex = 0;
    frame.addEventListener('load', () => {
      if (frame !== embedFrame || !embedActive) return;
      if (loadingHideTimer) window.clearTimeout(loadingHideTimer);
      if (embedLoading) embedLoading.classList.add('is-hiding');
      loadingHideTimer = window.setTimeout(() => {
        loadingHideTimer = null;
        if (frame === embedFrame && embedLoading) embedLoading.hidden = true;
      }, 280);
      try {
        frame.focus({ preventScroll: true });
      } catch {
        /* focus is best-effort */
      }
    });
    embedFrame = frame;
    embedHost.replaceChildren(frame);
    frame.src = `./${def.dir}/index.html?embed=1${debugEnabled ? '&debug=1' : ''}`;
  }

  window.addEventListener('message', (event) => {
    if (!embedFrame || !embedFrame.isConnected || !embedActive || event.source !== embedFrame.contentWindow) return;
    if (event.data && event.data.type === 'orbit:exit') closeGame();
  });

  function openSoon(name) {
    const info = PIXEL_GAMES[name];
    if (!info || !dialog) return;
    dialog.style.setProperty('--accent', info.accent);
    dialog.style.setProperty('--accent-soft', info.accentSoft);
    dialog.style.setProperty('--panel', info.panel);
    soonKicker.textContent = `${info.number} / PIXEL PLACEHOLDER`;
    soonTitle.textContent = info.title;
    soonEn.textContent = info.en;
    soonDesc.textContent = info.desc;
    soonSprite.setAttribute('data-sprite', name);
    soonSprite.innerHTML = renderPixelSprite(name);
    dialog.showModal();
    document.body.classList.add('dialog-open');
  }

  function closeSoon() {
    if (dialog && dialog.open) dialog.close();
    document.body.classList.remove('dialog-open');
  }

  function syncRoute() {
    const route = routeFromHash();
    hubView.hidden = Boolean(route);
    document.documentElement.classList.remove('deep-link');
    if (heroStage) heroStage.setActive(!route);
    if (route === 'orbit-rush') {
      closeSoon();
      hideEmbed();
      document.body.classList.add('in-game');
      if (!game.isActive()) game.enter();
    } else if (route && EMBEDDED_GAMES[route]) {
      closeSoon();
      if (game.isActive()) game.leave();
      document.body.classList.add('in-game');
      if (embedRoute !== route || !embedActive) {
        hideEmbed();
        showEmbed(route);
      }
    } else {
      if (game.isActive()) game.leave();
      hideEmbed();
      document.body.classList.remove('in-game');
      if (returnFocus && returnFocus.isConnected) {
        returnFocus.focus({ preventScroll: true });
      }
      returnFocus = null;
    }
  }

  function openGame(route = 'orbit-rush') {
    const target = route === 'orbit-rush' || EMBEDDED_GAMES[route] ? route : 'orbit-rush';
    const targetHash = `#/play/${target}`;
    closeSoon();
    if (window.location.hash === targetHash) {
      if (routeFromHash() !== target) syncRoute();
      return;
    }
    if (
      document.activeElement instanceof HTMLElement &&
      !document.activeElement.closest('dialog')
    ) {
      returnFocus = document.activeElement;
    } else {
      returnFocus = null;
    }
    window.history.pushState({ orbit: 'game', game: target }, '', targetHash);
    pushedByUs = true;
    syncRoute();
  }

  function closeGame() {
    if (pushedByUs) {
      pushedByUs = false;
      window.history.back();
      return;
    }
    const base = window.location.pathname + window.location.search;
    window.history.replaceState(null, '', `${base}#games`);
    syncRoute();
    window.setTimeout(() => {
      const games = document.getElementById('games');
      if (games) games.scrollIntoView({ block: 'start' });
    }, 0);
  }

  if (dialog) {
    dialog.addEventListener('close', () => {
      document.body.classList.remove('dialog-open');
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeSoon();
    });
    document.getElementById('soon-close').addEventListener('click', closeSoon);
    document.getElementById('soon-dismiss').addEventListener('click', closeSoon);
    document.getElementById('soon-play').addEventListener('click', () => {
      closeSoon();
      openGame('orbit-rush');
    });
  }

  document.querySelectorAll('[data-open-soon]').forEach((button) => {
    button.addEventListener('click', () => openSoon(button.getAttribute('data-open-soon')));
  });
  document.querySelectorAll('[data-open-game]').forEach((button) => {
    button.addEventListener('click', () => openGame(button.getAttribute('data-open-game')));
  });
  if (heroPlay) heroPlay.addEventListener('click', () => openGame('orbit-rush'));

  window.addEventListener('popstate', () => {
    pushedByUs = false;
    syncRoute();
  });
  window.addEventListener('hashchange', syncRoute);

  return { syncRoute, openGame, closeGame };
}
