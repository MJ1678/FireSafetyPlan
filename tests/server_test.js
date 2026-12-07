// Backend logic tests (Code.gs + Setup.gs) against the mock
const { makeEnv } = require('./gasmock');
const assert = require('assert');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); console.log('  ✓', name); pass++; } catch (e) { console.log('  ✗', name, '\n     ', e.stack.split('\n').slice(0,4).join('\n')); fail++; } }

const img = 'data:image/jpeg;base64,' + Buffer.alloc(500, 7).toString('base64');
const png = 'data:image/png;base64,' + Buffer.alloc(400, 9).toString('base64');
const png2 = 'data:image/png;base64,' + Buffer.alloc(500, 7).toString('base64');

for (const bound of [true, false]) {
  console.log(bound ? '\n== container-bound script ==' : '\n== standalone script ==');
  const env = makeEnv({ bound });
  const { call, ctx } = env;

  t('setupAll runs', () => { call('setupAll'); });
  t('setupAll is idempotent (2nd run)', () => { call('setupAll'); });
  t('all sheets exist with headers', () => {
    const ss = ctx.ss_();
    Object.keys(ctx.HEADERS).forEach(n => { const s = ss.getSheetByName(n); assert(s, 'missing ' + n); ctx.HEADERS[n].forEach((h, i) => assert.strictEqual(s.get(1, i + 1), h, n + ' header ' + i)); });
  });
  t('default sheet removed', () => assert(!ctx.ss_().getSheetByName('Sheet1')));
  t('seed: 4 cats, 11 types, config', () => {
    const b = call('api_bootstrap');
    assert.strictEqual(b.cats.length, 4); assert.strictEqual(b.types.length, 11);
    assert.strictEqual(b.cfg.appTitle, 'Fire Safety Plan Manager'); assert(b.cfg.plansFolderId);
    assert.strictEqual(b.floors.length, 0); assert.strictEqual(b.user.role, 'admin');
  });
  t('setup re-run does not duplicate seed', () => { const b = call('api_bootstrap'); assert.strictEqual(b.types.length, 11); assert.strictEqual(b.cats.length, 4); });

  let f1, f2;
  t('addFloor x2', () => {
    f1 = call('api_addFloor', { name: 'ชั้น 1', group: 'HYI', rot: 270, image: img, width: 1989, height: 2813 });
    f2 = call('api_addFloor', { name: 'ชั้น 2', group: 'HYI', rot: -90, image: img, width: 1989, height: 2813 });
    assert.strictEqual(f1.rot, 270); assert.strictEqual(f2.rot, 270); assert.strictEqual(f1.order, 1); assert.strictEqual(f2.order, 2); assert(f1.fileId);
  });
  t('plan image roundtrip', () => { const d = call('api_getPlanImage', f1.fileId); assert(d.startsWith('data:image/jpeg;base64,')); });
  t('rejects empty image', () => assert.throws(() => call('api_addFloor', { name: 'x', image: 'data:image/png;base64,', width: 1, height: 1 }), /ภาพ/));

  const mk = (i, floor, type) => ({ id: 'm' + i, floorId: floor, typeId: type, x: 0.1 + i * 0.001, y: 0.2, size: 0, angle: 0, code: 'FE-1-' + i, label: 'จุด ' + i, status: 'installed', serial: '', expire: '', note: '' });
  t('saveMarkers: add (small path)', () => {
    const r = call('api_saveMarkers', f1.id, [mk(1, f1.id, 'ext_abc'), mk(2, f1.id, 'door_single')], []);
    assert.strictEqual(r.added, 2);
    const m = call('api_getMarkers'); assert.strictEqual(m.length, 2);
    const row = ctx.sh_('Markers'); assert.strictEqual(row.get(2, 3), 'ชั้น 1'); assert.strictEqual(row.get(2, 5), ctx.getTypes_().find(x => x.id === 'ext_abc').name);
  });
  t('saveMarkers: update + delete (small path)', () => {
    const m1 = Object.assign(mk(1, f1.id, 'ext_abc'), { x: 0.5, note: 'แก้แล้ว', status: 'inspect' });
    const r = call('api_saveMarkers', f1.id, [m1], ['m2']);
    assert.strictEqual(r.changed, 1); assert.strictEqual(r.deleted, 1);
    const m = call('api_getMarkers'); assert.strictEqual(m.length, 1); assert.strictEqual(m[0].x, 0.5); assert.strictEqual(m[0].status, 'inspect'); assert.strictEqual(m[0].note, 'แก้แล้ว');
  });
  t('saveMarkers: bulk (full rewrite path) 300 add, 20 update, 15 delete', () => {
    const adds = []; for (let i = 10; i < 310; i++) adds.push(mk(i, i % 2 ? f1.id : f2.id, 'ext_co2'));
    call('api_saveMarkers', f1.id, adds, []);
    assert.strictEqual(call('api_getMarkers').length, 301);
    const ups = []; for (let i = 10; i < 30; i++) ups.push(Object.assign(mk(i, i % 2 ? f1.id : f2.id, 'ext_co2'), { note: 'u' + i }));
    const dels = []; for (let i = 100; i < 115; i++) dels.push('m' + i);
    const r = call('api_saveMarkers', f1.id, ups, dels);
    assert.strictEqual(r.changed, 20); assert.strictEqual(r.deleted, 15);
    const all = call('api_getMarkers'); assert.strictEqual(all.length, 286);
    assert.strictEqual(all.find(m => m.id === 'm15').note, 'u15'); assert(!all.find(m => m.id === 'm100'));
  });
  t('invalid type / floor rejected', () => {
    // จุดที่ชนิด/ชั้นไม่มีอยู่จริงถูกข้าม (ไม่ล้มทั้งชุด) และรายงานกลับ
    const r1 = call('api_saveMarkers', f1.id, [mk(900, f1.id, 'nope')], []);
    assert.strictEqual(r1.added, 0); assert.strictEqual(r1.skipped.length, 1); assert(/ชนิด/.test(r1.skipped[0].reason));
    const r2 = call('api_saveMarkers', f1.id, [mk(901, 'nofloor', 'ext_abc')], []);
    assert.strictEqual(r2.skipped.length, 1); assert(/ชั้น/.test(r2.skipped[0].reason));
  });
  t('values are sanitised (x clamp, status whitelist, lengths)', () => {
    call('api_saveMarkers', f1.id, [Object.assign(mk(950, f1.id, 'ext_abc'), { x: 99, y: -99, status: 'hax', note: 'z'.repeat(2000), code: '=1+1' })], []);
    const m = call('api_getMarkers').find(x => x.id === 'm950');
    assert.strictEqual(m.x, 1.5); assert.strictEqual(m.y, -0.5); assert.strictEqual(m.status, 'installed'); assert.strictEqual(m.note.length, 500); assert.strictEqual(m.code, '=1+1');
  });
  t('updateFloor: rename propagates to Markers.floorName; rot normalised', () => {
    const nf = call('api_updateFloor', f1.id, { name: 'ชั้น 1 (ใหม่)', rot: -90, fine: 3.5, iconScale: 1.5, mPerUnit: 0.0123, visible: false });
    assert.strictEqual(nf.name, 'ชั้น 1 (ใหม่)'); assert.strictEqual(nf.rot, 270); assert.strictEqual(nf.fine, 3.5); assert.strictEqual(nf.visible, false); assert.strictEqual(nf.mPerUnit, 0.0123);
    const ms = ctx.sh_('Markers'); let ok = 0;
    for (let r = 2; r <= ms.getLastRow(); r++) if (ms.get(r, 2) === f1.id) { assert.strictEqual(ms.get(r, 3), 'ชั้น 1 (ใหม่)'); ok++; }
    assert(ok > 100);
    call('api_updateFloor', f1.id, { visible: true, mPerUnit: '' });
    assert.strictEqual(call('api_bootstrap').floors.find(f => f.id === f1.id).mPerUnit, 0);
  });
  t('reorderFloors', () => { const fl = call('api_reorderFloors', [f2.id, f1.id]); assert.strictEqual(fl[0].id, f2.id); assert.strictEqual(fl[1].id, f1.id); });
  t('replacePlan + revisions + restore', () => {
    const old = call('api_bootstrap').floors.find(f => f.id === f1.id).fileId;
    const nf = call('api_replacePlan', f1.id, { image: img, width: 2000, height: 2800, note: 'Rev.B' });
    assert.notStrictEqual(nf.fileId, old); assert.strictEqual(nf.width, 2000);
    const revs = call('api_listRevisions', f1.id); assert.strictEqual(revs.length, 2); assert.strictEqual(revs[0].note, 'Rev.B');
    const rs = call('api_restoreRevision', f1.id, revs[1].id); assert.strictEqual(rs.fileId, old); assert.strictEqual(rs.width, 1989);
  });
  t('types: save/rename propagates, category change, delete in-use needs replacement', () => {
    let types = call('api_saveType', { id: 'ext_abc', category: 'ext', name: 'ABC 15 ปอนด์', iconId: 'b_ext_abc', size: 40, attrs: { 'ขนาด': '15 ปอนด์' }, active: true });
    assert.strictEqual(types.find(x => x.id === 'ext_abc').name, 'ABC 15 ปอนด์'); assert.strictEqual(types.find(x => x.id === 'ext_abc').attrs['ขนาด'], '15 ปอนด์');
    assert.strictEqual(call('api_getMarkers').find(m => m.id === 'm1').typeId, 'ext_abc');
    assert.strictEqual(ctx.sh_('Markers').get(2, 5), 'ABC 15 ปอนด์');
    types = call('api_saveType', { category: 'ext', name: 'ถังใหม่', iconId: 'b_ext_co2', size: 30 }); const nt = types.find(x => x.name === 'ถังใหม่'); assert(nt && nt.id);
    assert.throws(() => call('api_deleteType', 'ext_co2', ''), /ชนิดที่จะย้าย|มีจุดติดตั้ง/);
    types = call('api_deleteType', 'ext_co2', nt.id); assert(!types.find(x => x.id === 'ext_co2'));
    assert(call('api_getMarkers').every(m => m.typeId !== 'ext_co2'));
    assert.strictEqual(call('api_deleteType', nt.id, 'ext_abc').length, 10);
  });
  t('categories: add / delete guard', () => {
    let cats = call('api_saveCategory', { name: 'สัญญาณเตือน', prefix: 'al!', color: '#ff0000', fields: ['รุ่น', 'ยี่ห้อ'] });
    const c = cats.find(x => x.name === 'สัญญาณเตือน'); assert.strictEqual(c.prefix, 'AL'); assert.deepStrictEqual(c.fields, ['รุ่น', 'ยี่ห้อ']);
    assert.throws(() => call('api_deleteCategory', 'ext'), /ยังมีชนิด/);
    cats = call('api_deleteCategory', c.id); assert(!cats.find(x => x.id === c.id));
  });
  t('icons: add / get / delete guard', () => {
    const ic = call('api_addIcon', 'ไอคอนทดสอบ', png); assert(ic.id && ic.dataUrl.startsWith('data:image/png'));
    assert.strictEqual(call('api_bootstrap').icons.length, 1);
    call('api_saveType', { category: 'other', name: 'ใช้ไอคอน', iconId: ic.id, size: 20 });
    assert.throws(() => call('api_deleteIcon', ic.id), /ใช้ไอคอน/);
  });
  t('icons: replace image (keeps id), builtin override + restore, guards', () => {
    const ic = call('api_bootstrap').icons[0];
    const typeBefore = call('api_bootstrap').types.find(x => x.iconId === ic.id);
    const filesBefore = ctx.readTable_('Icons').find(r => r.id === ic.id).fileId;
    const r = call('api_replaceIcon', ic.id, 'ชื่อใหม่', png2);
    assert.strictEqual(r.id, ic.id); assert.strictEqual(r.name, 'ชื่อใหม่'); assert(r.dataUrl.startsWith('data:image/png'));
    const row = ctx.readTable_('Icons').find(x => x.id === ic.id); assert.notStrictEqual(row.fileId, filesBefore, 'new file stored'); assert.strictEqual(row.name, 'ชื่อใหม่');
    assert.strictEqual(ctx.readTable_('Icons').filter(x => x.id === ic.id).length, 1, 'no duplicate rows');
    assert.strictEqual(call('api_bootstrap').types.find(x => x.id === typeBefore.id).iconId, ic.id, 'types still point at the icon');
    assert.throws(() => call('api_deleteIcon', ic.id), /เปลี่ยนภาพ/);
    // builtin override
    const n0 = ctx.readTable_('Icons').length;
    const o = call('api_replaceIcon', 'b_door_single', 'ประตูใหม่', png2); assert.strictEqual(o.id, 'b_door_single');
    assert.strictEqual(ctx.readTable_('Icons').length, n0 + 1);
    call('api_replaceIcon', 'b_door_single', 'ประตูใหม่2', png2); assert.strictEqual(ctx.readTable_('Icons').length, n0 + 1, 'second replace updates the same row');
    assert(call('api_bootstrap').icons.some(x => x.id === 'b_door_single'));
    call('api_restoreIcon', 'b_door_single'); assert.strictEqual(ctx.readTable_('Icons').length, n0);
    assert(!call('api_bootstrap').icons.some(x => x.id === 'b_door_single'));
    call('api_restoreIcon', 'b_door_single');   // idempotent
    // guards
    assert.throws(() => call('api_replaceIcon', 'nope_icon', 'x', png2), /ไม่พบไอคอน/);
    assert.throws(() => call('api_replaceIcon', '../evil', 'x', png2), /ไม่ถูกต้อง/);
    assert.throws(() => call('api_replaceIcon', ic.id, 'x', 'data:image/png;base64,AAAA'), /ว่าง|ไม่ถูกต้อง/);
    assert.throws(() => call('api_restoreIcon', ic.id), /เฉพาะไอคอนที่ฝัง/);
  });
  t('summary sheet formulas', () => {
    call('api_refreshSummary'); const s = ctx.ss_().getSheetByName('Summary');
    assert(s.getLastRow() > 10);
    let found = 0; for (const v of s.cells.values()) if (typeof v === 'string' && v.indexOf('=COUNTIFS(Markers!$B:$B') === 0) found++;
    assert(found > 20, 'formulas ' + found);
  });
  t('summary sheet counts extinguishers inside Fire Hose cabinets (type contents + per-marker override)', () => {
    const fl = call('api_addFloor', { name: 'ชั้นสรุป', group: 'S', rot: 0, image: img, width: 100, height: 100 });
    const hose = call('api_bootstrap').types.find(x => x.id === 'hose_fold'), inn = (hose.contents || []).filter(c => c.typeId === 'ext_abc').reduce((a, c) => a + c.qty, 0);
    assert(inn >= 1, 'seed hose type should contain ext_abc');
    const mk = (id, typeId, extra) => Object.assign({ id, floorId: fl.id, typeId, x: .5, y: .5, size: 0, angle: 0, code: id, label: '', status: 'installed', serial: '', expire: '', note: '' }, extra || {});
    call('api_saveMarkers', fl.id, [mk('h1', 'hose_fold'), mk('h2', 'hose_fold'), mk('h3', 'hose_fold', { contents: [] }), mk('e1', 'ext_abc')], []);
    call('api_refreshSummary'); const s = ctx.ss_().getSheetByName('Summary');
    const extCol = 3 + 1 + ctx.getTypes_().filter(x => x.active).findIndex(x => x.id === 'ext_abc');
    let f = null; for (const [k, v] of s.cells.entries()) if (typeof v === 'string' && v.indexOf('=COUNTIFS(') === 0 && /\+\d+$/.test(v)) f = (f || []).concat([v]);
    assert(f && f.some(v => v.endsWith('+' + (2 * inn))), 'expected +' + (2 * inn) + ' (h3 has custom empty contents) got ' + JSON.stringify(f));
    call('api_deleteFloor', fl.id);
  });
  t('config save + whitelist', () => {
    const c = call('api_saveConfig', { projectName: 'โครงการทดสอบ', coverageRadiusM: 15, plansFolderId: 'HACK', sessionHours: 9999 });
    assert.strictEqual(c.projectName, 'โครงการทดสอบ'); assert.strictEqual(+c.coverageRadiusM, 15); assert.notStrictEqual(c.plansFolderId, 'HACK'); assert.strictEqual(+c.sessionHours, 168); call('api_saveConfig', { sessionHours: 12 });
  });
  t('footer text: default, editable, trimmed/limited, empty allowed', () => {
    assert.strictEqual(ctx.getConfig_().footerText, 'Health, Safety & Environmental');
    let c = call('api_saveConfig', { footerText: '  บริษัท ทดสอบ | HSE  ' }); assert.strictEqual(c.footerText, 'บริษัท ทดสอบ | HSE');
    c = call('api_saveConfig', { footerText: 'x'.repeat(300) }); assert.strictEqual(c.footerText.length, 80);
    c = call('api_saveConfig', { footerText: '' }); assert.strictEqual(c.footerText, '');
    assert.strictEqual(ctx.getConfig_().footerText, '');   // empty stays empty (does not fall back to default)
    c = call('api_saveConfig', { footerText: 'Health, Safety & Environmental' }); assert.strictEqual(c.footerText, 'Health, Safety & Environmental');
  });
  // ======================= AUTH / USERS =======================
  const tokenOf = (u, p) => env.login(u, p).token;
  let edTok, viTok, f1only;
  t('auth: setup created an admin with a temporary password; nothing readable in the sheet', () => {
    const sheetVals = JSON.stringify(ctx.ss_().getSheetByName('Users').getRange(1, 1, 5, ctx.HEADERS.Users.length).getValues());
    const urow = ctx.readTable_('Users')[0];
    Object.keys(urow).forEach(k => { if (k !== 'role') assert.notStrictEqual(String(urow[k]).toLowerCase(), 'admin', 'plain username in column ' + k); });
    assert(!sheetVals.includes(env.adminPw), 'plain password in sheet');
    const row = ctx.readTable_('Users')[0];
    assert(/^k[0-9a-f]{64}$/.test(row.userKey)); assert(/^p[0-9a-f]{64}$/.test(row.passHash)); assert(/^s[0-9a-f]{32}$/.test(row.salt));
    assert.strictEqual(row.hint, 'ad***n'); assert(ctx.getConfig_().sessionHours);
    assert(ctx.PropertiesService.getScriptProperties().getProperty('AUTH_SECRET').length >= 64);
  });
  t('auth: only login/dispatcher are public; handlers cannot be called directly', () => {
    ['api_saveMarkers', 'api_bootstrap', 'api_getMarkers', 'api_saveUser', 'api_listUsers', 'api_getPlanImage', 'api_saveType'].forEach(n => assert.throws(() => env.direct(n), /No such function/));
    const pub = Object.keys(ctx).filter(k => typeof ctx[k] === 'function' && !k.endsWith('_') && /^api_/.test(k)).sort();
    assert.deepStrictEqual(pub, ['api_call', 'api_login', 'api_loginBg']);
    assert.throws(() => env.direct('api_call', '', 'api_bootstrap', []), /AUTH_REQUIRED/);
    assert.throws(() => env.direct('api_call', 'garbage', 'api_bootstrap', []), /AUTH_REQUIRED/);
    assert.throws(() => env.direct('api_call', env.tok, 'nope', []), /ไม่พบคำสั่ง/);
  });
  t('auth: setup/menu functions are owner-only (anonymous web visitors blocked)', () => {
    const old = env.user.email;
    ['setupAll', 'resetAdminPassword', 'auditData', 'showWebAppUrl', 'refreshSummaryMenu'].forEach(n => { env.user.email = ''; assert.throws(() => env.direct(n), /เจ้าของสคริปต์/, n); env.user.email = 'someone@else.com'; assert.throws(() => env.direct(n), /เจ้าของสคริปต์/, n); });
    env.user.email = old;
  });
  t('auth: wrong password / unknown user give the same generic error', () => {
    assert.throws(() => env.login('admin', 'WrongPass123'), /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง/);
    assert.throws(() => env.login('nobody', 'WrongPass123'), /ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง/);
    assert.throws(() => env.login('', ''), /กรุณากรอก/);
    assert((env.store.sleeps || 0) >= 2, 'failures are delayed');
  });
  t('auth: username is case-insensitive and trimmed; login works', () => {
    const l = env.login('  ADMIN ', env.adminPw); assert.strictEqual(l.user.role, 'admin'); assert(l.token.split('.').length === 4);
  });
  t('auth: password policy', () => {
    const x = env.as(env.tok);
    assert.throws(() => x('api_changePassword', env.adminPw, 'short1'), /8/);
    assert.throws(() => x('api_changePassword', env.adminPw, 'onlyletters'), /ตัวเลข/);
    assert.throws(() => x('api_changePassword', 'wrongold123', 'Another12345'), /รหัสผ่านเดิม/);
    assert.throws(() => x('api_changePassword', env.adminPw, env.adminPw), /ซ้ำ/);
  });
  t('auth: admin creates editor/viewer/scoped users; duplicate usernames refused', () => {
    call('api_saveUser', { username: 'somchai', password: 'Editor12345', displayName: 'สมชาย', role: 'editor', mustChange: false });
    call('api_saveUser', { username: 'viewer.01', password: 'Viewer12345', displayName: 'ผู้ชม', role: 'viewer', mustChange: false });
    assert.throws(() => call('api_saveUser', { username: 'SomChai', password: 'Editor12345', role: 'viewer' }), /มีชื่อผู้ใช้นี้/);
    assert.throws(() => call('api_saveUser', { username: 'ab', password: 'Editor12345', role: 'viewer' }), /3–60/);
    const us = call('api_listUsers'); assert.strictEqual(us.length, 3);
    assert(us.every(u => !('passHash' in u) && !('salt' in u) && !('userKey' in u)), 'no secrets sent to client');
    edTok = tokenOf('somchai', 'Editor12345'); viTok = tokenOf('viewer.01', 'Viewer12345');
  });
  t('prefs: per-user theme saved server-side, validated, not leaked into config', () => {
    const ed = env.as(edTok), vi = env.as(viTok), ad = env.as(env.tok);
    assert.deepStrictEqual(ed('api_bootstrap').prefs, {});
    ed('api_setPref', 'theme', 'light');
    assert.strictEqual(ed('api_bootstrap').prefs.theme, 'light');
    assert.deepStrictEqual(vi('api_bootstrap').prefs, {}, 'other users unaffected');
    vi('api_setPref', 'theme', 'dark'); ed('api_setPref', 'theme', 'dark'); ed('api_setPref', 'theme', 'light');
    assert.strictEqual(ed('api_bootstrap').prefs.theme, 'light'); assert.strictEqual(vi('api_bootstrap').prefs.theme, 'dark');
    assert.throws(() => ed('api_setPref', 'theme', 'pink'), /ไม่ถูกต้อง/);
    assert.throws(() => ed('api_setPref', 'projectName', 'light'), /ไม่ถูกต้อง/);
    const cfgKeys = Object.keys(ad('api_bootstrap').cfg); assert(!cfgKeys.some(k => k.indexOf('pref.') === 0), 'pref rows must not appear in cfg');
    assert(!Object.keys(ctx.getConfig_()).some(k => k.indexOf('pref.') === 0));
    // saving config afterwards keeps prefs intact
    ad('api_saveConfig', { siteName: 'X' }); assert.strictEqual(ed('api_bootstrap').prefs.theme, 'light');
  });
  t('auth: new users created by admin must change password by default', () => {
    call('api_saveUser', { username: 'newbie', password: 'Newbie12345', role: 'viewer' });
    const l = env.login('newbie', 'Newbie12345'); assert.strictEqual(l.user.mustChange, true);
    assert.throws(() => env.as(l.token)('api_bootstrap'), /MUST_CHANGE_PASSWORD/);
    const r = env.as(l.token)('api_changePassword', 'Newbie12345', 'Newbie67890'); assert(r.token);
    assert.strictEqual(env.as(r.token)('api_bootstrap').user.role, 'viewer');
    assert.throws(() => env.as(l.token)('api_bootstrap'), /AUTH_REQUIRED/, 'old token revoked after password change');
    call('api_deleteUser', call('api_listUsers').find(u => u.hint.startsWith('ne')).id);
  });
  t('auth: role enforcement', () => {
    const ed = env.as(edTok), vi = env.as(viTok);
    assert.strictEqual(vi('api_bootstrap').user.role, 'viewer');
    assert.throws(() => vi('api_saveMarkers', f1.id, [mk(5000, f1.id, 'ext_abc')], []), /สิทธิ์/);
    assert.throws(() => vi('api_saveConfig', { appTitle: 'x' }), /สิทธิ์/);
    assert.throws(() => vi('api_listUsers'), /สิทธิ์/);
    assert.throws(() => ed('api_deleteFloor', f1.id), /สิทธิ์/);
    assert.throws(() => ed('api_listUsers'), /สิทธิ์/);
    assert.throws(() => ed('api_saveShare', { name: 'x' }), /สิทธิ์/);
    assert.strictEqual(ed('api_saveMarkers', f1.id, [mk(5001, f1.id, 'ext_abc')], []).ok, true);
    ed('api_saveMarkers', f1.id, [], ['m5001']);
    assert(!ed('api_bootstrap').cfg.plansFolderId, 'folder ids hidden from non-admin');
    assert(ed('api_bootstrap').cfg.appTitle);
  });
  t('auth: tampered / expired tokens rejected', () => {
    const tk = edTok.split('.');
    assert.throws(() => env.as(tk[0] + '.' + tk[1] + '.' + tk[2] + '.' + tk[3].replace(/.$/, c => c === '0' ? '1' : '0'))('api_ping'), /AUTH_REQUIRED/);
    const admin = ctx.readTable_('Users').find(u => u.role === 'admin');
    assert.throws(() => env.as(tk[0] + '.' + (Number(tk[1]) + 99999) + '.' + tk[2] + '.' + tk[3])('api_ping'), /AUTH_REQUIRED/, 'exp is signed');
    const old = ctx.makeToken_(admin, Math.floor(Date.now() / 1000) - 10);
    assert.throws(() => env.as(old)('api_ping'), /AUTH_REQUIRED/);
    const ver0 = ctx.makeToken_(Object.assign({}, admin, { ver: 99 }), Math.floor(Date.now() / 1000) + 600);
    assert.throws(() => env.as(ver0)('api_ping'), /AUTH_REQUIRED/);
  });
  t('auth: brute force lockout (known + unknown users) and admin unlock', () => {
    for (let i = 0; i < 5; i++) assert.throws(() => env.login('viewer.01', 'bad' + i + 'Pass1'), /ไม่ถูกต้อง/);
    assert.throws(() => env.login('viewer.01', 'Viewer12345'), /ผิดหลายครั้ง/);
    for (let i = 0; i < 5; i++) assert.throws(() => env.login('ghost', 'bad' + i + 'Pass1'), /ไม่ถูกต้อง/);
    assert.throws(() => env.login('ghost', 'whatever123'), /ผิดหลายครั้ง/);
    const vid = call('api_listUsers').find(u => u.hint.startsWith('vi')).id;
    assert.strictEqual(call('api_listUsers').find(u => u.id === vid).locked, true);
    call('api_saveUser', { id: vid, displayName: 'ผู้ชม', role: 'viewer', active: true, floors: [], unlock: true });
    viTok = tokenOf('viewer.01', 'Viewer12345'); assert(viTok);
  });
  t('auth: password reset by admin revokes sessions; deactivate blocks login & token', () => {
    const sid = call('api_listUsers').find(u => u.hint.startsWith('so')).id;
    call('api_saveUser', { id: sid, displayName: 'สมชาย', role: 'editor', active: true, floors: [], password: 'Reset123456' });
    assert.throws(() => env.as(edTok)('api_ping'), /AUTH_REQUIRED/);
    assert.throws(() => env.login('somchai', 'Editor12345'), /ไม่ถูกต้อง/);
    const l = env.login('somchai', 'Reset123456'); assert.strictEqual(l.user.mustChange, true);
    call('api_saveUser', { id: sid, displayName: 'สมชาย', role: 'editor', active: false, floors: [], mustChange: false });
    assert.throws(() => env.login('somchai', 'Reset123456'), /ไม่ถูกต้อง/);
    call('api_saveUser', { id: sid, displayName: 'สมชาย', role: 'editor', active: true, floors: [], password: 'Editor12345', mustChange: false });
    edTok = tokenOf('somchai', 'Editor12345');
  });
  t('auth: cannot remove/demote/delete the last admin or yourself', () => {
    const aid = call('api_listUsers').find(u => u.role === 'admin').id;
    assert.throws(() => call('api_deleteUser', aid), /ตัวเอง/);
    assert.throws(() => call('api_saveUser', { id: aid, displayName: 'x', role: 'viewer', active: true }), /อย่างน้อย 1 คน/);
    assert.throws(() => call('api_saveUser', { id: aid, displayName: 'x', role: 'admin', active: false }), /อย่างน้อย 1 คน/);
  });
  t('auth: expired account cannot log in', () => {
    const sid = call('api_listUsers').find(u => u.hint.startsWith('so')).id;
    call('api_saveUser', { id: sid, displayName: 'สมชาย', role: 'editor', active: true, expires: '2020-01-01' });
    assert.throws(() => env.login('somchai', 'Editor12345'), /ไม่ถูกต้อง/);
    assert.throws(() => env.as(edTok)('api_ping'), /AUTH_REQUIRED/);
    call('api_saveUser', { id: sid, displayName: 'สมชาย', role: 'editor', active: true, expires: '' });
    edTok = tokenOf('somchai', 'Editor12345');
  });
  t('auth: floor-scoped editor sees/edits only allowed floors', () => {
    f1only = call('api_listUsers').find(u => u.hint.startsWith('so')).id;
    call('api_saveUser', { id: f1only, displayName: 'สมชาย', role: 'editor', active: true, floors: [f1.id] });
    const ed = env.as(edTok);
    const b = ed('api_bootstrap'); assert.deepStrictEqual(b.floors.map(f => f.id), [f1.id]);
    assert(b.markers.every(m => m.floorId === f1.id));
    assert.strictEqual(ed('api_getFloorMarkers', f2.id).length, 0);
    assert.throws(() => ed('api_saveMarkers', f2.id, [mk(6000, f2.id, 'ext_abc')], []), /ไม่มีสิทธิ์/);
    assert.throws(() => ed('api_getPlanImage', ctx.getFloors_().find(f => f.id === f2.id).fileId), /ไม่มีสิทธิ์/);
    assert(ed('api_getPlanImage', ctx.getFloors_().find(f => f.id === f1.id).fileId).startsWith('data:'));
    assert.throws(() => ed('api_addFloor', { name: 'x', image: img, width: 1, height: 1 }), /จำกัด/);
    assert.throws(() => ed('api_saveType', { id: 'x', category: 'ext', name: 'x' }), /จำกัด/);
    // can't delete someone else's floor marker by id guess
    const other = ctx.readTable_('Markers').find(m => m.floorId === f2.id);
    if (other) { ed('api_saveMarkers', f1.id, [], [other.id]); assert(ctx.readTable_('Markers').some(m => m.id === other.id), 'not deleted'); }
    call('api_saveUser', { id: f1only, displayName: 'สมชาย', role: 'editor', active: true, floors: [] });
  });
  t('auth: getPlanImage only serves known plan files (no arbitrary Drive file)', () => {
    const iconFile = ctx.getCustomIcons_ ? null : null;
    assert.throws(() => call('api_getPlanImage', 'file_does_not_exist'), /ไม่พบไฟล์แปลน/);
    const exportsFile = call('api_saveExport', 'x.png', png).id;
    assert.throws(() => call('api_getPlanImage', exportsFile), /ไม่พบไฟล์แปลน/);
  });
  t('contents / frame / color fields: sanitised and round-trip', () => {
    const types = call('api_saveType', Object.assign({}, call('api_bootstrap').types.find(x => x.id === 'hose_fold'), {
      hideFrame: true, desc: 'ทดสอบ', contents: [{ name: ' ขวาน ', qty: 2 }, { name: '', qty: 3 }, { name: 'ถังดับเพลิง', qty: 99999, typeId: 'ext_abc', note: 'n' }, null]
    }));
    const ty = types.find(x => x.id === 'hose_fold');
    assert.strictEqual(ty.hideFrame, true); assert.strictEqual(ty.desc, 'ทดสอบ');
    assert.deepStrictEqual(ty.contents.map(c => [c.name, c.qty]), [['ขวาน', 2], ['ถังดับเพลิง', 9999]]);
    assert.strictEqual(types.find(x => x.id === 'hose_reel').hideFrame, false);
    const fl = call('api_addFloor', { name: 'CF', group: '', rot: 0, image: img, width: 100, height: 100 });
    const base = { floorId: fl.id, typeId: 'hose_fold', x: 0.3, y: 0.3, size: 0, angle: 0, code: 'A', label: '', status: 'installed', serial: '', expire: '', note: '' };
    call('api_saveMarkers', fl.id, [
      Object.assign({}, base, { id: 'c1' }),
      Object.assign({}, base, { id: 'c2', contents: [] }),
      Object.assign({}, base, { id: 'c3', contents: [{ name: 'ขวาน', qty: 3 }], frame: '1', color: '#FF0000' }),
      Object.assign({}, base, { id: 'c4', frame: '0', color: 'red' })], []);
    const g = id => call('api_getMarkers').find(m => m.id === id);
    assert.strictEqual(g('c1').contents, null); assert.deepStrictEqual(g('c2').contents, []);
    assert.strictEqual(g('c3').contents[0].qty, 3); assert.strictEqual(g('c3').frame, '1'); assert.strictEqual(g('c3').color, '#ff0000');
    assert.strictEqual(g('c4').frame, '0'); assert.strictEqual(g('c4').color, '');
    call('api_deleteFloor', fl.id);
  });
  t('label colour: per-marker + per-type, validated, legacy sheets upgraded', () => {
    call('api_saveType', Object.assign({}, call('api_bootstrap').types.find(x => x.id === 'hose_reel'), { labelColor: '#DC2626' }));
    call('api_saveType', Object.assign({}, call('api_bootstrap').types.find(x => x.id === 'door_single'), { labelColor: 'javascript:1' }));
    const ts = call('api_bootstrap').types;
    assert.strictEqual(ts.find(x => x.id === 'hose_reel').labelColor, '#dc2626'); assert.strictEqual(ts.find(x => x.id === 'door_single').labelColor, '');
    const fl = call('api_addFloor', { name: 'LC', group: '', rot: 0, image: img, width: 100, height: 100 });
    const base = { floorId: fl.id, typeId: 'hose_reel', x: .3, y: .3, size: 0, angle: 0, code: 'A', label: '', status: 'installed', serial: '', expire: '', note: '' };
    call('api_saveMarkers', fl.id, [Object.assign({}, base, { id: 'l1', labelColor: '#2563EB' }), Object.assign({}, base, { id: 'l2', labelColor: '<b>' }), Object.assign({}, base, { id: 'l3' })], []);
    const g = id => call('api_getMarkers').find(m => m.id === id);
    assert.strictEqual(g('l1').labelColor, '#2563eb'); assert.strictEqual(g('l2').labelColor, ''); assert.strictEqual(g('l3').labelColor, '');
    call('api_deleteFloor', fl.id);
  });
  // ======================= SHARE LINKS =======================
  let shareA, shareTok;
  t('login background: admin-only set/clear, public read returns only the configured image, dim clamped', () => {
    assert.strictEqual(env.call('api_loginBg'), null);   // nothing configured yet (also works with no token)
    const img = 'data:image/jpeg;base64,' + Buffer.from('JPEGDATA'.repeat(40)).toString('base64');
    assert.throws(() => env.as(edTok)('api_setLoginBg', img), /สิทธิ์/);
    assert.throws(() => env.as(viTok)('api_clearLoginBg'), /สิทธิ์/);
    assert.throws(() => env.as(edTok)('api_saveConfig', { loginBgDim: 10 }), /สิทธิ์/);
    assert.throws(() => call('api_setLoginBg', 'data:text/html;base64,' + Buffer.from('<b>x</b>'.repeat(30)).toString('base64')), /JPG, PNG/);
    assert.throws(() => call('api_setLoginBg', 'data:image/svg+xml;base64,' + Buffer.from('<svg/>'.repeat(40)).toString('base64')), /JPG, PNG/);
    const r = call('api_setLoginBg', img);
    assert(r.dataUrl.indexOf('data:image/jpeg;base64,') === 0); assert(r.cfg.loginBgFileId);
    const first = r.cfg.loginBgFileId;
    let pub = env.call('api_loginBg'); assert.strictEqual(pub.v, first); assert.strictEqual(pub.dim, 45); assert(pub.dataUrl.indexOf('data:image/jpeg') === 0);
    assert.deepStrictEqual(Object.keys(pub).sort(), ['dataUrl', 'dim', 'v']);
    // dim is clamped 0..80
    assert.strictEqual(call('api_saveConfig', { loginBgDim: 999 }).loginBgDim, 80);
    assert.strictEqual(call('api_saveConfig', { loginBgDim: -5 }).loginBgDim, 0);
    assert.strictEqual(call('api_saveConfig', { loginBgDim: 30 }).loginBgDim, 30);
    assert.strictEqual(env.call('api_loginBg').dim, 30);
    // replacing trashes the old file; non-admin config view hides the file id
    const r2 = call('api_setLoginBg', img.replace('image/jpeg', 'image/png'));
    assert.notStrictEqual(r2.cfg.loginBgFileId, first);
    assert(!('loginBgFileId' in env.as(edTok)('api_bootstrap').cfg), 'editor must not see internal file id');
    // clear
    const c = call('api_clearLoginBg'); assert.strictEqual(c.loginBgFileId, '');
    assert.strictEqual(env.call('api_loginBg'), null);
    call('api_saveConfig', { loginBgDim: 45 });
  });
  t('doGet passes a valid ?theme= to the page template, ignores junk', () => {
    const saved = ctx.HtmlService.createTemplateFromFile; let tpl;
    const chain = { setTitle() { return chain; }, addMetaTag() { return chain; }, setXFrameOptionsMode() { return chain; }, setFaviconUrl() { return chain; } };
    ctx.HtmlService.createTemplateFromFile = () => { tpl = {}; tpl.evaluate = () => chain; return tpl; };
    ctx.HtmlService.XFrameOptionsMode = { ALLOWALL: 1 };
    try {
      const th = (q) => { ctx.doGet({ parameter: q }); return tpl.initTheme; };
      assert.strictEqual(th({ theme: 'light' }), 'light'); assert.strictEqual(th({ theme: 'dark' }), 'dark');
      assert.strictEqual(th({ theme: 'evil"</script>' }), ''); assert.strictEqual(th({ theme: 'LIGHT' }), ''); assert.strictEqual(th({}), '');
    } finally { ctx.HtmlService.createTemplateFromFile = saved; }
  });
  t('share: create scoped link (floor + category), token verifies, url has ?s=', () => {
    const list = call('api_saveShare', { name: 'ผู้รับเหมา', floors: [f1.id], cats: ['ext'], details: false, notes: false, summary: true });
    shareA = list[0]; shareTok = shareA.token;
    assert(/^sh\.sl_[0-9a-f]{10}\.[0-9a-f]{32}$/.test(shareTok)); assert(shareA.url.includes('?s=' + shareTok));
    const sheetVals = JSON.stringify(ctx.ss_().getSheetByName('ShareLinks').getRange(1, 1, 3, ctx.HEADERS.ShareLinks.length).getValues());
    assert(!sheetVals.includes(shareTok), 'full token is not stored in the sheet');
  });
  t('share links: use the GitHub Pages base by default, configurable, validated, empty = Apps Script URL', () => {
    const urls = () => call('api_listShares').map(x => x.url);
    const list = urls(); assert(list.length >= 1);
    list.forEach(u => assert(/^https:\/\/mj1678\.github\.io\/FireSafetyPlan\/\?s=sh\./.test(u), u));
    assert(!list.some(u => u.indexOf('script.google.com') >= 0));
    let c = call('api_saveConfig', { shareBaseUrl: '  https://example.org/app/  ' }); assert.strictEqual(c.shareBaseUrl, 'https://example.org/app/');
    urls().forEach(u => assert(u.indexOf('https://example.org/app/?s=sh.') === 0, u));
    call('api_saveConfig', { shareBaseUrl: 'https://example.org/app?x=1' }); urls().forEach(u => assert(u.indexOf('https://example.org/app?x=1&s=sh.') === 0, u));
    ['http://example.org/', 'javascript:alert(1)', 'https://a b.com/', 'https://x.com/"onload=', '//evil.com', 'ftp://x.com/'].forEach(bad => assert.throws(() => call('api_saveConfig', { shareBaseUrl: bad }), /https/, bad));
    assert.strictEqual(ctx.getConfig_().shareBaseUrl, 'https://example.org/app?x=1');   // rejected values leave the setting alone
    c = call('api_saveConfig', { shareBaseUrl: '' }); assert.strictEqual(c.shareBaseUrl, '');
    urls().forEach(u => assert(u.indexOf('https://script.google.com/macros/s/TEST/exec?s=sh.') === 0, u));
    assert.throws(() => env.as(edTok)('api_saveConfig', { shareBaseUrl: 'https://evil.com/' }), /สิทธิ์/);
    call('api_saveConfig', { shareBaseUrl: 'https://mj1678.github.io/FireSafetyPlan/' });
  });
  t('share: viewer sees only the allowed floors / categories, redacted', () => {
    const sv = env.as(shareTok);
    // give markers something to redact
    call('api_saveMarkers', f1.id, [Object.assign(mk(7000, f1.id, 'ext_abc'), { note: 'SECRET', serial: 'SN1', expire: '2030-01-01', status: 'broken' }), mk(7001, f1.id, 'hose_fold'), mk(7002, f2.id, 'ext_abc')], []);
    const b = sv('api_bootstrap');
    assert.strictEqual(b.user.share, true); assert.strictEqual(b.user.role, 'viewer'); assert.strictEqual(b.webAppUrl, '');
    assert.deepStrictEqual(b.floors.map(f => f.id), [f1.id]); assert.deepStrictEqual(b.cats.map(c => c.id), ['ext']);
    assert(b.types.length && b.types.every(x => x.category === 'ext'));
    assert(b.markers.length && b.markers.every(m => m.floorId === f1.id && b.types.some(x => x.id === m.typeId)));
    const m7 = b.markers.find(m => m.id === 'm7000'); assert(m7);
    assert.strictEqual(m7.note, ''); assert.strictEqual(m7.serial, ''); assert.strictEqual(m7.expire, ''); assert.strictEqual(m7.status, 'installed');
    assert(!b.markers.some(m => m.id === 'm7001' || m.id === 'm7002'));
    assert(b.types.every(x => x.contents.length === 0 && !x.desc));
    assert(!b.cfg.plansFolderId && !b.cfg.exportsFolderId);
    assert.strictEqual(sv('api_getFloorMarkers', f2.id).length, 0);
    assert.strictEqual(sv('api_getMarkers').length, b.markers.length);
  });
  t('share: read-only — every write/admin command refused', () => {
    const sv = env.as(shareTok);
    ['api_saveMarkers', 'api_saveType', 'api_saveConfig', 'api_listUsers', 'api_saveShare', 'api_listShares', 'api_changePassword', 'api_addFloor', 'api_saveExport', 'api_refreshSummary', 'api_listRevisions'].forEach(n => assert.throws(() => sv(n, f1.id, [], []), /ใช้งานคำสั่งนี้ไม่ได้/, n));
  });
  t('share: plan images limited to allowed floors', () => {
    const sv = env.as(shareTok); const fl = ctx.getFloors_();
    assert(sv('api_getPlanImage', fl.find(f => f.id === f1.id).fileId).startsWith('data:'));
    assert.throws(() => sv('api_getPlanImage', fl.find(f => f.id === f2.id).fileId), /ไม่มีสิทธิ์/);
    assert.throws(() => sv('api_getPlanImage', 'file_xyz'), /ไม่พบไฟล์แปลน/);
  });
  t('share: details+notes enabled -> contents and notes visible; all floors when none picked', () => {
    const list = call('api_saveShare', { id: shareA.id, name: 'ผู้รับเหมา', floors: [], cats: [], details: true, notes: true, summary: false });
    const b = env.as(list[0].token)('api_bootstrap');
    assert.strictEqual(list[0].token, shareTok, 'token stable when editing');
    assert(b.floors.length >= 2); assert(b.types.length === 11);
    assert.strictEqual(b.markers.find(m => m.id === 'm7000').note, 'SECRET');
    assert(b.types.find(x => x.id === 'hose_fold').contents.length > 0);
    assert(b.user.perms.details && b.user.perms.notes);
  });
  t('share: hidden floors are not served to share viewers', () => {
    call('api_updateFloor', f2.id, { visible: false });
    const b = env.as(shareTok)('api_bootstrap'); assert(!b.floors.some(f => f.id === f2.id));
    call('api_updateFloor', f2.id, { visible: true });
  });
  t('share: type-level scope (specific types) intersects with category', () => {
    const l = call('api_saveShare', { id: shareA.id, name: 'x', floors: [], cats: ['ext'], types: ['ext_abc', 'hose_fold'], details: true });
    const b = env.as(shareTok)('api_bootstrap');
    assert.deepStrictEqual(b.types.map(x => x.id), ['ext_abc']);
  });
  t('share: expired / inactive / regenerated / tampered / deleted links are refused', () => {
    call('api_saveShare', { id: shareA.id, name: 'x', expires: '2020-01-01' });
    assert.throws(() => env.as(shareTok)('api_ping'), /SHARE_EXPIRED/);
    call('api_saveShare', { id: shareA.id, name: 'x', expires: '', active: false });
    assert.throws(() => env.as(shareTok)('api_ping'), /SHARE_INVALID/);
    call('api_saveShare', { id: shareA.id, name: 'x', active: true });
    assert.strictEqual(env.as(shareTok)('api_ping').ok, true);
    assert.throws(() => env.as(shareTok.slice(0, -1) + (shareTok.endsWith('0') ? '1' : '0'))('api_ping'), /SHARE_INVALID/);
    assert.throws(() => env.as('sh.sl_0000000000.' + '0'.repeat(32))('api_ping'), /SHARE_INVALID/);
    const r = call('api_saveShare', { id: shareA.id, name: 'x', regenerate: true })[0];
    assert.notStrictEqual(r.token, shareTok); assert.throws(() => env.as(shareTok)('api_ping'), /SHARE_INVALID/);
    assert.strictEqual(env.as(r.token)('api_ping').ok, true);
    call('api_deleteShare', shareA.id); assert.throws(() => env.as(r.token)('api_ping'), /SHARE_INVALID/);
    assert.throws(() => call('api_saveShare', { name: 'bad', expires: '31/12/2030' }), /วันหมดอายุ/);
  });
  t('share: view counter increments on bootstrap', () => {
    const l = call('api_saveShare', { name: 'count', floors: [f1.id] })[0];
    env.as(l.token)('api_bootstrap'); env.as(l.token)('api_bootstrap');
    assert.strictEqual(call('api_listShares').find(x => x.id === l.id).views, 2);
    call('api_deleteShare', l.id);
  });
  t('legacy Users sheet (email/role/name) is archived on setup and a new admin is created', () => {
    const ss = ctx.ss_(); const u = ss.getSheetByName('Users');
    // simulate pre-login version
    const keep = ctx.readTable_('Users');
    ss.deleteSheet(u); const old = ss.insertSheet('Users'); ['email', 'role', 'name'].forEach((h, i) => old.set(1, i + 1, h)); old.set(2, 1, 'a@b.com'); old.set(2, 2, 'editor');
    ctx.resetSheetCache_();
    const r = call('setupAll');
    assert(ss.getSheetByName('Users_legacy'), 'archived'); assert.strictEqual(ss.getSheetByName('Users').get(1, 2), 'userKey');
    assert(r.adminPassword && r.adminPassword.length >= 12);
    env.adminPw = r.adminPassword; env.tok = ''; env.bootAdmin();
    assert.strictEqual(call('api_listUsers').length, 1);
  });
  t('resetAdminPassword creates a new temp password, revokes sessions, forces change', () => {
    const oldTok = env.tok;
    const pw = env.direct('resetAdminPassword'); assert(pw && pw.length >= 12);
    assert.throws(() => env.as(oldTok)('api_ping'), /AUTH_REQUIRED/);
    const l = env.login('admin', pw); assert.strictEqual(l.user.mustChange, true);
    env.adminPw = pw; env.tok = ''; env.bootAdmin();
  });
  t('private functions not callable from client', () => assert.throws(() => call('ss_'), /private/));
  t('deleteFloor removes markers and revisions', () => {
    const before = call('api_getMarkers').filter(m => m.floorId === f2.id).length; assert(before > 0);
    call('api_deleteFloor', f2.id);
    assert.strictEqual(call('api_getMarkers').filter(m => m.floorId === f2.id).length, 0);
    assert.strictEqual(call('api_bootstrap').floors.length, 1);
    assert.strictEqual(call('api_listRevisions', f2.id).length, 0);
  });
  t('auditData runs', () => { call('auditData'); });
  t('log written', () => assert(ctx.sh_('Log').getLastRow() > 10));
  t('hideLabel: per-marker (inherit / show / hide) and per-type', () => {
    const fl = call('api_addFloor', { name: 'HL', group: '', rot: 0, image: img, width: 100, height: 100 });
    const base = { floorId: fl.id, typeId: 'ext_abc', x: 0.3, y: 0.3, size: 0, angle: 0, code: 'A', label: '', status: 'installed', serial: '', expire: '', note: '' };
    call('api_saveMarkers', fl.id, [Object.assign({}, base, { id: 'h1' }), Object.assign({}, base, { id: 'h2', hideLabel: '1' }), Object.assign({}, base, { id: 'h3', hideLabel: '0' }), Object.assign({}, base, { id: 'h4', hideLabel: 'zzz' })], []);
    const g = id => call('api_getMarkers').filter(m => m.id === id)[0].hideLabel;
    assert.strictEqual(g('h1'), ''); assert.strictEqual(g('h2'), '1'); assert.strictEqual(g('h3'), '0'); assert.strictEqual(g('h4'), '');
    call('api_saveMarkers', fl.id, [Object.assign({}, base, { id: 'h1', hideLabel: '1' })], []);
    assert.strictEqual(g('h1'), '1');
    // numeric 1 written by Sheets (no text format) must still read back as '1'
    const sh = ctx.sh_('Markers'); const H = ctx.HEADERS.Markers; const rows = sh.getRange(2, 1, sh.getLastRow() - 1, H.length).getValues();
    const ri = rows.findIndex(r => r[0] === 'h3'); sh.set(ri + 2, H.indexOf('hideLabel') + 1, 1);
    assert.strictEqual(g('h3'), '1');
    let types = call('api_bootstrap').types; assert(types.every(x => x.hideLabel === false));
    const t0 = types.filter(x => x.id === 'ext_abc')[0];
    types = call('api_saveType', Object.assign({}, t0, { hideLabel: true }));
    assert.strictEqual(types.filter(x => x.id === 'ext_abc')[0].hideLabel, true);
    assert.strictEqual(types.filter(x => x.id !== 'ext_abc')[0].hideLabel, false);
    types = call('api_saveType', Object.assign({}, t0, { name: t0.name + ' ' }));
    assert.strictEqual(types.filter(x => x.id === 'ext_abc')[0].hideLabel, false);
    call('api_deleteFloor', fl.id);
  });
  t('legacy sheets (no hideLabel column) are upgraded automatically, data kept', () => {
    const fl = call('api_addFloor', { name: 'OLD', group: '', rot: 0, image: img, width: 100, height: 100 });
    call('api_saveMarkers', fl.id, [{ id: 'o1', floorId: fl.id, typeId: 'ext_abc', x: 0.5, y: 0.5, size: 0, angle: 0, code: 'OLD-1', label: 'x', status: 'installed', serial: '', expire: '', note: '' }], []);
    const mh = ctx.HEADERS.Markers.indexOf('hideLabel') + 1, th = ctx.HEADERS.ItemTypes.indexOf('hideLabel') + 1;
    const wipe = () => { for (let c = mh; c <= ctx.HEADERS.Markers.length; c++) ctx.ss_().getSheetByName('Markers').set(1, c, ''); for (let c = th; c <= ctx.HEADERS.ItemTypes.length; c++) ctx.ss_().getSheetByName('ItemTypes').set(1, c, ''); };
    const ok = () => { ctx.HEADERS.Markers.forEach((h, i) => assert.strictEqual(ctx.ss_().getSheetByName('Markers').get(1, i + 1), h)); ctx.HEADERS.ItemTypes.forEach((h, i) => assert.strictEqual(ctx.ss_().getSheetByName('ItemTypes').get(1, i + 1), h)); };
    // lazy path (no setupAll): headers gone -> first access restores them
    wipe(); ctx.resetSheetCache_();
    call('api_bootstrap'); const ms = call('api_getMarkers'); assert(ms.some(m => m.id === 'o1' && m.code === 'OLD-1'));
    ok();
    // setupAll path
    wipe();
    call('setupAll');
    ok();
    assert(call('api_getMarkers').some(m => m.id === 'o1'));
    call('api_deleteFloor', fl.id);
  });
  t('header mismatch is detected (no silent overwrite)', () => {
    ctx.ss_().getSheetByName('Floors').set(1, 2, 'WRONG');
    assert.throws(() => call('setupAll'), /หัวคอลัมน์/);
    ctx.ss_().getSheetByName('Floors').set(1, 2, 'name');
  });
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
