/**
 * ORBIT RUSH — Three.js world.
 * Track, backdrop, player ship, obstacles, collectibles and particles live here.
 * The game controller in ./index.js owns rules, scoring and DOM.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const LANES = [-2.2, 0, 2.2];
export const PLAYER_Z = 9.0;
export const SPAWN_Z = -150.0;
export const SHIP_BASE_Y = 1.15;

const TAU = Math.PI * 2;
const BG_HEX = 0x040711;
const BG_LINEAR = new THREE.Color(BG_HEX);
const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;

/* ========================================================================== */
/* procedural textures                                                        */
/* ========================================================================== */

function finishTexture(tex, anisotropy = 8) {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function makeHazardTexture(anisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#241016';
  ctx.fillRect(0, 0, 128, 64);
  for (let i = -96; i < 220; i += 32) {
    ctx.fillStyle = ((i + 96) / 32) % 2 === 0 ? '#ffb23e' : '#ff603d';
    ctx.beginPath();
    ctx.moveTo(i, 64);
    ctx.lineTo(i + 24, 64);
    ctx.lineTo(i + 56, 0);
    ctx.lineTo(i + 32, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(5, 8, 16, 0.85)';
  ctx.fillRect(0, 0, 128, 6);
  ctx.fillRect(0, 58, 128, 6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.fillRect(0, 7, 128, 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.6, 1);
  return finishTexture(tex, anisotropy);
}

function makeWallTexture(anisotropy) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#140b27';
  ctx.fillRect(0, 0, 128, 256);

  ctx.strokeStyle = 'rgba(151, 109, 255, 0.2)';
  ctx.lineWidth = 1.5;
  for (let x = 16; x < 128; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, 256);
    ctx.stroke();
  }
  for (let y = 16; y < 256; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(128, y + 0.5);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255, 79, 163, 0.08)';
  ctx.fillRect(10, 10, 108, 236);
  ctx.strokeStyle = '#ff4fa3';
  ctx.lineWidth = 9;
  ctx.strokeRect(5, 5, 118, 246);

  ctx.strokeStyle = '#ff73b8';
  ctx.lineWidth = 10;
  ctx.lineJoin = 'miter';
  for (const y of [82, 128, 174]) {
    ctx.beginPath();
    ctx.moveTo(28, y + 20);
    ctx.lineTo(64, y - 16);
    ctx.lineTo(100, y + 20);
    ctx.stroke();
  }

  ctx.fillStyle = '#ff4fa3';
  for (let x = 14; x < 118; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, 236);
    ctx.lineTo(x + 13, 236);
    ctx.lineTo(x + 25, 214);
    ctx.lineTo(x + 12, 214);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  return finishTexture(tex, anisotropy);
}

function makeNebulaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 256);
  ctx.globalCompositeOperation = 'lighter';

  const blob = (x, y, r, color, alpha) => {
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${color}, ${alpha})`);
    grad.addColorStop(0.48, `rgba(${color}, ${alpha * 0.36})`);
    grad.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };

  blob(135, 132, 132, '104, 78, 255', 0.23);
  blob(365, 96, 140, '54, 185, 255', 0.16);
  blob(278, 175, 112, '255, 96, 165', 0.1);
  blob(420, 180, 92, '255, 128, 72', 0.075);
  blob(70, 80, 70, '110, 220, 255', 0.075);

  for (let i = 0; i < 140; i++) {
    const alpha = rand(0.12, 0.55);
    const size = Math.random() < 0.14 ? 2 : 1;
    ctx.fillStyle = `rgba(240, 248, 255, ${alpha})`;
    ctx.fillRect(rand(0, 512), rand(0, 256), size, size);
  }
  // Fade every edge to fully transparent so the plane never shows a seam.
  const image = ctx.getImageData(0, 0, 512, 256);
  const pixels = image.data;
  for (let y = 0; y < 256; y++) {
    const fy = Math.min(1, Math.min(y, 255 - y) / 48);
    for (let x = 0; x < 512; x++) {
      const fx = Math.min(1, Math.min(x, 511 - x) / 70);
      const fade = Math.min(fx, fy);
      pixels[(y * 512 + x) * 4 + 3] = Math.round(pixels[(y * 512 + x) * 4 + 3] * fade * fade);
    }
  }
  ctx.putImageData(image, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  return finishTexture(tex, 4);
}

function makeStarTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.24, 'rgba(255,255,255,0.82)');
  gradient.addColorStop(0.55, 'rgba(255,255,255,0.22)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ========================================================================== */
/* small geometry helpers                                                      */
/* ========================================================================== */

function bright(hex, multiplier = 1.8) {
  return new THREE.Color(hex).multiplyScalar(multiplier);
}

function makeStarLayer(scene, starTexture, { count, size, xRange, yRange, zRange, opacity, speedFactor, palette }) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    positions[i * 3] = rand(xRange[0], xRange[1]);
    positions[i * 3 + 1] = rand(yRange[0], yRange[1]);
    positions[i * 3 + 2] = rand(zRange[0], zRange[1]);
    color.set(palette[Math.floor(Math.random() * palette.length)]);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size,
    map: starTexture,
    alphaTest: 0.01,
    vertexColors: true,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
    fog: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);
  return {
    positions,
    attribute: geometry.attributes.position,
    count,
    speedFactor,
    zMin: zRange[0],
    zMax: zRange[1],
    span: zRange[1] - zRange[0] + 8,
    points,
  };
}

/* ========================================================================== */
/* main factory                                                                */
/* ========================================================================== */

export function createGameWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.setClearColor(BG_HEX, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;

  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG_HEX);
  scene.fog = new THREE.FogExp2(BG_HEX, 0.0066);

  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 430);
  camera.position.set(0, 5.5, 18.2);
  camera.lookAt(0, 1.4, -8.5);

  /* environment reflections + lights ------------------------------------- */
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const envTarget = pmrem.fromScene(room, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.42;
    pmrem.dispose();
  } catch {
    /* environment maps are a nicety, not a requirement */
  }

  scene.add(new THREE.HemisphereLight(0x7fc8ff, 0x1a1233, 0.7));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
  keyLight.position.set(4, 9, 7);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x8e72ff, 0.7);
  rimLight.position.set(-6, 4, -5);
  scene.add(rimLight);

  /* post processing ------------------------------------------------------- */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.28, 0.28, 0.88);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---------------------------------------------------------------------- */
  /* track                                                                   */
  /* ---------------------------------------------------------------------- */
  const trackUniforms = {
    uDistance: { value: 0 },
    uTime: { value: 0 },
    uAccent: { value: new THREE.Color(0xd7ff45) },
    uCyan: { value: new THREE.Color(0x69e7ff) },
    uPurple: { value: new THREE.Color(0x8c6dff) },
  };
  const trackMaterial = new THREE.ShaderMaterial({
    uniforms: trackUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorld = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDistance;
      uniform float uTime;
      uniform vec3 uAccent;
      uniform vec3 uCyan;
      uniform vec3 uPurple;
      varying vec3 vWorld;

      void main() {
        float x = vWorld.x;
        float z = vWorld.z - uDistance;
        float ax = abs(x);
        vec3 bg = vec3(0.0012, 0.0022, 0.0058);
        vec3 col = vec3(0.006, 0.012, 0.032);

        float center = exp(-pow(ax / 3.8, 2.0));
        col += vec3(0.011, 0.022, 0.055) * center;

        float horizon = smoothstep(-285.0, -118.0, vWorld.z);
        float fade = smoothstep(-245.0, -95.0, vWorld.z);

        // cross lines every 5 metres
        float fz = abs(fract(z / 5.0 + 0.5) - 0.5) * 5.0;
        float lineZ = 1.0 - smoothstep(0.0, fwidth(z) * 1.7, fz);
        col += uCyan * lineZ * 0.08 * fade;

        // dashed lane dividers
        float laneDistance = abs(ax - 1.1);
        float laneLine = 1.0 - smoothstep(0.012, 0.05 + fwidth(x) * 1.1, laneDistance);
        float dash = smoothstep(0.24, 0.32, fract(z / 4.0 + 0.08));
        col += mix(uCyan, uPurple, 0.35) * laneLine * dash * 0.46 * fade;

        // glowing outer edges
        float edgeDistance = abs(ax - 3.52);
        float edge = 1.0 - smoothstep(0.015, 0.085 + fwidth(x) * 1.1, edgeDistance);
        float edgeGlow = exp(-edgeDistance * 5.5);
        col += uAccent * (edge * 0.78 + edgeGlow * 0.12) * fade;

        // slow bright pulses running along the edges
        float pulse = smoothstep(0.9, 1.0, sin(z * 0.11 + ax * 0.8 + uTime * 0.9));
        col += uCyan * pulse * edgeGlow * 0.14 * fade;

        col = mix(bg, col, horizon);
        float inside = 1.0 - smoothstep(4.64, 4.72, ax);
        col = mix(bg, col, inside);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
  const trackGeometry = new THREE.PlaneGeometry(9.4, 300, 1, 1);
  trackGeometry.rotateX(-Math.PI / 2);
  const track = new THREE.Mesh(trackGeometry, trackMaterial);
  track.position.set(0, 0, -130);
  track.frustumCulled = false;
  scene.add(track);

  /* backdrop: nebula, planet, moon, stars, speed lines --------------------- */
  const nebulaMaterial = new THREE.MeshBasicMaterial({
    map: makeNebulaTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    opacity: 0.72,
  });
  const nebula = new THREE.Mesh(new THREE.PlaneGeometry(370, 190), nebulaMaterial);
  nebula.position.set(0, 38, -270);
  nebula.renderOrder = -10;
  scene.add(nebula);

  const planetGroup = new THREE.Group();
  planetGroup.position.set(-36, 22, -170);
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(17, 32, 22),
    new THREE.MeshStandardMaterial({
      color: 0x4a3088,
      emissive: 0x140b36,
      emissiveIntensity: 0.8,
      roughness: 0.9,
      metalness: 0.05,
      fog: false,
    })
  );
  planet.rotation.z = 0.25;
  planetGroup.add(planet);
  const planetRing = new THREE.Mesh(
    new THREE.TorusGeometry(26, 0.5, 8, 96),
    new THREE.MeshBasicMaterial({
      color: bright(0xff8a6a, 0.92),
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    })
  );
  planetRing.rotation.set(1.2, 0.1, 0.35);
  planetGroup.add(planetRing);
  scene.add(planetGroup);

  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(4.2, 24, 16),
    new THREE.MeshStandardMaterial({
      color: 0x7fa9c2,
      emissive: 0x12384e,
      emissiveIntensity: 0.65,
      roughness: 0.86,
      metalness: 0.05,
      fog: false,
    })
  );
  moon.position.set(30, 15, -132);
  scene.add(moon);

  const starTexture = makeStarTexture();
  const starPalette = [0xffffff, 0xbfe9ff, 0xd7ff45, 0xffc6df, 0xbda9ff];
  const starLayers = [
    makeStarLayer(scene, starTexture, {
      count: 800,
      size: 0.32,
      xRange: [-48, 48],
      yRange: [-6, 38],
      zRange: [-200, -22],
      opacity: 0.78,
      speedFactor: 0.18,
      palette: starPalette,
    }),
    makeStarLayer(scene, starTexture, {
      count: 100,
      size: 0.5,
      xRange: [-24, 24],
      yRange: [-2, 16],
      zRange: [-96, -8],
      opacity: 0.86,
      speedFactor: 0.36,
      palette: starPalette,
    }),
  ];

  /* speed lines ------------------------------------------------------------ */
  const LINE_COUNT = 46;
  const linePositions = new Float32Array(LINE_COUNT * 6);
  const lineSeeds = [];
  for (let i = 0; i < LINE_COUNT; i++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    lineSeeds.push({
      x: side * rand(5.6, 17),
      y: rand(0.6, 11),
      z: rand(-90, 22),
      len: rand(1.2, 3.6),
    });
  }
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  const lineMaterial = new THREE.LineBasicMaterial({
    color: 0x6ac6e0,
    transparent: true,
    opacity: 0.17,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const speedLines = new THREE.LineSegments(lineGeometry, lineMaterial);
  speedLines.frustumCulled = false;
  scene.add(speedLines);

  /* ribs + side pylons ----------------------------------------------------- */
  const ribBeamGeo = new THREE.BoxGeometry(10.8, 0.2, 0.46);
  const ribCapGeo = new THREE.BoxGeometry(0.28, 0.44, 0.62);
  const ribMat = new THREE.MeshStandardMaterial({ color: 0x172645, roughness: 0.42, metalness: 0.78 });
  const ribCapMat = new THREE.MeshBasicMaterial({ color: bright(0x69e7ff, 1.55) });
  const ribs = [];
  const RIB_COUNT = 24;
  const RIB_SPACING = 11.5;
  for (let i = 0; i < RIB_COUNT; i++) {
    const group = new THREE.Group();
    const beam = new THREE.Mesh(ribBeamGeo, ribMat);
    beam.position.y = -0.23;
    group.add(beam);
    for (const side of [-1, 1]) {
      const cap = new THREE.Mesh(ribCapGeo, ribCapMat);
      cap.position.set(side * 5.12, -0.02, 0);
      group.add(cap);
    }
    const z = 23 - i * RIB_SPACING;
    group.position.set(0, 0, z);
    scene.add(group);
    ribs.push({ group, z });
  }

  const pylonBaseGeo = new THREE.BoxGeometry(0.62, 0.16, 0.92);
  const pylonPostGeo = new THREE.BoxGeometry(0.085, 2.1, 0.085);
  const pylonTopGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
  const pylonDarkMat = new THREE.MeshStandardMaterial({ color: 0x18233d, roughness: 0.4, metalness: 0.8 });
  const pylonCyanMat = new THREE.MeshBasicMaterial({ color: bright(0x69e7ff, 1.8) });
  const pylonLimeMat = new THREE.MeshBasicMaterial({ color: bright(0xd7ff45, 1.65) });
  const pylons = [];
  const PYLON_INTERVALS = 11;
  const PYLON_SPACING = 27;
  for (let i = 0; i < PYLON_INTERVALS; i++) {
    for (const side of [-1, 1]) {
      const group = new THREE.Group();
      const base = new THREE.Mesh(pylonBaseGeo, pylonDarkMat);
      base.position.y = 0.02;
      const post = new THREE.Mesh(pylonPostGeo, pylonDarkMat);
      post.position.y = 1.0;
      const top = new THREE.Mesh(pylonTopGeo, (i + (side > 0 ? 1 : 0)) % 2 === 0 ? pylonCyanMat : pylonLimeMat);
      top.position.y = 2.12;
      top.rotation.y = 0.4;
      group.add(base, post, top);
      const z = 12.7 - i * PYLON_SPACING;
      group.position.set(side * 6.6, 0, z);
      scene.add(group);
      pylons.push({ group, z });
    }
  }
  const PYLON_SPAN = PYLON_INTERVALS * PYLON_SPACING;
  const RIB_SPAN = RIB_COUNT * RIB_SPACING;

  /* ---------------------------------------------------------------------- */
  /* shared entity materials / geometries                                    */
  /* ---------------------------------------------------------------------- */
  const hazardTexture = makeHazardTexture(maxAnisotropy);
  const wallTexture = makeWallTexture(maxAnisotropy);

  const entityMaterials = {
    barrierBase: new THREE.MeshStandardMaterial({ color: 0x1d1220, roughness: 0.42, metalness: 0.72 }),
    barrier: new THREE.MeshStandardMaterial({
      map: hazardTexture,
      emissiveMap: hazardTexture,
      emissive: 0xff6a2a,
      emissiveIntensity: 0.52,
      roughness: 0.42,
      metalness: 0.25,
    }),
    barrierGlow: new THREE.MeshBasicMaterial({ color: bright(0xffa247, 1.3) }),
    wallFace: new THREE.MeshStandardMaterial({
      map: wallTexture,
      emissiveMap: wallTexture,
      emissive: 0xff4fa3,
      emissiveIntensity: 0.55,
      roughness: 0.42,
      metalness: 0.25,
    }),
    wallFrame: new THREE.MeshBasicMaterial({ color: bright(0xff5aa8, 1.32) }),
    wallSide: new THREE.MeshStandardMaterial({ color: 0x1a1030, roughness: 0.42, metalness: 0.72 }),
    droneBody: new THREE.MeshStandardMaterial({
      color: 0xff5aa8,
      emissive: 0xff2d96,
      emissiveIntensity: 0.8,
      roughness: 0.3,
      metalness: 0.5,
      flatShading: true,
    }),
    droneDark: new THREE.MeshStandardMaterial({ color: 0x1a1030, roughness: 0.38, metalness: 0.82 }),
    droneEye: new THREE.MeshBasicMaterial({ color: bright(0x9ff4ff, 1.35) }),
    droneBeam: new THREE.MeshBasicMaterial({
      color: 0xff4fa3,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
    core: new THREE.MeshStandardMaterial({
      color: 0xd7ff45,
      emissive: 0xbfff2e,
      emissiveIntensity: 1.0,
      roughness: 0.22,
      metalness: 0.35,
      flatShading: true,
    }),
    coreInner: new THREE.MeshBasicMaterial({ color: bright(0xffffff, 1.25) }),
    coreHalo: new THREE.MeshBasicMaterial({
      color: bright(0xd7ff45, 1.12),
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
    shieldBody: new THREE.MeshStandardMaterial({
      color: 0x69e7ff,
      emissive: 0x2fd9ff,
      emissiveIntensity: 1.0,
      roughness: 0.22,
      metalness: 0.4,
      flatShading: true,
    }),
    shieldHalo: new THREE.MeshBasicMaterial({
      color: bright(0x69e7ff, 1.16),
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  };

  const entityGeos = {
    barrierBase: new THREE.BoxGeometry(1.98, 0.28, 0.46),
    barrierBody: new THREE.BoxGeometry(1.86, 0.5, 0.36),
    barrierRail: new THREE.BoxGeometry(1.98, 0.075, 0.44),
    barrierPost: new THREE.BoxGeometry(0.15, 0.62, 0.48),
    wallFace: new THREE.BoxGeometry(1.86, 2.42, 0.26),
    wallTop: new THREE.BoxGeometry(2.08, 0.12, 0.4),
    wallSide: new THREE.BoxGeometry(0.1, 2.46, 0.4),
    droneBody: new THREE.OctahedronGeometry(0.62, 0),
    droneRing: new THREE.TorusGeometry(0.9, 0.045, 8, 42),
    droneEye: new THREE.SphereGeometry(0.18, 12, 8),
    droneFin: new THREE.BoxGeometry(0.56, 0.08, 0.32),
    droneBeam: (() => {
      const geo = new THREE.ConeGeometry(0.62, 2.7, 20, 1, true);
      return geo;
    })(),
    coreGem: new THREE.OctahedronGeometry(0.31, 0),
    coreInner: new THREE.OctahedronGeometry(0.14, 0),
    coreHalo: new THREE.TorusGeometry(0.5, 0.022, 6, 32),
    shieldBody: new THREE.IcosahedronGeometry(0.38, 0),
    shieldRingA: new THREE.TorusGeometry(0.62, 0.035, 8, 34),
    shieldRingB: new THREE.TorusGeometry(0.76, 0.018, 6, 34),
    plusH: new THREE.BoxGeometry(0.3, 0.085, 0.085),
    plusV: new THREE.BoxGeometry(0.085, 0.3, 0.085),
  };

  const builders = {
    barrier() {
      const group = new THREE.Group();
      const base = new THREE.Mesh(entityGeos.barrierBase, entityMaterials.barrierBase);
      base.position.y = 0.16;
      const body = new THREE.Mesh(entityGeos.barrierBody, entityMaterials.barrier);
      body.position.y = 0.49;
      const rail = new THREE.Mesh(entityGeos.barrierRail, entityMaterials.barrierGlow);
      rail.position.y = 0.8;
      const postL = new THREE.Mesh(entityGeos.barrierPost, entityMaterials.barrierBase);
      postL.position.set(-0.92, 0.34, 0);
      const postR = postL.clone();
      postR.position.x = 0.92;
      group.add(base, body, rail, postL, postR);
      return group;
    },
    wall() {
      const group = new THREE.Group();
      const face = new THREE.Mesh(entityGeos.wallFace, entityMaterials.wallFace);
      face.position.y = 1.24;
      const top = new THREE.Mesh(entityGeos.wallTop, entityMaterials.wallFrame);
      top.position.y = 2.48;
      const bottom = new THREE.Mesh(entityGeos.wallTop, entityMaterials.wallFrame);
      bottom.position.y = 0.07;
      const sideL = new THREE.Mesh(entityGeos.wallSide, entityMaterials.wallFrame);
      sideL.position.set(-0.97, 1.26, 0);
      const sideR = sideL.clone();
      sideR.position.x = 0.97;
      const core = new THREE.Mesh(new THREE.BoxGeometry(1.76, 2.32, 0.14), entityMaterials.wallSide);
      core.position.set(0, 1.24, -0.2);
      group.add(core, face, top, bottom, sideL, sideR);
      return group;
    },
    drone() {
      const group = new THREE.Group();
      const body = new THREE.Mesh(entityGeos.droneBody, entityMaterials.droneBody);
      body.scale.set(1.16, 0.82, 1.16);
      body.position.y = 0.05;
      const ring = new THREE.Mesh(entityGeos.droneRing, entityMaterials.wallFrame);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.05;
      const eye = new THREE.Mesh(entityGeos.droneEye, entityMaterials.droneEye);
      eye.position.set(0, 0.0, 0.58);
      const finL = new THREE.Mesh(entityGeos.droneFin, entityMaterials.droneDark);
      finL.position.set(-0.8, 0.05, 0);
      finL.rotation.z = 0.15;
      const finR = finL.clone();
      finR.position.x = 0.8;
      finR.rotation.z = -0.15;
      const beam = new THREE.Mesh(entityGeos.droneBeam, entityMaterials.droneBeam);
      beam.position.y = -1.15;
      beam.renderOrder = 1;
      group.add(beam, body, ring, eye, finL, finR);
      group.userData.spinner = ring;
      return group;
    },
    core() {
      const group = new THREE.Group();
      const gem = new THREE.Mesh(entityGeos.coreGem, entityMaterials.core);
      gem.scale.set(1, 1.25, 1);
      const inner = new THREE.Mesh(entityGeos.coreInner, entityMaterials.coreInner);
      inner.scale.set(1, 1.25, 1);
      const halo = new THREE.Mesh(entityGeos.coreHalo, entityMaterials.coreHalo);
      halo.rotation.x = Math.PI / 2 + 0.3;
      halo.rotation.y = 0.25;
      group.add(gem, inner, halo);
      group.userData.gem = gem;
      group.userData.inner = inner;
      group.userData.halo = halo;
      return group;
    },
    shield() {
      const group = new THREE.Group();
      const body = new THREE.Mesh(entityGeos.shieldBody, entityMaterials.shieldBody);
      const ringA = new THREE.Mesh(entityGeos.shieldRingA, entityMaterials.shieldHalo);
      ringA.rotation.x = Math.PI / 2 + 0.25;
      const ringB = new THREE.Mesh(entityGeos.shieldRingB, entityMaterials.shieldHalo);
      ringB.rotation.y = Math.PI / 2;
      ringB.rotation.z = 0.5;
      const plusH = new THREE.Mesh(entityGeos.plusH, entityMaterials.coreInner);
      const plusV = new THREE.Mesh(entityGeos.plusV, entityMaterials.coreInner);
      plusH.position.z = 0.5;
      plusV.position.z = 0.5;
      group.add(body, ringA, ringB, plusH, plusV);
      group.userData.body = body;
      group.userData.ringA = ringA;
      group.userData.ringB = ringB;
      group.userData.plus = [plusH, plusV];
      return group;
    },
  };

  const entities = [];
  let entityId = 0;

  function addEntity(type, opts = {}) {
    const builder = builders[type];
    if (!builder) throw new Error(`Unknown entity type: ${type}`);
    const lane = opts.lane ?? 1;
    const baseX = opts.x ?? LANES[clamp(lane, 0, 2)];
    const baseY = opts.y ?? (type === 'drone' ? 1.72 : type === 'core' ? 1.7 : type === 'shield' ? 1.85 : 0);
    const z = opts.z ?? SPAWN_Z;
    const group = builder();
    group.position.set(baseX, baseY, z);
    scene.add(group);
    const entity = {
      id: ++entityId,
      type,
      lane,
      x: baseX,
      baseX,
      y: baseY,
      baseY,
      z,
      group,
      alive: true,
      checked: false,
      phase: Math.random() * TAU,
    };
    entities.push(entity);
    return entity;
  }

  function removeEntity(entity) {
    if (!entity || !entity.alive) return;
    entity.alive = false;
    scene.remove(entity.group);
    const index = entities.indexOf(entity);
    if (index >= 0) entities.splice(index, 1);
  }

  function clearEntities() {
    for (const entity of [...entities]) removeEntity(entity);
  }

  function moveEntities(dz, dt, time) {
    for (const entity of entities) {
      entity.z += dz;
      entity.group.position.z = entity.z;
      if (entity.type === 'core') {
        const ud = entity.group.userData;
        entity.group.position.y = entity.baseY + Math.sin(time * 2.6 + entity.phase) * 0.12;
        entity.y = entity.group.position.y;
        if (ud.gem) ud.gem.rotation.y += dt * 2.9;
        if (ud.inner) ud.inner.rotation.y -= dt * 3.8;
        if (ud.halo) ud.halo.rotation.z += dt * 1.3;
      } else if (entity.type === 'shield') {
        const ud = entity.group.userData;
        entity.group.position.y = entity.baseY + Math.sin(time * 2.4 + entity.phase) * 0.14;
        entity.y = entity.group.position.y;
        if (ud.body) ud.body.rotation.y += dt * 1.6;
        if (ud.ringA) ud.ringA.rotation.z += dt * 1.8;
        if (ud.ringB) ud.ringB.rotation.x -= dt * 1.4;
        if (ud.plus) {
          ud.plus[0].rotation.z += dt * 1.3;
          ud.plus[1].rotation.z += dt * 1.3;
        }
      } else if (entity.type === 'drone') {
        const wobble = Math.sin(time * 2.1 + entity.phase) * 0.17;
        entity.x = entity.baseX + wobble;
        entity.group.position.x = entity.x;
        entity.group.position.y = entity.baseY + Math.sin(time * 3.1 + entity.phase) * 0.1;
        entity.y = entity.group.position.y;
        const spinner = entity.group.userData.spinner;
        if (spinner) spinner.rotation.z += dt * 4.2;
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* player ship                                                             */
  /* ---------------------------------------------------------------------- */
  const ship = new THREE.Group();
  const shipMats = {
    hull: new THREE.MeshStandardMaterial({ color: 0xccd6e6, metalness: 0.78, roughness: 0.24 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x17223a, metalness: 0.82, roughness: 0.28 }),
    accent: new THREE.MeshStandardMaterial({
      color: 0xd7ff45,
      emissive: 0x8fbf00,
      emissiveIntensity: 0.55,
      metalness: 0.4,
      roughness: 0.3,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x0b2c42,
      emissive: 0x2fc6f4,
      emissiveIntensity: 1.05,
      metalness: 0.9,
      roughness: 0.08,
    }),
    engineGlow: new THREE.MeshBasicMaterial({ color: bright(0x69e7ff, 1.65) }),
    exhaust: new THREE.MeshBasicMaterial({
      color: bright(0x58ddff, 1.18),
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    exhaustCore: new THREE.MeshBasicMaterial({
      color: bright(0xffffff, 1.35),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    shield: new THREE.MeshBasicMaterial({
      color: bright(0x69e7ff, 1.15),
      transparent: true,
      opacity: 0.26,
      wireframe: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  };

  {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.44, 1.5, 6, 12), shipMats.hull);
    body.rotation.x = Math.PI / 2;
    body.scale.set(1, 1, 0.66);
    body.position.set(0, 0, 0.05);
    ship.add(body);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.44, 1.2, 12), shipMats.hull);
    nose.rotation.x = -Math.PI / 2;
    nose.scale.set(1, 1, 0.66);
    nose.position.set(0, 0, -1.42);
    ship.add(nose);

    const belly = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.1, 4, 10), shipMats.dark);
    belly.rotation.x = Math.PI / 2;
    belly.scale.set(1, 1, 0.48);
    belly.position.set(0, -0.18, 0.25);
    ship.add(belly);

    const cockpit = new THREE.Mesh(
      new THREE.SphereGeometry(0.48, 16, 10, 0, TAU, 0, Math.PI * 0.6),
      shipMats.glass
    );
    cockpit.scale.set(0.62, 0.56, 1.18);
    cockpit.position.set(0, 0.24, -0.22);
    ship.add(cockpit);

    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 1.15), shipMats.dark);
    spine.position.set(0, 0.52, -0.22);
    ship.add(spine);

    const wingGeo = new THREE.BoxGeometry(1.35, 0.075, 0.66);
    const wingL = new THREE.Mesh(wingGeo, shipMats.hull);
    wingL.position.set(-0.86, -0.07, 0.42);
    wingL.rotation.set(0, 0.18, -0.1);
    const wingR = new THREE.Mesh(wingGeo, shipMats.hull);
    wingR.position.set(0.86, -0.07, 0.42);
    wingR.rotation.set(0, -0.18, 0.1);
    ship.add(wingL, wingR);

    const wingStripeGeo = new THREE.BoxGeometry(1.0, 0.085, 0.14);
    const stripeL = new THREE.Mesh(wingStripeGeo, shipMats.accent);
    stripeL.position.set(-0.9, -0.06, 0.42);
    stripeL.rotation.set(0, 0.18, -0.1);
    const stripeR = new THREE.Mesh(wingStripeGeo, shipMats.accent);
    stripeR.position.set(0.9, -0.06, 0.42);
    stripeR.rotation.set(0, -0.18, 0.1);
    ship.add(stripeL, stripeR);

    const tipGeo = new THREE.BoxGeometry(0.13, 0.11, 0.55);
    const tipL = new THREE.Mesh(tipGeo, shipMats.accent);
    tipL.position.set(-1.5, 0.01, 0.46);
    tipL.rotation.set(0, 0.18, -0.1);
    const tipR = new THREE.Mesh(tipGeo, shipMats.accent);
    tipR.position.set(1.5, 0.01, 0.46);
    tipR.rotation.set(0, -0.18, 0.1);
    ship.add(tipL, tipR);

    const finGeo = new THREE.BoxGeometry(0.075, 0.56, 0.7);
    const finL = new THREE.Mesh(finGeo, shipMats.dark);
    finL.position.set(-0.44, 0.27, 0.9);
    finL.rotation.z = 0.22;
    const finR = new THREE.Mesh(finGeo, shipMats.dark);
    finR.position.set(0.44, 0.27, 0.9);
    finR.rotation.z = -0.22;
    ship.add(finL, finR);

    const finTipGeo = new THREE.BoxGeometry(0.085, 0.12, 0.72);
    const finTipL = new THREE.Mesh(finTipGeo, shipMats.accent);
    finTipL.position.set(-0.51, 0.51, 0.9);
    finTipL.rotation.z = 0.22;
    const finTipR = new THREE.Mesh(finTipGeo, shipMats.accent);
    finTipR.position.set(0.51, 0.51, 0.9);
    finTipR.rotation.z = -0.22;
    ship.add(finTipL, finTipR);

    const engineGeo = new THREE.CylinderGeometry(0.22, 0.26, 0.85, 14);
    const exhaustGeo = new THREE.ConeGeometry(0.18, 1.65, 12, 1, true);
    exhaustGeo.translate(0, 0.825, 0);
    exhaustGeo.rotateX(Math.PI / 2);
    const exhaustCoreGeo = new THREE.ConeGeometry(0.075, 1.05, 10, 1, true);
    exhaustCoreGeo.translate(0, 0.525, 0);
    exhaustCoreGeo.rotateX(Math.PI / 2);
    const exhausts = [];
    const engineCaps = [];
    for (const side of [-1, 1]) {
      const engine = new THREE.Mesh(engineGeo, shipMats.dark);
      engine.rotation.x = Math.PI / 2;
      engine.position.set(side * 0.5, -0.02, 0.95);
      ship.add(engine);

      const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.035, 8, 24), shipMats.hull);
      capRing.position.set(side * 0.5, -0.02, 1.38);
      ship.add(capRing);

      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.185, 20), shipMats.engineGlow);
      glow.position.set(side * 0.5, -0.02, 1.392);
      ship.add(glow);
      engineCaps.push(glow);

      const exhaust = new THREE.Mesh(exhaustGeo, shipMats.exhaust);
      exhaust.position.set(side * 0.5, -0.02, 1.39);
      ship.add(exhaust);
      exhausts.push(exhaust);

      const core = new THREE.Mesh(exhaustCoreGeo, shipMats.exhaustCore);
      core.position.set(side * 0.5, -0.02, 1.39);
      ship.add(core);
    }

    const shieldBubble = new THREE.Mesh(new THREE.SphereGeometry(1.25, 14, 8), shipMats.shield);
    shieldBubble.scale.set(1.02, 0.68, 1.28);
    shieldBubble.position.set(0, 0.12, 0.2);
    shieldBubble.visible = false;
    ship.add(shieldBubble);

    const engineLight = new THREE.PointLight(0x69e7ff, 6, 8, 2);
    engineLight.position.set(0, 0.1, 1.9);
    ship.add(engineLight);

    ship.userData.exhausts = exhausts;
    ship.userData.engineCaps = engineCaps;
    ship.userData.shieldBubble = shieldBubble;
    ship.userData.engineLight = engineLight;
  }
  ship.scale.setScalar(0.9);
  ship.position.set(0, SHIP_BASE_Y, PLAYER_Z);
  scene.add(ship);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.35, 28),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.025, PLAYER_Z);
  shadow.renderOrder = 2;
  scene.add(shadow);

  function updateShipVisual(s) {
    const dt = s.dt || 0;
    const hover = Math.sin(s.time * 2.4) * 0.065 * (1 - Math.min(1, s.jumpY / 1.2));
    ship.position.set(s.x, SHIP_BASE_Y + s.jumpY + hover, PLAYER_Z);
    const k = 1 - Math.exp(-10 * Math.max(dt, 0.001));
    const targetBank = clamp(-s.vx * 0.028, -0.42, 0.42);
    const targetYaw = clamp(-s.vx * 0.02, -0.24, 0.24);
    const targetPitch = clamp(s.vy * 0.024, -0.25, 0.25);
    ship.rotation.z += (targetBank - ship.rotation.z) * k;
    ship.rotation.y += (targetYaw - ship.rotation.y) * k;
    ship.rotation.x += (targetPitch - ship.rotation.x) * k;
    if (s.state === 'ready') {
      ship.rotation.z += Math.sin(s.time * 0.85) * 0.012;
      ship.rotation.y += Math.sin(s.time * 0.55) * 0.02;
    }

    const flick = Math.sin(s.time * 37) * 0.06 + Math.sin(s.time * 23) * 0.035;
    const speedNorm = clamp((s.speed - 10) / 30, 0, 1);
    const stretch = 0.62 + speedNorm * 0.78 + flick;
    const exhausts = ship.userData.exhausts;
    for (const exhaust of exhausts) exhaust.scale.y = stretch;
    shipMats.exhaust.opacity = 0.36 + speedNorm * 0.15 + flick * 0.22;
    shipMats.engineGlow.color.copy(bright(0x69e7ff, 1.45 + speedNorm * 0.35));
    ship.userData.engineLight.intensity = 5.5 + speedNorm * 3.5;

    const bubble = ship.userData.shieldBubble;
    const showShield = s.invuln > 0 && s.state !== 'over';
    bubble.visible = showShield;
    if (showShield) {
      bubble.rotation.y += dt * 2.3;
      const pulse = 1 + Math.sin(s.time * 24) * 0.035;
      bubble.scale.set(1.02 * pulse, 0.68 * pulse, 1.28 * pulse);
      shipMats.shield.opacity = 0.13 + 0.07 * Math.sin(s.time * 24);
    }

    const jumpFactor = clamp(s.jumpY / 2.2, 0, 1);
    shadow.position.x = s.x;
    shadow.position.z = PLAYER_Z;
    shadow.scale.setScalar(1 - jumpFactor * 0.35);
    shadow.material.opacity = 0.34 * (1 - jumpFactor * 0.45);
  }

  function setShipVisible(visible) {
    ship.visible = visible;
    shadow.visible = visible;
    if (!visible) ship.userData.shieldBubble.visible = false;
  }

  function resetShip() {
    setShipVisible(true);
    ship.position.set(0, SHIP_BASE_Y, PLAYER_Z);
    ship.rotation.set(0, 0, 0);
    ship.userData.shieldBubble.visible = false;
    shadow.position.set(0, 0.025, PLAYER_Z);
    shadow.scale.setScalar(1);
    shadow.material.opacity = 0.34;
    ship.userData.exhausts.forEach((exhaust) => {
      exhaust.scale.y = 0.7;
    });
  }

  /* ---------------------------------------------------------------------- */
  /* particles                                                               */
  /* ---------------------------------------------------------------------- */
  const MAX_PARTICLES = 440;
  const pPositions = new Float32Array(MAX_PARTICLES * 3);
  const pColors = new Float32Array(MAX_PARTICLES * 3);
  const pSizes = new Float32Array(MAX_PARTICLES);
  const pAlphas = new Float32Array(MAX_PARTICLES);
  for (let i = 0; i < MAX_PARTICLES; i++) pPositions[i * 3 + 1] = -999;

  const particleGeometry = new THREE.BufferGeometry();
  particleGeometry.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
  particleGeometry.setAttribute('aColor', new THREE.BufferAttribute(pColors, 3));
  particleGeometry.setAttribute('aSize', new THREE.BufferAttribute(pSizes, 1));
  particleGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(pAlphas, 1));
  const particleMaterial = new THREE.ShaderMaterial({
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
        gl_PointSize = min(26.0, aSize * (260.0 / max(1.0, -mv.z)));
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
  const particlePoints = new THREE.Points(particleGeometry, particleMaterial);
  particlePoints.frustumCulled = false;
  particlePoints.renderOrder = 20;
  scene.add(particlePoints);

  const particles = Array.from({ length: MAX_PARTICLES }, () => ({
    life: 0,
    maxLife: 1,
    vx: 0,
    vy: 0,
    vz: 0,
    gravity: 0,
    drag: 1,
    baseAlpha: 1,
  }));
  let particleCursor = 0;
  let thrusterAccumulator = 0;

  function emitParticle(x, y, z, vx, vy, vz, color, size, life, gravity = 0, drag = 1.2, alpha = 1) {
    const i = particleCursor;
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;
    const p = particles[i];
    p.life = life;
    p.maxLife = life;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.gravity = gravity;
    p.drag = drag;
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
    const baseColor = new THREE.Color(colorHex);
    const { speed = 6, life = 0.55, size = 0.6, gravity = 2, up = 1.5, alpha = 1, drag = 1.4 } = opts;
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * TAU;
      const u = rand(-1, 1);
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      const dx = Math.cos(theta) * r;
      const dy = u;
      const dz = Math.sin(theta) * r;
      const sp = speed * rand(0.35, 1);
      const color = baseColor.clone().offsetHSL(rand(-0.025, 0.025), 0, rand(-0.05, 0.12));
      emitParticle(
        position.x + dx * 0.3,
        position.y + dy * 0.3,
        position.z + dz * 0.3,
        dx * sp + rand(-0.6, 0.6),
        Math.abs(dy) * sp * 0.75 + up + rand(-0.5, 0.5),
        dz * sp * rand(0.45, 1) + rand(-0.4, 0.4),
        color,
        size * rand(0.55, 1.3),
        life * rand(0.6, 1.15),
        gravity,
        drag,
        alpha
      );
    }
  }

  function emitThruster(dt, speed, intensity = 1) {
    thrusterAccumulator += dt * (10 + speed * 0.8) * intensity;
    let guard = 0;
    while (thrusterAccumulator >= 1 && guard < 10) {
      thrusterAccumulator -= 1;
      guard++;
      const side = Math.random() < 0.5 ? -1 : 1;
      const color = new THREE.Color(Math.random() < 0.74 ? 0x69e7ff : 0xd7ff45);
      emitParticle(
        ship.position.x + side * 0.46 + rand(-0.07, 0.07),
        ship.position.y - 0.02 + rand(-0.06, 0.06),
        PLAYER_Z + 1.42,
        rand(-0.45, 0.45),
        rand(-0.25, 0.35),
        0.8 + speed * 0.035 + rand(0.2, 0.8),
        color,
        rand(0.3, 0.52),
        rand(0.2, 0.34),
        0,
        0.9,
        0.72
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
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy = (p.vy - p.gravity * dt) * damp;
      p.vz *= damp;
      pPositions[i * 3] += p.vx * dt;
      pPositions[i * 3 + 1] += p.vy * dt;
      pPositions[i * 3 + 2] += p.vz * dt;
      const ratio = p.life / p.maxLife;
      pAlphas[i] = Math.pow(ratio, 1.1) * p.baseAlpha;
      any = true;
    }
    if (any) {
      particleGeometry.attributes.position.needsUpdate = true;
      particleGeometry.attributes.aColor.needsUpdate = true;
      particleGeometry.attributes.aSize.needsUpdate = true;
      particleGeometry.attributes.aAlpha.needsUpdate = true;
    }
  }

  function resetParticles() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      particles[i].life = 0;
      pAlphas[i] = 0;
      pPositions[i * 3 + 1] = -999;
    }
    particleGeometry.attributes.position.needsUpdate = true;
    particleGeometry.attributes.aAlpha.needsUpdate = true;
    thrusterAccumulator = 0;
  }

  /* ---------------------------------------------------------------------- */
  /* camera                                                                  */
  /* ---------------------------------------------------------------------- */
  let baseCam = { x: 0, y: 5.5, z: 18.2, fov: 58, lookY: 1.4, lookZ: -8.5 };
  let shake = 0;

  function computeBaseCam(aspect) {
    const narrow = clamp((1.05 - aspect) / 0.6, 0, 1);
    return {
      x: 0,
      y: lerp(5.5, 6.6, narrow),
      z: lerp(18.2, 21.5, narrow),
      fov: lerp(58, 64, narrow),
      lookY: lerp(1.4, 1.5, narrow),
      lookZ: lerp(-8.5, -8, narrow),
    };
  }

  function resize(width, height, dpr) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const ratio = Math.max(0.5, dpr || 1);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    camera.aspect = w / h;
    baseCam = computeBaseCam(camera.aspect);
    camera.fov = baseCam.fov;
    camera.updateProjectionMatrix();
    const narrowDevice = w < 760;
    bloom.strength = narrowDevice ? 0.22 : 0.28;
    bloom.radius = narrowDevice ? 0.24 : 0.28;
    bloom.threshold = 0.88;
  }

  function snapCamera(playerX = 0) {
    camera.position.set(baseCam.x + playerX * 0.22, baseCam.y, baseCam.z);
    camera.fov = baseCam.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(playerX * 0.16, baseCam.lookY, baseCam.lookZ);
  }

  function triggerShake(amount = 1) {
    shake = Math.max(shake, amount);
  }

  function updateCamera(dt, playerX, speed, state) {
    const sp = clamp((speed - 15) / 22, 0, 1);
    const targetFov = baseCam.fov + sp * 5 + (state === 'playing' ? 0.8 : 0);
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-3.5 * dt));
    camera.updateProjectionMatrix();
    const k = 1 - Math.exp(-4.5 * dt);
    camera.position.x += (baseCam.x + playerX * 0.22 - camera.position.x) * k;
    camera.position.y += (baseCam.y - camera.position.y) * k;
    camera.position.z += (baseCam.z - camera.position.z) * k;
    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake * 0.62;
      camera.position.y += (Math.random() - 0.5) * shake * 0.44;
      shake *= Math.exp(-7.5 * dt);
    } else {
      shake = 0;
    }
    camera.lookAt(playerX * 0.16, baseCam.lookY, baseCam.lookZ);
  }

  /* ---------------------------------------------------------------------- */
  /* backdrop update + render                                                */
  /* ---------------------------------------------------------------------- */
  function updateBackdrop(dt, speed, time) {
    trackUniforms.uTime.value = time;
    const dz = speed * dt;

    for (const layer of starLayers) {
      const move = dz * layer.speedFactor;
      for (let i = 0; i < layer.count; i++) {
        let z = layer.positions[i * 3 + 2] + move;
        if (z > layer.zMax + 2) z -= layer.span;
        layer.positions[i * 3 + 2] = z;
      }
      layer.attribute.needsUpdate = true;
    }

    const lineSpeed = Math.max(speed, 6);
    const lineLength = 0.65 + lineSpeed * 0.07;
    for (let i = 0; i < LINE_COUNT; i++) {
      const seed = lineSeeds[i];
      seed.z += dz * 1.15;
      if (seed.z > 24) seed.z -= 116;
      const o = i * 6;
      linePositions[o] = seed.x;
      linePositions[o + 1] = seed.y;
      linePositions[o + 2] = seed.z;
      linePositions[o + 3] = seed.x;
      linePositions[o + 4] = seed.y;
      linePositions[o + 5] = seed.z - seed.len * lineLength;
    }
    lineGeometry.attributes.position.needsUpdate = true;

    for (const rib of ribs) {
      rib.z += dz;
      if (rib.z > 26) rib.z -= RIB_SPAN;
      rib.group.position.z = rib.z;
    }
    const pylonWrapZ = baseCam.z - 5.5;
    for (const pylon of pylons) {
      pylon.z += dz;
      if (pylon.z > pylonWrapZ) pylon.z -= PYLON_SPAN;
      pylon.group.position.z = pylon.z;
    }

    planetGroup.rotation.y += dt * 0.025;
    moon.rotation.y -= dt * 0.04;
    nebula.material.opacity = 0.62 + Math.sin(time * 0.18) * 0.04;
  }

  function setTrackDistance(distance, time) {
    trackUniforms.uDistance.value = distance;
    if (time !== undefined) trackUniforms.uTime.value = time;
  }

  function reset() {
    clearEntities();
    resetParticles();
    resetShip();
    shake = 0;
    trackUniforms.uDistance.value = 0;
  }

  function render() {
    composer.render();
  }

  /* initial state */
  resetShip();

  return {
    renderer,
    scene,
    camera,
    composer,
    bloom,
    entities,
    addEntity,
    removeEntity,
    clearEntities,
    moveEntities,
    updateShipVisual,
    setShipVisible,
    resetShip,
    burst,
    emitThruster,
    updateParticles,
    resize,
    snapCamera,
    triggerShake,
    updateCamera,
    updateBackdrop,
    setTrackDistance,
    reset,
    render,
    get shipGroup() {
      return ship;
    },
  };
}
