import test from 'node:test';
import assert from 'node:assert/strict';
import { Race, pilot, scoreRow, laneAt, makeCourse, rankPilots } from '../js/tv/tv-physics.js';
import { activate, collect, tickArcade, maskAt, GOLD_GOAL, EVENTS } from '../js/tv/arcade.js';
import { replayDistance } from '../js/tv/photo-finish.js';

const req = (i) => ({ clientId: 'p' + i, launchId: 'fly' + i, name: 'Pilot' + i });
const pair = () => {
  const race = new Race();
  race.join(req(0), 0);
  race.join(req(1), 0);
  race.advance(18);
  return race;
};
test('seeded hoop trails use parallel runs, seven boxes, every event and a clear path at every gate', () => {
  for (let seed = 0; seed < 100; seed++) {
    const rows = makeCourse(seed);
    assert.equal(rows.flatMap((r) => r.trail).filter((k) => k.prize !== -1).length, 7);
    assert.deepEqual(
      rows
        .filter((r) => r.event)
        .map((r) => r.event)
        .sort(),
      Object.keys(EVENTS).sort(),
    );
    assert.ok(rows[0].trail.every((k) => k.lower === 7));
    let prev = 0;
    for (const row of rows) {
      assert.ok(row.trail.length >= 6);
      assert.ok(row.trail.some((k) => [3, 5, 6, 7].includes(k.lower)));
      for (const k of row.trail) {
        assert.ok(prev < k.at && k.at < row.at);
        assert.ok(k.lower > 0 && k.upper > 0);
        if (k.prize >= 0) assert.equal(k.lower & (1 << k.prize), 0);
        prev = k.at;
      }
      for (const [lane, item] of row.lanes.entries())
        if (['hit', 'rotor'].includes(item)) assert.equal(row.trail.at(-1).lower & (1 << lane), 0);
      if (row.shortcut != null) assert.ok(['ring', 'boost', 'shield'].includes(row.lanes[row.shortcut]));
      prev = row.at;
    }
  }
});

test('two pilots can collect the same run, including on a stalled frame, without consuming one another’s hoops', () => {
  const r = pair();
  r.advance(19.84);
  assert.deepEqual(
    r.players.map((p) => p.miniRings),
    [8, 8],
  );
  const before = r.players.map((p) => p.score);
  r.advance(19.84);
  assert.deepEqual(
    r.players.map((p) => p.score),
    before,
  );
  assert.equal(r.players[0].combo, 0);
  r.advance(22.4);
  assert.ok(r.players.every((p) => p.item));
});

test('magnet collects adjacent mini hoops on the active deck only', () => {
  const p = pilot(req(0), 0);
  const row = { pathId: 6 };
  const ring = { lower: 7, upper: 5, prize: -1 };
  p.sky = { id: 6 };
  assert.equal(maskAt(p, row, ring), 5);
  collect(p, row, ring, 1, 1);
  assert.equal(p.miniRings, 0);
  p.item = 'magnet';
  activate({}, p, 1);
  collect(p, row, ring, 1, 2);
  assert.equal(p.miniRings, 2);
  collect(p, row, ring, 1, 5);
  assert.equal(p.miniRings, 2);
});
test('42 small rings activate three seconds of double points and protection, a real hit resets the chain', () => {
  const p = pilot(req(0), 0);
  p.chain = GOLD_GOAL - 1;
  collect(p, {}, { lower: 2, prize: -1 }, 1, 2);
  assert.deepEqual([p.golds, p.goldUntil, p.chain], [1, 5, 0]);
  const lanes = ['boost', 'hit', 'shield'];
  scoreRow(p, { lanes, at: 3 });
  assert.deepEqual([p.hits, p.score], [0, 310]);
  p.chain = 9;
  scoreRow(p, { lanes, at: 5 });
  assert.deepEqual([p.hits, p.chain], [1, 0]);
});
test('duplicate and reordered use packets cannot spend another item or reverse a newer steering action', () => {
  const r = pair(),
    p = r.players[0];
  p.item = 'rocket';
  const send = (seq, lane, use) => r.steer(p.clientId, { seq, lane, use, launchId: p.launchId });
  send(2, 0, 1);
  send(1, 1, 1);
  assert.deepEqual([p.lane, p.uses, p.item], [0, 1, null]);
  r.advance(18.2);
  assert.ok(p.distance > r.players[1].distance);
  p.item = 'barrier';
  send(3, 1, 1);
  assert.equal(p.item, 'barrier');
  send(4, 1, 2);
  assert.equal(p.uses, 2);
});
test('lightning warns the closest pilot ahead, can be countered and never disables steering', () => {
  for (const guard of [false, true]) {
    const r = pair(),
      [p, q] = r.players;
    q.distance = 5;
    p.item = 'zap';
    activate(r, p, 0);
    assert.equal(q.shockAt, 0.7);
    if (guard) {
      q.item = 'barrier';
      activate(r, q, 0.6);
    }
    tickArcade(r, 0.7, laneAt, 2520);
    assert.equal(q.slowUntil > 0, !guard);
    assert.ok(r.steer(q.clientId, { seq: 1, lane: 0, launchId: q.launchId }));
  }
});
test('a vortex affects one trailing pilot in the same lane and expires', () => {
  const r = pair(),
    [p, q] = r.players;
  p.distance = 20;
  q.distance = 16;
  p.item = 'storm';
  activate(r, p, 0);
  q.lane = 0;
  tickArcade(r, 0.1, laneAt, 2520);
  assert.equal(q.slowUntil, 0);
  q.lane = 1;
  tickArcade(r, 0.2, laneAt, 2520);
  assert.ok(q.slowUntil > 0);
  assert.equal(p.slowUntil, 0);
  assert.equal(r.storms.length, 0);
  p.item = 'storm';
  activate(r, p, 1);
  tickArcade(r, 6, laneAt, 2520);
  assert.equal(r.storms.length, 0);
});
test('photo uses exact finish and interpolated positions, local history is not broadcast', () => {
  const r = pair();
  r.advance(74);
  const p = r.players[0];
  assert.equal(replayDistance(p, p.finish), 2520);
  assert.ok(replayDistance(p, p.finish - 0.5) < 2520);
  assert.ok(replayDistance(p, p.finish - 0.5) > replayDistance(p, p.finish - 0.7));
  assert.ok(!JSON.stringify(r.snapshot(74)).includes('finishLog'));
  assert.equal(rankPilots(r.players)[0].award, 'แชมป์สนาม');
});

test('solo snapshots including bots are JSON-safe for RTDB after the finish', () => {
  const r = new Race();
  r.join(req(0), 0);
  r.advance(74);
  const state = r.snapshot(74);
  assert.equal(state.results.length, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});
