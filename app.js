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

const network = new NetworkClient((msg) => handleNetworkMessage(msg));

let rafId = null;
let lastFrameTime = performance.now();
let reloadTimer = null;
let returnScreenFromSettings = 'menu';

// Menu inputs
const inputName = document.getElementById('input-player-name');
const inputRoom = document.getElementById('input-room-code');
const btnCreateRoom = document.getElementById('btn-create-room');
const btnJoinRoom = document.getElementById('btn-join-room');
const btnStartSolo = document.getElementById('btn-start-solo');
const modeButtons = Array.from(document.querySelectorAll('.mode-btn'));

// Settings inputs
const toggleSound = document.getElementById('toggle-sound');
const toggleHaptics = document.getElementById('toggle-haptics');
const rangeSensitivity = document.getElementById('range-sensitivity');
const selectDetectorMode = document.getElementById('select-detector-mode');
const btnCloseSettings = document.getElementById('btn-close-settings');

// HUD buttons
const btnFire = document.getElementById('fire-btn');
const btnReload = document.getElementById('reload-btn');
const btnSimHit = document.getElementById('sim-hit-btn');
const btnHudSettings = document.getElementById('btn-hud-settings');
const btnMenuSettings = document.getElementById('btn-menu-settings');
const btnExitGame = document.getElementById('btn-exit-game');

// End screen buttons
const btnPlayAgain = document.getElementById('btn-play-again');
const btnBackMenu = document.getElementById('btn-back-menu');

// Restore saved player name
try {
  const savedName = localStorage.getItem('laser_tag_player_name');
  if (savedName) inputName.value = savedName;
} catch {
  // Ignore storage issues
}

function syncName() {
  const clean = (inputName.value || '').trim().slice(0, 16) || 'Player';
  state.playerName = clean;
  try {
    localStorage.setItem('laser_tag_player_name', clean);
  } catch {
    // Ignore storage issues
  }
}

function setSelectedModeUI(mode) {
  state.detectionMode = mode;
  selectDetectorMode.value = mode;
  modeButtons.forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.mode === mode);
  });
}

function handleNetworkMessage(msg) {
  if (!msg || !msg.type) return;

  if (msg.type === 'join' && msg.player && msg.player.id !== state.playerId) {
    state.upsertRemotePlayer(msg.player);
    ui.toast(`انضم ${msg.player.name}`, 'hit');
    // Reply with our current state so the newcomer sees us immediately
    network.broadcastScore({
      id: state.playerId,
      name: state.playerName,
      score: state.score,
      hits: state.hits,
      hp: state.hp
    });
  } else if (msg.type === 'score' && msg.player && msg.player.id !== state.playerId) {
    state.upsertRemotePlayer(msg.player);
  } else if (msg.type === 'hit' && msg.attacker && msg.attacker.id !== state.playerId) {
    if (msg.targetId === state.playerId && state.phase === 'playing') {
      receiveDamage(`أصابك ${msg.attacker.name}`);
    }
  }
}

async function startMatch(roomCode) {
  sound.unlock();
  syncName();

  state.roomCode = roomCode || '';
  state.players.clear();
  state.startRound(GAME_CONFIG.roundDurationSec);

  if (state.roomCode) {
    network.joinRoom(state.roomCode, {
      id: state.playerId,
      name: state.playerName,
      score: 0,
      hits: 0,
      hp: state.hp
    });
  } else {
    network.leaveRoom();
  }

  ui.showScreen('game');
  ui.updateHud(state, GAME_CONFIG.maxHp, GAME_CONFIG.maxAmmo, 'جاري تشغيل الكاميرا...');

  const camResult = await camera.start();
  if (!camResult.ok) {
    ui.toast('وضع المحاكاة نشط', 'warn');
  }

  await detector.setMode(state.detectionMode);
  ui.toast(state.roomCode ? `ROOM ${state.roomCode}` : 'READY', 'hit');

  lastFrameTime = performance.now();
  if (!rafId) {
    rafId = requestAnimationFrame(gameLoop);
  }
}

function finishMatch() {
  clearTimeout(reloadTimer);
  state.endRound();
  sound.playRoundEnd();
  network.broadcastScore({
    id: state.playerId,
    name: state.playerName,
    score: state.score,
    hits: state.hits,
    hp: state.hp
  });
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
  if (state.phase !== 'playing' || state.reloading || state.ammo >= GAME_CONFIG.maxAmmo) {
    return;
  }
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

  if (state.phase !== 'playing' || state.reloading) return;
  if (state.ammo <= 0) {
    sound.playEmpty();
    startReload();
    return;
  }
  if (!state.canFire(nowMs)) return;

  state.consumeShot(nowMs);
  ui.triggerRecoil();
  ui.flash('fire');

  const lockedTarget = detector.getLockedTarget();
  ui.spawnLaserBeam(lockedTarget);

  if (lockedTarget) {
    const result = state.registerHit();
    detector.markTargetHit(lockedTarget.id);
    sound.playHit();
    ui.flash('hit');
    ui.toast(result.bonus > 0 ? `STREAK +${GAME_CONFIG.hitScore + result.bonus}` : `HIT +${GAME_CONFIG.hitScore}`, 'hit');

    network.broadcastScore({
      id: state.playerId,
      name: state.playerName,
      score: state.score,
      hits: state.hits,
      hp: state.hp
    });
  } else {
    state.registerMiss();
    sound.playLaser();
  }

  if (state.ammo === 0) {
    setTimeout(() => startReload(), 160);
  }
}

function receiveDamage(label = 'HIT RECEIVED') {
  const { down } = state.applyDamage(GAME_CONFIG.hitDamage);
  sound.playDamage();
  ui.flash('damage');
  ui.toast(down ? 'PLAYER DOWN!' : label, 'danger');

  if (down) {
    setTimeout(() => {
      if (state.phase === 'playing') {
        state.respawn();
        ui.toast('RESPAWN', 'hit');
      }
    }, 1100);
  }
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

  const hasLiveCamera = camera.hasLiveFrame();
  const targets = detector.update(dt, nowMs, camera.video, hasLiveCamera);
  const lockedTarget = detector.getLockedTarget();

  ui.setTargetLock(lockedTarget);
  ui.updateHud(state, GAME_CONFIG.maxHp, GAME_CONFIG.maxAmmo, detector.statusText);
  ui.renderCanvas(dt, targets, lockedTarget, hasLiveCamera);
}

// Event listeners
modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    setSelectedModeUI(btn.dataset.mode);
  });
});

btnStartSolo.addEventListener('click', () => startMatch(''));

btnCreateRoom.addEventListener('click', () => {
  const code = generateRoomCode(4);
  inputRoom.value = code;
  startMatch(code);
});

btnJoinRoom.addEventListener('click', () => {
  const code = (inputRoom.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) {
    inputRoom.focus();
    return;
  }
  startMatch(code.slice(0, 5));
});

btnFire.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  fireShot();
});

btnReload.addEventListener('click', () => {
  sound.unlock();
  startReload();
});

// Handy test button to preview incoming hit effect/vibration/sound
btnSimHit.addEventListener('click', () => {
  sound.unlock();
  receiveDamage('INCOMING HIT -25');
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
  ui.showScreen(returnScreenFromSettings);
  if (returnScreenFromSettings === 'game') {
    await detector.setMode(selectDetectorMode.value);
  }
});

btnExitGame.addEventListener('click', exitToMenu);
btnPlayAgain.addEventListener('click', () => startMatch(state.roomCode));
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
  setSelectedModeUI(selectDetectorMode.value);
});

window.addEventListener('resize', () => ui.resize());
window.addEventListener('keydown', (event) => {
  if (state.phase !== 'playing') return;
  if (event.code === 'Space') {
    event.preventDefault();
    fireShot();
  } else if (event.code === 'KeyR') {
    startReload();
  }
});

// Register PWA service worker when supported
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial state
setSelectedModeUI('training');
detector.setSensitivity(rangeSensitivity.value);
ui.showScreen('menu');
