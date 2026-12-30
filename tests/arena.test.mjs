import { racePatch } from '../js/transport.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { Race, makeCourse, pilot } from '../js/tv/tv-physics.js';
import { direct, restore } from '../js/tv/arena.js';

function grid(options = {}, count = CONFIG.gameplay.maxActivePlanes) {
  const race = new Race();
  for (let i = 0; i < count; i++)
    race.join(
      {
        clientId: 'p' + i,
        launchId: 'id' + i,
        name: 'pilot' + i,
        arena: true,
        textureUrl: 'data:image/png;base64,abc',
        ...(!i ? options : {}),
      },
      0,
    );
  return race;
}
test('director keeps the grid, covers a rocket, then follows the finish', () => {
  const r = grid();
  r.advance(3.1);
  assert.equal(direct(r).kind, 'start');
  r.advance(5);
  r.players[2].rocketUntil = 3;
  const shot = direct(r);
  assert.equal(shot.slot, 2);
  assert.ok(shot.side);
  r.players[1].distance = 2440;
  r.players[1].progress = 54;
  assert.equal(direct(r, shot).slot, 1);
  r.practice = true;
  assert.equal(direct(r), null);
});
test('one controller or legacy phone restores split screen without restarting', () => {
  const r = grid({}, 4);
  r.advance(21);
  assert.ok(direct(r));
  r.steer('p0', { launchId: 'id0', controller: true, lane: 2, seq: 1 });
  assert.equal(direct(r), null);
  assert.equal(r.players[0].lane, 2);
  assert.equal(r.time, 3);
  const old = grid({ arena: false }, 4);
  old.advance(21);
  assert.equal(direct(old), null);
  // 5-10 player heats keep broadcast mode on TV even if one phone falls back.
  const large = grid({ arena: false });
  large.advance(6);
  assert.ok(direct(large));
});
test('mobile reproduces seeded lanes, sky path, timers and pilot without broadcasting paint data', () => {
  const r = grid();
  r.advance(5);
  const p = r.players[1];
  p.sky = r.course[6].launch;
  p.magnetUntil = 5.123;
  r.storms.push({ d: 70, lane: 2, sky: undefined, owner: 0, until: 6 });
  const state = r.snapshot(5),
    wire = JSON.stringify(state);
  assert.ok(!wire.includes('data:image'));
  assert.deepEqual(JSON.parse(wire), state);
  const course = makeCourse(state.round * 7919);
  assert.deepEqual(course, r.course);
  const seat = state.seats[1],
    copy = pilot(seat, 1);
  restore(copy, seat, course);
  assert.equal(copy.sky, course[6].launch);
  assert.equal(copy.magnetUntil, p.magnetUntil);
  assert.equal(copy.finish, null);
});
test('automatic item use is opt-in, waits for an opponent and cannot double-spend', () => {
  const r = grid({ autoItem: true });
  r.advance(3);
  const [p, q] = r.players;
  p.item = 'zap';
  q.item = 'magnet';
  r.advance(3.1);
  assert.equal(p.uses, 0);
  assert.equal(q.uses, 0);
  q.progress += 0.2;
  r.advance(3.2);
  assert.equal(p.uses, 1);
  assert.ok(q.shockAt);
  r.steer('p0', { launchId: 'id0', lane: 0, seq: 1, use: 1 });
  assert.equal(p.uses, 1);
  assert.equal(p.lane, 0);
});
test('RTDB partial writes preserve the full snapshot, including item expiry and queue changes', () => {
  const r = grid();
  const frame = (t) => {
    r.advance(t);
    return { sender: 'tv', ts: t * 1000, id: String(t), payload: r.snapshot(t) };
  };
  let prev = frame(3.1);
  for (const t of [3.3, 3.5, 4, 5, 7, 12, 13, 16, 18, 24, 31, 34, 40]) {
    if (t === 5) r.join({ clientId: 'waiting', launchId: 'waiting' }, t);
    const next = frame(t),
      patch = racePatch(prev, next);
    const actual = structuredClone(prev);
    for (const [path, v] of Object.entries(patch)) {
      const keys = path.split('/'),
        key = keys.pop(),
        parent = keys.reduce((obj, k) => obj[k], actual);
      if (v === null && !(key in keys.reduce((obj, k) => obj[k], next))) delete parent[key];
      else parent[key] = v;
    }
    assert.deepEqual(actual, next);
    prev = next;
  }
  assert.equal(racePatch(prev, frame(59)), null);
});
