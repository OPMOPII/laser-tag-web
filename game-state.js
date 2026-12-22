export const GAME_CONFIG = {
  maxHp: 100,
  maxAmmo: 12,
  reloadMs: 1100,
  fireCooldownMs: 170,
  roundDurationSec: 90,
  hitScore: 100,
  hitDamage: 25
};

export function createPlayerId() {
  return `p_${Math.random().toString(36).slice(2, 9)}`;
}

export function generateRoomCode(length = 4) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class GameState {
  constructor() {
    this.playerId = createPlayerId();
    this.playerName = 'Player';
    this.roomCode = '';
    this.team = 'free'; // V3 hook: 'red' | 'blue' | 'free'
    this.detectionMode = 'training';
    this.phase = 'menu'; // 'menu' | 'playing' | 'ended'

    this.hp = GAME_CONFIG.maxHp;
    this.ammo = GAME_CONFIG.maxAmmo;
    this.score = 0;
    this.shots = 0;
    this.hits = 0;
    this.streak = 0;
    this.timeLeft = GAME_CONFIG.roundDurationSec;
    this.reloading = false;
    this.lastShotAt = 0;

    this.players = new Map();
  }

  startRound(roundSeconds = GAME_CONFIG.roundDurationSec) {
    this.phase = 'playing';
    this.hp = GAME_CONFIG.maxHp;
    this.ammo = GAME_CONFIG.maxAmmo;
    this.score = 0;
    this.shots = 0;
    this.hits = 0;
    this.streak = 0;
    this.timeLeft = roundSeconds;
    this.reloading = false;
    this.lastShotAt = 0;

    this.upsertRemotePlayer({
      id: this.playerId,
      name: this.playerName,
      score: 0,
      hits: 0,
      hp: this.hp
    });
  }

  endRound() {
    this.phase = 'ended';
    this.reloading = false;
  }

  canFire(nowMs) {
    return (
      this.phase === 'playing' &&
      !this.reloading &&
      this.ammo > 0 &&
      this.hp > 0 &&
      nowMs - this.lastShotAt >= GAME_CONFIG.fireCooldownMs
    );
  }

  consumeShot(nowMs) {
    this.lastShotAt = nowMs;
    this.ammo = Math.max(0, this.ammo - 1);
    this.shots++;
  }

  registerHit() {
    this.hits++;
    this.streak++;
    const bonus = this.streak >= 3 ? 25 : 0;
    this.score += GAME_CONFIG.hitScore + bonus;
    this.upsertRemotePlayer({
      id: this.playerId,
      name: this.playerName,
      score: this.score,
      hits: this.hits,
      hp: this.hp
    });
    return { bonus, score: this.score };
  }

  registerMiss() {
    this.streak = 0;
  }

  applyDamage(amount = GAME_CONFIG.hitDamage) {
    if (this.phase !== 'playing') return { down: false, hp: this.hp };
    this.hp = Math.max(0, this.hp - amount);
    this.upsertRemotePlayer({
      id: this.playerId,
      name: this.playerName,
      score: this.score,
      hits: this.hits,
      hp: this.hp
    });
    return { down: this.hp === 0, hp: this.hp };
  }

  respawn() {
    this.hp = GAME_CONFIG.maxHp;
    this.ammo = GAME_CONFIG.maxAmmo;
    this.reloading = false;
  }

  completeReload() {
    this.ammo = GAME_CONFIG.maxAmmo;
    this.reloading = false;
  }

  upsertRemotePlayer(player) {
    if (!player || !player.id) return;
    const prev = this.players.get(player.id) || {};
    this.players.set(player.id, {
      id: player.id,
      name: player.name || prev.name || 'Player',
      score: typeof player.score === 'number' ? player.score : prev.score || 0,
      hits: typeof player.hits === 'number' ? player.hits : prev.hits || 0,
      hp: typeof player.hp === 'number' ? player.hp : prev.hp ?? GAME_CONFIG.maxHp,
      updatedAt: Date.now()
    });
  }

  getAccuracy() {
    if (this.shots === 0) return 0;
    return Math.round((this.hits / this.shots) * 100);
  }

  getLeaderboard() {
    return Array.from(this.players.values()).sort((a, b) => b.score - a.score);
  }
}
