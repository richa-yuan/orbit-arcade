/**
 * Hand-built 16×16 pixel sprites for the four "under construction" cabinets.
 * Kept as character grids so every pixel is easy to edit by hand.
 */

export const PIXEL_GAMES = {
  pinball: {
    number: '02',
    title: '霓虹弹球',
    en: 'NEON PINBALL',
    genre: 'ARCADE · 弹球',
    desc: '把银球留在霓虹台面上，把麻烦全部弹回去。这台弹珠台会交给真实的 3D 物理来接管，像素占位符先替它看住机位。',
    accent: '#ff5aa8',
    accentSoft: '#ffb3d6',
    panel: '#1d0b21',
    palette: {
      k: '#2a0b24',
      p: '#ff4fa3',
      P: '#ff9ed0',
      d: '#b92d77',
      y: '#ffe15c',
      Y: '#fff3ae',
      w: '#fff8ea',
      c: '#69e7ff',
    },
    grid: [
      '................',
      '.kkkkkkkkkkkkkk.',
      '.kppppppppppppk.',
      '.kpPPpppwwpPPpk.',
      '.kpPPppwwwpPPpk.',
      '.kppppppwwppppk.',
      '.kppppppppppppk.',
      '.kpPPppppppPPpk.',
      '.kpyyppppppyypk.',
      '.kppyYppppYyppk.',
      '.kpppyYppYypppk.',
      '.kppppyYYyppppk.',
      '.kppppppppppppk.',
      '.kkkkkkkkkkkkkk.',
      '................',
      '................',
    ],
  },
  stack: {
    number: '03',
    title: '叠叠高塔',
    en: 'SKY STACK',
    genre: 'PUZZLE · 益智',
    desc: '看准节奏，把摇晃的方块一层层码到云上。重力、摆动和一点点贪心，会成为这座塔最好的建筑师。',
    accent: '#ffb23e',
    accentSoft: '#ffd596',
    panel: '#1e1509',
    palette: {
      k: '#241607',
      g: '#d7ff45',
      G: '#f2ffb5',
      o: '#ffb23e',
      O: '#ffd47a',
      y: '#ffe15c',
      w: '#fff5de',
      c: '#ff6b4a',
      C: '#ff9a7f',
    },
    grid: [
      '.......gg.......',
      '......gGGg......',
      '.......gg.......',
      '......gggg......',
      '.....kkkkkk.....',
      '.....kGwwGk.....',
      '....kkkkkkkk....',
      '....kOOOOOOk....',
      '...kkkkkkkkkk...',
      '...kyyyyyyyyk...',
      '..kkkkkkkkkkkk..',
      '..kccCCCCCCcck..',
      '.kkkkkkkkkkkkkk.',
      '.kwwwwwwwwwwwwk.',
      '.kkkkkkkkkkkkkk.',
      '................',
    ],
  },
  gate: {
    number: '04',
    title: '超维穿门',
    en: 'HYPER GATE',
    genre: 'REFLEX · 反应',
    desc: '在星门合拢之前穿过去，手慢一点就留在另一边。会越来越窄、越来越快，直到你的手指比脑子先动。',
    accent: '#5ce1ff',
    accentSoft: '#a6f0ff',
    panel: '#071a25',
    palette: {
      k: '#061a25',
      c: '#2bb8d8',
      C: '#8eeaff',
      v: '#6d5bd6',
      V: '#b4a4ff',
      w: '#f4fbff',
      l: '#d7ff45',
    },
    grid: [
      '..C..........C..',
      '....kkkkkkkk....',
      '..kkcccccccckk..',
      '.kcCccccccccCck.',
      '.kccVVVVVVVVcck.',
      '.kcVwwwwwwwwVck.',
      '.kcVwvvvvvvwVck.',
      '.kcVwvkkkkvwVck.',
      '.kcVwvkllkvwVck.',
      '.kcVwvkllkvwVck.',
      '.kcVwvkkkkvwVck.',
      '.kcVwvvvvvvwVck.',
      '.kcVwwwwwwwwVck.',
      '.kccVVVVVVVVcck.',
      '..kkcccccccckk..',
      '....kkkkkkkk....',
    ],
  },
  lander: {
    number: '05',
    title: '月面着陆',
    en: 'LUNA LANDER',
    genre: 'PHYSICS · 操控',
    desc: '管好燃料和姿态，在月面上找一个不硌脚的落点。轻轻落下，别让一次漂亮的飞行毁在最后三厘米。',
    accent: '#a991ff',
    accentSoft: '#d3c6ff',
    panel: '#0e0d27',
    palette: {
      k: '#171126',
      w: '#e7e4f5',
      G: '#9b98b8',
      g: '#6e6a8c',
      c: '#5ce1ff',
      C: '#c3f7ff',
      y: '#ffe15c',
      p: '#d6c8ff',
    },
    grid: [
      '.......y........',
      '......p..p......',
      '.......pp.......',
      '.....kkkkkk.....',
      '....kwwwwwwk....',
      '...kwwCCCCwwk...',
      '...kwkCCCCkwk...',
      '...kwwkCCkwwk...',
      '..kkwwwwwwwwkk..',
      '..kwwwwwwwwwwk..',
      '..kwkkwwwwkkwk..',
      '.kkk..kkkk..kkk.',
      '.k....kcck....k.',
      '.kk..........kk.',
      'gggggggggggggggg',
      'gGggkkgggggkkGgg',
    ],
  },
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function assertGrid(name, grid) {
  if (grid.length !== 16 || grid.some((row) => row.length !== 16)) {
    throw new Error(`Pixel sprite "${name}" must be exactly 16×16 characters.`);
  }
}

/** Returns an SVG markup string for one 16×16 sprite. */
export function renderPixelSprite(name) {
  const game = PIXEL_GAMES[name];
  if (!game) throw new Error(`Unknown pixel sprite: ${name}`);
  assertGrid(name, game.grid);

  const rects = [];
  game.grid.forEach((row, y) => {
    [...row].forEach((char, x) => {
      if (char === '.') return;
      const color = game.palette[char];
      if (!color) return;
      rects.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${color}"/>`);
    });
  });

  return `<svg xmlns="${SVG_NS}" viewBox="0 0 16 16" shape-rendering="crispEdges" focusable="false" aria-hidden="true">${rects.join('')}</svg>`;
}

/** Injects each sprite into every `[data-sprite]` slot in the document. */
export function mountPixelSprites(root = document) {
  root.querySelectorAll('[data-sprite]').forEach((slot) => {
    const name = slot.getAttribute('data-sprite');
    if (!name || !PIXEL_GAMES[name]) return;
    slot.innerHTML = renderPixelSprite(name);
  });
}
