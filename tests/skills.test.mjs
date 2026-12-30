import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Race,
  pilot,
  laneAt,
  makeCourse,
  scoreRow,
  formationOffset,
  cameraPilots,
} from '../js/tv/tv-physics.js';
import {
  rivalCue,
  STEP_HZ,
  DASH_TIME,
  charge,
  dash,
  samplePack,
  activeLanes,
  heightAt,
} from '../js/tv/race-skills.js';

const seat = (i) => ({ clientId: 'phone' + i, launchId: 'heat' + i, name: 'pilot' + i });
const flyer = (i = 0) => pilot(seat(i), i);
function solo(challenge = false) {
  const race = new Race();
  race.join(seat(0), 0);
  race.steer('phone0', { launchId: 'heat0', seq: 1, lane: 1, challenge });
  race.advance(18);
  return race;
}

test('every optional path can be completed in three single steps including the ramp exit', () => {
  for (let seed = 1; seed <= 160; seed++) {
    const course = makeCourse(seed);
    const ramps = course.filter((r) => r.launch);
    assert.equal(ramps.length, 3);
    for (const r of ramps) {
      const path = r.launch;
      assert.deepEqual(
        [path.start, path.up, path.down, path.end].map((d) => heightAt(path, d)),
        [0, 12, 12, 0],
      );
      const p = flyer(),
        ground = flyer(1);
      p.lane = r.lanes.indexOf('ramp');
      assert.ok([0, 2].includes(p.lane));
      scoreRow(p, r);
      assert.equal(p.sky, path);
      for (const gate of course.slice(path.id + 1, path.id + 4)) {
        assert.equal(activeLanes(ground, gate), gate.lanes);
        assert.equal(activeLanes(p, gate), gate.upper);
        const next = gate.upper.indexOf('star');
        assert.ok(next >= 0 && Math.abs(p.lane - next) <= 1);
        p.lane = next;
        scoreRow(p, gate);
      }
      assert.deepEqual([p.starRuns, p.stars, p.energy, p.feedback.type, p.score], [1, 3, 100, 'jackpot', 950]);
    }
  }
});

test('draft follows only the nearest eligible rival, regardless of player order or elevation', () => {
  const [p, near, far] = [0, 1, 2].map(flyer);
  const pilots = [far, p, near];
  near.distance = 8;
  far.distance = 19;
  for (let i = 1; i <= STEP_HZ; i++) samplePack(pilots, i / STEP_HZ, laneAt, 2520);
  assert.deepEqual([p.energy, p.draftSlot], [60, 1]);
  near.lane = 0;
  samplePack(pilots.reverse(), 2, laneAt, 2520);
  assert.equal(p.draftSlot, 2);
  far.sky = { id: 6 };
  samplePack(pilots, 3, laneAt, 2520);
  assert.equal(p.draftSlot, -1);
  far.altitude = 12;
  far.distance = 1;
  assert.equal(formationOffset(pilots, p, 3), 0);
  far.sky = null;
  far.distance = 49;
  samplePack(pilots, 4, laneAt, 2520);
  assert.equal(p.draftSlot, -1);
  far.distance = 1.99;
  samplePack(pilots, 5, laneAt, 2520);
  assert.equal(p.draftSlot, -1);
});

test('a dash carried by a later lane message fires once, even when packets are replayed', () => {
  const r = solo(),
    p = r.players[0];
  const steer = (seq, lane, dash = 1) => r.steer('phone0', { launchId: 'heat0', seq, lane, dash });
  steer(2, 1);
  assert.equal(p.dashes, 0);
  p.energy = 100;
  steer(2, 1);
  assert.equal(p.dashes, 0);
  steer(4, 2);
  steer(3, 1);
  steer(4, 2);
  assert.deepEqual([p.lane, p.dashes, p.energy], [2, 1, 0]);
  charge(p, 100);
  steer(5, 1, 2);
  assert.equal(p.dashes, 1);
  r.advance(18 + DASH_TIME + 0.01);
  steer(6, 0);
  assert.equal(p.dashes, 1);
  steer(7, 1, 2);
  assert.equal(p.dashes, 2);
  assert.equal(r.snapshot(19.2).seats[0].dashing, true);
});

test('a dash cancels slow, pierces before expiry and can refund only one pass', () => {
  const [p, q, r] = [0, 1, 2].map(flyer);
  p.slowUntil = 2;
  p.energy = 100;
  p.shield = true;
  q.distance = 4;
  r.distance = 7;
  assert.ok(dash([p, q, r], p, 1));
  assert.equal(p.slowUntil, 0);
  p.distance = 5;
  samplePack([p, q, r], 1.2, laneAt, 2520);
  p.distance = 10;
  samplePack([p, q, r], 1.4, laneAt, 2520);
  assert.deepEqual([p.passes, p.score, p.energy], [1, 150, 25]);
  const lanes = ['ring', 'rotor', 'boost'];
  scoreRow(p, { lanes, at: p.dashUntil - 0.01 });
  assert.deepEqual([p.breaks, p.shield, p.hits], [1, true, 0]);
  scoreRow(p, { lanes, at: p.dashUntil });
  assert.deepEqual([p.saves, p.shield, p.hits], [1, false, 0]);
});

test('late dodge requires clearing the hazard, and final sprint doubles charge with a cap', () => {
  const evade = (time, distance) => {
    const p = flyer();
    p.distance = distance;
    p.lane = 2;
    p.changedAt = 1 - time;
    samplePack([p], 1, laneAt, 2520);
    scoreRow(p, { lanes: ['boost', 'hit', 'ring'], at: 1 });
    return [p.dodges, p.hits, p.energy];
  };
  assert.deepEqual(evade(0.05, 100), [0, 1, 40]);
  assert.deepEqual(evade(0.42, 100), [0, 0, 46]);
  assert.deepEqual(evade(0.3, 2099), [1, 0, 66]);
  assert.deepEqual(evade(0.3, 2100), [1, 0, 92]);
  const p = flyer();
  p.finalSprint = true;
  charge(p, 40);
  assert.equal(p.energy, 100);
});

test('Ace is opt-in only and cannot occupy a human seat or change other races', () => {
  const r = solo(true);
  assert.equal(r.players[1].ace, true);
  assert.equal(cameraPilots(r.players).length, 1);
  assert.ok(!solo().players.some((p) => p.ace));
  const multi = new Race();
  multi.join(seat(0), 0);
  multi.steer('phone0', { launchId: 'heat0', seq: 1, lane: 1, challenge: true });
  multi.join(seat(1), 1);
  multi.advance(18);
  assert.equal(multi.players.length, 2);
  assert.ok(!multi.players.some((p) => p.bot));
});

test('full heat results match across long stalls and ordinary frames including Ace, drafts and sky paths', () => {
  for (const challenge of [false, true]) {
    const a = solo(challenge),
      b = solo(challenge);
    a.advance(74);
    for (let i = 1; i <= 3360 && b.phase === 'flying'; i++) b.advance(18 + i / 60);
    assert.deepEqual(a.results, b.results);
    for (const p of a.players) assert.equal(p.sky, null);
  }
});

test('closing dash warning takes priority over a rival ahead and clears on expiry', () => {
  const [p, front, back] = [0, 1, 2].map(flyer);
  const pack = [p, front, back];
  p.distance = 50;
  front.distance = 85;
  back.distance = 28;
  back.speed = 70;
  back.dashUntil = 1;
  assert.deepEqual(rivalCue(pack, p, 0.5), { slot: 2, gap: 22, warning: true, leading: true });
  assert.equal(rivalCue(pack, p, 1).slot, 1);
  front.finish = 2;
  assert.deepEqual(rivalCue(pack, p, 2), { slot: 2, gap: 22, warning: false, leading: true });
  p.finish = 3;
  assert.equal(rivalCue(pack, p, 3), null);
});
