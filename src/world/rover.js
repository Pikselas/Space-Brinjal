// Low-poly 6-wheel space rover (matched to Image 1) with custom Tron Yellow/Amber line shader
// (matched to Image 2). Wheels spin proportionally to speed and front pair steers.

import { createProgram, getUniforms } from '../gl/glUtils.js';
import { mat4ComposeYXZ, mat4Create, mat4Multiply, mat4RotateAxis, mat4Translate, vec3Cross, vec3Normalize, vec3Sub } from '../math/mat4.js';

const ROVER_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aBary;
layout(location = 3) in float aEdgeMask; // 1.0 = yellow Tron seam, 0.4 = subtle trim
layout(location = 4) in float aMatId;    // 0 = matte dark armor, 1 = light panel/mast, 2 = amber rim/ring

uniform mat4 uViewProj;
uniform mat4 uModel;

out vec3 vNormal;
out vec3 vWorldPos;
out vec3 vBary;
out float vEdgeMask;
out float vMatId;
out vec3 vLocalPos;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vLocalPos = aPos;
  vNormal = normalize(mat3(uModel) * aNormal);
  vBary = aBary;
  vEdgeMask = aEdgeMask;
  vMatId = aMatId;
  gl_Position = uViewProj * wp;
}`;

const ROVER_FRAG = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorldPos;
in vec3 vBary;
in float vEdgeMask;
in float vMatId;
in vec3 vLocalPos;

uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uBoost;
uniform float uNightMix;
uniform vec3 uTrimColorA;
uniform vec3 uTrimColorB;
uniform vec3 uAccentColor;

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

  float diff = max(dot(n, l), 0.0);
  float hemi = n.y * 0.5 + 0.5;
  float spec = pow(max(dot(reflect(-l, n), v), 0.0), 32.0);
  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.8);

  // Base material: sleek matte obsidian/charcoal armor + subtle panel contrast
  vec3 armorDark   = vec3(0.032, 0.033, 0.040);
  vec3 armorSlate  = vec3(0.072, 0.075, 0.088);
  vec3 panelLight  = vec3(0.145, 0.148, 0.162);

  vec3 base = vMatId > 0.5 && vMatId < 1.5 ? panelLight : armorDark;
  if (vMatId > 1.5) {
    // Matte accent surfaces (wheel rims, dish edge, collars)
    base = uAccentColor;
  }

  vec3 shaded = mix(base * 0.62, base * 1.28 + armorSlate * 0.16, hemi * 0.68 + diff * 0.38);
  shaded += vec3(1.0, 0.90, 0.78) * spec * 0.08;
  shaded += uAccentColor * fresnel * 0.06;
  shaded *= mix(1.0, 0.68, uNightMix);

  // Matte dual-tone Tron line shader
  float coreEdge  = edgeFactor(vBary, 1.25);
  float tightGlow = edgeFactor(vBary, 2.35);

  float pulse = 0.96 + 0.05 * sin(uTime * 2.4 - vLocalPos.z * 1.2) + uBoost * 0.18;

  // Blend color A & color B lines cleanly across panels and height
  float colorMix = clamp(
    0.5 + 0.5 * sin(vLocalPos.y * 4.2 + vLocalPos.x * 2.6 + vLocalPos.z * 1.8),
    0.0,
    1.0
  );
  vec3 trimCol = mix(uTrimColorA, uTrimColorB, smoothstep(0.18, 0.82, colorMix));
  vec3 rimTint = mix(uTrimColorA, uAccentColor, 0.55);

  // Restrained, matte intensity (minimal bloom bleed)
  vec3 lineCol = rimTint * tightGlow * 0.24
               + trimCol * coreEdge * 0.78;

  vec3 finalCol = mix(shaded, shaded * 0.45 + lineCol * pulse, clamp(coreEdge * 0.94 + tightGlow * 0.26, 0.0, 1.0) * vEdgeMask);

  // Keep wheel rims and collars crisp and matte instead of glowing hot
  if (vMatId > 1.5) {
    vec3 rimBase = mix(uTrimColorA, uAccentColor, 0.48 + 0.22 * hemi);
    finalCol = mix(finalCol, rimBase * (0.76 + 0.12 * uNightMix + uBoost * 0.18), 0.65);
  }

  fragColor = vec4(finalCol, 1.0);
}`;

const DUST_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aLife;
layout(location = 2) in float aSize;
uniform mat4 uViewProj;
uniform float uPixelRatio;
out float vLife;
void main() {
  gl_Position = uViewProj * vec4(aPos, 1.0);
  gl_PointSize = aSize * aLife * uPixelRatio * 46.0 / max(gl_Position.w, 1.0);
  vLife = aLife;
}`;

const DUST_FRAG = `#version 300 es
precision highp float;
in float vLife;
out vec4 fragColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float a = smoothstep(1.0, 0.1, d) * vLife * 0.85;
  vec3 col = mix(vec3(0.95, 0.48, 0.08), vec3(1.15, 0.90, 0.42), vLife);
  fragColor = vec4(col, a);
}`;

function pushTri(out, a, b, c, edgeMask = 1.0, matId = 0.0) {
  const ab = vec3Sub(b, a);
  const ac = vec3Sub(c, a);
  const n = vec3Normalize(vec3Cross(ab, ac));
  const barys = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const pts = [a, b, c];
  for (let i = 0; i < 3; i++) {
    out.push(
      pts[i][0], pts[i][1], pts[i][2],
      n[0], n[1], n[2],
      barys[i][0], barys[i][1], barys[i][2],
      edgeMask,
      matId
    );
  }
}

function addBox(out, cx, cy, cz, hx, hy, hz, edgeMask = 1.0, matId = 0.0) {
  const x0 = cx - hx, x1 = cx + hx;
  const y0 = cy - hy, y1 = cy + hy;
  const z0 = cz - hz, z1 = cz + hz;
  // +Z
  pushTri(out, [x0,y0,z1],[x1,y0,z1],[x1,y1,z1], edgeMask, matId);
  pushTri(out, [x0,y0,z1],[x1,y1,z1],[x0,y1,z1], edgeMask, matId);
  // -Z
  pushTri(out, [x1,y0,z0],[x0,y0,z0],[x0,y1,z0], edgeMask, matId);
  pushTri(out, [x1,y0,z0],[x0,y1,z0],[x1,y1,z0], edgeMask, matId);
  // +X
  pushTri(out, [x1,y0,z1],[x1,y0,z0],[x1,y1,z0], edgeMask, matId);
  pushTri(out, [x1,y0,z1],[x1,y1,z0],[x1,y1,z1], edgeMask, matId);
  // -X
  pushTri(out, [x0,y0,z0],[x0,y0,z1],[x0,y1,z1], edgeMask, matId);
  pushTri(out, [x0,y0,z0],[x0,y1,z1],[x0,y1,z0], edgeMask, matId);
  // +Y
  pushTri(out, [x0,y1,z1],[x1,y1,z1],[x1,y1,z0], edgeMask, matId);
  pushTri(out, [x0,y1,z1],[x1,y1,z0],[x0,y1,z0], edgeMask, matId);
  // -Y
  pushTri(out, [x0,y0,z0],[x1,y0,z0],[x1,y0,z1], edgeMask, matId);
  pushTri(out, [x0,y0,z0],[x1,y0,z1],[x0,y0,z1], edgeMask, matId);
}

// Cylinder oriented along Y axis
function addCylinderY(out, cx, y0, y1, cz, radius, sides = 8, edgeMask = 0.85, matId = 1.0) {
  const cBot = [cx, y0, cz];
  const cTop = [cx, y1, cz];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const b0 = [cx + Math.cos(a0) * radius, y0, cz + Math.sin(a0) * radius];
    const b1 = [cx + Math.cos(a1) * radius, y0, cz + Math.sin(a1) * radius];
    const t0 = [cx + Math.cos(a0) * radius, y1, cz + Math.sin(a0) * radius];
    const t1 = [cx + Math.cos(a1) * radius, y1, cz + Math.sin(a1) * radius];
    pushTri(out, b0, t0, t1, edgeMask, matId);
    pushTri(out, b0, t1, b1, edgeMask, matId);
    pushTri(out, cTop, t1, t0, edgeMask, matId);
    pushTri(out, cBot, b0, b1, edgeMask, matId);
  }
}

// Low-poly space rover chassis (matched to Image 1: Forward = -Z, Up = +Y, Right = +X)
function buildRoverBody() {
  const verts = [];

  // 1. Main boxy body/chassis below the solar deck
  addBox(verts, 0.0, 1.08, 0.05, 0.95, 0.42, 1.28, 0.95, 1.0);
  // Rear angled radiator/equipment block (prominent facing 3rd person camera!)
  addBox(verts, 0.0, 1.48, 1.18, 0.88, 0.36, 0.38, 1.0, 1.0);
  // Amber accent strips along rear equipment housing corners
  addBox(verts, -0.82, 1.48, 1.02, 0.08, 0.34, 0.14, 1.0, 2.0);
  addBox(verts,  0.82, 1.48, 1.02, 0.08, 0.34, 0.14, 1.0, 2.0);

  // 2. Wide flat octagonal solar deck on top (signature rover silhouette from Image 1)
  const deckY0 = 1.46;
  const deckY1 = 1.60;
  const deckRing = [
    [-1.45, -1.35],
    [ 1.45, -1.35],
    [ 2.05, -0.35],
    [ 2.05,  0.72],
    [ 1.18,  1.25],
    [-1.18,  1.25],
    [-2.05,  0.72],
    [-2.05, -0.35],
  ];
  const topC = [0, deckY1, -0.10];
  const botC = [0, deckY0, -0.10];
  for (let i = 0; i < deckRing.length; i++) {
    const p0 = deckRing[i];
    const p1 = deckRing[(i + 1) % deckRing.length];
    const t0 = [p0[0], deckY1, p0[1]];
    const t1 = [p1[0], deckY1, p1[1]];
    const b0 = [p0[0], deckY0, p0[1]];
    const b1 = [p1[0], deckY0, p1[1]];
    // Dark obsidian solar deck top
    pushTri(verts, topC, t1, t0, 1.0, 0.0);
    // Light beveled rim edge around the solar deck
    pushTri(verts, b0, b1, t1, 1.0, 1.0);
    pushTri(verts, b0, t1, t0, 1.0, 1.0);
    // Underside
    pushTri(verts, botC, b0, b1, 0.5, 0.0);
  }

  // 3. Tall vertical camera mast + collared rings + wide dual-camera head
  const mastX = 0.42, mastZ = -0.55;
  addCylinderY(verts, mastX, 1.60, 1.76, mastZ, 0.16, 8, 1.0, 1.0); // base collar
  addCylinderY(verts, mastX, 1.76, 3.32, mastZ, 0.09, 8, 0.85, 1.0); // mast pole
  addCylinderY(verts, mastX, 2.32, 2.48, mastZ, 0.14, 8, 1.0, 2.0); // amber ring collar
  addCylinderY(verts, mastX, 2.86, 2.98, mastZ, 0.13, 8, 1.0, 1.0); // upper collar
  // Dual-camera head
  addBox(verts, mastX, 3.50, mastZ - 0.02, 0.48, 0.22, 0.22, 1.0, 1.0);
  // Glowing amber optical visor strip on front of mast camera
  addBox(verts, mastX, 3.50, mastZ - 0.25, 0.34, 0.08, 0.04, 1.0, 2.0);

  // 4. Secondary thin vertical whip antenna with glowing bands
  const antX = -0.22, antZ = -0.35;
  addCylinderY(verts, antX, 1.60, 2.85, antZ, 0.04, 6, 0.7, 0.0);
  addCylinderY(verts, antX, 1.96, 2.06, antZ, 0.08, 6, 1.0, 2.0);
  addCylinderY(verts, antX, 2.38, 2.46, antZ, 0.07, 6, 1.0, 1.0);

  // 5. Tilted circular high-gain dish antenna on rear-left pedestal
  const dishX = -0.92, dishZ = 0.62;
  addCylinderY(verts, dishX, 1.60, 2.15, dishZ, 0.15, 8, 1.0, 1.0);
  const dishCenter = [dishX, 2.28, dishZ];
  const dSides = 10;
  const dRad = 0.54;
  for (let i = 0; i < dSides; i++) {
    const a0 = (i / dSides) * Math.PI * 2;
    const a1 = ((i + 1) / dSides) * Math.PI * 2;
    const tilt = 0.42;
    const p0 = [dishCenter[0] + Math.cos(a0) * dRad, dishCenter[1] + Math.sin(a0) * dRad * Math.sin(tilt), dishCenter[2] + Math.sin(a0) * dRad * Math.cos(tilt)];
    const p1 = [dishCenter[0] + Math.cos(a1) * dRad, dishCenter[1] + Math.sin(a1) * dRad * Math.sin(tilt), dishCenter[2] + Math.sin(a1) * dRad * Math.cos(tilt)];
    pushTri(verts, dishCenter, p1, p0, 1.0, 0.0);
    // Amber outer rim skirt
    const p0b = [p0[0], p0[1] - 0.09, p0[2]];
    const p1b = [p1[0], p1[1] - 0.09, p1[2]];
    pushTri(verts, p0, p1, p1b, 1.0, 2.0);
    pushTri(verts, p0, p1b, p0b, 1.0, 2.0);
  }

  // 6. Rocker-bogie suspension struts linking body to 6 wheels
  for (const side of [-1, 1]) {
    const xBody = side * 0.96;
    const xWheel = side * 1.48;
    // Longitudinal rail bar
    addBox(verts, side * 1.18, 0.86, 0.0, 0.09, 0.07, 1.25, 0.9, 1.0);
    for (const wz of [-1.25, 0.0, 1.25]) {
      addBox(verts, (xBody + xWheel) * 0.5, 0.72, wz, 0.28, 0.06, 0.06, 0.9, 1.0);
    }
  }

  return new Float32Array(verts);
}

// Low-poly rugged wheel oriented along X axle (spins around X) with glowing Tron amber ring (Image 2)!
function buildWheelGeometry(radius = 0.58, width = 0.52, sides = 12) {
  const verts = [];
  const hx = width * 0.5;
  const rRim = radius * 0.72;
  const rHub = radius * 0.34;

  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);

    // Outer dark rubber tread (with glowing yellow seams)
    const oL0 = [-hx, c0 * radius, s0 * radius];
    const oL1 = [-hx, c1 * radius, s1 * radius];
    const oR0 = [ hx, c0 * radius, s0 * radius];
    const oR1 = [ hx, c1 * radius, s1 * radius];
    pushTri(verts, oL0, oR0, oR1, 0.85, 0.0);
    pushTri(verts, oL0, oR1, oL1, 0.85, 0.0);

    // Glowing amber-yellow Tron concentric ring band on both left & right faces (Image 2 vibe!)
    const rL0 = [-hx, c0 * rRim, s0 * rRim];
    const rL1 = [-hx, c1 * rRim, s1 * rRim];
    const rR0 = [ hx, c0 * rRim, s0 * rRim];
    const rR1 = [ hx, c1 * rRim, s1 * rRim];
    pushTri(verts, oL0, oL1, rL1, 1.0, 2.0);
    pushTri(verts, oL0, rL1, rL0, 1.0, 2.0);
    pushTri(verts, oR0, rR1, oR1, 1.0, 2.0);
    pushTri(verts, oR0, rR0, rR1, 1.0, 2.0);

    // Center hub cap
    const hL0 = [-hx - 0.03, c0 * rHub, s0 * rHub];
    const hL1 = [-hx - 0.03, c1 * rHub, s1 * rHub];
    const hR0 = [ hx + 0.03, c0 * rHub, s0 * rHub];
    const hR1 = [ hx + 0.03, c1 * rHub, s1 * rHub];
    pushTri(verts, rL0, rL1, hL1, 0.9, 0.0);
    pushTri(verts, rL0, hL1, hL0, 0.9, 0.0);
    pushTri(verts, rR0, hR1, rR1, 0.9, 0.0);
    pushTri(verts, rR0, hR0, hR1, 0.9, 0.0);
    pushTri(verts, [-hx - 0.05, 0, 0], hL0, hL1, 1.0, 2.0);
    pushTri(verts, [ hx + 0.05, 0, 0], hR1, hR0, 1.0, 2.0);
  }

  return new Float32Array(verts);
}

export class SpaceRover {
  constructor(gl, sunDir) {
    this.gl = gl;
    this.sunDir = sunDir;

    this.program = createProgram(gl, ROVER_VERT, ROVER_FRAG);
    this.uniforms = getUniforms(gl, this.program, [
      'uViewProj', 'uModel', 'uCamPos', 'uSunDir', 'uTime', 'uBoost', 'uNightMix',
      'uTrimColorA', 'uTrimColorB', 'uAccentColor',
    ]);

    const makeVao = (data) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 11 * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 6 * 4);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 9 * 4);
      gl.enableVertexAttribArray(4);
      gl.vertexAttribPointer(4, 1, gl.FLOAT, false, stride, 10 * 4);
      return { vao, count: data.length / 11 };
    };

    this.body = makeVao(buildRoverBody());
    this.wheel = makeVao(buildWheelGeometry(0.58, 0.52, 12));

    this.wheelPositions = [
      { pos: [-1.52, 0.58, -1.25], isFront: true },
      { pos: [ 1.52, 0.58, -1.25], isFront: true },
      { pos: [-1.52, 0.58,  0.00], isFront: false },
      { pos: [ 1.52, 0.58,  0.00], isFront: false },
      { pos: [-1.52, 0.58,  1.25], isFront: false },
      { pos: [ 1.52, 0.58,  1.25], isFront: false },
    ];

    // Amber dust/spark particles kicked up behind the rear wheels
    this.dustProgram = createProgram(gl, DUST_VERT, DUST_FRAG);
    this.dustUniforms = getUniforms(gl, this.dustProgram, ['uViewProj', 'uPixelRatio']);
    this.maxDust = 64;
    this.dust = [];
    this.dustData = new Float32Array(this.maxDust * 5);
    this.dustVao = gl.createVertexArray();
    gl.bindVertexArray(this.dustVao);
    this.dustBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.dustData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);

    gl.bindVertexArray(null);

    this.model = mat4Create();
    this._wheelModel = mat4Create();
    this._localTrans = mat4Create();
    this._localSteer = mat4Create();
    this._localSpin = mat4Create();
    this._tmp = mat4Create();

    this.wheelSpinAngle = 0;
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

  update(dt, state) {
    // Compose rover body transform oriented smoothly to the terrain slope
    mat4ComposeYXZ(this.model, state.pos, state.yaw, state.pitch, state.roll, 1.0);

    // Spin wheels proportionally to driving velocity
    const forwardSign = state.roverForwardSpeed >= 0 ? -1 : 1;
    this.wheelSpinAngle += (state.speed / 0.58) * forwardSign * dt;

    // Spawn warm amber dust/sparks behind rear wheels when moving
    if (state.speed > 2.0 && state.altitude < 1.2) {
      const rate = 8 + state.speed * 0.9 + state.boost * 24;
      this.spawnTimer += dt * rate;
      while (this.spawnTimer >= 1.0) {
        this.spawnTimer -= 1.0;
        const side = Math.random() < 0.5 ? -1.52 : 1.52;
        const wp = this._transformPoint([side + (Math.random() - 0.5) * 0.3, 0.14, 1.55]);
        this.dust.push({
          x: wp[0], y: wp[1], z: wp[2],
          vx: (Math.random() - 0.5) * 2.5,
          vy: 1.5 + Math.random() * 2.4,
          vz: (Math.random() - 0.5) * 2.5,
          life: 1.0,
          decay: 1.6 + Math.random() * 1.2,
          size: 3.5 + Math.random() * 5.0,
        });
        if (this.dust.length > this.maxDust) this.dust.shift();
      }
    }

    for (let i = this.dust.length - 1; i >= 0; i--) {
      const p = this.dust[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 3.5 * dt;
      p.life -= p.decay * dt;
      if (p.life <= 0) this.dust.splice(i, 1);
    }

    for (let i = 0; i < this.dust.length; i++) {
      const p = this.dust[i];
      const o = i * 5;
      this.dustData[o] = p.x;
      this.dustData[o + 1] = p.y;
      this.dustData[o + 2] = p.z;
      this.dustData[o + 3] = Math.max(0, p.life);
      this.dustData[o + 4] = p.size;
    }
  }

  render(viewProj, camPos, time, state, pixelRatio, nightMix = 0) {
    const gl = this.gl;
    // Player rover: matte orange + yellow signature palette
    this.renderInstance(
      viewProj,
      camPos,
      time,
      this.model,
      this.wheelSpinAngle,
      state.steerAngle || 0,
      state.boost,
      nightMix,
      [0.92, 0.28, 0.02],
      [0.98, 0.80, 0.18],
      [0.96, 0.56, 0.04]
    );

    // 3. Render amber dust/spark trail behind rear wheels (player rover)
    if (this.dust.length > 0) {
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.useProgram(this.dustProgram);
      gl.uniformMatrix4fv(this.dustUniforms.uViewProj, false, viewProj);
      gl.uniform1f(this.dustUniforms.uPixelRatio, pixelRatio);
      gl.bindVertexArray(this.dustVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dustBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dustData.subarray(0, this.dust.length * 5));
      gl.drawArrays(gl.POINTS, 0, this.dust.length);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.enable(gl.CULL_FACE);
    }

    gl.bindVertexArray(null);
  }

  // Reusable GPU draw helper for autonomous AI rovers with custom line palettes
  renderInstance(viewProj, camPos, time, model, wheelSpin, steerAngle, boost, nightMix, colorA, colorB, accentColor) {
    const gl = this.gl;
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(this.uniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.uniforms.uCamPos, camPos);
    gl.uniform3fv(this.uniforms.uSunDir, this.sunDir);
    gl.uniform1f(this.uniforms.uTime, time);
    gl.uniform1f(this.uniforms.uBoost, boost);
    gl.uniform1f(this.uniforms.uNightMix, nightMix);
    gl.uniform3fv(this.uniforms.uTrimColorA, colorA);
    gl.uniform3fv(this.uniforms.uTrimColorB, colorB);
    gl.uniform3fv(this.uniforms.uAccentColor, accentColor);

    // 1. Render rover body
    gl.uniformMatrix4fv(this.uniforms.uModel, false, model);
    gl.bindVertexArray(this.body.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.body.count);

    // 2. Render 6 spinning wheels (front pair steers left/right)
    gl.bindVertexArray(this.wheel.vao);
    for (const w of this.wheelPositions) {
      mat4Translate(this._localTrans, w.pos[0], w.pos[1], w.pos[2]);
      mat4RotateAxis(this._localSpin, wheelSpin, 1, 0, 0);
      if (w.isFront) {
        mat4RotateAxis(this._localSteer, steerAngle, 0, 1, 0);
        mat4Multiply(this._tmp, this._localTrans, this._localSteer);
        mat4Multiply(this._tmp, this._tmp, this._localSpin);
      } else {
        mat4Multiply(this._tmp, this._localTrans, this._localSpin);
      }
      mat4Multiply(this._wheelModel, model, this._tmp);
      gl.uniformMatrix4fv(this.uniforms.uModel, false, this._wheelModel);
      gl.drawArrays(gl.TRIANGLES, 0, this.wheel.count);
    }
  }
}
