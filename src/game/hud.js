// Lightweight HUD controller for telemetry, seed regeneration, and help toggle.

export class HUD {
  constructor({ onNewWorld, onToggleNight, onToggleVehicle, onPlantFence, onClearFences }) {
    this.hudEl = document.getElementById('hud');
    this.altEl = document.getElementById('hud-alt');
    this.spdEl = document.getElementById('hud-spd');
    this.posEl = document.getElementById('hud-pos');
    this.fpsEl = document.getElementById('hud-fps');
    this.seedBadge = document.getElementById('seed-badge');
    this.controlsPanel = document.getElementById('controls-panel');
    this.helpBtn = document.getElementById('btn-help');
    this.seedBtn = document.getElementById('btn-seed');
    this.nightBtn = document.getElementById('btn-night');
    this.vehicleBtn = document.getElementById('btn-vehicle');
    this.fenceBtn = document.getElementById('btn-fence');
    this.fenceClearBtn = document.getElementById('btn-fence-clear');
    this.fenceStatusEl = document.getElementById('fence-status');
    this.touchFenceBtn = document.getElementById('touch-fence');

    this._lastUpdate = 0;
    this._frames = 0;
    this._fpsTimer = 0;
    this._fps = 60;

    if (this.helpBtn && this.controlsPanel) {
      this.helpBtn.addEventListener('click', () => {
        this.controlsPanel.classList.toggle('collapsed');
      });
    }

    if (this.seedBtn) {
      this.seedBtn.addEventListener('click', () => {
        onNewWorld();
      });
    }

    if (this.nightBtn && onToggleNight) {
      this.nightBtn.addEventListener('click', () => {
        onToggleNight();
      });
    }

    if (this.vehicleBtn && onToggleVehicle) {
      this.vehicleBtn.addEventListener('click', () => {
        onToggleVehicle();
      });
    }

    if (this.fenceBtn && onPlantFence) {
      this.fenceBtn.addEventListener('click', () => onPlantFence());
    }

    if (this.touchFenceBtn && onPlantFence) {
      this.touchFenceBtn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        onPlantFence();
      }, { passive: false });
    }

    if (this.fenceClearBtn && onClearFences) {
      this.fenceClearBtn.addEventListener('click', () => onClearFences());
    }

    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyH' && this.hudEl) {
        this.hudEl.classList.toggle('hidden');
      } else if (e.code === 'KeyN' && onToggleNight) {
        onToggleNight();
      } else if (e.code === 'KeyV' && onToggleVehicle) {
        onToggleVehicle();
      } else if (e.code === 'KeyF' && onPlantFence) {
        onPlantFence();
      } else if (e.code === 'KeyG' && onClearFences) {
        onClearFences();
      }
    });
  }

  setNightMode(isNight) {
    if (!this.nightBtn) return;
    this.nightBtn.textContent = isNight ? 'DAY' : 'NIGHT';
    this.nightBtn.classList.toggle('active', isNight);
  }

  setVehicleMode(mode) {
    const isRover = mode === 'rover';
    if (this.vehicleBtn) {
      this.vehicleBtn.textContent = isRover ? 'SHIP' : 'ROVER';
      this.vehicleBtn.classList.toggle('rover-active', isRover);
    }
    if (this.fenceBtn) this.fenceBtn.classList.toggle('hidden-btn', !isRover);
    if (this.fenceStatusEl) this.fenceStatusEl.classList.toggle('hidden-btn', !isRover);
    if (this.touchFenceBtn) this.touchFenceBtn.classList.toggle('hidden-btn', !isRover);
    if (!isRover && this.fenceClearBtn) {
      this.fenceClearBtn.classList.add('hidden-btn');
    }
  }

  updateFenceStatus(status, isRover) {
    if (this.fenceClearBtn) {
      this.fenceClearBtn.classList.toggle('hidden-btn', !isRover || status.count === 0);
    }
    if (!this.fenceStatusEl || !isRover) return;
    const countText = status.count > 0 ? ` · ${status.count}P/${status.segments}S` : '';
    this.fenceStatusEl.textContent = `${status.label}${countText}`;
    this.fenceStatusEl.classList.toggle('linked', status.linked);
  }

  setSeed(seed) {
    if (this.seedBadge) {
      this.seedBadge.textContent = `SEED ${seed}`;
    }
  }

  update(dt, time, state) {
    this._frames++;
    this._fpsTimer += dt;
    if (this._fpsTimer >= 0.4) {
      this._fps = Math.round(this._frames / this._fpsTimer);
      this._frames = 0;
      this._fpsTimer = 0;
    }

    if (time - this._lastUpdate < 0.08) return;
    this._lastUpdate = time;

    if (this.altEl) this.altEl.textContent = `${Math.round(state.altitude)} m`;
    if (this.spdEl) this.spdEl.textContent = `${Math.round(state.speed * 3.6)} km/h`;
    if (this.posEl) this.posEl.textContent = `${Math.round(state.pos[0])}, ${Math.round(state.pos[2])}`;
    if (this.fpsEl) this.fpsEl.textContent = `${this._fps}`;
  }
}
