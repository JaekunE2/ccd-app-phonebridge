'use strict';
// PhoneBridge plugin: connect an Android phone running the PhoneBridge on-phone app and drive it from the hub.
//
// The phone app (com.ccd.phonebridge) serves a control API at http://<ip>:<port>/api/… (screen.png, info, ui, tap,
// swipe, longpress, text, key, apps, launch, open), gated by the X-Agent-Token header (only /api/health is open).
// Here we store connected phones (address + token, on this PC only), reverse-proxy to them for the live-screen view,
// and register a `phone-control` MCP server so any agent can drive the phone. Nothing is exposed to the internet.
//
//   Install settings: PHONEBRIDGE_PORT (connect-form default), PHONEBRIDGE_MCP_NAME, PHONEBRIDGE_MCP_CLIENTS.
//   Devices: data/plugins/phonebridge/devices.json { devices:[{id,label,target,token}], default }.
const fs = require('fs');
const path = require('path');
const { callPhone, pipeProxy } = require('./proxy');
const { registerMcp } = require('./mcp-register');

const R = '/api/plugins/phonebridge';
const MAX_BODY = 512 * 1024;
const clean = (s, n = 200) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
const slug = (s) => clean(s, 40).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();

function createStore(dir) {
  const FILE = path.join(dir, 'devices.json');
  fs.mkdirSync(dir, { recursive: true });
  const load = () => { try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return { devices: Array.isArray(j.devices) ? j.devices : [], default: j.default || '' }; } catch { return { devices: [], default: '' }; } };
  let db = load();
  const save = () => { const tmp = `${FILE}.tmp`; fs.writeFileSync(tmp, JSON.stringify(db, null, 1)); fs.renameSync(tmp, FILE); };
  return {
    all: () => load().devices,
    get(id) { return load().devices.find((d) => d.id === id) || null; },
    resolve(id) { db = load(); return db.devices.find((d) => d.id === (id || db.default)) || db.devices.find((d) => d.id === db.default) || db.devices[0] || null; },
    defaultId: () => load().default,
    add({ ip, port, token, label, id }) {
      db = load();
      const target = `${clean(ip, 60)}:${Number(port) || 18080}`;
      let did = slug(id || label || clean(ip, 40)) || `phone${db.devices.length + 1}`;
      const base = did; let n = 2;
      while (db.devices.some((d) => d.id === did && d.target !== target)) did = `${base}-${n++}`;
      const dev = { id: did, label: clean(label) || did, target, token: clean(token, 400), addedAt: new Date().toISOString() };
      const i = db.devices.findIndex((d) => d.id === did);
      if (i >= 0) db.devices[i] = dev; else db.devices.push(dev);
      if (!db.default) db.default = did;
      save(); return dev;
    },
    remove(id) { db = load(); db.devices = db.devices.filter((d) => d.id !== id); if (db.default === id) db.default = db.devices[0]?.id || ''; save(); return true; },
    setDefault(id) { db = load(); if (db.devices.some((d) => d.id === id)) { db.default = id; save(); } return db.default; },
  };
}

const redact = (d) => d && ({ id: d.id, label: d.label, target: d.target, hasToken: !!d.token, addedAt: d.addedAt });

module.exports = function phonebridgePlugin(api) {
  const store = createStore(api.dataDir);
  const settings = api.settings || {};
  const mcpPath = path.join(__dirname, 'mcp', 'server.js');
  const cfg = () => ({
    port: Number(settings.PHONEBRIDGE_PORT) || 18080,
    mcpName: clean(settings.PHONEBRIDGE_MCP_NAME, 40) || 'phone-control',
    mcpClients: clean(settings.PHONEBRIDGE_MCP_CLIENTS, 16) || 'all',
  });

  async function doRegister({ device, name, client } = {}) {
    const dev = store.resolve(device);
    if (!dev) return { ok: false, error: '먼저 폰을 연결하세요 (연결된 기기가 없습니다).' };
    const c = cfg();
    const out = registerMcp({ name: name || c.mcpName, client: client || c.mcpClients, mcpPath, node: process.execPath, target: dev.target, token: dev.token });
    try { api.hub?.publishEvent?.('phonebridge', { mcp: out.name }); } catch {}
    return { ...out, device: dev.id, mcpPath };
  }

  return {
    enabled: true,
    overview: () => { const d = store.all(); return { phonebridge: { count: d.length, default: store.defaultId(), devices: d.map(redact) } }; },

    // one-click actions that app.json exposes as `cmd` run through the CLI, but expose them here too for the UI
    async handleApi(p, url, req, res, body, send) {
      if (!p.startsWith(R)) return false;
      const fail = (e) => { send(res, e.code && e.code < 600 ? e.code : 500, { error: e.message }); return true; };

      // raw reverse proxy for the live screen / interactive controls: /api/plugins/phonebridge/dev/<id>/<sub...>
      const dev = p.match(/^\/api\/plugins\/phonebridge\/dev\/([^/]+)\/(.+)$/);
      if (dev) {
        const device = store.get(decodeURIComponent(dev[1]));
        if (!device) { send(res, 404, { error: 'no such device' }); return true; }
        const query = url && url.includes('?') ? url.slice(url.indexOf('?')) : '';
        pipeProxy(device, req.method, dev[2], query, req, res);
        return true;
      }

      try {
        if (p === R && req.method === 'GET') { const c = cfg(); send(res, 200, { devices: store.all().map(redact), default: store.defaultId(), settings: c, mcpPath }); return true; }
        if (req.method !== 'POST') { send(res, 405, { error: 'use POST' }); return true; }
        // The hub passes the body as a lazy body(req) reader function; treat a plain object too (tests).
        const b = (typeof body === 'function' ? await body(req) : body) || {};

        if (p === `${R}/connect`) {
          const ip = clean(b.ip, 60); if (!ip) return fail(Object.assign(new Error('ip required'), { code: 400 }));
          const port = Number(b.port) || cfg().port;
          let health;
          try { health = await callPhone({ target: `${ip}:${port}`, token: clean(b.token, 400) }, 'GET', 'api/health'); }
          catch (e) { return fail(Object.assign(new Error(`연결 실패: ${e.message}`), { code: 502 })); }
          if (health.status !== 200) return fail(Object.assign(new Error(`연결 실패: /api/health → HTTP ${health.status} (주소·토큰을 확인하세요)`), { code: 502 }));
          const device = store.add({ ip, port, token: b.token, label: b.label, id: b.id });
          try { api.hub?.publishEvent?.('phonebridge', { connected: device.id }); } catch {}
          send(res, 200, { ok: true, device: redact(device) }); return true;
        }
        if (p === `${R}/remove`) { store.remove(clean(b.id, 40)); try { api.hub?.publishEvent?.('phonebridge', { removed: 1 }); } catch {} send(res, 200, { ok: true, devices: store.all().map(redact), default: store.defaultId() }); return true; }
        if (p === `${R}/default`) { const d = store.setDefault(clean(b.id, 40)); send(res, 200, { ok: true, default: d }); return true; }
        if (p === `${R}/register-mcp`) { send(res, 200, await doRegister({ device: b.device, name: b.name, client: b.client })); return true; }

        // JSON-wrapped single call (for the CLI): { id, action, ...params }
        if (p === `${R}/act`) {
          const device = store.resolve(clean(b.id, 40));
          if (!device) return fail(Object.assign(new Error('먼저 폰을 연결하세요.'), { code: 400 }));
          const a = clean(b.action, 24);
          const GET = { screenshot: 'api/screen.png', info: 'api/info', ui: 'api/ui', apps: 'api/apps', health: 'api/health' };
          const POST = {
            tap: ['api/tap', ['x', 'y', 'i', 'text']], swipe: ['api/swipe', ['x1', 'y1', 'x2', 'y2', 'ms', 'dir']],
            longpress: ['api/longpress', ['x', 'y', 'ms']], text: ['api/text', ['text']], key: ['api/key', ['key']],
            launch: ['api/launch', ['pkg']], open: ['api/open', ['url']],
          };
          try {
            if (GET[a]) {
              const r = await callPhone(device, 'GET', GET[a]);
              if (a === 'screenshot') { send(res, 200, { ok: true, contentType: r.headers['content-type'] || 'image/png', png: r.buffer.toString('base64') }); return true; }
              let j; try { j = JSON.parse(r.buffer.toString('utf8')); } catch { j = { raw: r.buffer.toString('utf8') }; }
              send(res, r.status || 200, j); return true;
            }
            if (POST[a]) {
              const [sub, keys] = POST[a];
              const payload = {}; for (const k of keys) if (b[k] !== undefined) payload[k] = b[k];
              const r = await callPhone(device, 'POST', sub, payload);
              let j; try { j = JSON.parse(r.buffer.toString('utf8')); } catch { j = { ok: r.status >= 200 && r.status < 300, status: r.status }; }
              send(res, r.status || 200, j); return true;
            }
            return fail(Object.assign(new Error(`unknown action ${a}`), { code: 400 }));
          } catch (e) { return fail(Object.assign(new Error(e.message), { code: 502 })); }
        }
      } catch (e) { return fail(e); }
      send(res, 404, { error: `no route ${p}` }); return true;
    },

    // let the CLI reach registration without going through the phone (used by `ccd phonebridge register-mcp`)
    _register: doRegister,
    _store: store,
  };
};

module.exports.createStore = createStore;
