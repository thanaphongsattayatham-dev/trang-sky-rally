// Small hoops use exact crossings like the large gates. No render-time collision checks.
export const GOLD_GOAL = 42;
export const ITEMS = { rocket: 'จรวด', magnet: 'แม่เหล็ก', barrier: 'เกราะ', zap: 'สายฟ้า', storm: 'พายุ' };
export const EVENTS = {
  lava: 'ลาวาถล่ม',
  wind: 'ช่องลมเร่ง',
  cave: 'อุโมงค์ถล่ม',
  laser: 'เลเซอร์',
  jet: 'เครื่องบินยักษ์',
};
export function kit() {
  return {
    miniRings: 0,
    trailIndex: 0,
    chain: 0,
    cleanRun: 0,
    bestChain: 0,
    goldUntil: 0,
    golds: 0,
    ringAt: -1,
    item: null,
    uses: 0,
    pickupAt: -1,
    rocketUntil: 0,
    barrierUntil: 0,
    magnetUntil: 0,
    shockAt: 0,
    immuneUntil: 0,
    effect: null,
    place: 1,
    worst: 1,
    peak: 0,
    finishLog: [],
  };
}
export const blocked = (k) => k === 'hit' || k === 'rotor';
export function populate(rows, random, metersAt) {
  // One incident in each zone. Art and collision always agree on the marked lane.
  const types = Object.keys(EVENTS);
  for (let i = types.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [types[i], types[j]] = [types[j], types[i]];
  }
  for (const [index, zone] of [
    [3, 4, 5],
    [12, 13, 14],
    [17, 18, 19],
    [26, 27, 28, 29],
    [37, 38, 39],
  ].entries()) {
    const row = rows[zone[Math.floor(random() * zone.length)]];
    row.event = types[index];
    if (row.event === 'wind')
      row.windLane = row.lanes.includes('boost') ? row.lanes.indexOf('boost') : row.lanes.indexOf('ring');
    row.danger = row.lanes.findIndex(blocked);
  }
  let start = 0;
  for (const [i, row] of rows.entries()) {
    const itemGate = i % 6 === 2;
    if (i === 39 || i === 42) {
      const gap = rows[i + 1].lanes.findIndex((k) => !blocked(k));
      row.shortcut = row.lanes.findIndex((k, l) => !blocked(k) && l !== gap);
    }
    const itemLane = i === 2 ? 1 : Math.floor(random() * 3);
    // Solid parallel runs, occasional three-way fans, then a fork toward the next gate.
    const both = (lanes) => lanes.reduce((mask, k, l) => (blocked(k) ? mask : mask | (1 << l)), 0);
    const pattern = (lanes) => {
      const safe = both(lanes);
      if (safe === 7) return [7, 7];
      if ([1, 2, 4].includes(safe)) return [7, safe];
      return [i % 3 === 0 ? 7 : safe, safe];
    };
    const lower = pattern(row.lanes),
      upper = row.upper ? pattern(row.upper) : lower;
    const count = Math.max(6, Math.round((-row.z - metersAt(start)) / 7.5));
    row.trail = [];
    for (let j = 0; j < count; j++) {
      const f = (j + 1) / (count + 1);
      const at = start + (row.at - start) * f;
      const prize = itemGate && j === Math.floor(count / 2) ? itemLane : -1;
      const pick = prize < 0 ? 0 : Math.floor(random() * 10000);
      const mask = (pair) => pair[f < 0.56 ? 0 : 1] & ~(prize < 0 ? 0 : 1 << prize);
      row.trail.push({ at, d: metersAt(at), lower: mask(lower), upper: mask(upper), prize, pick });
    }
    start = row.at;
  }
  return rows;
}
export function maskAt(p, row, ring) {
  return p.sky && p.sky.id === row.pathId ? ring.upper : ring.lower;
}
function drawItem(p, seed) {
  const bag =
    p.place === 1
      ? ['storm', 'barrier', 'magnet', 'storm', 'magnet', 'rocket']
      : p.place >= 3
        ? ['rocket', 'zap', 'rocket', 'magnet', 'zap', 'rocket']
        : ['rocket', 'magnet', 'barrier', 'zap', 'storm', 'rocket'];
  return bag[(seed + p.slot * 7) % bag.length];
}
export function collect(p, row, ring, lane, t) {
  const mask = maskAt(p, row, ring);
  if (lane === ring.prize && !p.item) {
    p.item = drawItem(p, ring.pick);
    p.pickupAt = t;
    p.effect = { text: 'ได้' + ITEMS[p.item] + '!', at: t };
  }
  const take = p.magnetUntil > t ? mask : mask & (1 << lane);
  if (!take) return;
  const n = (take & 1) + ((take >> 1) & 1) + ((take >> 2) & 1);
  p.miniRings += n;
  p.ringAt = t;
  p.score += n * (t < p.goldUntil ? 20 : 10);
  p.chain = Math.min(GOLD_GOAL, p.chain + n);
  p.cleanRun += n;
  p.bestChain = Math.max(p.bestChain, p.cleanRun);
  if (t >= p.goldUntil && p.chain >= GOLD_GOAL) {
    p.golds++;
    p.pulse = { kind: 'gold', at: t };
    p.goldUntil = t + 3;
    p.chain = 0;
    p.slowUntil = 0;
    p.effect = { text: 'OVERDRIVE ×2', at: t };
  }
}
export function activate(race, p, t) {
  if (!p.item || p.finish !== null) return false;
  const kind = p.item;
  let text = ITEMS[kind] + '!';
  if (kind === 'rocket') {
    p.rocketUntil = t + 1.32;
    p.slowUntil = 0;
  }
  if (kind === 'magnet') p.magnetUntil = t + 4;
  if (kind === 'barrier') p.barrierUntil = t + 5;
  if (kind === 'storm') {
    race.storms.push({ owner: p.slot, d: p.distance - 4, sky: p.sky?.id, lane: p.lane, until: t + 3.5 });
  }
  if (kind === 'zap') {
    const target = race.players
      .filter((q) => q.finish === null && q.distance > p.distance)
      .sort((a, b) => a.distance - b.distance)[0];
    if (target) {
      if (!target.shockAt) target.shockAt = t + 0.7;
      text = 'ช็อตเบอร์ ' + (target.slot + 1);
    } else {
      p.barrierUntil = t + 4;
      text = 'นำอยู่! ได้เกราะ';
    }
  }
  p.pulse = { kind, at: t };
  p.item = null;
  p.uses++;
  p.effect = { text, at: t };
  return true;
}
export const invincible = (p, t) => p.dashUntil > t || p.goldUntil > t || p.barrierUntil > t;
function strike(p, t) {
  if (p.finish !== null || p.immuneUntil > t) return;
  p.immuneUntil = t + 2.2;
  if (invincible(p, t) || p.shield) {
    if (!invincible(p, t)) p.shield = false;
    p.shatter = t;
    p.pulse = { kind: 'shield', at: t };
    p.effect = { text: 'ป้องกันได้!', at: t };
    return;
  }
  p.slowUntil = Math.max(p.slowUntil, t + 0.82);
  p.effect = { text: 'โดนสกัด!', at: t };
}
export function tickArcade(race, t, laneAt, goal) {
  const { players, storms } = race;
  for (const p of players) {
    if (p.shockAt && p.shockAt <= t) {
      p.shockAt = 0;
      p.bolt = t;
      p.pulse = { kind: 'strike', at: t };
      strike(p, t);
    }
    if (p.finish === null) {
      p.place = 1 + players.filter((q) => q.distance > p.distance + 0.01).length;
      p.worst = Math.max(p.worst, p.place);
      p.peak = Math.max(p.peak, Math.round(p.speed * 3.6));
    }
    if (p.distance >= goal - 120 && p.finishLog.at(-1)?.done !== true) {
      p.finishLog.push({
        t: p.finish ?? t,
        d: p.distance,
        lane: laneAt(p, p.finish ?? t),
        done: p.finish !== null,
      });
    }
    for (const storm of storms) {
      if (
        p.slot === storm.owner ||
        p.sky?.id !== storm.sky ||
        storm.until < t ||
        Math.abs(p.distance - storm.d) > 3.5
      )
        continue;
      if (Math.abs(laneAt(p, t) - storm.lane) < 0.49) {
        strike(p, t);
        storm.until = -1;
      }
    }
  }
  for (let i = storms.length - 1; i >= 0; i--) if (storms[i].until <= t) storms.splice(i, 1);
  for (const p of players) {
    if (p.bot && p.item && t - p.pickupAt > (p.item === 'barrier' && p.shockAt ? 0.05 : 0.65 + p.slot * 0.28))
      activate(race, p, t);
  }
}
export function award(p, players, champion) {
  if (champion) return 'แชมป์สนาม';
  const best = (key) => p[key] > 0 && players.every((q) => q[key] <= p[key]);
  if (p.worst - p.rank >= 2) return 'นักพลิกเกม';
  if (best('dodges')) return 'เซียนหลบหลีก';
  if (best('peak')) return 'เจ้าความเร็ว';
  if (best('bestChain')) return 'ราชาคอมโบ';
  if (best('starRuns')) return 'นักล่าดาว';
  if (p.passes) return 'จอมแซง';
  return p.hits === 0 ? 'บินไร้ชน' : 'นักบินใจสู้';
}
