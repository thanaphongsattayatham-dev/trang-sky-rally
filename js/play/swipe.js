/**
 * Swipe Up Gesture Detector (Touch + Pointer)
 * - ตรวจจับการปัดขึ้นบนลานปา (คำนวณความเร็ว + องศา)
 * - วาดเส้นเอฟเฟกต์ตามนิ้วแบบเรียลไทม์บน Canvas
 * - การันตีพลังขั้นต่ำให้เด็กเล็ก รูดเบาแค่ไหนก็บินได้ไกลไม่เสียใจ
 */

import { CONFIG } from '../config.js';
import { clamp } from '../utils.js';

export class SwipeController {
  /**
   * @param {Object} options
   * @param {HTMLElement} options.padElement
   * @param {HTMLCanvasElement} options.trailCanvas
   * @param {Function} options.onPowerPreview (power01: number) => void
   * @param {Function} options.onSwipeLaunch ({ power, angleDeg }) => void
   */
  constructor({ padElement, trailCanvas, onPowerPreview, onSwipeLaunch }) {
    this.pad = padElement;
    this.canvas = trailCanvas;
    this.ctx = trailCanvas?.getContext('2d') || null;
    this.onPowerPreview = onPowerPreview;
    this.onSwipeLaunch = onSwipeLaunch;

    this.enabled = true;
    this.activePointerId = null;
    this.startPoint = null;
    this.points = [];

    this._resizeCanvas();
    window.addEventListener('resize', () => this._resizeCanvas());
    this._bindEvents();
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.enabled) {
      this._resetPointer();
    }
  }

  _resizeCanvas() {
    if (!this.canvas || !this.pad) return;
    const rect = this.pad.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  _bindEvents() {
    if (!this.pad) return;

    this.pad.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.activePointerId !== null) return;
      this.activePointerId = e.pointerId;
      this.pad.setPointerCapture?.(e.pointerId);
      this.pad.classList.add('is-swiping');

      const pt = this._localPoint(e);
      this.startPoint = pt;
      this.points = [pt];
      this._drawTrail();
    });

    this.pad.addEventListener('pointermove', (e) => {
      if (!this.enabled || e.pointerId !== this.activePointerId) return;
      const pt = this._localPoint(e);
      this.points.push(pt);
      if (this.points.length > 24) this.points.shift();

      this._drawTrail();

      // แสดงแถบพลังแบบเรียลไทม์ขณะลากนิ้วขึ้น
      const dy = this.startPoint.y - pt.y;
      if (dy > 10) {
        const previewPower = clamp(dy / 110, 0.2, 1);
        this.onPowerPreview?.(previewPower);
      }
    });

    const finishSwipe = (e) => {
      if (e.pointerId !== this.activePointerId) return;
      const endPt = this._localPoint(e);
      this.points.push(endPt);

      const dy = this.startPoint.y - endPt.y; // บวก = ปัดขึ้น
      const dx = endPt.x - this.startPoint.x;
      const dtMs = Math.max(30, endPt.t - this.startPoint.t);

      this._resetPointer();

      // ต้องปัดขึ้นอย่างน้อย 24px ถึงจะนับว่าปา
      if (dy < 24) {
        this.onPowerPreview?.(0);
        return;
      }

      // ความเร็วปัด (px/ms) -> แปลงเป็น power ระหว่าง minPower..maxPower
      const velocity = dy / dtMs;
      const rawPower = clamp(velocity / 1.45, 0, 1);
      const power = clamp(
        CONFIG.physics.minPower + rawPower * (CONFIG.physics.maxPower - CONFIG.physics.minPower),
        CONFIG.physics.minPower,
        CONFIG.physics.maxPower
      );

      // องศาปัดซ้าย/ขวาเล็กน้อย -> ปรับมุมปล่อยเครื่องบิน 20–48 องศา
      const tiltRatio = clamp(-dx / Math.max(40, dy), -1, 1);
      const angleDeg = clamp(
        CONFIG.physics.defaultLaunchAngleDeg + tiltRatio * 14,
        CONFIG.physics.minLaunchAngleDeg,
        CONFIG.physics.maxLaunchAngleDeg
      );

      this.onPowerPreview?.(power);
      this.onSwipeLaunch?.({ power, angleDeg });
    };

    this.pad.addEventListener('pointerup', finishSwipe);
    this.pad.addEventListener('pointercancel', () => {
      this._resetPointer();
      this.onPowerPreview?.(0);
    });
  }

  _localPoint(e) {
    const rect = this.pad.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      t: performance.now(),
    };
  }

  _drawTrail() {
    if (!this.ctx || !this.canvas) return;
    const rect = this.pad.getBoundingClientRect();
    this.ctx.clearRect(0, 0, rect.width, rect.height);

    if (this.points.length < 2) return;

    this.ctx.save();
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    for (let i = 1; i < this.points.length; i++) {
      const p0 = this.points[i - 1];
      const p1 = this.points[i];
      const ratio = i / this.points.length;
      this.ctx.strokeStyle = `rgba(16, 217, 168, ${ratio * 0.85})`;
      this.ctx.lineWidth = 4 + ratio * 10;
      this.ctx.beginPath();
      this.ctx.moveTo(p0.x, p0.y);
      this.ctx.lineTo(p1.x, p1.y);
      this.ctx.stroke();
    }
    this.ctx.restore();
  }

  _resetPointer() {
    this.activePointerId = null;
    this.startPoint = null;
    this.points = [];
    this.pad?.classList.remove('is-swiping');
    if (this.ctx && this.pad) {
      const rect = this.pad.getBoundingClientRect();
      this.ctx.clearRect(0, 0, rect.width, rect.height);
    }
  }
}
