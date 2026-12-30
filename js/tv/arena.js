import { CONFIG } from '../config.js';
export const metersAt = (t) => (33 + (12 * t) / CONFIG.gameplay.raceDurationSec) * t;
// Visual telemetry only. All scoring, item use and collision tests stay on TV.
const timers = [
  'dashUntil',
  'turboUntil',
  'burstUntil',
  'kickUntil',
  'goldUntil',
  'rocketUntil',
  'magnetUntil',
  'barrierUntil',
  'slowUntil',
  'shockAt',
  'ringAt',
  'shatter',
  'bolt',
];
export function pose(p) {
  const fx = {};
  timers.forEach((key, i) => {
    if (p[key] > 0) fx['t' + i] = Math.round(p[key] * 1000);
  });
  return {
    model: p.modelId,
    color: p.color || 'red',
    pattern: p.pattern || 'solid',
    sticker: p.sticker || '',
    bot: p.bot,
    speed: Math.round(p.speed * 10),
    progress: Math.round(p.progress * 1000),
    sky: p.sky?.id ?? -1,
    draft: p.draftSlot,
    fx,
    feedback: p.feedback ? { type: p.feedback.type, at: p.feedback.at } : null,
    auto: p.autoItem,
    controller: p.controller,
  };
}
export function restore(p, seat, course) {
  const a = seat.pose;
  for (const [i, key] of timers.entries())
    p[key] = a.fx?.['t' + i] / 1000 || (['shatter', 'bolt', 'ringAt'].includes(key) ? -10 : 0);
  Object.assign(p, {
    speed: a.speed / 10,
    sky: course[a.sky]?.launch ?? null,
    draftSlot: a.draft,
    feedback: a.feedback ?? null,
    finish: seat.finish ?? null,
    shield: !!seat.shield,
    combo: seat.combo,
    perfect: seat.perfect,
    rank: seat.rank,
    charged: seat.charged,
  });
}
export function direct(r, previous) {
  if (r.practice || r.phase !== 'flying' || r.time < 1.6 || r.players.some((p) => !p.bot && p.controller))
    return null;
  const flying = r.players.filter((p) => p.finish == null).sort((a, b) => b.distance - a.distance);
  const front = flying[0];
  if (!front) return null;
  const final = front.progress >= 51;
  if (
    previous?.round === r.round &&
    previous.until > r.time &&
    r.players[previous.slot]?.finish == null &&
    (!final || previous.final)
  )
    return previous;
  const rocket = flying.find((p) => p.rocketUntil > r.time);
  const chasing = flying.find(
    (p, i) => i && flying[i - 1].distance - p.distance < 25 && p.speed > flying[i - 1].speed + 3,
  );
  const target = final ? front : rocket || chasing || front;
  const side = !final && !!rocket;
  return {
    slot: target.slot,
    round: r.round,
    until: r.time + (side ? 1.45 : final ? 1 : 2.8),
    side,
    final,
    label: final ? 'ทางตรงสุดท้าย' : side ? 'จรวดพุ่งแซง' : chasing ? 'ลุ้นแซง' : 'กลุ่มผู้นำ',
  };
}
