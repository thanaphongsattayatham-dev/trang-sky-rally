import { LiveView } from './live-view.js';
import { CONFIG, getPlaneModel } from '../config.js';
import { sanitizeName, formatNumber, formatDistance, generateId, randRange, safeVibrate } from '../utils.js';
import { createTransport, TRANSPORT_EVENTS, CONNECTION_STATUS } from '../transport.js';
import { GameAudio } from '../audio.js';
import { PaperFold3D, FOLD_STEPS } from './paper-fold-3d.js';
import { SwipeController } from './swipe.js';
import { downloadResultCard } from './result-card.js';

const LIVERIES = ['red','blue','green','orange','purple','pink'];
const ACTIVE_KEY = 'trang_rally_active_v3';

// A refresh should reattach to the original launch, never submit it again.
function readActive() {
  try {
    if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') return null;
    return JSON.parse(sessionStorage.getItem(ACTIVE_KEY));
  } catch {
    return null;
  }
}

export class PlayApp {
  constructor() {
    this.el = {
      connDot: document.getElementById('play-conn-dot'),
      connText: document.getElementById('play-conn-text'),
      airspaceChip: document.getElementById('play-airspace-chip'),
      bestValue: document.getElementById('personal-best-value'),
      nameInput: document.getElementById('pilot-name-input'),
      studioCanvas: document.getElementById('studio-3d-canvas'),
      // Tabs & Panels
      tabSelect: document.getElementById('tab-select'),
      tabFold: document.getElementById('tab-fold'),
      tabDecorate: document.getElementById('tab-decorate'),
      tabLaunch: document.getElementById('tab-launch'),
      panelSelect: document.getElementById('panel-select'),
      panelFold: document.getElementById('panel-fold'),
      panelDecorate: document.getElementById('panel-decorate'),
      panelLaunch: document.getElementById('panel-launch'),
      // Stage overlays
      selectModelBadge: document.getElementById('select-model-badge'),
      stageModelName: document.getElementById('stage-model-name'),
      stageModelTagline: document.getElementById('stage-model-tagline'),
      foldGuideOverlay: document.getElementById('fold-guide-overlay'),
      foldStepTitle: document.getElementById('fold-step-title'),
      foldStepHint: document.getElementById('fold-step-hint'),
      foldArrowAnim: document.getElementById('fold-arrow-anim'),
      decorateHintPill: document.getElementById('decorate-hint-pill'),
      // Step 1: Select model
      modelGrid: document.getElementById('model-grid'),
      btnGoFold: document.getElementById('btn-go-fold'),
      // Step 2: Fold
      foldDots: Array.from(document.querySelectorAll('#fold-progress-dots .fold-dot')),
      btnFoldStep: document.getElementById('btn-fold-step'),
      btnAutoFold: document.getElementById('btn-auto-fold'),
      btnBackSelect: document.getElementById('btn-back-select'),
      btnResetFold: document.getElementById('btn-reset-fold'),
      // Step 3: Decorate
      btnToolRotate: document.getElementById('btn-tool-rotate'),
      btnToolPaint: document.getElementById('btn-tool-paint'),
      btnToolSticker: document.getElementById('btn-tool-sticker'),
      btnClearPaint: document.getElementById('btn-clear-paint'),
      colorPicker: document.getElementById('color-picker'),
      patternPaletteRow: document.getElementById('pattern-palette-row'),
      patternPicker: document.getElementById('pattern-picker'),
      paintPaletteRow: document.getElementById('paint-palette-row'),
      paintPicker: document.getElementById('paint-picker'),
      stickerPaletteRow: document.getElementById('sticker-palette-row'),
      stickerPicker: document.getElementById('sticker-picker'),
      btnGoLaunch: document.getElementById('btn-go-launch'),
      // Step 4: Launch + Airspace Guard
      launchAirspaceBanner: document.getElementById('launch-airspace-banner'),
      launchAirspaceIcon: document.getElementById('launch-airspace-icon'),
      launchAirspaceTitle: document.getElementById('launch-airspace-title'),
      launchAirspaceDesc: document.getElementById('launch-airspace-desc'),
      btnReeditPlane: document.getElementById('btn-reedit-plane'),
      launchPad: document.getElementById('launch-pad'),
      launchPadHint: document.getElementById('launch-pad-hint'),
      swipeTrail: document.getElementById('swipe-trail-canvas'),
      powerBars: Array.from(document.querySelectorAll('#power-bars .power-bar')),
      powerLabel: document.getElementById('power-label'),
      btnLaunchFallback: document.getElementById('btn-launch-fallback'),
      // Status & Live Steer Overlay
      statusOverlay: document.getElementById('play-status-overlay'),
      statusIcon: document.getElementById('status-overlay-icon'),
      statusTitle: document.getElementById('status-overlay-title'),
      statusDesc: document.getElementById('status-overlay-desc'),
      statusQueueBadge: document.getElementById('status-queue-badge'),
      liveSteerBox: document.getElementById('live-steer-box'),
      laneButtons: Array.from(document.querySelectorAll('.lane-controls button[data-step]')),
      laneLights: Array.from(document.querySelectorAll('#lane-track span')),
      laneHint: document.getElementById('lane-hint'),
      laneScore: document.getElementById('lane-score'),
      laneTimer: document.getElementById('lane-timer'),
      dash: document.getElementById('dash'),
      use: document.getElementById('use-item'),
      laneBonus: document.getElementById('lane-bonus'),
      btnStatusCancel: document.getElementById('btn-status-cancel'),
      // Result Overlay
      resultOverlay: document.getElementById('play-result-overlay'),
      resultBadge: document.getElementById('result-badge'),
      resultPilotName: document.getElementById('result-pilot-name'),
      resultModelName: document.getElementById('result-model-name'),
      resultScore: document.getElementById('result-score'),
      resultDistance: document.getElementById('result-distance'),
      resultRings: document.getElementById('result-rings'),
      resultRank: document.getElementById('result-rank'),
      btnPlayAgain: document.getElementById('btn-play-again'),
      btnSavePng: document.getElementById('btn-save-png'),
    };

    this.resume = readActive();
    this.transport = createTransport({ role: 'play', clientId: this.resume?.clientId });
    this.audio = new GameAudio();
    this.fold3d = null;
    this.swipe = null;

    // 4-step studio state
    this.studioStep = 'select'; // 'select' | 'fold' | 'decorate' | 'launch'
    this.state = 'ready'; // 'ready' | 'queued' | 'flying' | 'result'

    // Customization choices
    this.selectedModel = CONFIG.planeModels[0].id;
    this.selectedColor = 'white';
    this.selectedPattern = 'solid';
    this.selectedPaint = CONFIG.paintColors[0];
    this.selectedSticker = CONFIG.stickers[0].id;

    this.airspace = { phase: 'clear', seats: [], queue: [] };
    this.activeLaunchId = null;
    this.personalBest = this._loadPersonalBest();
    this.lastSnapshotAt = 0;
    this.lastReceiptAt = 0;
    this.lane = 1;
    this.pendingDash = 0;
    this.lastDashSeq = 0;
    this.lastItemSeq = 0;
    this.pendingItem = 0;
    this.seq = 0;
    // ระบบตัดการเชื่อมต่ออัตโนมัติ (คืนสล็อต Firebase 100 เครื่องพร้อมกัน)
    this._lastActivityAt = Date.now();
    this._bgSleepTimer = null;
    this._resultSleepTimer = null;
    this._idleCheckTimer = null;
  }

  async start() {
    this.liveView = new LiveView(this);
    this._loadSavedName();
    this._init3DStudio();
    this._buildModelSelector();
    this._buildDecoratePickers();
    this._updatePersonalBestUI();
    this._bindControls();
    this._initSwipe();
    this._selectModel(this.selectedModel);
    this._setStudioStep('select');

    this.transport.onStatusChange((status) => this._updateConnectionUI(status));

    const E = TRANSPORT_EVENTS;
    this.transport.on(E.AIRSPACE_STATUS, (data) => this._applyAirspaceSnapshot(data));
    this.transport.on(E.LANE_ACK, (data) => this._ack(data));
    this.transport.on(E.ROUND_CANCELLED, (data) => {
      if (this._isMyLaunch(data)) this._cancelled();
    });
    this.transport.on(E.PLANE_RESULT, (data) => this._receiveResult(data));
    if (this.resume?.launchId) {
      this.request = this.resume;
      this.activeLaunchId = this.resume.launchId;
      this.state = 'queued';
      this.confirmed = true;
      this.lastReceiptAt = this.lastPoll = performance.now();
      this._showStatusOverlay({ icon: '🛫', title: 'กำลังกลับเข้าสนาม…', desc: 'รอข้อมูลจากจอทีวี' });
    }
    await this.transport.connect();
    if (this.resume) this._recover(true);
    setInterval(() => this._recover(), 650);
    this._initAutoDisconnectGuards();
    window.__PLAY_APP__ = this;
  }

  /**
   * ระบบตัดการเชื่อมต่ออัตโนมัติ 3 เงื่อนไข (คืนสล็อต Firebase ให้คนอื่นทันที ไม่มีค้างแท็บ!):
   * 1) เล่นจบขึ้นหน้าสรุปผล -> ตัดทันที (เซฟ PNG ออฟไลน์ได้ ต่อใหม่เมื่อกดเล่นอีกรอบ)
   * 2) สลับแอป/พักหน้าจอ -> ตัดหลัง 5 วิ (ยกเว้นตอนกำลังแข่ง/รอคิว) พอกลับมาเปิดหน้าเว็บต่อให้อัตโนมัติ
   * 3) เปิดค้างไม่แตะจอเกิน 2.5 นาที -> ตัดอัตโนมัติ แตะหน้าจอใหม่ต่อให้ทันที
   */
  _initAutoDisconnectGuards() {
    const bgMs = CONFIG.transport.backgroundDisconnectMs ?? 5000;
    const idleMs = CONFIG.transport.idleDisconnectMs ?? 150000;

    const markActive = () => {
      this._lastActivityAt = Date.now();
      // ถ้าพักการเชื่อมต่อเพราะ Idle/Background อยู่ ให้ปลุกกลับมาทันทีเมื่อแตะจอ (ยกเว้นอยู่หน้าสรุปผล)
      if (this.transport.isSleeping() && this.state !== 'result') {
        this._wakeConnection();
      }
    };
    for (const evt of ['pointerdown', 'touchstart', 'keydown', 'input']) {
      window.addEventListener(evt, markActive, { passive: true });
    }

    document.addEventListener('visibilitychange', () => {
      clearTimeout(this._bgSleepTimer);
      if (document.hidden) {
        if (this.state !== 'flying' && this.state !== 'queued') {
          this._bgSleepTimer = setTimeout(() => {
            if (document.hidden && this.state !== 'flying' && this.state !== 'queued') {
              this._enterSleep();
            }
          }, bgMs);
        }
      } else {
        this._lastActivityAt = Date.now();
        if (this.state !== 'result') {
          this._wakeConnection();
        }
        this._recover(true);
      }
    });

    window.addEventListener('pagehide', () => {
      clearTimeout(this._bgSleepTimer);
      if (this.state !== 'flying' && this.state !== 'queued') {
        this._enterSleep();
      }
    });

    window.addEventListener('pageshow', () => {
      this._lastActivityAt = Date.now();
      if (this.state !== 'result') {
        this._wakeConnection();
        this._recover(true);
      }
    });

    this._idleCheckTimer = setInterval(() => {
      if (this.transport.isSleeping()) return;
      if (this.state === 'flying' || this.state === 'queued' || this.state === 'result') return;
      if (Date.now() - this._lastActivityAt >= idleMs) {
        this._enterSleep();
      }
    }, 15000);
  }

  _enterSleep() {
    clearTimeout(this._bgSleepTimer);
    clearTimeout(this._resultSleepTimer);
    this.transport.sleep();
  }

  async _wakeConnection() {
    clearTimeout(this._bgSleepTimer);
    clearTimeout(this._resultSleepTimer);
    if (!this.transport.isSleeping()) return;
    await this.transport.wake();
    this.transport.send(TRANSPORT_EVENTS.PING, { role: 'play' });
  }

  _receiveResult(result) {
    if (this._isMyLaunch(result)) this._showResultCard(result);
  }

  _cancelled() {
    this._resetAfterFlight();
    this.state = 'cancelled';
    this._showStatusOverlay({
      icon: '🛬',
      title: 'จบเที่ยวบินแล้ว',
      desc: 'ปาขึ้นจอเพื่อเข้ารอบใหม่ได้เลย',
      showCancel: true,
    });
  }

  async _recover(force = false) {
    if (!this.request) return;
    const now = performance.now();
    const gap = now - this.lastReceiptAt;
    if (gap > 4500) {
      if (this.liveView?.data) this.liveView.stop();
      this.el.btnStatusCancel.classList.remove('hidden');
      this.el.statusDesc.textContent = 'กำลังเชื่อมต่อจออีกครั้ง…';
    }
    if (!this.confirmed && now - this.lastAttempt > 1900 && gap < 15000) {
      this.lastAttempt = now;
      this.transport.send(TRANSPORT_EVENTS.LAUNCH_REQUEST, this.request);
    }
    if (!force && (gap < 1450 || now - this.lastPoll < 1200)) return;
    if (this.transport.mode !== 'local') return;
    this.lastPoll = now;
    const id = this.activeLaunchId;
    try {
      const res = await fetch('/api/state?clientId=' + encodeURIComponent(this.transport.clientId), {
        cache: 'no-store',
      });
      const data = await res.json();
      if (this.activeLaunchId !== id || !this.request) return;
      this._receiveResult(data.result);
      if (data.airspace && now >= this.lastSnapshotAt) this._applyAirspaceSnapshot(data.airspace);
      if (
        this.request &&
        this.confirmed &&
        gap > 4000 &&
        performance.now() - this.lastReceiptAt > 4000 &&
        performance.now() - this.lastSnapshotAt < 2200
      )
        this._cancelled();
    } catch {
      /* The relay will be retried on the next tick. */
    }
  }

  _applyAirspaceSnapshot(data) {
    if (!Array.isArray(data?.seats)) return;
    // Realtime Database drops empty arrays from JSON.
    data = { queue: [], results: [], ...data };
    if (data.tvInstanceId === this.airspace.tvInstanceId && data.seq <= this.airspace.seq) return;
    this.lastSnapshotAt = performance.now();
    this.airspace = data;
    this._updateAirspaceUI();
    if (!this.request) return;
    const result = data.results?.find((p) => this._isMyLaunch(p));
    if (result) return this._receiveResult(result);
    const seat = data.seats.find((p) => this._isMyLaunch(p));
    const queue = data.queue.findIndex((p) => this._isMyLaunch(p));
    if (!seat && queue < 0) return;
    this.confirmed = true;
    this.lastReceiptAt = this.lastSnapshotAt;
    if (queue >= 0) {
      this.state = 'queued';
      const rules = CONFIG.gameplay;
      const ahead = Math.floor(queue / rules.maxActivePlanes) + 1;
      const [phase, total] = {
        countdown: ['เตรียมออกตัว', rules.takeoffCountdownSec],
        flying: ['กำลังแข่ง', rules.raceDurationSec],
        summary: ['สรุปผล', rules.summaryDurationSec],
        joining: ['รอเพื่อน', rules.joinDurationSec],
      }[data.phase] || ['รอเริ่ม', 1];
      document.getElementById('queue-phase').textContent = phase + ' • เหลือ ' + data.remaining + ' วิ';
      const meter = document.getElementById('queue-progress');
      meter.max = total;
      meter.value = total - data.remaining;
      this._showStatusOverlay({
        icon: '🎟️',
        title: ahead === 1 ? 'ได้เล่นรอบถัดไป!' : 'อีก ' + ahead + ' รอบถึงคิว',
        queuePos: queue + 1,
        desc: 'เปิดหน้านี้ไว้ ถึงคิวแล้วเครื่องบินจะขึ้นจอเอง',
      });
      return;
    }
    const live = data.phase === 'flying';
    const allowed = seat.finish == null && (live || data.phase === 'countdown' || data.phase === 'joining');
    if (seat.finish != null) {
      this._stopLaneRetry();
      this.seq = seat.seq;
    }
    if (this.state !== 'flying' && allowed) safeVibrate([55, 60, 55]);
    this.state = allowed ? 'flying' : 'queued';
    const team = CONFIG.gameplay.pilots[seat.slot] || CONFIG.gameplay.pilots[0];
    const screen = [
      [],
      ['เต็มจอ'],
      ['ซ้าย', 'ขวา'],
      ['ซ้ายบน', 'ขวาบน', 'ล่าง'],
      ['ซ้ายบน', 'ขวาบน', 'ซ้ายล่าง', 'ขวาล่าง'],
    ][data.screenCount]?.[seat.slot];
    const position =
      (this.controller || seat.pose?.controller || !seat.pose) && data.phase !== 'joining' && screen
        ? ' • ' + screen
        : '';
    this.el.statusOverlay.style.setProperty('--pilot', team.color);
    this.el.statusOverlay.style.setProperty('--pilot-fill', team.fill);
    this._showStatusOverlay({
      icon: String(seat.slot + 1),
      title: seat.name + ' • สี' + team.name + position,
      desc: live
        ? seat.finish != null
          ? 'เข้าเส้นชัย! ' + seat.finish.toFixed(3) + ' วิ'
          : 'อันดับ ' + seat.rank + '  •  ' + seat.distance + ' ม.'
        : data.phase === 'countdown'
          ? 'เตรียมบิน! ลองกดซ้าย–ขวาได้เลย'
          : 'ลองกดซ้าย–ขวา รอเพื่อนอีก ' + data.remaining + ' วิ',
      showSteer: true,
    });
    this.canChallenge = data.phase === 'joining' && data.seats.length === 1;
    if (!this.canChallenge || seat.seq >= this.seq) this.challenge = this.canChallenge && seat.challenge;
    this.startReady = (data.phase === 'countdown' || seat.startWindow) && !seat.startUsed;
    if (seat.seq >= this.seq) this.pendingStart = false;
    this.updateDash(seat, live && allowed);
    const pulse = seat.perfect && !this.perfectSeen ? 'start' : seat.fx?.kind;
    if (live && pulse && (pulse === 'start' || this.lastPulse !== seat.fx?.at)) {
      this.perfectSeen = seat.perfect;
      this.lastPulse = seat.fx?.at;
      safeVibrate(
        {
          start: [65, 30, 80],
          gold: [35, 30, 35, 30, 95],
          rocket: 135,
          storm: [45, 25, 45],
          zap: [20, 15, 70],
          magnet: [25, 45, 25],
          shield: [18, 20, 60],
          barrier: 65,
          strike: [70, 25, 70],
        }[pulse] || 20,
      );
    }
    const btn = this.el.use;
    btn.hidden = !live;
    if (seat.seq >= this.seq) this.pendingItem = 0;
    this.itemNumber = (seat.uses || 0) + 1;
    const canUse = live && allowed && !!seat.item && seat.seq >= this.lastItemSeq && !this.pendingItem;
    if (canUse && btn.disabled) safeVibrate(28);
    btn.disabled = !canUse;
    btn.textContent = canUse ? 'ใช้' + seat.itemName : 'เก็บกล่อง ?';
    this.el.laneScore.textContent = formatNumber(seat.score);
    this.el.laneTimer.textContent = data.remaining + ' วิ';
    this.el.laneBonus.textContent =
      seat.finish != null
        ? 'รอสรุปผลรอบนี้'
        : seat.shock
          ? '⚡ ระวัง! ใช้เกราะหรือพุ่ง'
          : seat.gold
            ? 'OVERDRIVE • ทะลุได้ ×2'
            : seat.sky
              ? '★ เส้นทางลอยฟ้า ' + seat.stars + '/3 • ครบแล้วพลังเต็ม'
              : seat.dashing
                ? 'พุ่งอยู่! ฝ่าของแดงได้'
                : seat.energy === 100
                  ? 'กดพุ่งแซงหรือฝ่าอุปสรรคได้เลย'
                  : seat.drafting
                    ? 'จี้ท้ายอยู่ • เก็บพลังเพิ่ม!'
                    : seat.shield
                      ? '🛡️ มีโล่ • ชนแล้วพุ่งได้ 1 ครั้ง'
                      : seat.combo
                        ? '⭕ ' + seat.combo + '/3 • เก็บห่วงต่อเพื่อพุ่ง!'
                        : seat.boosted
                          ? '⚡ BOOST! พุ่งแซงเลย'
                          : 'ห่วง 3 วงพุ่งแรง • สายฟ้าพุ่งทันที';
    this._ack(seat);
    if (this.retry) this._drawLanes();
    this.liveView.update(data, seat);
  }

  updateDash(seat, active) {
    const button = this.el.dash;
    if (this.canChallenge) {
      button.disabled = false;
      button.style.setProperty('--fuel', 1);
      button.firstElementChild.textContent = this.challenge
        ? '★ ท้าเอซแล้ว • แตะเพื่อยกเลิก'
        : 'เล่นเดี่ยว • แตะท้าบอตระดับเซียน';
      return;
    }
    if (this.startReady || (seat.startUsed && (seat.startWindow || (!active && seat.finish == null)))) {
      button.disabled = !!this.pendingStart || !!seat.startUsed;
      button.style.setProperty('--fuel', 1);
      button.firstElementChild.textContent = seat.perfect
        ? 'PERFECT START!'
        : seat.startUsed
          ? 'ออกตัวปกติ'
          : active
            ? 'GO! กดเลย!'
            : 'กดตอนเห็น GO!';
      return;
    }
    // A direct ACK can beat the older, still fully charged status on another transport.
    const ready = active && seat.energy === 100 && !seat.dashing && seat.seq >= this.lastDashSeq;
    if (this.pendingDash && seat.seq >= this.seq) this.pendingDash = 0;
    this.dashNumber = (seat.dashes || 0) + 1;
    if (ready && button.disabled && !this.pendingDash) safeVibrate([45, 30, 60]);
    button.disabled = !ready || !!this.pendingDash;
    button.style.setProperty('--fuel', (seat.energy || 0) / 100);
    button.firstElementChild.textContent = !active
      ? seat.finish != null
        ? 'เข้าเส้นชัยแล้ว!'
        : 'จี้ท้ายเพื่อชาร์จพลัง'
      : seat.dashing
        ? '⚡ พุ่งทะลุ!'
        : ready
          ? '⚡ แตะเพื่อพุ่ง!'
          : 'พลังพุ่ง  ' + seat.energy + '%' + (seat.finalSprint ? '  ×2' : '');
  }

  dashNow() {
    if (this.state !== 'flying' || this.el.dash.disabled) return;
    if (this.canChallenge) {
      this.challenge = !this.challenge;
      this.updateDash(null, false);
      this._move(0);
      return;
    }
    this.el.dash.disabled = true;
    if (this.startReady) {
      this.pendingStart = true;
      this._move(0);
      return;
    }
    this.pendingDash = this.dashNumber;
    this.lastDashSeq = this.seq + 1;
    this._move(0);
    safeVibrate(45);
  }

  _bindLanes() {
    const use = () => {
      if (this.el.use.disabled || this.state !== 'flying') return;
      this.pendingItem = this.itemNumber;
      this.lastItemSeq = this.seq + 1;
      this.el.use.disabled = true;
      this._move(0);
    };
    this.el.use.addEventListener('pointerdown', (e) => {
      if (e.button === 0) {
        e.preventDefault();
        use();
      }
    });
    this.el.use.addEventListener('click', (e) => {
      if (!('PointerEvent' in window) || e.detail === 0) use();
    });
    this.el.dash.addEventListener('pointerdown', (e) => {
      if (e.button === 0) {
        e.preventDefault();
        this.dashNow();
      }
    });
    this.el.dash.addEventListener('click', (e) => {
      if (!('PointerEvent' in window) || e.detail === 0) this.dashNow();
    });
    for (const btn of this.el.laneButtons) {
      const press = () => this._move(Number(btn.dataset.step));
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        press();
      });
      btn.addEventListener('click', (e) => {
        if (!('PointerEvent' in window) || e.detail === 0) press();
      });
    }
    window.addEventListener('keydown', (e) => {
      if (this.state !== 'flying' || e.repeat) return;
      if (e.code === 'KeyE') {
        e.preventDefault();
        use();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        this.dashNow();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        this._move(e.key === 'ArrowLeft' ? -1 : 1);
      }
    });
  }

  _move(delta) {
    if (this.state !== 'flying') return;
    const lane = this.lane + delta;
    if (!Number.isInteger(lane) || lane < 0 || lane > 2) return;
    this._stopLaneRetry();
    this.lane = lane;
    const msg = { clientId: this.transport.clientId, launchId: this.activeLaunchId, lane, seq: ++this.seq };
    // Include an unconfirmed dash in a newer lane change; it must survive reordered packets.
    if (this.controller) msg.controller = true;
    if (this.canChallenge) msg.challenge = this.challenge;
    if (this.pendingItem) msg.use = this.pendingItem;
    if (this.pendingStart) msg.start = true;
    if (this.pendingDash) msg.dash = this.pendingDash;
    const send = () => this.transport.send(TRANSPORT_EVENTS.STEER_INPUT, msg);
    this.retry = setInterval(send, CONFIG.transport.laneRetryMs);
    this._drawLanes();
    send();
    safeVibrate(15);
  }

  _ack(data) {
    if (!this._isMyLaunch(data) || !Number.isSafeInteger(data.seq) || data.seq < this.seq) return;
    this.pendingDash = 0;
    this.pendingItem = 0;
    this.pendingStart = false;
    this.seq = data.seq;
    if ([0, 1, 2].includes(data.lane)) this.lane = data.lane;
    this._stopLaneRetry();
    this._drawLanes();
  }

  _stopLaneRetry() {
    clearInterval(this.retry);
    this.retry = null;
  }

  _drawLanes() {
    const active = this.state === 'flying';
    this.el.laneLights.forEach((light, i) => light.classList.toggle('selected', this.lane === i));
    this.el.laneButtons.forEach((btn) => {
      const next = this.lane + Number(btn.dataset.step);
      btn.disabled = !active || next < 0 || next > 2;
    });
    this.el.laneHint.textContent = !active
      ? 'บินจบแล้ว เก่งมาก!'
      : this.retry
        ? 'กำลังส่งไปที่จอ…'
        : 'เลน' + ['ซ้าย', 'กลาง', 'ขวา'][this.lane] + '  •  แตะ 1 ครั้ง ขยับ 1 เลน';
  }

  _init3DStudio() {
    this.fold3d = new PaperFold3D({
      canvas: this.el.studioCanvas,
      onDecorate: () => {
        this.el.decorateHintPill?.classList.add('hidden');
      },
      onFoldSnap: () => {
        safeVibrate(22);
        this.audio.unlock().then((ok) => {
          if (ok) this.audio.playPaperFold();
        });
      },
      onFoldStepChange: (stepIdx, isComplete) => {
        clearTimeout(this._decorateTimer);
        this._updateFoldGuideUI(stepIdx);
        if (isComplete) {
          this.audio.unlock().then((ok) => {
            if (ok) this.audio.playStarChime();
          });
          safeVibrate([25, 45, 30]);
          // พับเสร็จ 3 ขั้น -> ขึ้นรูปตามรุ่นที่เลือก -> พาไปขั้น 3 (ตกแต่ง) อัตโนมัติ!
          this._decorateTimer=setTimeout(() => {
            if (this.studioStep === 'fold' && this.fold3d.foldStep===3) {
              this._setStudioStep('decorate');
            }
          }, 750);
        }
      },
    });

    if (this.el.nameInput?.value) {
      this.fold3d.setPilotName(this.el.nameInput.value);
    }
  }

  _setStudioStep(step) {
    this.studioStep = step;
    document.querySelector('.play-shell').dataset.step=step;
    document.querySelectorAll('.step-tab').forEach((btn,i)=>{
      const order=['select','fold','decorate','launch'].indexOf(step);
      btn.classList.toggle('done',i<order);
      if(i===order)btn.setAttribute('aria-current','step');else btn.removeAttribute('aria-current');
    });
    this.el.tabSelect?.classList.toggle('is-active', step === 'select');
    this.el.tabFold?.classList.toggle('is-active', step === 'fold');
    this.el.tabDecorate?.classList.toggle('is-active', step === 'decorate');
    this.el.tabLaunch?.classList.toggle('is-active', step === 'launch');

    this.el.panelSelect?.classList.toggle('hidden', step !== 'select');
    this.el.panelFold?.classList.toggle('hidden', step !== 'fold');
    this.el.panelDecorate?.classList.toggle('hidden', step !== 'decorate');
    this.el.panelLaunch?.classList.toggle('hidden', step !== 'launch');

    this.el.selectModelBadge?.classList.toggle('hidden', step !== 'select');
    this.el.foldGuideOverlay?.classList.toggle('hidden', step !== 'fold');
    this.el.decorateHintPill?.classList.toggle('hidden', step !== 'decorate');

    if (step === 'fold' && this.fold3d.foldStep >= 3) {
      this.fold3d.resetFold();
    }

    this.fold3d?.setMode(step);
    this._updateFoldGuideUI(this.fold3d?.foldStep || 0);
    this._updateAirspaceUI();

    requestAnimationFrame(() => {
      this.fold3d?.resize();
      this.swipe?._resizeCanvas?.();
    });
  }

  _updateFoldGuideUI(stepIdx) {
    const info = FOLD_STEPS[Math.min(stepIdx, FOLD_STEPS.length - 1)];
    const complete=stepIdx>=3;
    document.getElementById('fold-num').textContent=complete?'READY TO FLY':'STEP 0'+(stepIdx+1)+' / 03';
    this.el.foldStepTitle.textContent=complete?'พับสำเร็จ!':info.title;
    this.el.foldStepHint.textContent=complete?'ได้เวลาแต่งเครื่องบินของเรา':info.hint;
    this.el.foldArrowAnim.dataset.fold=stepIdx;
    this.el.btnFoldStep.disabled=complete;
    this.el.btnAutoFold.disabled=complete;
    this.el.foldDots.forEach((dot, idx) => {
      dot.textContent=idx<stepIdx?'✓':String(idx+1);
      dot.classList.toggle('is-done', idx < stepIdx);
      dot.classList.toggle('is-current', idx === stepIdx);
    });
  }

  /* ========================================================================
     Pickers: 6 Models, 8 Colors, 6 Patterns, Paint & Stickers
     ======================================================================== */

  _buildModelSelector() {
    if (!this.el.modelGrid) return;
    this.el.modelGrid.textContent = '';
    for(const [selector,delta] of [['.prev',-1],['.next',1]]){
      document.querySelector('.cycle'+selector).addEventListener('click',()=>{
        const models=CONFIG.planeModels;
        const i=models.findIndex(m=>m.id===this.selectedModel);
        this._selectModel(models[(i+delta+models.length)%models.length].id);
        safeVibrate(12);
      });
    }
    CONFIG.planeModels.forEach((m,i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'model-card' + (m.id === this.selectedModel ? ' is-selected' : '');
      btn.dataset.modelId = m.id;
      btn.setAttribute('role','radio');
      btn.innerHTML='<canvas width="224" height="106" aria-hidden="true"></canvas><span></span>';
      btn.lastElementChild.textContent=m.name;
      this.fold3d.portrait(btn.firstElementChild,m.id,LIVERIES[i]);
      btn.addEventListener('click', () => {
        this._selectModel(m.id);
        safeVibrate(14);
      });
      this.el.modelGrid.appendChild(btn);
    });
  }

  _selectModel(modelId) {
    this.selectedModel = modelId;
    const model = getPlaneModel(modelId);
    this.el.modelGrid?.querySelectorAll('.model-card').forEach((el) => {
      el.classList.toggle('is-selected', el.dataset.modelId === modelId);el.setAttribute('aria-checked',String(el.dataset.modelId===modelId));
    });
    const index=CONFIG.planeModels.findIndex(m=>m.id===modelId);
    this.el.stageModelName.textContent=model.name;
    document.getElementById('stage-en').textContent=model.enName;
    document.getElementById('model-count').textContent='0'+(index+1)+' / 06';
    if(!this.customColor){
      this.selectedColor=LIVERIES[index]||'white';
      this.fold3d.setBaseColor(this.selectedColor);
      Array.from(this.el.colorPicker.children).forEach((b,i)=>b.classList.toggle('is-selected',CONFIG.planeColors[i].id===this.selectedColor));
    }
    if (this.el.stageModelTagline) this.el.stageModelTagline.textContent = model.tagline;
    this.fold3d?.setModel(modelId);
  }

  _buildDecoratePickers() {
    // 1. Base Colors
    if (this.el.colorPicker) {
      this.el.colorPicker.textContent = '';
      CONFIG.planeColors.forEach((c) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'color-swatch' + (c.id === this.selectedColor ? ' is-selected' : '');
        btn.style.background = c.primary;
        btn.title = c.name;
        btn.addEventListener('click', () => {
          this.customColor=true;this.selectedColor = c.id;
          this.el.colorPicker
            .querySelectorAll('.color-swatch')
            .forEach((b) => b.classList.remove('is-selected'));
          btn.classList.add('is-selected');
          this.fold3d?.setBaseColor(c.id);
          safeVibrate(10);
        });
        this.el.colorPicker.appendChild(btn);
      });
    }

    // 2. Patterns
    if (this.el.patternPicker) {
      this.el.patternPicker.textContent = '';
      CONFIG.planePatterns.forEach((p) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'pattern-btn' + (p.id === this.selectedPattern ? ' is-selected' : '');
        btn.textContent = `${p.icon} ${p.name}`;
        btn.addEventListener('click', () => {
          this.selectedPattern = p.id;
          this.el.patternPicker
            .querySelectorAll('.pattern-btn')
            .forEach((b) => b.classList.remove('is-selected'));
          btn.classList.add('is-selected');
          this.fold3d?.setPattern(p.id);
          safeVibrate(10);
        });
        this.el.patternPicker.appendChild(btn);
      });
    }

    // 3. Paint Brush Colors
    if (this.el.paintPicker) {
      this.el.paintPicker.textContent = '';
      CONFIG.paintColors.forEach((hex) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'color-swatch' + (hex === this.selectedPaint ? ' is-selected' : '');
        btn.style.background = hex;
        btn.addEventListener('click', () => {
          this.selectedPaint = hex;
          this.el.paintPicker
            .querySelectorAll('.color-swatch')
            .forEach((b) => b.classList.remove('is-selected'));
          btn.classList.add('is-selected');
          this.fold3d?.setPaintColor(hex);
          safeVibrate(10);
        });
        this.el.paintPicker.appendChild(btn);
      });
    }

    // 4. Stickers
    if (this.el.stickerPicker) {
      this.el.stickerPicker.textContent = '';
      CONFIG.stickers.forEach((s) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sticker-btn' + (s.id === this.selectedSticker ? ' is-selected' : '');
        btn.textContent = s.icon;
        btn.title = s.name;
        btn.addEventListener('click', () => {
          this.selectedSticker = s.id;
          this.el.stickerPicker
            .querySelectorAll('.sticker-btn')
            .forEach((b) => b.classList.remove('is-selected'));
          btn.classList.add('is-selected');
          this.fold3d?.setSticker(s.id);
          safeVibrate(10);
        });
        this.el.stickerPicker.appendChild(btn);
      });
    }
  }

  _bindControls() {
    this.el.nameInput?.addEventListener('input', () => {
      const val = this.el.nameInput.value;
      this.fold3d?.setPilotName(val);
      try {
        localStorage.setItem('paper_plane_trang_last_name', val.slice(0, CONFIG.player.maxNameLength));
      } catch {
        // ignore
      }
    });

    // 4 Step tabs
    this.el.tabSelect?.addEventListener('click', () => this._setStudioStep('select'));
    this.el.tabFold?.addEventListener('click', () => {
      this.fold3d?.resetFold();
      this._setStudioStep('fold');
    });
    this.el.tabDecorate?.addEventListener('click', () => this._setStudioStep('decorate'));
    this.el.tabLaunch?.addEventListener('click', () => this._setStudioStep('launch'));

    // Step 1 -> Step 2 (พับกระดาษ!)
    this.el.btnGoFold?.addEventListener('click', () => {
      this.fold3d?.resetFold();
      this._setStudioStep('fold');
    });

    // Step 2 fold buttons
    this.el.btnFoldStep?.addEventListener('click', () => this.fold3d?.foldCurrentStep());
    this.el.btnAutoFold?.addEventListener('click', () => this.fold3d?.autoFoldAll());
    this.el.btnBackSelect?.addEventListener('click', () => this._setStudioStep('select'));
    this.el.btnResetFold?.addEventListener('click', () => this.fold3d?.resetFold());

    // Step 3 decorate tools
    const setDecoTool = (tool) => {
      this.fold3d?.setTool(tool);
      this.el.btnToolRotate?.classList.toggle('is-active', tool === 'rotate');
      this.el.btnToolPaint?.classList.toggle('is-active', tool === 'paint');
      this.el.btnToolSticker?.classList.toggle('is-active', tool === 'sticker');
      this.el.patternPaletteRow?.classList.toggle('hidden', tool !== 'rotate');
      this.el.paintPaletteRow?.classList.toggle('hidden', tool !== 'paint');
      this.el.stickerPaletteRow?.classList.toggle('hidden', tool !== 'sticker');
    };
    this.el.btnToolRotate?.addEventListener('click', () => setDecoTool('rotate'));
    this.el.btnToolPaint?.addEventListener('click', () => setDecoTool('paint'));
    this.el.btnToolSticker?.addEventListener('click', () => setDecoTool('sticker'));
    this.el.btnClearPaint?.addEventListener('click', () => {
      this.fold3d?.clearDecorations();
      safeVibrate(15);
    });
    this.el.btnGoLaunch?.addEventListener('click', () => this._setStudioStep('launch'));
    this.el.btnReeditPlane?.addEventListener('click', () => this._setStudioStep('decorate'));

    // Step 4 launch fallback button
    this.el.btnLaunchFallback?.addEventListener('click', () => {
      const power = randRange(0.66, 0.96);
      const angleDeg = randRange(26, 40);
      this._renderPowerMeter(power);
      this._triggerLaunch({ power, angleDeg });
    });

    this._bindLanes();

    // Overlays
    this.el.btnPlayAgain?.addEventListener('click', () => this._resetAfterFlight());
    this.el.btnSavePng?.addEventListener('click', () => {
      if (!this.lastResult) return;
      downloadResultCard(this.lastResult);
      safeVibrate(25);
    });
    this.el.btnStatusCancel?.addEventListener('click', () => this._resetAfterFlight());
  }

  _initSwipe() {
    this.swipe = new SwipeController({
      padElement: this.el.launchPad,
      trailCanvas: this.el.swipeTrail,
      onPowerPreview: (power) => {
        this._renderPowerMeter(power);
        this.fold3d?.setPreviewTilt(power);
      },
      onSwipeLaunch: (params) => this._triggerLaunch(params),
    });
  }

  _updateAirspaceUI() {
    const { phase, seats, queue, remaining } = this.airspace;
    const space = CONFIG.gameplay.maxActivePlanes - (this.airspace.practice ? 0 : seats.length);
    const open = this.airspace.practice || phase === 'clear' || (phase === 'joining' && space > 0);
    this.el.airspaceChip.className = 'airspace-chip ' + (open ? 'is-clear' : 'is-busy');
    this.el.airspaceChip.textContent = open ? 'ว่าง ' + space + ' ที่' : 'รอรอบถัดไป ' + queue.length + ' คน';
    this.el.launchAirspaceBanner.classList.toggle('is-busy', !open);
    this.el.launchAirspaceBanner.classList.toggle('is-clear', open);
    this.el.launchAirspaceIcon.textContent = open ? '🛫' : '🎟️';
    this.el.launchAirspaceTitle.textContent = !open
      ? queue.length >= CONFIG.gameplay.maxActivePlanes
        ? 'ปาขึ้นจอเพื่อจองคิว'
        : 'ปาเข้าคิวรอบถัดไปได้เลย'
      : phase === 'joining'
        ? 'รับอีก ' + space + ' คน • เหลือ ' + remaining + ' วิ'
        : 'บินพร้อมกันได้สูงสุด ' + CONFIG.gameplay.maxActivePlanes + ' คน';
    this.el.launchAirspaceDesc.textContent = '42 ห่วงเล็กเป็นเครื่องทอง • 3 ห่วงใหญ่พุ่งแรง';
    this.el.launchPadHint.textContent = open ? 'ปัดขึ้นเพื่อปาขึ้นจอ TV!' : 'ปัดขึ้นเพื่อจองคิวบิน!';
    this.el.btnLaunchFallback.textContent = open ? '✈️ แตะเพื่อปาขึ้นจอ!' : '🎟️ แตะเพื่อจองคิวบิน!';
  }

  async _triggerLaunch({ power, angleDeg }) {
    if (this.state !== 'ready') return;
    this._lastActivityAt = Date.now();
    if (this.transport.isSleeping()) {
      await this._wakeConnection();
    }
    this.el.btnLaunchFallback.disabled = true;
    this.swipe.setEnabled(false);
    const pilotName = sanitizeName(this.el.nameInput?.value || '');
    if (this.el.nameInput && !this.el.nameInput.value.trim()) {
      this.el.nameInput.value = pilotName;
    }
    this.fold3d?.setPilotName(pilotName);
    this.fold3d?.playLaunchAnimation();
    safeVibrate(40);
    this.audio.unlock().then((ok) => {
      if (ok) this.audio.playWhoosh();
    });

    this.perfectSeen = false;
    this.lastPulse = null;
    this.pendingStart = false;
    this.activeLaunchId = generateId('launch');
    this.state = 'queued';
    this.pendingDash = 0;
    this.lastDashSeq = 0;
    this.lastItemSeq = 0;
    this.pendingItem = 0;
    this.seq = 0;
    this.lane = 1;
    this.confirmed = false;
    this.lastAttempt = this.lastReceiptAt = this.lastPoll = performance.now();
    this.controller = document.getElementById('remote-only').checked || this.liveView.failed;
    this.request = {
      arena: !this.controller,
      autoItem: document.getElementById('auto-item').checked,
      clientId: this.transport.clientId,
      launchId: this.activeLaunchId,
      name: pilotName,
      modelId: this.selectedModel,
      color: this.selectedColor,
      pattern: this.selectedPattern,
      sticker: this.selectedSticker,
      textureUrl: this.fold3d?.exportCompactTexture() || null,
      power,
      angleDeg,
    };
    try {
      sessionStorage.setItem(
        ACTIVE_KEY,
        JSON.stringify({ clientId: this.transport.clientId, launchId: this.activeLaunchId }),
      );
    } catch {}
    // Let the paper take off while the TV admits this launch.
    const launch = this.activeLaunchId;
    this.launchAnimation = true;
    setTimeout(() => {
      if (launch !== this.activeLaunchId || !this.request) return;
      this.launchAnimation = false;
      if (!this.confirmed)
        this._showStatusOverlay({ icon: '🛫', title: 'กำลังส่งเครื่องบิน…', desc: 'รอรับหมายเลขจากจอทีวี' });
      this.el.statusOverlay.classList.remove('hidden');
      this.fold3d?.setPaused(true);
    }, 320);
    this.transport.send(TRANSPORT_EVENTS.LAUNCH_REQUEST, this.request);
  }

  _showStatusOverlay({ icon, title, desc, queuePos, showSteer, showCancel }) {
    if (!showSteer) this.liveView.stop();
    this.el.resultOverlay?.classList.add('hidden');
    if (!this.launchAnimation) {
      this.fold3d?.setPaused(true);
      this.el.statusOverlay?.classList.remove('hidden');
    }
    if (this.el.statusIcon) this.el.statusIcon.textContent = icon;
    if (this.el.statusTitle) this.el.statusTitle.textContent = title;
    if (this.el.statusDesc) this.el.statusDesc.textContent = desc;
    document.getElementById('queue-info').classList.toggle('hidden', queuePos == null);
    if (this.el.statusQueueBadge) {
      if (queuePos != null) {
        this.el.statusQueueBadge.textContent = `⏳ คิวของคุณ: ลำดับที่ ${queuePos}`;
        this.el.statusQueueBadge.classList.remove('hidden');
      } else {
        this.el.statusQueueBadge.classList.add('hidden');
      }
    }
    this.el.statusOverlay.classList.toggle('is-pilot', !!showSteer);
    this.el.liveSteerBox?.classList.toggle('hidden', !showSteer);
    this.el.btnStatusCancel?.classList.toggle('hidden', !showCancel);
  }

  _showResultCard(result) {
    this.liveView.stop();
    this._stopLaneRetry();
    try {
      sessionStorage.removeItem(ACTIVE_KEY);
    } catch {}
    this.request = null;
    this.state = 'result';
    this.lastResult = result;
    const model=getPlaneModel(result.modelId||this.selectedModel);
    this.fold3d.setPaused(true);
    this.fold3d.portrait(document.getElementById('result-aircraft'),model.id,result.color||this.selectedColor,model.id===this.selectedModel&&!this.resume);
    document.getElementById('result-time').textContent=result.finish==null?'หมดเวลา':result.finish.toFixed(3)+' วิ';
    document.getElementById('result-award').textContent='★ '+(result.award||'นักบินใจสู้');
    document.getElementById('result-detail').textContent =
      'พุ่ง ' +
      (result.dashes || 0) +
      '  •  แซงตอนพุ่ง ' +
      (result.passes || 0) +
      '  •  หลบฉิวเฉียด ' +
      (result.dodges || 0) +
      (result.starRuns ? '  •  ★×3 ' + result.starRuns + ' ชุด' : '  •  ชน ' + result.hits);
    this.el.statusOverlay?.classList.add('hidden');
    this.el.resultOverlay?.classList.remove('hidden');

    const score = Math.round(result.score ?? 0);
    document.getElementById('result-best').textContent=score>this.personalBest?'สถิติใหม่!':'สูงสุด '+formatNumber(this.personalBest);
    if (score > this.personalBest) {
      this.personalBest = score;
      this._savePersonalBest(this.personalBest);
      this._updatePersonalBestUI();
    }


    if (this.el.resultBadge) {
      this.el.resultBadge.textContent =
        result.rank === 1 && result.playerCount > 1
          ? result.tied
            ? 'ชนะร่วมกัน!'
            : 'แชมป์รอบนี้!'
          : result.finish != null
            ? 'เข้าเส้นชัยแล้ว!'
            : 'จบการแข่งขัน!';
    }
    if (this.el.resultPilotName) this.el.resultPilotName.textContent = result.name;
    if (this.el.resultModelName) this.el.resultModelName.textContent = model.name;
    if (this.el.resultScore) this.el.resultScore.textContent = formatNumber(score);
    if (this.el.resultDistance) this.el.resultDistance.textContent = formatDistance(result.distance || 0);
    if (this.el.resultRings) this.el.resultRings.textContent = `เก็บ ${result.rings || 0} ห่วง`;
    if (this.el.resultRank) {
      this.el.resultRank.textContent = '#' + result.rank + (result.tied ? ' ร่วม' : ' / ' + result.playerCount);
    }
    safeVibrate([30, 50, 30]);

    // ข้อ 1: เล่นจบขึ้นหน้าสรุปผล -> ตัดการเชื่อมต่อทันทีเพื่อคืนสล็อตให้คนอื่น (เซฟ PNG ออฟไลน์ได้ 100%)
    clearTimeout(this._resultSleepTimer);
    this._resultSleepTimer = setTimeout(() => {
      if (this.state === 'result') {
        this._enterSleep();
      }
    }, 450);
  }

  _resetAfterFlight() {
    this._stopLaneRetry();
    clearTimeout(this._resultSleepTimer);
    this._lastActivityAt = Date.now();
    try {
      sessionStorage.removeItem(ACTIVE_KEY);
    } catch {}
    this.request = null;
    this.liveView?.stop();
    this.resume = null;
    this.launchAnimation = false;
    this.fold3d?.setPaused(false);
    this.state = 'ready';
    this.activeLaunchId = null;
    this.el.statusOverlay?.classList.add('hidden');
    this.el.resultOverlay?.classList.add('hidden');
    this._renderPowerMeter(0);
    this.fold3d?.setPreviewTilt(0);
    this.fold3d?.setMode(this.studioStep);

    this.el.btnLaunchFallback.disabled = false;
    this.swipe?.setEnabled(true);
    this._wakeConnection();
    this._updateAirspaceUI();
  }

  _isMyLaunch(payload) {
    return (
      (this.state === 'queued' || this.state === 'flying') &&
      payload?.clientId === this.transport.clientId &&
      this.activeLaunchId !== null &&
      payload.launchId === this.activeLaunchId
    );
  }

  _renderPowerMeter(power01) {
    const level = power01 <= 0 ? 0 : Math.min(5, Math.max(1, Math.ceil(power01 * 5)));
    this.el.powerBars.forEach((bar, idx) => bar.classList.toggle('active', idx < level));
    const labels = ['พร้อมปา!', 'เบาๆ 🍃', 'กำลังดี ✈️', 'แรงดี! 🚀', 'ซูเปอร์! ⚡', 'แม็กซ์! 🔥'];
    if (this.el.powerLabel) this.el.powerLabel.textContent = labels[level] || 'พร้อมปา!';
  }

  _updateConnectionUI(status) {
    if (!this.el.connDot || !this.el.connText) return;
    this.el.connDot.classList.remove('reconnecting', 'offline');
    if (status === CONNECTION_STATUS.CONNECTED) {
      this.el.connText.textContent = 'เชื่อมต่อจอ TV แล้ว';
    } else if (status === CONNECTION_STATUS.RECONNECTING) {
      this.el.connDot.classList.add('reconnecting');
      this.el.connText.textContent = 'กำลังค้นหาจอ TV...';
    } else if (status === CONNECTION_STATUS.SLEEPING) {
      this.el.connDot.classList.add('reconnecting');
      this.el.connText.textContent =
        this.state === 'result'
          ? 'บันทึกใบประกาศได้ • กดปาอีกรอบเพื่อต่อจอ'
          : '💤 พักการเชื่อมต่อ (แตะจอเพื่อต่อใหม่)';
    } else {
      this.el.connDot.classList.add('offline');
      this.el.connText.textContent = 'ออฟไลน์ 🔴';
    }
  }

  _loadSavedName() {
    try {
      const savedName = localStorage.getItem('paper_plane_trang_last_name');
      if (savedName && this.el.nameInput) this.el.nameInput.value = savedName;
    } catch {
      // ignore
    }
  }

  _updatePersonalBestUI() {
    if (this.el.bestValue) this.el.bestValue.textContent = formatNumber(this.personalBest);
  }

  _loadPersonalBest() {
    try {
      const val = Number(localStorage.getItem(CONFIG.gameplay.personalBestStorageKey));
      return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
    } catch {
      return 0;
    }
  }

  _savePersonalBest(score) {
    try {
      localStorage.setItem(CONFIG.gameplay.personalBestStorageKey, String(Math.round(score)));
    } catch {
      // ignore
    }
  }
}

const playApp = new PlayApp();
playApp.start();
