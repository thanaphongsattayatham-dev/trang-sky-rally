import { FrameBudget } from './frame-budget.js';
import { pilot, makeCourse, metersAt, speedAt, laneAt } from '../tv/tv-physics.js';
import { restore } from '../tv/arena.js';
import { heightAt } from '../tv/race-skills.js';
import { CONFIG } from '../config.js';
const byId = (id) => document.getElementById(id);
const goal = CONFIG.gameplay.raceDurationSec;
const symbols = { storm: '🌪', barrier: '🛡', zap: '⚡', rocket: '🚀', magnet: '🧲' };
export class LiveView {
  constructor(app) {
    this.app = app;
    this.budget = new FrameBudget();
    this.failed = false;
    this.box = app.el.statusOverlay;
    this.canvas = byId('flight-view');
    const quality = byId('race-quality');
    const applyQuality = () => {
      quality.textContent = this.lightweight ? 'ภาพลื่น' : 'ภาพคม HD';
      quality.setAttribute('aria-pressed', String(!this.lightweight));
      if (this.scene) {
        this.budget.reset();
        this.scene.resolutionScale = this.budget.scale = 1;
        this.scene.lightweight = this.lightweight;
        this.scene.resize();
      }
    };
    try {
      this.lightweight = localStorage.getItem('rally-lightweight') === '1';
    } catch {}
    applyQuality();
    quality.onclick = () => {
      this.lightweight = !this.lightweight;
      applyQuality();
      try {
        localStorage.setItem('rally-lightweight', this.lightweight ? '1' : '0');
      } catch {}
    };
    this.applyQuality = applyQuality;
    byId('switch-tv').onclick = () => this.fallback();
    this.canvas.addEventListener('webglcontextlost', () => {
      this.failed = true;
      if (this.data) this.fallback();
    });
    const block = (e) => {
      if (this.box.classList.contains('is-pilot') && e.cancelable) e.preventDefault();
    };
    for (const type of [
      'dblclick',
      'contextmenu',
      'gesturestart',
      'gesturechange',
      'gestureend',
      'touchmove',
      'selectstart',
      'dragstart',
    ])
      this.box.addEventListener(type, block, { passive: false });

    // ป้องกัน iOS Safari / Android Chrome ซูมเข้าเมื่อแตะปุ่มเลี้ยวรัวๆ (tap tap) โดยเฉพาะตอนปุ่มเพิ่ง disabled!
    const blockGlobalZoom = (e) => {
      if (e.cancelable) e.preventDefault();
    };
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(type, blockGlobalZoom, { passive: false });
    }
    document.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches && e.touches.length > 1 && !e.target?.closest?.('#live-steer-box button') && e.cancelable) {
          e.preventDefault();
        }
      },
      { passive: false },
    );
    let lastTouchEndAt = 0;
    this.box.addEventListener(
      'touchend',
      (e) => {
        if (!this.box.classList.contains('is-pilot') || !e.cancelable) return;
        const now = performance.now();
        const isClickOnlyBtn = Boolean(e.target?.closest?.('#switch-tv, #race-quality, #btn-status-cancel'));
        // ปุ่มเลี้ยว/บูสต์/ไอเทมทำงานบน pointerdown อยู่แล้ว -> ยกเลิก touchend เสมอเพื่อกัน double-tap zoom 100%
        if (!isClickOnlyBtn || now - lastTouchEndAt < 380) {
          e.preventDefault();
        }
        lastTouchEndAt = now;
      },
      { passive: false },
    );
    const reset = () => this.box.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'));
    this.box.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('button:enabled');
      if (b) {
        b.classList.add('pressed');
        b.setPointerCapture(e.pointerId);
      }
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      this.box.addEventListener(type, (e) => e.target.closest('button')?.classList.remove('pressed'));
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', reset);
  }
  fallback() {
    this.app.controller = true;
    this.stop();
    this.app._move(0);
  }
  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.budget.reset();
    this.data = null;
    this.box.classList.remove('racing');
    byId('cockpit').hidden = true;
  }
  update(data, seat) {
    if (data.phase === 'joining' && !this.module && !this.app.controller)
      this.module = import('../tv/tv-scene.js').catch(() => null);
    if (seat.pose?.controller) this.app.controller = true;
    if (
      !seat.pose ||
      this.app.controller ||
      seat.pose.controller ||
      !['countdown', 'flying'].includes(data.phase)
    ) {
      this.stop();
      return;
    }
    if (this.failed) return this.fallback();
    this.box.classList.add('racing');
    byId('cockpit').hidden = false;
    if (this.id !== seat.launchId) {
      this.id = seat.launchId;
      this.slot = seat.slot;
      this.course = makeCourse(data.round * 7919);
      this.players = data.seats.map((s) =>
        pilot(
          {
            ...s,
            ...s.pose,
            modelId: s.pose.model,
            textureUrl: s.slot === seat.slot ? this.app.request?.textureUrl : null,
          },
          s.slot,
        ),
      );
      this.last = 0;
      this.visualTime = 0;
      this._hud = {};
      this._storms = [];
    }
    this.data = data;
    this.seat = seat;
    this.received = performance.now();
    this._storms = (data.storms || []).map((s) => ({ ...s, sky: s.sky ?? undefined }));
    for (const s of data.seats) {
      const p = this.players[s.slot];
      restore(p, s, this.course);
      p.sample = s.pose.progress / 1000;
      // ห้ามกระชาก progress ถอยหลังเมื่อแพ็กเก็ต Firebase มาช้า (snap เฉพาะเฟรมแรก/จบเกม/หลุดเกิน 2.2 วิ)
      if (!this.last || p.finish !== null || Math.abs(p.sample - p.progress) > 2.2) {
        p.progress = p.sample;
      }
      p.target = s.lane;
    }
    const setHud = (id, val) => {
      if (this._hud[id] !== val) {
        this._hud[id] = val;
        byId(id).textContent = val;
      }
    };
    setHud('race-place', '#' + seat.rank + ' / ' + data.seats.length);
    setHud('race-speed', (data.phase === 'countdown' ? 0 : Math.round(seat.pose.speed * 0.36)) + ' km/h');
    setHud('race-name', seat.slot + 1 + '  ' + seat.name);
    setHud('race-points', seat.score.toLocaleString('en-US') + ' PT');
    setHud('race-time', data.remaining + ' วิ');
    const item = this.app.el.use;
    item.hidden = false;
    if (data.phase === 'countdown') item.disabled = true;
    item.dataset.icon = seat.item ? symbols[seat.item] || '✦' : '?';
    item.textContent = seat.item ? seat.itemName : seat.pose.auto ? 'ออโต้' : 'ไอเทม';
    this.app.el.dash.dataset.icon = 'ϟ';
    if (!this.scene && !this.loading) {
      this.loading = (this.module || import('../tv/tv-scene.js'))
        .then(({ TVScene }) => {
          this.scene = new TVScene(this.canvas, true);
          this.applyQuality();
          if (this.data) this.raf = requestAnimationFrame(this.frame);
        })
        .catch((e) => {
          console.warn(e);
          this.failed = true;
          if (this.data) this.fallback();
        });
    } else if (this.scene && !this.raf) this.raf = requestAnimationFrame(this.frame);
  }
  frame = (now) => {
    if (!this.data) return;
    try {
      if (this.budget.due(now)) {
        if (this.scene.resolutionScale !== this.budget.scale) {
          this.scene.resolutionScale = this.budget.scale;
          this.scene.resize();
        }
        this.draw(now);
      }
      this.raf = requestAnimationFrame(this.frame);
    } catch (e) {
      console.warn(e);
      this.failed = true;
      this.fallback();
    }
  };
  draw(now) {
    const dt = this.last ? Math.min(0.05, Math.max(0.001, (now - this.last) / 1000)) : 1 / 60;
    this.last = now;
    const { data, seat } = this,
      live = data.phase === 'flying';
    const age = Math.max(0, (now - this.received) / 1000),
      delta = live ? Math.min(0.65, age) : 0;
    const targetTime = data.time + delta;
    if (!this.visualTime || !live || Math.abs(targetTime - this.visualTime) > 1.8) {
      this.visualTime = Math.max(this.visualTime, targetTime);
    } else {
      const tErr = targetTime - this.visualTime;
      const tPace = tErr >= 0 ? Math.min(1.22, 1 + tErr * 1.8) : Math.max(0.82, 1 + tErr * 1.4);
      this.visualTime += dt * tPace;
    }
    const t = this.visualTime;
    const altAlpha = 1 - Math.exp(-dt * 14);
    for (const p of this.players) {
      const target = p.slot === this.slot ? this.app.lane : p.target;
      if (p.lane !== target) {
        p.from = laneAt(p, t);
        p.changedAt = live ? t : -1;
        p.lane = target;
      }
      const rate = p.speed / speedAt(p.sample);
      const estimate = Math.min(goal, p.sample + delta * rate);
      if (live && p.finish === null) {
        // Monotonic Forward Dead-Reckoning: เดินหน้าลื่น 60 FPS ตลอด ไม่มีวันชักกลับหลัง!
        const err = estimate - p.progress;
        const pace = err >= 0 ? Math.min(1.38, 1 + err * 2.8) : Math.max(0.68, 1 + err * 1.9);
        p.progress = Math.min(goal, p.progress + dt * rate * pace);
      } else {
        p.progress = Math.min(goal, p.progress + (estimate - p.progress) * Math.min(1, dt * 12));
      }
      p.distance = metersAt(p.progress);
      const targetAlt = heightAt(p.sky, p.distance);
      p.altitude = p.altitude == null ? targetAlt : p.altitude + (targetAlt - p.altitude) * altAlpha;
      if (p.nextRow == null || p.nextRow > this.course.length || (p.nextRow > 0 && this.course[p.nextRow - 1].at > p.progress)) {
        p.nextRow = 0;
      }
      while (p.nextRow < this.course.length && this.course[p.nextRow].at <= p.progress) p.nextRow++;
      const trail = this.course[p.nextRow]?.trail || [];
      p.trailIndex = 0;
      while (trail[p.trailIndex]?.at <= p.progress) p.trailIndex++;
    }
    const me = this.players[this.slot];
    const countdown = Math.max(0, data.countdownLeft - age);
    this.scene.update(
      dt,
      this.players,
      this.course,
      t,
      data.phase,
      this._storms,
      countdown,
      { slot: this.slot },
    );
    byId('race-meter').firstElementChild.style.transform = 'scaleX(' + me.distance / metersAt(goal) + ')';
    const call = byId('race-call');
    const row = this.course[me.nextRow];
    const text =
      age > 1.6
        ? 'รอสัญญาณทีวี…'
        : !live
          ? String(Math.max(1, Math.ceil(countdown)))
          : seat.finish != null
            ? 'เข้าเส้นชัย!'
            : seat.perfect && t < 1.15
              ? 'PERFECT START!'
              : t <= 0.65
                ? 'GO!'
                : seat.shock
                  ? '⚡ ระวังสายฟ้า'
                  : seat.gold
                    ? 'OVERDRIVE ×2'
                    : me.slowUntil > t
                      ? 'ชนแล้ว!'
                      : me.rocketUntil > t
                        ? 'ROCKET!'
                        : me.dashUntil > t
                          ? 'DASH!'
                          : row?.launch && -row.z - me.distance < 66
                            ? '↑ ทางลอยฟ้า'
                            : me.sky
                              ? '★ ' + seat.stars + '/3'
                              : seat.shield
                                ? '🛡 มีโล่'
                                : '';
    if (call.textContent !== text) call.textContent = text;
    call.classList.toggle('go', !live || t < 1.15);
  }
}
