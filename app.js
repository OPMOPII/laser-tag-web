import { CameraController } from './camera.js';
import { TargetDetector } from './detector.js';
import { GAME_CONFIG, GameState, generateRoomCode } from './game-state.js';
import { NetworkClient } from './network.js';
import { SoundEngine } from './sound.js';
import { GameUI } from './ui.js';

const ui = new GameUI();
const state = new GameState();
const camera = new CameraController(document.getElementById('camera-video'));
const detector = new TargetDetector();
const sound = new SoundEngine();

const network = new NetworkClient(
  (msg) => handleNetworkMessage(msg),
  (text, kind) => ui.setLobbyStatus(text, kind)
);

let rafId = null;
let lastFrameTime = performance.now();
let reloadTimer = null;
let returnScreenFromSettings = 'menu';
let returnScreenFromBadge = 'lobby';

// Menu controls
const inputName = document.getElementById('input-player-name');
const inputRoom = document.getElementById('input-room-code');
const vestButtons = Array.from(document.querySelectorAll('.vest-btn'));
const btnCreateRoom = document.getElementById('btn-create-room');
const btnJoinRoom = document.getElementById('btn-join-room');
const btnStartSolo = document.getElementById('btn-start-solo');
const btnMenuSettings = document.getElementById('btn-menu-settings');

// Lobby controls
const durButtons = Array.from(document.querySelectorAll('.dur-btn'));
const btnShareRoom = document.getElementById('btn-share-room');
const btnLobbyStart = document.getElementById('btn-lobby-start');
const btnOpenBadge = document.getElementById('btn-open-badge');
const btnLeaveLobby = document.getElementById('btn-leave-lobby');

// Badge
const btnCloseBadge = document.getElementById('btn-close-badge');

// Settings
const selectDetectorMode = document.getElementById('select-detector-mode');
const toggleRoomColor = document.getElementById('toggle-room-color');
const rangeSensitivity = document.getElementById('range-sensitivity');
const toggleSound = document.getElementById('toggle-sound');
const toggleHaptics = document.getElementById('toggle-haptics');
const btnCloseSettings = document.getElementById('btn-close-settings');

// HUD
const btnFire = document.getElementById('fire-btn');
const btnReload = document.getElementById('reload-btn');
const btnBadgeHud = document.getElementById('badge-hud-btn');
const btnHudSettings = document.getElementById('btn-hud-settings');
const btnExitGame = document.getElementById('btn-exit-game');

// End
const btnPlayAgain = document.getElementById('btn-play-again');
const btnBackMenu = document.getElementById('btn-back-menu');

// Restore name & check ?room=URL query param
try {
  const savedName = localStorage.getItem('ltw_player_name');
  if (savedName) inputName.value = savedName;
  const savedColor = localStorage.getItem('ltw_player_color');
  if (savedColor) selectVestColor(savedColor);
} catch {
  // Ignore storage issues
}

const urlRoom = new URLSearchParams(window.location.search).get('room');
if (urlRoom) {
  inputRoom.value = urlRoom.toUpperCase().slice(0, 5);
}

function syncName() {
  const clean = (inputName.value || '').trim().slice(0, 16) || 'لاعب';
  state.playerName = clean;
  try {
    localStorage.setItem('ltw_player_name', clean);
    localStorage.setItem('ltw_player_color', state.playerColor);
  } catch {
    // Ignore storage issues
  }
}

function selectVestColor(color) {
  state.playerColor = color;
  vestButtons.forEach((b) => b.classList.toggle('selected', b.dataset.color === color));
}

function handleNetworkMessage(msg) {
  if (!msg || !msg.type) return;

  if (msg.type === 'join' && msg.player && msg.player.id !== state.playerId) {
    state.upsertPlayer(msg.player);
    ui.renderLobby(state);
    ui.addKillFeed(`انضم ${msg.player.name} إلى الغرفة`);
    // Reply with our identity so newcomer populates their roster
    network.sendScore(state.getLocalPlayerPayload());
  } else if (msg.type === 'score' && msg.player && msg.player.id !== state.playerId) {
    state.upsertPlayer(msg.player);
    if (state.phase === 'lobby') ui.renderLobby(state);
  } else if (msg.type === 'start' && state.phase === 'lobby') {
    beginMatch(msg.durationSec || GAME_CONFIG.defaultRoundSec);
  } else if (msg.type === 'hit' && msg.attacker && msg.attacker.id !== state.playerId) {
    const isTargetMe = msg.targetId === state.playerId || msg.targetId === 'any';
    if (isTargetMe && state.phase === 'playing') {
      receiveDamage(msg.damage || GAME_CONFIG.damageTorso, `${msg.attacker.name} أصابك!`);
    } else if (msg.attacker.name) {
      ui.addKillFeed(`${msg.attacker.name} سجّل إصابة`);
    }
  }
}

async function enterLobbyCreate() {
  sound.unlock();
  syncName();
  const code = generateRoomCode(4);
  state.roomCode = code;
  state.isHost = true;
  state.phase = 'lobby';
  state.players.clear();
  state.upsertPlayer(state.getLocalPlayerPayload());
  ui.renderLobby(state);
  ui.showScreen('lobby');

  await network.createRoom(code, state.getLocalPlayerPayload());
}

async function enterLobbyJoin() {
  sound.unlock();
  syncName();
  const code = (inputRoom.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) {
    inputRoom.focus();
    return;
  }
  state.roomCode = code.slice(0, 5);
  state.isHost = false;
  state.phase = 'lobby';
  state.players.clear();
  state.upsertPlayer(state.getLocalPlayerPayload());
  ui.renderLobby(state);
  ui.showScreen('lobby');

  await network.joinRoom(state.roomCode, state.getLocalPlayerPayload());
}

async function shareRoomLink() {
  const url = `${window.location.origin}${window.location.pathname}?room=${state.roomCode}`;
  const text = `انضم معي في Laser Tag Web بكود الغرفة: ${state.roomCode}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: 'Laser Tag Web', text, url });
      return;
    } catch {
      // Fall through to clipboard
    }
  }

  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    ui.toast('تم نسخ رابط الغرفة', 'hit');
  } catch {
    ui.toast(state.roomCode, 'hit');
  }
}

async function beginMatch(durationSec) {
  sound.unlock();
  syncName();
  state.startRound(durationSec || state.roundDurationSec);
  ui.showScreen('game');
  ui.updateHud(state, GAME_CONFIG.maxHp, GAME_CONFIG.maxAmmo, 'جاري تشغيل الكاميرا...', false);

  const camResult = await camera.start();
  if (!camResult.ok) {
    ui.toast('الكاميرا غير متاحة', 'warn');
  }

  await detector.setMode(state.detectionMode);
  ui.toast(state.roomCode ? `ROOM ${state.roomCode}` : 'LIVE READY', 'hit');

  lastFrameTime = performance.now();
  if (!rafId) rafId = requestAnimationFrame(gameLoop);
}

function finishMatch() {
  clearTimeout(reloadTimer);
  state.endRound();
  sound.playRoundEnd();
  network.sendScore(state.getLocalPlayerPayload());
  ui.renderEndScreen(state);
}

function exitToMenu() {
  clearTimeout(reloadTimer);
  state.phase = 'menu';
  network.leaveRoom();
  camera.stop();
  ui.showScreen('menu');
}

function startReload() {
  if (state.phase !== 'playing' || state.reloading || state.ammo >= GAME_CONFIG.maxAmmo) return;
  state.reloading = true;
  sound.playReload();
  ui.toast('RELOAD...', 'warn');
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    state.completeReload();
    ui.toast('READY', 'hit');
  }, GAME_CONFIG.reloadMs);
}

function fireShot() {
  sound.unlock();
  const nowMs = performance.now();
  if (state.phase !== 'playing' || state.reloading || state.hp <= 0) return;

  if (state.ammo <= 0) {
    sound.playEmpty();
    startReload();
    return;
  }
  if (!state.canFire(nowMs)) return;

  state.consumeShot(nowMs);
  ui.triggerRecoil(false);
  ui.flash('fire');

  const lockInfo = detector.getCrosshairTarget();

  if (lockInfo && lockInfo.target.isRoomPlayer) {
    const { target, zone } = lockInfo;
    const hit = state.registerHit(zone, target.moving);
    detector.markHit(target.id);
    ui.spawnLaserBeam(target, hit.isCrit);
    ui.triggerRecoil(true);
    ui.flash(hit.isCrit ? 'crit' : 'hit');
    sound.playHit();

    const zoneText = zone === 'head' ? 'HEADSHOT' : target.moving ? 'MOVING HIT' : 'HIT';
    ui.toast(`${zoneText} +${hit.points}`, hit.isCrit ? 'crit' : 'hit');
    ui.addKillFeed(`أصبت ${target.label} (+${hit.points})`);

    if (state.roomCode) {
      network.sendScore(state.getLocalPlayerPayload());
      if (target.matchedPlayer) {
        network.sendHit(state.getLocalPlayerPayload(), target.matchedPlayer.id, hit.damage, zone);
      }
    }
  } else if (lockInfo && !lockInfo.target.isRoomPlayer) {
    ui.spawnLaserBeam(null, false);
    sound.playEmpty();
    ui.toast('غير مسجل بالغرفة!', 'warn');
  } else {
    state.registerMiss();
    ui.spawnLaserBeam(null, false);
    sound.playLaser();
  }

  if (state.ammo === 0) {
    setTimeout(() => startReload(), 160);
  }
}

function receiveDamage(amount, message) {
  const { down } = state.applyDamage(amount);
  sound.playDamage();
  ui.triggerRecoil(true);
  ui.flash('damage');
  ui.toast(down ? 'PLAYER DOWN!' : message, 'danger');
  ui.addKillFeed(message);
  network.sendScore(state.getLocalPlayerPayload());
}

function gameLoop(nowMs) {
  rafId = requestAnimationFrame(gameLoop);
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameTime) / 1000));
  lastFrameTime = nowMs;

  if (state.phase !== 'playing') return;

  state.timeLeft -= dt;
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    finishMatch();
    return;
  }

  if (state.hp <= 0) {
    state.respawnTimer -= dt;
    if (state.respawnTimer <= 0) {
      state.respawn();
      ui.toast('RESPAWN', 'hit');
    }
  }

  const hasLiveCamera = camera.hasLiveFrame();
  const targets = detector.update(
    dt,
    nowMs,
    camera.video,
    hasLiveCamera,
    state.getPlayerList(),
    state.playerId
  );
  const lockInfo = detector.getCrosshairTarget();

  ui.setTargetLock(lockInfo);
  ui.updateHud(
    state,
    GAME_CONFIG.maxHp,
    GAME_CONFIG.maxAmmo,
    detector.statusText,
    detector.isAiActive
  );
  ui.renderCanvas(dt, targets, lockInfo, hasLiveCamera);
}

// Event Listeners
vestButtons.forEach((btn) => {
  btn.addEventListener('click', () => selectVestColor(btn.dataset.color));
});

durButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.roundDurationSec = Number(btn.dataset.dur) || 90;
    durButtons.forEach((b) => b.classList.toggle('selected', b === btn));
  });
});

btnCreateRoom.addEventListener('click', enterLobbyCreate);
btnJoinRoom.addEventListener('click', enterLobbyJoin);
btnShareRoom.addEventListener('click', shareRoomLink);

btnLobbyStart.addEventListener('click', () => {
  network.sendStartMatch(state.roundDurationSec);
  beginMatch(state.roundDurationSec);
});

btnStartSolo.addEventListener('click', () => {
  state.roomCode = '';
  state.isHost = false;
  state.players.clear();
  network.leaveRoom();
  beginMatch(state.roundDurationSec);
});

btnOpenBadge.addEventListener('click', () => {
  returnScreenFromBadge = 'lobby';
  ui.openChestBadge(state);
});

btnBadgeHud.addEventListener('click', () => {
  returnScreenFromBadge = 'game';
  ui.openChestBadge(state);
});

btnCloseBadge.addEventListener('click', () => {
  ui.showScreen(returnScreenFromBadge);
});

btnLeaveLobby.addEventListener('click', exitToMenu);

btnFire.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  fireShot();
});

btnReload.addEventListener('click', () => {
  sound.unlock();
  startReload();
});

btnMenuSettings.addEventListener('click', () => {
  returnScreenFromSettings = 'menu';
  ui.showScreen('settings');
});

btnHudSettings.addEventListener('click', () => {
  returnScreenFromSettings = 'game';
  ui.showScreen('settings');
});

btnCloseSettings.addEventListener('click', async () => {
  state.detectionMode = selectDetectorMode.value;
  detector.setRequireRoomColor(toggleRoomColor.checked);
  ui.showScreen(returnScreenFromSettings);
  if (returnScreenFromSettings === 'game') {
    await detector.setMode(state.detectionMode);
  }
});

btnExitGame.addEventListener('click', exitToMenu);
btnPlayAgain.addEventListener('click', () => {
  if (state.roomCode) {
    state.phase = 'lobby';
    ui.renderLobby(state);
    ui.showScreen('lobby');
  } else {
    beginMatch(state.roundDurationSec);
  }
});
btnBackMenu.addEventListener('click', exitToMenu);

toggleSound.addEventListener('change', () => {
  sound.enabled = toggleSound.checked;
});
toggleHaptics.addEventListener('change', () => {
  sound.hapticsEnabled = toggleHaptics.checked;
});
rangeSensitivity.addEventListener('input', () => {
  detector.setSensitivity(rangeSensitivity.value);
});
selectDetectorMode.addEventListener('change', () => {
  state.detectionMode = selectDetectorMode.value;
});

window.addEventListener('resize', () => ui.resize());
window.addEventListener('keydown', (e) => {
  if (state.phase !== 'playing') return;
  if (e.code === 'Space') {
    e.preventDefault();
    fireShot();
  } else if (e.code === 'KeyR') {
    startReload();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

detector.setSensitivity(rangeSensitivity.value);
detector.setRequireRoomColor(toggleRoomColor.checked);
ui.showScreen('menu');
