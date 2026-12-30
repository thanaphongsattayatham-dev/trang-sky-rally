import { bankAt } from './tv-route.js';
import { metersAt, pose } from './arena.js';
import { ITEMS, populate, kit, collect, activate, tickArcade, award, invincible, blocked } from './arcade.js';
/** Authoritative round clock and lane rules. Times are monotonic seconds. */
import {
  heightAt,
  activeLanes,
  addSkyRoutes,
  flightKit,
  charge,
  dash,
  botDash,
  samplePack,
  STEP_HZ,
} from './race-skills.js';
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

export const ace = { ...samples[1], ace: true, name: 'กัปตันเอซ' };

// Bots commit before the gate, even when a slow frame crosses several gates.
export const hazard = blocked;
function steerBot(p, row, t, solo, round) {
  const difficulty = p.ace ? 1 : solo ? [0, 5, 7, 9][p.slot] : 1 + ((p.slot + round) % 3);
  if ((p.nextRow * 7 + p.slot * 3 + round) % 11 < difficulty) return;
  const preferences = p.shield
    ? ['rotor', 'hit', 'ring', 'boost']
    : p.combo === 2 || (p.slot === 1 && !p.ace)
      ? ['ring', 'shield', 'boost']
      : p.slot === 2
        ? ['shield', 'boost', 'ring']
        : ['boost', 'ring', 'shield'];
  if (p.slot === 0 || p.slot === 1) preferences.unshift('ramp');
  if (p.sky) preferences.unshift('star');
  const options = activeLanes(p, row)
    .map((type, lane) => ({ type, lane }))
    .filter((o) => Math.abs(o.lane - p.lane) <= 1);
  const choice = preferences.map((type) => options.find((o) => o.type === type)).find(Boolean);
  if (!choice || choice.lane === p.lane) return;
  p.from = laneAt(p, t);
  p.lane = choice.lane;
  p.changedAt = t;
}

// 2,520 metres, 33–57 m/s before pickups.
export const speedAt = (t) => 33 + (24 * t) / duration.flying;
export { metersAt };
export const biomeAt = (t) =>
  Math.min(CONFIG.biomes.length - 1, Math.floor((Math.max(0, t) * CONFIG.biomes.length) / duration.flying));

// Four sectors, each with 11 decisions. A = armour, B = boost, R = ring,
// X = crate, F = fan. Seeded permutations keep the same choices for all pilots.
const sectors = [
  'ARB RAB RAX RBX RAX RBX ARB RAX RBX RAX RBX',
  'ARB RBX RAF RBF RAX XBX RBF RAX RBX RAF RBF',
  'ARB RBF RAF XRF RBX RBF RAX RBF RAF XBX RBF',
  'ARB RAF RBF RBX RAX RBF RAF FBF RBX RBF ARB',
];
const kinds = { R: 'ring', A: 'shield', B: 'boost', X: 'hit', F: 'rotor' };
export function makeCourse(seed) {
  const recipes = sectors.flatMap((s) => s.split(' '));
  const rows = [];
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const [i, recipe] of recipes.entries()) {
    const previous = rows.at(-1)?.lanes;
    const lanes = Array.from(recipe, (c) => kinds[c]);
    // The opening is at most one tap from both preceding safe lanes.
    if (lanes.filter(hazard).length === 2) {
      const blocked = previous.findIndex(hazard);
      const gap = blocked === 1 ? 1 : 2 - blocked;
      [lanes[1], lanes[gap]] = [lanes[gap], lanes[1]];
    } else {
      for (let j = 2; j > 0; j--) {
        const k = Math.floor(random() * (j + 1));
        [lanes[j], lanes[k]] = [lanes[k], lanes[j]];
      }
      if (previous) {
        const risk = lanes.findIndex(hazard);
        const priorBoost = previous.indexOf('boost');
        // A lightning shortcut often leads straight into a barrier.
        if (risk >= 0 && priorBoost >= 0 && random() < 0.7)
          [lanes[risk], lanes[priorBoost]] = [lanes[priorBoost], lanes[risk]];
        else if (risk >= 0 && hazard(previous[risk])) {
          const dest = (risk + 1 + Math.floor(random() * 2)) % 3;
          [lanes[risk], lanes[dest]] = [lanes[dest], lanes[risk]];
        }
      }
    }
    const u = i / (recipes.length - 1);
    const at = 1.85 + (duration.flying - 3.05) * u * (1 + 0.15 * (1 - u));
    rows.push({ at, lanes, z: -metersAt(at) });
  }
  return populate(addSkyRoutes(rows, random), random, metersAt);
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
    controller: req.arena !== true,
    autoItem: req.autoItem === true,
    ace: !!req.bot && !!req.ace,
    challenge: false,
    lane: startingLane,
    from: startingLane,
    changedAt: -1,
    seq: 0,
    perfect: false,
    startUsed: false,
    ...flightKit(),
    ...kit(),
    rings: 0,
    boosts: 0,
    hits: 0,
    score: 0,
    charged: false,
    feedback: null,
    progress: 0,
    distance: 0,
    speed: speedAt(0),
    shield: false,
    saves: 0,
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

function surge(p, t, seconds) {
  p.burstUntil = t + 0.25;
  p.turboUntil = Math.max(p.turboUntil, t + seconds);
  p.slowUntil = 0;
}
export function scoreRow(p, row) {
  // Resolve exact half-lane ties toward the requested lane despite clock rounding.
  const lane = Math.round(laneAt(p, row.at) + Math.sign(p.lane - p.from) * 1e-9);
  const lanes = activeLanes(p, row);
  const item = lanes[lane];
  let type = item,
    points = 0;
  if (hazard(item)) {
    if (invincible(p, row.at)) {
      if (p.barrierUntil > row.at) {
        p.shatter = row.at;
        p.pulse = { kind: 'shield', at: row.at };
      }
      p.breaks++;
      type = 'break';
      points = 150;
      p.skill = { type: 'break', at: row.at };
    } else if (p.shield) {
      p.shield = false;
      p.shatter = row.at;
      p.pulse = { kind: 'shield', at: row.at };
      p.saves++;
      type = 'smash';
      points = 200;
      surge(p, row.at, 1.13);
    } else {
      type = 'hit';
      p.hits++;
      p.chain = p.cleanRun = 0;
      p.combo = 0;
      p.charged = false;
      p.slowUntil = row.at + (item === 'rotor' ? 1.5 : 1);
      p.burstUntil = p.turboUntil = p.kickUntil = 0;
      points = -Math.min(p.score, rules.hitPenalty);
    }
  } else if (item === 'ramp') {
    p.sky = row.launch;
    p.stars = 0;
    points = 75;
    p.kickUntil = row.at + 0.7;
  } else if (item === 'star') {
    p.stars++;
    points = 125;
    p.kickUntil = row.at + 0.7;
    if (p.stars === 3) {
      p.starRuns++;
      type = 'jackpot';
      points += 500;
      p.energy = 100;
      surge(p, row.at, 1.6);
    }
  } else if (item === 'shield') {
    points = p.shield ? 100 : 50;
    p.shield = true;
  } else if (item === 'boost') {
    p.boosts++;
    p.charged = true;
    p.combo = 0;
    points = rules.boostPoints;
    surge(p, row.at, 0.77);
  } else if (item === 'ring') {
    p.rings++;
    p.combo++;
    p.slowUntil = 0;
    p.kickUntil = row.at + 0.7;
    points = rules.ringPoints * (p.charged ? 2 : 1);
    p.charged = false;
    if (p.combo === 3) {
      type = 'super';
      p.combo = 0;
      points += 200;
      surge(p, row.at, 1.8);
    }
  } else return;
  if (type !== 'hit' && type !== 'break') charge(p, type === 'super' ? 12 : 6);
  // A late switch out of a dangerous lane must actually clear the obstacle.
  const tSinceMove = row.at - p.changedAt;
  if (
    !hazard(item) &&
    tSinceMove >= 0 &&
    tSinceMove <= 0.4 &&
    hazard(lanes[Math.round(p.from)]) &&
    Math.abs(p.from - Math.round(p.from)) < 0.12 &&
    p.dashUntil <= row.at
  ) {
    p.dodges++;
    charge(p, 20);
    points += 100;
    p.skill = { type: 'dodge', at: row.at };
  }
  if (!hazard(item) && (row.shortcut === lane || (row.event === 'wind' && row.windLane === lane))) {
    surge(p, row.at, 1.2);
    p.effect = { text: row.event === 'wind' && row.windLane === lane ? 'ลมส่ง!' : 'ทางด่วน!', at: row.at };
  }
  if (points > 0 && p.goldUntil > row.at) points *= 2;
  p.score += points;
  p.feedback = { type, points, at: row.at, lane };
}

function multiplier(p, t) {
  if (t < p.dashUntil) return t < p.burstUntil ? 2 : 1.73;
  if (t < p.slowUntil) return 0.68;
  if (t < p.burstUntil) return 2;
  if (t < p.rocketUntil) return 1.69;
  if (t < p.turboUntil) return 1.45;
  if (t < p.goldUntil) return 1.24;
  return t < p.kickUntil ? 1.16 : 1;
}

// Integrate to each gate and effect expiry so frame rate cannot decide the race.
function move(p, course, start, end, solo, round) {
  let t = start;
  while (t < end && p.finish === null) {
    const target = course[p.nextRow];
    const goal = target?.at ?? duration.flying;
    const rate = multiplier(p, t);
    const ring = target?.trail?.[p.trailIndex];
    const crossing = ring ? t + Math.max(0, ring.at - p.progress) / rate : Infinity;
    const arrival = t + Math.max(0, goal - p.progress) / rate;
    const decision =
      p.bot && target && p.decision !== p.nextRow
        ? t + Math.max(0, goal - p.progress - (p.ace ? 0.37 : 0.58 + p.slot * 0.13)) / rate
        : Infinity;
    const until = Math.min(
      end,
      arrival,
      crossing,
      decision,
      ...[p.goldUntil, p.rocketUntil, p.dashUntil, p.burstUntil, p.slowUntil, p.turboUntil, p.kickUntil].filter(
        (x) => x > t,
      ),
    );
    p.progress += (until - t) * rate;
    t = until;
    if (t === decision) {
      p.decision = p.nextRow;
      steerBot(p, target, t, solo, round);
    }
    if (t === crossing) {
      p.progress = ring.at;
      const lane = Math.round(laneAt(p, t) + Math.sign(p.lane - p.from) * 1e-9);
      collect(p, target, ring, lane, t);
      p.trailIndex++;
    }
    if (t === arrival) {
      p.progress = goal;
      if (!target) p.finish = Math.round(t * 1000) / 1000;
      else {
        scoreRow(p, { ...target, at: t });
        p.trailIndex = 0;
        p.nextRow++;
      }
    }
  }
  p.distance = metersAt(p.progress);
  if (p.sky && p.distance >= p.sky.end) p.sky = null;
  p.altitude = heightAt(p.sky, p.distance);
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
    color: p.color ?? null,
    sticker: p.sticker ?? null,
    slot: p.slot,
    score: p.score,
    rings: p.rings + p.miniRings,
    miniRings: p.miniRings,
    golds: p.golds,
    award: award(p, players, compare(ordered[0], p) === 0),
    uses: p.uses,
    boosts: p.boosts,
    saves: p.saves,
    starRuns: p.starRuns,
    passes: p.passes,
    dashes: p.dashes,
    dodges: p.dodges,
    breaks: p.breaks,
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
    this.storms = [];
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
      this.storms = [];
      this.packTick = 1;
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
      if (typeof msg.controller === 'boolean') p.controller = msg.controller;
      if (this.phase === 'joining' && this.players.length === 1 && typeof msg.challenge === 'boolean') {
        p.challenge = msg.challenge;
      }
      if (msg.start === true && !p.startUsed && ['countdown', 'flying'].includes(this.phase)) {
        p.startUsed = true;
        if (this.phase === 'flying' && this.time <= 0.65) {
          p.perfect = true;
          surge(p, this.time, 0.95);
          p.effect = { text: 'PERFECT START!', at: this.time };
        }
      }
      if (this.phase === 'flying' && msg.use === p.uses + 1) activate(this, p, this.time);
      if (this.phase === 'flying' && msg.dash === p.dashes + 1) dash(this.players, p, this.time);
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
        for (let i = 1; i < samples.length; i++) {
          const rival = i === 1 && this.players[0].challenge ? ace : samples[i];
          this.players.push(pilot({ ...rival, launchId: 'solo-' + this.round + '-' + i }, i));
        }
      }
      this.setPhase('countdown', this.until);
    }
    if (this.phase === 'countdown' && now >= this.until) this.setPhase('flying', this.until);
    if (this.phase === 'flying') {
      const start = this.time;
      this.time = clamp(duration.flying + now - this.until, start, duration.flying);
      const solo = this.players.filter((p) => !p.bot).length === 1;
      let cursor = start;
      // Interactions run at 20 Hz, while input and individual gate crossings stay continuous.
      while (cursor < this.time) {
        const tick = this.packTick / STEP_HZ;
        const end = Math.min(tick, this.time);
        for (const p of this.players) move(p, this.course, cursor, end, solo, this.round);
        if (end === tick) {
          tickArcade(this, end, laneAt, metersAt(duration.flying));
          for (const p of this.players) {
            if (!p.autoItem || !p.item || p.finish !== null) continue;
            const gap = (q) => (q !== p && q.finish === null ? q.distance - p.distance : 0);
            if (p.item === 'zap' && !this.players.some((q) => gap(q) > 0)) continue;
            if (
              p.item === 'storm' &&
              !this.players.some((q) => q.sky?.id === p.sky?.id && gap(q) < 0 && gap(q) > -55)
            )
              continue;
            if (p.item === 'rocket' && (p.turboUntil > end || Math.abs(bankAt(p.distance + 24)) > 0.04))
              continue;
            activate(this, p, end);
          }
          samplePack(this.players, end, laneAt, metersAt(duration.flying));
          for (const p of this.players) if (p.bot) botDash(this.players, p, end, this.course[p.nextRow]);
          this.packTick++;
        }
        cursor = end;
      }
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
      pose: pose(p),
      perfect: p.perfect,
      startUsed: p.startUsed,
      startWindow: this.phase === 'flying' && this.time <= 0.65,
      fx: p.pulse ?? null,
      challenge: p.challenge,
      score: p.score,
      rings: p.rings + p.miniRings,
      item: p.item,
      itemName: ITEMS[p.item] || '',
      uses: p.uses,
      gold: p.goldUntil > this.time,
      chain: p.chain,
      shock: !!p.shockAt,
      charged: p.charged,
      shield: p.shield,
      sky: !!p.sky,
      stars: p.stars,
      combo: p.combo,
      rank: p.rank,
      distance: Math.floor(p.distance),
      finish: p.finish,
      boosted: p.turboUntil > this.time || p.dashUntil > this.time,
      energy: p.energy,
      dashes: p.dashes,
      drafting: p.draftSlot >= 0,
      dashing: p.dashUntil > this.time,
      finalSprint: p.finalSprint,
    }));
    return {
      round: this.round,
      time: this.time,
      storms: this.storms.map(({ d, lane, sky }) => ({ d, lane, sky: sky ?? null })),
      countdownLeft: this.phase === 'countdown' ? Math.max(0, this.until - now) : 0,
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
    if (p === q || Math.abs(p.altitude - q.altitude) > 3) continue;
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
  if (count <= 4) {
    const half = count > 2;
    const wide = count === 1 || (count === 3 && i === 2);
    return {
      x: wide ? 0 : (i % 2) * 0.5,
      y: 0.1 + (half && i > 1 ? 0.45 : 0),
      w: wide ? 1 : 0.5,
      h: half ? 0.45 : 0.9,
    };
  }
  const cols = Math.ceil(count / 2);
  const row = Math.floor(i / cols);
  const col = i % cols;
  const inRow = row === 0 ? cols : count - cols;
  return {
    x: col / inRow,
    y: 0.1 + row * 0.45,
    w: 1 / inRow,
    h: 0.45,
  };
}
