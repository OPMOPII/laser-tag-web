export class CameraController {
  constructor(videoElement) {
    this.video = videoElement;
    this.stream = null;
    this.active = false;
    this.facingMode = 'environment';
  }

  async start() {
    if (this.active && this.stream) return { ok: true, mode: 'camera' };

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return { ok: false, reason: 'الكاميرا غير مدعومة في هذا المتصفح (يتطلب HTTPS أو localhost).' };
    }

    try {
      // Capped resolution & framerate to keep mid-range phones cool and responsive.
      const constraints = {
        audio: false,
        video: {
          facingMode: { ideal: this.facingMode },
          width: { ideal: 1280, max: 1280 },
          height: { ideal: 720, max: 720 },
          frameRate: { ideal: 30, max: 30 }
        }
      };

      this.stream = await navigator.mediaDevices.getUserMedia(constraints);
      this.video.srcObject = this.stream;
      this.video.setAttribute('playsinline', '');
      this.video.setAttribute('muted', '');
      this.video.muted = true;

      await this.video.play();
      this.active = true;
      return { ok: true, mode: 'camera' };
    } catch (error) {
      this.active = false;
      const reason =
        error && error.name === 'NotAllowedError'
          ? 'تم رفض إذن الكاميرا — تم التبديل إلى وضع المحاكاة.'
          : 'تعذر تشغيل الكاميرا — تم التبديل إلى وضع المحاكاة.';
      return { ok: false, reason };
    }
  }

  stop() {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.srcObject = null;
    this.active = false;
  }

  hasLiveFrame() {
    return this.active && this.video.readyState >= 2 && this.video.videoWidth > 0;
  }
}
