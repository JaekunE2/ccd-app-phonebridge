'use strict';
// Talk to a PhoneBridge device: the on-phone app serves a control API at http://<ip>:<port>/api/… and gates
// everything but /api/health behind the X-Agent-Token header. Here we (a) call one endpoint and buffer the reply
// (for the CLI and MCP), and (b) pipe a request straight through (for the hub's live-screen <img> and controls).
const http = require('http');

function splitTarget(target) {
  const [host, port] = String(target || '').split(':');
  return { host: host || '127.0.0.1', port: Number(port) || 18080 };
}

// Call one endpoint on the phone and buffer the whole reply.
// subpath e.g. 'api/screen.png' or 'api/tap'. body (object) is sent as JSON on non-GET.
function callPhone(device, method, subpath, body) {
  return new Promise((resolve, reject) => {
    const { host, port } = splitTarget(device.target);
    const path = `/${String(subpath).replace(/^\/+/, '')}`;
    const payload = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (device.token) headers['X-Agent-Token'] = device.token;
    if (payload) { headers['content-type'] = 'application/json'; headers['content-length'] = payload.length; }
    const req = http.request({ host, port, method: method || 'GET', path, headers, timeout: 30000 }, (r) => {
      const chunks = [];
      r.on('data', (d) => chunks.push(d));
      r.on('end', () => resolve({ status: r.statusCode || 0, headers: r.headers, buffer: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(new Error('phone timed out')));
    req.on('error', (e) => reject(new Error(`phone unreachable (${device.target}): ${e.message}`)));
    if (payload) req.write(payload);
    req.end();
  });
}

// Pipe an inbound hub request straight to the phone (binary-safe); used for the live screen and interactive controls.
function pipeProxy(device, method, subpath, query, inStream, res) {
  const { host, port } = splitTarget(device.target);
  const path = `/${String(subpath).replace(/^\/+/, '')}${query || ''}`;
  const headers = {};
  if (device.token) headers['X-Agent-Token'] = device.token;
  if (inStream && inStream.headers) {
    for (const k of ['content-type', 'content-length']) if (inStream.headers[k]) headers[k] = inStream.headers[k];
  }
  const up = http.request({ host, port, method: method || 'GET', path, headers, timeout: 200000 }, (r) => {
    const h = { 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-robots-tag': 'noindex' };
    for (const k of ['content-type', 'content-length']) if (r.headers[k]) h[k] = r.headers[k];
    res.writeHead(r.statusCode || 502, h);
    r.pipe(res);
  });
  up.on('timeout', () => up.destroy(new Error('phone timed out')));
  up.on('error', (e) => { if (!res.headersSent) { res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ error: `phone unreachable: ${e.message}` })); } else res.destroy(); });
  if (inStream && typeof inStream.pipe === 'function') inStream.pipe(up); else up.end();
}

module.exports = { callPhone, pipeProxy, splitTarget };
