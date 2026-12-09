import * as THREE from 'three';

const textureCache = new Map();

function makeSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function hash2D(ix, iy, seed = 1337) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x, y, period = 0, seed = 1337) {
  const ix0 = Math.floor(x);
  const iy0 = Math.floor(y);
  const fx = smoothstep(x - ix0);
  const fy = smoothstep(y - iy0);

  const wrap = (v) => (period > 0 ? ((v % period) + period) % period : v);
  const x0 = wrap(ix0);
  const y0 = wrap(iy0);
  const x1 = wrap(ix0 + 1);
  const y1 = wrap(iy0 + 1);

  const n00 = hash2D(x0, y0, seed);
  const n10 = hash2D(x1, y0, seed);
  const n01 = hash2D(x0, y1, seed);
  const n11 = hash2D(x1, y1, seed);

  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function fbm2D(x, y, octaves = 5, period = 0, seed = 1337) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2D(x * freq, y * freq, period > 0 ? period * freq : 0, seed + i * 71);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function createCanvas(sizeX, sizeY = sizeX) {
  const canvas = document.createElement('canvas');
  canvas.width = sizeX;
  canvas.height = sizeY;
  return canvas;
}

function toTexture(canvas, { srgb = false, repeat = true, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Procedural PBR marble/obsidian tile textures.
 * @param {'white'|'black'} variant
 */
export function createMarbleTextureSet(variant = 'white') {
  const key = `marble_${variant}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 384;
  const albedoCanvas = createCanvas(size);
  const bumpCanvas = createCanvas(size);
  const roughCanvas = createCanvas(size);

  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const isWhite = variant === 'white';
  const seed = isWhite ? 4109 : 8821;
  const rng = makeSeededRng(seed);

  for (let y = 0; y < size; y++) {
    const ny = (y / size) * 4;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 4;
      const idx = (y * size + x) * 4;

      const warpX = fbm2D(nx + 1.3, ny + 2.7, 4, 4, seed + 11) * 1.85;
      const warpY = fbm2D(nx + 5.1, ny + 0.9, 4, 4, seed + 29) * 1.85;
      const baseTurbulence = fbm2D(nx + warpX, ny + warpY, 5, 4, seed + 53);
      const fineGrain = fbm2D(nx * 4, ny * 4, 3, 16, seed + 97);

      const veinWave = Math.abs(Math.sin((nx * 1.35 + ny * 0.95 + warpX * 1.65) * Math.PI));
      const primaryVein = Math.pow(1 - Math.min(1, veinWave), 6.5);
      const secondaryWave = Math.abs(Math.sin((nx * 2.2 - ny * 1.7 + warpY * 1.9) * Math.PI));
      const secondaryVein = Math.pow(1 - Math.min(1, secondaryWave), 10.0);

      let r, g, b, bump, rough;

      if (isWhite) {
        // Warm sunlit honed alabaster marble
        const base = 224 + (baseTurbulence - 0.5) * 22 + (fineGrain - 0.5) * 9;
        r = base + 6;
        g = base + 1;
        b = base - 10;

        // Slate-taupe primary mineral veins
        r -= primaryVein * 68;
        g -= primaryVein * 66;
        b -= primaryVein * 58;

        // Faint antique-gold hairline veins
        r += secondaryVein * 18;
        g -= secondaryVein * 10;
        b -= secondaryVein * 45;

        bump = 135 + (fineGrain - 0.5) * 26 - primaryVein * 32 - secondaryVein * 22;
        // Honed satin marble: 162..202 (0.64..0.79 physical roughness)
        rough = 162 + baseTurbulence * 26 + primaryVein * 14;
      } else {
        // Distinct cool midnight-slate honed marble so dark pieces read cleanly over dark squares
        const base = 52 + (baseTurbulence - 0.5) * 16 + (fineGrain - 0.5) * 8;
        r = base - 4;
        g = base + 2;
        b = base + 16;

        // Crisp pale-silver fracture veins
        r += primaryVein * 34;
        g += primaryVein * 38;
        b += primaryVein * 48;

        // Faint gold/amber mineral trace
        r += secondaryVein * 36;
        g += secondaryVein * 26;
        b += secondaryVein * 14;

        bump = 132 + (fineGrain - 0.5) * 22 - primaryVein * 28;
        // Honed dark slate: 146..186 (0.57..0.73 physical roughness)
        rough = 146 + baseTurbulence * 24 + primaryVein * 16;
      }

      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const bVal = clampByte(bump);
      bImg.data[idx] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      const rVal = clampByte(rough);
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle surface scratches, scuffs & wear
  const scratchCount = isWhite ? 46 : 75;
  for (let i = 0; i < scratchCount; i++) {
    const x1 = rng() * size;
    const y1 = rng() * size;
    const angle = rng() * Math.PI * 2;
    const len = 14 + rng() * 68;
    const x2 = x1 + Math.cos(angle) * len;
    const y2 = y1 + Math.sin(angle) * len;
    const alpha = 0.04 + rng() * 0.08;

    aCtx.strokeStyle = isWhite
      ? `rgba(110, 102, 92, ${alpha})`
      : `rgba(145, 160, 188, ${alpha * 1.15})`;
    aCtx.lineWidth = 0.6 + rng() * 1.0;
    aCtx.beginPath();
    aCtx.moveTo(x1, y1);
    aCtx.lineTo(x2, y2);
    aCtx.stroke();

    bCtx.strokeStyle = `rgba(60, 60, 60, ${alpha * 2.2})`;
    bCtx.lineWidth = 1.0;
    bCtx.beginPath();
    bCtx.moveTo(x1, y1);
    bCtx.lineTo(x2, y2);
    bCtx.stroke();

    rCtx.strokeStyle = `rgba(210, 210, 210, ${alpha * 2.0})`;
    rCtx.lineWidth = 1.4;
    rCtx.beginPath();
    rCtx.moveTo(x1, y1);
    rCtx.lineTo(x2, y2);
    rCtx.stroke();
  }

  // Subtle edge wear darkening/roughening
  const edgeGrad = rCtx.createRadialGradient(size / 2, size / 2, size * 0.28, size / 2, size / 2, size * 0.68);
  edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
  edgeGrad.addColorStop(1, 'rgba(220,220,220,0.22)');
  rCtx.fillStyle = edgeGrad;
  rCtx.fillRect(0, 0, size, size);

  const result = {
    map: toTexture(albedoCanvas, { srgb: true }),
    bumpMap: toTexture(bumpCanvas),
    roughnessMap: toTexture(roughCanvas)
  };
  textureCache.set(key, result);
  return result;
}

/**
 * Procedural stone textures for carved chess piece bodies.
 * @param {'w'|'b'} color
 */
export function createPieceStoneTextureSet(color) {
  const key = `piece_stone_${color}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 256;
  const albedoCanvas = createCanvas(size);
  const bumpCanvas = createCanvas(size);
  const roughCanvas = createCanvas(size);

  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const isWhite = color === 'w';
  const seed = isWhite ? 2111 : 6553;
  const rng = makeSeededRng(seed);

  for (let y = 0; y < size; y++) {
    const ny = (y / size) * 4;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 4;
      const idx = (y * size + x) * 4;

      const macro = fbm2D(nx, ny, 4, 4, seed);
      const chisel = fbm2D(nx * 2, ny * 6, 3, 8, seed + 17);
      const pores = valueNoise2D(nx * 14, ny * 14, 56, seed + 41);

      let r, g, b, bump, rough;
      if (isWhite) {
        const base = 228 + (macro - 0.5) * 22 + (chisel - 0.5) * 12 - (pores > 0.86 ? 16 : 0);
        r = base + 5;
        g = base + 1;
        b = base - 8;
        bump = 132 + (chisel - 0.5) * 42 - (pores > 0.86 ? 48 : 0);
        // Matte-satin carved alabaster: 170..212 (0.67..0.83)
        rough = 172 + macro * 26 + (pores > 0.86 ? 14 : 0);
      } else {
        const fleck = pores > 0.90 ? 20 : 0;
        const base = 76 + (macro - 0.5) * 20 + (chisel - 0.5) * 12 + fleck;
        r = base + 2;
        g = base + 1;
        b = base + 4;
        bump = 130 + (chisel - 0.5) * 40 - (pores > 0.88 ? 42 : 0);
        // Matte-satin carved graphite-obsidian: 158..198 (0.62..0.78)
        rough = 160 + macro * 26 + (pores > 0.88 ? 12 : 0);
      }

      aImg.data[idx] = clampByte(r);
      aImg.data[idx + 1] = clampByte(g);
      aImg.data[idx + 2] = clampByte(b);
      aImg.data[idx + 3] = 255;

      const bv = clampByte(bump);
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      const rv = clampByte(rough);
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Fine chisel lines
  for (let i = 0; i < 30; i++) {
    const y = rng() * size;
    aCtx.strokeStyle = isWhite ? 'rgba(130, 120, 105, 0.08)' : 'rgba(90, 105, 130, 0.09)';
    aCtx.lineWidth = 0.8;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y + (rng() - 0.5) * 14);
    aCtx.stroke();
  }

  const result = {
    map: toTexture(albedoCanvas, { srgb: true }),
    bumpMap: toTexture(bumpCanvas),
    roughnessMap: toTexture(roughCanvas)
  };
  textureCache.set(key, result);
  return result;
}

/**
 * Tiling damp gothic chamber flagstone textures.
 */
export function createFlagstoneTextureSet() {
  const key = 'flagstone_set';
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 384;
  const albedoCanvas = createCanvas(size);
  const bumpCanvas = createCanvas(size);
  const roughCanvas = createCanvas(size);

  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  // Mortar background
  aCtx.fillStyle = '#0c0e14';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#181818';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ebebeb';
  rCtx.fillRect(0, 0, size, size);

  const rng = makeSeededRng(7331);
  const rows = 4;
  const rowH = size / rows;

  for (let row = 0; row < rows; row++) {
    const cols = row % 2 === 0 ? 3 : 4;
    const colW = size / cols;
    const offset = row % 2 === 0 ? 0 : colW * 0.45;

    for (let col = -1; col <= cols; col++) {
      const x = col * colW + offset;
      const y = row * rowH;
      const pad = 5;
      const w = colW - pad * 2;
      const h = rowH - pad * 2;

      const shade = 48 + Math.floor(rng() * 24);
      const blueTint = 6 + Math.floor(rng() * 10);
      const roughVal = 205 + Math.floor(rng() * 35);

      aCtx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + blueTint})`;
      aCtx.fillRect(x + pad, y + pad, w, h);

      // Subtle bevel highlight
      aCtx.strokeStyle = `rgba(95, 108, 130, 0.16)`;
      aCtx.lineWidth = 2;
      aCtx.strokeRect(x + pad + 1, y + pad + 1, w - 2, h - 2);

      const bumpShade = 135 + Math.floor(rng() * 45);
      bCtx.fillStyle = `rgb(${bumpShade}, ${bumpShade}, ${bumpShade})`;
      bCtx.fillRect(x + pad, y + pad, w, h);
      bCtx.strokeStyle = 'rgb(75, 75, 75)';
      bCtx.lineWidth = 4;
      bCtx.strokeRect(x + pad, y + pad, w, h);

      rCtx.fillStyle = `rgb(${roughVal}, ${roughVal}, ${roughVal})`;
      rCtx.fillRect(x + pad, y + pad, w, h);
    }
  }

  // Overlay procedural mineral noise and damp patches
  const aImg = aCtx.getImageData(0, 0, size, size);
  const bImg = bCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const ny = (y / size) * 6;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 6;
      const idx = (y * size + x) * 4;
      const n = fbm2D(nx, ny, 4, 6, 9012);
      const damp = fbm2D(nx * 0.5, ny * 0.5, 3, 3, 9411);

      const delta = (n - 0.5) * 20;
      aImg.data[idx] = clampByte(aImg.data[idx] + delta);
      aImg.data[idx + 1] = clampByte(aImg.data[idx + 1] + delta + (damp > 0.62 ? 4 : 0));
      aImg.data[idx + 2] = clampByte(aImg.data[idx + 2] + delta + (damp > 0.62 ? 6 : 0));

      bImg.data[idx] = clampByte(bImg.data[idx] + (n - 0.5) * 34);
      bImg.data[idx + 1] = bImg.data[idx];
      bImg.data[idx + 2] = bImg.data[idx];

      // Subtle matte damp variation (kept >= 188 so floor never becomes mirror-like)
      const rShift = damp > 0.6 ? -18 : 0;
      const rv = Math.max(188, clampByte(rImg.data[idx] + (n - 0.5) * 16 + rShift));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const result = {
    map: toTexture(albedoCanvas, { srgb: true }),
    bumpMap: toTexture(bumpCanvas),
    roughnessMap: toTexture(roughCanvas)
  };
  result.map.repeat.set(10, 10);
  result.bumpMap.repeat.set(10, 10);
  result.roughnessMap.repeat.set(10, 10);

  textureCache.set(key, result);
  return result;
}

/**
 * Engraved runic rank/file border strip texture with matching emissive mask.
 * @param {string[]} labels - 8 labels aligned with tile centers
 */
export function createRunicBorderTexture(labels) {
  const key = `border_${labels.join('')}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const w = 1024;
  const h = 128;
  const albedoCanvas = createCanvas(w, h);
  const emissiveCanvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);

  const aCtx = albedoCanvas.getContext('2d');
  const eCtx = emissiveCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  // Dark carved slate border base
  aCtx.fillStyle = '#1b1f29';
  aCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Subtle carved border grooves
  const drawGroove = (yPos) => {
    aCtx.strokeStyle = '#0f1218';
    aCtx.lineWidth = 4;
    aCtx.beginPath();
    aCtx.moveTo(0, yPos);
    aCtx.lineTo(w, yPos);
    aCtx.stroke();

    eCtx.strokeStyle = 'rgba(218, 165, 65, 0.28)';
    eCtx.lineWidth = 2;
    eCtx.beginPath();
    eCtx.moveTo(0, yPos);
    eCtx.lineTo(w, yPos);
    eCtx.stroke();

    bCtx.strokeStyle = '#383838';
    bCtx.lineWidth = 4;
    bCtx.beginPath();
    bCtx.moveTo(0, yPos);
    bCtx.lineTo(w, yPos);
    bCtx.stroke();
  };
  drawGroove(16);
  drawGroove(h - 16);

  // Margin padding so the 8 tile centers sit proportionally along the border bar
  // Board tiles span 11.2 units out of 12.6 border length => 11.2 / 12.6 = 0.8889
  const activeSpan = w * (11.2 / 12.6);
  const startX = (w - activeSpan) * 0.5;
  const step = activeSpan / 8;

  const drawRuneGlyph = (ctx, cx, cy, seed, strokeColor, lineWidth) => {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const s = 12;
    // Vertical rune stem
    ctx.moveTo(cx, cy - s);
    ctx.lineTo(cx, cy + s);
    if (seed % 3 === 0) {
      ctx.moveTo(cx, cy - s * 0.6);
      ctx.lineTo(cx + s * 0.65, cy - s * 0.1);
      ctx.moveTo(cx, cy + s * 0.1);
      ctx.lineTo(cx - s * 0.65, cy + s * 0.6);
    } else if (seed % 3 === 1) {
      ctx.moveTo(cx - s * 0.6, cy - s * 0.35);
      ctx.lineTo(cx, cy - s);
      ctx.lineTo(cx + s * 0.6, cy - s * 0.35);
      ctx.moveTo(cx - s * 0.5, cy + s * 0.4);
      ctx.lineTo(cx + s * 0.5, cy - s * 0.05);
    } else {
      ctx.moveTo(cx - s * 0.55, cy - s * 0.4);
      ctx.lineTo(cx + s * 0.55, cy + s * 0.4);
      ctx.moveTo(cx + s * 0.55, cy - s * 0.4);
      ctx.lineTo(cx - s * 0.55, cy + s * 0.4);
    }
    ctx.stroke();
  };

  labels.forEach((label, i) => {
    const cx = startX + (i + 0.5) * step;
    const cy = h * 0.5;

    // Albedo engraving
    aCtx.font = 'bold 44px "Palatino Linotype", Georgia, serif';
    aCtx.textAlign = 'center';
    aCtx.textBaseline = 'middle';
    aCtx.fillStyle = '#c89d4c';
    aCtx.fillText(label, cx, cy);

    // Emissive rune glow
    eCtx.font = 'bold 44px "Palatino Linotype", Georgia, serif';
    eCtx.textAlign = 'center';
    eCtx.textBaseline = 'middle';
    eCtx.shadowColor = '#ffb84d';
    eCtx.shadowBlur = 10;
    eCtx.fillStyle = '#ffd078';
    eCtx.fillText(label, cx, cy);
    eCtx.shadowBlur = 0;

    // Bump recess
    bCtx.font = 'bold 44px "Palatino Linotype", Georgia, serif';
    bCtx.textAlign = 'center';
    bCtx.textBaseline = 'middle';
    bCtx.fillStyle = '#262626';
    bCtx.fillText(label, cx, cy);

    // Flanking geometric arcane runes between labels
    if (i < labels.length - 1) {
      const rx = cx + step * 0.5;
      drawRuneGlyph(aCtx, rx, cy, i, '#7e6537', 2.2);
      drawRuneGlyph(eCtx, rx, cy, i, '#d99a3e', 2.2);
      drawRuneGlyph(bCtx, rx, cy, i, '#323232', 2.8);
    }
  });

  const result = {
    map: toTexture(albedoCanvas, { srgb: true, repeat: false }),
    emissiveMap: toTexture(emissiveCanvas, { srgb: true, repeat: false }),
    bumpMap: toTexture(bumpCanvas, { repeat: false })
  };
  textureCache.set(key, result);
  return result;
}

/**
 * Glowing circular arcane sigil ring for tile overlays.
 * @param {'move'|'hover'|'capture'|'select'|'check'} style
 */
export function createRuneRingTexture(style = 'move') {
  const key = `rune_ring_${style}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 512;
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  const palettes = {
    move: { primary: '#38e8ff', secondary: '#ffd87a', glow: 'rgba(20, 175, 225, 0.34)', backing: 'rgba(8, 20, 34, 0.56)' },
    hover: { primary: '#56e4ff', secondary: '#ffe394', glow: 'rgba(40, 185, 235, 0.30)', backing: 'rgba(8, 20, 34, 0.48)' },
    capture: { primary: '#ff2b3d', secondary: '#ff9638', glow: 'rgba(220, 20, 42, 0.42)', backing: 'rgba(34, 4, 10, 0.62)' },
    select: { primary: '#ffcc4d', secondary: '#5ee8ff', glow: 'rgba(235, 168, 42, 0.38)', backing: 'rgba(24, 15, 4, 0.58)' },
    check: { primary: '#ff1c30', secondary: '#ff7040', glow: 'rgba(235, 16, 36, 0.48)', backing: 'rgba(38, 4, 10, 0.68)' }
  };
  const pal = palettes[style] || palettes.move;

  // Soft dark radial ring cushion so bright sigils read crisply on light alabaster squares
  const backingGrad = ctx.createRadialGradient(cx, cy, size * 0.16, cx, cy, size * 0.47);
  backingGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0)');
  backingGrad.addColorStop(0.38, 'rgba(0, 0, 0, 0)');
  backingGrad.addColorStop(0.56, pal.backing);
  backingGrad.addColorStop(0.80, pal.backing);
  backingGrad.addColorStop(0.94, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = backingGrad;
  ctx.fillRect(0, 0, size, size);

  // Colored radial aura
  const grad = ctx.createRadialGradient(cx, cy, size * 0.14, cx, cy, size * 0.48);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.62, pal.glow);
  grad.addColorStop(0.86, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const drawSigil = (isBacking) => {
    const pad = isBacking ? 3.5 : 0;
    const strokePrimary = isBacking ? 'rgba(6, 10, 18, 0.68)' : pal.primary;
    const strokeSecondary = isBacking ? 'rgba(6, 10, 18, 0.68)' : pal.secondary;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.shadowColor = isBacking ? 'transparent' : pal.primary;
    ctx.shadowBlur = isBacking ? 0 : 12;

    // Outer double circle
    ctx.strokeStyle = strokePrimary;
    ctx.lineWidth = (style === 'check' || style === 'capture' ? 8 : 6.5) + pad;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.41, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = strokeSecondary;
    ctx.lineWidth = 3 + pad;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.365, 0, Math.PI * 2);
    ctx.stroke();

    // Inner circle
    ctx.strokeStyle = strokePrimary;
    ctx.lineWidth = 4 + pad;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.255, 0, Math.PI * 2);
    ctx.stroke();

    // Inscribed geometric star / octagon
    const points = style === 'capture' || style === 'check' ? 8 : 6;
    ctx.strokeStyle = strokeSecondary;
    ctx.lineWidth = 3 + pad;
    ctx.beginPath();
    for (let i = 0; i <= points; i++) {
      const a = (i / points) * Math.PI * 2;
      const r = size * 0.355;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.stroke();

    // Radial tick marks & rune notches
    const ticks = 16;
    for (let i = 0; i < ticks; i++) {
      const a = (i / ticks) * Math.PI * 2;
      const r0 = size * 0.365;
      const r1 = size * 0.41;
      ctx.strokeStyle = i % 2 === 0 ? strokePrimary : strokeSecondary;
      ctx.lineWidth = (i % 2 === 0 ? 4 : 2.5) + pad;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();

      if (i % 2 === 0) {
        ctx.save();
        ctx.rotate(a);
        ctx.translate(0, -size * 0.31);
        ctx.strokeStyle = strokePrimary;
        ctx.lineWidth = 2.8 + pad;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(0, 10);
        ctx.moveTo(-6, -4);
        ctx.lineTo(6, 4);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  };

  drawSigil(true);
  drawSigil(false);

  const tex = toTexture(canvas, { srgb: true, repeat: false });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Smooth radial falloff sprite for flames, sparks, embers, and dust motes.
 */
export function createSoftGlowTexture() {
  const key = 'soft_glow';
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 128;
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const cx = size / 2;

  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 240, 210, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 180, 110, 0.28)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = toTexture(canvas, { srgb: true, repeat: false, anisotropy: 1 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Crisp circular tactical piece crest badge for overhead / top-down play.
 * @param {'p'|'r'|'n'|'b'|'q'|'k'} type
 * @param {'w'|'b'} color
 */
export function createPieceCrestTexture(type, color) {
  const key = `crest_${color}_${type}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 256;
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const isWhite = color === 'w';

  const glyphs = {
    w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
    b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
  };

  // Subtle drop shadow under medallion
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
  ctx.shadowBlur = 16;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.40, 0, Math.PI * 2);
  ctx.fillStyle = isWhite ? '#e7dcc5' : '#1b202e';
  ctx.fill();
  ctx.restore();

  // Radial disc fill
  const discGrad = ctx.createRadialGradient(cx - 18, cy - 22, 8, cx, cy, size * 0.41);
  if (isWhite) {
    discGrad.addColorStop(0, '#fbf3e2');
    discGrad.addColorStop(0.7, '#e4d4b5');
    discGrad.addColorStop(1, '#c7b089');
  } else {
    discGrad.addColorStop(0, '#313a50');
    discGrad.addColorStop(0.72, '#1c2130');
    discGrad.addColorStop(1, '#10141f');
  }

  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.40, 0, Math.PI * 2);
  ctx.fillStyle = discGrad;
  ctx.fill();

  // Outer & inner metallic rings
  ctx.strokeStyle = isWhite ? '#c49335' : '#cfd9ea';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.39, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = isWhite ? 'rgba(92, 64, 24, 0.55)' : 'rgba(255, 118, 60, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.33, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp piece glyph centered
  const glyph = glyphs[color][type] || '♙';
  ctx.font = 'bold 124px "Segoe UI Symbol", "Apple Symbols", "Noto Serif", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (isWhite) {
    ctx.fillStyle = 'rgba(255, 250, 240, 0.7)';
    ctx.fillText(glyph, cx, cy + 8);
    ctx.fillStyle = '#231b12';
    ctx.fillText(glyph, cx, cy + 5);
  } else {
    ctx.shadowColor = 'rgba(130, 175, 255, 0.45)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#eef3fc';
    ctx.fillText(glyph, cx, cy + 5);
    ctx.shadowBlur = 0;
  }

  const tex = toTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Crisp hollow antique-gold border frame for last-move tile markers.
 */
export function createLastMoveFrameTexture() {
  const key = 'last_move_frame';
  if (textureCache.has(key)) return textureCache.get(key);

  const size = 256;
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');

  const c = 38;

  // Dark contrast backing so the gold border remains sharp on bright alabaster tiles
  ctx.strokeStyle = 'rgba(18, 12, 6, 0.58)';
  ctx.lineWidth = 14;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(8, c); ctx.lineTo(8, 8); ctx.lineTo(c, 8);
  ctx.moveTo(size - c, 8); ctx.lineTo(size - 8, 8); ctx.lineTo(size - 8, c);
  ctx.moveTo(8, size - c); ctx.lineTo(8, size - 8); ctx.lineTo(c, size - 8);
  ctx.moveTo(size - c, size - 8); ctx.lineTo(size - 8, size - 8); ctx.lineTo(size - 8, size - c);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 210, 110, 0.92)';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  ctx.strokeStyle = 'rgba(255, 232, 165, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, size - 44, size - 44);

  ctx.strokeStyle = '#ffe294';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(8, c); ctx.lineTo(8, 8); ctx.lineTo(c, 8);
  ctx.moveTo(size - c, 8); ctx.lineTo(size - 8, 8); ctx.lineTo(size - 8, c);
  ctx.moveTo(8, size - c); ctx.lineTo(8, size - 8); ctx.lineTo(c, size - 8);
  ctx.moveTo(size - c, size - 8); ctx.lineTo(size - 8, size - 8); ctx.lineTo(size - 8, size - c);
  ctx.stroke();

  const tex = toTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Soft volumetric gradient beam texture for clerestory daylight shafts.
 */
export function createSunbeamTexture() {
  const key = 'sunbeam_shaft';
  if (textureCache.has(key)) return textureCache.get(key);

  const w = 128;
  const h = 256;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  // Vertical fade (bright top-mid, feathering to transparent at ends)
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(255, 245, 224, 0.0)');
  vGrad.addColorStop(0.18, 'rgba(255, 245, 224, 0.95)');
  vGrad.addColorStop(0.65, 'rgba(255, 240, 210, 0.42)');
  vGrad.addColorStop(1.0, 'rgba(255, 236, 200, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  // Horizontal edge feather via destination-in
  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, w, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hGrad.addColorStop(0.25, 'rgba(255, 255, 255, 0.85)');
  hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0.85)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';

  const tex = toTexture(canvas, { srgb: true, repeat: false, anisotropy: 1 });
  textureCache.set(key, tex);
  return tex;
}

/**
 * Pre-warm core procedural textures during the staged loading sequence.
 */
export function prewarmTextures() {
  createMarbleTextureSet('white');
  createMarbleTextureSet('black');
  createPieceStoneTextureSet('w');
  createPieceStoneTextureSet('b');
  createFlagstoneTextureSet();
  createSoftGlowTexture();
  createLastMoveFrameTexture();
  createSunbeamTexture();
}
