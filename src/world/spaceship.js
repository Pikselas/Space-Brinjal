// Low-poly angular wedge spaceship with custom procedural Sci-Fi barycentric border shader,
// recessed twin engine housings, animated plasma exhaust plumes, and spark trail particles.

import { createProgram, getUniforms } from '../gl/glUtils.js';
import { mat4ComposeYXZ, mat4Create, vec3Cross, vec3Normalize, vec3Sub } from '../math/mat4.js';

const SHIP_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aBary;
layout(location = 3) in float aEdgeMask; // 1.0 = highlight edge border, 0.0 = interior seam

uniform mat4 uViewProj;
uniform mat4 uModel;

out vec3 vNormal;
out vec3 vWorldPos;
out vec3 vBary;
out float vEdgeMask;
out vec3 vLocalPos;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vLocalPos = aPos;
  vNormal = normalize(mat3(uModel) * aNormal);
  vBary = aBary;
  vEdgeMask = aEdgeMask;
  gl_Position = uViewProj * wp;
}`;

const SHIP_FRAG = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorldPos;
in vec3 vBary;
in float vEdgeMask;
in vec3 vLocalPos;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uBoost;
uniform float uNightMix;
uniform vec3 uTrimColor;
uniform vec3 uRimColor;

out vec4 fragColor;

float edgeFactor(vec3 bary, float widthPx) {
  vec3 d = fwidth(bary);
  vec3 a3 = smoothstep(vec3(0.0), d * widthPx, bary);
  return 1.0 - min(min(a3.x, a3.y), a3.z);
}

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uCamPos - vWorldPos);
  vec3 l = normalize(uSunDir);

  // Glossy dark navy faceted hull panels matching the close-up reference:
  // Deep obsidian-blue in shadow, rich cobalt mid-facets, crisp warm-silver sunlit sheen
  float diff = max(dot(n, l), 0.0);
  float hemi = n.y * 0.5 + 0.5;
  float spec = pow(max(dot(reflect(-l, n), v), 0.0), 42.0);
  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);

  vec3 hullShadow = vec3(0.012, 0.025, 0.068);
  vec3 hullNavy   = vec3(0.042, 0.098, 0.245);
  vec3 hullCobalt = vec3(0.082, 0.205, 0.440);
  vec3 sunTint    = mix(vec3(0.76, 0.72, 0.74), vec3(0.24, 0.52, 0.85), uNightMix);

  vec3 hull = mix(hullShadow, hullNavy, hemi * 0.70 + diff * 0.30);
  hull = mix(hull, hullCobalt, fresnel * 0.58);
  // Crisp warm-lavender sunlit facet reflection like the right top plates in reference
  float facetSun = smoothstep(0.22, 0.82, diff) * smoothstep(0.05, 0.75, n.y);
  hull = mix(hull, sunTint * 0.62, facetSun * (1.0 - uNightMix * 0.68));
  hull += vec3(0.90, 0.94, 1.0) * spec * 0.32;

  // Keep hull sleek and readable at night
  hull *= mix(1.0, 0.62, uNightMix);

  // Razor-sharp, restrained Sci-Fi border lines (no overblown neon wash)
  float coreEdge = edgeFactor(vBary, 1.25);
  float tightGlow = edgeFactor(vBary, 2.75);

  float pulse = 0.96 + 0.06 * sin(uTime * 2.6 - vLocalPos.z * 1.2) + uBoost * 0.22;
  vec3 blueRim  = uRimColor;
  vec3 cyanLine = uTrimColor;
  vec3 iceCore  = mix(uTrimColor, vec3(1.0), 0.55);

  // Crisp trim line calibrated right below/at bloom threshold so facets stay razor sharp
  vec3 edgeColor = blueRim * tightGlow * 0.36
                 + mix(cyanLine, iceCore, 0.52) * coreEdge * 0.92;

  vec3 finalCol = mix(hull, hull * 0.35 + edgeColor * pulse, clamp(coreEdge * 0.95 + tightGlow * 0.32, 0.0, 1.0) * vEdgeMask);
  // Add only a subtle extra lift on the core line so it reads cleanly against dark facets
  finalCol += cyanLine * coreEdge * vEdgeMask * 0.22 * pulse;

  fragColor = vec4(finalCol, 1.0);
}`;

const PLUME_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aAxial; // 0 at nozzle, 1 at tail tip
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform float uLengthScale;
uniform float uTime;
out float vAxial;
void main() {
  vec3 p = aPos;
  p.z *= uLengthScale * (0.94 + 0.08 * sin(uTime * 46.0 + aPos.x * 13.0));
  p.x *= mix(1.0, 0.35 + 0.15 * uLengthScale, aAxial);
  p.y *= mix(1.0, 0.35 + 0.15 * uLengthScale, aAxial);
  vAxial = aAxial;
  gl_Position = uViewProj * (uModel * vec4(p, 1.0));
}`;

const PLUME_FRAG = `#version 300 es
precision highp float;
in float vAxial;
uniform float uBoost;
out vec4 fragColor;
void main() {
  float fade = pow(1.0 - clamp(vAxial, 0.0, 1.0), 1.6);
  vec3 core = vec3(1.8, 2.0, 2.2);
  vec3 cyan = vec3(0.28, 0.85, 1.45);
  vec3 violet = vec3(0.62, 0.38, 1.15);
  vec3 col = mix(core, cyan, smoothstep(0.0, 0.42, vAxial));
  col = mix(col, violet, smoothstep(0.45, 0.98, vAxial));
  col *= (1.0 + uBoost * 0.55);
  fragColor = vec4(col, fade * 0.92);
}`;

const NOZZLE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aIsCore;
uniform mat4 uViewProj;
uniform mat4 uModel;
out float vIsCore;
void main() {
  vIsCore = aIsCore;
  gl_Position = uViewProj * (uModel * vec4(aPos, 1.0));
}`;

const NOZZLE_FRAG = `#version 300 es
precision highp float;
in float vIsCore;
uniform float uBoost;
out vec4 fragColor;
void main() {
  if (vIsCore > 0.5) {
    vec3 glow = vec3(1.5, 1.85, 2.15) * (1.0 + uBoost * 0.6);
    fragColor = vec4(glow, 1.0);
  } else {
    fragColor = vec4(0.06, 0.08, 0.14, 1.0);
  }
}`;

const SPARK_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aLife;
layout(location = 2) in float aSize;
uniform mat4 uViewProj;
uniform float uPixelRatio;
out float vLife;
void main() {
  gl_Position = uViewProj * vec4(aPos, 1.0);
  gl_PointSize = aSize * aLife * uPixelRatio * 42.0 / max(gl_Position.w, 1.0);
  vLife = aLife;
}`;

const SPARK_FRAG = `#version 300 es
precision highp float;
in float vLife;
out vec4 fragColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float a = smoothstep(1.0, 0.1, d) * vLife;
  vec3 col = mix(vec3(0.95, 0.55, 0.68), vec3(0.85, 1.4, 2.0), vLife);
  fragColor = vec4(col, a);
}`;

function pushTriBary(out, a, b, c, edgeMask = 1.0) {
  const ab = vec3Sub(b, a);
  const ac = vec3Sub(c, a);
  const n = vec3Normalize(vec3Cross(ab, ac));
  const barys = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const verts = [a, b, c];
  for (let i = 0; i < 3; i++) {
    out.push(
      verts[i][0], verts[i][1], verts[i][2],
      n[0], n[1], n[2],
      barys[i][0], barys[i][1], barys[i][2],
      edgeMask
    );
  }
}

// Angular diamond/wedge hull matching the exact close-up reference silhouette:
// Forward = -Z, Rear = +Z, Up = +Y, Right = +X.
function buildSpaceshipHull() {
  const verts = [];

  // Key silhouette vertices
  const nose      = [ 0.00,  0.08, -4.55];
  const prowL     = [-1.05,  1.65, -1.75];
  const prowR     = [ 1.05,  1.65, -1.75];
  const ridgeMidL = [-0.62,  1.92, -0.55];
  const ridgeMidR = [ 0.62,  1.92, -0.55];
  const deckTopL  = [-1.02,  1.58,  1.45];
  const deckTopR  = [ 1.02,  1.58,  1.45];

  const rearTopL  = [-1.25,  1.12,  2.35];
  const rearTopR  = [ 1.25,  1.12,  2.35];
  const rearBotL  = [-1.30, -0.68,  2.35];
  const rearBotR  = [ 1.30, -0.68,  2.35];

  const shoulderL = [-2.25,  0.55,  1.55];
  const shoulderR = [ 2.25,  0.55,  1.55];
  const wingTipL  = [-4.15,  0.10,  1.80];
  const wingTipR  = [ 4.15,  0.10,  1.80];
  const wingLowL  = [-3.85, -0.25,  2.20];
  const wingLowR  = [ 3.85, -0.25,  2.20];

  const sideMidL  = [-2.35,  0.72, -0.55];
  const sideMidR  = [ 2.35,  0.72, -0.55];
  const bellyCtr  = [ 0.00, -0.78, -0.45];

  // Top flat-ish trapezoidal dorsal canopy & spine
  pushTriBary(verts, nose, prowR, prowL);
  pushTriBary(verts, prowL, ridgeMidR, ridgeMidL);
  pushTriBary(verts, prowL, prowR, ridgeMidR);
  pushTriBary(verts, ridgeMidL, deckTopR, deckTopL);
  pushTriBary(verts, ridgeMidL, ridgeMidR, deckTopR);
  pushTriBary(verts, deckTopL, rearTopR, rearTopL);
  pushTriBary(verts, deckTopL, deckTopR, rearTopR);

  // Left sleek glossy flanks
  pushTriBary(verts, nose, prowL, sideMidL);
  pushTriBary(verts, prowL, ridgeMidL, sideMidL);
  pushTriBary(verts, ridgeMidL, deckTopL, shoulderL);
  pushTriBary(verts, ridgeMidL, shoulderL, sideMidL);
  pushTriBary(verts, nose, sideMidL, wingTipL);
  pushTriBary(verts, sideMidL, shoulderL, wingTipL);
  pushTriBary(verts, deckTopL, rearTopL, shoulderL);
  pushTriBary(verts, shoulderL, rearTopL, wingTipL);

  // Right sleek glossy flanks (mirror)
  pushTriBary(verts, nose, sideMidR, prowR);
  pushTriBary(verts, prowR, sideMidR, ridgeMidR);
  pushTriBary(verts, ridgeMidR, shoulderR, deckTopR);
  pushTriBary(verts, ridgeMidR, sideMidR, shoulderR);
  pushTriBary(verts, nose, wingTipR, sideMidR);
  pushTriBary(verts, sideMidR, wingTipR, shoulderR);
  pushTriBary(verts, deckTopR, shoulderR, rearTopR);
  pushTriBary(verts, shoulderR, wingTipR, rearTopR);

  // Center rectangular engine bay (clean flat stern frame, no distracting center diagonal seam)
  pushTriBary(verts, rearTopL, rearTopR, rearBotR, 0.55);
  pushTriBary(verts, rearTopL, rearBotR, rearBotL, 0.55);

  // Flanking left & right triangular wing pod rear faces
  pushTriBary(verts, wingTipL, rearTopL, rearBotL);
  pushTriBary(verts, wingTipL, rearBotL, wingLowL);
  pushTriBary(verts, rearTopR, wingTipR, rearBotR);
  pushTriBary(verts, wingTipR, wingLowR, rearBotR);

  // Inset triangular cyan border panels inside left & right wing pods (signature detail from close-up!)
  const inL0 = [-1.62,  0.58, 2.38];
  const inL1 = [-1.62, -0.44, 2.38];
  const inL2 = [-3.32, -0.10, 2.26];
  pushTriBary(verts, inL2, inL0, inL1, 1.05);

  const inR0 = [ 1.62,  0.58, 2.38];
  const inR1 = [ 1.62, -0.44, 2.38];
  const inR2 = [ 3.32, -0.10, 2.26];
  pushTriBary(verts, inR0, inR2, inR1, 1.05);

  // Clean outer cyan border frame around the center engine bay
  // (Rendered via two very subtle bevel strips along top/bottom)
  pushTriBary(verts, rearTopL, rearTopR, [rearTopR[0], rearTopR[1] - 0.04, 2.36], 1.0);
  pushTriBary(verts, rearBotL, [rearBotR[0], rearBotR[1] + 0.04, 2.36], rearBotR, 1.0);

  // Belly plates closing the hull cleanly
  pushTriBary(verts, nose, bellyCtr, wingTipR);
  pushTriBary(verts, nose, wingTipL, bellyCtr);
  pushTriBary(verts, wingTipL, wingLowL, bellyCtr);
  pushTriBary(verts, wingTipR, bellyCtr, wingLowR);
  pushTriBary(verts, wingLowL, rearBotL, bellyCtr);
  pushTriBary(verts, wingLowR, bellyCtr, rearBotR);
  pushTriBary(verts, bellyCtr, rearBotL, rearBotR);

  return new Float32Array(verts);
}

function buildThrusterHousings() {
  const verts = [];
  const addBox = (cx, cy, cz, hx, hy, hz, isCore) => {
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    const f = [
      // +Z (facing camera)
      [x0,y0,z1],[x1,y0,z1],[x1,y1,z1], [x0,y0,z1],[x1,y1,z1],[x0,y1,z1],
      // -Z
      [x1,y0,z0],[x0,y0,z0],[x0,y1,z0], [x1,y0,z0],[x0,y1,z0],[x1,y1,z0],
      // +X
      [x1,y0,z1],[x1,y0,z0],[x1,y1,z0], [x1,y0,z1],[x1,y1,z0],[x1,y1,z1],
      // -X
      [x0,y0,z0],[x0,y0,z1],[x0,y1,z1], [x0,y0,z0],[x0,y1,z1],[x0,y1,z0],
      // +Y
      [x0,y1,z1],[x1,y1,z1],[x1,y1,z0], [x0,y1,z1],[x1,y1,z0],[x0,y1,z0],
      // -Y
      [x0,y0,z0],[x1,y0,z0],[x1,y0,z1], [x0,y0,z0],[x1,y0,z1],[x0,y0,z1],
    ];
    for (const p of f) verts.push(p[0], p[1], p[2], isCore);
  };

  // Chunky dark charcoal-navy square thruster housings matching close-up reference
  addBox(-0.62, 0.16, 2.48, 0.42, 0.36, 0.24, 0.0);
  addBox( 0.62, 0.16, 2.48, 0.42, 0.36, 0.24, 0.0);
  // Crisp glowing thruster cores recessed inside each housing
  addBox(-0.62, 0.16, 2.66, 0.22, 0.16, 0.08, 1.0);
  addBox( 0.62, 0.16, 2.66, 0.22, 0.16, 0.08, 1.0);

  return new Float32Array(verts);
}

function buildExhaustPlumes() {
  const verts = [];
  const addCone = (cx, cy, zStart, length, rBase, sides = 8) => {
    const tip = [cx, cy, zStart + length];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * rBase, cy + Math.sin(a0) * rBase, zStart];
      const p1 = [cx + Math.cos(a1) * rBase, cy + Math.sin(a1) * rBase, zStart];
      verts.push(p0[0], p0[1], p0[2], 0.0);
      verts.push(p1[0], p1[1], p1[2], 0.0);
      verts.push(tip[0], tip[1], tip[2], 1.0);
    }
  };
  addCone(-0.62, 0.16, 2.70, 2.35, 0.22);
  addCone( 0.62, 0.16, 2.70, 2.35, 0.22);
  return new Float32Array(verts);
}

export class Spaceship {
  constructor(gl, sunDir) {
    this.gl = gl;
    this.sunDir = sunDir;

    // 1. Hull program (barycentric sci-fi border shader)
    this.hullProgram = createProgram(gl, SHIP_VERT, SHIP_FRAG);
    this.hullUniforms = getUniforms(gl, this.hullProgram, [
      'uViewProj', 'uModel', 'uCamPos', 'uSunDir', 'uTime', 'uBoost', 'uNightMix', 'uTrimColor', 'uRimColor',
    ]);
    const hullData = buildSpaceshipHull();
    this.hullVertCount = hullData.length / 10;
    this.hullVao = gl.createVertexArray();
    gl.bindVertexArray(this.hullVao);
    const hullBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, hullBuf);
    gl.bufferData(gl.ARRAY_BUFFER, hullData, gl.STATIC_DRAW);
    const stride = 10 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 6 * 4);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 9 * 4);

    // 2. Twin thruster housings + glowing cores
    this.nozzleProgram = createProgram(gl, NOZZLE_VERT, NOZZLE_FRAG);
    this.nozzleUniforms = getUniforms(gl, this.nozzleProgram, ['uViewProj', 'uModel', 'uBoost']);
    const nozzleData = buildThrusterHousings();
    this.nozzleVertCount = nozzleData.length / 4;
    this.nozzleVao = gl.createVertexArray();
    gl.bindVertexArray(this.nozzleVao);
    const nozzleBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nozzleBuf);
    gl.bufferData(gl.ARRAY_BUFFER, nozzleData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);

    // 3. Exhaust plumes
    this.plumeProgram = createProgram(gl, PLUME_VERT, PLUME_FRAG);
    this.plumeUniforms = getUniforms(gl, this.plumeProgram, ['uViewProj', 'uModel', 'uLengthScale', 'uTime', 'uBoost']);
    const plumeData = buildExhaustPlumes();
    this.plumeVertCount = plumeData.length / 4;
    this.plumeVao = gl.createVertexArray();
    gl.bindVertexArray(this.plumeVao);
    const plumeBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, plumeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, plumeData, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);

    // 4. World-space thruster spark/ember particles
    this.sparkProgram = createProgram(gl, SPARK_VERT, SPARK_FRAG);
    this.sparkUniforms = getUniforms(gl, this.sparkProgram, ['uViewProj', 'uPixelRatio']);
    this.maxSparks = 72;
    this.sparks = [];
    this.sparkData = new Float32Array(this.maxSparks * 5);
    this.sparkVao = gl.createVertexArray();
    gl.bindVertexArray(this.sparkVao);
    this.sparkBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.sparkData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);

    gl.bindVertexArray(null);

    this.model = mat4Create();
    this.spawnTimer = 0;
  }

  _transformPoint(local) {
    const m = this.model;
    return [
      m[0] * local[0] + m[4] * local[1] + m[8] * local[2] + m[12],
      m[1] * local[0] + m[5] * local[1] + m[9] * local[2] + m[13],
      m[2] * local[0] + m[6] * local[1] + m[10] * local[2] + m[14],
    ];
  }

  _transformDir(local) {
    const m = this.model;
    return vec3Normalize([
      m[0] * local[0] + m[4] * local[1] + m[8] * local[2],
      m[1] * local[0] + m[5] * local[1] + m[9] * local[2],
      m[2] * local[0] + m[6] * local[1] + m[10] * local[2],
    ]);
  }

  update(dt, state) {
    mat4ComposeYXZ(this.model, state.pos, state.yaw, state.pitch, state.roll, 1.0);

    // Emit thruster sparks
    const rate = 22 + state.throttle * 26 + state.boost * 45;
    this.spawnTimer += dt * rate;
    const backDir = this._transformDir([0, 0, 1]);
    while (this.spawnTimer >= 1.0) {
      this.spawnTimer -= 1.0;
      const engine = Math.random() < 0.5 ? [-0.62, 0.16, 2.78] : [0.62, 0.16, 2.78];
      const worldP = this._transformPoint([
        engine[0] + (Math.random() - 0.5) * 0.28,
        engine[1] + (Math.random() - 0.5) * 0.22,
        engine[2],
      ]);
      const spd = 8.0 + Math.random() * 14.0 + state.boost * 18.0;
      this.sparks.push({
        x: worldP[0], y: worldP[1], z: worldP[2],
        vx: backDir[0] * spd + (Math.random() - 0.5) * 3.0,
        vy: backDir[1] * spd + (Math.random() - 0.5) * 3.0,
        vz: backDir[2] * spd + (Math.random() - 0.5) * 3.0,
        life: 1.0,
        decay: 1.4 + Math.random() * 1.4,
        size: 3.0 + Math.random() * 4.5,
      });
      if (this.sparks.length > this.maxSparks) this.sparks.shift();
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.life -= s.decay * dt;
      if (s.life <= 0) this.sparks.splice(i, 1);
    }

    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      const o = i * 5;
      this.sparkData[o] = s.x;
      this.sparkData[o + 1] = s.y;
      this.sparkData[o + 2] = s.z;
      this.sparkData[o + 3] = Math.max(0, s.life);
      this.sparkData[o + 4] = s.size;
    }
  }

  render(viewProj, camPos, time, state, pixelRatio, nightMix = 0) {
    const gl = this.gl;
    const rim = [
      0.08 * (1 - nightMix) + 0.06 * nightMix,
      0.48 * (1 - nightMix) + 0.56 * nightMix,
      0.96 * (1 - nightMix) + 1.05 * nightMix,
    ];
    const trim = [
      0.30 * (1 - nightMix) + 0.20 * nightMix,
      0.92 * (1 - nightMix) + 0.96 * nightMix,
      1.00 * (1 - nightMix) + 0.82 * nightMix,
    ];
    this.renderInstance(viewProj, camPos, time, this.model, state.throttle, state.boost, nightMix, trim, rim);

    // 4. World-space sparks (player ship)
    if (this.sparks.length > 0) {
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.useProgram(this.sparkProgram);
      gl.uniformMatrix4fv(this.sparkUniforms.uViewProj, false, viewProj);
      gl.uniform1f(this.sparkUniforms.uPixelRatio, pixelRatio);
      gl.bindVertexArray(this.sparkVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.sparkBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sparkData.subarray(0, this.sparks.length * 5));
      gl.drawArrays(gl.POINTS, 0, this.sparks.length);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
    }

    gl.bindVertexArray(null);
  }

  // Reusable GPU draw helper for autonomous AI spaceships with custom line colors
  renderInstance(viewProj, camPos, time, model, throttle, boost, nightMix, trimColor, rimColor) {
    const gl = this.gl;

    // 1. Main faceted hull with custom barycentric Sci-Fi border shader
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.useProgram(this.hullProgram);
    gl.uniformMatrix4fv(this.hullUniforms.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(this.hullUniforms.uModel, false, model);
    gl.uniform3fv(this.hullUniforms.uCamPos, camPos);
    gl.uniform3fv(this.hullUniforms.uSunDir, this.sunDir);
    gl.uniform1f(this.hullUniforms.uTime, time);
    gl.uniform1f(this.hullUniforms.uBoost, boost);
    gl.uniform1f(this.hullUniforms.uNightMix, nightMix);
    gl.uniform3fv(this.hullUniforms.uTrimColor, trimColor);
    gl.uniform3fv(this.hullUniforms.uRimColor, rimColor);
    gl.bindVertexArray(this.hullVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.hullVertCount);

    // 2. Twin thruster housings + glowing cores
    gl.useProgram(this.nozzleProgram);
    gl.uniformMatrix4fv(this.nozzleUniforms.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(this.nozzleUniforms.uModel, false, model);
    gl.uniform1f(this.nozzleUniforms.uBoost, boost);
    gl.bindVertexArray(this.nozzleVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.nozzleVertCount);

    // 3. Additive plasma exhaust plumes
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);

    gl.useProgram(this.plumeProgram);
    gl.uniformMatrix4fv(this.plumeUniforms.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(this.plumeUniforms.uModel, false, model);
    gl.uniform1f(this.plumeUniforms.uLengthScale, 0.72 + throttle * 0.55 + boost * 1.15);
    gl.uniform1f(this.plumeUniforms.uTime, time);
    gl.uniform1f(this.plumeUniforms.uBoost, boost);
    gl.bindVertexArray(this.plumeVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.plumeVertCount);

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
  }
}
