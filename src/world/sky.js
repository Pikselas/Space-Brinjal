// Cosmic sky dome, starfield, geometric constellations, giant low-poly ringed planet, and moons.
// Palette matched closely to the reference image.

import { createProgram, getUniforms } from '../gl/glUtils.js';
import { mat4Create, mat4Multiply, mat4RotateAxis, mat4Translate, vec3Cross, vec3Normalize, vec3Sub } from '../math/mat4.js';

const SKY_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
out vec3 vDir;
void main() {
  vDir = normalize(aPos);
  vec3 worldPos = uCamPos + aPos * 950.0;
  gl_Position = (uViewProj * vec4(worldPos, 1.0)).xyww;
}`;

const SKY_FRAG = `#version 300 es
precision highp float;
in vec3 vDir;
uniform vec3 uSunDir;
uniform float uNightMix;
out vec4 fragColor;

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.3, 1.0);

  // Daytime gradient: golden-peach horizon -> soft lavender/teal -> deep cosmic navy
  vec3 zenith   = vec3(0.025, 0.048, 0.115);
  vec3 midSky   = vec3(0.11, 0.21, 0.30);
  vec3 lowTeal  = vec3(0.24, 0.36, 0.42);
  vec3 horizon  = vec3(0.84, 0.67, 0.56);
  vec3 belowH   = vec3(0.16, 0.22, 0.26);

  vec3 dayCol = mix(lowTeal, midSky, smoothstep(0.02, 0.28, h));
  dayCol = mix(dayCol, zenith, smoothstep(0.22, 0.72, h));

  float band = exp(-abs(d.y - 0.015) * 14.0);
  float sunSide = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0), 1.6);
  dayCol = mix(dayCol, horizon, band * (0.42 + 0.50 * sunSide));

  float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
  dayCol += vec3(1.0, 0.80, 0.56) * pow(sunDot, 22.0) * 0.42;
  dayCol += vec3(1.0, 0.92, 0.78) * pow(sunDot, 180.0) * 0.55;

  if (d.y < 0.0) {
    dayCol = mix(dayCol, belowH, smoothstep(0.0, -0.22, d.y));
  }

  // Nighttime gradient: ultra-dark abyssal midnight void matching Tron reference
  vec3 nightZenith  = vec3(0.002, 0.004, 0.014);
  vec3 nightMid     = vec3(0.005, 0.013, 0.036);
  vec3 nightHorizon = vec3(0.010, 0.030, 0.072);
  vec3 nightCol = mix(nightHorizon, nightMid, smoothstep(0.0, 0.30, max(h, 0.0)));
  nightCol = mix(nightCol, nightZenith, smoothstep(0.25, 0.80, max(h, 0.0)));

  vec3 col = mix(dayCol, nightCol, uNightMix);
  fragColor = vec4(col, 1.0);
}`;

const STAR_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aDir;
layout(location = 1) in float aSize;
layout(location = 2) in float aBright;
layout(location = 3) in float aPhase;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uPixelRatio;
out float vAlpha;
out vec3 vColor;

void main() {
  vec3 worldPos = uCamPos + aDir * 880.0;
  gl_Position = (uViewProj * vec4(worldPos, 1.0)).xyww;
  gl_PointSize = aSize * uPixelRatio;
  float twinkle = 0.72 + 0.28 * sin(uTime * (1.2 + fract(aPhase) * 2.1) + aPhase * 12.0);
  float horizonFade = smoothstep(0.04, 0.24, aDir.y);
  vAlpha = aBright * twinkle * horizonFade;
  vColor = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.92, 0.82), fract(aPhase * 7.3));
}`;

const STAR_FRAG = `#version 300 es
precision highp float;
in float vAlpha;
in vec3 vColor;
out vec4 fragColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float dist = length(c) * 2.0;
  if (dist > 1.0) discard;
  float core = smoothstep(1.0, 0.05, dist);
  float glow = pow(core, 2.2);
  fragColor = vec4(vColor * (0.9 + 0.4 * glow), vAlpha * core);
}`;

const LINE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aDir;
uniform mat4 uViewProj;
uniform vec3 uCamPos;
void main() {
  vec3 worldPos = uCamPos + aDir * 870.0;
  gl_Position = (uViewProj * vec4(worldPos, 1.0)).xyww;
}`;

const LINE_FRAG = `#version 300 es
precision highp float;
uniform vec4 uColor;
out vec4 fragColor;
void main() {
  fragColor = uColor;
}`;

const PLANET_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uCamPos;
out vec3 vNormal;
out vec3 vColor;
out vec3 vWorldDir;
out vec3 vObjPos;
void main() {
  vObjPos = aPos;
  vec4 local = uModel * vec4(aPos, 1.0);
  vWorldDir = normalize(local.xyz);
  vNormal = normalize(mat3(uModel) * aNormal);
  vColor = aColor;
  vec3 worldPos = uCamPos + local.xyz;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}`;

const PLANET_FRAG = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vColor;
in vec3 vWorldDir;
in vec3 vObjPos;
uniform vec3 uLightDir;
uniform vec3 uRimColor;
uniform float uAmbient;
uniform float uNightMix;
uniform float uIsMoon;
out vec4 fragColor;

void main() {
  vec3 n = normalize(vNormal);
  vec3 l = normalize(uLightDir);
  vec3 v = normalize(-vWorldDir);

  float diff = max(dot(n, l), 0.0);
  float lit = uAmbient + diff * 0.92;

  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 2.4);
  float rimLight = fresnel * smoothstep(-0.2, 0.8, dot(n, l) + 0.35);

  vec3 shadowTint = vec3(0.08, 0.13, 0.21);
  vec3 dayCol = mix(shadowTint, vColor * vec3(1.05, 1.03, 0.98), smoothstep(0.04, 0.82, lit));
  dayCol += uRimColor * rimLight * 0.55;
  float scatter = smoothstep(0.22, -0.05, vWorldDir.y) * 0.28;
  dayCol = mix(dayCol, vec3(0.32, 0.42, 0.48), scatter);

  // ---- NIGHTTIME ----
  vec3 nightCol;
  if (uIsMoon > 0.5) {
    // Moons glow like luminous white-cyan plasma orbs (matching reference spheres)
    float centerGlow = pow(max(dot(n, v), 0.0), 0.75);
    nightCol = mix(vec3(0.18, 0.68, 1.55), vec3(1.85, 2.05, 2.25), centerGlow);
  } else {
    // Giant ringed planet transforms into a Tron topographic contour sphere
    vec3 objN = normalize(vObjPos);
    float lat = objN.y * 8.5;
    float latF = abs(fract(lat - 0.5) - 0.5);
    float latFw = max(fwidth(lat), 0.002);
    float latCore = 1.0 - smoothstep(0.0, latFw * 1.4, latF);
    float latGlow = 1.0 - smoothstep(0.0, latFw * 4.8, latF);

    float lon = atan(objN.z, objN.x) * (10.0 / 6.2831853);
    float lonF = abs(fract(lon - 0.5) - 0.5);
    float lonFw = max(fwidth(lon), 0.002);
    float lonDash = smoothstep(0.1, 0.5, sin(objN.y * 28.0));
    float lonLine = (1.0 - smoothstep(0.0, lonFw * 1.2, lonF)) * lonDash * 0.35;

    float bandT = objN.y * 0.5 + 0.5;
    vec3 lineCol = mix(vec3(0.08, 0.42, 1.25), vec3(0.12, 0.96, 0.60), smoothstep(0.15, 0.85, bandT));
    vec3 baseVoid = mix(vec3(0.005, 0.012, 0.036), vec3(0.015, 0.068, 0.195), fresnel * 0.85);

    nightCol = baseVoid
      + lineCol * (latCore * 1.38 + latGlow * 0.46)
      + vec3(0.12, 0.68, 1.0) * lonLine
      + vec3(0.08, 0.58, 1.25) * fresnel * 0.72;
  }

  fragColor = vec4(mix(dayCol, nightCol, uNightMix), 1.0);
}`;

const RING_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aAlpha;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uCamPos;
out vec3 vColor;
out float vAlpha;
out vec3 vLocalPos;
out float vRadius;
void main() {
  vRadius = length(aPos.xz);
  vec4 rel = uModel * vec4(aPos, 1.0);
  vColor = aColor;
  vAlpha = aAlpha;
  vLocalPos = rel.xyz;
  gl_Position = uViewProj * vec4(uCamPos + rel.xyz, 1.0);
}`;

const RING_FRAG = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
in vec3 vLocalPos;
in float vRadius;
uniform vec3 uPlanetOffset;
uniform float uPlanetRadius;
uniform vec3 uLightDir;
uniform float uNightMix;
out vec4 fragColor;

void main() {
  vec3 p = vLocalPos - uPlanetOffset;
  vec3 l = normalize(uLightDir);
  float proj = dot(p, l);
  float shadow = 1.0;
  if (proj < 0.0) {
    float distSq = dot(p, p) - proj * proj;
    shadow = smoothstep(uPlanetRadius * 0.92, uPlanetRadius * 1.12, sqrt(max(distSq, 0.0)));
    shadow = mix(0.26, 1.0, shadow);
  }
  vec3 dayCol = vColor * shadow;

  // Tron glowing concentric holographic ring lines at night
  float rCoord = vRadius * 0.042;
  float rF = abs(fract(rCoord - 0.5) - 0.5);
  float rFw = max(fwidth(rCoord), 0.004);
  float rLine = 1.0 - smoothstep(0.0, rFw * 1.65, rF);
  float rGlow = 1.0 - smoothstep(0.0, rFw * 5.2, rF);
  float ringGrad = smoothstep(300.0, 545.0, vRadius);
  vec3 tronCol = mix(vec3(0.10, 0.58, 1.35), vec3(0.12, 0.95, 0.58), ringGrad);
  vec3 nightCol = tronCol * (0.20 + rLine * 1.45 + rGlow * 0.55) * mix(0.55, 1.0, shadow);
  float nightAlpha = clamp(vAlpha * (0.45 + rLine * 0.65), 0.0, 0.95);

  fragColor = vec4(mix(dayCol, nightCol, uNightMix), mix(vAlpha, nightAlpha, uNightMix));
}`;

function buildSphereGeometry(radius, latBands, lonBands, colorFn) {
  const positions = [];
  const normals = [];
  const colors = [];

  const grid = [];
  for (let lat = 0; lat <= latBands; lat++) {
    const row = [];
    const theta = (lat / latBands) * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let lon = 0; lon <= lonBands; lon++) {
      const phi = (lon / lonBands) * Math.PI * 2;
      const x = sinT * Math.cos(phi) * radius;
      const y = cosT * radius;
      const z = sinT * Math.sin(phi) * radius;
      row.push([x, y, z]);
    }
    grid.push(row);
  }

  function pushTri(a, b, c, latIdx, lonIdx) {
    const ab = vec3Sub(b, a);
    const ac = vec3Sub(c, a);
    const n = vec3Normalize(vec3Cross(ab, ac));
    const col = colorFn(latIdx / latBands, lonIdx / lonBands, n);
    for (const p of [a, b, c]) {
      positions.push(p[0], p[1], p[2]);
      normals.push(n[0], n[1], n[2]);
      colors.push(col[0], col[1], col[2]);
    }
  }

  for (let lat = 0; lat < latBands; lat++) {
    for (let lon = 0; lon < lonBands; lon++) {
      const p00 = grid[lat][lon];
      const p10 = grid[lat + 1][lon];
      const p11 = grid[lat + 1][lon + 1];
      const p01 = grid[lat][lon + 1];
      pushTri(p00, p01, p11, lat, lon);
      pushTri(p00, p11, p10, lat, lon);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    vertexCount: positions.length / 3,
  };
}

function buildRingGeometry(bands, segments) {
  const positions = [];
  const colors = [];
  const alphas = [];

  for (const band of bands) {
    const { inner, outer, color, alpha } = band;
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);

      // Slight facet brightness modulation for low-poly look
      const shade = 0.88 + 0.12 * Math.sin(i * 1.9 + inner * 0.1);
      const r = color[0] * shade;
      const g = color[1] * shade;
      const b = color[2] * shade;

      const p0 = [c0 * inner, 0, s0 * inner];
      const p1 = [c0 * outer, 0, s0 * outer];
      const p2 = [c1 * outer, 0, s1 * outer];
      const p3 = [c1 * inner, 0, s1 * inner];

      for (const p of [p0, p1, p2, p0, p2, p3]) {
        positions.push(p[0], p[1], p[2]);
        colors.push(r, g, b);
        alphas.push(alpha);
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
    alphas: new Float32Array(alphas),
    vertexCount: positions.length / 3,
  };
}

function buildSkyCube() {
  const v = [
    // +X
    1,-1,-1,  1, 1,-1,  1, 1, 1,  1,-1,-1,  1, 1, 1,  1,-1, 1,
    // -X
    -1,-1, 1, -1, 1, 1, -1, 1,-1, -1,-1, 1, -1, 1,-1, -1,-1,-1,
    // +Y
    -1, 1,-1, -1, 1, 1,  1, 1, 1, -1, 1,-1,  1, 1, 1,  1, 1,-1,
    // -Y
    -1,-1, 1, -1,-1,-1,  1,-1,-1, -1,-1, 1,  1,-1,-1,  1,-1, 1,
    // +Z
    -1,-1, 1,  1,-1, 1,  1, 1, 1, -1,-1, 1,  1, 1, 1, -1, 1, 1,
    // -Z
    1,-1,-1, -1,-1,-1, -1, 1,-1,  1,-1,-1, -1, 1,-1,  1, 1,-1,
  ];
  return new Float32Array(v);
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class SkySystem {
  constructor(gl) {
    this.gl = gl;

    // Warm sun positioned low-right behind the planet, matching reference lighting
    this.sunDir = vec3Normalize([0.42, 0.08, -0.90]);
    this.planetLightDir = vec3Normalize([0.62, -0.35, 0.45]);

    // 1. Sky dome
    this.skyProgram = createProgram(gl, SKY_VERT, SKY_FRAG);
    this.skyUniforms = getUniforms(gl, this.skyProgram, ['uViewProj', 'uCamPos', 'uSunDir', 'uNightMix']);
    this.skyVao = gl.createVertexArray();
    gl.bindVertexArray(this.skyVao);
    const skyBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, buildSkyCube(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    // 2. Stars
    this.starProgram = createProgram(gl, STAR_VERT, STAR_FRAG);
    this.starUniforms = getUniforms(gl, this.starProgram, ['uViewProj', 'uCamPos', 'uTime', 'uPixelRatio']);
    const rng = seededRand(90210);
    const starCount = 900;
    const starDirs = new Float32Array(starCount * 3);
    const starSizes = new Float32Array(starCount);
    const starBright = new Float32Array(starCount);
    const starPhase = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      const u = rng();
      const v = rng();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(1.0 - v * 0.96); // Concentrate upper hemisphere
      starDirs[i * 3] = Math.sin(phi) * Math.cos(theta);
      starDirs[i * 3 + 1] = Math.cos(phi);
      starDirs[i * 3 + 2] = Math.sin(phi) * Math.sin(theta);
      starSizes[i] = rng() < 0.1 ? 2.8 + rng() * 2.4 : 1.2 + rng() * 1.8;
      starBright[i] = 0.45 + rng() * 0.55;
      starPhase[i] = rng();
    }
    this.starCount = starCount;
    this.starVao = gl.createVertexArray();
    gl.bindVertexArray(this.starVao);
    const makeAttrib = (data, loc, size) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    makeAttrib(starDirs, 0, 3);
    makeAttrib(starSizes, 1, 1);
    makeAttrib(starBright, 2, 1);
    makeAttrib(starPhase, 3, 1);

    // 3. Geometric Constellations (reference top-left / top-center feel)
    this.lineProgram = createProgram(gl, LINE_VERT, LINE_FRAG);
    this.lineUniforms = getUniforms(gl, this.lineProgram, ['uViewProj', 'uCamPos', 'uColor']);
    const constellations = [
      // Constellation 1 (left-upper)
      [
        [-0.58, 0.72, -0.82], [-0.52, 0.65, -0.85], [-0.46, 0.74, -0.83],
        [-0.52, 0.65, -0.85], [-0.48, 0.56, -0.86], [-0.40, 0.54, -0.88], [-0.39, 0.63, -0.85],
        [-0.48, 0.56, -0.86], [-0.39, 0.63, -0.85],
      ],
      // Constellation 2 (right-upper)
      [
        [-0.08, 0.76, -0.84], [-0.02, 0.70, -0.86], [0.06, 0.72, -0.84],
        [-0.02, 0.70, -0.86], [-0.03, 0.62, -0.87], [0.04, 0.60, -0.88], [0.12, 0.66, -0.86],
      ],
    ];
    const lineVerts = [];
    const constStarVerts = [];
    for (const c of constellations) {
      for (const p of c) {
        const n = vec3Normalize(p);
        lineVerts.push(n[0], n[1], n[2]);
        constStarVerts.push(n[0], n[1], n[2]);
      }
    }
    this.constellationLineCount = lineVerts.length / 3;
    this.constLineVao = gl.createVertexArray();
    gl.bindVertexArray(this.constLineVao);
    makeAttrib(new Float32Array(lineVerts), 0, 3);

    // 4. Giant Low-Poly Ringed Planet
    this.planetProgram = createProgram(gl, PLANET_VERT, PLANET_FRAG);
    this.planetUniforms = getUniforms(gl, this.planetProgram, [
      'uViewProj', 'uModel', 'uCamPos', 'uLightDir', 'uRimColor', 'uAmbient', 'uNightMix', 'uIsMoon',
    ]);
    this.planetOffset = [-20, 215, -520];
    this.planetRadius = 245;

    const planetGeo = buildSphereGeometry(this.planetRadius, 18, 28, (latT, lonT) => {
      // Faceted horizontal banding: muted teal, dusty slate, warm cream band
      const band = Math.floor(latT * 6.5);
      const checker = ((Math.floor(latT * 12) + Math.floor(lonT * 20)) & 1) ? 0.035 : -0.025;
      const palette = [
        [0.44, 0.56, 0.60],
        [0.58, 0.72, 0.71],
        [0.36, 0.44, 0.48],
        [0.48, 0.52, 0.55],
        [0.30, 0.36, 0.44],
        [0.64, 0.58, 0.54],
        [0.72, 0.66, 0.62],
      ];
      const base = palette[band % palette.length];
      return [
        Math.min(1, Math.max(0, base[0] + checker)),
        Math.min(1, Math.max(0, base[1] + checker)),
        Math.min(1, Math.max(0, base[2] + checker)),
      ];
    });
    this.planetVertCount = planetGeo.vertexCount;
    this.planetVao = gl.createVertexArray();
    gl.bindVertexArray(this.planetVao);
    makeAttrib(planetGeo.positions, 0, 3);
    makeAttrib(planetGeo.normals, 1, 3);
    makeAttrib(planetGeo.colors, 2, 3);

    // 5. Segmented Concentric Rings
    this.ringProgram = createProgram(gl, RING_VERT, RING_FRAG);
    this.ringUniforms = getUniforms(gl, this.ringProgram, [
      'uViewProj', 'uModel', 'uCamPos', 'uPlanetOffset', 'uPlanetRadius', 'uLightDir', 'uNightMix',
    ]);
    const ringGeo = buildRingGeometry([
      { inner: 300, outer: 338, color: [0.55, 0.66, 0.74], alpha: 0.72 },
      { inner: 348, outer: 366, color: [0.76, 0.84, 0.88], alpha: 0.62 },
      { inner: 384, outer: 438, color: [0.58, 0.68, 0.77], alpha: 0.82 },
      { inner: 452, outer: 500, color: [0.74, 0.82, 0.89], alpha: 0.68 },
      { inner: 520, outer: 545, color: [0.46, 0.56, 0.66], alpha: 0.45 },
    ], 60);
    this.ringVertCount = ringGeo.vertexCount;
    this.ringVao = gl.createVertexArray();
    gl.bindVertexArray(this.ringVao);
    makeAttrib(ringGeo.positions, 0, 3);
    makeAttrib(ringGeo.colors, 1, 3);
    makeAttrib(ringGeo.alphas, 2, 1);

    // 6. Moons (shared low-poly sphere)
    const moonGeo = buildSphereGeometry(1.0, 6, 10, (latT) => {
      const c = 0.56 + 0.16 * Math.sin(latT * Math.PI * 3);
      return [c * 0.92, c * 0.96, c];
    });
    this.moonVertCount = moonGeo.vertexCount;
    this.moonVao = gl.createVertexArray();
    gl.bindVertexArray(this.moonVao);
    makeAttrib(moonGeo.positions, 0, 3);
    makeAttrib(moonGeo.normals, 1, 3);
    makeAttrib(moonGeo.colors, 2, 3);

    this.moons = [
      { pos: [-385, 270, -490], radius: 14, orbitSpeed: 0.04, orbitPhase: 0.2 },
      { pos: [320, 175, -495], radius: 10, orbitSpeed: 0.06, orbitPhase: 1.7 },
      { pos: [395, 255, -510], radius: 7.0, orbitSpeed: 0.05, orbitPhase: 2.9 },
      { pos: [450, 310, -525], radius: 5.5, orbitSpeed: 0.03, orbitPhase: 4.1 },
    ];

    gl.bindVertexArray(null);

    // Reusable matrices
    this._model = mat4Create();
    this._rot = mat4Create();
    this._rot2 = mat4Create();
    this._trans = mat4Create();
  }

  render(viewProj, camPos, time, pixelRatio, nightMix = 0) {
    const gl = this.gl;

    // 1. Sky dome (depth write off, always behind everything)
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.skyProgram);
    gl.uniformMatrix4fv(this.skyUniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.skyUniforms.uCamPos, camPos);
    gl.uniform3fv(this.skyUniforms.uSunDir, this.sunDir);
    gl.uniform1f(this.skyUniforms.uNightMix, nightMix);
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 36);

    // 2. Stars
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.useProgram(this.starProgram);
    gl.uniformMatrix4fv(this.starUniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.starUniforms.uCamPos, camPos);
    gl.uniform1f(this.starUniforms.uTime, time);
    gl.uniform1f(this.starUniforms.uPixelRatio, pixelRatio);
    gl.bindVertexArray(this.starVao);
    gl.drawArrays(gl.POINTS, 0, this.starCount);

    // 3. Geometric constellations
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.lineProgram);
    gl.uniformMatrix4fv(this.lineUniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.lineUniforms.uCamPos, camPos);
    gl.uniform4f(
      this.lineUniforms.uColor,
      0.72 * (1 - nightMix) + 0.18 * nightMix,
      0.88 * (1 - nightMix) + 0.92 * nightMix,
      1.0,
      0.24 + nightMix * 0.22
    );
    gl.bindVertexArray(this.constLineVao);
    gl.drawArrays(gl.LINE_STRIP, 0, 9);
    gl.drawArrays(gl.LINE_STRIP, 9, this.constellationLineCount - 9);
    gl.disable(gl.BLEND);

    // 4. Giant Low-Poly Planet (clear of terrain via depth disabled)
    gl.enable(gl.CULL_FACE);
    gl.useProgram(this.planetProgram);
    gl.uniformMatrix4fv(this.planetUniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.planetUniforms.uCamPos, camPos);
    gl.uniform3fv(this.planetUniforms.uLightDir, this.planetLightDir);
    gl.uniform3f(this.planetUniforms.uRimColor, 0.72, 0.90, 0.98);
    gl.uniform1f(this.planetUniforms.uAmbient, 0.16);
    gl.uniform1f(this.planetUniforms.uNightMix, nightMix);
    gl.uniform1f(this.planetUniforms.uIsMoon, 0.0);

    mat4Translate(this._trans, this.planetOffset[0], this.planetOffset[1], this.planetOffset[2]);
    mat4RotateAxis(this._rot, 0.38, 0, 0, 1);
    mat4RotateAxis(this._rot2, time * 0.012, 0, 1, 0);
    mat4Multiply(this._model, this._trans, this._rot);
    mat4Multiply(this._model, this._model, this._rot2);
    gl.uniformMatrix4fv(this.planetUniforms.uModel, false, this._model);
    gl.bindVertexArray(this.planetVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.planetVertCount);

    // 5. Moons (glowing white-cyan orbs at night)
    gl.uniform1f(this.planetUniforms.uAmbient, 0.10);
    gl.uniform1f(this.planetUniforms.uIsMoon, 1.0);
    gl.bindVertexArray(this.moonVao);
    for (const m of this.moons) {
      const mx = m.pos[0] + Math.sin(time * m.orbitSpeed + m.orbitPhase) * 8.0;
      const my = m.pos[1] + Math.cos(time * m.orbitSpeed * 0.7 + m.orbitPhase) * 3.0;
      mat4Translate(this._model, mx, my, m.pos[2]);
      this._model[0] = m.radius;
      this._model[5] = m.radius;
      this._model[10] = m.radius;
      gl.uniformMatrix4fv(this.planetUniforms.uModel, false, this._model);
      gl.drawArrays(gl.TRIANGLES, 0, this.moonVertCount);
    }

    // 6. Segmented Rings (alpha blended, double-sided, tilted diagonally like reference)
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.ringProgram);
    gl.uniformMatrix4fv(this.ringUniforms.uViewProj, false, viewProj);
    gl.uniform3fv(this.ringUniforms.uCamPos, camPos);
    gl.uniform3fv(this.ringUniforms.uPlanetOffset, this.planetOffset);
    gl.uniform1f(this.ringUniforms.uPlanetRadius, this.planetRadius);
    gl.uniform3fv(this.ringUniforms.uLightDir, this.planetLightDir);
    gl.uniform1f(this.ringUniforms.uNightMix, nightMix);

    mat4Translate(this._trans, this.planetOffset[0], this.planetOffset[1], this.planetOffset[2]);
    mat4RotateAxis(this._rot, 0.56, 0, 0, 1);
    mat4RotateAxis(this._rot2, 0.42, 1, 0, 0);
    mat4Multiply(this._model, this._trans, this._rot);
    mat4Multiply(this._model, this._model, this._rot2);
    gl.uniformMatrix4fv(this.ringUniforms.uModel, false, this._model);
    gl.bindVertexArray(this.ringVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.ringVertCount);

    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }
}
