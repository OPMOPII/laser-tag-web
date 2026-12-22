export class GameUI {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.fxFlash = document.getElementById('fx-flash');
    this.hud = document.getElementById('hud');

    this.screens = {
      menu: document.getElementById('screen-menu'),
      settings: document.getElementById('screen-settings'),
      end: document.getElementById('screen-end')
    };

    this.elScore = document.getElementById('hud-score');
    this.elTimer = document.getElementById('hud-timer');
    this.elRoom = document.getElementById('hud-room-code');
    this.elHpVal = document.getElementById('hud-hp-val');
    this.elHpFill = document.getElementById('hp-fill');
    this.elAmmoVal = document.getElementById('hud-ammo-val');
    this.elAmmoFill = document.getElementById('ammo-fill');
    this.elDetectorStatus = document.getElementById('detector-status');
    this.elCrosshair = document.getElementById('crosshair');
    this.elCrosshairLabel = document.getElementById('crosshair-label');
    this.elFireBtn = document.getElementById('fire-btn');
    this.elReloadBtn = document.getElementById('reload-btn');
    this.elToastArea = document.getElementById('toast-area');

    // End screen
    this.elEndScore = document.getElementById('end-score');
    this.elEndHits = document.getElementById('end-hits');
    this.elEndAcc = document.getElementById('end-acc');
    this.elLeaderboard = document.getElementById('leaderboard-list');

    this.effects = [];
    this.flashTimer = null;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.resize();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  showScreen(name) {
    Object.entries(this.screens).forEach(([key, el]) => {
      if (!el) return;
      el.classList.toggle('active', key === name);
    });
    this.hud.classList.toggle('active', name === 'game');
  }

  updateHud(state, maxHp, maxAmmo, detectorStatus) {
    this.elScore.textContent = String(state.score);
    const secs = Math.max(0, Math.ceil(state.timeLeft));
    const mm = String(Math.floor(secs / 60)).padStart(1, '0');
    const ss = String(secs % 60).padStart(2, '0');
    this.elTimer.textContent = `${mm}:${ss}`;
    this.elRoom.textContent = state.roomCode || 'SOLO';

    const hpPct = Math.round((state.hp / maxHp) * 100);
    this.elHpVal.textContent = `${state.hp}`;
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpFill.classList.toggle('low', hpPct <= 35);

    const ammoPct = state.reloading ? 100 : Math.round((state.ammo / maxAmmo) * 100);
    this.elAmmoVal.textContent = state.reloading ? 'RELOAD' : `${state.ammo}/${maxAmmo}`;
    this.elAmmoFill.style.width = `${ammoPct}%`;
    this.elAmmoFill.classList.toggle('reloading', state.reloading);

    this.elReloadBtn.classList.toggle('pulse', !state.reloading && state.ammo === 0);
    this.elFireBtn.disabled = state.reloading || state.phase !== 'playing';

    if (detectorStatus) {
      this.elDetectorStatus.textContent = detectorStatus;
    }
  }

  setTargetLock(lockedTarget) {
    const isLocked = Boolean(lockedTarget);
    this.elCrosshair.classList.toggle('locked', isLocked);
    this.elFireBtn.classList.toggle('locked', isLocked);
    this.elCrosshairLabel.classList.toggle('visible', isLocked);
    if (isLocked) {
      this.elCrosshairLabel.textContent = `${lockedTarget.label} LOCKED`;
    }
  }

  triggerRecoil() {
    this.elCrosshair.classList.add('recoil');
    setTimeout(() => this.elCrosshair.classList.remove('recoil'), 90);
  }

  flash(kind) {
    clearTimeout(this.flashTimer);
    this.fxFlash.className = `${kind}-flash`;
    this.flashTimer = setTimeout(() => {
      this.fxFlash.className = '';
    }, 150);
  }

  toast(message, kind = 'info') {
    const node = document.createElement('div');
    node.className = `toast ${kind}`;
    node.textContent = message;
    this.elToastArea.appendChild(node);
    while (this.elToastArea.children.length > 3) {
      this.elToastArea.removeChild(this.elToastArea.firstChild);
    }
    setTimeout(() => node.remove(), 1250);
  }

  spawnLaserBeam(hitTarget) {
    const tx = hitTarget ? hitTarget.center.x * this.width : this.width / 2;
    const ty = hitTarget ? hitTarget.center.y * this.height : this.height / 2;
    this.effects.push({
      type: 'laser',
      x1: this.width / 2,
      y1: this.height * 0.92,
      x2: tx,
      y2: ty,
      life: 0.16,
      maxLife: 0.16,
      color: hitTarget ? '#ff3b5c' : '#00e5ff'
    });

    if (hitTarget) {
      this.effects.push({
        type: 'hitburst',
        x: tx,
        y: ty,
        life: 0.32,
        maxLife: 0.32
      });
    }
  }

  renderEndScreen(state) {
    this.elEndScore.textContent = String(state.score);
    this.elEndHits.textContent = String(state.hits);
    this.elEndAcc.textContent = `${state.getAccuracy()}%`;

    const board = state.getLeaderboard();
    this.elLeaderboard.innerHTML = '';

    board.forEach((player, idx) => {
      const row = document.createElement('div');
      row.className = `lb-row${player.id === state.playerId ? ' me' : ''}`;

      const rank = document.createElement('span');
      rank.className = 'lb-rank';
      rank.textContent = `#${idx + 1}`;

      const name = document.createElement('span');
      name.textContent = player.name + (player.id === state.playerId ? ' (أنت)' : '');

      const score = document.createElement('span');
      score.className = 'lb-score';
      score.textContent = `${player.score} PTS`;

      row.append(rank, name, score);
      this.elLeaderboard.appendChild(row);
    });

    this.showScreen('end');
  }

  renderCanvas(dt, targets, lockedTarget, hasLiveCamera) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.clearRect(0, 0, w, h);

    // Subtle simulated arena backdrop when no live camera stream is active
    if (!hasLiveCamera) {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, '#102030');
      grad.addColorStop(1, '#060a0f');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(0, 229, 255, 0.08)';
      ctx.lineWidth = 1;
      const step = 44;
      for (let x = (w % step) / 2; x < w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = (h % step) / 2; y < h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    }

    // Draw detected / training targets
    for (const target of targets) {
      const isLocked = lockedTarget && lockedTarget.id === target.id;
      const bx = target.box.x * w;
      const by = target.box.y * h;
      const bw = target.box.w * w;
      const bh = target.box.h * h;
      const cx = target.center.x * w;
      const cy = target.center.y * h;

      if (target.kind === 'training') {
        const radius = Math.min(bw, bh) * 0.46;
        const pulse = 1 + Math.sin(target.pulse || 0) * 0.05;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(pulse, pulse);

        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.fillStyle = isLocked ? 'rgba(255, 59, 92, 0.34)' : 'rgba(0, 229, 255, 0.16)';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = isLocked ? '#ff3b5c' : '#00e5ff';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.56, 0, Math.PI * 2);
        ctx.strokeStyle = isLocked ? '#ffffff' : 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, radius * 0.2, 0, Math.PI * 2);
        ctx.fillStyle = isLocked ? '#ff3b5c' : '#ffb300';
        ctx.fill();

        ctx.restore();
      }

      // Corner lock brackets for all target types
      const color = isLocked ? '#ff3b5c' : 'rgba(0, 229, 255, 0.8)';
      const corner = Math.min(18, bw * 0.25, bh * 0.25);
      ctx.strokeStyle = color;
      ctx.lineWidth = isLocked ? 3 : 2;
      ctx.beginPath();
      // TL
      ctx.moveTo(bx, by + corner);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx + corner, by);
      // TR
      ctx.moveTo(bx + bw - corner, by);
      ctx.lineTo(bx + bw, by);
      ctx.lineTo(bx + bw, by + corner);
      // BL
      ctx.moveTo(bx, by + bh - corner);
      ctx.lineTo(bx, by + bh);
      ctx.lineTo(bx + corner, by + bh);
      // BR
      ctx.moveTo(bx + bw - corner, by + bh);
      ctx.lineTo(bx + bw, by + bh);
      ctx.lineTo(bx + bw, by + bh - corner);
      ctx.stroke();
    }

    // Active FX (lasers + hit bursts)
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life -= dt;
      if (fx.life <= 0) {
        this.effects.splice(i, 1);
        continue;
      }
      const alpha = fx.life / fx.maxLife;

      if (fx.type === 'laser') {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 8 * alpha + 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2 * alpha + 1;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'hitburst') {
        const radius = 14 + (1 - alpha) * 44;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#ff3b5c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        const d = 10 + (1 - alpha) * 14;
        ctx.beginPath();
        ctx.moveTo(fx.x - d, fx.y - d);
        ctx.lineTo(fx.x - d * 0.45, fx.y - d * 0.45);
        ctx.moveTo(fx.x + d, fx.y - d);
        ctx.lineTo(fx.x + d * 0.45, fx.y - d * 0.45);
        ctx.moveTo(fx.x - d, fx.y + d);
        ctx.lineTo(fx.x - d * 0.45, fx.y + d * 0.45);
        ctx.moveTo(fx.x + d, fx.y + d);
        ctx.lineTo(fx.x + d * 0.45, fx.y + d * 0.45);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}
