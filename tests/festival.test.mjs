import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Race } from '../js/tv/tv-physics.js';
import { hill, routeAt, routeLength } from '../js/tv/tv-route.js';

function heat(now) {
  const race = new Race();
  race.join({ clientId: 'A', launchId: 'one', name: 'A' }, 0);
  race.advance(now);
  return race;
}
function press(race, seq = 1) {
  race.steer('A', { launchId: 'one', seq, lane: 1, start: true });
}
test('GO awards one free surge and ignores retransmission and extra taps', () => {
  const race = heat(18.2),
    baseline = heat(18.2),
    p = race.players[0];
  const fuel = p.energy;
  press(race);
  const end = p.turboUntil;
  assert.equal(race.snapshot(18.2).seats[0].perfect, true);
  assert.equal(p.energy, fuel);
  assert.equal(p.dashes, 0);
  race.advance(18.5);
  baseline.advance(18.5);
  press(race);
  press(race, 2);
  assert.equal(p.turboUntil, end);
  assert.ok(p.distance > baseline.players[0].distance);
});
test('early or late input keeps normal speed and fuel, including a retry after GO', () => {
  for (const now of [17.9, 18.66]) {
    const r = heat(now),
      baseline = heat(now);
    press(r);
    r.advance(18.7);
    press(r, 2);
    baseline.advance(18.7);
    const p = r.players[0];
    assert.equal(p.perfect, false);
    assert.equal(p.distance, baseline.players[0].distance);
    assert.equal(p.energy, baseline.players[0].energy);
    assert.equal(r.snapshot(18.7).seats[0].startWindow, false);
  }
});
test('route is level at launch and finish, with continuous bank and hills', () => {
  for (const d of [0, 90, routeLength - 90, routeLength]) assert.equal(routeAt(d, 6).y, 0);
  let max = 0;
  for (let d = 1; d < routeLength; d++) {
    max = Math.max(max, hill(d));
    assert.ok(Math.abs(routeAt(d, 6).y - routeAt(d - 1, 6).y) < 0.16);
    assert.ok(Math.abs(routeAt(d, 6).y + routeAt(d, -6).y - 2 * hill(d)) < 1e-8);
  }
  assert.ok(max > 8);
});
test('shield absorbs lightning and emits a single feedback event to controller', () => {
  const race = heat(18.1),
    p = race.players[0];
  p.item = 'barrier';
  race.steer('A', { launchId: 'one', lane: 1, seq: 1, use: 1 });
  assert.equal(race.snapshot(18.1).seats[0].fx.kind, 'barrier');
  p.shockAt = 0.2;
  race.advance(18.3);
  assert.equal(p.bolt, 0.2);
  assert.equal(p.shatter, 0.2);
  assert.equal(race.snapshot(18.3).seats[0].fx.kind, 'shield');
  assert.ok(p.slowUntil <= race.time);
});
