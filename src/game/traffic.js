// Self-emerging, self-controlled autonomous AI spaceships and rovers.
// Each non-player vehicle gets a distinct random color-based line shader palette
// and re-emerges seamlessly around the player as they explore the infinite terrain.

import { clamp, lerp, mat4ComposeYXZ, mat4Create } from '../math/mat4.js';

// Random vivid line palettes for non-player spaceships (distinct from player cyan-blue)
const SHIP_PALETTES = [
  { trim: [1.00, 0.24, 0.72], rim: [0.68, 0.08, 0.56] }, // Hot Magenta
  { trim: [0.66, 0.30, 1.00], rim: [0.34, 0.12, 0.88] }, // Electric Violet
  { trim: [0.22, 0.96, 0.56], rim: [0.06, 0.58, 0.36] }, // Emerald Mint
  { trim: [1.00, 0.44, 0.22], rim: [0.76, 0.18, 0.08] }, // Solar Coral
  { trim: [0.98, 0.82, 0.18], rim: [0.82, 0.42, 0.06] }, // Hyper Gold
  { trim: [1.00, 0.26, 0.34], rim: [0.68, 0.08, 0.22] }, // Crimson Neon
  { trim: [0.46, 1.00, 0.28], rim: [0.16, 0.64, 0.10] }, // Acid Lime
  { trim: [1.00, 0.52, 0.78], rim: [0.66, 0.18, 0.52] }, // Rose Plasma
];

// Random matte dual-tone palettes for non-player rovers (distinct from player orange+yellow)
const ROVER_PALETTES = [
  { a: [0.58, 0.18, 0.92], b: [0.96, 0.32, 0.78], accent: [0.76, 0.24, 0.86] }, // Violet + Magenta
  { a: [0.08, 0.66, 0.62], b: [0.28, 0.96, 0.72], accent: [0.14, 0.82, 0.68] }, // Teal + Mint
  { a: [0.82, 0.14, 0.28], b: [0.98, 0.48, 0.42], accent: [0.90, 0.26, 0.32] }, // Crimson + Coral
  { a: [0.18, 0.42, 0.96], b: [0.42, 0.84, 1.00], accent: [0.26, 0.62, 0.98] }, // Indigo + Sky
  { a: [0.32, 0.76, 0.14], b: [0.74, 0.96, 0.30], accent: [0.48, 0.86, 0.20] }, // Forest + Lime
  { a: [0.86, 0.24, 0.58], b: [0.98, 0.62, 0.82], accent: [0.92, 0.40, 0.68] }, // Berry + Rose
  { a: [0.46, 0.32, 0.94], b: [0.24, 0.88, 0.92], accent: [0.36, 0.60, 0.94] }, // Periwinkle + Aqua
];

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export class TrafficManager {
  constructor(noise, { shipCount = 6, roverCount = 5 } = {}) {
    this.noise = noise;
    this.shipCount = shipCount;
    this.roverCount = roverCount;
    this.ships = [];
    this.rovers = [];
  }

  setNoise(noise, playerPos) {
    this.noise = noise;
    this.reset(playerPos);
  }

  reset(playerPos) {
    this.ships = [];
    this.rovers = [];
    for (let i = 0; i < this.shipCount; i++) {
      this.ships.push(this._spawnShip(playerPos, true));
    }
    for (let i = 0; i < this.roverCount; i++) {
      this.rovers.push(this._spawnRover(playerPos, true));
    }
  }

  _spawnShip(center, initial = false) {
    const angle = Math.random() * Math.PI * 2;
    const dist = initial ? randRange(45, 220) : randRange(180, 310);
    const x = center[0] + Math.cos(angle) * dist;
    const z = center[2] + Math.sin(angle) * dist;
    const ground = this.noise.sampleTerrain(x, z).height;
    const cruiseAlt = randRange(18, 68);
    const y = Math.max(24, ground + cruiseAlt);
    const yaw = Math.random() * Math.PI * 2;

    return {
      pos: [x, y, z],
      yaw,
      targetYaw: yaw,
      pitch: 0,
      roll: 0,
      speed: randRange(18, 36),
      cruiseAlt,
      turnTimer: randRange(2.0, 6.5),
      bobPhase: Math.random() * Math.PI * 2,
      throttle: randRange(0.35, 0.85),
      boost: 0,
      palette: pickRandom(SHIP_PALETTES),
      model: mat4Create(),
    };
  }

  _spawnRover(center, initial = false) {
    const angle = Math.random() * Math.PI * 2;
    const dist = initial ? randRange(32, 165) : randRange(130, 220);
    const x = center[0] + Math.cos(angle) * dist;
    const z = center[2] + Math.sin(angle) * dist;
    const ground = this.noise.sampleTerrain(x, z).height;
    const yaw = Math.random() * Math.PI * 2;

    return {
      pos: [x, ground, z],
      yaw,
      targetYaw: yaw,
      pitch: 0,
      roll: 0,
      speed: randRange(8, 17),
      turnTimer: randRange(2.5, 7.0),
      wheelSpin: Math.random() * Math.PI * 2,
      steerAngle: 0,
      boost: 0,
      palette: pickRandom(ROVER_PALETTES),
      model: mat4Create(),
    };
  }

  _wrapAngleDelta(from, to) {
    let d = to - from;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  update(dt, time, playerPos) {
    // 1. Update autonomous AI spaceships
    for (let i = 0; i < this.ships.length; i++) {
      const s = this.ships[i];
      s.turnTimer -= dt;
      if (s.turnTimer <= 0) {
        s.turnTimer = randRange(3.0, 7.5);
        // Gentle wandering heading change
        s.targetYaw = s.yaw + randRange(-1.1, 1.1);
        // Occasionally nudge back toward the player region so airspace stays lively
        const dxP = playerPos[0] - s.pos[0];
        const dzP = playerPos[2] - s.pos[2];
        if (Math.hypot(dxP, dzP) > 210) {
          s.targetYaw = Math.atan2(-dxP, -dzP) + randRange(-0.55, 0.55);
        }
      }

      const yawDelta = this._wrapAngleDelta(s.yaw, s.targetYaw);
      const yawStep = clamp(yawDelta, -0.75 * dt, 0.75 * dt);
      s.yaw += yawStep;

      // Smooth banking & subtle nose pitch
      const targetRoll = clamp(yawDelta * 0.45, -0.52, 0.52);
      s.roll = lerp(s.roll, targetRoll, 1 - Math.exp(-3.5 * dt));

      const fwdX = -Math.sin(s.yaw);
      const fwdZ = -Math.cos(s.yaw);
      s.pos[0] += fwdX * s.speed * dt;
      s.pos[2] += fwdZ * s.speed * dt;

      // Smooth altitude glide above terrain ridges
      const ground = this.noise.sampleTerrain(s.pos[0], s.pos[2]).height;
      const desiredY = Math.max(22, ground + s.cruiseAlt + Math.sin(time * 0.7 + s.bobPhase) * 3.5);
      const dy = desiredY - s.pos[1];
      s.pos[1] += dy * (1 - Math.exp(-1.8 * dt));
      s.pitch = lerp(s.pitch, clamp(dy * 0.025, -0.22, 0.22), 1 - Math.exp(-3.0 * dt));

      // Re-emerge around player if drifted far away
      if (Math.hypot(s.pos[0] - playerPos[0], s.pos[2] - playerPos[2]) > 390) {
        this.ships[i] = this._spawnShip(playerPos, false);
        continue;
      }

      mat4ComposeYXZ(s.model, s.pos, s.yaw, s.pitch, s.roll, 1.0);
    }

    // 2. Update autonomous AI rovers
    for (let i = 0; i < this.rovers.length; i++) {
      const r = this.rovers[i];
      r.turnTimer -= dt;
      if (r.turnTimer <= 0) {
        r.turnTimer = randRange(3.0, 8.0);
        r.targetYaw = r.yaw + randRange(-1.25, 1.25);
        const dxP = playerPos[0] - r.pos[0];
        const dzP = playerPos[2] - r.pos[2];
        if (Math.hypot(dxP, dzP) > 155) {
          r.targetYaw = Math.atan2(-dxP, -dzP) + randRange(-0.6, 0.6);
        }
      }

      const yawDelta = this._wrapAngleDelta(r.yaw, r.targetYaw);
      const yawRate = clamp(yawDelta * 1.1, -0.85, 0.85);
      r.yaw += yawRate * dt;
      r.steerAngle = lerp(r.steerAngle, clamp(yawRate * 0.45, -0.38, 0.38), 1 - Math.exp(-6.0 * dt));

      const fwdX = -Math.sin(r.yaw);
      const fwdZ = -Math.cos(r.yaw);
      r.pos[0] += fwdX * r.speed * dt;
      r.pos[2] += fwdZ * r.speed * dt;

      // Ground height & slope alignment
      const sampleDist = 1.6;
      const rightX = Math.cos(r.yaw);
      const rightZ = -Math.sin(r.yaw);
      const ground = this.noise.sampleTerrain(r.pos[0], r.pos[2]).height;
      const hFront = this.noise.sampleTerrain(r.pos[0] + fwdX * sampleDist, r.pos[2] + fwdZ * sampleDist).height;
      const hBack  = this.noise.sampleTerrain(r.pos[0] - fwdX * sampleDist, r.pos[2] - fwdZ * sampleDist).height;
      const hLeft  = this.noise.sampleTerrain(r.pos[0] - rightX * sampleDist, r.pos[2] - rightZ * sampleDist).height;
      const hRight = this.noise.sampleTerrain(r.pos[0] + rightX * sampleDist, r.pos[2] + rightZ * sampleDist).height;

      r.pos[1] = ground;
      const targetPitch = Math.atan2(hFront - hBack, sampleDist * 2.0);
      const targetRoll  = Math.atan2(hRight - hLeft, sampleDist * 2.0);
      r.pitch = lerp(r.pitch, clamp(targetPitch, -0.58, 0.58), 1 - Math.exp(-8.0 * dt));
      r.roll  = lerp(r.roll, clamp(targetRoll, -0.58, 0.58), 1 - Math.exp(-8.0 * dt));

      r.wheelSpin -= (r.speed / 0.58) * dt;

      // Re-emerge around player if drifted far away
      if (Math.hypot(r.pos[0] - playerPos[0], r.pos[2] - playerPos[2]) > 265) {
        this.rovers[i] = this._spawnRover(playerPos, false);
        continue;
      }

      mat4ComposeYXZ(r.model, r.pos, r.yaw, r.pitch, r.roll, 1.0);
    }
  }

  render(viewProj, camPos, time, nightMix, spaceship, rover) {
    for (const s of this.ships) {
      spaceship.renderInstance(
        viewProj,
        camPos,
        time,
        s.model,
        s.throttle,
        s.boost,
        nightMix,
        s.palette.trim,
        s.palette.rim
      );
    }

    for (const r of this.rovers) {
      rover.renderInstance(
        viewProj,
        camPos,
        time,
        r.model,
        r.wheelSpin,
        r.steerAngle,
        r.boost,
        nightMix,
        r.palette.a,
        r.palette.b,
        r.palette.accent
      );
    }
  }
}
