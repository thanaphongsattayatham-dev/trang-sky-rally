import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONFIG } from '../js/config.js';
import { Transport, TRANSPORT_EVENTS } from '../js/transport.js';
import {
  Race,
  pilot,
  makeCourse,
  hazard,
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

const MAX_SEATS = CONFIG.gameplay.maxActivePlanes;
const request = (i) => ({ name: 'Pilot ' + i, launchId: 'flight-' + i, clientId: 'phone-' + i });
function grid(n = MAX_SEATS) {
  const race = new Race();
  for (let i = 1; i <= n; i++) assert.ok(race.join(request(i), 0));
  return race;
}

test('15 second lobby, solo bots, immediate full heat and automatic return', () => {
  for (const i of [1, 2, 4, MAX_SEATS]) {
    const r = grid(i),
      start = i === MAX_SEATS ? 0 : 15;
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
test('full heat launch closes lobby and full queue goes straight to countdown', () => {
  const r = grid(MAX_SEATS - 1);
  r.join(request(MAX_SEATS), 9);
  assert.equal(r.until, 12);
  for (let i = MAX_SEATS + 1; i <= MAX_SEATS * 2; i++) r.join(request(i), 10);
  r.advance(68);
  r.advance(73);
  assert.equal(r.phase, 'countdown');
  assert.equal(r.until, 76);
});

test('FIFO promotes at most maxActivePlanes per round, handoff accepts replay without duplicating prior launches', () => {
  const r = grid(MAX_SEATS * 2 + 1);
  assert.deepEqual(
    r.queue.map((p) => p.clientId),
    Array.from({ length: MAX_SEATS + 1 }, (_, k) => request(MAX_SEATS + 1 + k).clientId),
  );
  assert.equal(r.join(request(1), 1), false);
  assert.equal(r.join({ ...request(2), launchId: 'new' }, 1), false);
  assert.equal(r.join({ ...request(MAX_SEATS + 2), launchId: 'newer' }, 1), false);
  r.advance(59);
  assert.ok(r.join({ ...request(1), launchId: 'again' }, 60));
  r.advance(64);
  assert.deepEqual(
    r.players.map((p) => p.clientId),
    Array.from({ length: MAX_SEATS }, (_, k) => request(MAX_SEATS + 1 + k).clientId),
  );
  assert.equal(r.join(request(1), 65), false);
  r.advance(123);
  r.advance(128);
  assert.deepEqual(
    r.players.map((p) => p.launchId),
    ['flight-' + (MAX_SEATS * 2 + 1), 'again'],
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
  const r = grid(MAX_SEATS + 1);
  const waiter = MAX_SEATS + 1;
  const msg = { ...request(1), lane: 2, seq: 1 };
  assert.ok(r.steer('phone-1', msg));
  assert.equal(r.steer('phone-' + waiter, msg), null);
  assert.equal(r.steer('phone-' + waiter, { ...msg, ...request(waiter) }), null);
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
    [0, ...Array(MAX_SEATS - 1).fill(1)],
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

test('each sector has speed, combo and shield choices plus reachable barriers', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const rows = makeCourse(seed);
    assert.deepEqual(rows, makeCourse(seed));
    assert.equal(rows.length, 44);
    assert.equal(rows.filter((r) => r.lanes.filter(hazard).length < 2).length, 40);
    assert.equal(rows.flatMap((r) => r.lanes).filter(hazard).length, 41);
    let before = { at: 0, lanes: ['ring', 'ring', 'ring'] };
    for (const row of rows) {
      assert.equal(row.lanes.length, 3);
      assert.ok(row.at - before.at > 1 && row.at < 56);
      assert.equal(row.z, -metersAt(row.at));
      const safe = row.lanes.filter((item) => !hazard(item));
      assert.equal(new Set(safe).size, safe.length);
      before.lanes.forEach((item, lane) => {
        if (!hazard(item)) assert.ok(row.lanes.some((v, i) => !hazard(v) && Math.abs(i - lane) <= 1));
      });
      before = row;
    }
    for (let i = 0; i < 44; i += 11) {
      const section = rows.slice(i, i + 11).flatMap((r) => r.lanes);
      for (const item of ['ring', 'boost', 'shield', 'hit']) assert.ok(section.includes(item));
    }
  }
});

test('same row rewards each seat independently and collects exactly one item at the midpoint', () => {
  const row = { at: 1, lanes: ['shield', 'ring', 'boost'] };
  const ps = [0, 1, 2].map((i) => ({ ...pilot(request(i), i), lane: i, from: i }));
  ps.forEach((p) => scoreRow(p, row));
  assert.deepEqual(
    ps.map((p) => p.feedback.type),
    row.lanes,
  );
  assert.deepEqual(
    ps.map((p) => p.score),
    [50, 100, 75],
  );
  const moving = { ...pilot(request(4), 0), from: 0, lane: 1, changedAt: 0.89 };
  scoreRow(moving, row);
  assert.equal(moving.score, 100);
});
test('a shield can break one obstacle and preserve ring progress; a third ring triggers SUPER', () => {
  const p = pilot(request(1), 0);
  let time = 0;
  const take = (kind) => scoreRow(p, { at: ++time, lanes: ['hit', kind, 'rotor'] });
  take('ring');
  take('ring');
  take('shield');
  take('shield');
  take('rotor');
  assert.deepEqual([p.shield, p.saves, p.hits, p.combo, p.feedback.type], [false, 1, 0, 2, 'smash']);
  take('ring');
  assert.equal(p.feedback.type, 'super');
  assert.equal(p.turboUntil, 7.8);
  assert.equal(p.combo, 0);
  assert.equal(p.score, 850);
  take('rotor');
  assert.equal(p.slowUntil, 8.5);
  assert.equal(p.hits, 1);
  assert.equal(p.turboUntil, 0);
});
test('boost trades ring streak for immediate speed, doubles one ring and hit score cannot go negative', () => {
  const p = pilot(request(1), 0);
  let time = 0;
  const take = (kind) => scoreRow(p, { at: ++time, lanes: ['ring', kind, 'shield'] });
  take('hit');
  assert.equal(p.score, 0);
  take('ring');
  take('boost');
  assert.equal(p.combo, 0);
  assert.equal(p.charged, true);
  take('ring');
  assert.equal(p.feedback.points, 200);
  take('ring');
  assert.equal(p.feedback.points, 100);
  take('hit');
  assert.equal(p.combo, 0);
  assert.deepEqual([p.score, p.boosts, p.rings, p.hits, p.charged], [425, 1, 3, 2, false]);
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
  for (let ms = 0; ms < 59000 && normal.phase !== 'summary'; ms += 16) normal.advance(ms / 1000);
  if (normal.phase !== 'summary') normal.advance(59);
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
    { at: 1, lanes: ['ring', 'boost', 'shield'] },
    { at: 3.4, lanes: ['hit', 'ring', 'boost'] },
  ];
  r.steer('phone-2', { ...request(2), lane: 2, seq: 1 });
  r.advance(20);
  const [a, b] = r.players;
  assert.ok(a.speed > b.speed && a.distance > b.distance && b.rank === 2);
  r.advance(21);
  assert.equal(a.nextRow, 2);
  assert.equal(b.nextRow, 1);
  b.score = 9999;
  r.advance(73.45);
  assert.ok(a.finish && !b.finish);
  r.advance(74);
  assert.equal(r.results[0].clientId, a.clientId);
  assert.equal(r.results[1].rank, 2);
});

test('bots steer across skipped frames and do not enter the real queue', () => {
  const a = grid(1),
    b = grid(1);
  for (let ms = 18000; ms <= 74000 && a.phase !== 'summary'; ms += 20) a.advance(ms / 1000);
  b.advance(74);
  assert.deepEqual(a.results, b.results);
  assert.equal(a.results.filter((p) => p.bot && p.score > 0).length, 3);
  assert.equal(a.queue.length, 0);
});
test('lightning launches at twice base speed, then sustains and expires', () => {
  const r = grid(MAX_SEATS);
  r.course = [{ at: 1, lanes: ['ring', 'boost', 'shield'] }];
  const p = r.players[0];
  for (const [t, mult] of [
    [4.1, 2],
    [4.36, 1.45],
    [4.78, 1],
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
  const ps = grid(4).players;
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
  assert.equal(routeLength, 2520);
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

test('different strategies finish independently on one course and a stalled pilot falls behind', () => {
  const r = grid(MAX_SEATS);
  const policies = [
    ['boost', 'ring', 'shield'],
    ['ring', 'shield', 'boost'],
    ['shield', 'ring', 'boost'],
  ];
  for (let tick = 0; tick <= 5600; tick++) {
    r.advance(3 + tick / 100);
    if (r.phase === 'summary') break;
    for (const [i, order] of policies.entries()) {
      const p = r.players[i],
        row = r.course[p.nextRow];
      if (!row || p.seq > p.nextRow || row.at - p.progress > 0.66) continue;
      const choices = p.shield ? ['rotor', 'hit', ...order] : order;
      const lane = choices
        .map((item) => row.lanes.indexOf(item))
        .find((l) => l >= 0 && Math.abs(l - p.lane) <= 1);
      if (lane !== undefined) r.steer(p.clientId, { launchId: p.launchId, lane, seq: p.nextRow + 1 });
    }
  }
  const [fast, rings, shield, idle] = r.players;
  assert.equal(r.phase, 'summary');
  assert.ok(fast.boosts > rings.boosts && rings.rings > fast.rings && shield.saves > fast.saves);
  assert.ok(rings.score > fast.score);
  for (const p of [fast, rings, shield]) {
    assert.ok(p.finish >= 40 && p.finish < idle.finish);
    assert.equal(p.distance, 2520);
  }
});
