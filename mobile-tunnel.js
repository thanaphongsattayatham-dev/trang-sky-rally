// Start only on explicit --mobile or local staff action. The child receives a phone-only loopback
// port, never the address of the main TV server.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline');

function startTunnel(port, onAddress) {
  const local = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'cloudflared', 'cloudflared.exe');
  const binary = process.env.CLOUDFLARED_PATH || (fs.existsSync(local) ? local : 'cloudflared');
  let child;
  let stopping = false;
  let retry;
  function connect() {
    let address = '';
    let connected = false;
    let published = false;
    let failedToStart = false;
    child = spawn(binary, [
      'tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', 'http://127.0.0.1:' + port,
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });

    function readLine(line) {
      const match = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|$)/i);
      if (match && !match[0].includes('//api.')) address = match[0];
      if (/Registered tunnel connection/i.test(line)) connected = true;
      if (!published && connected && address) {
        published = true;
        onAddress(address, 'ready');
        console.log('4G/5G ready ' + address + '/play.html');
      }
      if (/\b(ERR|WRN)\b/.test(line)) console.warn(line);
    }
    for (const input of [child.stdout, child.stderr]) {
      createInterface({ input }).on('line', readLine);
    }
    child.on('error', err => {
      failedToStart = true;
      console.error('Cannot start cloudflared. Check CLOUDFLARED_PATH.', err.message);
    });
    child.on('close', () => {
      if (stopping) return;
      if (failedToStart) return onAddress('', 'error');
      onAddress('', 'retrying');
      console.warn('Mobile tunnel stopped. Retrying in 15 seconds.');
      retry = setTimeout(connect, 15000);
    });
  }
  function stop() {
    stopping = true;
    clearTimeout(retry);
    process.off('exit', stop);
    process.off('SIGINT', exit);
    process.off('SIGTERM', exit);
    if (child && child.exitCode === null) child.kill();
  }
  function exit() { process.exit(0); }
  process.once('exit', stop);
  process.once('SIGINT', exit);
  process.once('SIGTERM', exit);
  connect();
  return stop;
}

module.exports = { startTunnel };
