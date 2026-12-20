/**
 * LUNA LANDER — ORBIT ARCADE cabinet 05.
 *
 * A soft moonlit physics lander built with Three.js:
 *  - rotate with A/D (or ← / →) and hold Space / ↑ to fire the thruster
 *  - land upright, gently and on the cream landing pad before the fuel runs out
 *  - every site has new terrain, a narrower pad, a higher start and a little more gravity
 *  - three landers per run, perfect touchdowns earn a bonus, best score is saved locally
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createAudio } from './audio.js';

/* -------------------------------------------------------------------------- */
/* constants                                                                  */
/* -------------------------------------------------------------------------- */

const TAU = Math.PI * 2;
const FOOT_OFFSET = 0.98;
const THRUST = 4.6;
const GRAVITY_BASE = 1.55;
const ROTATE_SPEED = 2.1;
const FUEL_MAX = 100;
const FUEL_BURN = 17;
const MAX_VX = 1.5;
const MAX_VY = 1.8;
const MAX_ANGLE = 0.22;
const PERFECT_VY = 0.55;
const PERFECT_VX = 0.35;
const PERFECT_ANGLE = 0.07;
const LIVES_MAX = 3;
const TERRAIN_MIN_X = -36;
const TERRAIN_MAX_X = 36;
const TERRAIN_STEP = 0.8;

const BEST_KEY = 'orbit-arcade.luna-lander.best';
const MUTE_KEY = 'orbit-arcade.muted';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const wrapAngle = (a) => {
  let x = a % TAU;
  if (x > Math.PI) x -= TAU;
  if (x < -Math.PI) x += TAU;
  return x;
};
const pad6 = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');

/* -------------------------------------------------------------------------- */
/* audio + persisted prefs                                                    */
/* -------------------------------------------------------------------------- */

const audio = createAudio();
let best = 0;
let muted = false;

function loadPrefs() {
  try {
    best = Math.max(0, parseInt(window.localStorage.getItem(BEST_KEY) || '0', 10) || 0);
    muted = window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    best = 0;
    muted = false;
  }
  audio.setMuted(muted);
}

function persistBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(Math.max(0, Math.round(value))));
  } catch {
    /* ignore */
  }
}

function persistMuted(value) {
  try {
    window.localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  } catch {
    /* ignore */
  }
}

/* -------------------------------------------------------------------------- */
/* state                                                                      */
/* -------------------------------------------------------------------------- */

let renderer = null;
let scene = null;
let camera = null;
let composer = null;
let bloomPass = null;
let elapsed = 0;
let lastFrame = 0;
let rafId = null;
let running = false;
let manual = false;
let shake = 0;

let mode = 'ready'; // ready | playing | paused | over | error
let phase = 'flying'; // flying | cleared | crashed
let site = 1;
let score = 0;
let lives = LIVES_MAX;
let landings = 0;
let perfectLandings = 0;
let recordAtStart = 0;
let transitionTimer = 0;
let lowFuelTimer = 0;
let toastTimer = null;

let siteData = null;
const lander = { x: 0, y: 20, vx: 0, vy: 0, angle: 0, fuel: FUEL_MAX };
const input = { thrust: false, left: false, right: false };
let thrusting = false;
let rotating = 0;
let landerVisible = true;

const camTarget = new THREE.Vector3(0, 10, 0);
let camDist = 30;

const ui = {};
const textCache = new WeakMap();

/* scene objects */
let terrainGroup = null;
let landerGroup = null;
let landerModel = null;
let flameGroup = null;
let flameOuter = null;
let flameInner = null;
let thrusterLight = null;
let rcsLeft = null;
let rcsRight = null;
let beaconLights = [];
let skyDome = null;
let starGroup = null;
let earthGroup = null;
let glowTexture = null;
let particlePoints = null;
const rings = [];

/* -------------------------------------------------------------------------- */
/* particles                                                                  */
/* -------------------------------------------------------------------------- */

const MAX_PARTICLES = 220;
const pPositions = new Float32Array(MAX_PARTICLES * 3);
const pColors = new Float32Array(MAX_PARTICLES * 3);
const pSizes = new Float32Array(MAX_PARTICLES);
const pAlphas = new Float32Array(MAX_PARTICLES);
const particles = Array.from({ length: MAX_PARTICLES }, () => ({
  life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, gravity: 0, baseAlpha: 1,
}));
let particleCursor = 0;
let exhaustAccumulator = 0;

function initParticles() {
  for (let i = 0; i < MAX_PARTICLES; i++) pPositions[i * 3 + 1] = -999;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(pColors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(pSizes, 1));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(pAlphas, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = min(36.0, aSize * (300.0 / max(1.0, -mv.z)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.04, d) * vAlpha;
        gl_FragColor = vec4(vColor, a);
      }
    `,
  });
  particlePoints = new THREE.Points(geometry, material);
  particlePoints.frustumCulled = false;
  particlePoints.renderOrder = 20;
  scene.add(particlePoints);
}

function emitParticle(x, y, z, vx, vy, vz, color, size, life, gravity = 0, alpha = 1) {
  const i = particleCursor;
  particleCursor = (particleCursor + 1) % MAX_PARTICLES;
  const p = particles[i];
  p.life = life;
  p.maxLife = life;
  p.vx = vx;
  p.vy = vy;
  p.vz = vz;
  p.gravity = gravity;
  p.baseAlpha = alpha;
  pPositions[i * 3] = x;
  pPositions[i * 3 + 1] = y;
  pPositions[i * 3 + 2] = z;
  pColors[i * 3] = color.r;
  pColors[i * 3 + 1] = color.g;
  pColors[i * 3 + 2] = color.b;
  pSizes[i] = size;
  pAlphas[i] = alpha;
}

function burst(position, colorHex, count = 14, opts = {}) {
  const base = new THREE.Color(colorHex);
  const { speed = 4.5, life = 0.55, size = 0.5, gravity = 2, up = 0.8, alpha = 0.9 } = opts;
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * TAU;
    const u = rand(-1, 1);
    const r = Math.sqrt(Math.max(0, 1 - u * u));
    const dx = Math.cos(theta) * r;
    const dy = u;
    const dz = Math.sin(theta) * r;
    const sp = speed * rand(0.3, 1);
    const color = base.clone().offsetHSL(rand(-0.02, 0.02), 0, rand(0, 0.12));
    emitParticle(
      position.x + dx * 0.3, position.y + dy * 0.3, position.z + dz * 0.25,
      dx * sp, Math.abs(dy) * sp * 0.7 + up, dz * sp,
      color, size * rand(0.55, 1.35), life * rand(0.55, 1.1), gravity, alpha
    );
  }
}

function updateParticles(dt) {
  let any = false;
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const p = particles[i];
    if (p.life <= 0) {
      if (pAlphas[i] !== 0) {
        pAlphas[i] = 0;
        pPositions[i * 3 + 1] = -999;
        any = true;
      }
      continue;
    }
    p.life -= dt;
    if (p.life <= 0) {
      pAlphas[i] = 0;
      pPositions[i * 3 + 1] = -999;
      any = true;
      continue;
    }
    p.vy -= p.gravity * dt;
    pPositions[i * 3] += p.vx * dt;
    pPositions[i * 3 + 1] += p.vy * dt;
    pPositions[i * 3 + 2] += p.vz * dt;
    pAlphas[i] = Math.pow(p.life / p.maxLife, 1.15) * p.baseAlpha;
    any = true;
  }
  if (any && particlePoints) {
    const attrs = particlePoints.geometry.attributes;
    attrs.position.needsUpdate = true;
    attrs.aColor.needsUpdate = true;
    attrs.aSize.needsUpdate = true;
    attrs.aAlpha.needsUpdate = true;
  }
}

function resetParticles() {
  for (let i = 0; i < MAX_PARTICLES; i++) {
    particles[i].life = 0;
    pAlphas[i] = 0;
    pPositions[i * 3 + 1] = -999;
  }
  if (particlePoints) {
    particlePoints.geometry.attributes.position.needsUpdate = true;
    particlePoints.geometry.attributes.aAlpha.needsUpdate = true;
  }
  exhaustAccumulator = 0;
}

/* -------------------------------------------------------------------------- */
/* textures                                                                   */
/* -------------------------------------------------------------------------- */

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.28, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* -------------------------------------------------------------------------- */
/* scene                                                                      */
/* -------------------------------------------------------------------------- */

function initScene() {
  const canvas = $('scene');
  renderer = new THREE.WebGLRenderer({
    canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false,
  });
  renderer.setClearColor(0x141b33, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 600);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.1, 0.3, 0.93);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  glowTexture = makeGlowTexture();

  /* sky dome ---------------------------------------------------------------- */
  const skyUniforms = {
    uTop: { value: new THREE.Color(0x111c3e) },
    uMid: { value: new THREE.Color(0x283662) },
    uBottom: { value: new THREE.Color(0x56608d) },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uBottom;
      varying vec3 vDir;
      void main() {
        float h = normalize(vDir).y;
        vec3 c = mix(uBottom, uMid, smoothstep(-0.38, 0.08, h));
        c = mix(c, uTop, smoothstep(0.04, 0.62, h));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  skyDome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), skyMat);
  skyDome.renderOrder = -10;
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  /* stars ------------------------------------------------------------------- */
  starGroup = new THREE.Group();
  scene.add(starGroup);
  const starCount = 420;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const tints = [0xf3efe6, 0xcfe0ec, 0xe6d9c9, 0xd5cbea];
  const c = new THREE.Color();
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * TAU;
    const y = rand(-0.1, 1);
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const radius = rand(170, 250);
    starPos[i * 3] = Math.cos(theta) * r * radius;
    starPos[i * 3 + 1] = y * radius;
    starPos[i * 3 + 2] = Math.sin(theta) * r * radius;
    c.set(tints[Math.floor(Math.random() * tints.length)]);
    starCol[i * 3] = c.r;
    starCol[i * 3 + 1] = c.g;
    starCol[i * 3 + 2] = c.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      size: 1.4, sizeAttenuation: true, vertexColors: true, transparent: true,
      opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    })
  );
  stars.frustumCulled = false;
  starGroup.add(stars);

  /* earth ------------------------------------------------------------------- */
  earthGroup = new THREE.Group();
  earthGroup.position.set(13, 21, -58);
  const earth = new THREE.Mesh(
    new THREE.SphereGeometry(3.4, 32, 22),
    new THREE.MeshStandardMaterial({
      color: 0x9dbdd8, emissive: 0x2a4664, emissiveIntensity: 0.55,
      roughness: 0.88, metalness: 0.04,
    })
  );
  earth.rotation.z = 0.35;
  earthGroup.add(earth);
  const atmo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, color: 0x9cc4e0, transparent: true, opacity: 0.32,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  }));
  atmo.scale.set(12, 12, 1);
  earthGroup.add(atmo);
  scene.add(earthGroup);

  /* lights ------------------------------------------------------------------ */
  const hemi = new THREE.HemisphereLight(0xd2def0, 0x4a4c70, 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xf3e9dc, 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -14;
  sun.shadow.camera.right = 14;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 60;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  sun.position.set(-8, 24, 16);
  scene.add(sun);
  scene.add(sun.target);
  scene.userData.sun = sun;

  terrainGroup = new THREE.Group();
  scene.add(terrainGroup);

  buildLander();
  initParticles();
}

/* -------------------------------------------------------------------------- */
/* lander model                                                               */
/* -------------------------------------------------------------------------- */

function cylinderBetween(a, b, radius, material, parent) {
  const va = new THREE.Vector3(a[0], a[1], a[2] || 0);
  const vb = new THREE.Vector3(b[0], b[1], b[2] || 0);
  const dir = new THREE.Vector3().subVectors(vb, va);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, 8);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(mesh);
  return mesh;
}

function buildLander() {
  landerGroup = new THREE.Group();
  landerModel = new THREE.Group();
  landerGroup.add(landerModel);
  scene.add(landerGroup);

  const ivory = new THREE.MeshStandardMaterial({ color: 0xefe6d8, roughness: 0.46, metalness: 0.14 });
  const cream = new THREE.MeshStandardMaterial({ color: 0xd6c8b2, roughness: 0.52, metalness: 0.1 });
  const slate = new THREE.MeshStandardMaterial({ color: 0x424e6c, roughness: 0.48, metalness: 0.3 });
  const gold = new THREE.MeshStandardMaterial({
    color: 0xd9b98d, roughness: 0.42, metalness: 0.3, emissive: 0x5a4526, emissiveIntensity: 0.25,
  });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x2c4a66, roughness: 0.18, metalness: 0.4, emissive: 0x3d6a84, emissiveIntensity: 0.55,
  });
  const mint = new THREE.MeshBasicMaterial({ color: 0xa8d3c4, toneMapped: false });

  /* body ------------------------------------------------------------------ */
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.72, 0.82, 8), ivory);
  body.position.y = 0.1;
  landerModel.add(body);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.56, 0.24, 8), cream);
  cap.position.y = 0.63;
  landerModel.add(cap);

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.615, 0.055, 8, 24), gold);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.16;
  landerModel.add(band);

  const windowMesh = new THREE.Mesh(new THREE.SphereGeometry(0.27, 18, 12), glass);
  windowMesh.scale.set(1, 0.85, 0.55);
  windowMesh.position.set(0, 0.32, 0.5);
  landerModel.add(windowMesh);
  const windowRim = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.045, 8, 24), cream);
  windowRim.position.set(0, 0.32, 0.62);
  landerModel.add(windowRim);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 6), slate);
  antenna.position.set(0.28, 0.98, 0);
  landerModel.add(antenna);
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), mint);
  antennaTip.position.set(0.28, 1.25, 0);
  landerModel.add(antennaTip);

  /* legs ------------------------------------------------------------------ */
  for (const side of [-1, 1]) {
    cylinderBetween([side * 0.48, -0.06, 0.12], [side * 0.95, -0.95, 0.12], 0.045, slate, landerModel);
    cylinderBetween([side * 0.42, -0.1, -0.25], [side * 0.92, -0.95, -0.25], 0.038, slate, landerModel);
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), slate);
    foot.scale.set(1.15, 0.5, 1.15);
    foot.position.set(side * 0.95, -0.96, 0.02);
    landerModel.add(foot);
  }
  const backLeg = cylinderBetween([0, -0.12, -0.5], [0, -0.92, -0.82], 0.04, slate, landerModel);
  backLeg.castShadow = true;
  const backFoot = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), slate);
  backFoot.scale.set(1.1, 0.5, 1.1);
  backFoot.position.set(0, -0.94, -0.82);
  landerModel.add(backFoot);

  /* engine nozzle --------------------------------------------------------- */
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.34, 12, 1, true), slate);
  nozzle.material = slate.clone();
  nozzle.material.side = THREE.DoubleSide;
  nozzle.position.y = -0.48;
  landerModel.add(nozzle);

  /* thruster flame -------------------------------------------------------- */
  flameGroup = new THREE.Group();
  flameGroup.position.y = -0.6;
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xf1c596, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xfff0d8, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const outerGeo = new THREE.ConeGeometry(0.24, 1.25, 12, 1, true);
  outerGeo.rotateX(Math.PI);
  outerGeo.translate(0, -0.62, 0);
  flameOuter = new THREE.Mesh(outerGeo, flameMat);
  const innerGeo = new THREE.ConeGeometry(0.11, 0.78, 10, 1, true);
  innerGeo.rotateX(Math.PI);
  innerGeo.translate(0, -0.39, 0);
  flameInner = new THREE.Mesh(innerGeo, innerMat);
  flameGroup.add(flameOuter, flameInner);
  flameGroup.visible = false;
  landerModel.add(flameGroup);

  thrusterLight = new THREE.PointLight(0xf3c89a, 0, 9, 2);
  thrusterLight.position.set(0, -1.0, 0.4);
  landerModel.add(thrusterLight);

  /* RCS puffs -------------------------------------------------------------- */
  const rcsMatL = new THREE.SpriteMaterial({
    map: glowTexture, color: 0xf3dfc4, transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  rcsLeft = new THREE.Sprite(rcsMatL);
  rcsLeft.scale.set(0.9, 0.9, 1);
  rcsLeft.position.set(0.82, 0.22, 0.3);
  rcsLeft.visible = false;
  landerModel.add(rcsLeft);
  rcsRight = new THREE.Sprite(rcsMatL.clone());
  rcsRight.scale.set(0.9, 0.9, 1);
  rcsRight.position.set(-0.82, 0.22, 0.3);
  rcsRight.visible = false;
  landerModel.add(rcsRight);

  landerModel.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = false;
    }
  });
  flameGroup.traverse((obj) => {
    if (obj.isMesh) obj.castShadow = false;
  });
}

/* -------------------------------------------------------------------------- */
/* terrain                                                                    */
/* -------------------------------------------------------------------------- */

function createTerrainData(siteNumber) {
  const padWidth = Math.max(3.2, 7.0 - (siteNumber - 1) * 0.45);
  const candidates = [-13, -8.5, -4.5, 4.5, 8.5, 13];
  const padX = candidates[Math.floor(Math.random() * candidates.length)];
  let startX = rand(-4, 4);
  if (Math.abs(padX - startX) < 4.6) {
    startX = padX > 0 ? rand(-4.5, -0.5) : rand(0.5, 4.5);
  }
  const padY = 0.9 + Math.random() * 0.9;
  const seedA = Math.random() * TAU;
  const seedB = Math.random() * TAU;
  const seedC = Math.random() * TAU;

  const raw = [];
  for (let x = TERRAIN_MIN_X; x <= TERRAIN_MAX_X + 1e-6; x += TERRAIN_STEP) {
    const h =
      1.7 +
      1.15 * Math.sin(x * 0.28 + seedA) +
      0.55 * Math.sin(x * 0.63 + seedB) +
      0.28 * Math.sin(x * 1.27 + seedC);
    raw.push({ x, y: Math.max(0.25, h) });
  }
  const x0 = padX - padWidth / 2;
  const x1 = padX + padWidth / 2;
  const blend = 1.5;
  const points = raw.map((p) => {
    if (p.x >= x0 && p.x <= x1) return { x: p.x, y: padY };
    if (p.x < x0 && p.x > x0 - blend) {
      const t = (p.x - (x0 - blend)) / blend;
      return { x: p.x, y: lerp(p.y, padY, t * t * (3 - 2 * t)) };
    }
    if (p.x > x1 && p.x < x1 + blend) {
      const t = (x1 + blend - p.x) / blend;
      return { x: p.x, y: lerp(p.y, padY, t * t * (3 - 2 * t)) };
    }
    return p;
  });

  const startY = 19 + Math.min(12, (siteNumber - 1) * 1.15);
  const gravity = GRAVITY_BASE + Math.min(0.65, (siteNumber - 1) * 0.06);
  return {
    site: siteNumber,
    points,
    pad: { x: padX, x0, x1, y: padY, width: padWidth },
    startX,
    startY,
    gravity,
    seeds: { seedA, seedB, seedC },
  };
}

function groundHeightAt(x) {
  if (!siteData) return 0;
  const pts = siteData.points;
  const cx = clamp(x, TERRAIN_MIN_X, TERRAIN_MAX_X);
  const f = (cx - TERRAIN_MIN_X) / TERRAIN_STEP;
  const i = clamp(Math.floor(f), 0, pts.length - 2);
  const t = clamp(f - i, 0, 1);
  return lerp(pts[i].y, pts[i + 1].y, t);
}

function clearTerrainGroup() {
  if (!terrainGroup) return;
  const disposed = new Set();
  terrainGroup.traverse((obj) => {
    if (obj.isMesh || obj.isLine) {
      if (obj.geometry && !disposed.has(obj.geometry)) {
        disposed.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) if (m && m.dispose) m.dispose();
    }
  });
  terrainGroup.clear();
  beaconLights = [];
}

function rebuildTerrain() {
  clearTerrainGroup();
  const pts = siteData.points;
  const pad = siteData.pad;
  const xMin = pts[0].x;
  const xMax = pts[pts.length - 1].x;

  /* terrain slab ----------------------------------------------------------- */
  const shape = new THREE.Shape();
  shape.moveTo(xMin, -14);
  shape.lineTo(xMax, -14);
  shape.lineTo(xMax, pts[pts.length - 1].y);
  for (let i = pts.length - 2; i >= 0; i--) shape.lineTo(pts[i].x, pts[i].y);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 12, bevelEnabled: false, steps: 1, curveSegments: 1 });
  geo.translate(0, 0, -6);
  const terrainMat = new THREE.MeshStandardMaterial({ color: 0xaea8c8, roughness: 0.92, metalness: 0.04 });
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.receiveShadow = true;
  terrainGroup.add(terrain);

  /* rim highlight ---------------------------------------------------------- */
  const rimPos = [];
  for (const p of pts) rimPos.push(p.x, p.y + 0.015, 6.01);
  const rimGeo = new THREE.BufferGeometry();
  rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3));
  const rim = new THREE.Line(rimGeo, new THREE.LineBasicMaterial({ color: 0xd9d3e8, transparent: true, opacity: 0.55 }));
  rim.frustumCulled = false;
  terrainGroup.add(rim);

  /* distant mountains ------------------------------------------------------ */
  for (let layer = 0; layer < 2; layer++) {
    const mShape = new THREE.Shape();
    const mMin = -70;
    const mMax = 70;
    mShape.moveTo(mMin, -6);
    mShape.lineTo(mMax, -6);
    let prevX = mMax;
    const mPts = [];
    for (let x = mMin; x <= mMax; x += 3.2) {
      const y =
        (layer === 0 ? 3.4 : 5.0) +
        (layer === 0 ? 1.8 : 2.2) * Math.sin(x * 0.11 + siteData.seeds.seedA * 0.5 + layer * 1.7) +
        (layer === 0 ? 0.8 : 1.0) * Math.sin(x * 0.27 + siteData.seeds.seedB * 0.5 + layer);
      mPts.push({ x, y: Math.max(1.2, y) });
    }
    mShape.lineTo(prevX, mPts[mPts.length - 1].y);
    for (let i = mPts.length - 1; i >= 0; i--) mShape.lineTo(mPts[i].x, mPts[i].y);
    mShape.closePath();
    const mGeo = new THREE.ExtrudeGeometry(mShape, { depth: 1.5, bevelEnabled: false, steps: 1, curveSegments: 1 });
    const mMesh = new THREE.Mesh(
      mGeo,
      new THREE.MeshBasicMaterial({ color: layer === 0 ? 0x46527d : 0x3a4570, fog: false })
    );
    mMesh.position.z = layer === 0 ? -20 : -30;
    terrainGroup.add(mMesh);
  }

  /* rocks ------------------------------------------------------------------ */
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6d6a8c, roughness: 0.9, metalness: 0.04, flatShading: true });
  for (let i = 0; i < 9; i++) {
    const x = rand(-30, 30);
    if (x > pad.x0 - 1.6 && x < pad.x1 + 1.6) continue;
    const size = rand(0.24, 0.55);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), rockMat);
    rock.position.set(x, groundHeightAt(x) + size * 0.45, rand(-3.2, 3.2));
    rock.rotation.set(rand(0, TAU), rand(0, TAU), rand(0, TAU));
    rock.castShadow = true;
    terrainGroup.add(rock);
  }

  /* landing pad ------------------------------------------------------------ */
  const padMat = new THREE.MeshStandardMaterial({
    color: 0xe8d5ae, roughness: 0.58, metalness: 0.08, emissive: 0x6b5a3a, emissiveIntensity: 0.22,
  });
  const padMesh = new THREE.Mesh(new RoundedBoxGeometry(pad.width, 0.16, 2.7, 2, 0.05), padMat);
  padMesh.position.set(pad.x, pad.y + 0.05, 0);
  padMesh.receiveShadow = true;
  terrainGroup.add(padMesh);

  const markMat = new THREE.MeshBasicMaterial({ color: 0x9c8a66 });
  for (const off of [-0.5, 0.5]) {
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 1.8), markMat);
    mark.position.set(pad.x + off, pad.y + 0.14, 0);
    terrainGroup.add(mark);
  }

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a5674, roughness: 0.5, metalness: 0.3 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xa8d3c4, toneMapped: false });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bx = pad.x + sx * (pad.width / 2 - 0.14);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6), poleMat);
      pole.position.set(bx, pad.y + 0.3, sz * 1.12);
      terrainGroup.add(pole);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), beaconMat);
      lamp.position.set(bx, pad.y + 0.55, sz * 1.12);
      terrainGroup.add(lamp);
      beaconLights.push(lamp);
    }
  }
  const padGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, color: 0xa8d3c4, transparent: true, opacity: 0.22,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  }));
  padGlow.scale.set(pad.width * 1.1, 3.2, 1);
  padGlow.position.set(pad.x, pad.y + 0.4, 0.6);
  terrainGroup.add(padGlow);
}

/* -------------------------------------------------------------------------- */
/* rings + fx                                                                 */
/* -------------------------------------------------------------------------- */

function spawnRing(position, colorHex, size = 1) {
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 56), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(position.x, position.y + 0.12, 0);
  mesh.renderOrder = 6;
  scene.add(mesh);
  rings.push({ mesh, age: 0, life: 0.6, size });
}

function updateRings(dt) {
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.age += dt;
    const k = r.age / r.life;
    if (k >= 1) {
      scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
      rings.splice(i, 1);
      continue;
    }
    r.mesh.scale.setScalar(lerp(0.8, 5.2 * r.size, 1 - Math.pow(1 - k, 2.2)));
    r.mesh.material.opacity = 0.55 * (1 - k);
  }
}

function clearRings() {
  for (const r of rings) {
    scene.remove(r.mesh);
    r.mesh.geometry.dispose();
    r.mesh.material.dispose();
  }
  rings.length = 0;
}

/* -------------------------------------------------------------------------- */
/* UI                                                                         */
/* -------------------------------------------------------------------------- */

function cacheUI() {
  Object.assign(ui, {
    app: $('app'),
    scoreValue: $('score-value'),
    bestValue: $('best-value'),
    siteValue: $('site-value'),
    lifePips: Array.from(document.querySelectorAll('.life-pip')),
    altValue: $('alt-value'),
    vsValue: $('vs-value'),
    hsValue: $('hs-value'),
    angleValue: $('angle-value'),
    fuelFill: $('fuel-fill'),
    fuelValue: $('fuel-value'),
    toast: $('toast'),
    toastTitle: $('toast-title'),
    toastSub: $('toast-sub'),
    flash: $('flash'),
    btnExit: $('btn-exit'),
    btnExitMenu: $('btn-exit-menu'),
    btnExitPause: $('btn-exit-pause'),
    btnExitOver: $('btn-exit-over'),
    btnSound: $('btn-sound'),
    btnPause: $('btn-pause'),
    btnStart: $('btn-start'),
    btnResume: $('btn-resume'),
    btnRestartPause: $('btn-restart-pause'),
    btnRetry: $('btn-retry'),
    menuOverlay: $('menu-overlay'),
    pauseOverlay: $('pause-overlay'),
    gameoverOverlay: $('gameover-overlay'),
    webglError: $('webgl-error'),
    menuBest: $('menu-best'),
    recordBadge: $('record-badge'),
    finalScore: $('final-score'),
    finalBest: $('final-best'),
    finalLandings: $('final-landings'),
    finalSite: $('final-site'),
    finalPerfects: $('final-perfects'),
    overSub: $('over-sub'),
    touchButtons: Array.from(document.querySelectorAll('[data-touch-action]')),
  });
}

function setText(el, value) {
  if (!el) return;
  if (textCache.get(el) !== value) {
    textCache.set(el, value);
    el.textContent = value;
  }
}

function updateHUD() {
  if (!siteData) return;
  const gy = groundHeightAt(lander.x);
  const alt = Math.max(0, lander.y - FOOT_OFFSET - gy);
  const vs = -lander.vy;
  const hs = lander.vx;
  const ang = wrapAngle(lander.angle);
  const flying = mode === 'playing' && phase === 'flying';

  setText(ui.altValue, `${alt.toFixed(1)} m`);
  setText(ui.vsValue, `${Math.abs(vs).toFixed(1)} m/s`);
  setText(ui.hsValue, `${Math.abs(hs).toFixed(1)} m/s`);
  setText(ui.angleValue, `${Math.round((ang * 180) / Math.PI)}°`);

  if (ui.vsValue) {
    ui.vsValue.classList.toggle('warn', vs > MAX_VY);
    ui.vsValue.classList.toggle('safe', flying && vs <= MAX_VY);
  }
  if (ui.hsValue) {
    ui.hsValue.classList.toggle('warn', Math.abs(hs) > MAX_VX);
    ui.hsValue.classList.toggle('safe', flying && Math.abs(hs) <= MAX_VX);
  }
  if (ui.angleValue) {
    ui.angleValue.classList.toggle('warn', Math.abs(ang) > MAX_ANGLE);
    ui.angleValue.classList.toggle('safe', flying && Math.abs(ang) <= MAX_ANGLE);
  }

  const pct = Math.round(clamp(lander.fuel, 0, FUEL_MAX));
  setText(ui.fuelValue, `${pct}%`);
  if (ui.fuelFill) {
    ui.fuelFill.style.width = `${clamp(lander.fuel, 0, FUEL_MAX)}%`;
    ui.fuelFill.classList.toggle('low', lander.fuel < 25);
  }
  ui.lifePips.forEach((pip, i) => pip.classList.toggle('lost', i >= lives));
  setText(ui.scoreValue, pad6(score));
  setText(ui.bestValue, pad6(Math.max(best, score)));
  setText(ui.siteValue, String(site));
  setText(ui.menuBest, pad6(best));
  if (ui.btnSound) {
    ui.btnSound.classList.toggle('muted', muted);
    ui.btnSound.setAttribute('aria-label', muted ? '开启声音' : '关闭声音');
    ui.btnSound.setAttribute('aria-pressed', String(muted));
  }
}

function showToast(title, sub = '', kind = 'info') {
  if (!ui.toast) return;
  ui.toast.className = `toast ${kind}`;
  setText(ui.toastTitle, title);
  setText(ui.toastSub, sub);
  void ui.toast.offsetWidth;
  ui.toast.classList.add('show');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    ui.toast.classList.remove('show');
    toastTimer = null;
  }, 1900);
}

function flash(kind = 'hit') {
  if (!ui.flash) return;
  ui.flash.classList.remove('is-hit', 'is-gold');
  void ui.flash.offsetWidth;
  ui.flash.classList.add(kind === 'gold' ? 'is-gold' : 'is-hit');
}

function setOverlay(which) {
  ui.menuOverlay.hidden = which !== 'menu';
  ui.pauseOverlay.hidden = which !== 'pause';
  ui.gameoverOverlay.hidden = which !== 'gameover';
}

function applyMode(next) {
  mode = next;
  if (ui.app) ui.app.dataset.mode = next;
}

function detectTouch() {
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const hoverNone = window.matchMedia && window.matchMedia('(hover: none)').matches;
  const touchPoints = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
  document.body.classList.toggle('touch-device', Boolean(touchPoints && (coarse || hoverNone)));
}

function toggleMute() {
  muted = !muted;
  audio.setMuted(muted);
  persistMuted(muted);
  updateHUD();
  if (!muted) audio.click();
}

function exitToHub() {
  audio.click();
  audio.stopAmbient();
  audio.setThruster(false);
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'orbit:exit', game: 'luna-lander' }, '*');
  } else {
    window.location.href = '../index.html#games';
  }
}

/* -------------------------------------------------------------------------- */
/* game flow                                                                  */
/* -------------------------------------------------------------------------- */

function clearInputs() {
  input.thrust = false;
  input.left = false;
  input.right = false;
  if (ui.touchButtons) ui.touchButtons.forEach((b) => b.classList.remove('is-pressed'));
  audio.setThruster(false);
  thrusting = false;
  rotating = 0;
}

function resetLander() {
  lander.x = siteData.startX;
  lander.y = siteData.startY;
  lander.vx = 0;
  lander.vy = 0;
  lander.angle = 0;
  lander.fuel = FUEL_MAX;
  landerVisible = true;
  lowFuelTimer = 0;
  clearInputs();
}

function loadSite(siteNumber) {
  site = siteNumber;
  siteData = createTerrainData(siteNumber);
  rebuildTerrain();
  resetLander();
  clearRings();
  resetParticles();
}

function enterReady() {
  score = 0;
  lives = LIVES_MAX;
  landings = 0;
  perfectLandings = 0;
  recordAtStart = best;
  transitionTimer = 0;
  loadSite(1);
  phase = 'flying';
  applyMode('ready');
  setOverlay('menu');
  updateHUD();
  snapCamera();
}

function startGame() {
  audio.ensure();
  audio.start();
  audio.startAmbient();
  score = 0;
  lives = LIVES_MAX;
  landings = 0;
  perfectLandings = 0;
  recordAtStart = best;
  transitionTimer = 0;
  loadSite(1);
  phase = 'flying';
  applyMode('playing');
  setOverlay(null);
  updateHUD();
  snapCamera();
  lastFrame = performance.now();
}

function pauseGame() {
  if (mode !== 'playing') return;
  applyMode('paused');
  clearInputs();
  audio.pause();
  audio.stopAmbient();
  setOverlay('pause');
  updateHUD();
  window.requestAnimationFrame(() => {
    if (mode === 'paused' && ui.btnResume) ui.btnResume.focus({ preventScroll: true });
  });
}

function resumeGame() {
  if (mode !== 'paused') return;
  applyMode('playing');
  audio.resume();
  audio.startAmbient();
  setOverlay(null);
  lastFrame = performance.now();
  updateHUD();
}

function gameOver() {
  applyMode('over');
  phase = 'crashed';
  clearInputs();
  audio.stopAmbient();
  audio.setThruster(false);
  audio.gameover();
  const isRecord = score > recordAtStart && score > 0;
  if (score > best) {
    best = score;
    persistBest(best);
  }
  if (ui.recordBadge) ui.recordBadge.hidden = !isRecord;
  setText(ui.finalScore, pad6(score));
  setText(ui.finalBest, pad6(best));
  setText(ui.finalLandings, String(landings));
  setText(ui.finalSite, String(site));
  setText(ui.finalPerfects, String(perfectLandings));
  setText(
    ui.overSub,
    isRecord
      ? '新纪录！月亮今晚记住了你的名字。'
      : landings >= 3
        ? '已经稳稳落下了好几次，下一次再轻一点。'
        : landings >= 1
          ? '成功着陆过，手感还在。再来一次吧。'
          : '别急，先稳住姿态，再慢慢对准着陆坪。'
  );
  setOverlay('gameover');
  updateHUD();
  window.requestAnimationFrame(() => {
    if (mode === 'over' && ui.btnRetry) ui.btnRetry.focus({ preventScroll: true });
  });
}

function nextSite() {
  loadSite(site + 1);
  phase = 'flying';
  transitionTimer = 0;
  showToast(`站点 ${String(site).padStart(2, '0')}`, `新的着陆坪已标记 · 宽 ${siteData.pad.width.toFixed(1)} m`, 'info');
  updateHUD();
  snapCamera();
}

function respawn() {
  resetLander();
  phase = 'flying';
  transitionTimer = 0;
  updateHUD();
  snapCamera();
}

/* -------------------------------------------------------------------------- */
/* flight                                                                     */
/* -------------------------------------------------------------------------- */

function updateFlight(dt) {
  const rot = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  rotating = rot;
  if (rot !== 0) lander.angle = wrapAngle(lander.angle + rot * ROTATE_SPEED * dt);

  let ax = 0;
  let ay = -siteData.gravity;
  thrusting = Boolean(input.thrust && lander.fuel > 0);
  if (thrusting) {
    lander.fuel = Math.max(0, lander.fuel - FUEL_BURN * dt);
    ax += -Math.sin(lander.angle) * THRUST;
    ay += Math.cos(lander.angle) * THRUST;
  }
  audio.setThruster(thrusting);

  lander.vx += ax * dt;
  lander.vy += ay * dt;
  lander.x += lander.vx * dt;
  lander.y += lander.vy * dt;

  if (lander.x < -33) {
    lander.x = -33;
    lander.vx = Math.max(0, lander.vx);
  } else if (lander.x > 33) {
    lander.x = 33;
    lander.vx = Math.min(0, lander.vx);
  }
  if (lander.y > 62) {
    lander.y = 62;
    lander.vy = Math.min(0, lander.vy);
  }

  /* exhaust particles */
  if (thrusting) {
    exhaustAccumulator += dt * 52;
    let guard = 0;
    while (exhaustAccumulator >= 1 && guard < 12) {
      exhaustAccumulator -= 1;
      guard++;
      const dirX = Math.sin(lander.angle);
      const dirY = -Math.cos(lander.angle);
      const nx = lander.x + 0.5 * dirX;
      const ny = lander.y + 0.5 * dirY;
      const sp = rand(2.2, 4.2);
      const color = new THREE.Color(Math.random() < 0.65 ? 0xf1c596 : 0xfff0d8);
      emitParticle(
        nx + rand(-0.12, 0.12), ny + rand(-0.12, 0.12), rand(-0.25, 0.25),
        dirX * sp + lander.vx * 0.35 + rand(-0.6, 0.6),
        dirY * sp + lander.vy * 0.35 + rand(-0.4, 0.4),
        rand(-0.3, 0.3),
        color, rand(0.28, 0.5), rand(0.25, 0.5), 0.6, 0.75
      );
    }
  }

  /* low fuel warning */
  if (lander.fuel > 0 && lander.fuel < 25) {
    lowFuelTimer += dt;
    if (lowFuelTimer >= 0.95) {
      lowFuelTimer = 0;
      audio.lowFuel();
    }
  } else {
    lowFuelTimer = 0;
  }

  /* ground contact -------------------------------------------------------- */
  const gy = groundHeightAt(lander.x);
  if (lander.y - FOOT_OFFSET <= gy) {
    evaluateTouchdown();
  }
}

function evaluateTouchdown() {
  const pad = siteData.pad;
  const onPad = lander.x >= pad.x0 + 0.3 && lander.x <= pad.x1 - 0.3;
  const ang = Math.abs(wrapAngle(lander.angle));
  const vyDown = -lander.vy;
  const vxAbs = Math.abs(lander.vx);
  const soft = onPad && vxAbs <= MAX_VX && vyDown <= MAX_VY && ang <= MAX_ANGLE;

  if (soft) {
    const perfect = vyDown <= PERFECT_VY && vxAbs <= PERFECT_VX && ang <= PERFECT_ANGLE;
    const fuelLeft = lander.fuel;
    lander.y = pad.y + FOOT_OFFSET;
    lander.x = clamp(lander.x, pad.x0 + 0.35, pad.x1 - 0.35);
    lander.vx = 0;
    lander.vy = 0;
    lander.angle = 0;
    clearInputs();
    phase = 'cleared';
    transitionTimer = 1.9;
    landings += 1;

    let gain = 100 + Math.round(fuelLeft) + (site - 1) * 20;
    if (perfect) {
      perfectLandings += 1;
      gain += 100;
    }
    score += gain;
    if (score > best) {
      best = score;
      persistBest(best);
    }
    shake = Math.max(shake, 0.05);
    spawnRing({ x: pad.x, y: pad.y }, 0xe9d5ad, 1.2);
    burst({ x: lander.x, y: pad.y + 0.15, z: 0 }, 0xe7d6b8, 22, {
      speed: 3.4, life: 0.8, size: 0.5, gravity: 1.2, up: 0.35, alpha: 0.75,
    });
    burst({ x: lander.x, y: pad.y + 0.3, z: 0 }, 0xcbb9e2, 10, {
      speed: 2.2, life: 0.7, size: 0.42, gravity: -0.3, up: 0.8, alpha: 0.6,
    });
    if (perfect) {
      audio.perfect();
      flash('gold');
      showToast(`完美着陆 +${gain}`, `轻得像一片羽毛 · 剩余燃料 ${Math.round(fuelLeft)}%`, 'perfect');
    } else {
      audio.land();
      showToast(`着陆成功 +${gain}`, `站点 ${site} · 剩余燃料 ${Math.round(fuelLeft)}%`, 'success');
    }
    updateHUD();
    return;
  }

  /* crash ------------------------------------------------------------------ */
  phase = 'crashed';
  transitionTimer = 1.5;
  lives -= 1;
  landerVisible = false;
  clearInputs();
  shake = Math.max(shake, 0.28);
  flash('hit');
  audio.crash();
  burst({ x: lander.x, y: lander.y, z: 0 }, 0xf1c596, 28, {
    speed: 7.2, life: 0.85, size: 0.85, gravity: 3.2, up: 1.5, alpha: 0.9,
  });
  burst({ x: lander.x, y: lander.y, z: 0 }, 0xd3cae2, 14, {
    speed: 5.2, life: 0.7, size: 0.7, gravity: 2.4, up: 0.9, alpha: 0.8,
  });
  showToast('坠毁', lives > 0 ? `还剩 ${lives} 台着陆器` : '所有着陆器都已损毁', 'crash');
  updateHUD();
  if (lives <= 0) gameOver();
}

/* -------------------------------------------------------------------------- */
/* camera + visuals                                                           */
/* -------------------------------------------------------------------------- */

function cameraGoal() {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const aspect = Math.max(0.25, camera.aspect || 1);
  const dx = Math.abs(lander.x - siteData.pad.x);
  const needWidth = Math.max(10.5, dx + 7.2);
  const needHeight = Math.max(9.5, lander.y - siteData.pad.y + 9.5);
  const distW = needWidth / (2 * tanHalf * aspect);
  const distH = needHeight / (2 * tanHalf);
  const dist = Math.max(13.5, distW, distH);
  return {
    dist,
    tx: (lander.x + siteData.pad.x) * 0.5,
    ty: (lander.y + siteData.pad.y) * 0.5 + 0.6,
  };
}

function updateCamera(dt, snap = false) {
  if (!camera || !siteData) return;
  const goal = cameraGoal();
  const k = snap ? 1 : 1 - Math.exp(-3.2 * dt);
  camDist += (goal.dist - camDist) * k;
  camTarget.x += (goal.tx - camTarget.x) * k;
  camTarget.y += (goal.ty - camTarget.y) * k;
  const sx = (Math.random() - 0.5) * shake;
  const sy = (Math.random() - 0.5) * shake * 0.8;
  camera.position.set(camTarget.x + sx, camTarget.y + sy, camDist);
  camera.lookAt(camTarget.x, camTarget.y, 0);
  shake *= Math.exp(-7 * dt);
  skyDome.position.copy(camera.position);
  starGroup.position.copy(camera.position);
}

function snapCamera() {
  if (!camera || !siteData) return;
  camDist = cameraGoal().dist;
  const goal = cameraGoal();
  camTarget.set(goal.tx, goal.ty, 0);
  updateCamera(0, true);
}

function updateLanderVisual(dt) {
  if (!landerGroup) return;
  landerGroup.position.set(lander.x, lander.y, 0);
  landerGroup.rotation.z = lander.angle;
  landerGroup.visible = landerVisible;
  const flameOn = thrusting && mode === 'playing' && phase === 'flying' && landerVisible;
  if (flameGroup) {
    flameGroup.visible = flameOn;
    if (flameOn) {
      const flick = 0.85 + Math.sin(elapsed * 47) * 0.08 + Math.random() * 0.08;
      flameGroup.scale.set(0.9 + Math.random() * 0.12, flick, 0.9 + Math.random() * 0.12);
      flameGroup.rotation.z = Math.sin(elapsed * 23) * 0.03;
    }
  }
  if (thrusterLight) thrusterLight.intensity = flameOn ? 3.6 + Math.random() * 1.4 : 0;
  const rotatingNow = rotating !== 0 && mode === 'playing' && phase === 'flying';
  if (rcsLeft) {
    rcsLeft.visible = rotatingNow && rotating > 0;
    rcsLeft.material.opacity = 0.45 + Math.random() * 0.2;
  }
  if (rcsRight) {
    rcsRight.visible = rotatingNow && rotating < 0;
    rcsRight.material.opacity = 0.45 + Math.random() * 0.2;
  }
  if (beaconLights.length) {
    const pulse = 0.75 + Math.sin(elapsed * 2.2) * 0.25;
    for (const lamp of beaconLights) lamp.scale.setScalar(pulse);
  }
}

function updateBackdrop(dt) {
  if (earthGroup) earthGroup.rotation.y += dt * 0.02;
  const sun = scene.userData.sun;
  if (sun && siteData) {
    sun.position.set(lander.x - 10, lander.y + 16, 18);
    sun.target.position.set(lander.x, lander.y - 3, 0);
    sun.target.updateMatrixWorld();
  }
}

function tick(dt) {
  elapsed += dt;
  if (mode === 'playing') {
    if (phase === 'flying') {
      updateFlight(dt);
    } else if (phase === 'cleared' || phase === 'crashed') {
      transitionTimer -= dt;
      if (transitionTimer <= 0) {
        if (phase === 'cleared') nextSite();
        else if (phase === 'crashed' && lives > 0) respawn();
      }
    }
  }
  updateParticles(dt);
  updateRings(dt);
  updateLanderVisual(dt);
  updateBackdrop(dt);
  updateCamera(dt);
  updateHUD();
}

function frame(now) {
  if (!running) return;
  rafId = window.requestAnimationFrame(frame);
  if (!lastFrame) lastFrame = now;
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (!manual) tick(dt);
  if (composer) composer.render();
}

/* -------------------------------------------------------------------------- */
/* input                                                                      */
/* -------------------------------------------------------------------------- */

function isControlTarget(target) {
  return Boolean(target && target.closest && target.closest('button, a, input, textarea, select, dialog'));
}

function onKeyDown(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const code = event.code;
  const onControl = isControlTarget(event.target);

  if (code === 'KeyM') {
    if (!event.repeat) toggleMute();
    return;
  }

  if (code === 'KeyP' || code === 'Escape') {
    if (mode === 'playing') {
      event.preventDefault();
      if (!event.repeat) pauseGame();
    } else if (mode === 'paused') {
      event.preventDefault();
      if (!event.repeat) resumeGame();
    }
    return;
  }

  if (mode === 'ready' || mode === 'over') {
    if ((code === 'Space' || code === 'Enter') && !onControl && !event.repeat) {
      event.preventDefault();
      startGame();
    }
    return;
  }

  if (mode === 'paused') {
    if (code === 'Enter' && !onControl && !event.repeat) {
      event.preventDefault();
      resumeGame();
    } else if (code === 'KeyR' && !event.repeat) {
      startGame();
    }
    return;
  }

  if (mode !== 'playing') return;

  if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
    event.preventDefault();
    input.thrust = true;
  } else if (code === 'KeyA' || code === 'ArrowLeft') {
    event.preventDefault();
    input.left = true;
  } else if (code === 'KeyD' || code === 'ArrowRight') {
    event.preventDefault();
    input.right = true;
  }
}

function onKeyUp(event) {
  const code = event.code;
  if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') input.thrust = false;
  else if (code === 'KeyA' || code === 'ArrowLeft') input.left = false;
  else if (code === 'KeyD' || code === 'ArrowRight') input.right = false;
}

function bindUI() {
  ui.btnStart.addEventListener('click', () => startGame());
  ui.btnResume.addEventListener('click', () => resumeGame());
  ui.btnRestartPause.addEventListener('click', () => startGame());
  ui.btnRetry.addEventListener('click', () => startGame());
  ui.btnPause.addEventListener('click', () => {
    if (mode === 'playing') pauseGame();
    else if (mode === 'paused') resumeGame();
  });
  ui.btnSound.addEventListener('click', () => toggleMute());
  ui.btnExit.addEventListener('click', exitToHub);
  ui.btnExitMenu.addEventListener('click', exitToHub);
  ui.btnExitPause.addEventListener('click', exitToHub);
  ui.btnExitOver.addEventListener('click', exitToHub);

  for (const button of ui.touchButtons) {
    const action = button.getAttribute('data-touch-action');
    const press = (event) => {
      event.preventDefault();
      if (mode !== 'playing') return;
      button.classList.add('is-pressed');
      audio.ensure();
      if (action === 'left') input.left = true;
      else if (action === 'right') input.right = true;
      else if (action === 'thrust') input.thrust = true;
      try { button.setPointerCapture(event.pointerId); } catch { /* best effort */ }
    };
    const release = (event) => {
      if (event) event.preventDefault?.();
      button.classList.remove('is-pressed');
      if (action === 'left') input.left = false;
      else if (action === 'right') input.right = false;
      else if (action === 'thrust') input.thrust = false;
    };
    button.addEventListener('pointerdown', press);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => window.setTimeout(resize, 120));
  window.addEventListener('blur', () => {
    clearInputs();
    if (mode === 'playing') pauseGame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'playing') pauseGame();
  });
  window.addEventListener('pagehide', () => {
    if (score > best) {
      best = score;
      persistBest(best);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* resize                                                                     */
/* -------------------------------------------------------------------------- */

function resize() {
  if (!renderer || !camera) return;
  detectTouch();
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, width < 760 ? 1.6 : 1.8);
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  composer.setPixelRatio(dpr);
  composer.setSize(width, height);
  camera.aspect = width / Math.max(1, height);
  camera.updateProjectionMatrix();
  if (bloomPass) bloomPass.strength = width < 760 ? 0.08 : 0.1;
  snapCamera();
}

/* -------------------------------------------------------------------------- */
/* debug API                                                                  */
/* -------------------------------------------------------------------------- */

function setupDebugApi() {
  if (!new URLSearchParams(window.location.search).has('debug')) return;
  const getState = () => ({
    mode,
    phase,
    site,
    score,
    best,
    lives,
    landings,
    perfectLandings,
    transitionTimer,
    fuel: lander.fuel,
    lander: { x: lander.x, y: lander.y, vx: lander.vx, vy: lander.vy, angle: lander.angle },
    pad: siteData ? { ...siteData.pad } : null,
    startX: siteData?.startX ?? 0,
    startY: siteData?.startY ?? 0,
    gravity: siteData?.gravity ?? 0,
    groundY: groundHeightAt(lander.x),
    manual,
    muted,
    audio: audio.getState(),
    input: { ...input },
    overlays: {
      menu: !ui.menuOverlay.hidden,
      pause: !ui.pauseOverlay.hidden,
      gameover: !ui.gameoverOverlay.hidden,
      webgl: !ui.webglError.hidden,
    },
    hasRenderer: Boolean(renderer),
    hash: window.location.hash,
  });
  window.__LANDER_DEBUG__ = {
    getState,
    start: () => startGame(),
    pause: () => pauseGame(),
    resume: () => resumeGame(),
    restart: () => startGame(),
    exit: () => exitToHub(),
    setManual(value) {
      manual = Boolean(value);
      lastFrame = performance.now();
      return manual;
    },
    advance(seconds) {
      let remaining = Math.max(0, Number(seconds) || 0);
      let guard = 0;
      while (remaining > 1e-6 && guard < 60000) {
        const step = Math.min(remaining, 1 / 60);
        tick(step);
        remaining -= step;
        guard++;
      }
      return getState();
    },
    teleport(x, y, vx = 0, vy = 0, angle = 0) {
      if (mode !== 'playing') return false;
      lander.x = Number(x) || 0;
      lander.y = Number(y) || 0;
      lander.vx = Number(vx) || 0;
      lander.vy = Number(vy) || 0;
      lander.angle = Number(angle) || 0;
      landerVisible = true;
      return true;
    },
    setFuel(value) {
      lander.fuel = clamp(Number(value) || 0, 0, FUEL_MAX);
      updateHUD();
      return lander.fuel;
    },
    setLives(value) {
      lives = clamp(Math.floor(Number(value) || 0), 0, LIVES_MAX);
      updateHUD();
      return lives;
    },
    setInput(next = {}) {
      if ('thrust' in next) input.thrust = Boolean(next.thrust);
      if ('left' in next) input.left = Boolean(next.left);
      if ('right' in next) input.right = Boolean(next.right);
      return { ...input };
    },
    groundY(x) {
      return groundHeightAt(Number(x) || 0);
    },
    setBest(value) {
      best = Math.max(0, Math.floor(Number(value) || 0));
      recordAtStart = best;
      persistBest(best);
      updateHUD();
      return best;
    },
    resetBest() {
      best = 0;
      recordAtStart = 0;
      persistBest(0);
      updateHUD();
      return best;
    },
    project(x, y, z = 0) {
      if (!camera) return null;
      camera.updateMatrixWorld();
      const v = new THREE.Vector3(x, y, z).project(camera);
      return {
        x: (v.x * 0.5 + 0.5) * window.innerWidth,
        y: (-v.y * 0.5 + 0.5) * window.innerHeight,
        z: v.z,
      };
    },
  };
}

/* -------------------------------------------------------------------------- */
/* boot                                                                       */
/* -------------------------------------------------------------------------- */

function boot() {
  cacheUI();
  loadPrefs();
  updateHUD();
  setupDebugApi();
  try {
    initScene();
    resize();
    bindUI();
    enterReady();
    running = true;
    lastFrame = performance.now();
    rafId = window.requestAnimationFrame(frame);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('LUNA LANDER failed to boot:', err);
    applyMode('error');
    if (ui.webglError) ui.webglError.hidden = false;
    if (ui.menuOverlay) ui.menuOverlay.hidden = true;
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
