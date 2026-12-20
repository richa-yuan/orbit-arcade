import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

import { createAudio } from './audio.js';
import {
  ARC_CZ,
  ARC_R,
  BALL_R,
  BALL_SAVE_TIME,
  BUMPER_DEFS,
  DRAIN_Z,
  FIXED,
  FLIPPER_ACTIVE,
  FLIPPER_LENGTH,
  FLIPPER_LEFT_X,
  FLIPPER_PIVOT_Z,
  FLIPPER_REST,
  FLIPPER_RIGHT_X,
  GRAVITY,
  INNER_R,
  KICK_PAD,
  LANE_BOTTOM_Z,
  LANE_LETTERS,
  LANE_X,
  LANE_Z,
  MAX_SPEED,
  OUTER_X,
  PLAYFIELD_TEXTURE,
  POST_DEFS,
  READY_Z,
  SLING_DEFS,
  SPINNER_X,
  SPINNER_Z,
  TARGET_CENTERS,
  TARGET_HALF,
  TARGET_Z,
  WALL_R,
  arcPoint,
} from './layout.js';
import {
  makeGlowTexture,
  makeLaneTexture,
  makePlayfieldTexture,
  makeSkyTexture,
  makeSlingDecalTexture,
  makeSpinnerTexture,
  makeTargetTexture,
} from './textures.js';

// ---------------------------------------------------------------------------
// Globals & tiny helpers
// ---------------------------------------------------------------------------

const audio = createAudio();
const $ = (id) => document.getElementById(id);

const WHITE = new THREE.Color(0xffffff);
const CAM = {
  base: new THREE.Vector3(0, 28.4, 19.2),
  target: new THREE.Vector3(0, -0.3, 0.55),
  fov: 35,
};

let renderer = null;
let scene = null;
let camera = null;
let composer = null;
let bloomPass = null;
let glowTex = null;
let skyTex = null;
let cameraFit = 1;
let baseBloom = 0.82;
let bloomPulse = 0;
let shake = 0;
let accumulator = 0;
let lastFrame = 0;
let elapsed = 0;
let resizeRaf = 0;
let highScore = 0;
let muted = false;
let touchMode = false;
let particleCursor = 0;

const MAX_PARTICLES = 200;
const particles = [];
const trailHistory = [];
const pointer = { nx: 0, ny: 0 };

const camPos = new THREE.Vector3().copy(CAM.base);
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpAxis = new THREE.Vector3();
const tmpColor = new THREE.Color();

const ui = {};
const refs = {
  bumpers: [],
  slings: [],
  targets: [],
  lanes: [],
  orbitLamps: [],
  flippers: [],
};

const world = {
  segments: [],
  circles: [],
  flippers: [],
  targets: [],
  lanes: [],
  slings: [],
};

const ball = {
  x: LANE_X,
  z: READY_Z,
  prevZ: READY_Z,
  vx: 0,
  vz: 0,
  inPlay: false,
  ready: true,
  visible: true,
};

const game = {
  state: 'menu',
  score: 0,
  ballsLeft: 3,
  ballNumber: 1,
  multiplier: 1,
  bestMultiplier: 1,
  ballSave: 0,
  charging: false,
  charge: 0,
  targetsCleared: 0,
  lanes: [false, false, false, false],
  laneResetTimer: 0,
  targetResetTimer: 0,
  kickback: true,
  nudges: 3,
  nudgeCooldownUntil: 0,
  pendingServe: 0,
  pendingGameOver: false,
  orbitArmed: false,
  orbitLit: [false, false, false],
  nextSpinTime: 0,
  worldTime: 0,
  launchPower: 0,
  stuckTime: 0,
  stuckNudges: 0,
  flipperContact: false,
  stats: { bumpers: 0, targets: 0, slings: 0, launches: 0 },
  recordAtStart: 0,
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const rand = (a, b) => a + Math.random() * (b - a);

function setText(el, value) {
  if (el && el.textContent !== value) el.textContent = value;
}

function formatScore(value, pad = false) {
  let s = String(Math.max(0, Math.round(value)));
  if (pad) s = s.padStart(7, '0');
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function pulseClass(el, cls, duration = 420) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  const key = `_pulse_${cls}`;
  clearTimeout(el[key]);
  el[key] = setTimeout(() => el.classList.remove(cls), duration);
}

function addShake(amount) {
  shake = Math.min(0.55, Math.max(shake, amount));
}

function requestResize() {
  if (resizeRaf) return;
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    resize();
  });
}

function resize() {
  if (!renderer) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  touchMode = window.matchMedia('(pointer: coarse), (max-width: 900px)').matches;
  const dpr = Math.min(window.devicePixelRatio || 1, touchMode ? 1.4 : 1.75);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  if (composer) {
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
  }
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const d0 = CAM.base.distanceTo(CAM.target);
  const halfFov = THREE.MathUtils.degToRad(CAM.fov / 2);
  const visibleWidth = 2 * d0 * Math.tan(halfFov) * camera.aspect;
  cameraFit = Math.max(1, 11.75 / visibleWidth);
  baseBloom = touchMode ? 0.56 : 0.7;
}

// ---------------------------------------------------------------------------
// Renderer, environment map, lighting
// ---------------------------------------------------------------------------

function createEnvironmentScene() {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x02030b);
  const addPanel = (color, intensity, w, h, pos, rot) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    env.add(mesh);
  };
  addPanel(0x86dfff, 3.0, 16, 12, [0, 10, 0], [Math.PI / 2, 0, 0]);
  addPanel(0x3fd9ff, 3.2, 10, 13, [-10, 4, 0], [0, Math.PI / 2, 0]);
  addPanel(0xff58d8, 3.2, 10, 13, [10, 4, 0], [0, -Math.PI / 2, 0]);
  addPanel(0x6b5cff, 2.6, 16, 11, [0, 4, -10], [0, 0, 0]);
  addPanel(0x285bff, 2.3, 15, 9, [0, 2, 12], [0, Math.PI, 0]);
  addPanel(0xffffff, 5, 1.1, 12, [-5, 7, 3], [0, Math.PI / 2, 0]);
  addPanel(0x9ff6ff, 4.5, 1.0, 10, [5, 6, -2], [0, -Math.PI / 2, 0]);
  addPanel(0xffb3eb, 3.8, 13, 0.8, [0, 9, -5], [Math.PI / 2, 0, 0]);
  return env;
}

function initRenderer() {
  const canvas = $('scene');
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x050611, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x050611, 0.0085);

  camera = new THREE.PerspectiveCamera(CAM.fov, 1, 0.1, 170);
  camPos.copy(CAM.base);
  camera.position.copy(camPos);
  camera.lookAt(CAM.target);

  glowTex = makeGlowTexture();
  skyTex = makeSkyTexture();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = createEnvironmentScene();
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.28;
  pmrem.dispose();

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.5, 0.72);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  resize();
}

function addLights() {
  scene.add(new THREE.HemisphereLight(0x8dbbff, 0x160b32, 0.38));

  const key = new THREE.DirectionalLight(0xc8e3ff, 1.0);
  key.position.set(-7, 16, 9);
  scene.add(key);

  const rim = new THREE.DirectionalLight(0xff6ed9, 0.4);
  rim.position.set(9, 8, -8);
  scene.add(rim);

  const cyanPt = new THREE.PointLight(0x52dfff, 5, 18, 2);
  cyanPt.position.set(-3.7, 3.2, -2.5);
  scene.add(cyanPt);

  const pinkPt = new THREE.PointLight(0xff5ddb, 5, 18, 2);
  pinkPt.position.set(3.4, 3.0, 4.5);
  scene.add(pinkPt);

  const goldPt = new THREE.PointLight(0xffd577, 2.5, 13, 2);
  goldPt.position.set(4.0, 1.8, 8.0);
  scene.add(goldPt);
}

// ---------------------------------------------------------------------------
// Scene dressing
// ---------------------------------------------------------------------------

function addSkyAndStars() {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(85, 32, 16),
    new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  sky.rotation.y = 1.2;
  scene.add(sky);
  refs.sky = sky;

  const starGroup = new THREE.Group();
  const makeStars = (count, size, opacity, seedBase) => {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    let seed = seedBase;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let placed = 0;
    let guard = 0;
    while (placed < count && guard < count * 6) {
      guard++;
      const x = rand(-50, 50);
      const y = rand(-8, 36);
      const z = rand(-55, 24);
      if (Math.hypot(x, y - 25, z - 18) < 9) continue;
      pos[placed * 3] = x;
      pos[placed * 3 + 1] = y;
      pos[placed * 3 + 2] = z;
      const tint = rnd();
      const bright = 0.55 + rnd() * 0.45;
      if (tint > 0.72) {
        col[placed * 3] = bright;
        col[placed * 3 + 1] = 0.62 * bright;
        col[placed * 3 + 2] = 0.95 * bright;
      } else if (tint > 0.4) {
        col[placed * 3] = 0.48 * bright;
        col[placed * 3 + 1] = 0.86 * bright;
        col[placed * 3 + 2] = bright;
      } else {
        col[placed * 3] = 0.86 * bright;
        col[placed * 3 + 1] = 0.92 * bright;
        col[placed * 3 + 2] = bright;
      }
      placed++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({
      size,
      map: glowTex,
      transparent: true,
      opacity,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      sizeAttenuation: true,
      fog: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    starGroup.add(pts);
  };
  makeStars(520, 0.26, 0.82, 4242);
  makeStars(90, 0.62, 0.95, 9991);
  scene.add(starGroup);
  refs.stars = starGroup;

  const nebula = new THREE.Group();
  const addNebula = (color, x, y, z, scale, opacity) => {
    const mat = new THREE.SpriteMaterial({
      map: glowTex,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(scale, scale * 0.72, 1);
    nebula.add(sp);
  };
  addNebula(0x3a77ff, -18, 7, -21, 36, 0.28);
  addNebula(0xff3ecb, 19, 5, -23, 34, 0.22);
  addNebula(0x7858ff, 0, 12, -31, 46, 0.18);
  addNebula(0x25baff, 23, 2, 5, 22, 0.12);
  addNebula(0xff3fbb, -23, 1, 8, 20, 0.1);
  scene.add(nebula);
  refs.nebula = nebula;
}

function addPlatformAndTable() {
  const grid = new THREE.GridHelper(84, 84, 0x2b5ed6, 0x142351);
  grid.position.y = -3.45;
  grid.material.transparent = true;
  grid.material.opacity = 0.27;
  grid.material.depthWrite = false;
  scene.add(grid);
  refs.grid = grid;

  // Floating holo-platform under the cabinet.
  const plat = new THREE.Group();
  plat.position.set(0, -1.62, 0.55);
  plat.scale.set(1, 1, 1.52);
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(7.05, 7.38, 0.34, 96),
    new THREE.MeshStandardMaterial({
      color: 0x070c22,
      metalness: 0.82,
      roughness: 0.3,
      envMapIntensity: 1.2,
    }),
  );
  plat.add(disc);

  const rim1 = new THREE.Mesh(
    new THREE.TorusGeometry(7.08, 0.055, 10, 128),
    new THREE.MeshBasicMaterial({ color: 0x58ddff, toneMapped: false }),
  );
  rim1.rotation.x = Math.PI / 2;
  rim1.position.y = 0.19;
  plat.add(rim1);

  const rim2 = new THREE.Mesh(
    new THREE.TorusGeometry(6.48, 0.03, 8, 128),
    new THREE.MeshBasicMaterial({ color: 0xff5ddb, toneMapped: false }),
  );
  rim2.rotation.x = Math.PI / 2;
  rim2.position.y = 0.2;
  plat.add(rim2);

  const dotGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 12);
  const dotMatCyan = new THREE.MeshBasicMaterial({ color: 0x8ff6ff, toneMapped: false });
  const dotMatPink = new THREE.MeshBasicMaterial({ color: 0xff8be8, toneMapped: false });
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const dot = new THREE.Mesh(dotGeo, i % 2 ? dotMatCyan : dotMatPink);
    dot.position.set(Math.cos(a) * 6.78, 0.22, Math.sin(a) * 6.78);
    plat.add(dot);
  }
  scene.add(plat);

  // Soft light pool beneath the table.
  const underGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(19, 27),
    new THREE.MeshBasicMaterial({
      map: glowTex,
      color: 0x3c5cff,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  underGlow.rotation.x = -Math.PI / 2;
  underGlow.position.set(0, -3.35, 0.55);
  scene.add(underGlow);

  // Main cabinet slab.
  const cabinet = new THREE.Mesh(
    new RoundedBoxGeometry(10.9, 1.05, 21.6, 6, 0.45),
    new THREE.MeshStandardMaterial({
      color: 0x0a1230,
      metalness: 0.86,
      roughness: 0.28,
      envMapIntensity: 1.6,
    }),
  );
  cabinet.position.set(0, -0.58, 0.55);
  scene.add(cabinet);

  // Neon inlays around the cabinet.
  const edgeL = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.07, 20.5),
    new THREE.MeshBasicMaterial({ color: 0x52e8ff, toneMapped: false }),
  );
  edgeL.position.set(-5.24, -0.07, 0.55);
  scene.add(edgeL);

  const edgeR = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.07, 20.5),
    new THREE.MeshBasicMaterial({ color: 0xff58d8, toneMapped: false }),
  );
  edgeR.position.set(5.24, -0.07, 0.55);
  scene.add(edgeR);

  const edgeBack = new THREE.Mesh(
    new THREE.BoxGeometry(10.1, 0.07, 0.06),
    new THREE.MeshBasicMaterial({ color: 0x8b72ff, toneMapped: false }),
  );
  edgeBack.position.set(0, -0.07, -10.24);
  scene.add(edgeBack);

  const edgeFront = new THREE.Mesh(
    new THREE.BoxGeometry(8.7, 0.06, 0.06),
    new THREE.MeshBasicMaterial({ color: 0x7f6aff, toneMapped: false }),
  );
  edgeFront.position.set(0, -0.08, 11.36);
  scene.add(edgeFront);
}

function addPlayfield() {
  const tex = makePlayfieldTexture();
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex,
    roughness: 0.46,
    metalness: 0.22,
    clearcoat: 0.35,
    clearcoatRoughness: 0.34,
    envMapIntensity: 0.3,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: 0.88,
  });
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(PLAYFIELD_TEXTURE.width, PLAYFIELD_TEXTURE.height),
    mat,
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(0, 0.015, 0.55);
  scene.add(plane);
}

function addBar(ax, az, bx, bz, opts = {}) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const width = opts.width ?? 0.22;
  const height = opts.height ?? 0.6;
  const g = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(len + 0.04, height, width),
    opts.bodyMat || refs.wallMat,
  );
  body.position.y = height / 2 + 0.01;
  g.add(body);

  const neon = new THREE.Mesh(
    new THREE.BoxGeometry(len + 0.05, 0.05, opts.neonWidth ?? 0.06),
    new THREE.MeshBasicMaterial({ color: opts.color ?? 0x5feaff, toneMapped: false }),
  );
  neon.position.y = height + 0.035;
  g.add(neon);

  g.position.set((ax + bx) / 2, 0, (az + bz) / 2);
  g.rotation.y = -Math.atan2(dz, dx);
  scene.add(g);
  return g;
}

function addArcTube(radius, color, tubeR, tubeY, neonY, neonR) {
  const pts = [];
  const count = 48;
  for (let i = 0; i <= count; i++) {
    const a = (Math.PI * i) / count;
    pts.push(new THREE.Vector3(radius * Math.cos(a), tubeY, ARC_CZ - radius * Math.sin(a)));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 96, tubeR, 10, false),
    refs.wallMat,
  );
  scene.add(tube);

  const npts = pts.map((p) => new THREE.Vector3(p.x, neonY, p.z));
  const ncurve = new THREE.CatmullRomCurve3(npts);
  const neon = new THREE.Mesh(
    new THREE.TubeGeometry(ncurve, 96, neonR, 8, false),
    new THREE.MeshBasicMaterial({ color, toneMapped: false }),
  );
  scene.add(neon);
}

function addJoint(x, z, color, y = 0.67) {
  const mat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 10), mat);
  dot.position.set(x, y, z);
  scene.add(dot);
}

function addBoundaryVisuals() {
  addBar(-OUTER_X, ARC_CZ, -OUTER_X, 9.9, {
    color: 0x5feaff,
    width: 0.22,
    height: 0.6,
    neonWidth: 0.06,
  });
  addBar(OUTER_X, ARC_CZ, OUTER_X, 9.9, {
    color: 0x5feaff,
    width: 0.22,
    height: 0.6,
    neonWidth: 0.06,
  });
  addBar(INNER_R, ARC_CZ, INNER_R, LANE_BOTTOM_Z, {
    color: 0xff58d8,
    width: 0.22,
    height: 0.6,
    neonWidth: 0.06,
    bodyMat: new THREE.MeshStandardMaterial({
      color: 0x1a1642,
      metalness: 0.82,
      roughness: 0.28,
      envMapIntensity: 0.85,
    }),
  });
  addBar(INNER_R, LANE_BOTTOM_Z, OUTER_X, LANE_BOTTOM_Z, {
    color: 0x6d86ff,
    width: 0.22,
    height: 0.42,
    neonWidth: 0.04,
  });

  addArcTube(OUTER_X, 0x5feaff, 0.115, 0.33, 0.69, 0.037);
  addArcTube(INNER_R, 0x9b7dff, 0.11, 0.31, 0.66, 0.034);

  addJoint(-OUTER_X, ARC_CZ, 0xa7f8ff, 0.69);
  addJoint(OUTER_X, ARC_CZ, 0xa7f8ff, 0.69);
  addJoint(INNER_R, ARC_CZ, 0xff8de8, 0.66);
  addJoint(-INNER_R, ARC_CZ, 0xd6c4ff, 0.66);

  // Little raised chevrons on the launch-lane floor.
  for (const z of [8.25, 7.55, 6.85]) {
    const chev = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color: 0xffdc82, toneMapped: false });
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.055), m);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.055), m);
    a.position.set(-0.14, 0.05, 0.12);
    b.position.set(0.14, 0.05, 0.12);
    a.rotation.y = -0.62;
    b.rotation.y = 0.62;
    chev.add(a, b);
    chev.position.set(LANE_X, 0, z);
    chev.rotation.y = Math.PI;
    scene.add(chev);
  }
}

function addSlingVisuals() {
  const slingDecalTex = makeSlingDecalTexture();
  SLING_DEFS.forEach((def) => {
    const shape = new THREE.Shape();
    def.pts.forEach(([x, z], i) => {
      if (i === 0) shape.moveTo(x, z);
      else shape.lineTo(x, z);
    });
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.46,
      bevelEnabled: true,
      bevelSize: 0.035,
      bevelThickness: 0.035,
      bevelSegments: 2,
      steps: 1,
    });
    geo.rotateX(Math.PI / 2);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(def.color).multiplyScalar(0.24),
      metalness: 0.72,
      roughness: 0.3,
      emissive: def.color,
      emissiveIntensity: 0.22,
      envMapIntensity: 0.75,
    });
    const body = new THREE.Mesh(geo, bodyMat);
    body.position.y = 0.56;
    scene.add(body);

    const decalMat = new THREE.MeshBasicMaterial({
      map: slingDecalTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: def.color,
      toneMapped: false,
    });
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.68), decalMat);
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(def.cx, 0.604, def.cz);
    scene.add(decal);

    const rubberMat = new THREE.MeshBasicMaterial({ color: def.color, toneMapped: false });
    const rubberPts = def.pts.slice(0, 3).map(([x, z]) => new THREE.Vector3(x, 0.62, z));
    const rubberCurve = new THREE.CatmullRomCurve3(rubberPts);
    const rubber = new THREE.Mesh(
      new THREE.TubeGeometry(rubberCurve, 40, 0.058, 8, false),
      rubberMat,
    );
    scene.add(rubber);

    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(def.color).multiplyScalar(0.36),
      toneMapped: false,
    });
    const outerPts = [
      new THREE.Vector3(def.pts[3][0], 0.6, def.pts[3][1]),
      new THREE.Vector3(def.pts[0][0], 0.6, def.pts[0][1]),
    ];
    const outer = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outerPts), 12, 0.035, 6, false),
      outerMat,
    );
    scene.add(outer);

    const outerPts2 = [
      new THREE.Vector3(def.pts[2][0], 0.6, def.pts[2][1]),
      new THREE.Vector3(def.pts[3][0], 0.6, def.pts[3][1]),
    ];
    const outer2 = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outerPts2), 12, 0.035, 6, false),
      outerMat,
    );
    scene.add(outer2);

    refs.slings[def.id] = {
      rubberMat,
      decalMat,
      pulse: 0,
      baseColor: new THREE.Color(def.color),
    };
  });
}

function addGuideVisuals() {
  addBar(-2.75, 5.55, -2.35, 6.5, {
    width: 0.16,
    height: 0.3,
    neonWidth: 0.03,
    color: 0x7e93ff,
  });
  addBar(1.65, 5.55, 1.25, 6.5, {
    width: 0.16,
    height: 0.3,
    neonWidth: 0.03,
    color: 0x7e93ff,
  });
  addBar(-3.72, 5.3, -3.62, 6.65, {
    width: 0.16,
    height: 0.3,
    neonWidth: 0.03,
    color: 0x7e93ff,
  });
  addBar(2.62, 5.3, 2.52, 6.65, {
    width: 0.16,
    height: 0.3,
    neonWidth: 0.03,
    color: 0x7e93ff,
  });

  // Kickback pad in the left outlane.
  const pad = new THREE.Group();
  pad.position.set(KICK_PAD.x, 0, KICK_PAD.z);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.12, 32), refs.wallMat);
  base.position.y = 0.06;
  pad.add(base);

  const padMat = new THREE.MeshBasicMaterial({ color: 0x57f0bc, toneMapped: false });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.08, 32), padMat);
  cap.position.y = 0.15;
  pad.add(cap);

  const ringMat = new THREE.MeshBasicMaterial({ color: 0x9cffe0, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.035, 8, 40), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.17;
  pad.add(ring);

  const glowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0x55f0bd,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), glowMat);
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.13;
  pad.add(glow);

  scene.add(pad);
  refs.kickPad = {
    group: pad,
    capMat: padMat,
    ringMat,
    glowMat,
    pulse: 0,
    baseColor: new THREE.Color(0x57f0bc),
  };
}

function addBumperVisuals() {
  BUMPER_DEFS.forEach((def, i) => {
    const g = new THREE.Group();
    g.position.set(def.x, 0, def.z);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.76, 0.12, 48), refs.wallMat);
    base.position.y = 0.06;
    g.add(base);

    const ringMat = new THREE.MeshBasicMaterial({ color: def.color, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.045, 12, 64), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.14;
    g.add(ring);

    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: def.color,
      transparent: true,
      opacity: 0.33,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.125;
    g.add(glow);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.4, 24), refs.wallMat);
    stem.position.y = 0.32;
    g.add(stem);

    const capGroup = new THREE.Group();
    capGroup.position.y = 0.58;

    const capColor = new THREE.Color(def.color);
    const capMat = new THREE.MeshStandardMaterial({
      color: capColor,
      emissive: def.color,
      emissiveIntensity: 0.32,
      metalness: 0.3,
      roughness: 0.34,
      envMapIntensity: 0.45,
    });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.57, 0.6, 0.2, 48), capMat);
    cap.position.y = 0.12;
    capGroup.add(cap);

    const capTop = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 16), capMat);
    capTop.scale.y = 0.35;
    capTop.position.y = 0.25;
    capGroup.add(capTop);

    const capRingColor = new THREE.Color(def.color).lerp(WHITE, 0.3);
    const capRingMat = new THREE.MeshBasicMaterial({ color: capRingColor, toneMapped: false });
    const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.038, 10, 64), capRingMat);
    capRing.rotation.x = Math.PI / 2;
    capRing.position.y = 0.02;
    capGroup.add(capRing);

    const centerLightMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(def.color).lerp(WHITE, 0.7),
      toneMapped: false,
    });
    const centerLight = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), centerLightMat);
    centerLight.position.y = 0.44;
    capGroup.add(centerLight);

    g.add(capGroup);
    scene.add(g);

    refs.bumpers.push({
      group: g,
      capGroup,
      capMat,
      ringMat,
      capRingMat,
      centerLightMat,
      glowMat,
      pulse: 0,
      baseColor: new THREE.Color(def.color),
      ringColor: new THREE.Color(def.color),
      capRingColor,
    });
  });
}

function addPostVisuals() {
  POST_DEFS.forEach((p) => {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.26, 0.09, 24), refs.wallMat);
    base.position.y = 0.045;
    g.add(base);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.34, 16), refs.wallMat);
    stem.position.y = 0.21;
    g.add(stem);

    const capMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(p.color).lerp(WHITE, 0.2),
      toneMapped: false,
    });
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 14), capMat);
    cap.position.y = 0.43;
    g.add(cap);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, 0.026, 8, 32),
      new THREE.MeshBasicMaterial({ color: p.color, toneMapped: false }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.11;
    g.add(ring);

    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: p.color,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.105;
    g.add(glow);
    scene.add(g);
  });
}

function addTargetVisuals() {
  TARGET_CENTERS.forEach((cx, i) => {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.05, 0.28), refs.wallMat);
    slot.position.set(cx, 0.035, TARGET_Z + 0.02);
    scene.add(slot);

    const slotMat = new THREE.MeshBasicMaterial({ color: 0x5c2358, toneMapped: false });
    const slotBar = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.018, 0.055), slotMat);
    slotBar.position.set(cx, 0.066, TARGET_Z + 0.15);
    scene.add(slotBar);

    const group = new THREE.Group();
    group.position.set(cx, 0, TARGET_Z);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1a1242,
      emissive: 0xff45b7,
      emissiveIntensity: 0.25,
      metalness: 0.35,
      roughness: 0.38,
      envMapIntensity: 0.45,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.48, 0.15), bodyMat);
    body.position.y = 0.34;
    group.add(body);

    const stripMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xff5ddb).lerp(WHITE, 0.15),
      toneMapped: false,
    });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.055, 0.17), stripMat);
    strip.position.y = 0.6;
    group.add(strip);

    const faceMat = new THREE.MeshBasicMaterial({
      map: makeTargetTexture(i),
      toneMapped: false,
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 0.4), faceMat);
    face.position.set(0, 0.34, -0.081);
    face.rotation.y = Math.PI;
    group.add(face);

    scene.add(group);
    refs.targets.push({
      group,
      slotMat,
      stripMat,
      bodyMat,
      pulse: 0,
      dimSlotColor: new THREE.Color(0x5c2358),
      litSlotColor: new THREE.Color(0xff76dd),
      baseColor: new THREE.Color(0xff5ddb),
    });
  });
}

function addLaneVisuals() {
  const textures = LANE_LETTERS.map((letter) => makeLaneTexture(letter));
  TARGET_CENTERS.forEach((cx, i) => {
    const dimColor = new THREE.Color(0x4f79c4).multiplyScalar(0.52);
    const litColor = new THREE.Color(0x9cf8ff);
    const mat = new THREE.MeshBasicMaterial({
      map: textures[i],
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: dimColor.clone(),
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 1.11), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(cx, 0.052, LANE_Z);
    scene.add(mesh);

    const lampMat = new THREE.MeshBasicMaterial({ color: dimColor.clone(), toneMapped: false });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.085, 16), lampMat);
    lamp.position.set(cx, 0.075, LANE_Z - 0.62);
    scene.add(lamp);

    refs.lanes.push({
      mesh,
      mat,
      lamp,
      lampMat,
      pulse: 0,
      dimColor,
      litColor,
    });
  });
}

function addOrbitLamps() {
  const angles = [1.02, Math.PI / 2, 2.12];
  angles.forEach((a) => {
    const p = arcPoint(OUTER_X, a);
    const dimColor = new THREE.Color(0x8ff5ff).multiplyScalar(0.22);
    const litColor = new THREE.Color(0xa6fbff);
    const mat = new THREE.MeshBasicMaterial({ color: dimColor.clone(), toneMapped: false });
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), mat);
    orb.position.set(p.x, 0.83, p.z);
    scene.add(orb);

    const base = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 24), refs.wallMat);
    base.rotation.x = Math.PI / 2;
    base.position.set(p.x, 0.73, p.z);
    scene.add(base);

    refs.orbitLamps.push({ orb, mat, pulse: 0, dimColor, litColor });
  });
}

function addSpinnerVisual() {
  const decalMat = new THREE.MeshBasicMaterial({
    map: makeSpinnerTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color(0x59d4ff).multiplyScalar(0.72),
    toneMapped: false,
  });
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(2.72, 2.72), decalMat);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(SPINNER_X, 0.05, SPINNER_Z);
  scene.add(decal);

  const group = new THREE.Group();
  group.position.set(SPINNER_X, 0.72, SPINNER_Z);

  const matA = new THREE.MeshBasicMaterial({
    color: 0x6fefff,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const matB = new THREE.MeshBasicMaterial({
    color: 0xff6ee0,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const bladeA = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.035, 0.14), matA);
  const bladeB = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.035, 0.14), matB);
  bladeB.rotation.y = Math.PI / 2;
  group.add(bladeA, bladeB);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 12, 8),
      i % 2 ? matB : matA,
    );
    dot.position.set(Math.cos(a) * 0.98, 0, Math.sin(a) * 0.98);
    group.add(dot);
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.1, 24), refs.wallMat);
  hub.position.y = -0.02;
  group.add(hub);
  const hubGlowMat = new THREE.MeshBasicMaterial({ color: 0xe8fdff, toneMapped: false });
  const hubGlow = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 10), hubGlowMat);
  hubGlow.position.y = 0.05;
  group.add(hubGlow);

  scene.add(group);
  refs.spinner = {
    group,
    speed: 0,
    pulse: 0,
    matA,
    matB,
    hubGlowMat,
    decalMat,
    baseA: new THREE.Color(0x6fefff),
    baseB: new THREE.Color(0xff6ee0),
    baseDecal: new THREE.Color(0x59d4ff).multiplyScalar(0.72),
  };
}

function addPlungerVisual() {
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x273c7c,
    metalness: 0.9,
    roughness: 0.22,
    emissive: 0x0e1e54,
    emissiveIntensity: 0.45,
    envMapIntensity: 1.0,
  });
  const cyanGlow = new THREE.MeshBasicMaterial({ color: 0x6ff5ff, toneMapped: false });
  const y = 0.37;

  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 24), metalMat);
  tip.rotation.x = Math.PI / 2;
  tip.position.set(LANE_X, y, 9.6);
  scene.add(tip);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 24), cyanGlow);
  cap.rotation.x = Math.PI / 2;
  cap.position.set(LANE_X, y, 9.5);
  scene.add(cap);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.03, 8, 32), cyanGlow);
  ring.position.set(LANE_X, y, 9.59);
  scene.add(ring);

  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.9, 12), metalMat);
  rod.rotation.x = Math.PI / 2;
  rod.position.set(LANE_X, y, 10.2);
  scene.add(rod);

  const helixPts = [];
  for (let i = 0; i <= 96; i++) {
    const t = i / 96;
    const a = t * Math.PI * 2 * 6.5;
    helixPts.push(new THREE.Vector3(Math.cos(a) * 0.15, Math.sin(a) * 0.15, -t * 0.74));
  }
  const spring = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPts), 140, 0.024, 6, false),
    new THREE.MeshStandardMaterial({
      color: 0x7e9ae0,
      metalness: 0.9,
      roughness: 0.24,
      emissive: 0x1f3170,
      emissiveIntensity: 0.55,
      envMapIntensity: 1.0,
    }),
  );
  spring.position.set(LANE_X, y, 10.44);
  scene.add(spring);

  refs.plunger = { tip, cap, ring, rod, spring, offset: 0 };
}

function addBallVisual() {
  const group = new THREE.Group();
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf3ff,
    metalness: 1.0,
    roughness: 0.065,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 4.2,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 28), mat);
  group.add(sphere);

  const glowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0x78ddff,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const glow = new THREE.Sprite(glowMat);
  glow.scale.set(1.25, 1.25, 1);
  group.add(glow);

  const light = new THREE.PointLight(0x8fe6ff, 7, 4.5, 2);
  light.position.set(0, 0.25, 0);
  group.add(light);

  group.position.set(ball.x, BALL_R + 0.02, ball.z);
  scene.add(group);
  refs.ballGroup = group;
  refs.ballMesh = sphere;
  refs.ballGlow = glow;
  refs.ballGlowMat = glowMat;
  refs.ballLight = light;

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.35, 24),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(ball.x, 0.036, ball.z);
  scene.add(shadow);
  refs.ballShadow = shadow;

  const count = 22;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3 + 1] = -100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const trailMat = new THREE.PointsMaterial({
    size: 0.27,
    map: glowTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    sizeAttenuation: true,
  });
  const trail = new THREE.Points(geo, trailMat);
  trail.frustumCulled = false;
  scene.add(trail);
  refs.ballTrail = { points: trail, geo, count };
}

function addParticles() {
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    positions[i * 3 + 1] = -100;
    particles.push({
      x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, r: 0, g: 0, b: 0,
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.33,
    map: glowTex,
    vertexColors: true,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  refs.particlePoints = points;
  refs.particleGeo = geo;
}

function burst(x, z, colorHex, count = 10, power = 4, y = 0.72) {
  tmpColor.set(colorHex);
  for (let n = 0; n < count; n++) {
    const p = particles[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;
    const angle = Math.random() * Math.PI * 2;
    const speed = (0.35 + Math.random()) * power;
    p.x = x + (Math.random() - 0.5) * 0.22;
    p.y = y + Math.random() * 0.25;
    p.z = z + (Math.random() - 0.5) * 0.22;
    p.vx = Math.cos(angle) * speed;
    p.vz = Math.sin(angle) * speed * 0.85;
    p.vy = 1.2 + Math.random() * power * 0.85;
    p.life = 0.45 + Math.random() * 0.45;
    p.maxLife = p.life;
    const tint = 0.72 + Math.random() * 0.5;
    p.r = tmpColor.r * tint;
    p.g = tmpColor.g * tint;
    p.b = tmpColor.b * tint;
  }
}

function initSceneContent() {
  refs.wallMat = new THREE.MeshStandardMaterial({
    color: 0x0c1538,
    metalness: 0.84,
    roughness: 0.28,
    envMapIntensity: 1.5,
  });

  addLights();
  addSkyAndStars();
  addPlatformAndTable();
  addPlayfield();
  addBoundaryVisuals();
  addSlingVisuals();
  addGuideVisuals();
  addBumperVisuals();
  addPostVisuals();
  addTargetVisuals();
  addLaneVisuals();
  addOrbitLamps();
  addSpinnerVisual();
  addPlungerVisual();
  addBallVisual();
  addParticles();
  resize();
}

// ---------------------------------------------------------------------------
// Physics world
// ---------------------------------------------------------------------------

function addSegment(ax, az, bx, bz, opts = {}) {
  const s = {
    ax, az, bx, bz,
    r: WALL_R,
    e: 0.58,
    enabled: true,
    kind: 'wall',
    lastHit: -99,
    ...opts,
  };
  world.segments.push(s);
  return s;
}

function addCircle(x, z, r, opts = {}) {
  const c = {
    x, z, r,
    e: 0.82,
    kind: 'post',
    kick: 0,
    cooldown: 0.1,
    lastHit: -99,
    ...opts,
  };
  world.circles.push(c);
  return c;
}

function initPhysics() {
  world.segments.length = 0;
  world.circles.length = 0;
  world.flippers.length = 0;
  world.targets.length = 0;
  world.lanes.length = 0;
  world.slings.length = 0;

  // Straight cabinet & launch lane walls.
  addSegment(-OUTER_X, ARC_CZ, -OUTER_X, 9.9, { r: WALL_R, e: 0.56 });
  addSegment(OUTER_X, ARC_CZ, OUTER_X, 9.9, { r: WALL_R, e: 0.56 });
  addSegment(INNER_R, ARC_CZ, INNER_R, LANE_BOTTOM_Z, { r: WALL_R, e: 0.56 });
  addSegment(INNER_R, LANE_BOTTOM_Z, OUTER_X, LANE_BOTTOM_Z, { r: WALL_R, e: 0.42 });

  // Top orbit: outer wall and inner rail.
  const outerN = 56;
  for (let i = 0; i < outerN; i++) {
    const a0 = (Math.PI * i) / outerN;
    const a1 = (Math.PI * (i + 1)) / outerN;
    const p0 = arcPoint(OUTER_X, a0);
    const p1 = arcPoint(OUTER_X, a1);
    addSegment(p0.x, p0.z, p1.x, p1.z, { r: ARC_R, e: 0.6, kind: 'arc' });
  }
  const innerN = 48;
  for (let i = 0; i < innerN; i++) {
    const a0 = (Math.PI * i) / innerN;
    const a1 = (Math.PI * (i + 1)) / innerN;
    const p0 = arcPoint(INNER_R, a0);
    const p1 = arcPoint(INNER_R, a1);
    addSegment(p0.x, p0.z, p1.x, p1.z, { r: ARC_R, e: 0.6, kind: 'arc' });
  }

  // Slingshot triangles.
  SLING_DEFS.forEach((def) => {
    world.slings.push({ id: def.id, pulse: 0, lastHit: -99 });
    const p = def.pts;
    addSegment(p[0][0], p[0][1], p[1][0], p[1][1], {
      r: 0.11, e: 0.74, kind: 'sling', slingId: def.id, kick: 8.6,
    });
    addSegment(p[1][0], p[1][1], p[2][0], p[2][1], {
      r: 0.11, e: 0.74, kind: 'sling', slingId: def.id, kick: 8.6,
    });
    addSegment(p[2][0], p[2][1], p[3][0], p[3][1], { r: 0.1, e: 0.52 });
    addSegment(p[3][0], p[3][1], p[0][0], p[0][1], { r: 0.1, e: 0.52 });
  });

  // Inlane guides & outlane dividers.
  addSegment(-2.75, 5.55, -2.35, 6.5, { r: 0.075, e: 0.5, kind: 'guide' });
  addSegment(1.65, 5.55, 1.25, 6.5, { r: 0.075, e: 0.5, kind: 'guide' });
  addSegment(-3.72, 5.3, -3.62, 6.65, { r: 0.075, e: 0.58, kind: 'guide' });
  addSegment(2.62, 5.3, 2.52, 6.65, { r: 0.075, e: 0.58, kind: 'guide' });

  // Pop bumpers.
  BUMPER_DEFS.forEach((b, i) => {
    addCircle(b.x, b.z, 0.56, {
      kind: 'bumper', e: 0.82, kick: 5.8, cooldown: 0.1, index: i,
    });
  });

  // Rubber posts.
  POST_DEFS.forEach((p) => addCircle(p.x, p.z, 0.15, { kind: 'post', e: 0.86 }));

  // Drop targets.
  TARGET_CENTERS.forEach((cx, i) => {
    const seg = addSegment(cx - TARGET_HALF, TARGET_Z, cx + TARGET_HALF, TARGET_Z, {
      r: 0.1, e: 0.5, kind: 'target', targetIndex: i, enabled: false,
    });
    world.targets.push({
      index: i, x: cx, z: TARGET_Z, half: TARGET_HALF, seg,
      state: 'up', progress: 1, dropped: false,
    });
  });

  // Flippers.
  world.flippers.push({
    side: -1,
    px: FLIPPER_LEFT_X,
    pz: FLIPPER_PIVOT_Z,
    len: FLIPPER_LENGTH,
    rest: FLIPPER_REST,
    active: FLIPPER_ACTIVE,
    angle: FLIPPER_REST,
    omega: 0,
    pressed: false,
    rStart: 0.19,
    rEnd: 0.105,
  });
  world.flippers.push({
    side: 1,
    px: FLIPPER_RIGHT_X,
    pz: FLIPPER_PIVOT_Z,
    len: FLIPPER_LENGTH,
    rest: Math.PI - FLIPPER_REST,
    active: Math.PI - FLIPPER_ACTIVE,
    angle: Math.PI - FLIPPER_REST,
    omega: 0,
    pressed: false,
    rStart: 0.19,
    rEnd: 0.105,
  });

  // Rollover lane sensors.
  TARGET_CENTERS.forEach((cx, i) => {
    world.lanes.push({
      index: i, x: cx, z: LANE_Z, hx: 0.36, hz: 0.46, inside: false, pulse: 0,
    });
  });
}

function addFlipperVisuals() {
  world.flippers.forEach((f) => {
    const sideColor = f.side < 0 ? 0x59eaff : 0xff5ddb;
    const group = new THREE.Group();
    group.position.set(f.px, 0.1, f.pz);

    const r0 = 0.24;
    const r1 = 0.1;
    const L = f.len;
    const shape = new THREE.Shape();
    shape.moveTo(0, -r0);
    shape.lineTo(L, -r1);
    shape.absarc(L, 0, r1, -Math.PI / 2, Math.PI / 2, false);
    shape.lineTo(0, r0);
    shape.absarc(0, 0, r0, Math.PI / 2, Math.PI * 1.5, false);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.26,
      bevelEnabled: true,
      bevelSize: 0.025,
      bevelThickness: 0.025,
      bevelSegments: 2,
      steps: 1,
    });
    geo.rotateX(-Math.PI / 2);
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xe7f2ff,
      metalness: 0.55,
      roughness: 0.2,
      clearcoat: 0.7,
      clearcoatRoughness: 0.15,
      emissive: sideColor,
      emissiveIntensity: 0.14,
      envMapIntensity: 1.8,
    });
    const body = new THREE.Mesh(geo, bodyMat);
    group.add(body);

    const stripMat = new THREE.MeshBasicMaterial({ color: sideColor, toneMapped: false });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(L - 0.18, 0.028, 0.045), stripMat);
    strip.position.set(L / 2 + 0.04, 0.3, 0);
    group.add(strip);

    const pivot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.25, 0.36, 32),
      refs.wallMat,
    );
    pivot.position.y = 0.18;
    group.add(pivot);

    const ringMat = new THREE.MeshBasicMaterial({ color: sideColor, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.032, 8, 36), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.37;
    group.add(ring);

    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      color: sideColor,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(L + 1.1, 1.2), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(L * 0.45, 0.015, 0);
    group.add(glow);

    group.rotation.y = -f.angle;
    scene.add(group);
    refs.flippers.push({
      group,
      bodyMat,
      stripMat,
      ringMat,
      baseColor: new THREE.Color(sideColor),
    });
  });
}

// ---------------------------------------------------------------------------
// UI cache, overlays, HUD
// ---------------------------------------------------------------------------

function cacheUI() {
  Object.assign(ui, {
    scoreValue: $('score-value'),
    bestValue: $('best-value'),
    ballLabel: $('ball-label'),
    btnSound: $('btn-sound'),
    btnPause: $('btn-pause'),
    btnExit: $('btn-exit'),
    btnExitMenu: $('btn-exit-menu'),
    btnExitPause: $('btn-exit-pause'),
    targetCount: $('target-count'),
    shieldValue: $('shield-value'),
    multiplierBadge: $('multiplier-badge'),
    multiplierValue: $('multiplier-value'),
    kickStatus: $('kick-status'),
    kickText: $('kick-text'),
    chargePanel: $('charge-panel'),
    chargeValue: $('charge-value'),
    chargeFill: $('charge-fill'),
    chargeHint: $('charge-hint'),
    btnNudge: $('btn-nudge'),
    nudgeCount: $('nudge-count'),
    btnNudgeTouch: $('btn-nudge-touch'),
    nudgeCountTouch: $('nudge-count-touch'),
    touchLeft: $('touch-left'),
    touchRight: $('touch-right'),
    touchLaunch: $('touch-launch'),
    toastStack: $('toast-stack'),
    fxLayer: $('fx-layer'),
    menuOverlay: $('menu-overlay'),
    pauseOverlay: $('pause-overlay'),
    gameoverOverlay: $('gameover-overlay'),
    btnStart: $('btn-start'),
    btnResume: $('btn-resume'),
    btnRestartPause: $('btn-restart-pause'),
    btnAgain: $('btn-again'),
    btnHome: $('btn-home'),
    menuBest: $('menu-best'),
    recordBadge: $('record-badge'),
    finalScore: $('final-score'),
    finalBest: $('final-best'),
    finalMultiplier: $('final-multiplier'),
    finalBumpers: $('final-bumpers'),
    finalTargets: $('final-targets'),
    webglError: $('webgl-error'),
  });
  ui.novaDots = Array.from(document.querySelectorAll('#neon-dots i'));
  ui.targetBars = Array.from(document.querySelectorAll('#target-bars i'));
  ui.ballPips = Array.from(document.querySelectorAll('#ball-pips i'));
}

function loadPrefs() {
  try {
    highScore = parseInt(window.localStorage.getItem('orbit-arcade.neon-pinball.best') || '0', 10) || 0;
    muted = window.localStorage.getItem('orbit-arcade.muted') === '1';
  } catch (err) {
    highScore = 0;
    muted = false;
  }
}

function savePrefs() {
  try {
    window.localStorage.setItem('orbit-arcade.neon-pinball.best', String(Math.round(highScore)));
    window.localStorage.setItem('orbit-arcade.muted', muted ? '1' : '0');
  } catch (err) {
    // private browsing can block localStorage; the game still works.
  }
}

function applyPrefsToUI() {
  audio.setMuted(muted);
  ui.btnSound.classList.toggle('muted', muted);
  ui.btnSound.setAttribute('aria-label', muted ? '开启声音' : '静音');
  setText(ui.bestValue, formatScore(highScore));
  setText(ui.menuBest, formatScore(highScore));
}

function toggleMute() {
  muted = !muted;
  audio.setMuted(muted);
  ui.btnSound.classList.toggle('muted', muted);
  ui.btnSound.setAttribute('aria-label', muted ? '开启声音' : '静音');
  savePrefs();
  if (!muted) audio.click();
}

function exitToHub() {
  savePrefs();
  audio.click();
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'orbit:exit', game: 'neon-pinball' }, '*');
  } else {
    window.location.href = '../index.html#games';
  }
}

function setOverlay(which) {
  ui.menuOverlay.classList.toggle('hidden', which !== 'menu');
  ui.pauseOverlay.classList.toggle('hidden', which !== 'pause');
  ui.gameoverOverlay.classList.toggle('hidden', which !== 'gameover');
}

function showToast(text, tone = 'cyan') {
  const el = document.createElement('div');
  el.className = `toast ${tone}`;
  el.textContent = text;
  while (ui.toastStack.children.length >= 3) {
    ui.toastStack.firstElementChild.remove();
  }
  ui.toastStack.appendChild(el);
  window.setTimeout(() => el.remove(), 2150);
}

function spawnPopup(x, y, z, text, color = 'cyan') {
  if (!camera) return;
  camera.updateMatrixWorld();
  tmpV.set(x, y, z).project(camera);
  if (tmpV.z > 1 || tmpV.z < -1) return;
  const sx = (tmpV.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-tmpV.y * 0.5 + 0.5) * window.innerHeight;
  if (sx < -50 || sx > window.innerWidth + 50 || sy < -40 || sy > window.innerHeight + 40) return;
  const el = document.createElement('div');
  el.className = `score-pop ${color}`;
  el.textContent = text;
  el.style.left = `${sx.toFixed(1)}px`;
  el.style.top = `${sy.toFixed(1)}px`;
  ui.fxLayer.appendChild(el);
  window.setTimeout(() => el.remove(), 1050);
}

function updateShieldUI() {
  let text = '待发射';
  let cls = 'ready';
  if (game.state === 'menu') {
    text = '待发射';
    cls = 'ready';
  } else if (game.state === 'gameover') {
    text = '已结束';
    cls = '';
  } else if (game.ballSave > 0) {
    text = `护盾 ${game.ballSave.toFixed(1)}s`;
    cls = '';
  } else if (game.charging) {
    text = '蓄能中';
    cls = 'ready';
  } else if (ball.ready) {
    text = '待发射';
    cls = 'ready';
  } else if (ball.inPlay) {
    text = '已失效';
    cls = 'expired';
  } else {
    text = '下一球';
    cls = '';
  }
  setText(ui.shieldValue, text);
  ui.shieldValue.classList.toggle('expired', cls === 'expired');
  ui.shieldValue.classList.toggle('ready', cls === 'ready');
}

function updateChargeUI() {
  const readyToLaunch = game.state === 'playing' && game.pendingServe <= 0 && (ball.ready || game.charging);
  ui.chargePanel.classList.toggle('show', readyToLaunch);
  ui.chargePanel.classList.toggle('charging', game.charging);
  const c = clamp(game.charge, 0, 1);
  ui.chargeFill.style.transform = `scaleX(${c.toFixed(3)})`;
  setText(ui.chargeValue, `${Math.round(c * 100)}%`);
  const hint = game.charging
    ? '松开按钮 / 空格 · 立即发射'
    : touchMode
      ? '按住发射键蓄能 · 松开点火'
      : '按住 空格 蓄力 · 松开点火';
  setText(ui.chargeHint, hint);
  if (ui.touchLaunch) {
    ui.touchLaunch.disabled = !(game.state === 'playing' && (ball.ready || game.charging) && game.pendingServe <= 0);
  }
}

function updateHUD() {
  setText(ui.scoreValue, formatScore(game.score, true));
  setText(ui.bestValue, formatScore(highScore));
  setText(ui.menuBest, formatScore(highScore));

  ui.ballPips.forEach((el, i) => {
    el.classList.toggle('active', i < game.ballsLeft && game.state !== 'gameover');
  });

  let label = '3 球模式';
  if (game.state === 'gameover') label = '已结束';
  else if (game.state !== 'menu') {
    if (game.pendingServe > 0) label = '准备中';
    else label = `${Math.min(3, 4 - game.ballsLeft)} / 3`;
  }
  setText(ui.ballLabel, label);

  setText(ui.multiplierValue, `×${game.multiplier}`);
  ui.multiplierBadge.classList.toggle('hot', game.multiplier > 1);

  ui.novaDots.forEach((el, i) => el.classList.toggle('lit', !!game.lanes[i]));
  ui.targetBars.forEach((el, i) => {
    el.classList.toggle('down', !!(world.targets[i] && world.targets[i].dropped));
  });
  setText(ui.targetCount, `${game.targetsCleared}/4`);

  ui.kickStatus.classList.toggle('off', !game.kickback);
  setText(ui.kickText, game.kickback ? '左路弹射 就绪' : '左路弹射 已消耗');

  setText(ui.nudgeCount, `×${game.nudges}`);
  setText(ui.nudgeCountTouch, `×${game.nudges}`);
  ui.btnNudge.classList.toggle('empty', game.nudges <= 0);
  ui.btnNudgeTouch.classList.toggle('empty', game.nudges <= 0);

  ui.btnPause.disabled = !(game.state === 'playing' || game.state === 'paused');
  ui.btnPause.setAttribute('aria-label', game.state === 'paused' ? '继续游戏' : '暂停游戏');

  updateShieldUI();
  updateChargeUI();
}

// ---------------------------------------------------------------------------
// Scoring & game flow
// ---------------------------------------------------------------------------

function addScore(base, x, z, color = 'cyan', label = '', raw = false, y = 1.05) {
  if (game.state !== 'playing') return 0;
  const amount = Math.round(raw ? base : base * game.multiplier);
  game.score += amount;
  if (game.score > highScore) highScore = game.score;
  pulseClass(ui.scoreValue, 'bump', 360);
  spawnPopup(x, y, z, `+${formatScore(amount)}${label ? ` ${label}` : ''}`, color);
  updateHUD();
  return amount;
}

function raiseMultiplier(reason) {
  if (game.multiplier < 5) {
    game.multiplier++;
    game.bestMultiplier = Math.max(game.bestMultiplier, game.multiplier);
    pulseClass(ui.multiplierBadge, 'pop', 440);
    audio.multiplier();
    showToast(`${reason} · 倍率提升至 ×${game.multiplier}`, 'gold');
  } else {
    addScore(1500, -0.5, 1.15, 'gold', 'MAX BONUS!', true, 1.5);
    showToast(`${reason} · 满倍率奖励 +1,500`, 'gold');
  }
}

function resetTargetsInstant() {
  game.targetResetTimer = 0;
  game.targetsCleared = 0;
  world.targets.forEach((t) => {
    t.state = 'up';
    t.progress = 1;
    t.dropped = false;
    t.seg.enabled = true;
  });
  refs.targets.forEach((rt) => {
    rt.group.position.y = 0;
    rt.group.visible = true;
    rt.pulse = 0;
  });
}

function resetLanesInstant() {
  game.lanes.fill(false);
  game.laneResetTimer = 0;
  world.lanes.forEach((l) => {
    l.inside = false;
    l.pulse = 0;
  });
  refs.lanes.forEach((l) => {
    l.pulse = 0;
  });
}

function resetOrbit() {
  game.orbitArmed = false;
  game.orbitLit.fill(false);
  refs.orbitLamps.forEach((l) => {
    l.pulse = 0;
  });
}

function resetTableForNewBall() {
  resetTargetsInstant();
  resetLanesInstant();
  resetOrbit();
  game.kickback = true;
  game.nudges = 3;
  game.nudgeCooldownUntil = 0;
  game.multiplier = 1;
  game.nextSpinTime = 0;
  game.targetResetTimer = 0;
  game.laneResetTimer = 0;
  game.targetsCleared = 0;
  refs.kickPad.pulse = 0;
  refs.spinner.speed = 0;
  refs.spinner.pulse = 0;
}

function placeBallAtPlunger() {
  ball.x = LANE_X;
  ball.z = READY_Z;
  ball.prevZ = READY_Z;
  ball.vx = 0;
  ball.vz = 0;
  ball.inPlay = false;
  ball.ready = true;
  ball.visible = true;
  game.charging = false;
  game.charge = 0;
  game.ballSave = 0;
  game.stuckTime = 0;
  game.stuckNudges = 0;
  game.flipperContact = false;
  resetOrbit();
  trailHistory.length = 0;
  refs.plunger.offset = 0;
  refs.ballMesh.quaternion.identity();
  ui.touchLaunch.classList.remove('pressed');
}

function resetForMenu() {
  game.state = 'menu';
  game.score = 0;
  game.ballsLeft = 3;
  game.ballNumber = 1;
  game.multiplier = 1;
  game.bestMultiplier = 1;
  game.pendingServe = 0;
  game.pendingGameOver = false;
  game.recordAtStart = highScore;
  game.stats = { bumpers: 0, targets: 0, slings: 0, launches: 0 };
  game.worldTime = 0;
  accumulator = 0;
  world.flippers.forEach((f) => {
    f.pressed = false;
    f.angle = f.rest;
    f.omega = 0;
  });
  resetTableForNewBall();
  placeBallAtPlunger();
  refs.bumpers.forEach((b) => { b.pulse = 0; });
  refs.slings.forEach((s) => { s.pulse = 0; });
  ui.touchLeft.classList.remove('pressed');
  ui.touchRight.classList.remove('pressed');
  setOverlay('menu');
  updateHUD();
}

function startGame() {
  audio.unlock();
  audio.start();
  game.state = 'playing';
  game.score = 0;
  game.ballsLeft = 3;
  game.ballNumber = 1;
  game.multiplier = 1;
  game.bestMultiplier = 1;
  game.recordAtStart = highScore;
  game.pendingServe = 0;
  game.pendingGameOver = false;
  game.worldTime = 0;
  game.stats = { bumpers: 0, targets: 0, slings: 0, launches: 0 };
  accumulator = 0;
  world.flippers.forEach((f) => {
    f.pressed = false;
    f.angle = f.rest;
    f.omega = 0;
  });
  resetTableForNewBall();
  placeBallAtPlunger();
  refs.bumpers.forEach((b) => { b.pulse = 0; });
  refs.slings.forEach((s) => { s.pulse = 0; });
  ui.touchLeft.classList.remove('pressed');
  ui.touchRight.classList.remove('pressed');
  setOverlay(null);
  updateHUD();
  showToast(
    touchMode ? '按住 发射键 蓄能 · 松开点火' : '按住 空格 蓄力 · 松开点火',
    'cyan',
  );
  window.setTimeout(() => {
    if (game.state === 'playing' && game.stats.launches === 0) {
      showToast(
        touchMode ? '左右圆形按钮控制挡板' : 'A / D 或 ← / → 控制挡板',
        'pink',
      );
    }
  }, 4300);
}

function nextBall() {
  game.ballNumber = Math.min(3, 3 - game.ballsLeft + 1);
  resetTableForNewBall();
  placeBallAtPlunger();
  updateHUD();
  showToast(
    `第 ${game.ballNumber} 球 · ${touchMode ? '按住发射键蓄能' : '按住空格蓄力'}`,
    'cyan',
  );
}

function gameOver() {
  if (game.state !== 'playing') return;
  game.state = 'gameover';
  game.charging = false;
  game.charge = 0;
  game.pendingServe = 0;
  world.flippers.forEach((f) => {
    f.pressed = false;
    f.angle = f.rest;
    f.omega = 0;
  });
  ui.touchLeft.classList.remove('pressed');
  ui.touchRight.classList.remove('pressed');
  ui.touchLaunch.classList.remove('pressed');

  if (game.score > highScore) highScore = game.score;
  savePrefs();
  const isRecord = game.score > game.recordAtStart && game.score > 0;

  setText(ui.finalScore, formatScore(game.score));
  setText(ui.finalBest, formatScore(highScore));
  ui.recordBadge.classList.toggle('show', isRecord);
  setText(ui.finalMultiplier, `×${game.bestMultiplier}`);
  setText(ui.finalBumpers, String(game.stats.bumpers));
  setText(ui.finalTargets, String(game.stats.targets));

  audio.gameover();
  setOverlay('gameover');
  updateHUD();
}

function pauseGame() {
  if (game.state !== 'playing') return;
  game.state = 'paused';
  cancelCharge();
  world.flippers.forEach((f) => {
    f.pressed = false;
  });
  ui.touchLeft.classList.remove('pressed');
  ui.touchRight.classList.remove('pressed');
  setOverlay('pause');
  audio.click();
  updateHUD();
}

function resumeGame() {
  if (game.state !== 'paused') return;
  game.state = 'playing';
  accumulator = 0;
  lastFrame = performance.now();
  setOverlay(null);
  audio.click();
  updateHUD();
}

function togglePause() {
  if (game.state === 'playing') pauseGame();
  else if (game.state === 'paused') resumeGame();
}

function cancelCharge() {
  if (!game.charging) return;
  game.charging = false;
  game.charge = 0;
  ui.touchLaunch.classList.remove('pressed');
  updateChargeUI();
}

function beginCharge() {
  if (game.state !== 'playing' || !ball.ready || game.pendingServe > 0 || game.charging) return;
  game.charging = true;
  game.charge = 0;
  audio.click();
  updateChargeUI();
}

function releaseCharge() {
  if (game.state !== 'playing' || !game.charging) return;
  if (!ball.ready) {
    cancelCharge();
    return;
  }
  const power = Math.max(0.08, game.charge);
  launchBall(power);
}

function launchBall(power) {
  if (game.state !== 'playing' || !ball.ready) return;
  const p = clamp(power, 0.08, 1);
  ball.ready = false;
  ball.inPlay = true;
  ball.visible = true;
  ball.vx = 0;
  ball.vz = -(15.2 + 8.8 * p);
  game.launchPower = p;
  game.charging = false;
  game.charge = 0;
  game.ballSave = BALL_SAVE_TIME;
  game.orbitArmed = true;
  game.orbitLit.fill(false);
  game.stats.launches++;
  refs.plunger.offset = -0.13;

  audio.launch(p);
  burst(LANE_X, READY_Z - 0.25, 0x6ff3ff, 9, 2.8, 0.55);
  addShake(0.04 + 0.05 * p);
  bloomPulse = Math.max(bloomPulse, 0.1 + 0.1 * p);

  updateHUD();
}

function setFlipper(side, pressed) {
  const f = side === 'left' ? world.flippers[0] : world.flippers[1];
  if (!f) return;
  const on = !!pressed && game.state === 'playing';
  if (f.pressed === on) return;
  f.pressed = on;
  if (on) {
    audio.flipper(side === 'left' ? -1 : 1);
    addShake(0.018);
  }
}

function doNudge() {
  if (game.state !== 'playing' || !ball.inPlay) return;
  if (game.nudges <= 0) {
    showToast('本球轻推次数已用尽', 'pink');
    return;
  }
  if (game.worldTime < game.nudgeCooldownUntil) return;
  game.nudges--;
  game.nudgeCooldownUntil = game.worldTime + 0.55;
  ball.vx += (Math.random() - 0.5) * 1.8;
  ball.vz -= 1.9;
  addShake(0.22);
  audio.nudge();
  pulseClass(ui.btnNudge, 'pop', 320);
  updateHUD();
}

function loseBall() {
  if (game.state !== 'playing' || !ball.inPlay) return;

  if (game.ballSave > 0) {
    game.ballSave = 0;
    audio.save();
    showToast('回收护盾启动 · BALL SAVE', 'gold');
    burst(ball.x, Math.min(ball.z, 10.1), 0x8ff6ff, 22, 5.5);
    bloomPulse = Math.max(bloomPulse, 0.32);
    addShake(0.1);
    placeBallAtPlunger();
    updateHUD();
    return;
  }

  audio.drain();
  ball.inPlay = false;
  ball.ready = false;
  ball.visible = false;
  game.charging = false;
  game.charge = 0;
  game.ballsLeft = Math.max(0, game.ballsLeft - 1);
  addShake(0.18);
  burst(ball.x, Math.min(ball.z, 10.15), 0xff5d7d, 16, 4.2);

  if (game.ballsLeft <= 0) {
    game.pendingServe = 0.85;
    game.pendingGameOver = true;
    showToast('最后一球落袋', 'pink');
  } else {
    game.pendingServe = 1.15;
    game.pendingGameOver = false;
    showToast(`银球落袋 · 剩余 ${game.ballsLeft} 球`, 'pink');
  }
  updateHUD();
}

function onLaneEnter(lane) {
  if (game.lanes[lane.index]) return;
  game.lanes[lane.index] = true;
  lane.pulse = 1;
  refs.lanes[lane.index].pulse = 1;
  addScore(150, lane.x, lane.z, 'cyan', 'LANE', false, 1.05);
  audio.lane(lane.index);
  burst(lane.x, lane.z, 0x68ecff, 7, 2.4);
  bloomPulse = Math.max(bloomPulse, 0.07);

  if (game.lanes.every(Boolean)) {
    addScore(2500, -0.5, LANE_Z, 'gold', 'NEON!', false, 1.25);
    game.laneResetTimer = 1.15;
    raiseMultiplier('霓虹航道全亮');
    audio.jackpot();
    burst(-0.5, LANE_Z, 0xffe37a, 26, 5.5);
    addShake(0.12);
    bloomPulse = Math.max(bloomPulse, 0.35);
  }
}

function dropTarget(i) {
  const t = world.targets[i];
  if (!t || t.state !== 'up') return;
  t.state = 'dropping';
  t.progress = 1;
  t.dropped = true;
  t.seg.enabled = false;
  game.targetsCleared++;
  refs.targets[i].pulse = 1;

  addScore(500, t.x, t.z, 'pink', '', false, 1.02);
  audio.target();
  burst(t.x, t.z, 0xff5ddb, 12, 4.2);
  addShake(0.065);

  if (game.targetsCleared >= 4) {
    game.targetResetTimer = 2.3;
    addScore(5000, -0.5, TARGET_Z, 'gold', 'ALL CLEAR!', false, 1.35);
    game.kickback = true;
    refs.kickPad.pulse = 1;
    audio.jackpot();
    burst(-0.5, TARGET_Z, 0xffe37a, 30, 6.2);
    addShake(0.16);
    bloomPulse = Math.max(bloomPulse, 0.42);
    raiseMultiplier('目标全清');
    showToast('四枚落靶全清 · 左路弹射已充能', 'gold');
  }
  updateHUD();
}

function updateTargetAnimations(dt) {
  for (const t of world.targets) {
    if (t.state === 'dropping') {
      t.progress = Math.max(0, t.progress - dt / 0.22);
      if (t.progress <= 0) t.state = 'down';
    } else if (t.state === 'raising') {
      const near =
        ball.inPlay &&
        Math.abs(ball.z - t.z) < 0.72 &&
        Math.abs(ball.x - t.x) < t.half + 0.55;
      if (!near) t.progress = Math.min(1, t.progress + dt / 0.32);
      if (t.progress >= 0.97 && !near) {
        t.progress = 1;
        t.state = 'up';
        t.seg.enabled = true;
      }
    }
  }
}

function updatePlayingFrame(dt) {
  if (game.charging) {
    game.charge = Math.min(1, game.charge + dt / 0.9);
  }

  if (game.ballSave > 0) {
    game.ballSave = Math.max(0, game.ballSave - dt);
  }

  if (game.pendingServe > 0) {
    game.pendingServe -= dt;
    if (game.pendingServe <= 0) {
      game.pendingServe = 0;
      if (game.pendingGameOver) {
        gameOver();
        return;
      }
      nextBall();
    }
  }

  if (game.targetResetTimer > 0) {
    game.targetResetTimer -= dt;
    if (game.targetResetTimer <= 0) {
      game.targetResetTimer = 0;
      game.targetsCleared = 0;
      world.targets.forEach((t) => {
        if (t.state === 'down') {
          t.state = 'raising';
          t.progress = 0.04;
          t.dropped = false;
          t.seg.enabled = false;
        }
      });
    }
  }

  if (game.laneResetTimer > 0) {
    game.laneResetTimer -= dt;
    if (game.laneResetTimer <= 0) {
      game.laneResetTimer = 0;
      game.lanes.fill(false);
      for (const l of world.lanes) {
        l.inside =
          Math.abs(ball.x - l.x) < l.hx &&
          Math.abs(ball.z - l.z) < l.hz;
      }
    }
  }

  updateTargetAnimations(dt);
}

// ---------------------------------------------------------------------------
// Ball physics
// ---------------------------------------------------------------------------

function collideSegment(s) {
  if (!s.enabled) return;
  const abx = s.bx - s.ax;
  const abz = s.bz - s.az;
  const len2 = abx * abx + abz * abz || 1;
  let t = ((ball.x - s.ax) * abx + (ball.z - s.az) * abz) / len2;
  t = clamp(t, 0, 1);
  const cx = s.ax + abx * t;
  const cz = s.az + abz * t;
  let dx = ball.x - cx;
  let dz = ball.z - cz;
  const minD = BALL_R + s.r;
  const d2 = dx * dx + dz * dz;
  if (d2 >= minD * minD) return;

  if (s.kind === 'target') {
    const tg = world.targets[s.targetIndex];
    if (tg && tg.state === 'up') {
      dropTarget(s.targetIndex);
      ball.vx *= 0.97;
      ball.vz *= 0.97;
    }
    return;
  }

  let d = Math.sqrt(d2);
  if (d < 1e-6) {
    dx = 0;
    dz = 1;
    d = 1;
  }
  const nx = dx / d;
  const nz = dz / d;
  ball.x = cx + nx * minD;
  ball.z = cz + nz * minD;

  const vn = ball.vx * nx + ball.vz * nz;
  if (vn < 0) {
    const e = s.e;
    ball.vx -= (1 + e) * vn * nx;
    ball.vz -= (1 + e) * vn * nz;
    const tx = -nz;
    const tz = nx;
    const vt = ball.vx * tx + ball.vz * tz;
    const fr = 0.018;
    ball.vx -= vt * fr * tx;
    ball.vz -= vt * fr * tz;
  }

  if (s.kind === 'sling' && s.slingId != null) {
    const sl = world.slings[s.slingId];
    const impact = -vn;
    if (impact > 0.45 && game.worldTime - sl.lastHit > 0.14) {
      sl.lastHit = game.worldTime;
      sl.pulse = 1;
      const rsl = refs.slings[s.slingId];
      if (rsl) rsl.pulse = 1;
      const kick = s.kick ?? 8.6;
      ball.vx += nx * kick;
      ball.vz += nz * kick;
      const def = SLING_DEFS[s.slingId];
      addScore(80, cx, cz, def.side < 0 ? 'cyan' : 'pink', 'PULSE', false, 1.0);
      game.stats.slings++;
      audio.sling(def.side);
      burst(cx, cz, def.color, 9, 3.5);
      addShake(0.065);
      bloomPulse = Math.max(bloomPulse, 0.08);
    }
  }
}

function collideCircle(c) {
  let dx = ball.x - c.x;
  let dz = ball.z - c.z;
  const d2 = dx * dx + dz * dz;
  const minD = BALL_R + c.r;
  if (d2 >= minD * minD) return;
  let d = Math.sqrt(d2);
  if (d < 1e-6) {
    dx = 0;
    dz = 1;
    d = 1;
  }
  const nx = dx / d;
  const nz = dz / d;
  ball.x = c.x + nx * minD;
  ball.z = c.z + nz * minD;

  const vn = ball.vx * nx + ball.vz * nz;
  if (vn < 0) {
    const e = c.e;
    ball.vx -= (1 + e) * vn * nx;
    ball.vz -= (1 + e) * vn * nz;
  }

  if (c.kind === 'bumper' && game.worldTime - c.lastHit > c.cooldown) {
    c.lastHit = game.worldTime;
    ball.vx += nx * c.kick;
    ball.vz += nz * c.kick;
    const bdef = BUMPER_DEFS[c.index];
    const rb = refs.bumpers[c.index];
    if (rb) rb.pulse = 1;
    addScore(100, c.x, c.z, bdef.colorClass, 'BUMPER', false, 1.05);
    game.stats.bumpers++;
    audio.bumper(c.index);
    burst(c.x + nx * (c.r + 0.12), c.z + nz * (c.r + 0.12), bdef.color, 11, 4.2);
    addShake(0.08);
    bloomPulse = Math.max(bloomPulse, 0.1);
  }
}

function collideFlipper(f) {
  const cos = Math.cos(f.angle);
  const sin = Math.sin(f.angle);
  const tipX = f.px + cos * f.len;
  const tipZ = f.pz + sin * f.len;
  const abx = tipX - f.px;
  const abz = tipZ - f.pz;
  let t = ((ball.x - f.px) * abx + (ball.z - f.pz) * abz) / (f.len * f.len);
  t = clamp(t, 0, 1);
  const cx = f.px + abx * t;
  const cz = f.pz + abz * t;
  let dx = ball.x - cx;
  let dz = ball.z - cz;
  const fr = f.rStart + (f.rEnd - f.rStart) * t;
  const minD = BALL_R + fr;
  const d2 = dx * dx + dz * dz;
  if (d2 >= minD * minD) return;
  game.flipperContact = true;
  let d = Math.sqrt(d2);
  if (d < 1e-6) {
    dx = -Math.sin(f.angle) * f.side;
    dz = Math.cos(f.angle) * f.side;
    d = 1;
  }
  const nx = dx / d;
  const nz = dz / d;
  ball.x = cx + nx * minD;
  ball.z = cz + nz * minD;

  const rx = cx - f.px;
  const rz = cz - f.pz;
  const svx = -f.omega * rz;
  const svz = f.omega * rx;
  const rvx = ball.vx - svx;
  const rvz = ball.vz - svz;
  const vn = rvx * nx + rvz * nz;
  if (vn < 0) {
    const e = f.pressed ? 0.58 : 0.2;
    const j = -(1 + e) * vn;
    ball.vx += j * nx;
    ball.vz += j * nz;
    if (f.pressed) {
      const surfaceNormal = svx * nx + svz * nz;
      if (surfaceNormal > 1.0) {
        ball.vx += nx * 0.65;
        ball.vz += nz * 0.65;
      }
    }
  }
  if (!f.pressed) {
    const tx = -nz;
    const tz = nx;
    const rvt = (ball.vx - svx) * tx + (ball.vz - svz) * tz;
    const friction = 0.045;
    ball.vx -= rvt * friction * tx;
    ball.vz -= rvt * friction * tz;
  }
}

function updateSensors(prevZ) {
  for (const lane of world.lanes) {
    const inside =
      Math.abs(ball.x - lane.x) < lane.hx &&
      Math.abs(ball.z - lane.z) < lane.hz;
    if (inside && !lane.inside) onLaneEnter(lane);
    lane.inside = inside;
  }

  if (game.worldTime >= game.nextSpinTime) {
    const zc = SPINNER_Z;
    const crossed = (prevZ - zc) * (ball.z - zc) < 0;
    if (crossed && Math.abs(ball.x - SPINNER_X) < 1.35) {
      game.nextSpinTime = game.worldTime + 0.22;
      const sp = refs.spinner;
      sp.speed = Math.min(22, sp.speed + 14);
      sp.pulse = 1;
      addScore(200, ball.x, zc, 'cyan', 'SPIN', false, 1.15);
      audio.spinner();
      burst(ball.x, zc, 0x66e9ff, 5, 2.2);
    }
  }

  if (game.orbitArmed && ball.z < -8.15 && Math.abs(ball.x) < 1.25) {
    game.orbitArmed = false;
    game.orbitLit.fill(true);
    refs.orbitLamps.forEach((l) => {
      l.pulse = 1;
    });
    addScore(1000, ball.x, ball.z, 'gold', 'ORBIT', false, 1.25);
    audio.orbit();
    showToast('超空间轨道贯通 · +1,000', 'cyan');
    bloomPulse = Math.max(bloomPulse, 0.25);
  }

  if (
    game.kickback &&
    ball.x < -3.98 &&
    ball.z > 8.12 &&
    ball.z < 9.05 &&
    ball.vz > 1.0
  ) {
    game.kickback = false;
    ball.vz = -17.5;
    ball.vx = Math.max(ball.vx, 1.6);
    refs.kickPad.pulse = 1;
    addScore(300, ball.x, ball.z, 'gold', 'KICKBACK', false, 1.1);
    audio.kick();
    burst(ball.x, ball.z, 0x5cf3c3, 14, 4.5);
    addShake(0.14);
    pulseClass(ui.kickStatus, 'pulse', 440);
    showToast('左路弹射启动 · 护盾已消耗', 'gold');
    bloomPulse = Math.max(bloomPulse, 0.18);
  }
}

function physicsStep(dt) {
  game.worldTime += dt;

  for (const f of world.flippers) {
    const prev = f.angle;
    const target = f.pressed ? f.active : f.rest;
    const speed = f.pressed ? 28 : 18;
    const diff = target - f.angle;
    const maxStep = speed * dt;
    if (Math.abs(diff) <= maxStep) f.angle = target;
    else f.angle += Math.sign(diff) * maxStep;
    f.omega = (f.angle - prev) / dt;
  }

  if (!ball.inPlay) return;

  ball.prevZ = ball.z;
  ball.vz += GRAVITY * dt;
  const drag = Math.exp(-0.055 * dt);
  ball.vx *= drag;
  ball.vz *= drag;
  ball.x += ball.vx * dt;
  ball.z += ball.vz * dt;

  game.flipperContact = false;
  for (let pass = 0; pass < 2; pass++) {
    for (const s of world.segments) collideSegment(s);
    for (const c of world.circles) collideCircle(c);
    for (const f of world.flippers) collideFlipper(f);
  }

  const speed = Math.hypot(ball.vx, ball.vz);
  if (speed > MAX_SPEED) {
    ball.vx *= MAX_SPEED / speed;
    ball.vz *= MAX_SPEED / speed;
  }

  // Soft-lock guard: nudge a ball that has been motionless away from the
  // flippers for a while, and re-seat it if nudging alone cannot free it.
  if (speed < 0.12 && !game.flipperContact) {
    game.stuckTime += dt;
    if (game.stuckTime > 2.2) {
      game.stuckTime = 0;
      game.stuckNudges++;
      if (game.stuckNudges >= 3) {
        ball.x = -0.5;
        ball.z = 3.2;
        ball.vx = 0;
        ball.vz = -2.5;
        game.stuckNudges = 0;
        showToast('银球已重新入轨', 'gold');
      } else {
        ball.vx += ball.x < -0.55 ? 2.2 : -2.2;
        ball.vz -= 2.8;
        addShake(0.09);
        audio.nudge();
        showToast('自动轻推 · 银球脱困', 'cyan');
      }
      burst(ball.x, ball.z, 0x9ff6ff, 8, 2.8);
    }
  } else {
    game.stuckTime = 0;
    game.stuckNudges = 0;
  }

  updateSensors(ball.prevZ);
  if (!ball.inPlay) return;

  if (ball.z > DRAIN_Z) {
    loseBall();
    return;
  }

  // An under-powered launch can roll back to the plunger; let the player retry.
  if (
    ball.x > INNER_R + 0.05 &&
    ball.z > 8.95 &&
    Math.hypot(ball.vx, ball.vz) < 1.15
  ) {
    placeBallAtPlunger();
    updateHUD();
    showToast('推力不足 · 重新蓄力发射', 'cyan');
  }
}

// ---------------------------------------------------------------------------
// Visual sync & particle simulation
// ---------------------------------------------------------------------------

function updateParticles(dt) {
  const geo = refs.particleGeo;
  if (!geo) return;
  const pos = geo.attributes.position.array;
  const col = geo.attributes.color.array;
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const p = particles[i];
    let py = -100;
    let r = 0;
    let g = 0;
    let b = 0;
    if (p.life > 0) {
      p.life -= dt;
      if (p.life > 0) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy -= 8.5 * dt;
        if (p.y < 0.06) {
          p.y = 0.06;
          p.vy = -p.vy * 0.32;
          p.vx *= 0.72;
          p.vz *= 0.72;
        }
        const fade = clamp((p.life / p.maxLife) * 1.6, 0, 1);
        py = p.y;
        r = p.r * fade;
        g = p.g * fade;
        b = p.b * fade;
      }
    }
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = py;
    pos[i * 3 + 2] = p.z;
    col[i * 3] = r;
    col[i * 3 + 1] = g;
    col[i * 3 + 2] = b;
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
}

function updateBallVisual(dt, time) {
  const speed = Math.hypot(ball.vx, ball.vz);
  const show = ball.visible && game.state !== 'gameover';
  refs.ballGroup.visible = show;
  refs.ballShadow.visible = show;

  if (show) {
    refs.ballGroup.position.set(ball.x, BALL_R + 0.02, ball.z);
    refs.ballShadow.position.set(ball.x, 0.037, ball.z);
    if (ball.inPlay && speed > 0.05) {
      tmpAxis.set(ball.vz, 0, -ball.vx).normalize();
      tmpQuat.setFromAxisAngle(tmpAxis, (speed * dt) / BALL_R);
      refs.ballMesh.quaternion.premultiply(tmpQuat);
    }
    const gs = 1.24 + 0.05 * Math.sin(time * 4.2);
    refs.ballGlow.scale.set(gs, gs, 1);
    refs.ballGlowMat.opacity = 0.3 + (ball.inPlay ? 0.08 : 0.02);
  }

  if (ball.inPlay && speed > 2.4) {
    trailHistory.unshift({ x: ball.x, z: ball.z });
    if (trailHistory.length > refs.ballTrail.count) trailHistory.pop();
  } else if (trailHistory.length > 0) {
    trailHistory.pop();
  }

  const geo = refs.ballTrail.geo;
  const pos = geo.attributes.position.array;
  const col = geo.attributes.color.array;
  for (let i = 0; i < refs.ballTrail.count; i++) {
    if (i < trailHistory.length) {
      const p = trailHistory[i];
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = 0.32 + i * 0.004;
      pos[i * 3 + 2] = p.z;
      const f = Math.pow(1 - i / refs.ballTrail.count, 1.5);
      col[i * 3] = 0.35 * f;
      col[i * 3 + 1] = 0.85 * f;
      col[i * 3 + 2] = 1.0 * f;
    } else {
      pos[i * 3] = 0;
      pos[i * 3 + 1] = -100;
      pos[i * 3 + 2] = 0;
      col[i * 3] = 0;
      col[i * 3 + 1] = 0;
      col[i * 3 + 2] = 0;
    }
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.color.needsUpdate = true;
}

function updateVisuals(dt, time) {
  if (refs.stars) refs.stars.rotation.y = time * 0.0045;
  if (refs.sky) refs.sky.rotation.y = 1.2 + time * 0.002;

  refs.bumpers.forEach((b, i) => {
    b.pulse = Math.max(0, b.pulse - dt * 4.6);
    const breathe = 0.032 * Math.sin(time * 2.2 + i * 2.0);
    b.capGroup.scale.setScalar(1 + b.pulse * 0.16 + breathe);
    b.capMat.emissiveIntensity = 0.3 + b.pulse * 2.7 + 0.05 * Math.sin(time * 2.2 + i * 2.0);
    b.ringMat.color.copy(b.ringColor).lerp(WHITE, Math.min(1, b.pulse * 0.9));
    b.capRingMat.color.copy(b.capRingColor).lerp(WHITE, Math.min(1, b.pulse * 0.5));
    b.glowMat.opacity = 0.28 + b.pulse * 0.46;
  });

  refs.slings.forEach((s) => {
    s.pulse = Math.max(0, s.pulse - dt * 5.2);
    s.rubberMat.color.copy(s.baseColor).lerp(WHITE, Math.min(1, s.pulse * 0.9));
    s.decalMat.color.copy(s.baseColor).lerp(WHITE, Math.min(1, s.pulse * 0.65));
    s.decalMat.opacity = 0.78 + 0.22 * s.pulse;
  });

  if (refs.kickPad) {
    const k = refs.kickPad;
    k.pulse = Math.max(0, k.pulse - dt * 4);
    const on = game.kickback ? 1 : 0;
    k.capMat.color.copy(k.baseColor).multiplyScalar(0.25 + on * 0.75 + k.pulse * 0.9);
    k.ringMat.color.copy(k.baseColor).lerp(WHITE, Math.min(1, k.pulse * 0.8));
    k.glowMat.opacity = 0.08 + on * 0.26 + k.pulse * 0.45;
  }

  world.targets.forEach((t, i) => {
    const rt = refs.targets[i];
    if (!rt) return;
    rt.pulse = Math.max(0, rt.pulse - dt * 5);
    const p = easeOutCubic(clamp(t.progress, 0, 1));
    rt.group.position.y = -(1 - p) * 0.95;
    rt.group.visible = t.progress > 0.015;
    rt.bodyMat.emissiveIntensity = 0.25 + rt.pulse * 2.5;
    rt.slotMat.color
      .copy(rt.dimSlotColor)
      .lerp(rt.litSlotColor, Math.min(1, (1 - p) * 0.9 + rt.pulse * 0.6));
    rt.stripMat.color.copy(rt.baseColor).lerp(WHITE, Math.min(1, rt.pulse * 0.8 + 0.12));
  });

  refs.lanes.forEach((l, i) => {
    l.pulse = Math.max(0, l.pulse - dt * 5);
    const lit = !!game.lanes[i];
    const c = lit ? l.litColor : l.dimColor;
    l.mat.color.copy(c).lerp(WHITE, Math.min(0.75, l.pulse * 0.7));
    l.lampMat.color.copy(c).lerp(WHITE, Math.min(0.9, l.pulse * 0.8));
    const sc = 1 + l.pulse * 0.1;
    l.mesh.scale.set(sc, sc, 1);
    l.mesh.position.y = 0.052 + l.pulse * 0.012;
  });

  refs.orbitLamps.forEach((l, i) => {
    l.pulse = Math.max(0, l.pulse - dt * 3.6);
    l.mat.color.copy(game.orbitLit[i] ? l.litColor : l.dimColor).lerp(WHITE, Math.min(1, l.pulse * 0.8));
    l.orb.scale.setScalar(1 + l.pulse * 0.5);
  });

  if (refs.spinner) {
    const sp = refs.spinner;
    sp.speed *= Math.exp(-dt * 0.75);
    sp.pulse = Math.max(0, sp.pulse - dt * 4.5);
    sp.group.rotation.y += (0.55 + sp.speed) * dt;
    sp.group.rotation.z = Math.sin(time * 1.6) * 0.035;
    sp.matA.opacity = 0.6 + Math.min(0.35, sp.speed * 0.018);
    sp.matB.opacity = 0.52 + Math.min(0.35, sp.speed * 0.018);
    sp.matA.color.copy(sp.baseA).lerp(WHITE, Math.min(1, sp.pulse * 0.65));
    sp.matB.color.copy(sp.baseB).lerp(WHITE, Math.min(1, sp.pulse * 0.65));
    sp.hubGlowMat.color.copy(WHITE).lerp(sp.baseA, Math.min(1, sp.pulse * 0.6));
    sp.decalMat.color.copy(sp.baseDecal).lerp(sp.baseA, Math.min(0.8, sp.pulse * 0.6));
    sp.group.position.y = 0.72 + Math.sin(time * 2.2) * 0.03;
  }

  world.flippers.forEach((f, i) => {
    const rf = refs.flippers[i];
    if (!rf) return;
    rf.group.rotation.y = -f.angle;
    rf.bodyMat.emissiveIntensity = f.pressed ? 0.55 : 0.14;
    rf.stripMat.color.copy(rf.baseColor).lerp(WHITE, f.pressed ? 0.45 : 0);
    rf.ringMat.color.copy(rf.baseColor).lerp(WHITE, f.pressed ? 0.35 : 0);
  });

  if (refs.plunger) {
    const pl = refs.plunger;
    const targetOffset =
      game.state === 'playing' && game.charging ? 0.52 * easeOutCubic(game.charge) : 0;
    const k = 1 - Math.exp(-dt * (targetOffset > pl.offset ? 20 : 30));
    pl.offset += (targetOffset - pl.offset) * k;
    pl.tip.position.z = 9.6 + pl.offset;
    pl.cap.position.z = 9.5 + pl.offset;
    pl.ring.position.z = 9.59 + pl.offset;
    pl.rod.position.z = 10.2 + pl.offset * 0.55;
    pl.spring.scale.z = clamp((0.74 - pl.offset * 0.85) / 0.74, 0.2, 1.35);
  }

  updateParticles(dt);
  updateBallVisual(dt, time);
}

// ---------------------------------------------------------------------------
// Camera & main loop
// ---------------------------------------------------------------------------

function updateCamera(dt, time) {
  const idleX = game.state === 'menu' ? Math.sin(time * 0.32) * 0.55 : 0;
  const px = pointer.nx * 0.6 + idleX;
  const py = pointer.ny * 0.22;

  tmpV.copy(CAM.base).sub(CAM.target).multiplyScalar(cameraFit).add(CAM.target);
  tmpV.x += px;
  tmpV.y -= py * 0.55;
  camPos.lerp(tmpV, 1 - Math.exp(-dt * 3.2));

  shake *= Math.exp(-dt * 7.2);
  tmpV2.copy(CAM.target);
  tmpV2.x += px * 0.28;
  tmpV2.z += py * 0.12;

  tmpV.copy(camPos);
  if (shake > 0.001) {
    tmpV.x += (Math.random() - 0.5) * shake;
    tmpV.y += (Math.random() - 0.5) * shake * 0.6;
    tmpV.z += (Math.random() - 0.5) * shake * 0.35;
    tmpV2.x += (Math.random() - 0.5) * shake * 0.3;
  }
  camera.position.copy(tmpV);
  camera.lookAt(tmpV2);
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!lastFrame) lastFrame = now;
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  elapsed += dt;

  if (game.state === 'playing') {
    updatePlayingFrame(dt);
    if (game.state === 'playing') {
      accumulator += dt;
      let steps = 0;
      while (accumulator >= FIXED && steps < 10) {
        physicsStep(FIXED);
        accumulator -= FIXED;
        steps++;
      }
      if (steps >= 10) accumulator = 0;
    }
  } else {
    accumulator = 0;
  }

  updateVisuals(dt, elapsed);
  updateCamera(dt, elapsed);
  updateHUD();

  bloomPulse *= Math.exp(-dt * 4.5);
  if (bloomPass) bloomPass.strength = baseBloom + bloomPulse;
  composer.render();
}

// ---------------------------------------------------------------------------
// Input & bindings
// ---------------------------------------------------------------------------

function bindHoldButton(el, onDown, onUp) {
  if (!el) return;
  const end = (e) => {
    if (!el.classList.contains('pressed')) return;
    el.classList.remove('pressed');
    onUp(e);
  };
  el.addEventListener('pointerdown', (e) => {
    if (el.disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      el.setPointerCapture(e.pointerId);
    } catch (err) {
      // pointer capture is best-effort
    }
    el.classList.add('pressed');
    onDown(e);
  });
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

function bindUI() {
  ui.btnStart.addEventListener('click', () => startGame());
  ui.btnPause.addEventListener('click', () => togglePause());
  ui.btnSound.addEventListener('click', () => toggleMute());
  ui.btnResume.addEventListener('click', () => resumeGame());
  ui.btnRestartPause.addEventListener('click', () => startGame());
  ui.btnAgain.addEventListener('click', () => startGame());
  ui.btnHome.addEventListener('click', exitToHub);
  ui.btnExit.addEventListener('click', exitToHub);
  ui.btnExitMenu.addEventListener('click', exitToHub);
  ui.btnExitPause.addEventListener('click', exitToHub);
  ui.btnNudge.addEventListener('click', () => doNudge());
  ui.btnNudgeTouch.addEventListener('click', () => doNudge());

  bindHoldButton(
    ui.touchLeft,
    () => {
      audio.unlock();
      setFlipper('left', true);
    },
    () => setFlipper('left', false),
  );
  bindHoldButton(
    ui.touchRight,
    () => {
      audio.unlock();
      setFlipper('right', true);
    },
    () => setFlipper('right', false),
  );
  bindHoldButton(
    ui.touchLaunch,
    () => {
      audio.unlock();
      beginCharge();
    },
    () => releaseCharge(),
  );

  window.addEventListener('resize', requestResize);
  window.addEventListener('orientationchange', requestResize);
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    pointer.nx = clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
    pointer.ny = clamp(1 - (e.clientY / window.innerHeight) * 2, -1, 1);
  }, { passive: true });
  document.addEventListener('pointerleave', () => {
    pointer.nx = 0;
    pointer.ny = 0;
  });

  window.addEventListener('blur', () => {
    world.flippers.forEach((f) => {
      f.pressed = false;
    });
    cancelCharge();
    pointer.nx = 0;
    pointer.ny = 0;
    ui.touchLeft.classList.remove('pressed');
    ui.touchRight.classList.remove('pressed');
    ui.touchLaunch.classList.remove('pressed');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'playing') pauseGame();
  });
  window.addEventListener('pagehide', savePrefs);
}

function bindGameInput() {
  const handled = new Set([
    'Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
    'KeyA', 'KeyD', 'KeyN', 'KeyP', 'KeyM', 'Escape',
  ]);

  window.addEventListener('keydown', (e) => {
    if (handled.has(e.code)) e.preventDefault();
    if (e.repeat) return;

    switch (e.code) {
      case 'KeyA':
      case 'ArrowLeft':
        setFlipper('left', true);
        break;
      case 'KeyD':
      case 'ArrowRight':
        setFlipper('right', true);
        break;
      case 'Space':
      case 'Enter':
        if (game.state === 'menu' || game.state === 'gameover') {
          startGame();
        } else if (game.state === 'playing') {
          if (ball.ready) {
            audio.unlock();
            beginCharge();
          }
        } else if (game.state === 'paused' && e.code === 'Enter') {
          resumeGame();
        }
        break;
      case 'KeyP':
      case 'Escape':
        togglePause();
        break;
      case 'KeyN':
        doNudge();
        break;
      case 'KeyM':
        toggleMute();
        break;
      default:
        break;
    }
  });

  window.addEventListener('keyup', (e) => {
    switch (e.code) {
      case 'KeyA':
      case 'ArrowLeft':
        setFlipper('left', false);
        break;
      case 'KeyD':
      case 'ArrowRight':
        setFlipper('right', false);
        break;
      case 'Space':
      case 'Enter':
        if (game.state === 'playing' && game.charging) releaseCharge();
        break;
      default:
        break;
    }
  });
}

function setupDebugApi() {
  if (!new URLSearchParams(window.location.search).has('debug')) return;
  const debugApi = {
    getState() {
      return {
        state: game.state,
        score: game.score,
        ballsLeft: game.ballsLeft,
        ballNumber: game.ballNumber,
        multiplier: game.multiplier,
        bestMultiplier: game.bestMultiplier,
        ballSave: game.ballSave,
        ready: ball.ready,
        inPlay: ball.inPlay,
        charging: game.charging,
        charge: game.charge,
        pendingServe: game.pendingServe,
        kickback: game.kickback,
        nudges: game.nudges,
        targetsCleared: game.targetsCleared,
        lanes: [...game.lanes],
        orbitLit: [...game.orbitLit],
        stats: { ...game.stats },
        ball: { x: ball.x, z: ball.z, vx: ball.vx, vz: ball.vz },
        targets: world.targets.map((t) => ({ state: t.state, dropped: t.dropped, progress: t.progress })),
        flippers: world.flippers.map((f) => ({ angle: f.angle, pressed: f.pressed, omega: f.omega })),
      };
    },
    start() {
      startGame();
    },
    launch(power = 1) {
      if (ball.ready) {
        game.charging = false;
        game.charge = 0;
        launchBall(power);
      }
    },
    setBall(x, z, vx = 0, vz = 0) {
      if (game.state !== 'playing') return false;
      game.charging = false;
      game.charge = 0;
      ball.ready = false;
      ball.inPlay = true;
      ball.visible = true;
      ball.x = x;
      ball.z = z;
      ball.prevZ = z;
      ball.vx = vx;
      ball.vz = vz;
      return true;
    },
    setFlipper(side, on) {
      setFlipper(side, on);
    },
    setCharge(value) {
      if (game.charging) game.charge = clamp(value, 0, 1);
    },
    setBallSave(value) {
      game.ballSave = Math.max(0, Number(value) || 0);
    },
    resetHighScore() {
      highScore = 0;
      game.recordAtStart = 0;
      savePrefs();
      updateHUD();
    },
    target(i) {
      if (game.state === 'playing') dropTarget(i);
    },
    drain() {
      if (ball.inPlay) {
        ball.x = -0.55;
        ball.z = DRAIN_Z + 0.45;
      }
    },
    nudge() {
      doNudge();
    },
    pause() {
      pauseGame();
    },
    resume() {
      resumeGame();
    },
    project(x, y, z) {
      camera.updateMatrixWorld();
      tmpV.set(x, y, z).project(camera);
      return {
        x: (tmpV.x * 0.5 + 0.5) * window.innerWidth,
        y: (-tmpV.y * 0.5 + 0.5) * window.innerHeight,
        z: tmpV.z,
      };
    },
  };
  window.__NEON_DEBUG__ = debugApi;
  window.__NOVA_DEBUG__ = debugApi;
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot() {
  cacheUI();
  loadPrefs();
  applyPrefsToUI();

  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('800 32px Orbitron'),
        document.fonts.load('900 112px Orbitron'),
        document.fonts.load('600 16px Rajdhani'),
        document.fonts.ready,
      ]),
      new Promise((resolve) => window.setTimeout(resolve, 1400)),
    ]);
  } catch (err) {
    // Fall back to system fonts if the local webfonts are unavailable.
  }

  try {
    initRenderer();
    initPhysics();
    initSceneContent();
    addFlipperVisuals();
    resetForMenu();
    bindUI();
    bindGameInput();
    setupDebugApi();
    lastFrame = performance.now();
    requestAnimationFrame(frame);
  } catch (err) {
    console.error('NEON Pinball failed to boot:', err);
    if (ui.webglError) ui.webglError.hidden = false;
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
