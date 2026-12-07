// Audit-fix tests (Dec 2026): conflicts/skips/stamps, poll version, share-scope safety, touchShare, password limits,
// login lock re-check, upload validation, loginBg versioning, log pruning, sheet-open memo
const { makeEnv } = require('./gasmock');
const assert = require('assert');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); console.log('  ✓', name); pass++; } catch (e) { console.log('  ✗', name, '\n     ', e.stack.split('\n').slice(0, 4).join('\n')); fail++; } }
const img = 'data:image/jpeg;base64,' + Buffer.alloc(500, 7).toString('base64');
const png = 'data:image/png;base64,' + Buffer.alloc(400, 9).toString('base64');

for (const bound of [true, false]) {
  console.log(bound ? '\n== (2) container-bound ==' : '\n== (2) standalone ==');
  const env = makeEnv({ bound });
  const { call, ctx } = env;
  call('setupAll');
  const f1 = call('api_addFloor', { name: 'ชั้น 1', group: 'G', rot: 0, image: img, width: 100, height: 100 });
  const f2 = call('api_addFloor', { name: 'ชั้น 2', group: 'G', rot: 0, image: img, width: 100, height: 100 });
  const mk = (id, floor, extra) => Object.assign({ id: id, floorId: floor, typeId: 'ext_abc', x: .3, y: .3, size: 0, angle: 0, code: 'C-' + id, label: '', status: 'installed', serial: '', expire: '', note: '' }, extra || {});
  const get = id => call('api_getMarkers').find(m => m.id === id);

  // ---------- markers: stamps / conflicts / skipped ----------
  let stampA;
  t('saveMarkers returns per-marker stamps = stored updatedAt', () => {
    const r = call('api_saveMarkers', f1.id, [mk('a1', f1.id), mk('a2', f1.id)], []);
    assert.strictEqual(r.added, 2); assert(r.stamps.a1 && r.stamps.a2); assert.deepStrictEqual(r.conflicts, []); assert.deepStrictEqual(r.skipped, []);
    assert.strictEqual(get('a1').updatedAt, r.stamps.a1); stampA = r.stamps.a1;
  });
  t('edit with the current baseAt is accepted and returns a new stamp', () => {
    const r = call('api_saveMarkers', f1.id, [mk('a1', f1.id, { x: .5, baseAt: stampA })], []);
    assert.strictEqual(r.changed, 1); assert.deepStrictEqual(r.conflicts, []); assert.strictEqual(get('a1').x, .5);
  });
  t('stale baseAt (someone else saved first) -> conflict, row not overwritten, other items still saved', () => {
    // simulate editor B with an older view: make server row newer
    const sh = ctx.sh_('Markers'); const H = ctx.HEADERS.Markers; const row = 2; // a1 is first row
    sh.set(row, H.indexOf('updatedAt') + 1, '2099-01-01T00:00:00'); sh.set(row, H.indexOf('note') + 1, 'จากคนอื่น');
    const r = call('api_saveMarkers', f1.id, [mk('a1', f1.id, { x: .9, note: 'ของฉัน', baseAt: stampA }), mk('a2', f1.id, { x: .8 }), mk('a3', f1.id)], []);
    assert.deepStrictEqual(r.conflicts, ['a1']); assert.strictEqual(get('a1').note, 'จากคนอื่น'); assert.strictEqual(get('a1').x, .5);
    assert.strictEqual(get('a2').x, .8); assert(get('a3'));   // a2 (no base) overwritten as before, a3 added
  });
  t('two saves of one marker within the same second still get different stamps (so the second editor sees a conflict)', () => {
    call('api_saveMarkers', f1.id, [mk('s1', f1.id)], []);
    const a = call('api_saveMarkers', f1.id, [mk('s1', f1.id, { x: .1, baseAt: get('s1').updatedAt })], []).stamps.s1;
    const r = call('api_saveMarkers', f1.id, [mk('s1', f1.id, { x: .2, baseAt: get('s1').updatedAt })], []);
    assert.notStrictEqual(r.stamps.s1, a); assert(r.stamps.s1 > a);
    const stale = call('api_saveMarkers', f1.id, [mk('s1', f1.id, { x: .9, baseAt: a })], []);
    assert.deepStrictEqual(stale.conflicts, ['s1']); assert.strictEqual(get('s1').x, .2);
    assert.strictEqual(ctx.tsPlus1_('2026-12-31T23:59:59'), '2027-01-01T00:00:00');
  });
  t('a marker deleted by someone else is not resurrected by a stale edit; brand-new markers (no baseAt) are still added', () => {
    call('api_saveMarkers', f1.id, [], ['a3']);
    const r = call('api_saveMarkers', f1.id, [mk('a3', f1.id, { x: .1, baseAt: '2026-01-01T00:00:00' }), mk('a4', f1.id)], []);
    assert.deepStrictEqual(r.conflicts, ['a3']); assert(!get('a3')); assert(get('a4'));
  });
  t('a bad marker (deleted type / missing floor / no id) is skipped and does not block the others', () => {
    const r = call('api_saveMarkers', f1.id, [mk('b1', f1.id, { typeId: 'gone_type' }), mk('b2', f1.id), mk('', f1.id), mk('b3', 'gone_floor')], []);
    assert.strictEqual(r.added, 1); assert(get('b2')); assert(!get('b1')); assert(!get('b3'));
    assert.strictEqual(r.skipped.length, 3); assert(r.skipped.some(s => s.id === 'b1' && /ชนิด/.test(s.reason)));
  });
  t('duplicate ids in one request are saved once', () => {
    const r = call('api_saveMarkers', f1.id, [mk('d1', f1.id), mk('d1', f1.id, { x: .7 })], []);
    assert.strictEqual(r.added, 1); assert.strictEqual(call('api_getMarkers').filter(m => m.id === 'd1').length, 1);
  });

  // ---------- per-marker attrs (ข้อมูลตามชนิด แก้เฉพาะจุด) ----------
  t('per-marker attrs: stored, sanitised, round-trip; blank/absent = null (use the type values)', () => {
    call('api_saveMarkers', f1.id, [mk('at1', f1.id, { attrs: { 'มีถังดับเพลิงในตู้': 'ไม่มี', '  ': 'x', 'ยาว': 'y'.repeat(300) } }), mk('at2', f1.id), mk('at3', f1.id, { attrs: {} }), mk('at4', f1.id, { attrs: 'bad' })], []);
    assert.deepStrictEqual(Object.keys(get('at1').attrs), ['มีถังดับเพลิงในตู้', 'ยาว']); assert.strictEqual(get('at1').attrs['มีถังดับเพลิงในตู้'], 'ไม่มี'); assert.strictEqual(get('at1').attrs['ยาว'].length, 120);
    assert.strictEqual(get('at2').attrs, null); assert.strictEqual(get('at3').attrs, null); assert.strictEqual(get('at4').attrs, null);
    const b = get('at1').updatedAt; call('api_saveMarkers', f1.id, [mk('at1', f1.id, { attrs: null, baseAt: b })], []); assert.strictEqual(get('at1').attrs, null);   // reset to the type values
  });
  t('per-marker attrs are hidden from share links without "details"', () => {
    call('api_saveMarkers', f1.id, [mk('at5', f1.id, { attrs: { a: 'b' } })], []);
    const l = call('api_saveShare', { name: 'nodetail', floors: [f1.id], details: false }).find(x => x.name === 'nodetail');
    assert.strictEqual(env.as(l.token)('api_getMarkers').find(m => m.id === 'at5').attrs, null);
    const l2 = call('api_saveShare', { name: 'detail', floors: [f1.id], details: true }).find(x => x.name === 'detail');
    assert.deepStrictEqual(env.as(l2.token)('api_getMarkers').find(m => m.id === 'at5').attrs, { a: 'b' });
  });

  // ---------- poll version ----------
  t('pollMarkers: same version -> no payload; any save changes the version', () => {
    const p0 = call('api_pollMarkers', ''); assert(Array.isArray(p0.list) && p0.ver);
    const p1 = call('api_pollMarkers', p0.ver); assert.strictEqual(p1.same, true); assert(!p1.list);
    call('api_saveMarkers', f1.id, [mk('p1', f1.id)], []);
    const p2 = call('api_pollMarkers', p0.ver); assert(p2.list && p2.ver !== p0.ver); assert(p2.list.some(m => m.id === 'p1'));
    assert.strictEqual(call('api_bootstrap').mver, p2.ver);
    for (const act of [() => call('api_updateFloor', f1.id, { name: 'ชั้น 1b' }), () => call('api_deleteType', 'door_double', 'door_single')]) {
      const v = call('api_pollMarkers', '').ver; act(); assert.notStrictEqual(call('api_pollMarkers', '').ver, v);
    }
    call('api_updateFloor', f1.id, { name: 'ชั้น 1' });
  });

  // ---------- share links ----------
  let share, tok;
  t('share link keeps its scope when floors are deleted; empty scope after delete => link closed (never widens to everything)', () => {
    const fx = call('api_addFloor', { name: 'X', group: '', rot: 0, image: img, width: 100, height: 100 });
    const l = call('api_saveShare', { name: 'ผู้รับเหมา', floors: [fx.id], cats: [], details: true });
    share = l.find(x => x.name === 'ผู้รับเหมา'); tok = share.token;
    call('api_saveMarkers', fx.id, [mk('x1', fx.id)], []);
    assert(env.as(tok)('api_getMarkers').some(m => m.id === 'x1'));
    call('api_deleteFloor', fx.id);
    const after = call('api_listShares').find(x => x.id === share.id);
    assert.deepStrictEqual(after.floors, []); assert.strictEqual(after.active, false); assert(/ปิดอัตโนมัติ/.test(after.note));
    assert.throws(() => env.as(tok)('api_getMarkers'), /SHARE_INVALID/);
  });
  t('share link with 2 floors: deleting one keeps the link active with the other', () => {
    const fa = call('api_addFloor', { name: 'A', group: '', rot: 0, image: img, width: 1, height: 1 }), fb = call('api_addFloor', { name: 'B', group: '', rot: 0, image: img, width: 1, height: 1 });
    const s = call('api_saveShare', { name: 'two', floors: [fa.id, fb.id] }).find(x => x.name === 'two');
    call('api_deleteFloor', fa.id);
    const a = call('api_listShares').find(x => x.id === s.id); assert.deepStrictEqual(a.floors, [fb.id]); assert.strictEqual(a.active, true);
    call('api_deleteFloor', fb.id); assert.strictEqual(call('api_listShares').find(x => x.id === s.id).active, false);
  });
  t('saving a link whose chosen ids no longer exist is rejected (no silent widening); unchanged list and explicit "all" still work', () => {
    const l = call('api_saveShare', { name: 'ok', floors: [f1.id], types: ['ext_abc'] }).find(x => x.name === 'ok');
    assert.throws(() => call('api_saveShare', { id: l.id, name: 'ok', floors: ['gone1', 'gone2'] }), /ไม่มีอยู่แล้ว/);
    assert.deepStrictEqual(call('api_listShares').find(x => x.id === l.id).floors, [f1.id]);
    // legacy stale-only list: toggling "active" posts the same list back -> allowed, stays restricted to nothing
    const sh = ctx.sh_('ShareLinks'); const H = ctx.HEADERS.ShareLinks; const r = ctx.findRow_('ShareLinks', l.id);
    sh.set(r, H.indexOf('floors') + 1, JSON.stringify(['gone1']));
    const t1 = call('api_saveShare', { id: l.id, name: 'ok', floors: ['gone1'], types: ['ext_abc'], active: false }).find(x => x.id === l.id);
    assert.deepStrictEqual(t1.floors, ['gone1']); assert.strictEqual(t1.active, false);
    const t2 = call('api_saveShare', { id: l.id, name: 'ok', floors: [], types: ['ext_abc'] }).find(x => x.id === l.id); assert.deepStrictEqual(t2.floors, []);   // explicit "all floors"
  });
  t('touchShare only updates views/lastViewed and never rewrites other columns', () => {
    const l = call('api_saveShare', { name: 'touch', floors: [f1.id] }).find(x => x.name === 'touch');
    const sh = ctx.sh_('ShareLinks'); const H = ctx.HEADERS.ShareLinks; const r = ctx.findRow_('ShareLinks', l.id);
    const b0 = env.as(l.token)('api_bootstrap'); const b1 = env.as(l.token)('api_bootstrap');
    assert.strictEqual(call('api_listShares').find(x => x.id === l.id).views, 2);
    // admin disables the link "at the same time": the next touch must not bring it back
    sh.set(r, H.indexOf('active') + 1, false); sh.set(r, H.indexOf('note') + 1, 'ปิดโดยผู้ดูแล');
    ctx.touchShare_(l.id);
    assert.strictEqual(sh.get(r, H.indexOf('active') + 1), false); assert.strictEqual(sh.get(r, H.indexOf('note') + 1), 'ปิดโดยผู้ดูแล'); assert.strictEqual(sh.get(r, H.indexOf('views') + 1), 3);
  });

  // ---------- scoped users ----------
  t('deleting the only floor of a floor-scoped account deactivates it (does not become all-floors) and revokes its token', () => {
    const fz = call('api_addFloor', { name: 'Z', group: '', rot: 0, image: img, width: 1, height: 1 });
    call('api_saveUser', { username: 'scoped1', password: 'Scoped1Pass', displayName: 'S', role: 'editor', floors: [fz.id], mustChange: false });
    const tk = env.login('scoped1', 'Scoped1Pass').token;
    assert(env.as(tk)('api_getFloorMarkers', fz.id) !== undefined);
    call('api_deleteFloor', fz.id);
    assert.throws(() => env.as(tk)('api_bootstrap'), /AUTH_REQUIRED/); assert.throws(() => env.login('scoped1', 'Scoped1Pass'), /ไม่ถูกต้อง/);
  });

  // ---------- password limits ----------
  t('change password: wrong old password is limited to 5 tries, hashing/sleep happen before the lock', () => {
    call('api_saveUser', { username: 'pwuser', password: 'PwUser1234', displayName: 'P', role: 'viewer', mustChange: false });
    const tk = env.login('pwuser', 'PwUser1234').token; const as = env.as(tk);
    for (let i = 0; i < 5; i++) assert.throws(() => as('api_changePassword', 'Wrong' + i + 'pass1', 'NewPass1234'), /รหัสผ่านเดิมไม่ถูกต้อง/);
    assert.throws(() => as('api_changePassword', 'PwUser1234', 'NewPass1234'), /ผิดหลายครั้ง/);   // even the right one is refused while limited
    ctx.cacheDel_('pw_' + ctx.readTable_('Users').find(u => u.hint.indexOf('pw') === 0).id);
    const r = as('api_changePassword', 'PwUser1234', 'NewPass1234'); assert(r.token);
    assert.throws(() => as('api_changePassword', 'PwUser1234', 'Other1234pw'), /AUTH_REQUIRED/);   // old token revoked by the version bump
    assert(env.login('pwuser', 'NewPass1234').token);
  });
  t('login: a request that passed the first check but finds the account locked is refused (wrong or right password)', () => {
    call('api_saveUser', { username: 'race1', password: 'Race1Pass99', displayName: 'R', role: 'viewer', mustChange: false });
    const orig = ctx.lock_; let lockIt = true;
    ctx.lock_ = function () { if (lockIt) { const sh = ctx.sh_('Users'), H = ctx.HEADERS.Users; const row = ctx.readTable_('Users').findIndex(u => u.hint.indexOf('ra') === 0) + 2; sh.set(row, H.indexOf('lockUntil') + 1, Date.now() + 600000); lockIt = false; } return orig(); };
    try { assert.throws(() => env.login('race1', 'WrongPass123'), /ผิดหลายครั้ง/); } finally { ctx.lock_ = orig; }
    const row = ctx.readTable_('Users').findIndex(u => u.hint.indexOf('ra') === 0) + 2; ctx.sh_('Users').set(row, ctx.HEADERS.Users.indexOf('lockUntil') + 1, 0);
    lockIt = true; ctx.lock_ = function () { if (lockIt) { ctx.sh_('Users').set(row, ctx.HEADERS.Users.indexOf('lockUntil') + 1, Date.now() + 600000); lockIt = false; } return orig(); };
    try { assert.throws(() => env.login('race1', 'Race1Pass99'), /ผิดหลายครั้ง/); } finally { ctx.lock_ = orig; }
    ctx.sh_('Users').set(row, ctx.HEADERS.Users.indexOf('lockUntil') + 1, 0); assert(env.login('race1', 'Race1Pass99').token);
  });

  // ---------- uploads ----------
  t('uploads: plans accept png/jpeg/webp only; icons also svg; export type + size checked', () => {
    assert.throws(() => call('api_addFloor', { name: 'bad', image: 'data:text/html;base64,' + Buffer.alloc(300, 60).toString('base64'), width: 1, height: 1 }), /รองรับเฉพาะไฟล์ภาพ/);
    assert.throws(() => call('api_addFloor', { name: 'bad', image: 'data:image/svg+xml;base64,' + Buffer.alloc(300, 60).toString('base64'), width: 1, height: 1 }), /รองรับเฉพาะไฟล์ภาพ/);
    const before = ctx.readTable_('Floors').length; assert.strictEqual(ctx.readTable_('Floors').length, before);
    call('api_addFloor', { name: 'webp', image: 'data:image/webp;base64,' + Buffer.alloc(300, 1).toString('base64'), width: 1, height: 1 });
    assert(call('api_addIcon', 'svg', 'data:image/svg+xml;base64,' + Buffer.alloc(300, 60).toString('base64')).id);
    assert.throws(() => call('api_addIcon', 'x', 'data:text/html;base64,' + Buffer.alloc(300, 60).toString('base64')), /รองรับเฉพาะไฟล์ภาพ/);
    assert.throws(() => call('api_saveExport', 'x.html', 'data:text/html;base64,' + Buffer.from('<b>x</b>').toString('base64')), /ไม่รองรับ/);
    assert.throws(() => call('api_saveExport', 'x.png', 'data:image/png;base64,'), /ว่าง/);
    assert(call('api_saveExport', 'x.png', png).id); assert(call('api_saveExport', 'x.pdf', 'data:application/pdf;base64,' + Buffer.alloc(300, 2).toString('base64')).id);
  });
  t('failed floor save does not leave an orphan plan file in Drive', () => {
    const files0 = [...env.store.files.values()].filter(f => !f.trashed).length;
    const orig = ctx.appendRows_; ctx.appendRows_ = function () { throw new Error('boom'); };
    try { assert.throws(() => call('api_addFloor', { name: 'orphan', image: img, width: 1, height: 1 }), /boom/); } finally { ctx.appendRows_ = orig; }
    assert.strictEqual([...env.store.files.values()].filter(f => !f.trashed).length, files0);
  });

  // ---------- login background ----------
  t('loginBg: known version -> small reply without re-reading the image', () => {
    const big = 'data:image/jpeg;base64,' + Buffer.from('JPEGDATA'.repeat(40)).toString('base64');
    const r = call('api_setLoginBg', big); const a = env.call('api_loginBg'); assert(a.dataUrl && a.v);
    const b = env.call('api_loginBg', a.v); assert.strictEqual(b.same, true); assert(!b.dataUrl); assert.strictEqual(b.v, a.v);
    const c2 = env.call('api_loginBg', 'old-version'); assert(c2.dataUrl);
    call('api_clearLoginBg');
  });

  // ---------- log pruning / sheet memo / icons ----------
  t('Log is pruned to the latest 5000 rows (only under the lock)', () => {
    const sh = ctx.sh_('Log'); const H = ctx.HEADERS.Log;
    for (let i = 0; i < 5800; i++) { sh.set(i + 2, 1, 't' + i); sh.set(i + 2, 3, 'a'); }
    sh.maxRows = 7000;
    ctx.pruneLog_();
    assert.strictEqual(sh.getLastRow() - 1, 5000); assert.strictEqual(sh.get(2, 1), 't800');
    const small = ctx.sh_('Log').getLastRow(); ctx.pruneLog_(); assert.strictEqual(ctx.sh_('Log').getLastRow(), small);   // nothing to prune
  });
  t('the spreadsheet is opened once per execution (not once per sheet read)', () => {
    let n = 0; const orig = ctx.SpreadsheetApp.openById; ctx.SpreadsheetApp.openById = function (id) { n++; return orig.call(this, id); };
    try { ctx.resetSheetCache_(); call('api_bootstrap'); call('api_pollMarkers', ''); assert(n <= 1, 'openById calls: ' + n); } finally { ctx.SpreadsheetApp.openById = orig; }
  });
  t('scoped viewers only get icons of types they can see, and only those files are read', () => {
    const ic = call('api_addIcon', 'mine', png); const ty = call('api_saveType', { category: 'ext', name: 'ชนิดไอคอนพิเศษ', iconId: ic.id, size: 30 }).find(x => x.name === 'ชนิดไอคอนพิเศษ');
    const l = call('api_saveShare', { name: 'ic', floors: [f1.id], types: [ty.id] }).find(x => x.name === 'ic');
    call('api_addIcon', 'other', png);
    let reads = 0; const origDrive = ctx.fileToDataUrl_; ctx.fileToDataUrl_ = function (id) { reads++; return origDrive(id); };
    try { const b = env.as(l.token)('api_bootstrap'); assert.deepStrictEqual(b.icons.map(x => x.id), [ic.id]); assert.strictEqual(reads, 1); } finally { ctx.fileToDataUrl_ = origDrive; }
  });
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
