// Keep fractional deadlines: a 16.67 ms threshold between two consecutive
// callbacks can otherwise drop a whole frame on a 60 Hz display.
export class FrameBudget {
  constructor() {
    this.scale = 1;
    this.fps = 0;
    this.reset();
  }
  reset() {
    this.deadline = this.start = null;
    this.frames = this.good = 0;
  }
  due(now) {
    const step = 1000 / 60;
    if (this.deadline == null || now - this.deadline > 500) {
      this.reset();
      this.start = this.deadline = now;
    }
    if (now + 1 < this.deadline) return false;
    this.deadline += step;
    if (this.deadline <= now) this.deadline = now + step;
    const elapsed = now - this.start;
    if (elapsed >= 1500) {
      this.fps = Math.round((this.frames * 1000) / elapsed);
      this.good = this.fps >= 57 ? this.good + 1 : 0;
      if (this.fps < 49) this.scale = Math.max(0.52, this.scale - 0.16);
      if (this.good >= 3) {
        this.scale = Math.min(1, this.scale + 0.08);
        this.good = 0;
      }
      this.frames = 0;
      this.start = now;
    }
    this.frames++;
    return true;
  }
}
