import * as THREE from 'three';
import {
  ARC_CZ,
  BUMPER_DEFS,
  FLIPPER_ACTIVE,
  FLIPPER_LEFT_X,
  FLIPPER_PIVOT_Z,
  FLIPPER_REST,
  FLIPPER_RIGHT_X,
  INNER_R,
  KICK_PAD,
  LANE_LETTERS,
  LANE_Z,
  OUTER_X,
  PLAYFIELD_TEXTURE,
  SLING_DEFS,
  SPINNER_X,
  SPINNER_Z,
  TARGET_CENTERS,
  TARGET_Z,
} from './layout.js';

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function canvasTexture(canvas, { srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function drawSpacedText(ctx, text, x, y, spacing, opts = {}) {
  const {
    size = 20,
    weight = 600,
    family = 'Orbitron',
    color = '#ffffff',
    align = 'center',
    baseline = 'middle',
    rotation = 0,
    glow = 0,
    glowColor = null,
  } = opts;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.font = `${weight} ${size}px "${family}", "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.fillStyle = color;
  ctx.textBaseline = baseline;
  ctx.textAlign = 'left';
  if (glow > 0) {
    ctx.shadowColor = glowColor || color;
    ctx.shadowBlur = glow;
  }
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  let cursor = align === 'center' ? -total / 2 : align === 'right' ? -total : 0;
  chars.forEach((ch, i) => {
    ctx.fillText(ch, cursor, 0);
    cursor += widths[i] + spacing;
  });
  ctx.restore();
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function hexToRgba(hex, alpha) {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function makeGlowTexture() {
  const canvas = makeCanvas(128, 128);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.88)');
  g.addColorStop(0.46, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return canvasTexture(canvas);
}

export function makeSkyTexture() {
  const W = 1024;
  const H = 512;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, '#02030b');
  base.addColorStop(0.36, '#060a22');
  base.addColorStop(0.66, '#0c0928');
  base.addColorStop(1, '#040511');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const blob = (x, y, r, color) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(0.5, color.replace(/[\d.]+\)$/, '0.12)'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  blob(180, 205, 230, 'rgba(47, 123, 255, 0.34)');
  blob(795, 190, 250, 'rgba(255, 55, 203, 0.26)');
  blob(520, 330, 300, 'rgba(115, 74, 255, 0.25)');
  blob(900, 420, 190, 'rgba(44, 202, 255, 0.16)');
  ctx.restore();

  let seed = 1337;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 360; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 0.35 + rnd() * 1.25;
    const a = 0.18 + rnd() * 0.62;
    const tint = rnd();
    ctx.fillStyle = tint > 0.75
      ? `rgba(255, 178, 236, ${a})`
      : tint > 0.45
        ? `rgba(157, 224, 255, ${a})`
        : `rgba(235, 240, 255, ${a})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvasTexture(canvas);
}

export function makePlayfieldTexture() {
  const W = 1024;
  const H = 2048;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const { xMin, zMin, scale: S } = PLAYFIELD_TEXTURE;
  const px = (x) => (x - xMin) * S;
  const py = (z) => (z - zMin) * S;

  // ------- base surface -------
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#07102e');
  bg.addColorStop(0.26, '#0b163c');
  bg.addColorStop(0.54, '#10133e');
  bg.addColorStop(0.8, '#1a0e42');
  bg.addColorStop(1, '#080c24');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const blob = (x, z, r, color) => {
    const X = px(x);
    const Y = py(z);
    const R = r * S;
    const g = ctx.createRadialGradient(X, Y, 0, X, Y, R);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(X - R, Y - R, R * 2, R * 2);
  };
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  blob(0, -5.0, 5.1, 'rgba(47, 93, 255, 0.3)');
  blob(-0.5, 1.0, 5.8, 'rgba(111, 57, 255, 0.23)');
  blob(-0.5, 6.0, 4.4, 'rgba(255, 47, 179, 0.13)');
  blob(4.1, 5.6, 2.2, 'rgba(255, 190, 70, 0.11)');
  blob(-4.25, 8.6, 1.4, 'rgba(65, 244, 190, 0.13)');
  ctx.restore();

  // ------- fine technical grid -------
  for (let x = -4.5; x <= 4.51; x += 0.5) {
    const major = Math.abs(x - Math.round(x)) < 0.01;
    ctx.strokeStyle = major ? 'rgba(112, 158, 255, 0.075)' : 'rgba(112, 158, 255, 0.035)';
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(px(x), py(-9.4));
    ctx.lineTo(px(x), py(10.45));
    ctx.stroke();
  }
  for (let z = -9.0; z <= 10.51; z += 0.5) {
    const major = Math.abs(z - Math.round(z)) < 0.01;
    ctx.strokeStyle = major ? 'rgba(112, 158, 255, 0.075)' : 'rgba(112, 158, 255, 0.035)';
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(px(-4.68), py(z));
    ctx.lineTo(px(3.55), py(z));
    ctx.stroke();
  }

  // ------- distant dust specks -------
  let seed = 2088;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 210; i++) {
    const x = -4.55 + rnd() * 9.1;
    const z = -9.3 + rnd() * 19.6;
    ctx.fillStyle = `rgba(178, 224, 255, ${0.07 + rnd() * 0.3})`;
    ctx.beginPath();
    ctx.arc(px(x), py(z), 0.45 + rnd() * 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  // ------- drawing helpers -------
  const beginPath = (pts, close = false) => {
    ctx.beginPath();
    pts.forEach(([x, z], i) => {
      if (i === 0) ctx.moveTo(px(x), py(z));
      else ctx.lineTo(px(x), py(z));
    });
    if (close) ctx.closePath();
  };
  const stroke = (color, width, blur = 0, dash = null) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (blur > 0) {
      ctx.shadowColor = color;
      ctx.shadowBlur = blur;
    }
    if (dash) ctx.setLineDash(dash);
    ctx.stroke();
    ctx.restore();
  };
  const line = (x1, z1, x2, z2, color, width, blur = 0, dash = null) => {
    beginPath([[x1, z1], [x2, z2]]);
    stroke(color, width, blur, dash);
  };
  const orbitPath = (r, a0 = 0, a1 = Math.PI) => {
    ctx.beginPath();
    const steps = 72;
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      const x = r * Math.cos(a);
      const z = ARC_CZ - r * Math.sin(a);
      if (i === 0) ctx.moveTo(px(x), py(z));
      else ctx.lineTo(px(x), py(z));
    }
  };
  const orbitStroke = (r, color, width, blur = 0, dash = null, a0 = 0, a1 = Math.PI) => {
    ctx.save();
    orbitPath(r, a0, a1);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    if (blur > 0) {
      ctx.shadowColor = color;
      ctx.shadowBlur = blur;
    }
    if (dash) ctx.setLineDash(dash);
    ctx.stroke();
    ctx.restore();
  };
  const ring = (cx, cz, r, color, width, blur = 0, dash = null) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (blur > 0) {
      ctx.shadowColor = color;
      ctx.shadowBlur = blur;
    }
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(px(cx), py(cz), r * S, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };
  const panel = (cx, cz, w, h, radius, fill, strokeColor, lineWidth = 2) => {
    ctx.save();
    roundedRectPath(ctx, px(cx - w / 2), py(cz - h / 2), w * S, h * S, radius * S);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
    ctx.restore();
  };
  const chevron = (x, z, angle, size, color, width = 3, blur = 5) => {
    ctx.save();
    ctx.translate(px(x), py(z));
    ctx.rotate(angle);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.beginPath();
    ctx.moveTo(-size * S, -size * S);
    ctx.lineTo(0, 0);
    ctx.lineTo(-size * S, size * S);
    ctx.stroke();
    ctx.restore();
  };
  const label = (text, x, z, size, color, opts = {}) => {
    drawSpacedText(ctx, text, px(x), py(z), opts.spacing ?? size * 0.16, {
      size,
      weight: opts.weight ?? 600,
      family: opts.family ?? 'Orbitron',
      color,
      rotation: opts.rotation ?? 0,
      glow: opts.glow ?? 0,
    });
  };

  // ------- top orbit channel -------
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = (Math.PI * i) / 64;
    const x = OUTER_X * Math.cos(a);
    const z = ARC_CZ - OUTER_X * Math.sin(a);
    if (i === 0) ctx.moveTo(px(x), py(z));
    else ctx.lineTo(px(x), py(z));
  }
  for (let i = 64; i >= 0; i--) {
    const a = (Math.PI * i) / 64;
    const x = 3.55 * Math.cos(a);
    const z = ARC_CZ - 3.55 * Math.sin(a);
    ctx.lineTo(px(x), py(z));
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(74, 123, 255, 0.075)';
  ctx.fill();
  ctx.restore();

  orbitStroke(4.125, 'rgba(104, 162, 255, 0.15)', 0.82 * S, 0);
  orbitStroke(4.125, 'rgba(136, 224, 255, 0.34)', 2.5, 0, [8, 12]);
  orbitStroke(OUTER_X, 'rgba(93, 237, 255, 0.72)', 5, 16);
  orbitStroke(3.55, 'rgba(160, 126, 255, 0.72)', 5, 16);
  orbitStroke(OUTER_X - 0.16, 'rgba(93, 237, 255, 0.16)', 2, 0, [4, 12]);

  for (let a = 0.12; a < Math.PI; a += Math.PI / 24) {
    const x1 = 3.73 * Math.cos(a);
    const z1 = ARC_CZ - 3.73 * Math.sin(a);
    const x2 = 4.54 * Math.cos(a);
    const z2 = ARC_CZ - 4.54 * Math.sin(a);
    line(x1, z1, x2, z2, 'rgba(151, 197, 255, 0.16)', 2);
  }
  [0.42, 1.02, 1.57, 2.12, 2.72].forEach((a) => {
    const x = 4.125 * Math.cos(a);
    const z = ARC_CZ - 4.125 * Math.sin(a);
    const tangent = Math.atan2(-Math.cos(a), -Math.sin(a));
    chevron(x, z, tangent, 0.15, 'rgba(156, 240, 255, 0.58)', 4, 8);
  });
  label('HYPER ORBIT  //  +1000', 0, -8.825, 21, 'rgba(178, 239, 255, 0.8)', {
    spacing: 3.8,
    weight: 700,
    glow: 9,
  });

  // ------- pop bumper zone -------
  BUMPER_DEFS.forEach((b) => {
    const col = hexToRgba(b.color, 0.38);
    const faint = hexToRgba(b.color, 0.18);
    ring(b.x, b.z, 0.82, col, 2.5, 7, [4, 8]);
    ring(b.x, b.z, 1.0, faint, 1.8);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + 0.12;
      line(
        b.x + Math.cos(a) * 0.86,
        b.z + Math.sin(a) * 0.86,
        b.x + Math.cos(a) * 0.98,
        b.z + Math.sin(a) * 0.98,
        hexToRgba(b.color, 0.45),
        2,
      );
    }
  });
  label('BUMPER CORE  //  +100', -0.5, -7.32, 18, 'rgba(168, 220, 255, 0.66)', {
    spacing: 2.8,
    glow: 4,
  });

  // ------- rollover lanes -------
  TARGET_CENTERS.forEach((cx) => {
    panel(cx, LANE_Z, 0.92, 1.04, 0.15, 'rgba(80, 135, 255, 0.075)', 'rgba(116, 224, 255, 0.25)', 2);
    line(cx - 0.36, LANE_Z - 0.42, cx - 0.36, LANE_Z - 0.32, 'rgba(152, 236, 255, 0.5)', 2.5);
    line(cx + 0.36, LANE_Z - 0.42, cx + 0.36, LANE_Z - 0.32, 'rgba(152, 236, 255, 0.5)', 2.5);
  });
  label('NEON LANES', -4.0, LANE_Z, 15, 'rgba(153, 211, 255, 0.48)', {
    spacing: 2.5,
    rotation: -Math.PI / 2,
  });
  label('150 × 4', 2.95, LANE_Z, 15, 'rgba(153, 211, 255, 0.42)', {
    spacing: 2.2,
    rotation: Math.PI / 2,
  });

  // ------- drop target bank -------
  line(-3.35, TARGET_Z + 0.22, 2.25, TARGET_Z + 0.22, 'rgba(255, 93, 219, 0.3)', 3, 8, [5, 7]);
  for (const cx of TARGET_CENTERS) {
    panel(cx, TARGET_Z + 0.06, 0.98, 0.27, 0.08, 'rgba(255, 69, 183, 0.07)', 'rgba(255, 119, 226, 0.22)', 2);
  }
  label('DROP TARGETS  //  +500', -0.55, -1.66, 17, 'rgba(255, 162, 236, 0.72)', {
    spacing: 2.6,
    glow: 5,
  });

  // ------- warp spinner pad -------
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  blob(SPINNER_X, SPINNER_Z, 1.9, 'rgba(73, 189, 255, 0.11)');
  ctx.restore();
  ring(SPINNER_X, SPINNER_Z, 1.32, 'rgba(110, 225, 255, 0.2)', 2, 6, [5, 10]);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    line(
      SPINNER_X + Math.cos(a) * 1.32,
      SPINNER_Z + Math.sin(a) * 1.32,
      SPINNER_X + Math.cos(a) * 1.41,
      SPINNER_Z + Math.sin(a) * 1.41,
      'rgba(116, 224, 255, 0.32)',
      2.5,
    );
  }
  label('WARP SPINNER  //  +200', SPINNER_X, 0.22, 16, 'rgba(143, 229, 255, 0.62)', {
    spacing: 2.4,
    glow: 4,
  });

  // ------- giant table wordmark -------
  ctx.save();
  ctx.font = '900 112px "Orbitron", "Avenir Next", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleGrad = ctx.createLinearGradient(0, py(3.85), 0, py(5.25));
  titleGrad.addColorStop(0, 'rgba(178, 247, 255, 0.64)');
  titleGrad.addColorStop(0.52, 'rgba(134, 183, 255, 0.46)');
  titleGrad.addColorStop(1, 'rgba(255, 108, 228, 0.45)');
  ctx.fillStyle = titleGrad;
  ctx.shadowColor = 'rgba(107, 175, 255, 0.66)';
  ctx.shadowBlur = 34;
  ctx.fillText('NEON', px(-0.55), py(4.55));
  ctx.restore();
  label('NEON PINBALL  //  ORBIT ARCADE 02', -0.55, 5.38, 15, 'rgba(173, 192, 245, 0.62)', {
    spacing: 3.6,
  });
  line(-2.35, 5.63, 1.25, 5.63, 'rgba(147, 179, 255, 0.24)', 2);

  // ------- slingshot pads and edge highlights -------
  SLING_DEFS.forEach((s) => {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    blob(s.cx, s.cz, 1.2, hexToRgba(s.color, 0.13));
    ctx.restore();
    beginPath(s.pts, true);
    stroke(hexToRgba(s.color, 0.55), 4, 12);
    for (let k = 0; k < 4; k++) {
      const t = k / 3;
      const ax = s.pts[0][0] + (s.pts[1][0] - s.pts[0][0]) * t;
      const az = s.pts[0][1] + (s.pts[1][1] - s.pts[0][1]) * t;
      ring(ax, az, 0.035, hexToRgba(s.color, 0.6), 2);
    }
  });

  // ------- inlane guides & outlane dividers -------
  line(-2.75, 5.55, -2.35, 6.5, 'rgba(126, 162, 255, 0.34)', 4, 8);
  line(1.65, 5.55, 1.25, 6.5, 'rgba(126, 162, 255, 0.34)', 4, 8);
  line(-3.72, 5.3, -3.62, 6.65, 'rgba(126, 162, 255, 0.32)', 4, 8);
  line(2.62, 5.3, 2.52, 6.65, 'rgba(126, 162, 255, 0.32)', 4, 8);

  // ------- flipper sweep arcs -------
  ctx.save();
  ctx.strokeStyle = 'rgba(117, 223, 255, 0.26)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.arc(px(FLIPPER_LEFT_X), py(FLIPPER_PIVOT_Z), 1.6 * S, FLIPPER_ACTIVE, FLIPPER_REST);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 111, 222, 0.25)';
  ctx.beginPath();
  ctx.arc(px(FLIPPER_RIGHT_X), py(FLIPPER_PIVOT_Z), 1.6 * S, Math.PI - FLIPPER_REST, Math.PI - FLIPPER_ACTIVE);
  ctx.stroke();
  ctx.restore();
  for (const [x, col] of [[FLIPPER_LEFT_X, 'rgba(117,223,255,.4)'], [FLIPPER_RIGHT_X, 'rgba(255,111,222,.4)']]) {
    for (let a = -0.6; a <= 0.41; a += 0.2) {
      const angle = x < 0 ? a : Math.PI - a;
      line(
        x + Math.cos(angle) * 1.55,
        FLIPPER_PIVOT_Z + Math.sin(angle) * 1.55,
        x + Math.cos(angle) * 1.65,
        FLIPPER_PIVOT_Z + Math.sin(angle) * 1.65,
        col,
        2,
      );
    }
  }

  // ------- left kickback outlane -------
  line(KICK_PAD.x, 6.35, KICK_PAD.x, 8.15, 'rgba(90, 243, 193, 0.35)', 3, 8, [4, 6]);
  chevron(KICK_PAD.x, 6.38, -Math.PI / 2, 0.14, 'rgba(112, 246, 204, 0.68)', 3, 6);
  chevron(KICK_PAD.x, 6.84, -Math.PI / 2, 0.14, 'rgba(112, 246, 204, 0.52)', 3, 6);
  ring(KICK_PAD.x, KICK_PAD.z, 0.43, 'rgba(86, 240, 190, 0.5)', 3, 9, [5, 5]);
  label('KICKBACK', KICK_PAD.x, 7.35, 13, 'rgba(129, 244, 212, 0.56)', {
    spacing: 1.8,
    rotation: -Math.PI / 2,
  });

  // ------- drain -------
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  blob(-0.55, 8.95, 2.0, 'rgba(255, 57, 121, 0.2)');
  ctx.restore();
  [[7.95, 0.5], [8.38, 0.38], [8.81, 0.28]].forEach(([z, a]) => {
    chevron(-0.55, z, Math.PI / 2, 0.21, `rgba(255, 104, 159, ${a})`, 5, 10);
  });
  label('DRAIN  //  KEEP THE BALL ALIVE', -0.55, 9.64, 15, 'rgba(255, 139, 188, 0.5)', {
    spacing: 2.2,
  });

  // ------- launch lane -------
  const laneGrad = ctx.createLinearGradient(px(INNER_R), 0, px(OUTER_X), 0);
  laneGrad.addColorStop(0, 'rgba(255, 214, 104, 0.03)');
  laneGrad.addColorStop(0.5, 'rgba(255, 214, 104, 0.1)');
  laneGrad.addColorStop(1, 'rgba(255, 214, 104, 0.03)');
  ctx.fillStyle = laneGrad;
  ctx.fillRect(px(INNER_R), py(ARC_CZ), (OUTER_X - INNER_R) * S, (9.85 - ARC_CZ) * S);
  line(INNER_R + 0.15, -4.5, INNER_R + 0.15, 9.68, 'rgba(255, 224, 124, 0.27)', 2, 4, [5, 8]);
  line(OUTER_X - 0.15, -4.5, OUTER_X - 0.15, 9.68, 'rgba(255, 224, 124, 0.19)', 2, 4, [5, 8]);
  [8.58, 7.9, 7.22, 6.54, 5.86, 5.18].forEach((z) => {
    chevron((INNER_R + OUTER_X) / 2, z, -Math.PI / 2, 0.15, 'rgba(255, 227, 134, 0.46)', 4, 8);
  });
  label('LAUNCH  //  HOLD · RELEASE', (INNER_R + OUTER_X) / 2, 2.25, 14, 'rgba(255, 224, 140, 0.6)', {
    spacing: 2.2,
    rotation: -Math.PI / 2,
  });

  // ------- corner annotations -------
  label('SECTOR 07', -4.33, -3.0, 11, 'rgba(139, 171, 238, 0.36)', {
    spacing: 1.6,
    rotation: -Math.PI / 2,
  });
  label('GRAV 6.8', 2.95, 2.95, 11, 'rgba(139, 171, 238, 0.36)', {
    spacing: 1.6,
    rotation: Math.PI / 2,
  });
  label('ORBIT ARCADE // ONLINE', 0.7, 6.78, 11, 'rgba(139, 171, 238, 0.32)', { spacing: 1.8 });
  line(-4.48, 9.95, -4.15, 9.95, 'rgba(126, 167, 255, 0.35)', 2);
  line(-4.48, 9.95, -4.48, 9.62, 'rgba(126, 167, 255, 0.35)', 2);
  line(2.9, 9.95, 3.23, 9.95, 'rgba(126, 167, 255, 0.35)', 2);
  line(3.23, 9.95, 3.23, 9.62, 'rgba(126, 167, 255, 0.35)', 2);

  // ------- soft table-edge vignette -------
  const edge = ctx.createRadialGradient(W / 2, H / 2, H * 0.34, W / 2, H / 2, H * 0.72);
  edge.addColorStop(0, 'rgba(1, 2, 10, 0)');
  edge.addColorStop(1, 'rgba(1, 2, 10, 0.42)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);

  return canvasTexture(canvas);
}

export function makeLaneTexture(letter) {
  const canvas = makeCanvas(256, 384);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 384);

  ctx.save();
  roundedRectPath(ctx, 12, 12, 232, 360, 30);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 4;
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  roundedRectPath(ctx, 24, 24, 208, 336, 22);
  ctx.strokeStyle = 'rgba(255,255,255,0.26)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  drawSpacedText(ctx, letter, 128, 126, 0, {
    size: 152,
    weight: 900,
    color: '#ffffff',
    glow: 22,
  });
  drawSpacedText(ctx, 'NEON', 128, 232, 7, {
    size: 22,
    weight: 700,
    color: 'rgba(255,255,255,0.76)',
    glow: 6,
  });

  for (const y of [282, 328]) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.moveTo(92, y - 15);
    ctx.lineTo(128, y + 13);
    ctx.lineTo(164, y - 15);
    ctx.stroke();
    ctx.restore();
  }
  return canvasTexture(canvas);
}

export function makeSlingDecalTexture() {
  const canvas = makeCanvas(256, 256);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 16;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 55 : 25;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 128 + Math.cos(a) * r;
    const y = 82 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  drawSpacedText(ctx, '80', 128, 180, 2, {
    size: 76,
    weight: 900,
    color: '#ffffff',
    glow: 14,
  });
  drawSpacedText(ctx, 'PULSE', 128, 232, 5, {
    size: 17,
    weight: 700,
    color: 'rgba(255,255,255,0.8)',
    glow: 4,
  });
  return canvasTexture(canvas);
}

export function makeSpinnerTexture() {
  const canvas = makeCanvas(512, 512);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  const cx = 256;
  const cy = 256;

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 14;

  [242, 222, 154, 62].forEach((r, i) => {
    ctx.lineWidth = i === 0 ? 7 : i === 1 ? 3 : 5;
    ctx.setLineDash(i === 1 ? [8, 12] : []);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  });
  ctx.setLineDash([]);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r1 = i % 3 === 0 ? 206 : 222;
    ctx.lineWidth = i % 3 === 0 ? 5 : 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * 240, cy + Math.sin(a) * 240);
    ctx.stroke();
  }
  // four curved arrows around the core
  for (let k = 0; k < 4; k++) {
    const a0 = k * (Math.PI / 2) + 0.18;
    const a1 = a0 + 0.72;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, 186, a0, a1);
    ctx.stroke();
    const ex = cx + Math.cos(a1) * 186;
    const ey = cy + Math.sin(a1) * 186;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(a1 + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(-17, -13);
    ctx.lineTo(2, 0);
    ctx.lineTo(-17, 13);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  drawSpacedText(ctx, 'WARP CORE', 256, 37, 6, {
    size: 24,
    weight: 700,
    color: 'rgba(255,255,255,0.92)',
    glow: 10,
  });
  drawSpacedText(ctx, 'SPIN +200', 256, 476, 5, {
    size: 24,
    weight: 700,
    color: 'rgba(255,255,255,0.88)',
    glow: 10,
  });
  return canvasTexture(canvas);
}

export function makeTargetTexture(index) {
  const canvas = makeCanvas(256, 160);
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 256, 160);
  bg.addColorStop(0, '#ff4fbd');
  bg.addColorStop(0.5, '#c44df2');
  bg.addColorStop(1, '#6859ff');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 160);

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 2;
  for (let i = -160; i < 420; i += 30) {
    ctx.beginPath();
    ctx.moveTo(i, 160);
    ctx.lineTo(i + 160, 0);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(6, 8, 30, 0.28)';
  ctx.fillRect(0, 0, 256, 160);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 7;
  ctx.strokeRect(6, 6, 244, 148);

  drawSpacedText(ctx, 'NEON TARGET', 18, 34, 2.4, {
    size: 17,
    weight: 700,
    align: 'left',
    color: '#ffffff',
    glow: 4,
  });
  drawSpacedText(ctx, `0${index + 1}`, 236, 106, 0, {
    size: 84,
    weight: 900,
    align: 'right',
    color: '#ffffff',
    glow: 12,
  });
  drawSpacedText(ctx, '500', 22, 128, 2.4, {
    size: 24,
    weight: 700,
    align: 'left',
    color: 'rgba(255,255,255,0.9)',
  });
  return canvasTexture(canvas);
}
