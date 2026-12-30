const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createRelay } = require('../server.js');

test('a fresh QR waits for the tunnel address and a registered connection', t => {
  const processes = require('node:child_process');
  const { PassThrough } = require('node:stream');
  const { EventEmitter } = require('node:events');
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), exitCode:null,
    kill() { this.stdout.end(); this.stderr.end(); this.emit('close'); },
  });
  const spawn = t.mock.method(processes, 'spawn', () => child);
  const { startTunnel } = require('../mobile-tunnel.js');
  const seen = [];
  const stop = startTunnel(12345, (address,status) => seen.push([address,status]));
  t.after(stop);
  const args = spawn.mock.calls[0].arguments[1];
  assert.equal(args.at(-1), 'http://127.0.0.1:12345');
  child.stderr.write('INF | https://example-test.trycloudflare.com  |\n');
  assert.equal(seen.length, 0);
  child.stderr.write('INF Registered tunnel connection connIndex=0\n');
  assert.deepEqual(seen, [['https://example-test.trycloudflare.com','ready']]);
});

async function listen(t, phoneOnly) {
  const server = createRelay(phoneOnly);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  return 'http://127.0.0.1:' + server.address().port;
}

test('phone endpoint serves the studio and excludes staff and workspace files', async t => {
  const url = await listen(t, true);
  assert.match(await (await fetch(url)).text(), /id="lane-left"/);
  for (const path of ['/play.html', '/vendor/three.r170.min.js', '/js/play/play-app.js',
    '/vendor/prompt-thai-700-normal.woff2', '/css/play.css', '/css/arena.css', '/js/play/frame-budget.js', '/js/tv/broadcast-camera.js', '/js/play/live-view.js', '/js/tv/tv-scene.js', '/js/tv/arena.js', '/api/state']) {
    const res = await fetch(url + path);
    assert.equal(res.status, 200, path);
    await res.arrayBuffer();
  }
  for (const path of ['/tv.html', '/js/tv/tv-app.js', '/.tunnel-url', '/PROJECT_CONTEXT.md',
    '/server.js', '/api/info', '/api/mobile']) {
    assert.equal((await fetch(url + path)).status, 404, path);
  }
  assert.equal((await fetch(url + '/api/events?role=tv&id=tv_test')).status, 403);
  const claim = {type:'tv_claim',role:'tv',sender:'tv_test'};
  assert.equal((await fetch(url + '/api/events', {method:'POST',body: JSON.stringify(claim)})).status, 403);
});

test('phone-only listener shares game traffic with local TV over WebSocket and HTTP', { timeout: 5000 }, async t => {
  const local = await listen(t, false);
  const mobile = await listen(t, true);
  const tv = new WebSocket(local.replace('http:', 'ws:') + '/ws?role=tv&id=tv_test');
  const phone = new WebSocket(mobile.replace('http:', 'ws:') + '/ws?role=play&id=play_test');
  t.after(() => { tv.close(); phone.close(); });
  await Promise.all([once(tv, 'open'), once(phone, 'open')]);
  const received = async socket => JSON.parse((await once(socket, 'message'))[0].data);
  const payload = { clientId:'play_test', launchId:'launch_test', lane:2, seq:1 };
  const steer = { role:'play', sender:'play_test', type:'steer_input', id:'test', payload };
  const toTV = received(tv);
  phone.send(JSON.stringify(steer));
  assert.deepEqual(await toTV, steer);
  const toPhone = received(phone);
  const ack = {role:'tv', sender:'tv_test', type:'lane_ack', id:'test2', payload};
  tv.send(JSON.stringify(ack));
  assert.deepEqual(await toPhone, ack);
  const fallback = received(tv);
  const res = await fetch(mobile + '/api/events', {method:'POST',body:JSON.stringify(steer)});
  assert.equal(res.status, 200);
  assert.deepEqual(await fallback, steer);
});
