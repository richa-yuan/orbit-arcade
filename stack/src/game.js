/**
 * SKY STACK — ORBIT ARCADE cabinet 03.
 *
 * A 3D tower-stacking game built with Three.js:
 *  - a slab slides back and forth above the tower; drop it at the right moment
 *  - the movement axis alternates between X and Z on every layer
 *  - the part that hangs over the edge is sliced off and tumbles away
 *  - perfect drops keep the full width, build a streak and restore width every 4 in a row
 *  - the sky drifts from golden hour into a starry night as the tower climbs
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

const BH = 0.72; // block height
const START_SIZE = 4.2; // initial tower footprint
const BASE_SIZE = 5.15;
const RECOVERY_EVERY = 4; // consecutive perfects needed to recover width
const RECOVERY_AMOUNT = 0.16;
const MILESTONE_EVERY = 10;
const SKY_FULL_LAYERS = 40;
const RANGE_MIN = 2.7;
const HALF_CYCLE_START = 1.2;
const HALF_CYCLE_MIN = 0.5;
const HALF_CYCLE_STEP = 0.018;

const BEST_KEY = 'orbit-arcade.sky-stack.best';
const MUTE_KEY = 'orbit-arcade.muted';

// Soft, low-saturation pastels inspired by Monument Valley's sun-washed
// architecture: terracotta, sand, dusty rose, lavender, muted teal and sage.
const PALETTE = [
  0xd08565, 0xe0a583, 0xd48e91, 0xbb8fa9, 0x9a88c0,
  0x7f97c4, 0x6fa6b3, 0x83b3a1, 0xb0bd8a, 0xe0c184,
];

const SKY_STOPS = [
  { at: 0.0, bottom: 0x6b8fb0, mid: 0x93bcc6, warm: 0xf2c7a3, top: 0xe6a79c },
  { at: 0.35, bottom: 0x647fa6, mid: 0xa39bc8, warm: 0xefc0a8, top: 0xd69a9a },
  { at: 0.7, bottom: 0x465680, mid: 0x7a76a4, warm: 0xb7859b, top: 0x666293 },
  { at: 1.0, bottom: 0x252f4d, mid: 0x3b466c, warm: 0x5b5f85, top: 0x2f3961 },
].map((stop) => ({
  at: stop.at,
  top: new THREE.Color(stop.top),
  mid: new THREE.Color(stop.mid),
  warm: new THREE.Color(stop.warm),
  bottom: new THREE.Color(stop.bottom),
}));

const $ = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (min, max) => min + Math.random() * (max - min);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const pad6 = (value) => String(Math.max(0, Math.floor(value))).padStart(6, '0');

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
    /* private browsing can block localStorage; the game still works */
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
/* globals                                                                    */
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

let mode = 'ready'; // ready | playing | paused | over | error
let score = 0;
let layers = 0;
let perfects = 0;
let streak = 0;
let bestStreak = 0;
let recordAtStart = 0;
let shake = 0;

/** current top surface of the tower (the next block rests here) */
let top = { x: 0, z: 0, w: START_SIZE, d: START_SIZE, y: 0 };
let stack = [];
let moving = null;
let previewTop = null;

const falling = [];
const popAnims = [];
const rings = [];
const materialCache = new Map();

let towerGroup = null;
let previewGroup = null;
let baseGroup = null;
let marker = null;
let skyDome = null;
let skyUniforms = null;
let sunSphere = null;
let sunGlow = null;
let sunLight = null;
let hemiLight = null;
let starPoints = null;
let cloudGroup = null;
let particlePoints = null;

let skyF = 0;
let skyTop = new THREE.Color();
let skyMid = new THREE.Color();
let skyWarm = new THREE.Color();
let skyBottom = new THREE.Color();
const sunWarm = new THREE.Color(0xf7e8d4);
const sunSet = new THREE.Color(0xecc5b1);
const hemiDay = new THREE.Color(0xe4eaf2);
const hemiNight = new THREE.Color(0x8a92b4);
const groundDay = new THREE.Color(0x8d7f89);
const groundNight = new THREE.Color(0x2b3150);
const lightWarm = new THREE.Color(0xfff0e0);
const lightNight = new THREE.Color(0xb1bbd6);

const cam = {
  target: new THREE.Vector3(0, 4, 0),
  dist: 14.2,
  shift: 0,
  az: 0.62,
};

const ui = {};
const textCache = new WeakMap();

/* -------------------------------------------------------------------------- */
/* particles                                                                  */
/* -------------------------------------------------------------------------- */

const MAX_PARTICLES = 180;
const pPositions = new Float32Array(MAX_PARTICLES * 3);
const pColors = new Float32Array(MAX_PARTICLES * 3);
const pSizes = new Float32Array(MAX_PARTICLES);
const pAlphas = new Float32Array(MAX_PARTICLES);
const particles = Array.from({ length: MAX_PARTICLES }, () => ({
  life: 0,
  maxLife: 1,
  vx: 0,
  vy: 0,
  vz: 0,
  gravity: 0,
  baseAlpha: 1,
}));
let particleCursor = 0;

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
        gl_PointSize = min(34.0, aSize * (300.0 / max(1.0, -mv.z)));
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
  const { speed = 4.5, life = 0.6, size = 0.5, gravity = 6, up = 1.4, alpha = 1 } = opts;
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const u = rand(-1, 1);
    const r = Math.sqrt(Math.max(0, 1 - u * u));
    const dx = Math.cos(theta) * r;
    const dy = u;
    const dz = Math.sin(theta) * r;
    const sp = speed * rand(0.3, 1);
    const color = base.clone().offsetHSL(rand(-0.02, 0.02), rand(-0.05, 0.05), rand(0, 0.12));
    emitParticle(
      position.x + dx * 0.35,
      position.y + dy * 0.3,
      position.z + dz * 0.35,
      dx * sp,
      Math.abs(dy) * sp * 0.8 + up,
      dz * sp,
      color,
      size * rand(0.55, 1.35),
      life * rand(0.55, 1.1),
      gravity,
      alpha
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
}

/* -------------------------------------------------------------------------- */
/* procedural textures                                                        */
/* -------------------------------------------------------------------------- */

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCloudTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const puffs = [
    [70, 78, 46], [112, 60, 54], [158, 72, 48], [196, 84, 32],
    [50, 92, 30], [140, 92, 38], [98, 92, 34], [178, 96, 26],
  ];
  for (const [x, y, r] of puffs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* -------------------------------------------------------------------------- */
/* scene                                                                      */
/* -------------------------------------------------------------------------- */

function makeBlockGeometry(w, d) {
  const radius = Math.min(0.11, w * 0.18, d * 0.18, BH * 0.24);
  return new RoundedBoxGeometry(w, BH, d, 3, Math.max(0.01, radius));
}

function getMaterial(color) {
  if (!materialCache.has(color)) {
    materialCache.set(
      color,
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.62,
        metalness: 0.06,
        emissive: color,
        emissiveIntensity: 0.05,
      })
    );
  }
  return materialCache.get(color);
}

function makeBlockMesh(w, d, color) {
  const mesh = new THREE.Mesh(makeBlockGeometry(w, d), getMaterial(color).clone());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function disposeMesh(mesh) {
  if (!mesh) return;
  if (mesh.geometry) mesh.geometry.dispose();
  if (mesh.material) mesh.material.dispose();
}

function initScene() {
  const canvas = $('scene');
  renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setClearColor(0x8fa7ba, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd8c2b4, 40, 170);
  camera = new THREE.PerspectiveCamera(40, 1, 0.1, 900);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.1, 0.3, 0.95);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  /* sky dome ---------------------------------------------------------------- */
  skyUniforms = {
    uTop: { value: new THREE.Color(0xe6a79c) },
    uWarm: { value: new THREE.Color(0xf2c7a3) },
    uMid: { value: new THREE.Color(0x93bcc6) },
    uBottom: { value: new THREE.Color(0x6b8fb0) },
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
      uniform vec3 uWarm;
      uniform vec3 uBottom;
      varying vec3 vDir;
      void main() {
        float h = normalize(vDir).y;
        // The camera looks down at the tower, so the gradient is tuned for the
        // visible elevation band (h ≈ -0.9 … -0.3): deep violet below, rose,
        // sunset orange near the top edge, blue above the horizon.
        vec3 c = mix(uBottom, uMid, smoothstep(-0.88, -0.62, h));
        c = mix(c, uWarm, smoothstep(-0.66, -0.46, h));
        c = mix(c, uTop, smoothstep(-0.44, -0.28, h));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  skyDome = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), skyMat);
  skyDome.renderOrder = -10;
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  /* lights ------------------------------------------------------------------ */
  hemiLight = new THREE.HemisphereLight(0xe9edf4, 0x9a8b93, 1.15);
  scene.add(hemiLight);

  sunLight = new THREE.DirectionalLight(0xfff0e0, 1.95);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.left = -8;
  sunLight.shadow.camera.right = 8;
  sunLight.shadow.camera.top = 8;
  sunLight.shadow.camera.bottom = -8;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 42;
  sunLight.shadow.bias = -0.0006;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);
  scene.add(sunLight.target);

  /* sun --------------------------------------------------------------------- */
  const glowTex = makeGlowTexture();
  sunSphere = new THREE.Mesh(
    new THREE.SphereGeometry(4.6, 28, 18),
    new THREE.MeshBasicMaterial({ color: 0xf7e8d4, fog: false, toneMapped: false })
  );
  scene.add(sunSphere);
  sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xf3ddc6,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      toneMapped: false,
    })
  );
  sunGlow.scale.set(34, 34, 1);
  scene.add(sunGlow);

  /* stars ------------------------------------------------------------------- */
  const starCount = 460;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * Math.PI * 2;
    const y = rand(0.06, 1);
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const radius = rand(230, 330);
    starPos[i * 3] = Math.cos(theta) * r * radius;
    starPos[i * 3 + 1] = y * radius;
    starPos[i * 3 + 2] = Math.sin(theta) * r * radius;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starPoints = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      color: 0xffffff,
      size: 1.6,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    })
  );
  starPoints.frustumCulled = false;
  scene.add(starPoints);

  /* clouds ------------------------------------------------------------------ */
  const cloudTex = makeCloudTexture();
  cloudGroup = new THREE.Group();
  scene.add(cloudGroup);
  const cloudCount = 30;
  for (let i = 0; i < cloudCount; i++) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: cloudTex,
        color: 0xfbf1e6,
        transparent: true,
        opacity: rand(0.26, 0.56),
        depthWrite: false,
        fog: true,
      })
    );
    const angle = Math.random() * Math.PI * 2;
    const radius = rand(11, 40);
    const y = rand(-7, 88);
    sprite.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    const w = rand(8, 19);
    sprite.scale.set(w, w * 0.48, 1);
    cloudGroup.add(sprite);
  }

  /* tower groups ------------------------------------------------------------ */
  towerGroup = new THREE.Group();
  previewGroup = new THREE.Group();
  baseGroup = new THREE.Group();
  scene.add(towerGroup, previewGroup, baseGroup);

  /* base platform ----------------------------------------------------------- */
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x55617c, roughness: 0.62, metalness: 0.08 });
  const baseMesh = new THREE.Mesh(new RoundedBoxGeometry(BASE_SIZE, 0.52, BASE_SIZE, 3, 0.12), baseMat);
  baseMesh.position.y = -0.26;
  baseMesh.receiveShadow = true;
  baseGroup.add(baseMesh);
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xe6c5a0,
    emissive: 0x7d6650,
    emissiveIntensity: 0.25,
    roughness: 0.55,
    metalness: 0.1,
  });
  const trim = new THREE.Mesh(new RoundedBoxGeometry(BASE_SIZE + 0.16, 0.1, BASE_SIZE + 0.16, 2, 0.04), trimMat);
  trim.position.y = -0.055;
  baseGroup.add(trim);

  /* aim marker (thin glowing strip across the top of the tower) ------------- */
  const markerMat = new THREE.MeshBasicMaterial({
    color: 0xfff2df,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  marker = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), markerMat);
  marker.rotation.x = -Math.PI / 2;
  marker.renderOrder = 5;
  scene.add(marker);

  initParticles();
}

/* -------------------------------------------------------------------------- */
/* tower helpers                                                              */
/* -------------------------------------------------------------------------- */

function clearGroup(group) {
  if (!group) return;
  for (const child of [...group.children]) {
    group.remove(child);
    disposeMesh(child);
  }
}

function clearTower() {
  clearGroup(towerGroup);
  clearGroup(previewGroup);
  for (const anim of popAnims) {
    if (anim.mesh && anim.mesh.parent === towerGroup) {
      towerGroup.remove(anim.mesh);
      disposeMesh(anim.mesh);
    }
  }
  popAnims.length = 0;
  stack = [];
}

function clearFalling() {
  for (const piece of falling) {
    if (piece.mesh.parent) piece.mesh.parent.remove(piece.mesh);
    disposeMesh(piece.mesh);
  }
  falling.length = 0;
}

function clearRings() {
  for (const ring of rings) {
    scene.remove(ring.mesh);
    ring.mesh.geometry.dispose();
    ring.mesh.material.dispose();
  }
  rings.length = 0;
}

function clearPiecesAndFx() {
  clearFalling();
  clearRings();
  resetParticles();
}

function getAxisSize(axis) {
  return axis === 'x' ? top.w : top.d;
}

function getAxisPerp(axis) {
  return axis === 'x' ? top.d : top.w;
}

function getAxisCenter(axis) {
  return axis === 'x' ? top.x : top.z;
}

function toleranceFor(size) {
  return Math.max(0.1, Math.min(0.22, size * 0.055));
}

function halfCycleFor(layer) {
  return Math.max(HALF_CYCLE_MIN, HALF_CYCLE_START - layer * HALF_CYCLE_STEP);
}

/* -------------------------------------------------------------------------- */
/* preview tower (shown behind the start menu)                                */
/* -------------------------------------------------------------------------- */

function buildPreview() {
  clearTower();
  clearPiecesAndFx();
  const offsets = [0.16, 0.26, -0.22, 0.3, -0.24, 0.28, -0.2, 0.24, 0.18];
  let ptop = { x: 0, z: 0, w: START_SIZE, d: START_SIZE, y: 0 };
  for (let i = 0; i < offsets.length; i++) {
    const axis = i % 2 === 0 ? 'x' : 'z';
    const alongSize = axis === 'x' ? ptop.w : ptop.d;
    const perpSize = axis === 'x' ? ptop.d : ptop.w;
    const offset = offsets[i];
    const tol = toleranceFor(alongSize);
    const perfect = Math.abs(offset) <= tol;
    const newSize = perfect ? alongSize : alongSize - Math.abs(offset);
    const centerAlong = (axis === 'x' ? ptop.x : ptop.z) + (perfect ? 0 : offset / 2);
    const w = axis === 'x' ? newSize : perpSize;
    const d = axis === 'x' ? perpSize : newSize;
    const x = axis === 'x' ? centerAlong : ptop.x;
    const z = axis === 'z' ? centerAlong : ptop.z;
    const mesh = makeBlockMesh(w, d, PALETTE[i % PALETTE.length]);
    mesh.position.set(x, ptop.y + BH / 2, z);
    previewGroup.add(mesh);
    ptop = { x, z, w, d, y: ptop.y + BH };
  }
  previewTop = ptop;

  // decorative moving slab on top of the preview tower
  const axis = offsets.length % 2 === 0 ? 'x' : 'z';
  const alongSize = axis === 'x' ? ptop.w : ptop.d;
  const perpSize = axis === 'x' ? ptop.d : ptop.w;
  const w = axis === 'x' ? alongSize : perpSize;
  const d = axis === 'x' ? perpSize : alongSize;
  const mesh = makeBlockMesh(w, d, PALETTE[offsets.length % PALETTE.length]);
  mesh.position.set(ptop.x, ptop.y + BH / 2, ptop.z);
  previewGroup.add(mesh);
  const range = Math.max(RANGE_MIN, alongSize * 1.06);
  moving = {
    preview: true,
    axis,
    mesh,
    color: PALETTE[offsets.length % PALETTE.length],
    offset: -range,
    dir: 1,
    range,
    speed: range / halfCycleFor(offsets.length),
    w,
    d,
  };
}

function advancePreview(dt) {
  if (!moving || !moving.preview) return;
  moving.offset += moving.dir * moving.speed * dt;
  if (moving.offset > moving.range) {
    moving.offset = moving.range;
    moving.dir = -1;
  } else if (moving.offset < -moving.range) {
    moving.offset = -moving.range;
    moving.dir = 1;
  }
  syncMoving();
  updateMarkerFor(moving.axis, previewTop.w, previewTop.d, previewTop.x, previewTop.z, previewTop.y);
}

/* -------------------------------------------------------------------------- */
/* moving block                                                               */
/* -------------------------------------------------------------------------- */

function spawnMoving() {
  const axis = layers % 2 === 0 ? 'x' : 'z';
  const alongSize = getAxisSize(axis);
  const perpSize = getAxisPerp(axis);
  const w = axis === 'x' ? alongSize : perpSize;
  const d = axis === 'x' ? perpSize : alongSize;
  const color = PALETTE[layers % PALETTE.length];
  const mesh = makeBlockMesh(w, d, color);
  const range = Math.max(RANGE_MIN, alongSize * 1.06);
  const dir = layers % 2 === 0 ? 1 : -1;
  const speed = range / halfCycleFor(layers);
  moving = {
    preview: false,
    axis,
    mesh,
    color,
    offset: -dir * range,
    dir,
    range,
    speed,
    w,
    d,
  };
  mesh.position.set(
    top.x + (axis === 'x' ? moving.offset : 0),
    top.y + BH / 2,
    top.z + (axis === 'z' ? moving.offset : 0)
  );
  towerGroup.add(mesh);
  updateMarkerFor(axis, top.w, top.d, top.x, top.z, top.y);
}

function syncMoving() {
  if (!moving || !moving.mesh) return;
  const axis = moving.axis;
  moving.mesh.position.x = top.x + (axis === 'x' ? moving.offset : 0);
  moving.mesh.position.z = top.z + (axis === 'z' ? moving.offset : 0);
  moving.mesh.position.y = top.y + BH / 2;
}

function updateMarkerFor(axis, w, d, x, z, y) {
  if (!marker) return;
  const perpSize = axis === 'x' ? d : w;
  marker.scale.set(axis === 'x' ? 0.055 : perpSize * 0.94, axis === 'x' ? perpSize * 0.94 : 0.055, 1);
  marker.position.set(x, y + 0.012, z);
}

function advanceMoving(dt) {
  if (!moving) return;
  moving.offset += moving.dir * moving.speed * dt;
  if (moving.offset > moving.range) {
    moving.offset = moving.range;
    moving.dir = -1;
  } else if (moving.offset < -moving.range) {
    moving.offset = -moving.range;
    moving.dir = 1;
  }
  syncMoving();
}

/* -------------------------------------------------------------------------- */
/* falling pieces + rings                                                     */
/* -------------------------------------------------------------------------- */

function addFallingMesh(mesh, opts) {
  const { vx = 0, vy = 0, vz = 0, spin = 0, spinAxis = 'z', fadeAt = 0.9, fadeDur = 1.1 } = opts;
  mesh.material.transparent = true;
  mesh.material.opacity = 1;
  mesh.material.needsUpdate = true;
  falling.push({ mesh, vx, vy, vz, spin, spinAxis, age: 0, fadeAt, fadeDur });
}

function updateFalling(dt) {
  for (let i = falling.length - 1; i >= 0; i--) {
    const p = falling[i];
    p.age += dt;
    p.vy -= 16 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    p.mesh.rotation[p.spinAxis] += p.spin * dt;
    if (p.age > p.fadeAt) {
      const k = 1 - (p.age - p.fadeAt) / p.fadeDur;
      p.mesh.material.opacity = Math.max(0, k);
      if (k <= 0 || p.mesh.position.y < top.y - 30) {
        scene.remove(p.mesh);
        disposeMesh(p.mesh);
        falling.splice(i, 1);
      }
    }
  }
}

function spawnRing(x, y, z, colorHex, size = 1) {
  const material = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 56), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y + 0.04, z);
  mesh.renderOrder = 6;
  scene.add(mesh);
  rings.push({ mesh, age: 0, life: 0.55, size });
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
    const scale = lerp(0.9, 4.6 * r.size, 1 - Math.pow(1 - k, 2.2));
    r.mesh.scale.setScalar(scale);
    r.mesh.material.opacity = 0.62 * (1 - k);
  }
}

/* -------------------------------------------------------------------------- */
/* UI                                                                         */
/* -------------------------------------------------------------------------- */

function cacheUI() {
  Object.assign(ui, {
    app: $('app'),
    scoreValue: $('score-value'),
    layerValue: $('layer-value'),
    bestValue: $('best-value'),
    streakPill: $('streak-pill'),
    streakValue: $('streak-value'),
    popups: $('popups'),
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
    btnDrop: $('btn-drop'),
    menuOverlay: $('menu-overlay'),
    pauseOverlay: $('pause-overlay'),
    gameoverOverlay: $('gameover-overlay'),
    webglError: $('webgl-error'),
    menuBest: $('menu-best'),
    recordBadge: $('record-badge'),
    finalScore: $('final-score'),
    finalBest: $('final-best'),
    finalLayers: $('final-layers'),
    finalPerfects: $('final-perfects'),
    finalStreak: $('final-streak'),
    finalAlt: $('final-alt'),
    overSub: $('over-sub'),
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
  setText(ui.scoreValue, pad6(score));
  setText(ui.layerValue, String(layers));
  setText(ui.bestValue, pad6(Math.max(best, score)));
  setText(ui.menuBest, pad6(best));
  if (ui.streakPill) {
    const show = mode === 'playing' && streak >= 2;
    ui.streakPill.hidden = !show;
    if (show) setText(ui.streakValue, `×${streak}`);
  }
  if (ui.btnSound) {
    ui.btnSound.classList.toggle('muted', muted);
    ui.btnSound.setAttribute('aria-label', muted ? '开启声音' : '关闭声音');
    ui.btnSound.setAttribute('aria-pressed', String(muted));
  }
}

function showPopup(text, sub = '', kind = 'normal') {
  if (!ui.popups) return;
  while (ui.popups.children.length >= 4) ui.popups.firstElementChild.remove();
  const el = document.createElement('span');
  el.className = `stack-pop ${kind}`;
  el.textContent = text;
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    el.appendChild(small);
  }
  ui.popups.appendChild(el);
  window.setTimeout(() => el.remove(), 1150);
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
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'orbit:exit', game: 'sky-stack' }, '*');
  } else {
    window.location.href = '../index.html#games';
  }
}

/* -------------------------------------------------------------------------- */
/* game flow                                                                  */
/* -------------------------------------------------------------------------- */

function resetState() {
  clearTower();
  clearPiecesAndFx();
  top = { x: 0, z: 0, w: START_SIZE, d: START_SIZE, y: 0 };
  layers = 0;
  score = 0;
  perfects = 0;
  streak = 0;
  bestStreak = 0;
  recordAtStart = best;
  moving = null;
  previewTop = null;
  shake = 0;
}

function enterReady() {
  resetState();
  applyMode('ready');
  skyF = 0.05;
  buildPreview();
  setOverlay('menu');
  updateHUD();
  snapCamera();
}

function startGame() {
  audio.ensure();
  audio.start();
  audio.startAmbient();
  resetState();
  applyMode('playing');
  setOverlay(null);
  spawnMoving();
  updateHUD();
  snapCamera();
  lastFrame = performance.now();
}

function pauseGame() {
  if (mode !== 'playing') return;
  applyMode('paused');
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

function enterGameOver() {
  applyMode('over');
  audio.stopAmbient();
  const isRecord = score > recordAtStart && score > 0;
  if (score > best) {
    best = score;
    persistBest(best);
  }
  if (ui.recordBadge) ui.recordBadge.hidden = !isRecord;
  setText(ui.finalScore, pad6(score));
  setText(ui.finalBest, pad6(best));
  setText(ui.finalLayers, String(layers));
  setText(ui.finalPerfects, String(perfects));
  setText(ui.finalStreak, `×${bestStreak}`);
  setText(ui.finalAlt, `${(layers * BH).toFixed(1)} m`);
  setText(
    ui.overSub,
    isRecord
      ? '新纪录！这座塔今晚记住了你。'
      : layers >= 20
        ? '已经够高了，下一次再往云上多放一层。'
        : layers >= 8
          ? '手感正在回来，再来一座更高的。'
          : '别急，先找准中心线，再落下方块。'
  );
  setOverlay('gameover');
  updateHUD();
  window.requestAnimationFrame(() => {
    if (mode === 'over' && ui.btnRetry) ui.btnRetry.focus({ preventScroll: true });
  });
}

/* -------------------------------------------------------------------------- */
/* drop logic                                                                 */
/* -------------------------------------------------------------------------- */

function dropBlock() {
  if (mode !== 'playing' || !moving || moving.preview) return null;
  const axis = moving.axis;
  const alongSize = getAxisSize(axis);
  const perpSize = getAxisPerp(axis);
  const offset = moving.offset;
  const absOffset = Math.abs(offset);
  const tol = toleranceFor(alongSize);
  const color = moving.color;
  const sign = offset >= 0 ? 1 : -1;
  const centerAlong = getAxisCenter(axis);
  const worldPos = {
    x: top.x + (axis === 'x' ? offset : 0),
    y: top.y + BH / 2,
    z: top.z + (axis === 'z' ? offset : 0),
  };

  /* complete miss --------------------------------------------------------- */
  if (absOffset >= alongSize - 0.02) {
    const mesh = moving.mesh;
    towerGroup.remove(mesh);
    moving = null;
    addFallingMesh(mesh, {
      vx: axis === 'x' ? sign * rand(1.0, 1.9) : rand(-0.5, 0.5),
      vz: axis === 'z' ? sign * rand(1.0, 1.9) : rand(-0.5, 0.5),
      vy: 1.4,
      spin: sign * (axis === 'x' ? -1 : 1) * rand(2.2, 3.6),
      spinAxis: axis === 'x' ? 'z' : 'x',
      fadeAt: 1.3,
      fadeDur: 1.1,
    });
    burst(worldPos, color, 26, { speed: 6, life: 0.7, size: 0.65, gravity: 9, up: 1.6 });
    audio.gameover();
    shake = Math.max(shake, 0.17);
    enterGameOver();
    return { missed: true, layers, score };
  }

  const perfect = absOffset <= tol;
  let newAlongSize;
  let newCenterAlong;
  let gain = 10;
  let recovered = false;

  if (perfect) {
    streak += 1;
    perfects += 1;
    bestStreak = Math.max(bestStreak, streak);
    newCenterAlong = centerAlong;
    newAlongSize = alongSize;
    if (streak % RECOVERY_EVERY === 0) {
      newAlongSize = Math.min(START_SIZE, alongSize + RECOVERY_AMOUNT);
      recovered = newAlongSize > alongSize + 0.001;
    }
    gain = 10 + 15 + Math.min(streak - 1, 10) * 5;
  } else {
    streak = 0;
    newAlongSize = alongSize - absOffset;
    newCenterAlong = centerAlong + offset / 2;
  }

  /* slice off the overhanging piece -------------------------------------- */
  if (!perfect) {
    const cutSize = absOffset;
    const cutCenterAlong = centerAlong + sign * (alongSize / 2 + cutSize / 2);
    const cutMesh = makeBlockMesh(
      axis === 'x' ? cutSize : perpSize,
      axis === 'z' ? cutSize : perpSize,
      color
    );
    cutMesh.position.set(
      axis === 'x' ? cutCenterAlong : top.x,
      top.y + BH / 2,
      axis === 'z' ? cutCenterAlong : top.z
    );
    scene.add(cutMesh);
    addFallingMesh(cutMesh, {
      vx: axis === 'x' ? sign * rand(0.9, 1.5) : rand(-0.4, 0.4),
      vz: axis === 'z' ? sign * rand(0.9, 1.5) : rand(-0.4, 0.4),
      vy: 0.5,
      spin: sign * (axis === 'x' ? -1 : 1) * rand(1.5, 2.6),
      spinAxis: axis === 'x' ? 'z' : 'x',
      fadeAt: 0.85,
      fadeDur: 1.15,
    });
    burst(
      { x: axis === 'x' ? cutCenterAlong : top.x, y: top.y + BH * 0.5, z: axis === 'z' ? cutCenterAlong : top.z },
      color,
      10,
      { speed: 3.6, life: 0.5, size: 0.45, gravity: 7, up: 1.0 }
    );
    audio.cut();
    shake = Math.max(shake, 0.055);
  } else {
    audio.perfect(streak);
    spawnRing(top.x, top.y, top.z, recovered ? 0xa8d3d6 : 0xf1d8b5, 1.0 + Math.min(streak, 8) * 0.03);
    burst({ x: top.x, y: top.y + 0.1, z: top.z }, 0xf0d7b3, 12, {
      speed: 3.4,
      life: 0.55,
      size: 0.42,
      gravity: 2,
      up: 1.2,
    });
    shake = Math.max(shake, 0.035);
  }

  /* replace the moving mesh with the final placed block -------------------- */
  towerGroup.remove(moving.mesh);
  disposeMesh(moving.mesh);

  const w = axis === 'x' ? newAlongSize : perpSize;
  const d = axis === 'x' ? perpSize : newAlongSize;
  const nx = axis === 'x' ? newCenterAlong : top.x;
  const nz = axis === 'z' ? newCenterAlong : top.z;
  const placed = makeBlockMesh(w, d, color);
  placed.position.set(nx, top.y + BH / 2, nz);
  towerGroup.add(placed);
  popAnims.push({ mesh: placed, age: 0, baseY: top.y + BH / 2, dur: 0.16 });
  placed.scale.y = 0.8;
  placed.position.y = top.y + BH * 0.5 * 0.8;
  stack.push({ x: nx, z: nz, w, d, y: top.y, color });

  top = { x: nx, z: nz, w, d, y: top.y + BH };
  layers = stack.length;

  /* scoring ---------------------------------------------------------------- */
  let milestone = false;
  if (layers % MILESTONE_EVERY === 0) {
    gain += 100;
    milestone = true;
  }
  score += gain;
  if (score > best) {
    best = score;
    persistBest(best);
  }

  const baseGain = gain - (milestone ? 100 : 0);
  if (perfect) {
    showPopup(`完美 +${baseGain}`, recovered ? `完美连击 ×${streak} · 宽度回补` : streak > 1 ? `完美连击 ×${streak}` : '', 'perfect');
  } else {
    showPopup(`+${baseGain}`, '', 'normal');
  }
  if (milestone) {
    window.setTimeout(() => showPopup(`海拔 ${layers} 层`, '+100 里程碑', 'milestone'), 170);
    audio.milestone();
  }

  /* next layer -------------------------------------------------------------- */
  moving = null;
  spawnMoving();
  updateHUD();
  return { perfect, layers, score, gain, recovered, milestone };
}

/* -------------------------------------------------------------------------- */
/* camera + sky                                                               */
/* -------------------------------------------------------------------------- */

function desiredCameraDist() {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const widthNeeded = 14.0;
  const aspect = Math.max(0.25, camera.aspect || 1);
  return Math.max(14.2, widthNeeded / (2 * tanHalf * aspect));
}

function snapCamera() {
  if (!camera) return;
  cam.dist = desiredCameraDist();
  const focus = mode === 'ready' && previewTop ? previewTop : top;
  cam.target.set(focus.x, focus.y - 1.25, focus.z);
  cam.shift = 0;
  updateCamera(0, true);
}

function updateCamera(dt, snap = false) {
  if (!camera) return;
  const wantDist = desiredCameraDist();
  const k = snap ? 1 : 1 - Math.exp(-5 * dt);
  cam.dist += (wantDist - cam.dist) * k;

  const focus = mode === 'ready' && previewTop ? previewTop : top;
  const wantX = focus.x;
  const wantY = focus.y - 1.25;
  const wantZ = focus.z;
  if (snap) {
    cam.target.set(wantX, wantY, wantZ);
  } else {
    const kk = 1 - Math.exp(-5.5 * dt);
    cam.target.x += (wantX - cam.target.x) * kk;
    cam.target.y += (wantY - cam.target.y) * kk;
    cam.target.z += (wantZ - cam.target.z) * kk;
  }

  cam.az = 0.62 + Math.sin(elapsed * 0.08) * 0.13;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const visibleWidth = 2 * cam.dist * tanHalf * camera.aspect;
  const desktopReady = mode === 'ready' && window.innerWidth >= 1024;
  const wantShift = desktopReady ? visibleWidth * 0.19 : 0;
  cam.shift += (wantShift - cam.shift) * (snap ? 1 : 1 - Math.exp(-4.5 * dt));

  const ox = Math.sin(cam.az) * 0.77 * cam.dist;
  const oz = Math.cos(cam.az) * 0.77 * cam.dist;
  const oy = 0.64 * cam.dist;

  camera.position.set(cam.target.x + ox, cam.target.y + oy, cam.target.z + oz);
  if (shake > 0.0005) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake * 0.7;
  }
  shake *= Math.exp(-8 * dt);

  const rx = Math.cos(cam.az);
  const rz = -Math.sin(cam.az);
  camera.lookAt(cam.target.x - rx * cam.shift, cam.target.y, cam.target.z - rz * cam.shift);
  skyDome.position.copy(camera.position);
  starPoints.position.copy(camera.position);
}

function sampleSky(f) {
  let i = 0;
  while (i < SKY_STOPS.length - 2 && f > SKY_STOPS[i + 1].at) i++;
  const a = SKY_STOPS[i];
  const b = SKY_STOPS[i + 1];
  const t = clamp((f - a.at) / (b.at - a.at), 0, 1);
  skyTop.copy(a.top).lerp(b.top, t);
  skyMid.copy(a.mid).lerp(b.mid, t);
  skyWarm.copy(a.warm).lerp(b.warm, t);
  skyBottom.copy(a.bottom).lerp(b.bottom, t);
}

function updateSky(dt) {
  const targetF = mode === 'ready' ? 0.06 : clamp(layers / SKY_FULL_LAYERS, 0, 1);
  skyF += (targetF - skyF) * (1 - Math.exp(-1.4 * dt));
  sampleSky(skyF);
  skyUniforms.uTop.value.copy(skyTop);
  skyUniforms.uWarm.value.copy(skyWarm);
  skyUniforms.uMid.value.copy(skyMid);
  skyUniforms.uBottom.value.copy(skyBottom);
  if (scene.fog) scene.fog.color.copy(skyMid);

  const starOpacity = smoothstep(0.3, 0.9, skyF) * 0.7;
  starPoints.material.opacity = starOpacity;
  starPoints.visible = starOpacity > 0.01;

  // sun sinks below the horizon as the tower climbs
  // Visible elevation band is roughly -60° … -20° (the camera looks down).
  // The sun starts in the upper-left of the frame and slides up out of view
  // (toward the horizon) as the sky darkens into night.
  const sunX = camera.position.x - 24;
  const sunY = camera.position.y - 55 + skyF * 70;
  const sunZ = camera.position.z - 100;
  sunSphere.position.set(sunX, sunY, sunZ);
  sunGlow.position.set(sunX, sunY, sunZ);
  sunSphere.material.color.copy(sunWarm).lerp(sunSet, skyF);
  sunGlow.material.color.copy(sunWarm).lerp(sunSet, skyF);
  sunGlow.material.opacity = lerp(0.3, 0.16, skyF);

  hemiLight.color.copy(hemiDay).lerp(hemiNight, skyF);
  hemiLight.groundColor.copy(groundDay).lerp(groundNight, skyF);
  sunLight.color.copy(lightWarm).lerp(lightNight, skyF);
  sunLight.intensity = lerp(1.95, 1.3, skyF);

  const focus = mode === 'ready' && previewTop ? previewTop : top;
  sunLight.position.set(focus.x + 7, focus.y + 13, focus.z + 8);
  sunLight.target.position.set(focus.x, focus.y - 0.5, focus.z);
  sunLight.target.updateMatrixWorld();
}

/* -------------------------------------------------------------------------- */
/* animation loop                                                             */
/* -------------------------------------------------------------------------- */

function tick(dt) {
  elapsed += dt;
  if (mode === 'playing') {
    advanceMoving(dt);
  } else if (mode === 'ready') {
    advancePreview(dt);
  }

  // squash-and-settle animation for freshly placed blocks
  for (let i = popAnims.length - 1; i >= 0; i--) {
    const anim = popAnims[i];
    anim.age += dt;
    const k = Math.min(1, anim.age / anim.dur);
    const eased = 1 - Math.pow(1 - k, 3);
    const sy = lerp(0.8, 1, eased);
    anim.mesh.scale.y = sy;
    anim.mesh.position.y = anim.baseY - BH * 0.5 * (1 - sy);
    if (k >= 1) popAnims.splice(i, 1);
  }

  updateFalling(dt);
  updateParticles(dt);
  updateRings(dt);
  updateCamera(dt);
  updateSky(dt);
  cloudGroup.rotation.y += dt * 0.0035;

  if (moving && moving.mesh) {
    moving.mesh.material.emissiveIntensity = 0.07 + Math.sin(elapsed * 5.4) * 0.03;
  }
  if (marker) marker.material.opacity = 0.42 + Math.sin(elapsed * 4.2) * 0.12;

  if (mode === 'playing') updateHUD();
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

  if (code === 'Space' || code === 'Enter') {
    if (onControl) return; // let the focused button handle its own activation
    if (mode === 'ready') {
      event.preventDefault();
      if (!event.repeat) startGame();
    } else if (mode === 'playing' && code === 'Space') {
      event.preventDefault();
      if (!event.repeat) dropBlock();
    } else if (mode === 'over') {
      event.preventDefault();
      if (!event.repeat) startGame();
    } else if (mode === 'paused' && code === 'Enter') {
      event.preventDefault();
      if (!event.repeat) resumeGame();
    }
    return;
  }

  if (code === 'KeyR' && (mode === 'paused' || mode === 'over')) {
    if (!event.repeat) startGame();
  }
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
  ui.btnDrop.addEventListener('click', () => {
    audio.ensure();
    dropBlock();
  });

  const canvas = $('scene');
  canvas.addEventListener('pointerdown', (event) => {
    if (mode !== 'playing') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    audio.ensure();
    dropBlock();
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => window.setTimeout(resize, 120));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'playing') pauseGame();
  });
  window.addEventListener('blur', () => {
    if (mode === 'playing') pauseGame();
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
  if (bloomPass) {
    bloomPass.strength = width < 760 ? 0.08 : 0.1;
  }
  cam.dist = desiredCameraDist();
  updateCamera(0, true);
}

/* -------------------------------------------------------------------------- */
/* debug API                                                                  */
/* -------------------------------------------------------------------------- */

function setupDebugApi() {
  if (!new URLSearchParams(window.location.search).has('debug')) return;
  const getState = () => ({
    mode,
    score,
    best,
    layers,
    perfects,
    streak,
    bestStreak,
    axis: moving ? moving.axis : null,
    offset: moving ? moving.offset : null,
    dir: moving ? moving.dir : 0,
    range: moving ? moving.range : 0,
    speed: moving ? moving.speed : 0,
    movingW: moving ? moving.w : 0,
    movingD: moving ? moving.d : 0,
    top: { ...top },
    stackCount: stack.length,
    fallingCount: falling.length,
    muted,
    audio: audio.getState(),
    manual,
    overlays: {
      menu: !ui.menuOverlay.hidden,
      pause: !ui.pauseOverlay.hidden,
      gameover: !ui.gameoverOverlay.hidden,
      webgl: !ui.webglError.hidden,
    },
    hash: window.location.hash,
    hasRenderer: Boolean(renderer),
  });
  window.__STACK_DEBUG__ = {
    getState,
    start: () => startGame(),
    pause: () => pauseGame(),
    resume: () => resumeGame(),
    restart: () => startGame(),
    exit: () => exitToHub(),
    drop: () => dropBlock(),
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
    setMovingOffset(value) {
      if (!moving) return null;
      moving.offset = clamp(Number(value) || 0, -moving.range, moving.range);
      syncMoving();
      return moving.offset;
    },
    setStreak(value) {
      streak = Math.max(0, Math.floor(Number(value) || 0));
      updateHUD();
      return streak;
    },
    setScore(value) {
      score = Math.max(0, Math.floor(Number(value) || 0));
      updateHUD();
      return score;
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
    toggleMute: () => {
      toggleMute();
      return muted;
    },
    project(x, y, z) {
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
    console.error('SKY STACK failed to boot:', err);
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
