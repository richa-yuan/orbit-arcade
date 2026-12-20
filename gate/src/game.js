/**
 * HYPER GATE — ORBIT ARCADE cabinet 04.
 *
 * A calm, moonlit reflex game built with Three.js:
 *  - a pearl orbits a circular rail inside a deep slate tunnel
 *  - pastel ring gates drift toward you; their openings rotate around the ring
 *  - rotate with A/D (or ← / →) to line up with the gap before the gate arrives
 *  - thread the centre of the gap for a "perfect" bonus and build a streak
 *  - three shields, a gradually faster tunnel, and a sky that glows softly
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createAudio } from './audio.js';

/* -------------------------------------------------------------------------- */
/* constants                                                                  */
/* -------------------------------------------------------------------------- */

const TAU = Math.PI * 2;
const TUNNEL_R = 4.4;
const ORBIT_R = 2.55;
const ORB_RADIUS = 0.42;
const HEARTS_MAX = 3;
const CAM_Z = 9.2;
const FOV = 62;
const SPAWN_Z = -110;
const SPEED_START = 12.5;
const SPEED_MAX = 25;
const SPEED_GROW = 0.33;
const SPACING_START = 17;
const SPACING_MIN = 11.5;
const GAP_START = 1.75;
const GAP_MIN = 1.0;
const OMEGA_START = 0.55;
const OMEGA_MAX = 1.95;
const ANGULAR_SPEED = 2.9;
const ANGULAR_ACCEL = 20;
const MILESTONE_EVERY = 10;

const BEST_KEY = 'orbit-arcade.hyper-gate.best';
const MUTE_KEY = 'orbit-arcade.muted';

// Soft, low-saturation "night garden" pastels: seafoam, sand, dusty rose,
// lavender, powder blue, pale lemon and wisteria.
const PALETTE = [
  0x9fcbbf, 0xe6c8a0, 0xd6a9ae, 0xb8add8,
  0x9fc0d8, 0xd7d1a4, 0xc3b1d0, 0xa8cfc0,
];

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
const angleDiff = (a, b) => wrapAngle(a - b);
const pad6 = (n) => String(Math.max(0, Math.floor(n))).padStart(6, '0');
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const lighten = (hex, amount = 0.35) => {
  const c = new THREE.Color(hex);
  c.lerp(new THREE.Color(0xfff4e4), amount);
  return c;
};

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
let camDist = CAM_Z;
let shake = 0;

let mode = 'ready'; // ready | playing | paused | over | error
let score = 0;
let hearts = HEARTS_MAX;
let gatesPassed = 0;
let perfects = 0;
let perfectStreak = 0;
let bestPerfectStreak = 0;
let recordAtStart = 0;
let invuln = 0;
let speed = SPEED_START;
let playerAngle = 0.4;
let playerOmega = 0;
let spawnCountdown = 0;
let spawning = true;
let gateIdCounter = 0;

const input = { left: false, right: false };
const gates = [];
const rings = [];
const popAnims = [];

let orbGroup = null;
let orbCore = null;
let orbHalo = null;
let orbRing = null;
let orbLight = null;
let orbitGuide = null;
let skyDome = null;
let starPoints = null;
let dustPoints = null;
let dustPositions = null;
let dustCount = 0;
let tunnelRibs = [];
let tunnelSpan = 0;
let farGlow = null;
let gateGroup = null;
let glowTexture = null;
let particlePoints = null;

const ui = {};
const textCache = new WeakMap();

/* -------------------------------------------------------------------------- */
/* particles                                                                  */
/* -------------------------------------------------------------------------- */

const MAX_PARTICLES = 200;
const pPositions = new Float32Array(MAX_PARTICLES * 3);
const pColors = new Float32Array(MAX_PARTICLES * 3);
const pSizes = new Float32Array(MAX_PARTICLES);
const pAlphas = new Float32Array(MAX_PARTICLES);
const particles = Array.from({ length: MAX_PARTICLES }, () => ({
  life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, gravity: 0, drag: 0, baseAlpha: 1,
}));
let particleCursor = 0;
let trailAccumulator = 0;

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
        gl_PointSize = min(36.0, aSize * (280.0 / max(1.0, -mv.z)));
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

function emitParticle(x, y, z, vx, vy, vz, color, size, life, gravity = 0, alpha = 1, drag = 0) {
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
  p.drag = drag;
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
  const { speed = 4.5, life = 0.55, size = 0.5, gravity = 0.4, up = 0.3, alpha = 0.9 } = opts;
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
      position.x + dx * 0.3, position.y + dy * 0.3, position.z + dz * 0.2,
      dx * sp, dy * sp + up, dz * sp,
      color, size * rand(0.55, 1.3), life * rand(0.55, 1.1), gravity, alpha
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
    const damp = p.drag > 0 ? Math.exp(-p.drag * dt) : 1;
    p.vx *= damp;
    p.vy *= damp;
    p.vz *= damp;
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
  renderer.setClearColor(0x0b1a26, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 500);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.12, 0.35, 0.88);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  /* sky dome ---------------------------------------------------------------- */
  const skyUniforms = {
    uTop: { value: new THREE.Color(0x1c4155) },
    uMid: { value: new THREE.Color(0x143447) },
    uBottom: { value: new THREE.Color(0x0b1d2c) },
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
        vec3 c = mix(uBottom, uMid, smoothstep(-0.7, 0.05, h));
        c = mix(c, uTop, smoothstep(0.0, 0.8, h));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  skyDome = new THREE.Mesh(new THREE.SphereGeometry(220, 32, 20), skyMat);
  skyDome.renderOrder = -10;
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  /* stars ------------------------------------------------------------------- */
  const starCount = 420;
  const starPos = new Float32Array(starCount * 3);
  const starCol = new Float32Array(starCount * 3);
  const starTints = [0xf4efe4, 0xcfe4e6, 0xe9d7c4, 0xd8cfe8];
  const c = new THREE.Color();
  for (let i = 0; i < starCount; i++) {
    const theta = Math.random() * TAU;
    const phi = Math.acos(rand(-0.2, 1));
    const r = rand(120, 190);
    starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
    starPos[i * 3 + 1] = Math.cos(phi) * r;
    starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r - 40;
    c.set(starTints[Math.floor(Math.random() * starTints.length)]);
    starCol[i * 3] = c.r;
    starCol[i * 3 + 1] = c.g;
    starCol[i * 3 + 2] = c.b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
  starPoints = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      size: 1.1, sizeAttenuation: true, vertexColors: true, transparent: true,
      opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    })
  );
  starPoints.frustumCulled = false;
  scene.add(starPoints);

  /* tunnel ribs ------------------------------------------------------------- */
  const ribGeo = new THREE.TorusGeometry(TUNNEL_R + 0.55, 0.032, 8, 96);
  const ribMat = new THREE.MeshBasicMaterial({ color: 0x3e6c7e, transparent: true, opacity: 0.55 });
  const ribCount = 20;
  const ribSpacing = 7;
  tunnelSpan = ribCount * ribSpacing;
  for (let i = 0; i < ribCount; i++) {
    const rib = new THREE.Mesh(ribGeo, ribMat);
    rib.position.z = 8 - i * ribSpacing;
    scene.add(rib);
    tunnelRibs.push(rib);
  }

  /* longitudinal rails ------------------------------------------------------ */
  const railPositions = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const x = Math.cos(a) * (TUNNEL_R + 0.55);
    const y = Math.sin(a) * (TUNNEL_R + 0.55);
    railPositions.push(x, y, 10, x, y, -130);
  }
  const railGeo = new THREE.BufferGeometry();
  railGeo.setAttribute('position', new THREE.Float32BufferAttribute(railPositions, 3));
  const rails = new THREE.LineSegments(railGeo, new THREE.LineBasicMaterial({
    color: 0x386378, transparent: true, opacity: 0.55,
  }));
  rails.frustumCulled = false;
  scene.add(rails);

  /* far glow ---------------------------------------------------------------- */
  glowTexture = makeGlowTexture();
  farGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, color: 0x84b7b6, transparent: true, opacity: 0.5,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  }));
  farGlow.scale.set(46, 46, 1);
  farGlow.position.set(0, 0, -112);
  scene.add(farGlow);

  /* drifting dust ----------------------------------------------------------- */
  dustCount = 150;
  dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    const a = Math.random() * TAU;
    const r = rand(4.9, 10.5);
    dustPositions[i * 3] = Math.cos(a) * r;
    dustPositions[i * 3 + 1] = Math.sin(a) * r;
    dustPositions[i * 3 + 2] = rand(-110, 10);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  dustPoints = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0xa9cdd0, size: 0.15, sizeAttenuation: true, transparent: true, opacity: 0.6,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
  dustPoints.frustumCulled = false;
  scene.add(dustPoints);

  /* lights ------------------------------------------------------------------ */
  const hemi = new THREE.HemisphereLight(0xd8e4ea, 0x1a2a36, 1.35);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff1de, 1.7);
  key.position.set(4, 6, 8);
  scene.add(key);

  /* orbit guide + orb -------------------------------------------------------- */
  orbitGuide = new THREE.Mesh(
    new THREE.TorusGeometry(ORBIT_R, 0.012, 6, 128),
    new THREE.MeshBasicMaterial({ color: 0xa5cfcb, transparent: true, opacity: 0.22, depthWrite: false })
  );
  orbitGuide.position.z = 0.02;
  scene.add(orbitGuide);

  orbGroup = new THREE.Group();
  orbCore = new THREE.Mesh(
    new THREE.SphereGeometry(ORB_RADIUS, 26, 18),
    new THREE.MeshStandardMaterial({
      color: 0xf3e8d2, emissive: 0x5e8a84, emissiveIntensity: 0.45,
      roughness: 0.32, metalness: 0.12,
    })
  );
  orbGroup.add(orbCore);

  orbHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture, color: 0x9fd3cb, transparent: true, opacity: 0.32,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  orbHalo.scale.set(2.3, 2.3, 1);
  orbGroup.add(orbHalo);

  orbRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.64, 0.026, 8, 44),
    new THREE.MeshBasicMaterial({ color: 0xb7ded6, transparent: true, opacity: 0.75, toneMapped: false })
  );
  orbRing.rotation.x = Math.PI / 2.4;
  orbGroup.add(orbRing);

  orbLight = new THREE.PointLight(0xa8d8d0, 5.5, 13, 2);
  orbGroup.add(orbLight);

  scene.add(orbGroup);

  gateGroup = new THREE.Group();
  scene.add(gateGroup);

  initParticles();
  updateOrbVisual(0);
}

/* -------------------------------------------------------------------------- */
/* gates                                                                      */
/* -------------------------------------------------------------------------- */

function spawnGate(opts = {}) {
  const color = opts.color ?? PALETTE[gateIdCounter % PALETTE.length];
  const gapArc = opts.gapArc ?? gapFor(gatesPassed);
  const gapCenter = opts.gapCenter ?? Math.random() * TAU;
  const omega = opts.omega ?? (Math.random() < 0.5 ? -1 : 1) * omegaFor(gatesPassed);
  const z = opts.z ?? SPAWN_Z;

  const group = new THREE.Group();
  const materials = [];
  const arcLen = TAU - gapArc;

  const arcMat = new THREE.MeshStandardMaterial({
    color, roughness: 0.5, metalness: 0.08, emissive: color, emissiveIntensity: 0.22,
    transparent: true, opacity: 1,
  });
  materials.push(arcMat);
  const arc = new THREE.Mesh(new THREE.TorusGeometry(TUNNEL_R - 0.08, 0.23, 12, 84, arcLen), arcMat);
  group.add(arc);

  const trimMat = new THREE.MeshBasicMaterial({
    color: lighten(color, 0.42), transparent: true, opacity: 0.62, toneMapped: false,
  });
  materials.push(trimMat);
  const trim = new THREE.Mesh(new THREE.TorusGeometry(TUNNEL_R - 0.5, 0.028, 8, 84, arcLen), trimMat);
  group.add(trim);

  const capMat = new THREE.MeshStandardMaterial({
    color: lighten(color, 0.3), roughness: 0.4, metalness: 0.1, emissive: color, emissiveIntensity: 0.3,
    transparent: true, opacity: 1,
  });
  materials.push(capMat);
  const capGeo = new THREE.SphereGeometry(0.33, 16, 12);
  for (const a of [0, arcLen]) {
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.set(Math.cos(a) * (TUNNEL_R - 0.08), Math.sin(a) * (TUNNEL_R - 0.08), 0);
    group.add(cap);
  }

  const glowMat = new THREE.SpriteMaterial({
    map: glowTexture, color: lighten(color, 0.25), transparent: true, opacity: 0.32,
    depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  materials.push(glowMat);
  const glow = new THREE.Sprite(glowMat);
  const gapAngleLocal = arcLen + gapArc / 2;
  glow.position.set(Math.cos(gapAngleLocal) * (TUNNEL_R - 0.08), Math.sin(gapAngleLocal) * (TUNNEL_R - 0.08), 0);
  glow.scale.set(2.4, 2.4, 1);
  group.add(glow);

  group.position.set(0, 0, z);
  group.rotation.z = gapCenter + gapArc / 2;
  gateGroup.add(group);

  const gate = {
    id: ++gateIdCounter,
    group,
    materials,
    geometry: [arc.geometry, trim.geometry, capGeo],
    z,
    gapCenter,
    gapArc,
    omega,
    color,
    resolved: false,
    fade: 0,
  };
  gates.push(gate);
  return gate;
}

function disposeGate(gate) {
  gateGroup.remove(gate.group);
  for (const geo of gate.geometry) geo.dispose();
  for (const mat of gate.materials) mat.dispose();
  const i = gates.indexOf(gate);
  if (i >= 0) gates.splice(i, 1);
}

function clearGates() {
  for (const gate of [...gates]) disposeGate(gate);
}

function gapFor(passed) {
  return Math.max(GAP_MIN, GAP_START - passed * 0.022);
}

function omegaFor(passed) {
  return Math.min(OMEGA_MAX, OMEGA_START + passed * 0.035);
}

function spacingFor(passed) {
  return Math.max(SPACING_MIN, SPACING_START - passed * 0.12);
}

function speedFor(passed) {
  return Math.min(SPEED_MAX, SPEED_START + passed * SPEED_GROW);
}

/* -------------------------------------------------------------------------- */
/* rings + fx                                                                 */
/* -------------------------------------------------------------------------- */

function spawnRing(position, colorHex, size = 1) {
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 56), mat);
  mesh.position.copy(position);
  mesh.position.z = 0.15;
  mesh.renderOrder = 6;
  scene.add(mesh);
  rings.push({ mesh, age: 0, life: 0.5, size });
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
    r.mesh.scale.setScalar(lerp(0.8, 4.4 * r.size, 1 - Math.pow(1 - k, 2.2)));
    r.mesh.material.opacity = 0.6 * (1 - k);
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
/* orb visual                                                                 */
/* -------------------------------------------------------------------------- */

function updateOrbVisual(dt) {
  if (!orbGroup) return;
  const x = Math.cos(playerAngle) * ORBIT_R;
  const y = Math.sin(playerAngle) * ORBIT_R;
  orbGroup.position.set(x, y, 0);
  if (orbRing) {
    orbRing.rotation.z += dt * 1.4;
    orbRing.rotation.y += dt * 0.8;
  }
  if (orbHalo) orbHalo.material.opacity = 0.3 + Math.sin(elapsed * 3.4) * 0.05;
  if (orbCore) {
    const blink = invuln > 0 && mode === 'playing' ? (Math.sin(elapsed * 32) > 0 ? 0.35 : 1) : 1;
    orbCore.material.opacity = 1;
    orbGroup.visible = blink > 0.5 || invuln <= 0;
  }
}

/* -------------------------------------------------------------------------- */
/* UI                                                                         */
/* -------------------------------------------------------------------------- */

function cacheUI() {
  Object.assign(ui, {
    app: $('app'),
    scoreValue: $('score-value'),
    bestValue: $('best-value'),
    gateCount: $('gate-count'),
    heartPips: Array.from(document.querySelectorAll('.heart-pip')),
    streakPill: $('streak-pill'),
    streakValue: $('streak-value'),
    popups: $('popups'),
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
    finalGates: $('final-gates'),
    finalPerfects: $('final-perfects'),
    finalStreak: $('final-streak'),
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
  setText(ui.scoreValue, pad6(score));
  setText(ui.bestValue, pad6(Math.max(best, score)));
  setText(ui.gateCount, String(gatesPassed));
  setText(ui.menuBest, pad6(best));
  ui.heartPips.forEach((pip, i) => pip.classList.toggle('lost', i >= hearts));
  if (ui.streakPill) {
    const show = mode === 'playing' && perfectStreak >= 2;
    ui.streakPill.hidden = !show;
    if (show) setText(ui.streakValue, `×${perfectStreak}`);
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
  el.className = `gate-pop ${kind}`;
  el.textContent = text;
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    el.appendChild(small);
  }
  ui.popups.appendChild(el);
  window.setTimeout(() => el.remove(), 1100);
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
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'orbit:exit', game: 'hyper-gate' }, '*');
  } else {
    window.location.href = '../index.html#games';
  }
}

/* -------------------------------------------------------------------------- */
/* game flow                                                                  */
/* -------------------------------------------------------------------------- */

function clearInputs() {
  input.left = false;
  input.right = false;
  if (ui.touchButtons) ui.touchButtons.forEach((b) => b.classList.remove('is-pressed'));
}

function resetState() {
  clearGates();
  clearRings();
  resetParticles();
  score = 0;
  hearts = HEARTS_MAX;
  gatesPassed = 0;
  perfects = 0;
  perfectStreak = 0;
  bestPerfectStreak = 0;
  invuln = 0;
  speed = SPEED_START;
  playerOmega = 0;
  shake = 0;
  recordAtStart = best;
  spawning = true;
  clearInputs();
}

function enterReady() {
  resetState();
  applyMode('ready');
  playerAngle = 0.5;
  for (let i = 0; i < 5; i++) {
    spawnGate({
      z: -14 - i * 23,
      gapCenter: rand(0, TAU),
      gapArc: rand(1.6, 2.1),
      omega: rand(-0.5, 0.5),
      color: PALETTE[i % PALETTE.length],
    });
  }
  spawnCountdown = 23;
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
  playerAngle = 0.4;
  setOverlay(null);
  spawnGate({ z: -34, gapCenter: playerAngle + rand(-0.5, 0.5), gapArc: GAP_START, omega: omegaFor(0) });
  spawnCountdown = spacingFor(0);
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
  audio.stopAmbient();
  audio.gameover();
  const isRecord = score > recordAtStart && score > 0;
  if (score > best) {
    best = score;
    persistBest(best);
  }
  if (ui.recordBadge) ui.recordBadge.hidden = !isRecord;
  setText(ui.finalScore, pad6(score));
  setText(ui.finalBest, pad6(best));
  setText(ui.finalGates, String(gatesPassed));
  setText(ui.finalPerfects, String(perfects));
  setText(ui.finalStreak, `×${bestPerfectStreak}`);
  setText(
    ui.overSub,
    isRecord
      ? '新纪录！今晚的星门都为你让开了路。'
      : gatesPassed >= 25
        ? '穿过了这么多道门，下一次再快一点。'
        : gatesPassed >= 10
          ? '节奏已经找到了，再来一次会更稳。'
          : '别急，盯着星门开口的亮光再转动。'
  );
  setOverlay('gameover');
  clearInputs();
  updateHUD();
  window.requestAnimationFrame(() => {
    if (mode === 'over' && ui.btnRetry) ui.btnRetry.focus({ preventScroll: true });
  });
}

/* -------------------------------------------------------------------------- */
/* core update                                                                */
/* -------------------------------------------------------------------------- */

function resolveGate(gate) {
  gate.resolved = true;
  gate.fade = 0.24;
  const diff = angleDiff(playerAngle, gate.gapCenter);
  const half = gate.gapArc / 2;
  const pos = new THREE.Vector3(Math.cos(playerAngle) * ORBIT_R, Math.sin(playerAngle) * ORBIT_R, gate.z);
  if (Math.abs(diff) <= half + 0.035) {
    gatesPassed += 1;
    let gained = 10;
    const perfect = Math.abs(diff) <= half * 0.32;
    if (perfect) {
      perfects += 1;
      perfectStreak += 1;
      bestPerfectStreak = Math.max(bestPerfectStreak, perfectStreak);
      gained += 20;
    } else {
      perfectStreak = 0;
    }
    let milestone = false;
    if (gatesPassed % MILESTONE_EVERY === 0) {
      gained += 100;
      milestone = true;
    }
    score += gained;
    if (score > best) {
      best = score;
      persistBest(best);
    }
    const baseGain = gained - (milestone ? 100 : 0);
    if (perfect) {
      audio.perfect(perfectStreak);
      flash('gold');
      spawnRing(pos, lighten(gate.color, 0.3), 1.0 + Math.min(perfectStreak, 8) * 0.05);
      burst(pos, lighten(gate.color, 0.2), 16, { speed: 4.6, life: 0.5, size: 0.5, gravity: 0.2, up: 0.2 });
      showPopup(`完美 +${baseGain}`, perfectStreak > 1 ? `完美连击 ×${perfectStreak}` : '', 'perfect');
    } else {
      audio.pass();
      burst(pos, gate.color, 9, { speed: 3.2, life: 0.42, size: 0.42, gravity: 0.2, up: 0.1 });
      showPopup(`+${baseGain}`, '', 'normal');
    }
    if (milestone) {
      audio.milestone();
      window.setTimeout(() => showPopup(`穿门 ${gatesPassed} 道`, '+100 里程碑', 'milestone'), 170);
    }
    updateHUD();
    return 'pass';
  }

  if (invuln > 0) {
    burst(pos, gate.color, 10, { speed: 3.4, life: 0.42, size: 0.45, gravity: 0.2, up: 0.1 });
    return 'blocked';
  }

  hearts -= 1;
  invuln = 1.5;
  perfectStreak = 0;
  shake = Math.max(shake, 0.2);
  flash('hit');
  audio.hit();
  burst(pos, gate.color, 16, { speed: 5, life: 0.55, size: 0.55, gravity: 0.6, up: 0.3 });
  burst(pos, 0xe0a7a0, 12, { speed: 3.6, life: 0.45, size: 0.45, gravity: 0.4, up: 0.2 });
  showPopup('护盾 -1', hearts > 0 ? `剩余 ${hearts} 层` : '', 'warn');
  updateHUD();
  if (hearts <= 0) {
    gameOver();
    return 'over';
  }
  return 'hit';
}

function updatePlaying(dt) {
  elapsed += dt;
  if (invuln > 0) invuln = Math.max(0, invuln - dt);

  const dir = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const targetOmega = dir * ANGULAR_SPEED;
  playerOmega += clamp(targetOmega - playerOmega, -ANGULAR_ACCEL * dt, ANGULAR_ACCEL * dt);
  playerAngle = wrapAngle(playerAngle + playerOmega * dt);

  const targetSpeed = speedFor(gatesPassed);
  speed += (targetSpeed - speed) * (1 - Math.exp(-2.2 * dt));
  const dz = speed * dt;

  if (spawning) {
    spawnCountdown -= dz;
    let guard = 0;
    while (spawnCountdown <= 0 && guard < 3) {
      spawnGate({});
      spawnCountdown += spacingFor(gatesPassed);
      guard++;
    }
  }

  for (const gate of [...gates]) {
    gate.z += dz;
    gate.group.position.z = gate.z;
    if (!gate.resolved) {
      gate.gapCenter = wrapAngle(gate.gapCenter + gate.omega * dt);
      gate.group.rotation.z = gate.gapCenter + gate.gapArc / 2;
      if (gate.z >= 0) {
        resolveGate(gate);
        if (mode !== 'playing') return;
      }
    } else {
      gate.fade -= dt;
      const k = Math.max(0, gate.fade / 0.24);
      for (const mat of gate.materials) mat.opacity = k;
      gate.group.scale.setScalar(1 + (1 - k) * 0.22);
      if (gate.fade <= 0) {
        disposeGate(gate);
        continue;
      }
    }
    if (gate.z > 3.2) disposeGate(gate);
  }

  // trailing sparkles when the orb is moving
  if (Math.abs(playerOmega) > 0.4) {
    trailAccumulator += dt * (6 + Math.abs(playerOmega) * 4);
    while (trailAccumulator >= 1) {
      trailAccumulator -= 1;
      const tailAngle = playerAngle - Math.sign(playerOmega) * rand(0.02, 0.1);
      emitParticle(
        Math.cos(tailAngle) * ORBIT_R, Math.sin(tailAngle) * ORBIT_R, rand(-0.05, 0.1),
        rand(-0.25, 0.25), rand(-0.25, 0.25), rand(-0.3, 0.3),
        new THREE.Color(0xa9d6cf), rand(0.16, 0.3), rand(0.28, 0.45), 0, 0.65, 1.5
      );
    }
  }

  if (mode === 'playing') updateHUD();
}

function updateReady(dt) {
  elapsed += dt;
  playerAngle = wrapAngle(playerAngle + dt * 0.22);
  const dz = 4.2 * dt;
  for (const gate of [...gates]) {
    gate.z += dz;
    gate.group.position.z = gate.z;
    gate.gapCenter = wrapAngle(gate.gapCenter + gate.omega * dt);
    gate.group.rotation.z = gate.gapCenter + gate.gapArc / 2;
    if (gate.z > 4) disposeGate(gate);
  }
  spawnCountdown -= dz;
  if (spawnCountdown <= 0) {
    spawnGate({ z: SPAWN_Z, gapCenter: rand(0, TAU), gapArc: rand(1.6, 2.1), omega: rand(-0.5, 0.5) });
    spawnCountdown = 23;
  }
}

function updateBackdrop(dt, dz) {
  for (const rib of tunnelRibs) {
    rib.position.z += dz;
    if (rib.position.z > 10) rib.position.z -= tunnelSpan;
  }
  if (dustPositions) {
    for (let i = 0; i < dustCount; i++) {
      let z = dustPositions[i * 3 + 2] + dz * 0.85;
      if (z > 10) z -= 120;
      dustPositions[i * 3 + 2] = z;
    }
    dustPoints.geometry.attributes.position.needsUpdate = true;
  }
  if (farGlow) farGlow.material.opacity = 0.46 + Math.sin(elapsed * 0.8) * 0.05;
  if (starPoints) starPoints.rotation.z += dt * 0.004;
}

function updateCamera(dt, snap = false) {
  if (!camera) return;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const wantDist = Math.max(CAM_Z, 3.6 / (tanHalf * Math.max(0.25, camera.aspect)));
  camDist += (wantDist - camDist) * (snap ? 1 : 1 - Math.exp(-4 * dt));
  const swayX = Math.sin(elapsed * 0.32) * 0.12;
  const swayY = Math.sin(elapsed * 0.47) * 0.06;
  camera.position.set(swayX + (Math.random() - 0.5) * shake, 0.22 + swayY + (Math.random() - 0.5) * shake * 0.7, camDist);
  camera.lookAt(0, 0.12, -8);
  shake *= Math.exp(-7 * dt);
  skyDome.position.copy(camera.position);
}

function snapCamera() {
  if (!camera) return;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  camDist = Math.max(CAM_Z, 3.6 / (tanHalf * Math.max(0.25, camera.aspect)));
  updateCamera(0, true);
}

function tick(dt) {
  if (mode === 'playing') {
    updatePlaying(dt);
    if (mode !== 'playing') return;
    updateBackdrop(dt, speed * dt);
  } else if (mode === 'ready') {
    updateReady(dt);
    updateBackdrop(dt, 4.2 * dt);
  } else {
    elapsed += dt;
  }
  updateRings(dt);
  updateParticles(dt);
  updateOrbVisual(dt);
  updateCamera(dt);
  if (orbHalo) orbHalo.material.opacity = 0.28 + Math.sin(elapsed * 3.2) * 0.05;
  if (orbLight) orbLight.intensity = 5 + Math.sin(elapsed * 3) * 0.7;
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

function setInput(side, on) {
  if (side === 'left') input.left = on;
  else if (side === 'right') input.right = on;
}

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

  if (code === 'KeyA' || code === 'ArrowLeft') {
    event.preventDefault();
    input.left = true;
  } else if (code === 'KeyD' || code === 'ArrowRight') {
    event.preventDefault();
    input.right = true;
  }
}

function onKeyUp(event) {
  const code = event.code;
  if (code === 'KeyA' || code === 'ArrowLeft') input.left = false;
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
    const side = button.getAttribute('data-touch-action');
    const press = (event) => {
      event.preventDefault();
      if (mode !== 'playing') return;
      button.classList.add('is-pressed');
      audio.ensure();
      setInput(side, true);
      try { button.setPointerCapture(event.pointerId); } catch { /* best effort */ }
    };
    const release = (event) => {
      if (event) event.preventDefault?.();
      button.classList.remove('is-pressed');
      setInput(side, false);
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
  if (bloomPass) bloomPass.strength = width < 760 ? 0.09 : 0.12;
  snapCamera();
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
    hearts,
    gatesPassed,
    perfects,
    perfectStreak,
    bestPerfectStreak,
    invuln,
    speed,
    playerAngle,
    playerOmega,
    spawnCountdown,
    spawning,
    manual,
    muted,
    audio: audio.getState(),
    input: { ...input },
    gates: gates.map((g) => ({
      id: g.id,
      z: Number(g.z.toFixed(3)),
      gapCenter: g.gapCenter,
      gapArc: g.gapArc,
      omega: g.omega,
      color: g.color,
      resolved: g.resolved,
    })),
    overlays: {
      menu: !ui.menuOverlay.hidden,
      pause: !ui.pauseOverlay.hidden,
      gameover: !ui.gameoverOverlay.hidden,
      webgl: !ui.webglError.hidden,
    },
    hasRenderer: Boolean(renderer),
    hash: window.location.hash,
  });
  window.__GATE_DEBUG__ = {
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
    setPlayerAngle(a) {
      playerAngle = wrapAngle(Number(a) || 0);
      updateOrbVisual(0);
      return playerAngle;
    },
    setInput(side, on) {
      setInput(side, Boolean(on));
      return { ...input };
    },
    setHearts(n) {
      hearts = clamp(Math.floor(Number(n) || 0), 0, HEARTS_MAX);
      updateHUD();
      return hearts;
    },
    setInvuln(v) {
      invuln = Math.max(0, Number(v) || 0);
      return invuln;
    },
    setSpawning(value) {
      spawning = Boolean(value);
      return spawning;
    },
    clearGates() {
      clearGates();
      return getState();
    },
    spawnGate(opts = {}) {
      const gate = spawnGate(opts);
      return gate.id;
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
    console.error('HYPER GATE failed to boot:', err);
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
