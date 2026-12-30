/** Authoritative round clock and lane rules. Times are monotonic seconds. */
import { CONFIG, getPlaneModel } from '../config.js';
import { clamp, sanitizeName } from '../utils.js';

const rules = CONFIG.gameplay;
const duration = {
  joining: rules.joinDurationSec,
  countdown: rules.takeoffCountdownSec,
  flying: rules.raceDurationSec,
  summary: rules.summaryDurationSec,
};

export const samples = ['แดง', 'ฟ้า', 'เขียว', 'เหลือง'].map((name, slot) => ({
  name: 'บอต' + name,
  modelId: CONFIG.planeModels[[0, 3, 2, 4][slot]].id,
  bot: true,
  color: ['red', 'blue', 'green', 'yellow'][slot],
  pattern: ['stripes', 'stars', 'solid', 'lightning'][slot],
  clientId: 'bot-' + slot,
  launchId: 'preview-' + slot,
}));

// Decide once per gate, at the same point even if a frame spans several gates.
function steerBot(p, row, t, solo, round) {
  const difficulty = solo ? 3 + p.slot : 1 + ((p.slot + round) % 4);
  if (p.lane === row.lane || (p.nextRow * 7 + p.slot * 3 + round) % 11 < difficulty) return;
  p.from = laneAt(p, t);
  p.lane = row.lane;
  p.changedAt = t;
}

// Base velocity increases from 27.5 to 47.5 m/s.
export const speedAt = (t) => 27.5 + (20 * t) / duration.flying;
export const metersAt = (t) => (27.5 + (10 * t) / duration.flying) * t;
export const biomeAt = (t) =>
  Math.min(CONFIG.biomes.length - 1, Math.floor((Math.max(0, t) * CONFIG.biomes.length) / duration.flying));

export function makeCourse(seed) {
  // Same course for all seats. The scoring path moves at most one lane per row.
  const rows = [];
  let lane = 1;
  const count = Math.round(duration.flying / 1.52);
  for (let i = 0; i < count; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const old = lane;
    if (i && (seed % 5 !== 0 || rows[i - 1].lane === rows[i - 2]?.lane)) {
      lane = old === 1 ? ((seed >>> 8) % 2) * 2 : 1;
    }
    const u = i / (count - 1);
    const at = 1.65 + (duration.flying - 2.85) * u * (1 + 0.12 * (1 - u));
    const hazard = i < 2 ? null : old !== lane && seed % 3 ? old : (lane + 1 + ((seed >>> 16) % 2)) % 3;
    rows.push({ at, lane, hazard, type: i % 4 === 3 ? 'boost' : 'ring', z: -metersAt(at) });
  }
  return rows;
}

export function laneAt(p, t) {
  const f = clamp((t - p.changedAt) / rules.laneChangeSec, 0, 1);
  return p.from + (p.lane - p.from) * f * f * (3 - 2 * f);
}

export function pilot(req, slot) {
  const startingLane = req.bot ? [1, 0, 2, 1][slot] : 1;
  return {
    launchId: req.launchId,
    clientId: req.clientId,
    slot,
    name: sanitizeName(req.name),
    modelId: getPlaneModel(req.modelId).id,
    color: req.color,
    pattern: req.pattern,
    textureUrl: req.textureUrl,
    sticker: req.sticker,
    power: req.power,
    bot: !!req.bot,
    lane: startingLane,
    from: startingLane,
    changedAt: -1,
    seq: 0,
    rings: 0,
    boosts: 0,
    hits: 0,
    score: 0,
    charged: false,
    feedback: null,
    progress: 0,
    distance: 0,
    speed: 27.5,
    burstUntil: 0,
    nextRow: 0,
    finish: null,
    turboUntil: 0,
    slowUntil: 0,
    kickUntil: 0,
    combo: 0,
    rank: 1,
  };
}

export function scoreRow(p, row) {
  const x = laneAt(p, row.at);
  let points, type;
  if (Math.abs(x - row.lane) <= 0.55) {
    type = row.type;
    p.combo++;
    p.slowUntil = 0;
    if (type === 'boost' || p.combo % 5 === 0) p.burstUntil = row.at + 0.35;
    p.kickUntil = row.at + 0.7;
    if (type === 'boost' || p.combo % 5 === 0) p.turboUntil = row.at + 2;
    else if (p.combo % 3 === 0) p.turboUntil = Math.max(p.turboUntil, row.at + 0.85);
    if (type === 'boost') {
      p.boosts++;
      p.charged = true;
      points = rules.boostPoints;
    } else {
      p.rings++;
      points = rules.ringPoints * (p.charged ? 2 : 1);
      p.charged = false;
    }
  } else if (row.hazard !== null && Math.abs(x - row.hazard) < 0.38) {
    type = 'hit';
    p.hits++;
    p.combo = 0;
    p.slowUntil = row.at + 1;
    p.burstUntil = p.turboUntil = p.kickUntil = 0;
    points = -Math.min(p.score, rules.hitPenalty);
  } else {
    p.combo = 0;
    return;
  }
  p.score += points;
  p.feedback = { type, points, at: row.at };
}

function multiplier(p, t) {
  return t < p.slowUntil ? 0.68 : t < p.burstUntil ? 2 : t < p.turboUntil ? 1.45 : t < p.kickUntil ? 1.16 : 1;
}

// Integrate to each gate and effect expiry so frame rate cannot decide the race.
function move(p, course, start, end, solo, round) {
  let t = start;
  while (t < end && p.finish === null) {
    const target = course[p.nextRow];
    const goal = target?.at ?? duration.flying;
    const rate = multiplier(p, t);
    const arrival = t + Math.max(0, goal - p.progress) / rate;
    const decision =
      p.bot && target && p.decision !== p.nextRow
        ? t + Math.max(0, goal - p.progress - (0.58 + p.slot * 0.13)) / rate
        : Infinity;
    const until = Math.min(
      end,
      arrival,
      decision,
      ...[p.burstUntil, p.slowUntil, p.turboUntil, p.kickUntil].filter((x) => x > t),
    );
    p.progress += (until - t) * rate;
    t = until;
    if (t === decision) {
      p.decision = p.nextRow;
      steerBot(p, target, t, solo, round);
    }
    if (t === arrival) {
      p.progress = goal;
      if (!target) p.finish = Math.round(t * 1000) / 1000;
      else {
        scoreRow(p, { ...target, at: t });
        p.nextRow++;
      }
    }
  }
  p.distance = metersAt(p.progress);
  p.speed = p.finish === null ? speedAt(p.progress) * multiplier(p, end) : 0;
}

function compare(a, b) {
  if (a.finish !== null || b.finish !== null) return (a.finish ?? Infinity) - (b.finish ?? Infinity);
  return Math.round(b.distance * 100) - Math.round(a.distance * 100);
}

export function rankPilots(players) {
  const ordered = [...players].sort(compare);
  return ordered.map((p, i) => ({
    launchId: p.launchId,
    clientId: p.clientId,
    bot: p.bot,
    name: p.name,
    modelId: p.modelId,
    color: p.color,
    sticker: p.sticker,
    slot: p.slot,
    score: p.score,
    rings: p.rings,
    boosts: p.boosts,
    hits: p.hits,
    distance: Math.floor(p.distance),
    finish: p.finish,
    rank: ordered.findIndex((other) => compare(other, p) === 0) + 1,
    playerCount: players.length,
    tied: ordered.some((q, j) => i !== j && compare(p, q) === 0),
  }));
}

export class Race {
  constructor() {
    this.phase = 'clear';
    this.round = 0;
    this.players = [];
    this.queue = [];
    this.results = [];
    this.seen = new Set();
    this.course = [];
    this.time = 0;
    this.until = Infinity;
    this.practice = false;
  }

  setPhase(phase, now) {
    this.phase = phase;
    this.until = phase === 'clear' ? Infinity : now + duration[phase];
  }

  fill(now) {
    if (this.phase === 'clear' && this.queue.length) {
      this.round++;
      this.time = 0;
      this.nextRow = 0;
      this.results = [];
      this.course = makeCourse(this.round * 7919);
      this.setPhase('joining', now);
    }
    while (this.phase === 'joining' && this.players.length < rules.maxActivePlanes && this.queue.length) {
      this.players.push(pilot(this.queue.shift(), this.players.length));
    }
    if (this.phase === 'joining' && this.players.length === rules.maxActivePlanes)
      this.setPhase('countdown', now);
  }

  join(req, now) {
    if (!req?.clientId || !req.launchId || this.seen.has(req.launchId)) return false;
    if (this.phase !== 'summary' && this.players.some((p) => p.clientId === req.clientId)) return false;
    if (this.queue.some((p) => p.clientId === req.clientId)) return false;
    this.seen.add(req.launchId);
    if (this.seen.size > 1000) this.seen.delete(this.seen.values().next().value);
    this.queue.push(req);
    this.fill(now);
    return true;
  }

  steer(sender, msg) {
    if (!['joining', 'countdown', 'flying'].includes(this.phase)) return null;
    const p = this.players.find((p) => p.clientId === sender && p.launchId === msg?.launchId);
    if (
      !p ||
      p.finish !== null ||
      !Number.isSafeInteger(msg.seq) ||
      msg.seq < 1 ||
      ![0, 1, 2].includes(msg.lane)
    )
      return null;
    if (msg.seq > p.seq) {
      p.seq = msg.seq;
      if (p.lane !== msg.lane) {
        p.from = laneAt(p, this.time);
        p.changedAt = this.phase === 'flying' ? this.time : -1;
        p.lane = msg.lane;
      }
    }
    return p; // A duplicate means the phone may have missed the acknowledgement.
  }

  next(now) {
    this.players = [];
    this.results = [];
    this.practice = false;
    this.setPhase('clear', now);
    this.fill(now);
  }

  advance(now) {
    // Process every crossed row once, even when the browser drops a frame.
    if (this.phase === 'joining' && now >= this.until) {
      if (this.players.length === 1) {
        for (let i = 1; i < rules.maxActivePlanes; i++)
          this.players.push(pilot({ ...samples[i], launchId: 'solo-' + this.round + '-' + i }, i));
      }
      this.setPhase('countdown', this.until);
    }
    if (this.phase === 'countdown' && now >= this.until) this.setPhase('flying', this.until);
    if (this.phase === 'flying') {
      const start = this.time;
      this.time = clamp(duration.flying + now - this.until, start, duration.flying);
      for (const p of this.players) move(p, this.course, start, this.time, !this.practice, this.round);
      for (const p of this.players) p.rank = 1 + this.players.filter((q) => compare(q, p) < 0).length;
      this.nextRow = this.players.reduce((sum, p) => sum + p.nextRow, 0);
      if (now >= this.until || this.players.every((p) => p.finish !== null)) {
        this.results = rankPilots(this.players);
        this.setPhase('summary', now);
      }
    } else if (this.phase === 'summary' && now >= this.until) this.next(now);
  }

  snapshot(now) {
    const seats = this.players.map((p) => ({
      clientId: p.clientId,
      launchId: p.launchId,
      name: p.name,
      slot: p.slot,
      lane: p.lane,
      seq: p.seq,
      score: p.score,
      rings: p.rings,
      charged: p.charged,
      rank: p.rank,
      distance: Math.floor(p.distance),
      finish: p.finish,
      boosted: p.turboUntil > this.time,
    }));
    return {
      round: this.round,
      phase: this.phase,
      busy: this.phase !== 'clear',
      remaining: this.phase === 'clear' ? 0 : Math.max(0, Math.ceil(this.until - now - 1e-9)),
      seats,
      screenCount: cameraPilots(this.players).length,
      results: this.results,
      queue: this.queue.map(({ clientId, launchId }) => ({ clientId, launchId })),
    };
  }
}

// Only the unattended demo assigns a camera to every bot.
export function cameraPilots(players) {
  const humans = players.filter((p) => !p.bot);
  return humans.length ? humans : players;
}

// Spread coincident planes inside their lane. This offset belongs to the
// formation, never to a particular camera. Scoring still uses laneAt.
export function formationOffset(players, p, time) {
  let offset = 0,
    neighbors = 0;
  for (const q of players) {
    if (p === q) continue;
    const gap = Math.abs(q.distance - p.distance);
    const lateral = Math.abs(laneAt(q, time) - laneAt(p, time));
    const proximity = clamp((9 - gap) / 6, 0, 1) * clamp(1 - lateral * 2, 0, 1);
    neighbors += proximity;
    offset += Math.sign(p.slot - q.slot) * proximity;
  }
  return (offset * 2.34) / (neighbors + 0.34);
}

// Normalized top-left coordinates shared by WebGL and the HTML instrument panels.
export function viewport(count, i) {
  const half = count > 2;
  const wide = count === 1 || (count === 3 && i === 2);
  return {
    x: wide ? 0 : (i % 2) * 0.5,
    y: 0.1 + (half && i > 1 ? 0.45 : 0),
    w: wide ? 1 : 0.5,
    h: half ? 0.45 : 0.9,
  };
}
