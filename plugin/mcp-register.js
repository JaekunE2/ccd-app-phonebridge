'use strict';
// Register (or refresh) a `phone-control` MCP server in the agent CLIs, the same way the hub's chatgpt-dot does:
//   Claude      ~/.claude.json                      mcpServers[name] = { command, args, env }
//   Antigravity ~/.gemini/config/mcp_config.json    mcpServers[name] = { command, args, env }
//   Codex       ~/.codex/config.toml                [mcp_servers.<name>]  command/args/env
// The server command is `node <plugin>/mcp/server.js` with PHONEBRIDGE_TARGET / PHONEBRIDGE_TOKEN baked in, so the
// MCP server knows which phone to drive. Writes are atomic with a .bak backup; a parse failure never overwrites.
const fs = require('fs');
const os = require('node:os');
const path = require('node:path');

const home = os.homedir();
const safe = (s) => String(s || 'phone-control').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32) || 'phone-control';

function backupAndWriteAtomic(p, text) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (fs.existsSync(p)) { try { fs.copyFileSync(p, `${p}.bak`); } catch {} }
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, p);
}

// Replace or append a [header] section (and its body up to the next [section]) in a TOML string.
function upsertTomlSection(txt, header, block) {
  const lines = String(txt || '').split(/\r?\n/);
  const out = [];
  let skipping = false, replaced = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === header) { out.push(block); replaced = true; skipping = true; continue; }
    if (skipping && /^\[/.test(trimmed)) skipping = false;
    if (!skipping) out.push(lines[i]);
  }
  if (!replaced) { while (out.length && out[out.length - 1].trim() === '') out.pop(); if (out.length) out.push(''); out.push(block); }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

function registerOne(client, { name, command, args, env }) {
  const safeName = safe(name);
  if (client === 'claude' || client === 'agy') {
    const p = client === 'claude' ? path.join(home, '.claude.json') : path.join(home, '.gemini', 'config', 'mcp_config.json');
    let data = {};
    if (fs.existsSync(p)) {
      try { data = JSON.parse(fs.readFileSync(p, 'utf8')); }
      catch (e) { throw new Error(`${path.basename(p)} 파싱 실패(안전상 덮어쓰지 않음): ${e.message}`); }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${path.basename(p)} 형식이 올바르지 않습니다.`);
    data.mcpServers = (data.mcpServers && typeof data.mcpServers === 'object') ? data.mcpServers : {};
    data.mcpServers[safeName] = { command, args, ...(env ? { env } : {}) };
    backupAndWriteAtomic(p, JSON.stringify(data, null, 2));
    return { ok: true, client, name: safeName, path: p };
  }
  if (client === 'codex') {
    const p = path.join(home, '.codex', 'config.toml');
    const txt = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
    const header = `[mcp_servers.${safeName}]`;
    const q = (s) => `'${String(s).replace(/'/g, "")}'`;
    const envInline = env && Object.keys(env).length
      ? `env = { ${Object.entries(env).map(([k, v]) => `${k} = ${q(v)}`).join(', ')} }` : '';
    const block = [
      header,
      `command = ${q(command)}`,
      `args = [${args.map(q).join(', ')}]`,
      ...(envInline ? [envInline] : []),
      'startup_timeout_sec = 20',
      'tool_timeout_sec = 60',
    ].join('\n');
    backupAndWriteAtomic(p, upsertTomlSection(txt, header, block));
    return { ok: true, client, name: safeName, path: p };
  }
  throw new Error(`지원하지 않는 클라이언트: ${client}`);
}

// opts: { name, mcpPath, node, target, token, client }
function registerMcp(opts = {}) {
  const mcpPath = String(opts.mcpPath || '');
  if (!mcpPath || !fs.existsSync(mcpPath)) return { ok: false, error: `MCP 서버 파일을 찾을 수 없습니다: ${mcpPath}` };
  const command = opts.node || process.execPath;
  const args = [mcpPath];
  const env = {};
  if (opts.target) env.PHONEBRIDGE_TARGET = String(opts.target);
  if (opts.token) env.PHONEBRIDGE_TOKEN = String(opts.token);
  const which = opts.client && opts.client !== 'all' ? [opts.client] : ['claude', 'codex', 'agy'];
  const results = [];
  for (const c of which) {
    try { results.push(registerOne(c, { name: opts.name, command, args, env })); }
    catch (e) { results.push({ ok: false, client: c, error: e.message }); }
  }
  return { ok: results.some((r) => r.ok), name: safe(opts.name), results };
}

module.exports = { registerMcp, upsertTomlSection };
