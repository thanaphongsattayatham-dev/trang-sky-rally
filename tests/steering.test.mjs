import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '../js/config.js';
import { Transport, TRANSPORT_EVENTS } from '../js/transport.js';
import {
  Race,
  pilot,
  makeCourse,
  scoreRow,
  laneAt,
  biomeAt,
  rankPilots,
  metersAt,
  speedAt,
  viewport,
  cameraPilots,
  formationOffset,
} from '../js/tv/tv-physics.js';

const request = (i) => ({ name: 'Pilot ' + i, launchId: 'flight-' + i, clientId: 'phone-' + i });
function grid(n = 4) {
  const race = new Race();
  for (let i = 1; i <= n; i++) assert.ok(race.join(request(i), 0));
  return race;
}

test('15 second lobby, solo bots, immediate full heat and automatic return', () => {
  for (let i = 1; i <= 4; i++) {
    const r = grid(i),
      start = i === 4 ? 0 : 15;
    if (start) {
      r.advance(14.99);
      assert.equal(r.phase, 'joining');
      assert.equal(r.players.length, i);
    }
    r.advance(start);
    assert.equal(r.phase, 'countdown');
    assert.equal(r.players.filter((p) => p.bot).length, i === 1 ? 3 : 0);
    r.advance(start + 3);
    assert.equal(r.phase, 'flying');
    r.advance(start + 59);
    assert.equal(r.phase, 'summary');
    assert.equal(r.results.length, i === 1 ? 4 : i);
    r.advance(start + 64);
    assert.equal(r.phase, 'clear');
  }
});
test('fourth launch closes lobby and full queue goes straight to countdown', () => {
  const r = grid(3);
  r.join(request(4), 9);
  assert.equal(r.until, 12);
  for (let i = 5; i <= 8; i++) r.join(request(i), 10);
  r.advance(68);
  r.advance(73);
  assert.equal(r.phase, 'countdown');
  assert.equal(r.until, 76);
});

test('FIFO promotes at most four per round, handoff accepts replay without duplicating prior launches', () => {
  const r = grid(9);
  assert.deepEqual(
    r.queue.map((p) => p.clientId),
    [5, 6, 7, 8, 9].map((i) => request(i).clientId),
  );
  assert.equal(r.join(request(1), 1), false);
  assert.equal(r.join({ ...request(2), launchId: 'new' }, 1), false);
  assert.equal(r.join({ ...request(6), launchId: 'newer' }, 1), false);
  r.advance(59);
  assert.ok(r.join({ ...request(1), launchId: 'again' }, 60));
  r.advance(64);
  assert.deepEqual(
    r.players.map((p) => p.clientId),
    [5, 6, 7, 8].map((i) => request(i).clientId),
  );
  assert.equal(r.join(request(1), 65), false);
  r.advance(123);
  r.advance(128);
  assert.deepEqual(
    r.players.map((p) => p.launchId),
    ['flight-9', 'again'],
  );
  assert.deepEqual(
    r.players.map((p) => p.slot),
    [0, 1],
  );
  assert.equal(r.queue.length, 0);
});

test('joining closes on time even with open seats, staff skip only removes the current heat', () => {
  const r = grid(1);
  r.advance(15);
  r.join(request(2), 15);
  assert.equal(r.queue.length, 1);
  r.next(15.1);
  assert.equal(r.players[0].clientId, 'phone-2');
  assert.equal(r.phase, 'joining');
  assert.equal(r.snapshot(15.1).remaining, 15);
});

test('sender, launch and sequence scope each input, waiting players cannot steer anyone else', () => {
  const r = grid(5);
  const msg = { ...request(1), lane: 2, seq: 1 };
  assert.ok(r.steer('phone-1', msg));
  assert.equal(r.steer('phone-5', msg), null);
  assert.equal(r.steer('phone-5', { ...msg, ...request(5) }), null);
  r.advance(1);
  assert.ok(r.steer('phone-1', { ...msg, lane: 1, seq: 2 }));
  r.advance(3);
  assert.equal(laneAt(r.players[0], 0), 1);
  assert.equal(r.steer('phone-2', msg), null);
  for (const bad of [
    { lane: 3 },
    { lane: -1 },
    { lane: '2' },
    { lane: 1.5 },
    { seq: 0 },
    { seq: NaN },
    { launchId: 'old' },
  ]) {
    assert.equal(r.steer('phone-1', { ...msg, ...bad }), null);
  }
  const newest = { ...msg, seq: 5, lane: 0 };
  r.steer('phone-1', newest);
  r.advance(3.11);
  const position = laneAt(r.players[0], r.time);
  assert.ok(position > 0.49 && position < 0.51);
  for (const m of [msg, newest, { ...msg, seq: 4 }]) {
    const p = r.steer('phone-1', m);
    assert.equal(p.seq, 5);
    assert.equal(p.lane, 0);
    assert.equal(p.changedAt, 0);
  }
  r.advance(3.23);
  assert.deepEqual(
    r.players.map((p) => laneAt(p, r.time)),
    [0, 1, 1, 1],
  );
  r.advance(59);
  assert.equal(r.steer('phone-1', { ...msg, seq: 6 }), null);
});

test('rapid reversal starts exactly at the current position, including through each scene change', () => {
  for (const model of CONFIG.planeModels) {
    const r = new Race();
    r.join({ ...request(1), modelId: model.id }, 0);
    let seq = 0;
    for (const t of [14, 28, 42]) {
      r.advance(18 + t - 0.1);
      r.steer('phone-1', { ...request(1), lane: 2, seq: ++seq });
      r.advance(18 + t);
      assert.equal(biomeAt(r.time), t / 14);
      const x = laneAt(r.players[0], r.time);
      assert.ok(x > 1 && x < 2);
      r.steer('phone-1', { ...request(1), lane: 1, seq: ++seq });
      assert.equal(laneAt(r.players[0], r.time), x);
      r.advance(18 + t + 0.23);
      assert.equal(laneAt(r.players[0], r.time), 1);
    }
  }
});

test('all 37 targets are reachable with one tap per row and a perfect path is worth 5050', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const rows = makeCourse(seed);
    assert.equal(rows.length, 37);
    let before = { at: 0, lane: 1 };
    for (const row of rows) {
      assert.ok(Math.abs(row.lane - before.lane) <= 1);
      assert.notEqual(row.hazard, row.lane);
      assert.ok(row.at - before.at > 1 && row.at < 56);
      assert.equal(row.z, -metersAt(row.at));
      before = row;
    }
  }
  const r = grid(4);
  let seq = 0;
  for (const row of r.course) {
    while (r.players[0].progress < row.at - 0.55) r.advance(3 + r.time + 0.02);
    seq++;
    for (const p of r.players) r.steer(p.clientId, { launchId: p.launchId, lane: row.lane, seq });
  }
  r.advance(59);
  assert.ok(
    r.results.every(
      (p) =>
        p.score === 5050 && p.rank === 1 && p.tied && p.distance === 2100 && p.finish >= 40 && p.finish < 41,
    ),
  );
});

test('miss, BOOST, x2 and obstacle penalties keep every plane in the game, even at zero', () => {
  const p = pilot(request(1), 0);
  const collect = (type, lane = 1, hazard = null) => scoreRow(p, { type, lane, hazard, at: 1 });
  collect('ring', 2, 1);
  assert.equal(p.score, 0);
  collect('boost');
  collect('ring', 0);
  assert.equal(p.charged, true);
  collect('ring');
  collect('ring');
  collect('ring', 2, 1);
  assert.deepEqual([p.score, p.boosts, p.rings, p.hits, p.charged], [400, 1, 2, 2, false]);
  const players = [0, 100, 100, 50].map((score, i) => ({ ...pilot(request(i), i), distance: score }));
  assert.deepEqual(
    rankPilots(players).map((p) => [p.rank, p.tied]),
    [
      [1, true],
      [1, true],
      [3, false],
      [4, false],
    ],
  );
});

test('a stalled frame never skips or double counts a row and snapshots omit custom textures', () => {
  const normal = grid(4);
  const stalled = grid(4);
  for (let ms = 0; ms < 59000; ms += 16) normal.advance(ms / 1000);
  normal.advance(59);
  stalled.advance(59);
  assert.equal(stalled.nextRow, normal.nextRow);
  for (const p of stalled.players)
    assert.equal(p.nextRow, stalled.course.filter((row) => row.at <= p.progress).length);
  assert.deepEqual(stalled.results, normal.results);
  stalled.players[0].textureUrl = 'data:image/jpeg;base64,NO';
  stalled.join({ ...request(7), textureUrl: 'data:image/jpeg;base64,NO' }, 59);
  assert.equal(JSON.stringify(stalled.snapshot(59)).includes('data:image'), false);
});

test('a closing or backed-up WebSocket falls back to HTTP before onclose', (t) => {
  const viaSocket = [];
  const viaHttp = [];
  const transport = new Transport({ clientId: 'phone', mode: 'local' });
  const socket = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    send: (data) => viaSocket.push(JSON.parse(data).payload.seq),
  };
  transport._wsReady = true;
  transport._ws = socket;
  globalThis.window = { location: { protocol: 'http:' } };
  t.after(() => {
    delete globalThis.window;
  });
  t.mock.method(globalThis, 'fetch', async (_, { body }) => viaHttp.push(JSON.parse(body).payload.seq));

  const send = (seq) => transport.send(TRANSPORT_EVENTS.STEER_INPUT, { launchId: 'live', lane: 2, seq });
  send(1);
  socket.bufferedAmount = 8192;
  send(2);
  socket.bufferedAmount = 0;
  send(3);
  socket.readyState = WebSocket.CLOSING;
  send(4);
  assert.deepEqual(viaSocket, [1, 3]);
  assert.deepEqual(viaHttp, [2, 4]);
});

test('split cameras tile the playable area without overlap for every grid', () => {
  for (let n = 1; n <= 4; n++) {
    const rects = Array.from({ length: n }, (_, i) => viewport(n, i));
    for (let x = 0.005; x < 1; x += 0.01)
      for (let y = 0.105; y < 1; y += 0.01)
        assert.equal(rects.filter((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h).length, 1);
  }
});
test('boost gives real separation and crossing order outranks points', () => {
  const r = grid(2);
  r.course = [
    { at: 1, type: 'boost', lane: 1, hazard: null },
    { at: 3.5, lane: 1, type: 'ring', hazard: null },
  ];
  r.steer('phone-2', { ...request(2), lane: 2, seq: 1 });
  r.advance(20);
  const [a, b] = r.players;
  assert.ok(a.speed > b.speed && a.distance > b.distance && b.rank === 2);
  r.advance(21);
  assert.equal(a.nextRow, 2);
  assert.equal(b.nextRow, 1);
  b.score = 9999;
  r.advance(73.8);
  assert.ok(a.finish && !b.finish);
  r.advance(74);
  assert.equal(r.results[0].clientId, a.clientId);
  assert.equal(r.results[1].rank, 2);
});

test('bots steer across skipped frames and do not enter the real queue', () => {
  const a = grid(1),
    b = grid(1);
  for (let ms = 18000; ms <= 74000; ms += 20) a.advance(ms / 1000);
  b.advance(74);
  assert.deepEqual(a.results, b.results);
  assert.equal(a.results.filter((p) => p.bot && p.score > 0).length, 3);
  assert.equal(a.queue.length, 0);
});
test('lightning launches at twice base speed, then sustains and expires', () => {
  const r = grid(4);
  r.course = [{ at: 1, lane: 1, type: 'boost', hazard: null }];
  const p = r.players[0];
  for (const [t, mult] of [
    [4.1, 2],
    [4.36, 1.45],
    [6.01, 1],
  ]) {
    r.advance(t);
    assert.ok(Math.abs(p.speed / speedAt(p.progress) - mult) < 1e-7);
  }
});

test('cameras follow human pilots only, except in the unattended demo', () => {
  const r = grid(1);
  r.advance(15);
  assert.equal(r.players.length, 4);
  assert.deepEqual(cameraPilots(r.players), [r.players[0]]);
  assert.equal(r.snapshot(15).screenCount, 1);
  assert.deepEqual(
    r.players.map((p) => p.lane),
    [1, 0, 2, 1],
  );
  assert.equal(cameraPilots(r.players.map((p) => ({ ...p, bot: true }))).length, 4);
  for (let n = 2; n <= 4; n++) assert.equal(cameraPilots(grid(n).players).length, n);
});
test('formation stays in lane, independent of camera and iteration order', () => {
  const ps = grid().players;
  const offsets = ps.map((p) => formationOffset(ps, p, 0));
  assert.equal(new Set(offsets).size, 4);
  for (const [i, p] of ps.entries()) {
    assert.ok(Math.abs(offsets[i]) < 2.4);
    assert.equal(formationOffset([...ps].reverse(), p, 0), offsets[i]);
  }
  ps[0].distance = 12;
  ps[1].lane = 0;
  assert.equal(formationOffset(ps, ps[0], 0), 0);
  assert.equal(formationOffset(ps, ps[1], 0), 0);
});

import { routeAt, routeLength, bankAt } from '../js/tv/tv-route.js';
test('both turns keep true distance and lane spacing from grid to finish', () => {
  assert.equal(routeLength, 2100);
  let left = false,
    right = false;
  for (let d = 0; d < routeLength; d++) {
    const a = routeAt(d),
      b = routeAt(d + 1),
      edge = routeAt(d, 6.5);
    assert.ok(Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - 1) < 1e-8);
    assert.ok(Math.abs(Math.hypot(edge.x - a.x, edge.z - a.z) - 6.5) < 1e-8);
    assert.ok(Math.abs(a.yaw - b.yaw) < 0.02);
    left ||= bankAt(d) < -0.06;
    right ||= bankAt(d) > 0.06;
  }
  assert.ok(left && right);
});
