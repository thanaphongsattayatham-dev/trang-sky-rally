import { direct } from './arena.js';
import { drawReplay, finishReplay } from './photo-finish.js';
import { CONFIG } from '../config.js';
import { createTransport, TRANSPORT_EVENTS as E } from '../transport.js';
import { GameAudio } from '../audio.js';
import { TVScene } from './tv-scene.js';
import { TVUI } from './tv-ui.js';
import { Race, samples, ace, biomeAt } from './tv-physics.js';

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
    window.speechSynthesis?.getVoices();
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
      if (
        p &&
        p.seq === data.seq &&
        (data.start ||
          data.controller ||
          data.use === p.uses ||
          data.dash === p.dashes ||
          typeof data.challenge === 'boolean')
      )
        this._sync(clock(), true);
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

  announce(text) {
    if (!this.audio.unlocked || this.audio.isMuted() || !window.speechSynthesis || speechSynthesis.speaking)
      return;
    const voice = speechSynthesis.getVoices().find((v) => v.localService && v.lang.startsWith('th'));
    if (!voice) return;
    const call = new SpeechSynthesisUtterance(text);
    call.voice = voice;
    call.lang = 'th-TH';
    call.rate = 1.22;
    this.commentary = call;
    call.onend = () => {
      if (this.commentary === call) this.commentary = null;
    };
    speechSynthesis.speak(call);
  }

  _sync(now, force = false) {
    const r = this.race;
    const oldRow = r.nextRow;
    r.advance(now);
    for (const p of r.players) {
      if (!p.bot && !p.announced) {
        p.announced = true;
        this.audio.playWhoosh();
        this.announce('นักบิน ' + p.name);
      }
    }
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
        if (!r.practice && r.results[0]) {
          if (this.commentary && window.speechSynthesis?.speaking) speechSynthesis.cancel();
          this.announce(r.results[0].tied ? 'เสมอกันที่เส้นชัย' : 'ผู้ชนะคือ ' + r.results[0].name);
        }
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
    const skillState = r.players
      .map((p) =>
        [
          p.energy === 100,
          p.perfect,
          p.startUsed,
          r.time <= 0.65,
          p.pulse?.at,
          p.dashes,
          p.dashUntil > r.time,
          p.item,
          p.uses,
          !!p.shockAt,
          p.goldUntil > r.time,
          p.finalSprint,
        ].join(':'),
      )
      .join('/');
    const skillChange = this.skillState !== skillState;
    this.skillState = skillState;
    if (r.phase === 'flying') {
      for (const p of r.players) {
        if (p.pulse && p.playedPulse !== p.pulse) {
          p.playedPulse = p.pulse;
          this.audio.playItem(p.pulse.kind);
        }
        if (p.perfect && !p.cheered) {
          this.audio.playWhoosh();
          p.cheered = true;
        }
      }
      const rings = r.players.reduce((sum, p) => sum + p.miniRings, 0);
      if (rings > this.lastRings && now > (this.nextRingSound || 0)) {
        this.audio.playRingTick();
        this.nextRingSound = now + 0.135;
      }
      this.lastRings = rings;
      const launches = r.players.reduce((n, p) => n + p.dashes + p.golds + p.uses, 0);
      if (launches > this.launches) {
        this.audio.playWhoosh();
        this.audio.playTurbo();
      }
      this.launches = launches;
      if (r.players.some((p) => p.skill?.type === 'dodge' && p.skill.at > this.lastAudioTime))
        this.audio.playNearMissWhoosh();
    } else this.launches = 0;
    const scored = oldRow !== r.nextRow && r.phase === 'flying';
    if (scored) {
      const events = r.players
        .filter((p) => p.feedback && p.feedback.at > this.lastAudioTime)
        .map((p) => p.feedback.type);
      if (events.some((type) => ['boost', 'super', 'smash', 'jackpot'].includes(type))) this.audio.playTurbo();
      else if (events.includes('ramp')) this.audio.playWhoosh();
      else if (events.includes('star') || events.includes('ring') || events.includes('shield'))
        this.audio.playStarChime();
      if (events.includes('hit')) this.audio.playObstacleBonk();
    }
    this.lastAudioTime = r.time;
    const biome = biomeAt(r.time);
    if (!changed && r.phase === 'flying' && biome !== this.biome) this.audio.playBiomeSwell();
    if (
      force ||
      skillChange ||
      scored ||
      overtaking ||
      changed ||
      remaining !== this.remaining ||
      now - this.lastSent >= (!r.practice && r.phase === 'flying' ? 0.18 : 1)
    ) {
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
    const shot = direct(r, r.broadcast);
    if (
      shot &&
      shot !== r.broadcast &&
      shot.kind !== 'grid' &&
      (!this.lastCall || now - this.lastCall > 5 || (shot.final && !r.broadcast?.final))
    ) {
      const p = r.players[shot.slot];
      this.announce(
        shot.final
          ? 'ทางตรงสุดท้ายแล้ว'
          : shot.side
            ? p.name + ' เปิดจรวดแล้ว'
            : p.rank === 1
              ? p.name + ' ขึ้นนำ'
              : p.name + ' กำลังไล่แซง',
      );
      this.lastCall = now;
    }
    r.broadcast = shot;
    if (r.phase === 'countdown') this.ui.broadcast(r);
    const replay = finishReplay(r, now);
    const stage = document.getElementById('stage');
    stage.classList.toggle('replaying', !!replay);
    if (replay)
      document.getElementById('replay-winner').textContent =
        '▶  REPLAY   ×0.32    /    🏆  ' +
        r.results
          .filter((p) => p.rank === 1)
          .map((p) => p.name)
          .join(' • ');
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
      this.scene.update(dt, demo.players, demo.course, demo.time, 'flying', demo.storms);
    } else {
      if (r.phase === 'flying') {
        this.audio.updateWindLoop(
          Math.max(...r.players.map((p) => p.speed)),
          r.players.some((p) => p.turboUntil > r.time || p.dashUntil > r.time),
        );
        this.ui.progress(r);
      }
      if (r.phase === 'summary') drawReplay(document.getElementById('photo'), r, now);
      if (replay) this.scene.update(dt, replay.players, r.course, replay.time, 'flying', [], 0, replay.shot);
      else this.scene.update(dt, r.players, r.course, r.time, r.phase, r.storms, r.until - now, r.broadcast);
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

  practice(mode = 'solo') {
    const r = this.race;
    if (r.phase !== 'clear') return this.ui.showToast('รอให้จบรอบนี้ก่อนนะ');
    const now = clock();
    r.practice = true;
    const duel = mode === 'duel';
    const pilots = duel
      ? samples.slice(0, 2)
      : mode === 'ace'
        ? [samples[0], ace, ...samples.slice(2)]
        : samples;
    pilots.forEach((p, i) =>
      r.join(
        {
          ...p,
          launchId: 'practice-' + now + i,
          name: duel ? (i ? 'นักบินขวา' : 'นักบินซ้าย') : i ? p.name : 'นักบิน',
          bot: !duel && i > 0,
        },
        now,
      ),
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
      if (this.audio.isMuted()) window.speechSynthesis?.cancel();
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
      const r = this.race;
      if (r.practice) {
        const duel = r.players.length === 2;
        const arrow = duel ? 1 : 0;
        const control = {
          ArrowLeft: [arrow, -1],
          ArrowRight: [arrow, 1],
          ArrowUp: [arrow, 0],
          ArrowDown: [arrow, 0, true],
          KeyE: [0, 0, true],
          KeyA: [0, -1],
          KeyD: [0, 1],
          KeyW: [0, 0],
          Space: [0, 0],
        }[e.code];
        if (control) {
          e.preventDefault();
          this._sync(clock());
          if (!r.practice) return;
          const [index, delta, item] = control;
          const p = r.players[index];
          r.steer(p.clientId, {
            launchId: p.launchId,
            seq: p.seq + 1,
            lane: p.lane + delta,
            start: !item && delta === 0 && r.time <= 0.65,
            use: item ? p.uses + 1 : undefined,
            dash: !item && delta === 0 && r.time > 0.65 ? p.dashes + 1 : undefined,
          });
          return;
        }
      }
      const action = {
        KeyS: () => this.ui.toggleAdminBar(),
        KeyF: fullscreen,
        KeyM: sound,
        Space: () => this.practice(),
        Digit1: () => this.practice('ace'),
        Digit2: () => this.practice('duel'),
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
