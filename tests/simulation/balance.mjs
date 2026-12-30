// Run with node tests/simulation/balance.mjs. Each policy gets identical courses.
// This is deterministic play for comparing tuning changes, not a prediction of human win rates.
import { Race, hazard } from '../../js/tv/tv-physics.js';
import { activeLanes, STEP_HZ } from '../../js/tv/race-skills.js';
import { CONFIG } from '../../js/config.js';
const { raceDurationSec, joinDurationSec, takeoffCountdownSec } = CONFIG.gameplay;
const start = joinDurationSec + takeoffCountdownSec;
const heats = 80;
const policies = {
  idle: { skip: 11, lead: 0.6 },
  avoid: { skip: 4, lead: 0.68, avoidOnly: true },
  pickups: { skip: 1, lead: 0.51 },
  skilled: { skip: 1, lead: 0.38, dash: true },
  expert: { skip: 0, lead: 0.24, dash: true },
};

function run(seed, challenge, policy) {
  const race = new Race();
  race.round = seed;
  const clientId = 'phone',
    launchId = 'pilot';
  race.join({ clientId, launchId }, 0);
  const p = race.players[0];
  const send = (lane, dash) =>
    race.steer(clientId, {
      launchId,
      seq: p.seq + 1,
      lane,
      dash,
      use: policy.dash && p.item ? p.uses + 1 : undefined,
      challenge,
    });
  send(1);
  race.advance(start);
  let decision = -1;
  for (let tick = 1; tick <= STEP_HZ * raceDurationSec; tick++) {
    race.advance(start + tick / STEP_HZ);
    if (p.finish !== null || race.phase === 'summary') break;
    const row = race.course[p.nextRow];
    if (policy.dash && p.item && race.time > p.pickupAt + 0.35) send(p.lane);
    if (policy.dash && p.energy === 100 && p.turboUntil < race.time + 0.15 && p.dashUntil <= race.time)
      send(p.lane, p.dashes + 1);
    if (!row || decision === p.nextRow) continue;
    // An approximate look-ahead: react sooner during a burst. No direct pilot state edits.
    const horizon = policy.lead * (p.dashUntil > race.time ? 1.95 : p.turboUntil > race.time ? 1.45 : 1);
    if (row.at - p.progress > horizon) continue;
    decision = p.nextRow;
    if ((p.nextRow * 9 + 3 + seed) % 11 < policy.skip) continue;
    const lanes = activeLanes(p, row);
    if (policy.avoidOnly && !hazard(lanes[p.lane])) continue;
    const order =
      p.shield || p.dashUntil > race.time + 0.3
        ? ['rotor', 'hit', 'ring', 'boost']
        : p.combo === 2
          ? ['ring', 'boost', 'shield']
          : ['boost', 'ring', 'shield'];
    if (p.sky) order.unshift('star');
    if (policy.dash) order.unshift('ramp');
    const lane = order.map((k) => lanes.indexOf(k)).find((l) => l >= 0 && Math.abs(l - p.lane) <= 1);
    if (lane != null && lane !== p.lane) send(lane);
  }
  if (race.phase !== 'summary') race.advance(start + raceDurationSec);
  return {
    time: p.finish ?? raceDurationSec,
    wins: Number(p.rank === 1),
    hits: p.hits,
    dashes: p.dashes,
    stars: p.starRuns,
    points: p.score,
  };
}
const report = [];
for (const challenge of [false, true]) {
  for (const [style, policy] of Object.entries(policies)) {
    const results = Array.from({ length: heats }, (_, i) => run(i, challenge, policy));
    const times = results.map((r) => r.time);
    const total = (key) => results.reduce((sum, r) => sum + r[key], 0);
    const avg = (key) => +(total(key) / heats).toFixed(2);
    report.push({
      mode: challenge ? 'Ace' : 'solo',
      style,
      heats,
      wins: total('wins'),
      fastest: Math.min(...times),
      mean: avg('time'),
      slowest: Math.max(...times),
      hits: avg('hits'),
      dashes: avg('dashes'),
      starSets: avg('stars'),
      score: avg('points'),
    });
  }
}
console.table(report);
