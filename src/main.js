// Space Brinjal — main entry point.
// Pure WebGL2 + ES modules (zero build step, ready for Android packaging via Capacitor/WebView).

import { createGLContext } from './gl/glUtils.js';
import { PostProcessor } from './gl/postprocess.js';
import { mat4Create, mat4LookAt, mat4Multiply, mat4Perspective } from './math/mat4.js';
import { PerlinNoise } from './math/noise.js';
import { SkySystem } from './world/sky.js?v=2';
import { TerrainSystem } from './world/terrain.js';
import { Spaceship } from './world/spaceship.js';
import { SpaceRover } from './world/rover.js';
import { FenceSystem } from './world/fence.js?v=4';
import { FlightController } from './game/controller.js';
import { TrafficManager } from './game/traffic.js';
import { HUD } from './game/hud.js';

function showError(err) {
  const overlay = document.getElementById('error-overlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.textContent = `Space Brinjal failed to initialize:\n\n${err?.stack || err}`;
  }
  console.error(err);
}

function init() {
  const canvas = document.getElementById('game-canvas');
  const gl = createGLContext(canvas);

  let seed = 42071;
  const noise = new PerlinNoise(seed);

  const sky = new SkySystem(gl);
  const terrain = new TerrainSystem(gl, noise, sky.sunDir);
  const spaceship = new Spaceship(gl, sky.sunDir);
  const rover = new SpaceRover(gl, sky.sunDir);
  const fences = new FenceSystem(gl, noise, sky.sunDir);
  const controller = new FlightController(canvas, noise);
  const traffic = new TrafficManager(noise, { shipCount: 6, roverCount: 5 });
  traffic.reset(controller.state.pos);

  let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  let post = new PostProcessor(gl, window.innerWidth * pixelRatio, window.innerHeight * pixelRatio);

  const resize = () => {
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(window.innerWidth * pixelRatio));
    const h = Math.max(1, Math.floor(window.innerHeight * pixelRatio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      post.resize(w, h);
    }
  };
  window.addEventListener('resize', resize);
  resize();

  let isNight = false;
  let targetNightMix = 0.0;
  let nightMix = 0.0;
  let vehicleMode = 'ship';

  const hud = new HUD({
    onNewWorld: () => {
      seed = Math.floor(10000 + Math.random() * 89999);
      noise.reseed(seed);
      terrain.reset(noise);
      fences.setNoise(noise);
      controller.setNoise(noise);
      traffic.setNoise(noise, controller.state.pos);
      terrain.update(controller.state.pos, true);
      hud.setSeed(seed);
    },
    onToggleNight: () => {
      isNight = !isNight;
      targetNightMix = isNight ? 1.0 : 0.0;
      hud.setNightMode(isNight);
    },
    onToggleVehicle: () => {
      vehicleMode = vehicleMode === 'ship' ? 'rover' : 'ship';
      controller.setVehicleMode(vehicleMode);
      hud.setVehicleMode(vehicleMode);
    },
    onPlantFence: () => {
      if (vehicleMode !== 'rover') return;
      fences.plantPillar(controller.state.pos);
    },
    onClearFences: () => {
      if (vehicleMode !== 'rover') return;
      fences.clear();
    },
  });
  hud.setSeed(seed);
  hud.setNightMode(isNight);
  hud.setVehicleMode(vehicleMode);

  // Build initial visible terrain immediately so frame 1 is full & lush
  terrain.update(controller.state.pos, true);

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.CULL_FACE);

  const proj = mat4Create();
  const view = mat4Create();
  const viewProj = mat4Create();
  const up = [0, 1, 0];

  let prevTime = performance.now() * 0.001;
  let elapsed = 0;

  const frame = (nowMs) => {
    const now = nowMs * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, now - prevTime));
    prevTime = now;
    elapsed += dt;

    const state = controller.update(dt, elapsed);
    terrain.update(state.pos, false);
    traffic.update(dt, elapsed, state.pos);
    if (vehicleMode === 'rover') {
      rover.update(dt, state);
    } else {
      spaceship.update(dt, state);
    }
    hud.update(dt, elapsed, state);
    hud.updateFenceStatus(fences.getStatus(state.pos), vehicleMode === 'rover');

    // Smooth transition between Day and Night Tron mode
    nightMix += (targetNightMix - nightMix) * (1 - Math.exp(-3.2 * dt));

    const aspect = canvas.width / Math.max(1, canvas.height);
    mat4Perspective(proj, (state.fovDeg * Math.PI) / 180, aspect, 0.5, 1600);
    mat4LookAt(view, state.camPos, state.camTarget, up);
    mat4Multiply(viewProj, proj, view);

    // Disable under-vehicle point light for the rover so it doesn't tint surrounding terrain yellow
    const vehicleGlow = vehicleMode === 'rover' ? [0.0, 0.0, 0.0] : [0.12, 0.68, 0.95];

    post.beginScene();
    sky.render(viewProj, state.camPos, elapsed, pixelRatio, nightMix);
    terrain.render(viewProj, state.camPos, state.pos, nightMix, elapsed, vehicleGlow);
    // Electric land allocation fences (visible from both rover and ship!)
    fences.render(viewProj, elapsed, nightMix, vehicleMode === 'rover', state.pos);
    // Autonomous AI spaceships & rovers with random color line shaders
    traffic.render(viewProj, state.camPos, elapsed, nightMix, spaceship, rover);
    if (vehicleMode === 'rover') {
      rover.render(viewProj, state.camPos, elapsed, state, pixelRatio, nightMix);
    } else {
      spaceship.render(viewProj, state.camPos, elapsed, state, pixelRatio, nightMix);
    }
    post.endAndComposite(nightMix);

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

try {
  init();
} catch (err) {
  showError(err);
}
