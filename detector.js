/**
 * Real Person, Motion & Room-Member Detector.
 *
 * Strategy (no ARCore needed, tuned for mid-range phones like Galaxy A16 4G):
 * 1. Primary (`ai`): MediaPipe Tasks Vision ObjectDetector (`efficientdet_lite0`,
 *    categoryAllowlist: ['person']) running throttled (~5-6 Hz) on live video.
 * 2. Smart fallback (`motion`): Ultra-lightweight frame-difference silhouette/motion
 *    detector on a tiny 96x72 buffer while AI loads or when offline.
 * 3. For every detected person box, samples the chest/torso HSV color to check
 *    if they match a registered player's Signal Vest color inside the current room.
 * 4. Tracks movement velocity across frames to detect moving targets (`MOVING`).
 */

const MEDIAPIPE_BUNDLE_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const EFFICIENTDET_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';

export const SIGNAL_COLORS = {
  red: { id: 'red', label: 'أحمر', hex: '#ff2e54' },
  blue: { id: 'blue', label: 'أزرق', hex: '#00a8ff' },
  green: { id: 'green', label: 'أخضر', hex: '#22c55e' },
  yellow: { id: 'yellow', label: 'أصفر', hex: '#ffbe0b' }
};

function rgbToHsv(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const v = max;
  const s = max === 0 ? 0 : d / max;
  let h = 0;

  if (d !== 0) {
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return [h * 360, s, v];
}

function classifyHue(h, s, v) {
  if (s < 0.34 || v < 0.24) return null;
  if (h <= 20 || h >= 338) return 'red';
  if (h >= 38 && h <= 72) return 'yellow';
  if (h >= 82 && h <= 165) return 'green';
  if (h >= 188 && h <= 255) return 'blue';
  return null;
}

export class TargetDetector {
  constructor() {
    this.mode = 'ai'; // 'ai' | 'motion' | 'training'
    this.sensitivity = 0.6;
    this.requireRoomColor = true;
    this.statusText = 'جاري تجهيز كاشف الأشخاص...';
    this.isAiActive = false;

    // Tiny buffers for low CPU / battery usage
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCanvas.width = 160;
    this.sampleCanvas.height = 120;
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });

    this.motionCanvas = document.createElement('canvas');
    this.motionCanvas.width = 96;
    this.motionCanvas.height = 72;
    this.motionCtx = this.motionCanvas.getContext('2d', { willReadFrequently: true });
    this.prevMotionFrame = null;

    this.aiDetector = null;
    this.aiLoading = false;
    this.aiFailed = false;
    this.lastInferenceAt = 0;

    this.prevCenters = [];
    this.targets = [];
    this.trainingBots = [];
  }

  setMode(mode) {
    this.mode = mode;
    this.targets = [];
    this.prevMotionFrame = null;
    this.prevCenters = [];

    if (mode === 'training') {
      this.isAiActive = false;
      this.statusText = 'وضع التدريب الاختياري';
      if (this.trainingBots.length === 0) {
        this.trainingBots = [this.makeBot(1), this.makeBot(2)];
      }
      return Promise.resolve();
    }

    if (mode === 'motion') {
      this.isAiActive = false;
      this.statusText = 'كشف الحركة الخفيف نشط';
      return Promise.resolve();
    }

    // Primary: AI Person Detection
    if (this.aiDetector) {
      this.isAiActive = true;
      this.statusText = 'AI: كشف الأشخاص والألوان نشط';
      return Promise.resolve();
    }
    if (this.aiFailed) {
      this.isAiActive = false;
      this.statusText = 'كشف الحركة نشط (تعذر تحميل AI)';
      return Promise.resolve();
    }
    return this.loadMediaPipe();
  }

  setSensitivity(value) {
    this.sensitivity = Math.min(1, Math.max(0.15, Number(value) || 0.6));
  }

  setRequireRoomColor(enabled) {
    this.requireRoomColor = Boolean(enabled);
  }

  async loadMediaPipe() {
    if (this.aiLoading) return;
    this.aiLoading = true;
    this.statusText = 'تحميل نموذج كشف الأشخاص...';

    try {
      const vision = await import(/* @vite-ignore */ MEDIAPIPE_BUNDLE_URL);
      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      this.aiDetector = await vision.ObjectDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: EFFICIENTDET_MODEL_URL,
          delegate: 'CPU'
        },
        scoreThreshold: 0.34,
        maxResults: 6,
        categoryAllowlist: ['person'],
        runningMode: 'VIDEO'
      });
      this.isAiActive = true;
      this.statusText = 'AI: كشف الأشخاص والألوان نشط';
    } catch {
      this.aiFailed = true;
      this.isAiActive = false;
      this.statusText = 'كشف الحركة نشط (لا يوجد اتصال بالنموذج)';
    } finally {
      this.aiLoading = false;
    }
  }

  makeBot(idx) {
    const a = Math.random() * Math.PI * 2;
    return {
      id: `bot-${idx}`,
      x: 0.25 + Math.random() * 0.5,
      y: 0.32 + Math.random() * 0.28,
      vx: Math.cos(a) * 0.14,
      vy: Math.sin(a) * 0.08,
      respawn: 0,
      signalColor: idx === 1 ? 'red' : 'blue'
    };
  }

  update(dt, nowMs, videoElement, hasLiveCamera, roomPlayers, localPlayerId) {
    if (this.mode === 'training') {
      this.updateTraining(dt, roomPlayers);
      return this.targets;
    }

    if (!hasLiveCamera) {
      this.targets = [];
      this.statusText = 'شغّل الكاميرا لبدء كشف الأشخاص';
      return this.targets;
    }

    if (this.mode === 'ai' && this.aiDetector) {
      if (nowMs - this.lastInferenceAt >= 180) {
        this.lastInferenceAt = nowMs;
        this.runAiPersonDetection(nowMs, videoElement, roomPlayers, localPlayerId);
      }
      return this.targets;
    }

    // While AI is loading or in 'motion' mode, run lightweight motion detection
    if (nowMs - this.lastInferenceAt >= 90) {
      this.lastInferenceAt = nowMs;
      this.runMotionDetection(videoElement, roomPlayers, localPlayerId);
    }
    return this.targets;
  }

  sampleTorsoColor(videoElement, box) {
    const w = this.sampleCanvas.width;
    const h = this.sampleCanvas.height;
    this.sampleCtx.drawImage(videoElement, 0, 0, w, h);

    // Sample the chest/torso zone inside the person bounding box
    const x0 = Math.max(0, Math.floor((box.x + box.w * 0.24) * w));
    const x1 = Math.min(w, Math.ceil((box.x + box.w * 0.76) * w));
    const y0 = Math.max(0, Math.floor((box.y + box.h * 0.24) * h));
    const y1 = Math.min(h, Math.ceil((box.y + box.h * 0.68) * h));

    if (x1 - x0 < 2 || y1 - y0 < 2) return { color: null, ratio: 0 };

    const data = this.sampleCtx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
    const counts = { red: 0, blue: 0, green: 0, yellow: 0 };
    let total = 0;

    for (let i = 0; i < data.length; i += 8) {
      total++;
      const [hue, sat, val] = rgbToHsv(data[i], data[i + 1], data[i + 2]);
      const bucket = classifyHue(hue, sat, val);
      if (bucket) counts[bucket]++;
    }

    let bestColor = null;
    let bestCount = 0;
    for (const [key, count] of Object.entries(counts)) {
      if (count > bestCount) {
        bestCount = count;
        bestColor = key;
      }
    }

    const ratio = total > 0 ? bestCount / total : 0;
    return ratio >= 0.08 ? { color: bestColor, ratio } : { color: null, ratio };
  }

  computeMotionFlag(cx, cy) {
    let minDist = Infinity;
    for (const prev of this.prevCenters) {
      const d = Math.hypot(cx - prev.x, cy - prev.y);
      if (d < minDist) minDist = d;
    }
    return minDist !== Infinity && minDist > 0.025 && minDist < 0.28;
  }

  matchRoomPlayer(detectedColor, roomPlayers, localPlayerId) {
    const enemies = roomPlayers.filter((p) => p.id !== localPlayerId);

    // If no other players are in the room (solo camera test), any person can be tagged.
    if (enemies.length === 0) {
      return {
        isRoomPlayer: true,
        matchedPlayer: null,
        label: detectedColor ? `TARGET (${SIGNAL_COLORS[detectedColor]?.label || detectedColor})` : 'PERSON',
        hex: SIGNAL_COLORS[detectedColor]?.hex || '#ff2e54'
      };
    }

    if (detectedColor) {
      const exact = enemies.find((p) => p.color === detectedColor);
      if (exact) {
        return {
          isRoomPlayer: true,
          matchedPlayer: exact,
          label: exact.name,
          hex: SIGNAL_COLORS[exact.color]?.hex || '#ff2e54'
        };
      }
    }

    if (!this.requireRoomColor) {
      return {
        isRoomPlayer: true,
        matchedPlayer: enemies[0] || null,
        label: 'PLAYER',
        hex: '#ff2e54'
      };
    }

    return {
      isRoomPlayer: false,
      matchedPlayer: null,
      label: 'غير مسجل بالغرفة',
      hex: '#7c8a9b'
    };
  }

  runAiPersonDetection(nowMs, videoElement, roomPlayers, localPlayerId) {
    try {
      const result = this.aiDetector.detectForVideo(videoElement, nowMs);
      const vw = videoElement.videoWidth || 1;
      const vh = videoElement.videoHeight || 1;
      const minScore = 0.56 - this.sensitivity * 0.22;

      const detections = (result.detections || []).filter(
        (d) => d.categories && d.categories[0] && d.categories[0].score >= minScore
      );

      const nextCenters = [];
      this.targets = detections.map((d, idx) => {
        const bb = d.boundingBox;
        const box = {
          x: Math.max(0, bb.originX / vw),
          y: Math.max(0, bb.originY / vh),
          w: Math.min(1, bb.width / vw),
          h: Math.min(1, bb.height / vh)
        };
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        nextCenters.push({ x: cx, y: cy });

        const moving = this.computeMotionFlag(cx, cy);
        const torso = this.sampleTorsoColor(videoElement, box);
        const match = this.matchRoomPlayer(torso.color, roomPlayers, localPlayerId);

        return {
          id: `person-${idx}`,
          kind: 'person',
          confidence: d.categories[0].score,
          box,
          center: { x: cx, y: cy },
          moving,
          detectedColor: torso.color,
          isRoomPlayer: match.isRoomPlayer,
          matchedPlayer: match.matchedPlayer,
          label: match.label,
          hex: match.hex
        };
      });

      this.prevCenters = nextCenters;
    } catch {
      this.isAiActive = false;
      this.mode = 'motion';
      this.statusText = 'تحويل تلقائي لكشف الحركة';
    }
  }

  runMotionDetection(videoElement, roomPlayers, localPlayerId) {
    const w = this.motionCanvas.width;
    const h = this.motionCanvas.height;
    this.motionCtx.drawImage(videoElement, 0, 0, w, h);
    const frame = this.motionCtx.getImageData(0, 0, w, h).data;

    if (!this.prevMotionFrame) {
      this.prevMotionFrame = new Uint8ClampedArray(frame);
      this.targets = [];
      return;
    }

    const diffThreshold = (40 - this.sensitivity * 22) * 3;
    let count = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;

    for (let y = 8; y < h - 8; y += 2) {
      for (let x = 8; x < w - 8; x += 2) {
        const i = (y * w + x) * 4;
        const diff =
          Math.abs(frame[i] - this.prevMotionFrame[i]) +
          Math.abs(frame[i + 1] - this.prevMotionFrame[i + 1]) +
          Math.abs(frame[i + 2] - this.prevMotionFrame[i + 2]);
        if (diff > diffThreshold) {
          count++;
          sumX += x;
          sumY += y;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    this.prevMotionFrame.set(frame);

    const minPixels = Math.max(10, Math.round(34 - this.sensitivity * 20));
    if (count >= minPixels) {
      const cx = sumX / count / w;
      const cy = sumY / count / h;
      const bw = Math.min(0.46, Math.max(0.18, (maxX - minX) / w));
      const bh = Math.min(0.68, Math.max(0.28, (maxY - minY) / h));
      const box = {
        x: Math.max(0, cx - bw / 2),
        y: Math.max(0, cy - bh / 2),
        w: bw,
        h: bh
      };
      const torso = this.sampleTorsoColor(videoElement, box);
      const match = this.matchRoomPlayer(torso.color, roomPlayers, localPlayerId);

      this.targets = [
        {
          id: 'motion-0',
          kind: 'motion',
          confidence: Math.min(0.95, count / (minPixels * 3.5)),
          box,
          center: { x: cx, y: cy },
          moving: true,
          detectedColor: torso.color,
          isRoomPlayer: match.isRoomPlayer,
          matchedPlayer: match.matchedPlayer,
          label: match.label,
          hex: match.hex
        }
      ];
    } else {
      this.targets = [];
    }
  }

  updateTraining(dt, roomPlayers) {
    const out = [];
    for (const bot of this.trainingBots) {
      if (bot.respawn > 0) {
        bot.respawn -= dt;
        if (bot.respawn <= 0) {
          bot.x = 0.22 + Math.random() * 0.56;
          bot.y = 0.28 + Math.random() * 0.34;
        }
        continue;
      }
      bot.x += bot.vx * dt;
      bot.y += bot.vy * dt;
      if (bot.x < 0.16 || bot.x > 0.84) bot.vx *= -1;
      if (bot.y < 0.22 || bot.y > 0.66) bot.vy *= -1;
      const w = 0.18;
      const h = 0.28;
      out.push({
        id: bot.id,
        kind: 'training',
        confidence: 0.99,
        box: { x: bot.x - w / 2, y: bot.y - h / 2, w, h },
        center: { x: bot.x, y: bot.y },
        moving: true,
        detectedColor: bot.signalColor,
        isRoomPlayer: true,
        matchedPlayer: roomPlayers[1] || null,
        label: bot.id === 'bot-1' ? 'BOT-01' : 'BOT-02',
        hex: SIGNAL_COLORS[bot.signalColor].hex
      });
    }
    this.targets = out;
  }

  markHit(targetId) {
    if (this.mode !== 'training') return;
    const bot = this.trainingBots.find((b) => b.id === targetId);
    if (bot) bot.respawn = 0.75;
  }

  /**
   * Returns the target under the center crosshair along with the body hit zone.
   */
  getCrosshairTarget() {
    const aimX = 0.5;
    const aimY = 0.5;
    const pad = 0.025 + this.sensitivity * 0.035;

    let best = null;
    let bestDist = Infinity;

    for (const target of this.targets) {
      const { x, y, w, h } = target.box;
      if (aimX < x - pad || aimX > x + w + pad || aimY < y - pad || aimY > y + h + pad) {
        continue;
      }
      const dist = Math.hypot(target.center.x - aimX, target.center.y - aimY);
      if (dist < bestDist) {
        bestDist = dist;
        const relY = (aimY - y) / Math.max(0.01, h);
        const zone = relY < 0.28 ? 'head' : relY > 0.74 ? 'low' : 'torso';
        best = { target, zone };
      }
    }

    return best;
  }
}
