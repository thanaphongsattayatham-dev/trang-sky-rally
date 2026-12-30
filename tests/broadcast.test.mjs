import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameBudget } from '../js/play/frame-budget.js';
import { direct } from '../js/tv/arena.js';
import { Race } from '../js/tv/tv-physics.js';
import { finishReplay } from '../js/tv/photo-finish.js';
import { broadcastCamera } from '../js/tv/broadcast-camera.js';
import { routeAt } from '../js/tv/tv-route.js';

test('render clock targets 60 on 60, 90 and 120 Hz displays and handles dropped frames', () => {
  for (const hz of [60, 90, 120]) {
    const b = new FrameBudget();
    let count = 0;
    for (let i = 0; i < hz * 4; i++) if (b.due((i * 1000) / hz)) count++;
    assert.ok(Math.abs(count - 240) <= 1);
    assert.equal(b.scale, 1);
  }
  const b = new FrameBudget();
  for (let t = 0; t < 4800; t += 40) b.due(t);
  assert.ok(b.scale < 0.75);
  const scale = b.scale;
  for (let i = 0; i < 430; i++) b.due(4800 + (i * 1000) / 60);
  assert.ok(b.scale > scale);
});
test('live grid, launch and recurring drone follow real pilots without using a game camera', () => {
  const r = new Race();
  for (let i = 0; i < 10; i++) r.join({ launchId: 'launch' + i, clientId: 'p' + i, arena: true }, 0);
  let shot = direct(r);
  assert.equal(shot.kind, 'grid');
  r.advance(3);
  shot = direct(r, shot);
  assert.equal(shot.kind, 'start');
  const kinds = new Set(),
    slots = new Set();
  for (let i = 0; i < 400; i++) {
    r.time = i * 0.1;
    for (const p of r.players) p.distance = r.time * 50;
    shot = direct(r, shot);
    assert.ok(shot);
    kinds.add(shot.kind);
    if (shot.kind === 'tracking') slots.add(shot.slot);
  }
  for (const kind of ['tracking', 'pan', 'front', 'aerial', 'flyby']) assert.ok(kinds.has(kind));
  assert.ok(slots.size >= 3);
});
test('drone tracks the side of the plane on both lanes and bends', () => {
  const camera = {
    position: {
      set(x, y, z) {
        Object.assign(this, { x, y, z });
      },
    },
    lookAt() {},
    rotateZ() {},
  };
  for (const distance of [100, 350, 813, 1200, 1930])
    for (const lane of [-6, 6]) {
      const point = routeAt(distance, lane);
      const plane = { root: { position: point } };
      broadcastCamera(
        camera,
        { slot: 0, kind: 'tracking', index: 2, started: 0, until: 4 },
        [{ distance, slot: 0 }],
        [plane],
        2,
        0,
      );
      const dx = camera.position.x - point.x,
        dz = camera.position.z - point.z;
      assert.ok(Math.abs(dx * Math.cos(point.yaw) - dz * Math.sin(point.yaw)) > 10);
      assert.ok(Math.abs(dx * Math.sin(point.yaw) + dz * Math.cos(point.yaw)) < 4);
    }
});
test('slow motion uses recorded positions without mutating results or extending the summary', () => {
  const r = new Race();
  r.join({ launchId: 'launch', clientId: 'p', arena: true }, 0);
  r.advance(74);
  const result = structuredClone(r.results),
    d = r.players.map((p) => p.distance);
  const replay = finishReplay(r, 74);
  assert.ok(replay.players[replay.shot.slot].distance < 2520);
  assert.equal(finishReplay(r, 76.3), null);
  assert.deepEqual(r.results, result);
  assert.deepEqual(
    r.players.map((p) => p.distance),
    d,
  );
});
