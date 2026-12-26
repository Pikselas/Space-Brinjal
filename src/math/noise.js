// Seeded 2D Perlin noise + fBm + ridged multifractal + domain warping.
// Used identically for chunk terrain mesh generation and CPU ship clearance checks.

import { clamp, lerp, smoothstep } from './mat4.js';

const GRADS_2D = [
  [1, 1], [-1, 1], [1, -1], [-1, -1],
  [1, 0], [-1, 0], [0, 1], [0, -1],
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class PerlinNoise {
  constructor(seed = 42071) {
    this.seed = seed >>> 0;
    this.perm = new Uint8Array(512);
    this.reseed(this.seed);
  }

  reseed(seed) {
    this.seed = seed >>> 0;
    const rng = mulberry32(this.seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }
  }

  static fade(t) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  noise2D(x, y) {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = PerlinNoise.fade(xf);
    const v = PerlinNoise.fade(yf);

    const p = this.perm;
    const aa = p[p[X] + Y] & 7;
    const ab = p[p[X] + Y + 1] & 7;
    const ba = p[p[X + 1] + Y] & 7;
    const bb = p[p[X + 1] + Y + 1] & 7;

    const gaa = GRADS_2D[aa];
    const gab = GRADS_2D[ab];
    const gba = GRADS_2D[ba];
    const gbb = GRADS_2D[bb];

    const n00 = gaa[0] * xf + gaa[1] * yf;
    const n10 = gba[0] * (xf - 1) + gba[1] * yf;
    const n01 = gab[0] * xf + gab[1] * (yf - 1);
    const n11 = gbb[0] * (xf - 1) + gbb[1] * (yf - 1);

    const nx0 = lerp(n00, n10, u);
    const nx1 = lerp(n01, n11, u);
    return lerp(nx0, nx1, v) * 0.7071; // Normalized roughly to [-1, 1]
  }

  fbm(x, y, octaves = 4, lacunarity = 2.05, gain = 0.5) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.noise2D(x * freq, y * freq);
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm;
  }

  ridged(x, y, octaves = 4, lacunarity = 2.1, gain = 0.5) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let weight = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      let n = 1.0 - Math.abs(this.noise2D(x * freq, y * freq));
      n = n * n * weight;
      weight = clamp(n * 1.85, 0.2, 1.0);
      sum += n * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm;
  }

  // Deterministic pseudo-random hash in [0, 1) for props / micro-variation.
  hash2D(ix, iz) {
    let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(this.seed, 1442695041);
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // Combined terrain height & biome signals for Space Brinjal landscape:
  // Broad teal valleys framed by dramatic plum/burgundy ridged ranges and icy peaks.
  sampleTerrain(x, z) {
    // Domain warp for organic meandering mountain ridges
    const wx = this.fbm(x * 0.0022 + 11.4, z * 0.0022 - 7.1, 2) * 34.0;
    const wz = this.fbm(x * 0.0022 - 5.3, z * 0.0022 + 19.2, 2) * 34.0;

    const sx = x + wx;
    const sz = z + wz;

    // Gentle rolling valley floor
    const base = this.fbm(sx * 0.0042, sz * 0.0042, 4);

    // Sharp mountain spine ridges
    const ridgeMask = smoothstep(-0.18, 0.52, this.fbm(x * 0.0029 + 31.7, z * 0.0029 - 22.9, 3));
    const ridges = this.ridged(sx * 0.0085, sz * 0.0085, 4);

    // Extra needle peaks matching the jagged alpine silhouettes in the reference
    const peakMask = smoothstep(0.32, 0.72, this.fbm(x * 0.0048 - 41.2, z * 0.0048 + 13.5, 2));
    const peaks = Math.pow(this.ridged(sx * 0.0155 + 7.3, sz * 0.0155 - 4.8, 3), 1.45);

    // Micro low-poly facet undulation on the valley floor
    const detail = this.noise2D(x * 0.032, z * 0.032) * 1.45;

    const valleyHeight = base * 12.0 + detail;
    const ridgeHeight = ridgeMask * ridges * 34.0;
    const peakHeight = peakMask * peaks * 30.0;

    const height = valleyHeight + ridgeHeight + peakHeight;
    return {
      height,
      ridge: ridgeMask * ridges,
      peak: peakMask * peaks,
      valley: 1.0 - smoothstep(-2.0, 16.0, height),
    };
  }
}
