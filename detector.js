/**
 * Pluggable target detection module.
 * Normalized target format (ready for V3 team colors / QR / ArUco):
 * {
 *   id: string,
 *   kind: 'training' | 'person' | 'motion' | 'qr',
 *   label: string,
 *   confidence: number, // 0..1
 *   box: { x: number, y: number, w: number, h: number }, // normalized 0..1
 *   center: { x: number, y: number }, // normalized 0..1
 *   teamColor: string | null
 * }
 */

const MEDIAPIPE_BUNDLE_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const MEDIAPIPE_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const EFFICIENTDET_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';

export class TargetDetector {
  constructor() {
    this.mode = 'training'; // 'training' | 'lite' | 'ai'
    this.sensitivity = 0.55; // 0.1 .. 1.0
    this.statusText = 'وضع التدريب جاهز';

    // Offscreen tiny buffer for lightweight motion/contrast analysis
    this.probeCanvas = document.createElement('canvas');
    this.probeCanvas.width = 96;
    this.probeCanvas.height = 72;
    this.probeCtx = this.probeCanvas.getContext('2d', { willReadFrequently: true });
    this.prevFrameData = null;

    // Optional MediaPipe AI detector
    this.aiDetector = null;
    this.aiLoading = false;
    this.aiFailed = false;
    this.lastInferenceAt = 0;

    this.targets = [];
    this.trainingTargets = [this.createTrainingTarget(1), this.createTrainingTarget(2)];
  }

  createTrainingTarget(index) {
    const angle = Math.random() * Math.PI * 2;
    return {
      id: `bot-${index}`,
      x: 0.25 + Math.random() * 0.5,
      y: 0.28 + Math.random() * 0.34,
      vx: Math.cos(angle) * (0.11 + Math.random() * 0.08),
      vy: Math.sin(angle) * (0.07 + Math.random() * 0.06),
      radius: index === 1 ? 0.095 : 0.078,
      pulse: Math.random() * Math.PI * 2,
      respawnTimer: 0,
      label: index === 1 ? 'DRONE-01' : 'DRONE-02'
    };
  }

  async setMode(mode) {
    this.mode = mode;
    this.targets = [];
    this.prevFrameData = null;

    if (mode === 'training') {
      this.statusText = 'وضع التدريب: أهداف متحركة';
      return;
    }

    if (mode === 'lite') {
      this.statusText = 'كشف خفيف (بطارية ممتازة)';
      return;
    }

    if (mode === 'ai') {
      if (this.aiDetector) {
        this.statusText = 'MediaPipe: كشف الأشخاص نشط';
        return;
      }
      if (this.aiFailed) {
        this.mode = 'lite';
        this.statusText = 'تعذر تحميل AI — يعمل بالكشف الخفيف';
        return;
      }
      await this.loadMediaPipe();
    }
  }

  setSensitivity(value) {
    this.sensitivity = Math.min(1, Math.max(0.1, Number(value) || 0.55));
  }

  async loadMediaPipe() {
    if (this.aiLoading) return;
    this.aiLoading = true;
    this.statusText = 'جاري تحميل نموذج كشف الأشخاص...';

    try {
      const vision = await import(/* @vite-ignore */ MEDIAPIPE_BUNDLE_URL);
      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      this.aiDetector = await vision.ObjectDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: EFFICIENTDET_MODEL_URL,
          delegate: 'CPU'
        },
        scoreThreshold: 0.35,
        maxResults: 4,
        categoryAllowlist: ['person'],
        runningMode: 'VIDEO'
      });
      this.statusText = 'MediaPipe: كشف الأشخاص نشط';
    } catch {
      this.aiFailed = true;
      this.mode = 'lite';
      this.statusText = 'تعذر تحميل AI — تم التحويل للكشف الخفيف';
    } finally {
      this.aiLoading = false;
    }
  }

  update(dt, nowMs, videoElement, hasLiveCamera) {
    if (this.mode === 'training') {
      this.updateTrainingTargets(dt);
      return this.targets;
    }

    if (!hasLiveCamera) {
      // Fall back visually to training targets when camera isn't available
      this.updateTrainingTargets(dt);
      this.statusText = 'لا توجد كاميرا — أهداف تدريب بديلة';
      return this.targets;
    }

    if (this.mode === 'ai' && this.aiDetector) {
      if (nowMs - this.lastInferenceAt >= 200) {
        this.lastInferenceAt = nowMs;
        this.runAiDetection(nowMs, videoElement);
      }
      return this.targets;
    }

    // Default lightweight detection (throttled ~12 Hz for low heat/battery)
    if (nowMs - this.lastInferenceAt >= 85) {
      this.lastInferenceAt = nowMs;
      this.runLiteDetection(videoElement);
    }
    return this.targets;
  }

  updateTrainingTargets(dt) {
    const out = [];
    for (const bot of this.trainingTargets) {
      if (bot.respawnTimer > 0) {
        bot.respawnTimer -= dt;
        if (bot.respawnTimer <= 0) {
          bot.x = 0.2 + Math.random() * 0.6;
          bot.y = 0.25 + Math.random() * 0.38;
          const angle = Math.random() * Math.PI * 2;
          bot.vx = Math.cos(angle) * (0.12 + Math.random() * 0.09);
          bot.vy = Math.sin(angle) * (0.08 + Math.random() * 0.06);
        }
        continue;
      }

      bot.x += bot.vx * dt;
      bot.y += bot.vy * dt;
      bot.pulse += dt * 4;

      if (bot.x < 0.16 || bot.x > 0.84) bot.vx *= -1;
      if (bot.y < 0.22 || bot.y > 0.68) bot.vy *= -1;
      bot.x = Math.min(0.84, Math.max(0.16, bot.x));
      bot.y = Math.min(0.68, Math.max(0.22, bot.y));

      const w = bot.radius * 1.5;
      const h = bot.radius * 1.9;
      out.push({
        id: bot.id,
        kind: 'training',
        label: bot.label,
        confidence: 0.99,
        box: { x: bot.x - w / 2, y: bot.y - h / 2, w, h },
        center: { x: bot.x, y: bot.y },
        teamColor: '#ff3b5c',
        pulse: bot.pulse
      });
    }
    this.targets = out;
  }

  markTargetHit(targetId) {
    if (this.mode !== 'training' && this.targets.some((t) => t.kind !== 'training')) {
      return;
    }
    const bot = this.trainingTargets.find((b) => b.id === targetId);
    if (bot) {
      bot.respawnTimer = 0.85;
    }
  }

  runAiDetection(nowMs, videoElement) {
    try {
      const result = this.aiDetector.detectForVideo(videoElement, nowMs);
      const vw = videoElement.videoWidth || 1;
      const vh = videoElement.videoHeight || 1;

      this.targets = (result.detections || [])
        .filter((d) => d.categories && d.categories[0] && d.categories[0].score >= 0.48 - this.sensitivity * 0.22)
        .map((d, idx) => {
          const bb = d.boundingBox;
          const x = bb.originX / vw;
          const y = bb.originY / vh;
          const w = bb.width / vw;
          const h = bb.height / vh;
          return {
            id: `person-${idx}`,
            kind: 'person',
            label: 'PLAYER',
            confidence: d.categories[0].score,
            box: { x, y, w, h },
            center: { x: x + w / 2, y: y + h / 2 },
            teamColor: null // V3 hook: sample torso shirt color or QR badge inside box
          };
        });
    } catch {
      this.mode = 'lite';
      this.statusText = 'تحويل تلقائي للكشف الخفيف';
    }
  }

  runLiteDetection(videoElement) {
    const w = this.probeCanvas.width;
    const h = this.probeCanvas.height;
    this.probeCtx.drawImage(videoElement, 0, 0, w, h);
    const frame = this.probeCtx.getImageData(0, 0, w, h).data;

    if (!this.prevFrameData) {
      this.prevFrameData = new Uint8ClampedArray(frame);
      this.targets = [];
      return;
    }

    // Measure motion inside a central targeting grid and pick strongest moving blob.
    const threshold = 42 - this.sensitivity * 22; // Lower threshold when sensitivity is higher
    let activeCount = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;

    for (let y = 10; y < h - 10; y += 2) {
      for (let x = 12; x < w - 12; x += 2) {
        const i = (y * w + x) * 4;
        const diff =
          Math.abs(frame[i] - this.prevFrameData[i]) +
          Math.abs(frame[i + 1] - this.prevFrameData[i + 1]) +
          Math.abs(frame[i + 2] - this.prevFrameData[i + 2]);

        if (diff > threshold * 3) {
          activeCount++;
          sumX += x;
          sumY += y;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    this.prevFrameData.set(frame);

    const minPixels = Math.max(12, Math.round(42 - this.sensitivity * 26));
    if (activeCount >= minPixels) {
      const cx = sumX / activeCount / w;
      const cy = sumY / activeCount / h;
      const bw = Math.min(0.42, Math.max(0.14, (maxX - minX) / w));
      const bh = Math.min(0.55, Math.max(0.22, (maxY - minY) / h));
      const confidence = Math.min(0.95, activeCount / (minPixels * 4));

      this.targets = [
        {
          id: 'motion-1',
          kind: 'motion',
          label: 'TARGET',
          confidence,
          box: { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh },
          center: { x: cx, y: cy },
          teamColor: null
        }
      ];
    } else {
      this.targets = [];
    }
  }

  /**
   * Returns the best target currently overlapping the center reticle.
   */
  getLockedTarget() {
    const aimX = 0.5;
    const aimY = 0.5;
    const pad = 0.04 + this.sensitivity * 0.045;

    let best = null;
    let bestDist = Infinity;

    for (const target of this.targets) {
      const { x, y, w, h } = target.box;
      const inside =
        aimX >= x - pad && aimX <= x + w + pad && aimY >= y - pad && aimY <= y + h + pad;

      if (!inside) continue;

      const dx = target.center.x - aimX;
      const dy = target.center.y - aimY;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = target;
      }
    }

    return best;
  }
}
