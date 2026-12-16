'use strict';
// phone-control — a self-contained MCP stdio server that drives an Android phone through the PhoneBridge on-phone app.
// The hub's PhoneBridge app registers this file as an MCP server in Claude/Codex/Antigravity with the phone's address
// and token in the environment:  PHONEBRIDGE_TARGET=<ip:port>  PHONEBRIDGE_TOKEN=<token>.
// Transport: newline-delimited JSON-RPC 2.0 over stdin/stdout (MCP stdio). No external dependencies.
const readline = require('node:readline');
const { callPhone } = require('../proxy');

const TARGET = process.env.PHONEBRIDGE_TARGET || '';
const TOKEN = process.env.PHONEBRIDGE_TOKEN || '';
const device = { target: TARGET, token: TOKEN };
const NAME = 'phone-control';
const VERSION = '1.0.0';

const TOOLS = [
  { name: 'health', description: '폰 제어 브리지가 응답하는지 확인한다.', inputSchema: { type: 'object', properties: {} } },
  { name: 'info', description: '화면 크기와 현재 앱 등 기기 정보를 가져온다.', inputSchema: { type: 'object', properties: {} } },
  { name: 'ui', description: '현재 화면의 요소 목록 [{i,text,desc,id,clickable,editable,x,y}] 을 가져온다.', inputSchema: { type: 'object', properties: {} } },
  { name: 'screenshot', description: '현재 화면을 PNG 이미지로 캡처한다.', inputSchema: { type: 'object', properties: {} } },
  { name: 'tap', description: '좌표(x,y) 또는 요소번호(i) 또는 포함 글자(text)로 한 번 탭한다.', inputSchema: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, i: { type: 'number' }, text: { type: 'string' } } } },
  { name: 'swipe', description: '방향(dir: up/down/left/right) 또는 좌표(x1,y1→x2,y2, ms)로 스와이프한다.', inputSchema: { type: 'object', properties: { dir: { type: 'string' }, x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, ms: { type: 'number' } } } },
  { name: 'longpress', description: '좌표(x,y)를 ms 동안 길게 누른다.', inputSchema: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, ms: { type: 'number' } }, required: ['x', 'y'] } },
  { name: 'text', description: '현재 입력칸에 텍스트를 입력한다(먼저 입력칸을 탭할 것).', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'key', description: '하드웨어/소프트 키를 누른다: back|home|recents|enter|del|tab.', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'apps', description: '설치된 앱 목록을 가져온다.', inputSchema: { type: 'object', properties: {} } },
  { name: 'launch', description: '패키지명(pkg)으로 앱을 실행한다.', inputSchema: { type: 'object', properties: { pkg: { type: 'string' } }, required: ['pkg'] } },
  { name: 'open', description: 'URL/딥링크를 연다.', inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
];

const GET = { health: 'api/health', info: 'api/info', ui: 'api/ui', apps: 'api/apps', screenshot: 'api/screen.png' };
const POST = { tap: 'api/tap', swipe: 'api/swipe', longpress: 'api/longpress', text: 'api/text', key: 'api/key', launch: 'api/launch', open: 'api/open' };

async function runTool(name, args) {
  if (!TARGET) throw new Error('PHONEBRIDGE_TARGET 환경변수가 없습니다 — 허브 PhoneBridge 앱의 "MCP 등록"으로 다시 등록하세요.');
  if (GET[name]) {
    const r = await callPhone(device, 'GET', GET[name]);
    if (name === 'screenshot') {
      if (r.status !== 200) throw new Error(`screenshot HTTP ${r.status}`);
      return { content: [{ type: 'image', data: r.buffer.toString('base64'), mimeType: r.headers['content-type'] || 'image/png' }] };
    }
    const txt = r.buffer.toString('utf8');
    if (r.status < 200 || r.status >= 300) throw new Error(`${name} HTTP ${r.status}: ${txt.slice(0, 300)}`);
    return { content: [{ type: 'text', text: txt }] };
  }
  if (POST[name]) {
    const r = await callPhone(device, 'POST', POST[name], args || {});
    const txt = r.buffer.toString('utf8');
    if (r.status < 200 || r.status >= 300) throw new Error(`${name} HTTP ${r.status}: ${txt.slice(0, 300)}`);
    return { content: [{ type: 'text', text: txt || `${name} ok` }] };
  }
  throw new Error(`unknown tool ${name}`);
}

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const ok = (id, result) => send({ jsonrpc: '2.0', id, result });
const err = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') return ok(id, { protocolVersion: params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: NAME, version: VERSION } });
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') return ok(id, {});
  if (method === 'tools/list') return ok(id, { tools: TOOLS });
  if (method === 'tools/call') {
    const nm = params?.name;
    try { const result = await runTool(nm, params?.arguments || {}); return ok(id, result); }
    catch (e) { return ok(id, { content: [{ type: 'text', text: `error: ${e.message}` }], isError: true }); }
  }
  if (id !== undefined) return err(id, -32601, `method not found: ${method}`);
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const s = line.trim(); if (!s) return;
  let msg; try { msg = JSON.parse(s); } catch { return; }
  Promise.resolve(handle(msg)).catch((e) => { if (msg && msg.id !== undefined) err(msg.id, -32603, String(e && e.message || e)); });
});
process.stdin.on('end', () => process.exit(0));
