// Free-exploration spaceship flight controller and smooth 3rd-person chase camera.
// Supports keyboard, mouse-drag orbit/zoom, and touch joystick/buttons (Android-ready).

import { clamp, lerp } from '../math/mat4.js';

export class FlightController {
  constructor(canvas, noise) {
    this.canvas = canvas;
    this.noise = noise;
    this.keys = new Set();

    // Touch state
    this.touchX = 0; // -1..1 turn
    this.touchY = 0; // -1..1 thrust
    this.touchUp = false;
    this.touchDown = false;
    this.touchBoost = false;

    // Camera drag orbit offset
    this.dragging = false;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.camOrbitYaw = 0;
    this.camOrbitPitch = 0.14;
    this.camDist = 14.5;

    this.state = {
      vehicleMode: 'ship', // 'ship' | 'rover'
      pos: [0, 34, 0],
      vel: [0, 0, 0],
      yaw: 0.0,       // 0 faces -Z (toward the giant ringed planet!)
      pitch: 0.0,
      roll: 0.0,
      speed: 0,
      roverForwardSpeed: 0,
      steerAngle: 0,
      throttle: 0.35,
      boost: 0,
      camPos: [0, 39, 15],
      camTarget: [0, 34, -8],
      fovDeg: 58,
      terrainHeight: 0,
      altitude: 34,
    };

    this._resetShip();
    this._bindEvents();
  }

  setVehicleMode(mode) {
    if (this.state.vehicleMode === mode) return;
    this.state.vehicleMode = mode;
    const h = this.noise.sampleTerrain(this.state.pos[0], this.state.pos[2]).height;
    if (mode === 'rover') {
      // Drop smoothly onto terrain surface
      this.state.pos[1] = h;
      this.state.vel = [0, 0, 0];
      this.state.roverForwardSpeed = 0;
      this.camDist = 11.2;
      this.camOrbitPitch = 0.22;
    } else {
      // Lift back into flight cleanly
      this.state.pos[1] = Math.max(this.state.pos[1], h + 16);
      this.camDist = 14.5;
      this.camOrbitPitch = 0.15;
    }
  }

  setNoise(noise) {
    this.noise = noise;
    const h = this.noise.sampleTerrain(this.state.pos[0], this.state.pos[2]).height;
    if (this.state.pos[1] < h + 10) {
      this.state.pos[1] = h + 18;
    }
  }

  _resetShip() {
    const startH = this.noise.sampleTerrain(0, 0).height;
    const y = Math.max(28, startH + 22);
    this.state.pos = [0, y, 0];
    this.state.vel = [0, 0, -10];
    this.state.yaw = 0;
    this.state.pitch = 0;
    this.state.roll = 0;
    this.state.throttle = 0.35;
    this.state.boost = 0;
    this.camOrbitYaw = 0;
    this.camOrbitPitch = 0.15;
    this.camDist = 14.5;
    this.state.camPos = [-2.2, y + 4.4, 13.8];
    this.state.camTarget = [0, y + 1.2, -14];
  }

  _bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
      if (e.code === 'KeyR') {
        this._resetShip();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.camOrbitYaw -= dx * 0.0055;
      this.camOrbitPitch = clamp(this.camOrbitPitch + dy * 0.0045, -0.25, 0.85);
    });

    window.addEventListener('pointerup', () => {
      this.dragging = false;
    });

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camDist = clamp(this.camDist + e.deltaY * 0.015, 8.5, 34.0);
    }, { passive: false });

    this._bindTouchUI();
  }

  _bindTouchUI() {
    const stick = document.getElementById('touch-stick');
    const knob = document.getElementById('touch-knob');
    if (stick && knob) {
      let activeId = null;
      const maxR = 36;
      const updateStick = (clientX, clientY) => {
        const rect = stick.getBoundingClientRect();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        let dx = clientX - cx;
        let dy = clientY - cy;
        const d = Math.hypot(dx, dy);
        if (d > maxR) {
          dx = (dx / d) * maxR;
          dy = (dy / d) * maxR;
        }
        knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        this.touchX = dx / maxR;
        this.touchY = -dy / maxR;
      };
      const resetStick = () => {
        activeId = null;
        knob.style.transform = 'translate(-50%, -50%)';
        this.touchX = 0;
        this.touchY = 0;
      };
      stick.addEventListener('touchstart', (e) => {
        e.preventDefault();
        const t = e.changedTouches[0];
        activeId = t.identifier;
        updateStick(t.clientX, t.clientY);
      }, { passive: false });
      window.addEventListener('touchmove', (e) => {
        if (activeId === null) return;
        for (const t of e.changedTouches) {
          if (t.identifier === activeId) {
            updateStick(t.clientX, t.clientY);
            break;
          }
        }
      }, { passive: true });
      window.addEventListener('touchend', (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === activeId) resetStick();
        }
      });
    }

    const bindBtn = (id, setter) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); setter(true); }, { passive: false });
      el.addEventListener('touchend', () => setter(false));
      el.addEventListener('touchcancel', () => setter(false));
    };
    bindBtn('touch-up', (v) => { this.touchUp = v; });
    bindBtn('touch-down', (v) => { this.touchDown = v; });
    bindBtn('touch-boost', (v) => { this.touchBoost = v; });
  }

  update(dt, time) {
    const s = this.state;

    // Input aggregation
    const forwardIn =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) +
      this.touchY;
    const turnIn =
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      this.touchX;
    const vertIn =
      (this.keys.has('Space') || this.touchUp ? 1 : 0) -
      (this.keys.has('KeyC') || this.keys.has('ControlLeft') || this.touchDown ? 1 : 0);
    const boostIn = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchBoost) ? 1 : 0;

    if (s.vehicleMode === 'rover') {
      this._updateRover(dt, time, forwardIn, turnIn, vertIn, boostIn);
      return s;
    }

    // ---- SPACESHIP FLIGHT ----
    // Gentle cruise bias so the ship always feels alive & gliding forward on launch
    const targetThrottle = clamp(forwardIn !== 0 ? forwardIn : 0.28, -0.45, 1.0);
    s.throttle = lerp(s.throttle, Math.max(0, targetThrottle), 1 - Math.exp(-5.0 * dt));
    s.boost = lerp(s.boost, boostIn, 1 - Math.exp(-7.0 * dt));

    // Steering & banking feel
    const yawRate = 1.45;
    s.yaw += turnIn * yawRate * dt;
    const targetRoll = turnIn * 0.48;
    const targetPitch = vertIn * 0.30 - (s.boost * 0.04) + Math.sin(time * 0.9) * 0.015;
    s.roll = lerp(s.roll, targetRoll, 1 - Math.exp(-5.5 * dt));
    s.pitch = lerp(s.pitch, targetPitch, 1 - Math.exp(-4.5 * dt));

    // Forward direction vector (yaw=0 points down -Z)
    const fwdX = -Math.sin(s.yaw);
    const fwdZ = -Math.cos(s.yaw);

    const cruiseSpeed = 24.0;
    const maxSpeed = 62.0;
    const boostBonus = 44.0 * s.boost;
    const desiredSpeed = targetThrottle >= 0
      ? lerp(cruiseSpeed * 0.35, maxSpeed, targetThrottle) + boostBonus
      : targetThrottle * 24.0;

    const desiredVx = fwdX * desiredSpeed;
    const desiredVz = fwdZ * desiredSpeed;
    const desiredVy = vertIn * (24.0 + s.boost * 12.0);

    const accel = 1 - Math.exp(-3.4 * dt);
    s.vel[0] = lerp(s.vel[0], desiredVx, accel);
    s.vel[1] = lerp(s.vel[1], desiredVy, accel);
    s.vel[2] = lerp(s.vel[2], desiredVz, accel);

    s.pos[0] += s.vel[0] * dt;
    s.pos[1] += s.vel[1] * dt;
    s.pos[2] += s.vel[2] * dt;

    // Gentle hover breathing
    s.pos[1] += Math.sin(time * 1.4) * 0.42 * dt;

    // Smooth terrain clearance (prevents clipping into ridges)
    const ground = this.noise.sampleTerrain(s.pos[0], s.pos[2]).height;
    const minClearance = 6.5;
    if (s.pos[1] < ground + minClearance) {
      s.pos[1] = lerp(s.pos[1], ground + minClearance, 1 - Math.exp(-10.0 * dt));
      if (s.vel[1] < 0) s.vel[1] = 0;
    }

    s.terrainHeight = ground;
    s.altitude = Math.max(0, s.pos[1] - ground);
    s.speed = Math.hypot(s.vel[0], s.vel[1], s.vel[2]);

    // Auto-relax camera orbit gently when not dragging
    if (!this.dragging) {
      this.camOrbitYaw = lerp(this.camOrbitYaw, 0, 1 - Math.exp(-0.9 * dt));
      this.camOrbitPitch = lerp(this.camOrbitPitch, 0.15, 1 - Math.exp(-0.6 * dt));
    }

    // Smooth 3rd-person chase camera placed behind & slightly above the spaceship
    const totalYaw = s.yaw + this.camOrbitYaw;
    const horizDist = Math.cos(this.camOrbitPitch) * this.camDist;
    const vertOffset = Math.sin(this.camOrbitPitch) * this.camDist + 1.85;

    const desiredCamX = s.pos[0] + Math.sin(totalYaw) * horizDist;
    const desiredCamZ = s.pos[2] + Math.cos(totalYaw) * horizDist;
    let desiredCamY = s.pos[1] + vertOffset;

    const camGround = this.noise.sampleTerrain(desiredCamX, desiredCamZ).height;
    if (desiredCamY < camGround + 3.2) {
      desiredCamY = camGround + 3.2;
    }

    const camFollow = 1 - Math.exp(-6.5 * dt);
    s.camPos[0] = lerp(s.camPos[0], desiredCamX, camFollow);
    s.camPos[1] = lerp(s.camPos[1], desiredCamY, camFollow);
    s.camPos[2] = lerp(s.camPos[2], desiredCamZ, camFollow);

    // Look slightly ahead of the ship and up toward the ringed planet horizon
    const targetX = s.pos[0] + fwdX * 14.0;
    const targetY = s.pos[1] + 1.45;
    const targetZ = s.pos[2] + fwdZ * 14.0;
    const targetFollow = 1 - Math.exp(-9.0 * dt);
    s.camTarget[0] = lerp(s.camTarget[0], targetX, targetFollow);
    s.camTarget[1] = lerp(s.camTarget[1], targetY, targetFollow);
    s.camTarget[2] = lerp(s.camTarget[2], targetZ, targetFollow);

    // Dynamic FOV kick during boost
    s.fovDeg = lerp(s.fovDeg, 58 + s.boost * 11, 1 - Math.exp(-5.0 * dt));

    return s;
  }

  _updateRover(dt, time, forwardIn, turnIn, vertIn, boostIn) {
    const s = this.state;

    s.boost = lerp(s.boost, boostIn, 1 - Math.exp(-7.0 * dt));
    s.throttle = lerp(s.throttle, Math.abs(forwardIn), 1 - Math.exp(-6.0 * dt));

    // Steering & visual front-wheel turn angle
    s.steerAngle = lerp(s.steerAngle, turnIn * 0.42, 1 - Math.exp(-9.0 * dt));
    const speedFactor = clamp(Math.abs(s.roverForwardSpeed) / 14.0, 0.35, 1.0);
    const turnDir = s.roverForwardSpeed < -1.0 ? -1 : 1;
    s.yaw += turnIn * 1.95 * speedFactor * turnDir * dt;

    // Ground acceleration & natural rolling resistance
    const maxFwd = 28.0 + s.boost * 20.0;
    const maxRev = -14.0;
    let targetSpd = 0;
    if (forwardIn > 0) targetSpd = forwardIn * maxFwd;
    else if (forwardIn < 0) targetSpd = forwardIn * Math.abs(maxRev);

    const accel = forwardIn !== 0 ? 4.8 : 3.2;
    s.roverForwardSpeed = lerp(s.roverForwardSpeed, targetSpd, 1 - Math.exp(-accel * dt));

    const fwdX = -Math.sin(s.yaw);
    const fwdZ = -Math.cos(s.yaw);
    s.vel[0] = fwdX * s.roverForwardSpeed;
    s.vel[2] = fwdZ * s.roverForwardSpeed;

    s.pos[0] += s.vel[0] * dt;
    s.pos[2] += s.vel[2] * dt;

    // Terrain height & low-gravity hop physics
    const ground = this.noise.sampleTerrain(s.pos[0], s.pos[2]).height;
    const onGround = s.pos[1] <= ground + 0.15;
    if (onGround) {
      if (vertIn > 0) {
        s.vel[1] = 11.5; // Low-gravity moon hop!
      } else {
        s.vel[1] = 0;
        s.pos[1] = ground;
      }
    } else {
      s.vel[1] -= 20.0 * dt;
      s.pos[1] += s.vel[1] * dt;
      if (s.pos[1] < ground) {
        s.pos[1] = ground;
        s.vel[1] = 0;
      }
    }

    // Align rover pitch and roll smoothly to exact terrain slope beneath its wheels
    const sampleDist = 1.6;
    const rightX = Math.cos(s.yaw);
    const rightZ = -Math.sin(s.yaw);
    const hFront = this.noise.sampleTerrain(s.pos[0] + fwdX * sampleDist, s.pos[2] + fwdZ * sampleDist).height;
    const hBack  = this.noise.sampleTerrain(s.pos[0] - fwdX * sampleDist, s.pos[2] - fwdZ * sampleDist).height;
    const hLeft  = this.noise.sampleTerrain(s.pos[0] - rightX * sampleDist, s.pos[2] - rightZ * sampleDist).height;
    const hRight = this.noise.sampleTerrain(s.pos[0] + rightX * sampleDist, s.pos[2] + rightZ * sampleDist).height;

    const targetPitch = Math.atan2(hFront - hBack, sampleDist * 2.0);
    const targetRoll  = Math.atan2(hRight - hLeft, sampleDist * 2.0);
    s.pitch = lerp(s.pitch, clamp(targetPitch, -0.58, 0.58), 1 - Math.exp(-8.5 * dt));
    s.roll  = lerp(s.roll, clamp(targetRoll, -0.58, 0.58), 1 - Math.exp(-8.5 * dt));

    s.terrainHeight = ground;
    s.altitude = Math.max(0, s.pos[1] - ground);
    s.speed = Math.abs(s.roverForwardSpeed);

    // Camera gentle auto-relax when not dragging
    if (!this.dragging) {
      this.camOrbitYaw = lerp(this.camOrbitYaw, 0, 1 - Math.exp(-1.1 * dt));
      this.camOrbitPitch = lerp(this.camOrbitPitch, 0.24, 1 - Math.exp(-0.7 * dt));
    }

    const totalYaw = s.yaw + this.camOrbitYaw;
    const horizDist = Math.cos(this.camOrbitPitch) * this.camDist;
    const vertOffset = Math.sin(this.camOrbitPitch) * this.camDist + 2.4;

    const desiredCamX = s.pos[0] + Math.sin(totalYaw) * horizDist;
    const desiredCamZ = s.pos[2] + Math.cos(totalYaw) * horizDist;
    let desiredCamY = s.pos[1] + vertOffset;

    const camGround = this.noise.sampleTerrain(desiredCamX, desiredCamZ).height;
    if (desiredCamY < camGround + 2.2) desiredCamY = camGround + 2.2;

    const camFollow = 1 - Math.exp(-7.5 * dt);
    s.camPos[0] = lerp(s.camPos[0], desiredCamX, camFollow);
    s.camPos[1] = lerp(s.camPos[1], desiredCamY, camFollow);
    s.camPos[2] = lerp(s.camPos[2], desiredCamZ, camFollow);

    const targetFollow = 1 - Math.exp(-10.0 * dt);
    s.camTarget[0] = lerp(s.camTarget[0], s.pos[0] + fwdX * 6.0, targetFollow);
    s.camTarget[1] = lerp(s.camTarget[1], s.pos[1] + 2.1, targetFollow);
    s.camTarget[2] = lerp(s.camTarget[2], s.pos[2] + fwdZ * 6.0, targetFollow);

    s.fovDeg = lerp(s.fovDeg, 56 + s.boost * 8, 1 - Math.exp(-5.0 * dt));
  }
}
