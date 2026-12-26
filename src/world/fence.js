// Extendable low-poly electric energy fences planted by the Space Rover.
// Matches the reference: slim white pillars, 3 glowing insulator nodes,
// crackling multi-strand cyan/aqua/blue lightning arcs, and top-tip sparks.
// Rule: If no pillar is within 10m, plants an initial anchor pillar; planting a
// second pillar within 10m creates a fence segment, extendable from the last pillar.

import { createProgram, getUniforms } from '../gl/glUtils.js';
import { mat4ComposeYXZ, mat4Create } from '../math/mat4.js';

const MAX_LINK_DIST = 30.0;
const PILLAR_HEIGHT = 3.6;
const NODE_HEIGHTS = [0.95, 1.90, 2.85];

const PILLAR_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aMatId; // 0 = white/slate post, 1 = glowing insulator node

uniform mat4 uViewProj;
uniform mat4 uModel;

out vec3 vNormal;
out float vMatId;
out vec3 vWorldPos;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNormal);
  vMatId = aMatId;
  gl_Position = uViewProj * wp;
}`;

const PILLAR_FRAG = `#version 300 es
precision highp float;
in vec3 vNormal;
in float vMatId;
in vec3 vWorldPos;

uniform vec3 uSunDir;
uniform float uNightMix;
uniform float uIsSelected;

out vec4 fragColor;

void main() {
  vec3 n = normalize(vNormal);
  vec3 l = normalize(uSunDir);
  float diff = max(dot(n, l), 0.0);
  float hemi = n.y * 0.5 + 0.5;

  if (vMatId > 0.5) {
    // Glowing cyan/white insulator ring node
    vec3 nodeCol = mix(vec3(0.45, 0.96, 1.05), vec3(0.65, 1.15, 1.30), uIsSelected * 0.5);
    fragColor = vec4(nodeCol * (1.05 + 0.35 * uNightMix), 1.0);
    return;
  }

  // Pale off-white / cool slate low-poly post (darkened gracefully at night)
  vec3 dayCol   = mix(vec3(0.66, 0.72, 0.76), vec3(0.95, 0.96, 0.98), hemi * 0.55 + diff * 0.55);
  vec3 nightCol = mix(vec3(0.14, 0.22, 0.32), vec3(0.42, 0.58, 0.72), hemi * 0.55 + diff * 0.45);
  vec3 col = mix(dayCol, nightCol, uNightMix);
  col += vec3(0.18, 0.72, 0.95) * uIsSelected * 0.22;
  fragColor = vec4(col, 1.0);
}`;

const ARC_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aAlpha;

uniform mat4 uViewProj;
out vec3 vColor;
out float vAlpha;

void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const ARC_FRAG = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
out vec4 fragColor;

void main() {
  fragColor = vec4(vColor, vAlpha);
}`;

function addBox(out, cx, cy, cz, hx, hy, hz, matId) {
  const x0 = cx - hx, x1 = cx + hx;
  const y0 = cy - hy, y1 = cy + hy;
  const z0 = cz - hz, z1 = cz + hz;
  const push = (a, b, c, n) => {
    for (const p of [a, b, c]) {
      out.push(p[0], p[1], p[2], n[0], n[1], n[2], matId);
    }
  };
  // +Z
  push([x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[0,0,1]);
  push([x0,y0,z1],[x1,y1,z1],[x0,y1,z1],[0,0,1]);
  // -Z
  push([x1,y0,z0],[x0,y0,z0],[x0,y1,z0],[0,0,-1]);
  push([x1,y0,z0],[x0,y1,z0],[x1,y1,z0],[0,0,-1]);
  // +X
  push([x1,y0,z1],[x1,y0,z0],[x1,y1,z0],[1,0,0]);
  push([x1,y0,z1],[x1,y1,z0],[x1,y1,z1],[1,0,0]);
  // -X
  push([x0,y0,z0],[x0,y0,z1],[x0,y1,z1],[-1,0,0]);
  push([x0,y0,z0],[x0,y1,z1],[x0,y1,z0],[-1,0,0]);
  // +Y
  push([x0,y1,z1],[x1,y1,z1],[x1,y1,z0],[0,1,0]);
  push([x0,y1,z1],[x1,y1,z0],[x0,y1,z0],[0,1,0]);
  // -Y
  push([x0,y0,z0],[x1,y0,z0],[x1,y0,z1],[0,-1,0]);
  push([x0,y0,z0],[x1,y0,z1],[x0,y0,z1],[0,-1,0]);
}

function buildPillarGeometry() {
  const verts = [];
  // Main slim white/slate vertical shaft (extends -0.45m below ground so sloped hills never float)
  addBox(verts, 0, (PILLAR_HEIGHT - 0.45) * 0.5, 0, 0.11, (PILLAR_HEIGHT + 0.45) * 0.5, 0.11, 0.0);
  // Subtle base foot
  addBox(verts, 0, 0.05, 0, 0.20, 0.14, 0.20, 0.0);
  // 3 glowing insulator rings matching the reference image
  for (const ny of NODE_HEIGHTS) {
    addBox(verts, 0, ny, 0, 0.155, 0.09, 0.155, 1.0);
  }
  return new Float32Array(verts);
}

// Fast deterministic hash for crackling lightning jitter
function jitterHash(a, b, c) {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

export class FenceSystem {
  constructor(gl, noise, sunDir) {
    this.gl = gl;
    this.noise = noise;
    this.sunDir = sunDir;
    this.maxLinkDist = MAX_LINK_DIST;

    this.pillars = [];   // { id, pos: [x,y,z], model }
    this.segments = [];  // { a: idx, b: idx }
    this.lastPillarIdx = -1;

    // 1. Pillar mesh
    this.pillarProgram = createProgram(gl, PILLAR_VERT, PILLAR_FRAG);
    this.pillarUniforms = getUniforms(gl, this.pillarProgram, [
      'uViewProj', 'uModel', 'uSunDir', 'uNightMix', 'uIsSelected',
    ]);
    const pData = buildPillarGeometry();
    this.pillarVertCount = pData.length / 7;
    this.pillarVao = gl.createVertexArray();
    gl.bindVertexArray(this.pillarVao);
    const pBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);

    // 2. Dynamic electric lightning arcs buffer (triangles for thick glowing ribbons)
    this.arcProgram = createProgram(gl, ARC_VERT, ARC_FRAG);
    this.arcUniforms = getUniforms(gl, this.arcProgram, ['uViewProj']);
    this.arcVerts = [];
    this.maxArcFloats = 160000;
    this.arcData = new Float32Array(this.maxArcFloats);
    this.arcVao = gl.createVertexArray();
    gl.bindVertexArray(this.arcVao);
    this.arcBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.arcBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.arcData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 28, 24);

    gl.bindVertexArray(null);
  }

  setNoise(noise) {
    this.noise = noise;
    this.clear();
  }

  clear() {
    this.pillars = [];
    this.segments = [];
    this.lastPillarIdx = -1;
  }

  _dist2D(a, b) {
    return Math.hypot(a[0] - b[0], a[2] - b[2]);
  }

  _hasSegment(idxA, idxB) {
    return this.segments.some(
      (s) => (s.a === idxA && s.b === idxB) || (s.a === idxB && s.b === idxA)
    );
  }

  // Returns the pillar index to extend from: prefers the last planted pillar if within 10m,
  // otherwise falls back to the nearest existing pillar within 10m.
  _findLinkCandidate(pos) {
    if (this.pillars.length === 0) return { idx: -1, dist: Infinity };

    if (this.lastPillarIdx >= 0 && this.lastPillarIdx < this.pillars.length) {
      const dLast = this._dist2D(pos, this.pillars[this.lastPillarIdx].pos);
      if (dLast <= this.maxLinkDist) {
        return { idx: this.lastPillarIdx, dist: dLast };
      }
    }

    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < this.pillars.length; i++) {
      const d = this._dist2D(pos, this.pillars[i].pos);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    return bestDist <= this.maxLinkDist
      ? { idx: bestIdx, dist: bestDist }
      : { idx: -1, dist: bestDist };
  }

  // Status summary for HUD feedback
  getStatus(roverPos) {
    if (this.pillars.length === 0) {
      return {
        label: 'FENCE READY · PLANT 1ST PILLAR',
        linked: false,
        count: this.pillars.length,
        segments: this.segments.length,
      };
    }
    const cand = this._findLinkCandidate(roverPos);
    if (cand.idx >= 0) {
      if (cand.dist < 1.1) {
        return {
          label: `TOO CLOSE (${cand.dist.toFixed(1)}m)`,
          linked: true,
          count: this.pillars.length,
          segments: this.segments.length,
        };
      }
      return {
        label: `EXTEND READY · ${cand.dist.toFixed(1)}m`,
        linked: true,
        count: this.pillars.length,
        segments: this.segments.length,
      };
    }
    return {
      label: `NEW ANCHOR (${cand.dist.toFixed(1)}m > 30m)`,
      linked: false,
      count: this.pillars.length,
      segments: this.segments.length,
    };
  }

  // Plant a pillar at the rover's current position following the 10m link rule
  plantPillar(roverPos) {
    const x = roverPos[0];
    const z = roverPos[2];
    const y = this.noise.sampleTerrain(x, z).height;
    const newPos = [x, y, z];

    // Prevent stacking on top of an existing pillar
    for (let i = 0; i < this.pillars.length; i++) {
      const d = this._dist2D(newPos, this.pillars[i].pos);
      if (d < 1.1) {
        // Re-select this pillar as the active anchor to extend from
        this.lastPillarIdx = i;
        return { action: 'reselected', pillarCount: this.pillars.length, segmentCount: this.segments.length };
      }
    }

    const cand = this._findLinkCandidate(newPos);
    const newIdx = this.pillars.length;
    const model = mat4Create();
    mat4ComposeYXZ(model, newPos, 0, 0, 0, 1.0);
    this.pillars.push({ id: newIdx, pos: newPos, model });

    let linkedCount = 0;
    if (cand.idx >= 0) {
      this.segments.push({ a: cand.idx, b: newIdx });
      linkedCount++;

      // Also automatically close a loop if another existing pillar (e.g. start of fence) is within 10m!
      for (let i = 0; i < newIdx; i++) {
        if (i === cand.idx) continue;
        if (this._dist2D(newPos, this.pillars[i].pos) <= this.maxLinkDist && !this._hasSegment(i, newIdx)) {
          this.segments.push({ a: i, b: newIdx });
          linkedCount++;
          break; // Close cleanly to one neighbor per plant
        }
      }
    }

    this.lastPillarIdx = newIdx;
    return {
      action: linkedCount > 0 ? 'linked' : 'anchor',
      linkedCount,
      pillarCount: this.pillars.length,
      segmentCount: this.segments.length,
    };
  }

  _pushQuadRibbon(p0, p1, halfW, color, alpha, upHint = [0, 1, 0]) {
    const out = this.arcVerts;
    if (out.length + 42 > this.maxArcFloats) return;

    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const dz = p1[2] - p0[2];
    let sx = dy * upHint[2] - dz * upHint[1];
    let sy = dz * upHint[0] - dx * upHint[2];
    let sz = dx * upHint[1] - dy * upHint[0];
    const slen = Math.hypot(sx, sy, sz);
    if (slen < 0.0001) {
      sx = 1; sy = 0; sz = 0;
    } else {
      sx = (sx / slen) * halfW;
      sy = (sy / slen) * halfW;
      sz = (sz / slen) * halfW;
    }

    const a = [p0[0] - sx, p0[1] - sy, p0[2] - sz];
    const b = [p0[0] + sx, p0[1] + sy, p0[2] + sz];
    const c = [p1[0] + sx, p1[1] + sy, p1[2] + sz];
    const d = [p1[0] - sx, p1[1] - sy, p1[2] - sz];

    const pushV = (p) => out.push(p[0], p[1], p[2], color[0], color[1], color[2], alpha);
    pushV(a); pushV(b); pushV(c);
    pushV(a); pushV(c); pushV(d);
  }

  _emitLightningStrand(start, end, time, seed, amp, segments, colorCore, colorHalo, alphaMul = 1.0) {
    const stepT = Math.floor(time * 14.0);
    const pts = [];
    const ptsAlt = [];

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const envelope = Math.sin(t * Math.PI); // pinned firmly at both insulator nodes
      const bx = start[0] + (end[0] - start[0]) * t;
      const by = start[1] + (end[1] - start[1]) * t;
      const bz = start[2] + (end[2] - start[2]) * t;

      const j1 = (jitterHash(i, stepT, seed) - 0.5) * 2.0 * amp * envelope;
      const j2 = (jitterHash(i + 19, stepT + 3, seed * 1.7) - 0.5) * 2.0 * amp * 0.72 * envelope;

      // Smooth perpendicular wobble across X/Z and Y
      const lenXZ = Math.hypot(end[0] - start[0], end[2] - start[2]) || 1;
      const px = -(end[2] - start[2]) / lenXZ;
      const pz = (end[0] - start[0]) / lenXZ;

      pts.push([bx + px * j2, by + j1, bz + pz * j2]);

      const a1 = (jitterHash(i + 41, stepT + 7, seed * 2.3) - 0.5) * 2.0 * amp * 1.25 * envelope;
      const a2 = (jitterHash(i + 67, stepT + 11, seed * 3.1) - 0.5) * 2.0 * amp * 0.85 * envelope;
      ptsAlt.push([bx + px * a2, by + a1, bz + pz * a2]);
    }

    for (let i = 0; i < segments; i++) {
      // Main bright core lightning ribbon (crossed vertical & horizontal for full 3D look)
      this._pushQuadRibbon(pts[i], pts[i + 1], 0.085, colorHalo, 0.34 * alphaMul, [0, 1, 0]);
      this._pushQuadRibbon(pts[i], pts[i + 1], 0.036, colorCore, 0.96 * alphaMul, [0, 1, 0]);
      this._pushQuadRibbon(pts[i], pts[i + 1], 0.036, colorCore, 0.82 * alphaMul, [1, 0, 0]);

      // Secondary thinner crackling arc wrapping the main strand (exact reference feel!)
      this._pushQuadRibbon(ptsAlt[i], ptsAlt[i + 1], 0.022, colorHalo, 0.68 * alphaMul, [0, 1, 0]);
    }
  }

  render(viewProj, time, nightMix, isRoverMode, roverPos) {
    if (this.pillars.length === 0) return;
    const gl = this.gl;

    // 1. Render all planted pillars
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.pillarProgram);
    gl.uniformMatrix4fv(this.pillarUniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.pillarUniforms.uSunDir, this.sunDir);
    gl.uniform1f(this.pillarUniforms.uNightMix, nightMix);

    gl.bindVertexArray(this.pillarVao);
    for (let i = 0; i < this.pillars.length; i++) {
      const p = this.pillars[i];
      gl.uniformMatrix4fv(this.pillarUniforms.uModel, false, p.model);
      gl.uniform1f(this.pillarUniforms.uIsSelected, i === this.lastPillarIdx && isRoverMode ? 1.0 : 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, this.pillarVertCount);
    }

    // 2. Build dynamic crackling lightning arcs
    this.arcVerts.length = 0;

    // Reference palette: top aqua-cyan, middle periwinkle-blue, bottom cyan-mint
    const strandColors = [
      { core: [0.68, 1.05, 1.05], halo: [0.16, 0.90, 0.86] },
      { core: [0.76, 0.92, 1.25], halo: [0.24, 0.56, 1.15] },
      { core: [0.66, 1.08, 1.02], halo: [0.16, 0.88, 0.96] },
    ];

    const nightBoost = 1.0 + nightMix * 0.45;

    for (let si = 0; si < this.segments.length; si++) {
      const seg = this.segments[si];
      const pa = this.pillars[seg.a].pos;
      const pb = this.pillars[seg.b].pos;
      for (let k = 0; k < NODE_HEIGHTS.length; k++) {
        const ny = NODE_HEIGHTS[k];
        const col = strandColors[k];
        this._emitLightningStrand(
          [pa[0], pa[1] + ny, pa[2]],
          [pb[0], pb[1] + ny, pb[2]],
          time,
          si * 7.3 + k * 2.9,
          0.24,
          18,
          [col.core[0] * nightBoost, col.core[1] * nightBoost, col.core[2] * nightBoost],
          col.halo,
          1.0
        );
      }
    }

    // Tiny crackling top-of-pillar spark arcs (matches reference image tips!)
    for (let i = 0; i < this.pillars.length; i++) {
      const p = this.pillars[i].pos;
      const tipA = [p[0] - 0.14, p[1] + PILLAR_HEIGHT - 0.06, p[2]];
      const tipB = [p[0] + 0.16, p[1] + PILLAR_HEIGHT + 0.12, p[2]];
      this._emitLightningStrand(
        tipA,
        tipB,
        time + i * 0.37,
        i * 11.1 + 4.2,
        0.18,
        5,
        [0.65 * nightBoost, 1.02 * nightBoost, 1.15 * nightBoost],
        [0.20, 0.82, 0.96],
        0.85
      );
    }

    // Subtle live preview connection when driving Rover within 10m of a pillar
    if (isRoverMode) {
      const cand = this._findLinkCandidate(roverPos);
      if (cand.idx >= 0 && cand.dist >= 1.1) {
        const pa = this.pillars[cand.idx].pos;
        const previewEnd = [roverPos[0], roverPos[1] + 1.5, roverPos[2]];
        this._emitLightningStrand(
          [pa[0], pa[1] + NODE_HEIGHTS[1], pa[2]],
          previewEnd,
          time,
          99.4,
          0.11,
          8,
          [0.42, 0.96, 0.92],
          [0.14, 0.72, 0.88],
          0.42
        );
      }
    }

    if (this.arcVerts.length > 0) {
      const count = this.arcVerts.length;
      for (let i = 0; i < count; i++) {
        this.arcData[i] = this.arcVerts[i];
      }

      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);

      gl.useProgram(this.arcProgram);
      gl.uniformMatrix4fv(this.arcUniforms.uViewProj, false, viewProj);
      gl.bindVertexArray(this.arcVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.arcBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.arcData.subarray(0, count));
      gl.drawArrays(gl.TRIANGLES, 0, count / 7);

      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
    }

    gl.bindVertexArray(null);
  }
}
