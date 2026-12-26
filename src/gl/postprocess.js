// Lightweight HDR Bloom + ACES filmic tone-mapping post-processor.
// Gracefully falls back to RGBA8 if EXT_color_buffer_float is unavailable (Android WebView safe).

import { createProgram, getUniforms } from './glUtils.js';

const QUAD_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const BRIGHT_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform float uThreshold;
out vec4 fragColor;
void main() {
  vec3 col = texture(uScene, vUv).rgb;
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp((luma - uThreshold) / 0.45, 0.0, 1.0);
  // Extra sensitivity to bright cyan emissives on the spaceship
  float cyanBoost = max(col.b - col.r, 0.0) * 0.35;
  vec3 bright = col * max(soft, smoothstep(uThreshold, uThreshold + 0.3, luma + cyanBoost));
  fragColor = vec4(bright, 1.0);
}`;

const BLUR_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;
out vec4 fragColor;

void main() {
  // 9-tap separable Gaussian blur
  float w0 = 0.227027;
  float w1 = 0.1945946;
  float w2 = 0.1216216;
  float w3 = 0.054054;
  float w4 = 0.016216;

  vec3 result = texture(uTex, vUv).rgb * w0;
  result += texture(uTex, vUv + uDir * 1.0).rgb * w1;
  result += texture(uTex, vUv - uDir * 1.0).rgb * w1;
  result += texture(uTex, vUv + uDir * 2.0).rgb * w2;
  result += texture(uTex, vUv - uDir * 2.0).rgb * w2;
  result += texture(uTex, vUv + uDir * 3.0).rgb * w3;
  result += texture(uTex, vUv - uDir * 3.0).rgb * w3;
  result += texture(uTex, vUv + uDir * 4.0).rgb * w4;
  result += texture(uTex, vUv - uDir * 4.0).rgb * w4;
  fragColor = vec4(result, 1.0);
}`;

const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
out vec4 fragColor;

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  vec3 bloom = texture(uBloom, vUv).rgb;
  vec3 col = scene + bloom * uBloomStrength;

  col = acesToneMap(col * 1.06);

  // Gamma encode to sRGB
  col = pow(col, vec3(1.0 / 2.2));

  // Subtle cosmic vignette framing the horizon
  vec2 centered = vUv - 0.5;
  float vig = 1.0 - dot(centered, centered) * 0.42;
  col *= clamp(vig, 0.72, 1.0);

  fragColor = vec4(col, 1.0);
}`;

export class PostProcessor {
  constructor(gl, width, height) {
    this.gl = gl;
    this.useFloat = Boolean(
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    );

    this.brightProgram = createProgram(gl, QUAD_VERT, BRIGHT_FRAG);
    this.brightUniforms = getUniforms(gl, this.brightProgram, ['uScene', 'uThreshold']);

    this.blurProgram = createProgram(gl, QUAD_VERT, BLUR_FRAG);
    this.blurUniforms = getUniforms(gl, this.blurProgram, ['uTex', 'uDir']);

    this.compProgram = createProgram(gl, QUAD_VERT, COMPOSITE_FRAG);
    this.compUniforms = getUniforms(gl, this.compProgram, ['uScene', 'uBloom', 'uBloomStrength']);

    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.sceneFbo = null;
    this.pingFbo = null;
    this.pongFbo = null;
    this.width = 0;
    this.height = 0;
    this.resize(width, height);
  }

  _makeTarget(w, h, withDepth) {
    const gl = this.gl;
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internalFormat = this.useFloat ? gl.RGBA16F : gl.RGBA8;
    const type = this.useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    let depthRb = null;
    if (withDepth) {
      depthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, depthRb, w, h };
  }

  _destroyTarget(target) {
    if (!target) return;
    const gl = this.gl;
    gl.deleteFramebuffer(target.fbo);
    gl.deleteTexture(target.tex);
    if (target.depthRb) gl.deleteRenderbuffer(target.depthRb);
  }

  resize(width, height) {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;

    this._destroyTarget(this.sceneFbo);
    this._destroyTarget(this.pingFbo);
    this._destroyTarget(this.pongFbo);

    this.sceneFbo = this._makeTarget(w, h, true);
    const bw = Math.max(1, Math.floor(w / 3));
    const bh = Math.max(1, Math.floor(h / 3));
    this.pingFbo = this._makeTarget(bw, bh, false);
    this.pongFbo = this._makeTarget(bw, bh, false);
  }

  beginScene() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo.fbo);
    gl.viewport(0, 0, this.sceneFbo.w, this.sceneFbo.h);
    gl.clearColor(0.03, 0.05, 0.11, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  endAndComposite(nightMix = 0) {
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.quadVao);

    // 1. Extract bright emissives (ship cyan borders + night Tron contours/orbs)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.pingFbo.fbo);
    gl.viewport(0, 0, this.pingFbo.w, this.pingFbo.h);
    gl.useProgram(this.brightProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFbo.tex);
    gl.uniform1i(this.brightUniforms.uScene, 0);
    gl.uniform1f(this.brightUniforms.uThreshold, 1.05 - nightMix * 0.34);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2. Separable Gaussian blur (2 iterations for lush soft neon halo)
    gl.useProgram(this.blurProgram);
    gl.uniform1i(this.blurUniforms.uTex, 0);
    const invW = 1.0 / this.pingFbo.w;
    const invH = 1.0 / this.pingFbo.h;

    for (let i = 0; i < 2; i++) {
      const spread = (i === 0 ? 1.0 : 2.1) * (1.0 + nightMix * 0.25);
      // Horizontal
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.pongFbo.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.pingFbo.tex);
      gl.uniform2f(this.blurUniforms.uDir, invW * spread, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // Vertical
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.pingFbo.fbo);
      gl.bindTexture(gl.TEXTURE_2D, this.pongFbo.tex);
      gl.uniform2f(this.blurUniforms.uDir, 0.0, invH * spread);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 3. Final composite to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.compProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sceneFbo.tex);
    gl.uniform1i(this.compUniforms.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.pingFbo.tex);
    gl.uniform1i(this.compUniforms.uBloom, 1);
    gl.uniform1f(this.compUniforms.uBloomStrength, 0.52 + nightMix * 0.42);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
  }
}
