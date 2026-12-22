import { SIGNAL_COLORS } from './detector.js';

export class GameUI {
  constructor() {
    this.app = document.getElementById('app');
    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.fxFlash = document.getElementById('fx-flash');
    this.hud = document.getElementById('hud');

    this.screens = {
      menu: document.getElementById('screen-menu'),
      lobby: document.getElementById('screen-lobby'),
      badge: document.getElementById('screen-badge'),
      settings: document.getElementById('screen-settings'),
      end: document.getElementById('screen-end')
    };

    // HUD
    this.elScore = document.getElementById('hud-score');
    this.elHits = document.getElementById('hud-hits');
    this.elTimer = document.getElementById('hud-timer');
    this.elRoomTag = document.getElementById('hud-room-tag');
    this.elHpVal = document.getElementById('hud-hp-val');
    this.elHpFill = document.getElementById('hp-fill');
    this.elAmmoVal = document.getElementById('hud-ammo-val');
    this.elAmmoPips = document.getElementById('ammo-pips');
    this.elDetectorStrip = document.getElementById('detector-strip');
    this.elDetectorStatus = document.getElementById('detector-status');
    this.elCrosshair = document.getElementById('crosshair');
    this.elCrosshairTag = document.getElementById('crosshair-tag');
    this.elFireBtn = document.getElementById('fire-btn');
    this.elReloadBtn = document.getElementById('reload-btn');
    this.elToastArea = document.getElementById('toast-area');
    this.elKillFeed = document.getElementById('kill-feed');
    this.elRespawnOverlay = document.getElementById('respawn-overlay');
    this.elRespawnSec = document.getElementById('respawn-sec');

    // Lobby
    this.elLobbyCode = document.getElementById('lobby-code');
    this.elLobbyStatus = document.getElementById('lobby-status');
    this.elLobbyStatusText = document.getElementById('lobby-status-text');
    this.elLobbyRoster = document.getElementById('lobby-roster');
    this.elLobbyCount = document.getElementById('lobby-count');

    // Badge
    this.elBadgeCanvas = document.getElementById('badge-canvas');
    this.elBadgeCode = document.getElementById('badge-code');
    this.elBadgeName = document.getElementById('badge-name');

    // End Screen
    this.elWinnerBanner = document.getElementById('winner-banner');
    this.elEndScore = document.getElementById('end-score');
    this.elEndHits = document.getElementById('end-hits');
    this.elEndAcc = document.getElementById('end-acc');
    this.elLeaderboard = document.getElementById('leaderboard-list');

    this.effects = [];
    this.flashTimer = null;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.initAmmoPips(12);
    this.resize();
  }

  initAmmoPips(count) {
    this.elAmmoPips.innerHTML = '';
    for (let i = 0; i < count; i++) {
      const pip = document.createElement('span');
      pip.className = 'ammo-pip';
      this.elAmmoPips.appendChild(pip);
    }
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

  setLobbyStatus(text, kind = 'local') {
    this.elLobbyStatusText.textContent = text;
    this.elLobbyStatus.classList.toggle('local', kind !== 'online');
  }

  renderLobby(state) {
    this.elLobbyCode.textContent = state.roomCode || '----';
    const players = state.getPlayerList();
    this.elLobbyCount.textContent = `${players.length} لاعب`;
    this.elLobbyRoster.innerHTML = '';

    for (const p of players) {
      const colorHex = SIGNAL_COLORS[p.color]?.hex || '#ff2e54';
      const colorLabel = SIGNAL_COLORS[p.color]?.label || p.color;

      const row = document.createElement('div');
      row.className = `roster-item${p.id === state.playerId ? ' me' : ''}`;

      const swatch = document.createElement('span');
      swatch.className = 'roster-swatch';
      swatch.style.backgroundColor = colorHex;
      swatch.style.color = colorHex;

      const name = document.createElement('span');
      name.textContent = `${p.name}${p.id === state.playerId ? ' (أنت)' : ''}`;

      const tag = document.createElement('span');
      tag.className = 'roster-tag';
      tag.textContent = p.isHost ? `HOST • ${colorLabel}` : colorLabel;

      row.append(swatch, name, tag);
      this.elLobbyRoster.appendChild(row);
    }
  }

  openChestBadge(state) {
    const colorHex = SIGNAL_COLORS[state.playerColor]?.hex || '#ff2e54';
    this.elBadgeCanvas.style.background = `radial-gradient(circle at center, ${colorHex} 0%, ${colorHex} 78%, #05070b 100%)`;
    this.elBadgeCode.textContent = state.roomCode || 'SOLO';
    this.elBadgeName.textContent = state.playerName;
    this.showScreen('badge');
  }

  updateHud(state, maxHp, maxAmmo, detectorStatus, isAiActive) {
    this.elScore.textContent = String(state.score);
    this.elHits.textContent = String(state.hits);

    const secs = Math.max(0, Math.ceil(state.timeLeft));
    const mm = Math.floor(secs / 60);
    const ss = String(secs % 60).padStart(2, '0');
    this.elTimer.textContent = `${mm}:${ss}`;
    this.elRoomTag.textContent = state.roomCode ? `ROOM ${state.roomCode}` : 'LIVE CAM';

    const hpPct = Math.round((state.hp / maxHp) * 100);
    this.elHpVal.textContent = String(state.hp);
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpFill.classList.toggle('low', hpPct <= 35);

    this.elAmmoVal.textContent = state.reloading ? 'RELOAD' : `${state.ammo}/${maxAmmo}`;
    const pips = this.elAmmoPips.children;
    for (let i = 0; i < pips.length; i++) {
      pips[i].classList.toggle('spent', !state.reloading && i >= state.ammo);
      pips[i].classList.toggle('reloading', state.reloading);
    }

    this.elReloadBtn.classList.toggle('pulse', !state.reloading && state.ammo === 0);
    this.elFireBtn.disabled = state.reloading || state.hp <= 0 || state.phase !== 'playing';

    this.elDetectorStatus.textContent = detectorStatus;
    this.elDetectorStrip.classList.toggle('ai', Boolean(isAiActive));

    const isDown = state.hp <= 0 && state.phase === 'playing';
    this.elRespawnOverlay.classList.toggle('hidden', !isDown);
    if (isDown) {
      this.elRespawnSec.textContent = `إعادة النشر خلال ${Math.max(0, state.respawnTimer).toFixed(1)} ث`;
    }
  }

  setTargetLock(lockInfo) {
    this.elCrosshair.classList.remove('locked-enemy', 'locked-bystander');
    this.elFireBtn.classList.remove('locked-enemy');
    this.elCrosshairTag.classList.remove('visible', 'bystander');

    if (!lockInfo) return;

    const { target, zone } = lockInfo;
    if (target.isRoomPlayer) {
      this.elCrosshair.classList.add('locked-enemy');
      this.elFireBtn.classList.add('locked-enemy');
      this.elCrosshairTag.classList.add('visible');
      const zoneTag = zone === 'head' ? 'HEAD' : zone === 'low' ? 'LOW' : 'TORSO';
      const moveTag = target.moving ? ' • MOVING' : '';
      this.elCrosshairTag.textContent = `${target.label} [${zoneTag}${moveTag}]`;
    } else {
      this.elCrosshair.classList.add('locked-bystander');
      this.elCrosshairTag.classList.add('visible', 'bystander');
      this.elCrosshairTag.textContent = 'غير مسجل بالغرفة';
    }
  }

  triggerRecoil(shake = false) {
    this.elCrosshair.classList.add('recoil');
    setTimeout(() => this.elCrosshair.classList.remove('recoil'), 90);
    if (shake) {
      this.app.classList.remove('shake');
      void this.app.offsetWidth;
      this.app.classList.add('shake');
    }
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
    setTimeout(() => node.remove(), 1200);
  }

  addKillFeed(text) {
    const item = document.createElement('div');
    item.className = 'feed-item';
    item.textContent = text;
    this.elKillFeed.prepend(item);
    while (this.elKillFeed.children.length > 3) {
      this.elKillFeed.removeChild(this.elKillFeed.lastChild);
    }
    setTimeout(() => item.remove(), 2800);
  }

  spawnLaserBeam(hitTarget, isCrit = false) {
    const tx = hitTarget ? hitTarget.center.x * this.width : this.width / 2;
    const ty = hitTarget ? this.height / 2 : this.height / 2;
    const color = isCrit ? '#ffbe0b' : hitTarget ? '#ff2e54' : '#00e5ff';

    this.effects.push({
      type: 'laser',
      x1: this.width / 2,
      y1: this.height * 0.9,
      x2: tx,
      y2: ty,
      life: 0.16,
      maxLife: 0.16,
      color
    });

    if (hitTarget) {
      this.effects.push({
        type: 'hitburst',
        x: tx,
        y: ty,
        life: 0.3,
        maxLife: 0.3,
        color
      });
      for (let i = 0; i < 8; i++) {
        const angle = (Math.PI * 2 * i) / 8 + Math.random() * 0.4;
        const speed = 110 + Math.random() * 140;
        this.effects.push({
          type: 'spark',
          x: tx,
          y: ty,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0.28,
          maxLife: 0.28,
          color
        });
      }
    }
  }

  renderEndScreen(state) {
    const board = state.getLeaderboard();
    const winner = board[0];
    this.elWinnerBanner.textContent = winner
      ? `الفائز: ${winner.name} (${winner.score} نقطة)`
      : 'انتهت الجولة';

    this.elEndScore.textContent = String(state.score);
    this.elEndHits.textContent = String(state.hits);
    this.elEndAcc.textContent = `${state.getAccuracy()}%`;

    this.elLeaderboard.innerHTML = '';
    board.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = `lb-row${p.id === state.playerId ? ' me' : ''}`;

      const rank = document.createElement('span');
      rank.className = 'lb-rank';
      rank.textContent = `#${idx + 1}`;

      const dot = document.createElement('span');
      dot.className = 'roster-swatch';
      const hex = SIGNAL_COLORS[p.color]?.hex || '#ff2e54';
      dot.style.backgroundColor = hex;
      dot.style.color = hex;

      const name = document.createElement('span');
      name.textContent = p.name + (p.id === state.playerId ? ' (أنت)' : '');

      const score = document.createElement('span');
      score.className = 'lb-score';
      score.textContent = `${p.score}`;

      row.append(rank, dot, name, score);
      this.elLeaderboard.appendChild(row);
    });

    this.showScreen('end');
  }

  renderCanvas(dt, targets, lockInfo, hasLiveCamera) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    ctx.clearRect(0, 0, w, h);

    // Minimal clean dark backdrop when camera isn't live (no distracting grid clutter)
    if (!hasLiveCamera) {
      const grad = ctx.createRadialGradient(w * 0.5, h * 0.45, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, '#0f1b2b');
      grad.addColorStop(1, '#04060a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = 'rgba(242, 246, 250, 0.35)';
      ctx.font = '700 13px Cairo, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('افتح الكاميرا على الجوال لكشف الأشخاص والألوان الحقيقية', w / 2, h * 0.36);
    }

    const lockedId = lockInfo ? lockInfo.target.id : null;

    // Draw detected persons / targets with tactical brackets
    for (const target of targets) {
      const bx = target.box.x * w;
      const by = target.box.y * h;
      const bw = target.box.w * w;
      const bh = target.box.h * h;
      const isLocked = target.id === lockedId;
      const color = target.isRoomPlayer ? target.hex || '#ff2e54' : '#7c8a9b';

      if (target.kind === 'training') {
        ctx.save();
        ctx.fillStyle = isLocked ? 'rgba(255,46,84,0.28)' : 'rgba(0,229,255,0.12)';
        ctx.fillRect(bx, by, bw, bh);
        ctx.restore();
      }

      // Corner lock brackets around person's real silhouette
      const cLen = Math.min(22, bw * 0.24, bh * 0.18);
      ctx.strokeStyle = isLocked ? '#ffffff' : color;
      ctx.lineWidth = isLocked ? 3.2 : 2;
      ctx.beginPath();
      ctx.moveTo(bx, by + cLen); ctx.lineTo(bx, by); ctx.lineTo(bx + cLen, by);
      ctx.moveTo(bx + bw - cLen, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + cLen);
      ctx.moveTo(bx, by + bh - cLen); ctx.lineTo(bx, by + bh); ctx.lineTo(bx + cLen, by + bh);
      ctx.moveTo(bx + bw - cLen, by + bh); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw, by + bh - cLen);
      ctx.stroke();

      // Subtle torso color-sampling zone for real person detections
      if (target.kind === 'person' || target.kind === 'motion') {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = isLocked ? color : 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + bw * 0.24, by + bh * 0.24, bw * 0.52, bh * 0.44);
        ctx.restore();
      }

      // Name / Room-status tag above person box
      ctx.save();
      const tag = target.moving && target.isRoomPlayer ? `${target.label} • MOVING` : target.label;
      ctx.font = '700 12px "Chakra Petch", Cairo, sans-serif';
      const tw = ctx.measureText(tag).width + 14;
      const tx = Math.max(8, Math.min(w - tw - 8, bx + bw / 2 - tw / 2));
      const ty = Math.max(24, by - 22);
      ctx.fillStyle = 'rgba(6, 10, 16, 0.84)';
      ctx.fillRect(tx, ty, tw, 18);
      ctx.fillStyle = color;
      ctx.fillRect(tx, ty, 3, 18);
      ctx.fillStyle = target.isRoomPlayer ? '#fff' : '#b7c2d0';
      ctx.textAlign = 'left';
      ctx.fillText(tag, tx + 8, ty + 13);
      ctx.restore();
    }

    // Active Laser & Hit FX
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
        ctx.lineWidth = 9 * alpha + 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5 * alpha + 0.8;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'hitburst') {
        const d = 10 + (1 - alpha) * 18;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(fx.x - d, fx.y - d); ctx.lineTo(fx.x - d * 0.4, fx.y - d * 0.4);
        ctx.moveTo(fx.x + d, fx.y - d); ctx.lineTo(fx.x + d * 0.4, fx.y - d * 0.4);
        ctx.moveTo(fx.x - d, fx.y + d); ctx.lineTo(fx.x - d * 0.4, fx.y + d * 0.4);
        ctx.moveTo(fx.x + d, fx.y + d); ctx.lineTo(fx.x + d * 0.4, fx.y + d * 0.4);
        ctx.stroke();
        ctx.restore();
      } else if (fx.type === 'spark') {
        fx.x += fx.vx * dt;
        fx.y += fx.vy * dt;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = fx.color;
        ctx.fillRect(fx.x - 2, fx.y - 2, 4, 4);
        ctx.restore();
      }
    }
  }
}
