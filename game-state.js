export const GAME_CONFIG = {
  maxHp: 100,
  maxAmmo: 12,
  reloadMs: 1050,
  fireCooldownMs: 170,
  defaultRoundSec: 90,
  scoreHead: 150,
  scoreTorso: 100,
  scoreLow: 70,
  bonusMoving: 50,
  damageHead: 40,
  damageTorso: 25,
  damageLow: 15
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
    this.playerName = 'لاعب 1';
    this.playerColor = 'red'; // 'red' | 'blue' | 'green' | 'yellow'
    this.roomCode = '';
    this.isHost = false;
    this.roundDurationSec = GAME_CONFIG.defaultRoundSec;
    this.detectionMode = 'ai';
    this.phase = 'menu'; // 'menu' | 'lobby' | 'playing' | 'ended'

    this.hp = GAME_CONFIG.maxHp;
    this.ammo = GAME_CONFIG.maxAmmo;
    this.score = 0;
    this.hits = 0;
    this.shots = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.timeLeft = this.roundDurationSec;
    this.reloading = false;
    this.lastShotAt = 0;
    this.respawnTimer = 0;

    this.players = new Map();
  }

  getLocalPlayerPayload() {
    return {
      id: this.playerId,
      name: this.playerName,
      color: this.playerColor,
      isHost: this.isHost,
      score: this.score,
      hits: this.hits,
      hp: this.hp
    };
  }

  startRound(durationSec) {
    if (durationSec) this.roundDurationSec = durationSec;
    this.phase = 'playing';
    this.hp = GAME_CONFIG.maxHp;
    this.ammo = GAME_CONFIG.maxAmmo;
    this.score = 0;
    this.hits = 0;
    this.shots = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.timeLeft = this.roundDurationSec;
    this.reloading = false;
    this.lastShotAt = 0;
    this.respawnTimer = 0;

    for (const p of this.players.values()) {
      p.score = 0;
      p.hits = 0;
      p.hp = GAME_CONFIG.maxHp;
    }
    this.upsertPlayer(this.getLocalPlayerPayload());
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

  registerHit(zone = 'torso', isMoving = false) {
    this.hits++;
    this.streak++;
    if (this.streak > this.bestStreak) this.bestStreak = this.streak;

    let points =
      zone === 'head'
        ? GAME_CONFIG.scoreHead
        : zone === 'low'
        ? GAME_CONFIG.scoreLow
        : GAME_CONFIG.scoreTorso;

    let damage =
      zone === 'head'
        ? GAME_CONFIG.damageHead
        : zone === 'low'
        ? GAME_CONFIG.damageLow
        : GAME_CONFIG.damageTorso;

    if (isMoving) points += GAME_CONFIG.bonusMoving;
    if (this.streak >= 3) points += 25;

    this.score += points;
    this.upsertPlayer(this.getLocalPlayerPayload());
    return { points, damage, isCrit: zone === 'head', streak: this.streak };
  }

  registerMiss() {
    this.streak = 0;
  }

  applyDamage(amount = GAME_CONFIG.damageTorso) {
    if (this.phase !== 'playing' || this.hp <= 0) return { down: false, hp: this.hp };
    this.hp = Math.max(0, this.hp - amount);
    const down = this.hp === 0;
    if (down) this.respawnTimer = 2.6;
    this.upsertPlayer(this.getLocalPlayerPayload());
    return { down, hp: this.hp };
  }

  respawn() {
    this.hp = GAME_CONFIG.maxHp;
    this.ammo = GAME_CONFIG.maxAmmo;
    this.reloading = false;
    this.respawnTimer = 0;
    this.upsertPlayer(this.getLocalPlayerPayload());
  }

  completeReload() {
    this.ammo = GAME_CONFIG.maxAmmo;
    this.reloading = false;
  }

  upsertPlayer(player) {
    if (!player || !player.id) return;
    const prev = this.players.get(player.id) || {};
    this.players.set(player.id, {
      id: player.id,
      name: player.name || prev.name || 'Player',
      color: player.color || prev.color || 'red',
      isHost: typeof player.isHost === 'boolean' ? player.isHost : Boolean(prev.isHost),
      score: typeof player.score === 'number' ? player.score : prev.score || 0,
      hits: typeof player.hits === 'number' ? player.hits : prev.hits || 0,
      hp: typeof player.hp === 'number' ? player.hp : prev.hp ?? GAME_CONFIG.maxHp,
      updatedAt: Date.now()
    });
  }

  removePlayer(playerId) {
    this.players.delete(playerId);
  }

  getPlayerList() {
    return Array.from(this.players.values());
  }

  getLeaderboard() {
    return this.getPlayerList().sort((a, b) => b.score - a.score);
  }

  getAccuracy() {
    if (this.shots === 0) return 0;
    return Math.round((this.hits / this.shots) * 100);
  }
}
