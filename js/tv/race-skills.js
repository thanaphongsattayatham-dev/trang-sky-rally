// All timing, energy and collision decisions belong to the TV.
export const STEP_HZ = 20;
export const DASH_TIME = 1.15;
export const FINAL_METRES = 420;
export function flightKit() {
  return {
    sky: null,
    altitude: 0,
    stars: 0,
    starRuns: 0,
    energy: 40,
    draftSlot: -1,
    draftTicks: 0,
    dashUntil: 0,
    dashes: 0,
    passTargets: 0,
    passes: 0,
    dodges: 0,
    breaks: 0,
    skill: null,
    finalSprint: false,
  };
}
// Optional elevated route. Use absolute course distance so a second camera
// sees the same takeoff and landing at any rate of progress.
export function heightAt(path, d) {
  if (!path) return 0;
  const f = Math.max(
    0,
    Math.min(1, (d - path.start) / (path.up - path.start), (path.end - d) / (path.end - path.down)),
  );
  return 12 * f * f * (3 - 2 * f);
}
export function activeLanes(p, row) {
  return p.sky && row.upper && row.pathId === p.sky.id ? row.upper : row.lanes;
}
export function addSkyRoutes(rows, random) {
  for (const id of [6, 22, 33]) {
    const row = rows[id];
    const path = { id, start: -row.z, up: -rows[id + 1].z, down: -rows[id + 3].z, end: -rows[id + 4].z };
    row.launch = path;
    const entry = random() < 0.5 ? 0 : 2;
    const old = row.lanes.indexOf('shield');
    row.lanes[old] = row.lanes[entry];
    row.lanes[entry] = 'ramp';
    const side = random() < 0.5 ? 0 : 2;
    for (let j = 1; j <= 3; j++) {
      const gate = rows[id + j];
      const star = j === 2 ? side : 1;
      const block = star === 1 ? (j === 1 ? 2 - entry : side) : 2 - star;
      gate.pathId = id;
      gate.upper = ['ring', 'ring', 'ring'];
      gate.upper[block] = id === 6 ? 'hit' : 'rotor';
      gate.upper[star] = 'star';
    }
  }
  return rows;
}

export function charge(p, amount) {
  p.energy = Math.min(100, p.energy + amount * (p.finalSprint ? 2 : 1));
}
export function dash(players, p, t) {
  if (p.finish !== null || p.energy !== 100 || p.dashUntil > t) return false;
  p.dashes++;
  p.energy = 0;
  p.dashUntil = t + DASH_TIME;
  p.slowUntil = 0;
  p.draftSlot = -1;
  p.passTargets = 0;
  for (const q of players) if (q.finish === null && q.distance - p.distance > 2) p.passTargets |= 1 << q.slot;
  p.skill = { type: 'dash', at: t };
  return true;
}

// Sample after *everyone* moves, so seat order and rendering cadence cannot affect the wake.
export function samplePack(players, t, laneAt, goal) {
  for (const p of players) {
    p.draftSlot = -1;
    if (p.finish !== null) continue;
    p.finalSprint = goal - p.distance <= FINAL_METRES;
    if (t < p.dashUntil) {
      // Only one refund per dash. A photo tie isn't an overtake.
      for (const q of players) {
        if (p.passTargets & (1 << q.slot) && p.distance - q.distance >= 1) {
          p.passes++;
          p.score += t < p.goldUntil ? 300 : 150;
          charge(p, 25);
          p.passTargets = 0;
          p.skill = { type: 'pass', at: t };
          break;
        }
      }
      continue;
    }
    if (p.energy >= 100 || p.slowUntil > t) continue;
    let closest = 49;
    for (const q of players) {
      const gap = q.distance - p.distance;
      if (
        q.finish !== null ||
        p.sky?.id !== q.sky?.id ||
        gap < 2 ||
        gap >= closest ||
        Math.abs(laneAt(q, t) - laneAt(p, t)) > 0.42
      )
        continue;
      closest = gap;
      p.draftSlot = q.slot;
    }
    if (p.draftSlot >= 0) {
      p.draftTicks++;
      charge(p, 1);
    }
  }
}
// Bots obey the same resource limits. Each pilot saves their dash for a different opportunity.
export function botDash(players, p, t, row) {
  if (p.energy < 100 || p.finish !== null) return;
  const gap = row ? -row.z - p.distance : Infinity;
  const barrier = row && ['rotor', 'hit'].includes(activeLanes(p, row)[p.lane]);
  const pursuit = players.some(
    (q) => q.finish === null && q.distance > p.distance + 3 && q.distance < p.distance + 36,
  );
  const aggressive = p.ace || p.slot === 0 || p.slot === 3;
  const human = players.find((q) => !q.bot);
  // The friendly wingman saves a charge for trouble. No speed or position changes.
  if (human && p.slot === 3 && !barrier && !p.finalSprint) return;
  if (human && p.slot !== 1 && p.distance > human.distance + 20 && !p.finalSprint) return;
  if (p.finalSprint || (barrier && gap < 26) || (pursuit && p.slot !== 1) || (aggressive && t >= p.turboUntil))
    dash(players, p, t);
}

// A fast attacker behind matters more than a distant plane in front.
export function rivalCue(players, p, time) {
  if (p.finish !== null) return null;
  let threat, ahead, behind;
  for (const q of players) {
    if (q === p || q.finish !== null) continue;
    const delta = q.distance - p.distance;
    if (Math.abs(delta) > 100 || Math.abs(delta) < 0.5) continue;
    if (delta > 0) {
      if (!ahead || q.distance < ahead.distance) ahead = q;
    } else {
      if (!behind || q.distance > behind.distance) behind = q;
      if (delta > -42 && q.dashUntil > time && q.speed > p.speed && (!threat || q.distance > threat.distance))
        threat = q;
    }
  }
  const rival = threat || ahead || behind;
  if (!rival) return null;
  const slot = rival.slot;
  const gap = Math.round(Math.abs(rival.distance - p.distance));
  return { slot, gap, warning: !!threat, leading: rival.distance < p.distance };
}
