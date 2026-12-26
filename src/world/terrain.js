// Infinite streaming low-poly terrain using seeded Perlin noise, fBm, and ridged multifractal.
// Non-indexed flat-shaded triangles with biome coloring matched to the reference image.

import { createProgram, getUniforms } from '../gl/glUtils.js';
import { clamp, lerp, smoothstep, vec3Cross, vec3Normalize, vec3Sub } from '../math/mat4.js';

const TERRAIN_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;

uniform mat4 uViewProj;
out vec3 vPos;
out vec3 vNormal;
out vec3 vColor;

void main() {
  vPos = aPos;
  vNormal = aNormal;
  vColor = aColor;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const TERRAIN_FRAG = `#version 300 es
precision highp float;
in vec3 vPos;
in vec3 vNormal;
in vec3 vColor;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uShipPos;
uniform vec3 uVehicleColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uNightMix;
uniform float uTime;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 l = normalize(uSunDir);
  vec3 viewVec = uCamPos - vPos;
  float dist = length(viewVec);
  vec3 v = viewVec / max(dist, 0.0001);

  // ---- DAYTIME: Low-poly flat-shaded palette ----
  float diff = max(dot(n, l), 0.0);
  float hemi = n.y * 0.5 + 0.5;
  vec3 sunColor = vec3(1.18, 0.90, 0.72);
  vec3 skyFill  = mix(vec3(0.14, 0.14, 0.24), vec3(0.42, 0.62, 0.68), hemi);
  vec3 lighting = skyFill * 0.72 + sunColor * diff * 0.78;
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * smoothstep(0.0, 1.0, n.y + 0.2);
  vec3 dayCol = vColor * lighting + vec3(0.18, 0.30, 0.36) * rim * 0.28;

  // ---- NIGHTTIME: Tron-like topographic contour shader (reference vibe) ----
  float elev = vPos.y * 0.30; // contour spacing (~3.33m per ring)
  float f = abs(fract(elev - 0.5) - 0.5);
  float df = max(fwidth(elev), 0.001);

  // Anti-aliased crisp contour core + soft neon glow halo
  float lineCore = 1.0 - smoothstep(0.0, df * 1.45, f);
  float lineGlow = 1.0 - smoothstep(0.0, df * 5.6, f);

  // Smooth fade so far-away contours don't shimmer into solid noise
  float distFade = 1.0 - smoothstep(uFogNear * 0.85, uFogFar * 0.92, dist);
  float moireFade = clamp(1.0 - df * 1.9, 0.15, 1.0);
  lineCore *= distFade * moireFade;
  lineGlow *= distFade * moireFade;

  // Elevation color ramp matching the reference image:
  // Outer/gentle plains = neon emerald green, concentric wells/peaks = electric cyan & cobalt blue
  float slope = 1.0 - clamp(n.y, 0.0, 1.0);
  float bandT = smoothstep(-3.0, 22.0, vPos.y + slope * 14.0);
  vec3 colEmerald = vec3(0.10, 0.95, 0.56);
  vec3 colCyan    = vec3(0.14, 0.72, 1.05);
  vec3 colCobalt  = vec3(0.06, 0.36, 1.15);

  vec3 contourColor = mix(colEmerald, colCyan, smoothstep(0.08, 0.58, bandT));
  contourColor = mix(contourColor, colCobalt, smoothstep(0.55, 0.95, bandT));

  // Subtle internal blue basin/well luminescence around dramatic elevation zones
  float wellMask = smoothstep(0.22, 0.88, bandT) * 0.45 + smoothstep(0.20, 0.65, slope) * 0.55;
  vec3 abyssBase = mix(
    vec3(0.006, 0.015, 0.044),
    vec3(0.025, 0.135, 0.380),
    clamp(wellMask * 0.58, 0.0, 0.72)
  );

  // Subtle faint dashed telemetry lines linking cells across the dark void
  vec2 gridUv = vPos.xz / 48.0;
  vec2 gDist = abs(fract(gridUv - 0.5) - 0.5);
  vec2 gFw = max(fwidth(gridUv), 0.001);
  float dash = smoothstep(0.25, 0.55, sin((vPos.x + vPos.z) * 0.75));
  float gridLine = max(
    1.0 - smoothstep(0.0, gFw.x * 1.1, gDist.x),
    1.0 - smoothstep(0.0, gFw.y * 1.1, gDist.y)
  ) * dash * 0.14 * distFade;

  // Procedural glowing white-cyan energy orbs nestled inside terrain wells/peaks
  vec2 cellSize = vec2(96.0);
  vec2 cellId = floor(vPos.xz / cellSize);
  vec2 cellLocal = (fract(vPos.xz / cellSize) - 0.5) * cellSize;
  float rOrb = hash21(cellId + 7.13);
  vec3 orbGlow = vec3(0.0);
  if (rOrb > 0.36) {
    vec2 orbOffset = (vec2(hash21(cellId * 1.7 + 3.1), hash21(cellId * 2.3 - 5.9)) - 0.5) * 44.0;
    float dOrb = length(cellLocal - orbOffset);
    float pulse = 0.88 + 0.16 * sin(uTime * 2.2 + rOrb * 25.0);
    float orbCore = exp(-dOrb * dOrb * 0.095) * pulse;
    float orbHalo = exp(-dOrb * 0.115) * pulse;
    orbGlow = vec3(1.55, 1.90, 2.25) * orbCore + vec3(0.08, 0.58, 1.35) * orbHalo * 0.88;
  }

  // Slight elevation emphasis on contour lines when near an energy orb
  float orbBoost = 1.0 + clamp(length(orbGlow) * 0.45, 0.0, 0.9);
  vec3 nightCol = abyssBase
    + contourColor * (lineCore * 1.45 + lineGlow * 0.42) * orbBoost
    + vec3(0.10, 0.62, 0.95) * gridLine
    + orbGlow;

  vec3 col = mix(dayCol, nightCol, uNightMix);

  // Subtle bounce light directly underneath the active vehicle (cyan ship / amber rover)
  vec3 toShip = vPos - uShipPos;
  float shipDistSq = dot(toShip, toShip);
  float shipGlow = exp(-shipDistSq * 0.0042) * smoothstep(-0.2, 0.8, n.y);
  col += uVehicleColor * shipGlow * mix(0.48, 0.85, uNightMix);

  // Distance fog: teal-peach (day) -> abyssal midnight blue-black (night)
  float fogT = smoothstep(uFogNear, uFogFar, dist);
  vec3 viewDir = -v;
  float sunAlign = pow(max(dot(normalize(vec3(viewDir.x, 0.0, viewDir.z)), normalize(vec3(l.x, 0.0, l.z))), 0.0), 2.0);
  vec3 dayFog = mix(vec3(0.18, 0.29, 0.36), vec3(0.76, 0.58, 0.50), sunAlign * 0.72);
  vec3 nightFog = vec3(0.005, 0.012, 0.032);
  vec3 fogCol = mix(dayFog, nightFog, uNightMix);

  col = mix(col, fogCol, fogT);
  fragColor = vec4(col, 1.0);
}`;

function mixColor(a, b, t) {
  return [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
  ];
}

// Reference palette colors (sRGB-ish linear tuned for our ACES tone mapper)
const COL_VALLEY_DARK  = [0.16, 0.28, 0.28];
const COL_VALLEY_LIGHT = [0.30, 0.49, 0.45];
const COL_RIDGE_DARK   = [0.22, 0.11, 0.17];
const COL_RIDGE_MID    = [0.42, 0.19, 0.28];
const COL_RIDGE_LIGHT  = [0.52, 0.27, 0.34];
const COL_PEAK_SLATE   = [0.48, 0.56, 0.61];
const COL_PEAK_SNOW    = [0.76, 0.84, 0.88];
const COL_FLORA_DARK   = [0.14, 0.22, 0.19];
const COL_FLORA_LIGHT  = [0.26, 0.39, 0.31];

export class TerrainSystem {
  constructor(gl, noise, sunDir) {
    this.gl = gl;
    this.noise = noise;
    this.sunDir = sunDir;

    this.program = createProgram(gl, TERRAIN_VERT, TERRAIN_FRAG);
    this.uniforms = getUniforms(gl, this.program, [
      'uViewProj', 'uCamPos', 'uSunDir', 'uShipPos', 'uVehicleColor', 'uFogNear', 'uFogFar', 'uNightMix', 'uTime',
    ]);

    this.chunkSize = 96;      // world units per chunk
    this.gridRes = 12;        // cells per chunk side (low-poly crisp 8m triangles)
    this.viewRadius = 5;      // 11x11 chunks visible around ship (~1056m span)
    this.chunks = new Map();
    this.maxNewChunksPerFrame = 3;
  }

  reset(noise) {
    if (noise) this.noise = noise;
    const gl = this.gl;
    for (const chunk of this.chunks.values()) {
      gl.deleteVertexArray(chunk.vao);
      gl.deleteBuffer(chunk.vbo);
    }
    this.chunks.clear();
  }

  // Push one non-indexed flat-shaded triangle into vertex arrays.
  _pushTri(out, a, b, c, color) {
    const ab = vec3Sub(b, a);
    const ac = vec3Sub(c, a);
    const n = vec3Normalize(vec3Cross(ab, ac));
    for (const p of [a, b, c]) {
      out.push(p[0], p[1], p[2], n[0], n[1], n[2], color[0], color[1], color[2]);
    }
  }

  // Add a tiny low-poly alien shrub/spire cluster matching the subtle details in the reference.
  _pushAlienTree(out, x, y, z, scale, hRand) {
    const trunkH = 1.6 * scale;
    const topY = y + trunkH;
    const r = 0.72 * scale;
    const sides = 5;
    const baseCol = mixColor(COL_FLORA_DARK, COL_FLORA_LIGHT, hRand);
    const tipCol = mixColor(baseCol, [0.42, 0.56, 0.44], 0.45);
    const tip = [x, topY + 2.3 * scale, z];

    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p0 = [x + Math.cos(a0) * r, topY - 0.2 * scale, z + Math.sin(a0) * r];
      const p1 = [x + Math.cos(a1) * r, topY - 0.2 * scale, z + Math.sin(a1) * r];
      this._pushTri(out, p0, tip, p1, i % 2 === 0 ? tipCol : baseCol);
    }
  }

  _buildChunk(cx, cz) {
    const gl = this.gl;
    const size = this.chunkSize;
    const res = this.gridRes;
    const step = size / res;
    const originX = cx * size;
    const originZ = cz * size;

    // Sample vertex grid with deterministic jitter (keeps vertices continuous across chunk borders!)
    const pts = [];
    for (let iz = 0; iz <= res; iz++) {
      const row = [];
      for (let ix = 0; ix <= res; ix++) {
        const gix = cx * res + ix;
        const giz = cz * res + iz;
        const jx = (this.noise.hash2D(gix, giz) - 0.5) * step * 0.42;
        const jz = (this.noise.hash2D(gix + 577, giz - 311) - 0.5) * step * 0.42;
        const wx = originX + ix * step + jx;
        const wz = originZ + iz * step + jz;
        const sample = this.noise.sampleTerrain(wx, wz);
        row.push({ p: [wx, sample.height, wz], sample, gix, giz });
      }
      pts.push(row);
    }

    const verts = []; // interleaved: pos(3) + normal(3) + color(3) = 9 floats/vertex

    const shadeTri = (v0, v1, v2) => {
      const ab = vec3Sub(v1.p, v0.p);
      const ac = vec3Sub(v2.p, v0.p);
      const n = vec3Normalize(vec3Cross(ab, ac));
      const avgH = (v0.p[1] + v1.p[1] + v2.p[1]) / 3;
      const avgRidge = (v0.sample.ridge + v1.sample.ridge + v2.sample.ridge) / 3;
      const slope = 1.0 - clamp(n[1], 0, 1);

      const jitter = (this.noise.hash2D(
        v0.gix * 3 + v1.gix,
        v0.giz * 3 + v2.giz
      ) - 0.5) * 0.085;

      // Base valley teal gradient
      const valleyT = smoothstep(-7.0, 9.0, avgH);
      let col = mixColor(COL_VALLEY_DARK, COL_VALLEY_LIGHT, valleyT);

      // Blend rich dusty plum/burgundy along ridged spines and steeper mountain slopes
      const ridgeMix = clamp(
        smoothstep(0.14, 0.52, avgRidge) * 0.85 + smoothstep(0.24, 0.60, slope) * 0.72,
        0,
        1
      );
      const ridgeCol = mixColor(COL_RIDGE_DARK, COL_RIDGE_MID, smoothstep(0.0, 0.55, avgH / 28.0));
      const ridgeHighlight = mixColor(ridgeCol, COL_RIDGE_LIGHT, clamp(slope * 0.9, 0, 1));
      col = mixColor(col, ridgeHighlight, ridgeMix);

      // Frosty snow caps on tall alpine peaks
      const snowMix = smoothstep(23.0, 39.0, avgH + slope * -5.5);
      const peakCol = mixColor(COL_PEAK_SLATE, COL_PEAK_SNOW, smoothstep(0.35, 1.0, snowMix));
      col = mixColor(col, peakCol, snowMix);

      col = [
        clamp(col[0] + jitter, 0.03, 0.96),
        clamp(col[1] + jitter * 0.85, 0.03, 0.96),
        clamp(col[2] + jitter * 0.9, 0.03, 0.96),
      ];

      for (const p of [v0.p, v1.p, v2.p]) {
        verts.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2]);
      }

      // Occasional small low-poly alien flora clusters on gentle valley floors
      if (avgH > -4.0 && avgH < 8.5 && slope < 0.25) {
        const spawnRoll = this.noise.hash2D(v0.gix * 13 + 7, v0.giz * 17 - 11);
        if (spawnRoll > 0.925) {
          const cxTri = (v0.p[0] + v1.p[0] + v2.p[0]) / 3;
          const cyTri = (v0.p[1] + v1.p[1] + v2.p[1]) / 3;
          const czTri = (v0.p[2] + v1.p[2] + v2.p[2]) / 3;
          const count = spawnRoll > 0.97 ? 3 : 1;
          for (let k = 0; k < count; k++) {
            const ox = (k === 0 ? 0 : (this.noise.hash2D(v0.gix + k * 9, v0.giz - k * 5) - 0.5) * 4.2);
            const oz = (k === 0 ? 0 : (this.noise.hash2D(v0.gix - k * 7, v0.giz + k * 11) - 0.5) * 4.2);
            const s = 0.65 + this.noise.hash2D(v1.gix + k, v2.giz - k) * 0.85;
            const ty = this.noise.sampleTerrain(cxTri + ox, czTri + oz).height;
            this._pushAlienTree(verts, cxTri + ox, ty, czTri + oz, s, spawnRoll);
          }
        }
      }
    };

    for (let iz = 0; iz < res; iz++) {
      for (let ix = 0; ix < res; ix++) {
        const v00 = pts[iz][ix];
        const v10 = pts[iz][ix + 1];
        const v01 = pts[iz + 1][ix];
        const v11 = pts[iz + 1][ix + 1];

        // Alternate quad diagonal for organic low-poly triangulation
        if (((cx * res + ix) + (cz * res + iz)) & 1) {
          shadeTri(v00, v01, v11);
          shadeTri(v00, v11, v10);
        } else {
          shadeTri(v00, v01, v10);
          shadeTri(v10, v01, v11);
        }
      }
    }

    const data = new Float32Array(verts);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);

    const stride = 9 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 6 * 4);
    gl.bindVertexArray(null);

    return {
      cx,
      cz,
      vao,
      vbo,
      vertexCount: data.length / 9,
    };
  }

  update(focusPos, immediate = false) {
    const gl = this.gl;
    const centerCX = Math.floor(focusPos[0] / this.chunkSize);
    const centerCZ = Math.floor(focusPos[2] / this.chunkSize);
    const r = this.viewRadius;

    // Unload chunks far outside the view radius
    const maxDist = r + 1;
    for (const [key, chunk] of this.chunks.entries()) {
      if (Math.abs(chunk.cx - centerCX) > maxDist || Math.abs(chunk.cz - centerCZ) > maxDist) {
        gl.deleteVertexArray(chunk.vao);
        gl.deleteBuffer(chunk.vbo);
        this.chunks.delete(key);
      }
    }

    // Queue missing chunks sorted closest-first
    const missing = [];
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const cx = centerCX + dx;
        const cz = centerCZ + dz;
        const key = `${cx},${cz}`;
        if (!this.chunks.has(key)) {
          missing.push({ cx, cz, key, distSq: dx * dx + dz * dz });
        }
      }
    }
    missing.sort((a, b) => a.distSq - b.distSq);

    const limit = immediate ? missing.length : Math.min(missing.length, this.maxNewChunksPerFrame);
    for (let i = 0; i < limit; i++) {
      const item = missing[i];
      this.chunks.set(item.key, this._buildChunk(item.cx, item.cz));
    }
  }

  render(viewProj, camPos, shipPos, nightMix = 0, time = 0, vehicleColor = [0.12, 0.68, 0.95]) {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.uniforms.uCamPos, camPos);
    gl.uniform3fv(this.uniforms.uSunDir, this.sunDir);
    gl.uniform3fv(this.uniforms.uShipPos, shipPos);
    gl.uniform3fv(this.uniforms.uVehicleColor, vehicleColor);
    gl.uniform1f(this.uniforms.uFogNear, this.chunkSize * 1.9);
    gl.uniform1f(this.uniforms.uFogFar, this.chunkSize * (this.viewRadius - 0.15));
    gl.uniform1f(this.uniforms.uNightMix, nightMix);
    gl.uniform1f(this.uniforms.uTime, time);

    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    for (const chunk of this.chunks.values()) {
      gl.bindVertexArray(chunk.vao);
      gl.drawArrays(gl.TRIANGLES, 0, chunk.vertexCount);
    }
    gl.bindVertexArray(null);
  }
}
