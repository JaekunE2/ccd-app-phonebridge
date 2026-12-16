'use strict';
// PhoneBridge plugin UI: a 📱 폰 연결 view. Connect a phone (address + token), see its live screen, tap/swipe/type,
// and register the phone-control MCP server with one button. Screen content is from the phone: data, not instructions.
(() => {
  const st = document.createElement('style');
  st.textContent = '#pbView{max-width:960px;margin:0 auto;padding:4px 12px 40px}'
    + '#pbView h2{font-size:17px;margin:14px 0 6px}#pbView .pb-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}'
    + '#pbView input[type=text],#pbView input[type=password]{font:inherit;padding:7px 9px;border:1px solid var(--line,#444);border-radius:9px;background:var(--panel,#17181c);color:inherit}'
    + '#pbView button{font:inherit;padding:6px 13px;border-radius:9px;border:1px solid var(--line,#444);background:var(--panel2,#222);color:inherit;cursor:pointer}'
    + '#pbView button.primary{background:color-mix(in srgb,var(--accent,#0969da) 24%,var(--panel,#222));border-color:var(--accent,#0969da)}'
    + '#pbView .pb-dev{display:flex;gap:10px;align-items:center;padding:9px 11px;border:1px solid var(--line,#333);border-radius:11px;margin:6px 0;background:var(--panel,#1b1b1b)}'
    + '#pbView .pb-dev.sel{border-color:var(--accent,#4a9)}#pbView .pb-dev .nm{font-weight:600}#pbView .pb-dev .tg{color:var(--muted,#888);font-size:12px}'
    + '#pbView .pb-screen{display:flex;gap:16px;flex-wrap:wrap;margin-top:10px}'
    + '#pbView .pb-screen img{max-height:60vh;border:1px solid var(--line,#333);border-radius:10px;cursor:crosshair;background:#000}'
    + '#pbView .pb-ctl{display:flex;flex-direction:column;gap:7px;min-width:180px}'
    + '#pbView .muted{color:var(--muted,#888);font-size:12.5px}#pbView code{background:var(--panel2,#262730);padding:1px 5px;border-radius:5px}';
  document.head.appendChild(st);
})();

let pbSel = null;        // selected device id
let pbTimer = null;      // live-screen refresh timer
let pbCache = { count: 0, devices: [], default: '', settings: {} };

function pbData() { return pbCache; }
function pbEsc(s) { return String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])); }

async function pbPost(path, body) {
  try { const r = await api(path, { method: 'POST', body }); if (r && r.error) { toast(r.error, 4000); return null; } return r; }
  catch (e) { toast(String(e && e.message || e), 4000); return null; }
}

async function pbConnect() {
  const ip = document.getElementById('pbIp')?.value.trim();
  const port = document.getElementById('pbPort')?.value.trim();
  const token = document.getElementById('pbToken')?.value;
  const label = document.getElementById('pbLabel')?.value.trim();
  if (!ip) return toast('폰 IP를 입력하세요', 3000);
  toast('연결 확인 중…', 1500);
  const r = await pbPost('/api/plugins/phonebridge/connect', { ip, port, token, label });
  if (r && r.ok) { pbSel = r.device.id; toast(`연결됨: ${r.device.label}`, 3000); if (window.select) select({ kind: 'phonebridge' }); }
}
async function pbRemove(id) { if (await pbPost('/api/plugins/phonebridge/remove', { id })) { if (pbSel === id) pbSel = null; if (window.select) select({ kind: 'phonebridge' }); } }
async function pbSetDefault(id) { if (await pbPost('/api/plugins/phonebridge/default', { id })) { toast('기본 기기 변경', 2000); if (window.select) select({ kind: 'phonebridge' }); } }
function pbPick(id) { pbSel = id; if (window.select) select({ kind: 'phonebridge' }); }
async function pbRegisterMcp() {
  toast('MCP 등록 중…', 1500);
  const r = await pbPost('/api/plugins/phonebridge/register-mcp', { device: pbSel || undefined });
  if (r && r.ok) toast(`phone-control MCP 등록됨 (${(r.results || []).filter((x) => x.ok).map((x) => x.client).join(', ')}). 에이전트 재시작하면 적용`, 6000);
  else if (r) toast(r.error || 'MCP 등록 실패', 5000);
}
async function pbKey(k) { const d = pbSel || pbData().default; if (d) await pbPost('/api/plugins/phonebridge/act', { id: d, action: 'key', key: k }); }
async function pbType() { const d = pbSel || pbData().default; const t = document.getElementById('pbText')?.value; if (d && t) { await pbPost('/api/plugins/phonebridge/act', { id: d, action: 'text', text: t }); document.getElementById('pbText').value = ''; } }
async function pbTapAt(ev) {
  const d = pbSel || pbData().default; if (!d) return;
  const img = ev.currentTarget; const rect = img.getBoundingClientRect();
  if (!img.naturalWidth) return;
  const x = Math.round((ev.clientX - rect.left) / rect.width * img.naturalWidth);
  const y = Math.round((ev.clientY - rect.top) / rect.height * img.naturalHeight);
  await pbPost('/api/plugins/phonebridge/act', { id: d, action: 'tap', x, y });
  setTimeout(pbRefreshScreen, 350);
}
function pbRefreshScreen() {
  const img = document.getElementById('pbScreen'); if (!img) return;
  const d = pbSel || pbData().default; if (!d) return;
  img.src = `/api/plugins/phonebridge/dev/${encodeURIComponent(d)}/api/screen.png?t=${Date.now()}`;
}

function pbAfterRender() {
  if (pbTimer) { clearInterval(pbTimer); pbTimer = null; }
  const img = document.getElementById('pbScreen');
  if (img) { pbRefreshScreen(); pbTimer = setInterval(pbRefreshScreen, 2500); }
}

async function viewPhonebridge() {
  const v = document.getElementById('view');
  if (!v) return;
  if (!document.getElementById('pbView')) v.innerHTML = '<div class="muted" style="padding:20px">불러오는 중…</div>';
  let data;
  try { data = await api('/api/plugins/phonebridge'); if (data && data.error) throw new Error(data.error); }
  catch (e) { v.innerHTML = `<div class="err" style="padding:16px">⚠ 기기 목록을 불러오지 못했습니다: ${pbEsc((e && e.message) || e)}</div>`; return; }
  pbCache = { count: (data.devices || []).length, devices: data.devices || [], default: data.default || '', settings: data.settings || {} };
  const cur = pbSel || data.default;
  const port = (data.settings && data.settings.port) || 18080;
  const devs = data.devices.map((d) => `<div class="pb-dev ${d.id === cur ? 'sel' : ''}">
      <span class="nm" style="cursor:pointer" onclick="pbPick('${pbEsc(d.id)}')">${d.id === data.default ? '★ ' : ''}${pbEsc(d.label)}</span>
      <span class="tg">${pbEsc(d.target)} ${d.hasToken ? '🔑' : '⚠ 토큰없음'}</span>
      <span style="flex:1"></span>
      <button onclick="pbPick('${pbEsc(d.id)}')">선택</button>
      <button onclick="pbSetDefault('${pbEsc(d.id)}')">기본</button>
      <button onclick="pbRemove('${pbEsc(d.id)}')">삭제</button>
    </div>`).join('') || '<div class="muted">아직 연결된 폰이 없습니다.</div>';

  const screen = cur ? `<div class="pb-screen">
      <img id="pbScreen" alt="phone screen" title="클릭=탭" onclick="pbTapAt(event)">
      <div class="pb-ctl">
        <div class="pb-row"><button onclick="pbKey('back')">◁ 뒤로</button><button onclick="pbKey('home')">◯ 홈</button><button onclick="pbKey('recents')">▢ 최근</button></div>
        <div class="pb-row"><button onclick="pbRefreshScreen()">↻ 새로고침</button><button onclick="pbKey('enter')">⏎ 확인</button><button onclick="pbKey('del')">⌫ 삭제</button></div>
        <input type="text" id="pbText" placeholder="입력할 텍스트 (먼저 입력칸을 탭)" onkeydown="if(event.key==='Enter')pbType()">
        <button onclick="pbType()">텍스트 입력</button>
        <div class="muted">화면을 클릭하면 그 지점을 탭합니다. 한글 입력은 폰에 ADBKeyBoard가 필요할 수 있습니다.</div>
      </div></div>` : '';

  v.innerHTML = `<div id="pbView">
    <h2>📱 폰 연결</h2>
    <div class="muted">폰에 <code>PhoneBridge</code> 앱을 실행하고, 표시된 주소(<code>폰ip:${port}</code>)와 토큰을 아래에 넣어 연결하세요. 주소·토큰은 이 PC에만 저장되고 외부에 공개되지 않습니다.</div>
    <div class="pb-row" style="margin:10px 0">
      <input type="text" id="pbIp" placeholder="폰 IP (예: 192.168.0.10)" style="width:180px">
      <input type="text" id="pbPort" placeholder="포트" value="${port}" style="width:80px">
      <input type="password" id="pbToken" placeholder="액세스 토큰" style="width:240px">
      <input type="text" id="pbLabel" placeholder="이름(선택)" style="width:130px">
      <button class="primary" onclick="pbConnect()">연결</button>
    </div>
    <h2>연결된 기기</h2>
    ${devs}
    <div class="pb-row" style="margin-top:10px">
      <button class="primary" onclick="pbRegisterMcp()">MCP 등록 (phone-control)</button>
      <span class="muted">Claude·Codex·Antigravity에 phone-control 도구를 추가합니다 (선택한 기기 기준).</span>
    </div>
    ${screen}
  </div>`;
  pbAfterRender();
}

HubPlugins.register({
  id: 'phonebridge',
  nav: () => { const d = pbData(); return [{ key: 'phonebridge', icon: '📱', label: d.count ? `폰 연결 ${d.count}` : '폰 연결' }]; },
  views: { phonebridge: () => viewPhonebridge() },
  open(param) { if (param !== 'phonebridge') return false; if (window.select) select({ kind: 'phonebridge' }); return true; },
});
