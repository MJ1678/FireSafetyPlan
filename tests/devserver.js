// Dev server: serves the assembled web app and routes google.script.run calls into the mocked Code.gs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { makeEnv } = require('./gasmock');

const GAS = path.join(__dirname, '..') + '/';
const fixtures = require('./fixtures');
const PLANS = fixtures.DIR + '/';
const env = makeEnv({ bound: true });
env.call('setupAll');
env.bootAdmin();   // เปลี่ยนรหัส admin ชั่วคราว → Adm1nPass9

function seed(n) {
  const files = [['plan_a.png', 'ชั้น 1', 'HYI', 270], ['plan_b.png', 'ชั้น 6', 'CTPH', 270], ['plan_c.png', 'ชั้น 1A', 'A', 0]].slice(0, n);
  files.forEach(([f], i) => fixtures.plan(f, 1989, 2813, i + 1));
  const out = [];
  files.forEach(([f, name, group, rot]) => {
    const b = fs.readFileSync(PLANS + f).toString('base64');
    out.push(env.call('api_addFloor', { name, group, rot, image: 'data:image/png;base64,' + b, width: 1400, height: 1980 }));
  });
  return out;
}
const floors = process.env.EMPTY ? [] : seed(3);
if (floors.length) {
  // some sample markers on floor 1
  const ms = [];
  const types = ['ext_abc', 'ext_co2', 'ext_foam', 'ext_ceiling', 'hose_fold', 'hose_reel', 'door_single', 'door_double'];
  let k = 0;
  for (let i = 0; i < 8; i++) ms.push({ id: 'seed' + i, floorId: floors[0].id, typeId: types[i], x: 0.30 + (i % 4) * 0.12, y: 0.30 + Math.floor(i / 4) * 0.10, size: 0, angle: 0, code: 'T-' + i, label: i === 2 ? 'หน้าลิฟต์' : '', status: i === 5 ? 'inspect' : 'installed', serial: '', expire: i === 1 ? '2026-12-10' : '', note: '' });
  env.call('api_saveMarkers', floors[0].id, ms, []);
}

// ผู้ใช้/ลิงก์สำหรับทดสอบ
env.call('api_saveUser', { username: 'viewer1', password: 'Viewer123', displayName: 'ผู้ชม', role: 'viewer', mustChange: false, floors: [] });
env.call('api_saveUser', { username: 'editor1', password: 'Editor123', displayName: 'ช่างไฟ', role: 'editor', mustChange: false, floors: [] });
let shareTok = '';
if (floors.length) {
  const list = env.call('api_saveShare', { name: 'ผู้รับเหมา', floors: [floors[0].id], cats: [], types: [], details: true, summary: true, notes: false, exportImg: true, expires: '' });
  const u = list[list.length - 1].url || ''; const mm = /[?&]s=([^&]+)/.exec(u); shareTok = mm ? decodeURIComponent(mm[1]) : '';
  console.log('SHARE_TOKEN=' + shareTok);
}

function page(q) {
  let html = fs.readFileSync(GAS + 'Index.html', 'utf8');
  html = html.replace(/<\?!=\s*include\('([^']+)'\);?\s*\?>/g, (m, n) => fs.readFileSync(GAS + n + '.html', 'utf8'));
  const tv = { shareToken: q.s || '', appUrl: 'http://localhost:8765/', appTitle: 'Fire Plan', embedded: q.embed === '1', initTheme: (['light','dark'].includes(q.theme) ? q.theme : ''), footerText: (() => { const c = env.ctx.getConfig_(); return String(c.footerText == null ? env.ctx.DEFAULT_CONFIG.footerText : c.footerText); })() };
  html = html.replace(/<\?!=([\s\S]*?)\?>/g, (m, expr) => { try { return String(new Function('shareToken', 'appUrl', 'appTitle', 'footerText', 'initTheme', 'embedded', 'return (' + expr + ')')(tv.shareToken, tv.appUrl, tv.appTitle, tv.footerText, tv.initTheme, tv.embedded)); } catch (e) { return ''; } });
  const shim = `<script>
(function(){
  function runner(){ var ok=function(){}, bad=function(){};
    var o = new Proxy({}, { get: function(_,fn){
      if(fn==='withSuccessHandler') return function(f){ ok=f; return o; };
      if(fn==='withFailureHandler') return function(f){ bad=f; return o; };
      return function(){ var args=Array.prototype.slice.call(arguments);
        fetch('/rpc/'+fn,{method:'POST',body:JSON.stringify(args)}).then(function(r){return r.json();}).then(function(j){ if(j.ok) ok(j.result); else bad({message:j.error}); }).catch(function(e){ bad({message:String(e)}); });
      }; } });
    return o; }
  window.google = { script: { get run(){ return runner(); } } };
})();
</script>`;
  return html.replace('<base target="_top">', '<base target="_top">' + shim);
}

http.createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(Object.fromEntries(new URL(req.url, 'http://x').searchParams))); }
  if (req.method === 'POST' && req.url.startsWith('/rpc/')) {
    const fn = decodeURIComponent(req.url.slice(5));
    if (fn !== 'api_login' && fn !== 'api_call' && fn !== 'api_loginBg') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error: 'No such function: ' + fn })); }
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      try { const r = env.call(fn, ...JSON.parse(body || '[]')); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r })); }
      catch (e) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: e.message })); }
    });
    return;
  }
  if (req.url === '/debug/token') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(shareTok); }
  if (req.url === '/debug/markers') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(env.call('api_getMarkers'))); }
  if (req.url === '/debug/state') { const b = env.call('api_bootstrap'); delete b.icons; delete b.markers; res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(b)); }
  if (req.url.startsWith('/files/')) { const f = path.join(PLANS, path.basename(req.url)); if (fs.existsSync(f)) { res.writeHead(200); return res.end(fs.readFileSync(f)); } }
  res.writeHead(404); res.end('nf');
}).listen(8765, () => console.log('dev server on 8765'));
