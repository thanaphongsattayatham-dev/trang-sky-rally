import { CONFIG } from '../config.js';
import { createTransport, TRANSPORT_EVENTS as E } from '../transport.js';
import { GameAudio } from '../audio.js';
import { TVScene } from './tv-scene.js';
import { TVUI } from './tv-ui.js';
import { Race, samples, biomeAt } from './tv-physics.js';

const rules = CONFIG.gameplay;
const clock = () => performance.now() / 1000;
export class TVApp {
  constructor() {
    this.scene = new TVScene(document.getElementById('tv-canvas'));
    this.ui = new TVUI();
    this.race = new Race();
    this.transport = createTransport({ role: 'tv' });
    this.audio = new GameAudio();
    this.seq = 0;
    this.lastSent = -Infinity;
    this.preview = new Race();
    this.leaderboard = [];
    try {
      const saved = JSON.parse(localStorage.getItem(rules.leaderboardStorageKey));
      if (Array.isArray(saved)) this.leaderboard = saved.slice(0, rules.leaderboardSize);
    } catch {}
  }

  async start() {
    this.ui.init();
    this.ui.updateLeaderboard(this.leaderboard);
    this._bindAdmin();
    const { transport, race } = this;
    transport.on(E.LAUNCH_REQUEST, (req, envelope) => {
      if (!req?.launchId || !envelope.sender) return;
      const now = clock();
      this._sync(now);
      if (race.practice) race.next(now);
      race.join({ ...req, clientId: envelope.sender, bot: false }, now);
      this._sync(now, true);
    });
    transport.on(E.STEER_INPUT, (data, envelope) => {
      this._sync(clock());
      const p = race.steer(envelope.sender, data);
      if (p)
        transport.send(E.LANE_ACK, {
          clientId: p.clientId,
          launchId: p.launchId,
          lane: p.lane,
          seq: p.seq,
        });
    });
    transport.on(E.PING, () => {
      if (clock() - this.lastSent > 0.25) this._sync(clock(), true);
    });
    const claim = () => {
      if (!document.hidden) {
        transport.send('tv_claim', { role: 'tv' });
        this._sync(clock(), true);
      }
    };
    await transport.connect();
    window.addEventListener('focus', claim);
    document.addEventListener('visibilitychange', claim);
    claim();
    this.prevFrame = this.statsAt = clock();
    this.frames = 0;
    this.frame();
  }

  _sync(now, force = false) {
    const r = this.race;
    const oldRow = r.nextRow;
    r.advance(now);
    const remaining = r.phase === 'clear' ? 0 : Math.max(0, Math.ceil(r.until - now));
    const changed = this.phase !== r.phase || this.round !== r.round;
    if (changed) {
      this.lastAudioTime = -1;
      this.audio.stopWindLoop();
      if (r.phase === 'countdown' && !r.practice) {
        for (const { clientId, launchId } of r.players.filter((p) => !p.bot))
          this.transport.send(E.PLANE_STARTED, { clientId, launchId });
      }
      if (r.phase === 'flying') {
        this.audio.playCountdownBeep(true);
        this.audio.playWhoosh();
        this.audio.startWindLoop();
      }
      if (r.phase === 'summary') {
        this.audio.playFanfare();
        this.ui.launchConfetti();
        if (!r.practice) {
          for (const result of r.results) {
            if (result.bot) continue;
            this.transport.send(E.PLANE_RESULT, result);
            this.leaderboard.push({ name: result.name, score: result.score, slot: result.slot });
          }
          this.leaderboard.sort((a, b) => b.score - a.score);
          this.leaderboard.length = Math.min(rules.leaderboardSize, this.leaderboard.length);
          this.saveLeaderboard();
        }
      }
    }
    if (r.phase === 'countdown' && (changed || remaining !== this.remaining)) this.audio.playCountdownBeep();
    const order = r.players.map((p) => p.rank + (p.finish === null ? '' : 'F')).join(',');
    const overtaking = order !== this.order;
    this.order = order;
    if (r.phase === 'flying' && remaining <= 5 && remaining !== this.remaining) this.audio.playCountdownBeep();
    const scored = oldRow !== r.nextRow && r.phase === 'flying';
    if (scored) {
      const events = r.players
        .filter((p) => p.feedback && p.feedback.at > this.lastAudioTime)
        .map((p) => p.feedback.type);
      if (
        events.includes('boost') ||
        r.players.some(
          (p) =>
            p.turboUntil > r.time &&
            p.feedback &&
            p.feedback.at > this.lastAudioTime &&
            (p.combo % 3 === 0 || p.combo % 5 === 0),
        )
      )
        this.audio.playTurbo();
      else if (events.includes('ring')) this.audio.playStarChime();
      if (events.includes('hit')) this.audio.playObstacleBonk();
    }
    this.lastAudioTime = r.time;
    const biome = biomeAt(r.time);
    if (!changed && r.phase === 'flying' && biome !== this.biome) this.audio.playBiomeSwell();
    if (force || scored || overtaking || changed || remaining !== this.remaining || now - this.lastSent >= 1) {
      const state = r.snapshot(now);
      this.transport.send(E.AIRSPACE_STATUS, {
        ...state,
        practice: r.practice,
        tvInstanceId: this.transport.clientId,
        seq: ++this.seq,
        ts: Date.now(),
      });
      this.ui.render(r, state);
      this.lastSent = now;
      this.phase = r.phase;
      this.round = r.round;
      this.remaining = remaining;
    }
    this.biome = biome;
  }

  frame = () => {
    const now = clock();
    const dt = Math.min(0.15, now - this.prevFrame);
    this.prevFrame = now;
    this._sync(now);
    const r = this.race;
    if (r.phase !== 'clear' && this.preview.phase !== 'clear') this.preview.next(now);
    if (r.phase === 'clear') {
      const demo = this.preview;
      if (demo.phase !== 'flying') {
        demo.next(now);
        demo.practice = true;
        samples.forEach((p, i) => demo.join({ ...p, launchId: 'demo-' + demo.round + '-' + i }, now));
        demo.setPhase('flying', now);
        this.ui.preview(demo);
      }
      demo.advance(now);
      this.ui.progress(demo);
      this.scene.update(dt, demo.players, demo.course, demo.time, 'flying');
    } else {
      if (r.phase === 'flying') {
        this.audio.updateWindLoop(
          Math.max(...r.players.map((p) => p.speed)),
          r.players.some((p) => p.turboUntil > r.time),
        );
        this.ui.progress(r);
      }
      this.scene.update(dt, r.players, r.course, r.time, r.phase);
    }
    this.frames++;
    if (now - this.statsAt > 1) {
      this.ui.el.adminPerfReadout.textContent =
        Math.round(this.frames / (now - this.statsAt)) +
        ' FPS  ·  ' +
        this.scene.renderer.info.render.calls +
        ' draw calls';
      this.statsAt = now;
      this.frames = 0;
    }
    requestAnimationFrame(this.frame);
  };

  saveLeaderboard() {
    try {
      localStorage.setItem(rules.leaderboardStorageKey, JSON.stringify(this.leaderboard));
    } catch {}
    this.ui.updateLeaderboard(this.leaderboard);
  }

  practice() {
    const r = this.race;
    if (r.phase !== 'clear') return this.ui.showToast('รอให้จบรอบนี้ก่อนนะ');
    const now = clock();
    r.practice = true;
    samples.forEach((p, i) =>
      r.join({ ...p, launchId: 'practice-' + now + i, name: i ? p.name : 'นักบิน', bot: i > 0 }, now),
    );
    r.setPhase('countdown', now);
    this.ui.toggleAdminBar(false);
    this._sync(now, true);
  }

  skip() {
    const r = this.race;
    if (!r.practice && r.phase !== 'summary') {
      for (const { clientId, launchId } of r.players)
        this.transport.send(E.ROUND_CANCELLED, { clientId, launchId });
    }
    r.next(clock());
    this._sync(clock(), true);
    this.ui.toggleAdminBar(false);
  }

  _bindAdmin() {
    const sound = async () => {
      if (!this.audio.unlocked) await this.audio.unlock();
      else this.audio.toggleMute();
      this.ui.updateAudioUI({ unlocked: this.audio.unlocked, muted: this.audio.isMuted() });
    };
    const fullscreen = () =>
      document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    this.ui.bindAdminHandlers({
      onUnlockAudio: sound,
      onToggleMute: sound,
      onToggleFullscreen: fullscreen,
      onSpawnTest: () => this.practice(),
      onSkipClear: () => this.skip(),
      onResetLeaderboard: () => {
        this.leaderboard = [];
        this.saveLeaderboard();
        this.ui.showToast('ล้างอันดับแล้ว');
      },
    });
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      const p = this.race.players[0];
      if (this.race.practice && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        this.race.steer(p.clientId, {
          launchId: p.launchId,
          seq: p.seq + 1,
          lane: p.lane + (e.key === 'ArrowLeft' ? -1 : 1),
        });
      }
      const action = {
        KeyS: () => this.ui.toggleAdminBar(),
        KeyF: fullscreen,
        KeyM: sound,
        Space: () => this.practice(),
        KeyN: () => this.skip(),
      }[e.code];
      if (action) {
        e.preventDefault();
        action();
      }
    });
  }
}

const app = new TVApp();
window.__TV_APP__ = app;
app.start();
