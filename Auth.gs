/**
 * Fire Safety Plan Manager  –  Auth.gs
 * ------------------------------------------------------------
 * ระบบล็อกอิน / สิทธิ์ผู้ใช้ / ลิงก์ผู้ชม (Share link) / ตัวกลางเรียก API
 *
 * หลักการความปลอดภัย
 *  - เว็บแอป Deploy แบบ "Anyone" เพื่อให้ลิงก์ผู้ชมใช้ได้ แต่ข้อมูลทุกอย่างต้องผ่าน api_call(token, ...) ซึ่งตรวจสิทธิ์ที่ฝั่งเซิร์ฟเวอร์เสมอ
 *  - ฟังก์ชันจัดการข้อมูลทั้งหมดเป็น private (ชื่อลงท้ายด้วย _) เบราว์เซอร์เรียกตรงไม่ได้ ต้องผ่าน api_call เท่านั้น
 *  - Username  : เก็บเป็นค่าแฮช HMAC-SHA256 (คีย์ลับอยู่ใน Script Properties ไม่อยู่ในชีต) → เปิดชีตก็อ่านชื่อผู้ใช้ไม่ได้
 *  - Password  : PBKDF2-HMAC-SHA256 + salt สุ่มรายคน + คีย์ลับ (pepper) → ย้อนกลับเป็นรหัสผ่านไม่ได้
 *  - Session   : โทเค็นลงลายมือชื่อ HMAC มีวันหมดอายุ เพิกถอนได้ (เปลี่ยนรหัสผ่าน/ปิดบัญชี = โทเค็นเดิมใช้ไม่ได้)
 *  - ป้องกันเดารหัสผ่าน: ผิด 5 ครั้งล็อก 10 นาที + หน่วงเวลาทุกครั้งที่ผิด
 */

var PBKDF_ITER = 1000;
var MAX_FAILS = 5;
var LOCK_MIN = 10;
var CTX_ = null;   // ผู้ใช้ของคำสั่งที่กำลังประมวลผล (ตั้งโดย api_call)

/* ---------- Crypto helpers ---------- */
function secret_() {
  var p = PropertiesService.getScriptProperties();
  var s = p.getProperty('AUTH_SECRET');
  if (s) return s;
  var lock = LockService.getScriptLock();
  var had = false;
  try { had = lock.hasLock(); } catch (e) { }
  if (!had) lock.waitLock(20000);
  try {
    s = p.getProperty('AUTH_SECRET');
    if (!s) {
      s = (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
      p.setProperty('AUTH_SECRET', s);
    }
    return s;
  } finally { if (!had) lock.releaseLock(); }
}

function bytesToHex_(b) {
  var s = '';
  for (var i = 0; i < b.length; i++) { var v = b[i] < 0 ? b[i] + 256 : b[i]; s += (v < 16 ? '0' : '') + v.toString(16); }
  return s;
}
function hexToBytes_(h) {
  var o = [];
  for (var i = 0; i < h.length; i += 2) { var b = parseInt(h.substr(i, 2), 16); o.push(b > 127 ? b - 256 : b); }
  return o;
}
function hmacHex_(msg) { return bytesToHex_(Utilities.computeHmacSha256Signature(String(msg), secret_())); }
function safeEq_(a, b) {
  a = String(a); b = String(b);
  var n = Math.max(a.length, b.length), d = a.length ^ b.length;
  for (var i = 0; i < n; i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
function randHex_(bytes) {
  var s = '';
  while (s.length < bytes * 2) s += Utilities.getUuid().replace(/-/g, '');
  return s.substring(0, bytes * 2);
}
function normUser_(u) {
  var s = String(u === undefined || u === null ? '' : u).trim().toLowerCase();
  try { s = s.normalize('NFC'); } catch (e) { }
  return s;
}
/** ค่าที่เก็บในชีตนำหน้าด้วยตัวอักษร (k/s/p/n) เพื่อไม่ให้ Google Sheets ตีความตัวเลขฐานสิบหกเป็นตัวเลขวิทยาศาสตร์ */
function userKey_(username) { return 'k' + hmacHex_('u:' + normUser_(username)); }

function pbkdf2_(password, saltHex, iter) {
  var key = Utilities.newBlob(String(password)).getBytes();   // Byte[] (UTF-8) – ต้องชนิดเดียวกับ value ตามลายเซ็นของ Apps Script
  var u = Utilities.computeHmacSha256Signature(hexToBytes_(String(saltHex).replace(/^s/, '')).concat([0, 0, 0, 1]), key);
  var t = u.slice();
  for (var i = 1; i < iter; i++) {
    u = Utilities.computeHmacSha256Signature(u, key);
    for (var j = 0; j < t.length; j++) t[j] = (t[j] ^ u[j]);
  }
  return bytesToHex_(t.map(function (v) { return ((v + 128) & 255) - 128; }));
}
function hashPassword_(password, saltHex, iter) {
  return 'p' + bytesToHex_(Utilities.computeHmacSha256Signature(pbkdf2_(password, saltHex, iter), secret_()));
}

function cacheGet_(k) { try { return CacheService.getScriptCache().get(k); } catch (e) { return null; } }
function cachePut_(k, v, sec) { try { CacheService.getScriptCache().put(k, String(v), sec); } catch (e) { } }
function cacheDel_(k) { try { CacheService.getScriptCache().remove(k); } catch (e) { } }

/** ฟังก์ชันที่ผู้ใช้ทั่วไปเรียกผ่านเว็บไม่ได้ (Setup ฯลฯ) – ต้องรันโดยเจ้าของสคริปต์จาก Editor/เมนูเท่านั้น */
function ownerOnly_() {
  var me = '', owner = '';
  try { me = Session.getActiveUser().getEmail() || ''; } catch (e) { }
  try { owner = Session.getEffectiveUser().getEmail() || ''; } catch (e2) { }
  if (!me || !owner || me.toLowerCase() !== owner.toLowerCase()) throw new Error('ฟังก์ชันนี้รันได้เฉพาะเจ้าของสคริปต์ผ่าน Apps Script Editor หรือเมนูใน Google Sheet (ถ้าคุณเป็นเจ้าของแล้วยังเจอข้อความนี้ ให้ตรวจว่า appsscript.json มี scope userinfo.email แล้วรันใหม่เพื่อกดอนุญาตสิทธิ์)');
}

/* ---------- Users ---------- */
function usersSheetReady_() {
  var sh = sh_(SHEET.USERS);
  if (sh.getLastColumn() < 2 || String(sh.getRange(1, 2).getValue()) !== 'userKey') {
    throw new Error('ชีต Users เป็นโครงสร้างเก่า – กรุณารัน setupAll() ใน Setup.gs อีกครั้งเพื่ออัปเกรด');
  }
}
function getUsersRaw_() { usersSheetReady_(); return readTable_(SHEET.USERS); }

function parseIdList_(v) {
  if (Array.isArray(v)) return v.map(String);
  try { var a = JSON.parse(String(v || '[]')); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; }
}
function idMap_(arr) { if (!arr || !arr.length) return null; var m = {}; arr.forEach(function (x) { m[x] = true; }); return m; }
function dateExpired_(d) { d = String(d || ''); return !!d && d < Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }

function userCtx_(u) {
  var floors = parseIdList_(u.floors);
  var fm = u.role === 'admin' ? null : idMap_(floors);
  return {
    id: u.id, email: u.displayName || u.hint || u.id, name: u.displayName || '', role: ROLE_RANK[u.role] ? u.role : 'viewer',
    share: false, mustChange: bool_(u.mustChange), scope: fm ? { floors: fm, cats: null, types: null } : null, floorList: u.role === 'admin' ? [] : floors
  };
}
function publicCtx_(c) {
  return { id: c.id, name: c.name || c.email, email: c.email, role: c.role, share: !!c.share, perms: c.perms || null, mustChange: !!c.mustChange, floors: c.floorList || [] };
}
/** ส่ง hint ของชื่อผู้ใช้ (2 ตัวแรก + ***) ให้ผู้ดูแลเห็นว่าบัญชีไหนเป็นของใคร โดยไม่เปิดเผยชื่อเต็ม */
function hintOf_(username) {
  var s = String(username).trim();
  return s.substring(0, 2) + '***' + (s.length > 4 ? s.substring(s.length - 1) : '');
}

function ctx_() { if (!CTX_) throw new Error('AUTH_REQUIRED'); return CTX_; }
function whoami_() { var c = ctx_(); return { email: c.email, name: c.name, role: c.role }; }
function requireRole_(min) {
  var c = ctx_();
  if (ROLE_RANK[c.role] < ROLE_RANK[min]) throw new Error('คุณไม่มีสิทธิ์ทำรายการนี้ (ต้องเป็น ' + min + ')');
  return whoami_();
}
function floorAllowed_(floorId) { var s = ctx_().scope; return !s || !s.floors || s.floors[floorId] === true; }
function requireFloor_(floorId) { if (!floorAllowed_(floorId)) throw new Error('ไม่มีสิทธิ์ใช้งานชั้นนี้'); }
function requireUnscoped_() { var s = ctx_().scope; if (s && s.floors) throw new Error('บัญชีของคุณถูกจำกัดเฉพาะบางชั้น – ทำรายการนี้ไม่ได้'); }

function validPassword_(p) {
  p = String(p || '');
  if (p.length < 8) throw new Error('รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร');
  if (p.length > 128) throw new Error('รหัสผ่านยาวเกินไป');
  if (!/[A-Za-z฀-๿]/.test(p) || !/[0-9]/.test(p)) throw new Error('รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข');
}
function validUsername_(u) {
  u = String(u || '').trim();
  if (u.length < 3 || u.length > 60) throw new Error('ชื่อผู้ใช้ต้องยาว 3–60 ตัวอักษร');
  if (/\s/.test(u)) throw new Error('ชื่อผู้ใช้ห้ามมีช่องว่าง');
}

/** สร้างผู้ใช้ (ใช้ภายใน + Setup) */
function createUserRow_(username, password, role, displayName, opts) {
  opts = opts || {};
  validUsername_(username); validPassword_(password);
  var key = userKey_(username);
  if (readTable_(SHEET.USERS).some(function (x) { return x.userKey === key; })) throw new Error('มีชื่อผู้ใช้นี้อยู่แล้ว');
  var salt = 's' + randHex_(16);
  var row = {
    id: 'u_' + uid_(), userKey: key, hint: hintOf_(username), displayName: str_(displayName, 80) || hintOf_(username),
    role: ROLE_RANK[role] ? role : 'viewer', salt: salt, passHash: hashPassword_(password, salt, PBKDF_ITER), iter: PBKDF_ITER,
    active: true, mustChange: !!opts.mustChange, floors: JSON.stringify(parseIdList_(opts.floors)), expires: str_(opts.expires, 10),
    createdAt: now_(), createdBy: opts.createdBy || 'setup', lastLogin: '', fails: 0, lockUntil: 0, ver: 1
  };
  appendRows_(SHEET.USERS, [row]);
  return row;
}

/* ---------- Login / token ---------- */
function makeToken_(u, expSec) {
  var body = u.id + '.' + expSec + '.' + num_(u.ver, 0);
  return body + '.' + hmacHex_('t:' + body);
}

function lockedMsg_(untilMs) {
  var m = Math.max(1, Math.ceil((untilMs - Date.now()) / 60000));
  return 'พยายามเข้าสู่ระบบผิดหลายครั้ง – ลองใหม่อีกครั้งใน ' + m + ' นาที';
}

/** ภาพพื้นหลังหน้าล็อกอิน – ฟังก์ชันสาธารณะ (ก่อนล็อกอิน) คืนได้เฉพาะภาพที่ผู้ดูแลตั้งไว้ ไม่รับพารามิเตอร์ */
function api_loginBg(knownV) {
  var cfg = getConfig_();
  var id = String(cfg.loginBgFileId || '');
  if (!id) return null;
  try {
    var dim = Math.max(0, Math.min(80, Math.round(num_(cfg.loginBgDim, 45))));
    if (knownV && String(knownV) === id) return { v: id, dim: dim, same: true };   // เครื่องนี้มีภาพนี้อยู่แล้ว ไม่ต้องอ่านจาก Drive/ส่งซ้ำ
    return { v: id, dim: dim, dataUrl: fileToDataUrl_(id) };
  } catch (e) { return null; }
}

/** เข้าสู่ระบบ – ฟังก์ชันสาธารณะเดียวที่ไม่ต้องมีโทเค็น */
function api_login(username, password, remember) {
  username = String(username === undefined || username === null ? '' : username).trim();
  password = String(password === undefined || password === null ? '' : password);
  if (!username || !password || username.length > 100 || password.length > 200) throw new Error('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
  var key = userKey_(username);
  var users = getUsersRaw_();
  var u = users.filter(function (x) { return x.userKey === key; })[0];
  var ck = 'lf_' + key.substring(1, 33);
  var nowMs = Date.now();
  if (u && num_(u.lockUntil) > nowMs) throw new Error(lockedMsg_(num_(u.lockUntil)));
  if (!u && num_(cacheGet_(ck)) >= MAX_FAILS) throw new Error(lockedMsg_(nowMs + LOCK_MIN * 60000));

  // คำนวณแฮชทุกครั้ง (แม้ไม่พบผู้ใช้) เพื่อไม่ให้เวลาตอบสนองบอกได้ว่ามีชื่อผู้ใช้นี้หรือไม่
  var salt = u ? String(u.salt) : 's00000000000000000000000000000000';
  var h = hashPassword_(password, salt, u ? num_(u.iter, PBKDF_ITER) : PBKDF_ITER);
  var ok = !!u && safeEq_(h, String(u.passHash)) && bool_(u.active) && !dateExpired_(u.expires);
  if (!ok) {
    var lock = lock_();
    try {
      if (u) {
        var cur = readTable_(SHEET.USERS).filter(function (x) { return x.id === u.id; })[0];
        if (cur && num_(cur.lockUntil) > Date.now()) throw new Error(lockedMsg_(num_(cur.lockUntil)));   // คำขอที่ส่งพร้อมกันและผ่านด่านแรกมา แต่บัญชีถูกล็อกไปแล้ว
        if (cur) {
          cur.fails = num_(cur.fails) + 1;
          if (cur.fails >= MAX_FAILS) { cur.lockUntil = Date.now() + LOCK_MIN * 60000; cur.fails = 0; }
          upsertRow_(SHEET.USERS, cur);
        }
      } else {
        cachePut_(ck, num_(cacheGet_(ck)) + 1, LOCK_MIN * 60);
      }
    } finally { lock.releaseLock(); }
    try { log_({ email: '(login)' }, 'loginFail', '', hintOf_(username)); } catch (e) { }
    Utilities.sleep(700);
    throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  var lock2 = lock_();
  try {
    var cur2 = readTable_(SHEET.USERS).filter(function (x) { return x.id === u.id; })[0];
    if (!cur2) throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    if (num_(cur2.lockUntil) > Date.now()) throw new Error(lockedMsg_(num_(cur2.lockUntil)));
    cur2.fails = 0; cur2.lockUntil = 0; cur2.lastLogin = now_();
    upsertRow_(SHEET.USERS, cur2);
    u = cur2;
  } finally { lock2.releaseLock(); }
  var cfg = getConfig_();
  var secs = remember ? Math.max(1, num_(cfg.rememberDays, 30)) * 86400 : Math.max(1, num_(cfg.sessionHours, 12)) * 3600;
  var exp = Math.floor(Date.now() / 1000) + secs;
  var ctx = userCtx_(u);
  try { log_(ctx, 'login', '', ''); } catch (e) { }
  return { token: makeToken_(u, exp), expires: exp, user: publicCtx_(ctx) };
}

/* ---------- Authenticate ---------- */
function authenticate_(token) {
  token = String(token || '');
  if (token.indexOf('sh.') === 0) return authShare_(token);
  var p = token.split('.');
  if (p.length !== 4) throw new Error('AUTH_REQUIRED');
  var body = p[0] + '.' + p[1] + '.' + p[2];
  if (!safeEq_(hmacHex_('t:' + body), p[3])) throw new Error('AUTH_REQUIRED');
  if (Number(p[1]) < Date.now() / 1000) throw new Error('AUTH_REQUIRED');
  var u = getUsersRaw_().filter(function (x) { return x.id === p[0]; })[0];
  if (!u || !bool_(u.active) || String(num_(u.ver, 0)) !== p[2] || dateExpired_(u.expires)) throw new Error('AUTH_REQUIRED');
  return userCtx_(u);
}

var API_OPEN_ = { api_ping: true, api_changePassword: true };

function apiTable_() {
  // ชื่อคำสั่ง : [ฟังก์ชัน, สิทธิ์ขั้นต่ำ, ลิงก์ผู้ชมใช้ได้]
  return {
    api_bootstrap: [api_bootstrap_, 'viewer', true],
    api_getMarkers: [api_getMarkers_, 'viewer', true],
    api_getFloorMarkers: [api_getFloorMarkers_, 'viewer', true],
    api_pollMarkers: [api_pollMarkers_, 'viewer', true],
    api_getPlanImage: [api_getPlanImage_, 'viewer', true],
    api_ping: [api_ping_, 'viewer', true],
    api_changePassword: [api_changePassword_, 'viewer', false],
    api_saveMarkers: [api_saveMarkers_, 'editor', false],
    api_addFloor: [api_addFloor_, 'editor', false],
    api_updateFloor: [api_updateFloor_, 'editor', false],
    api_reorderFloors: [api_reorderFloors_, 'editor', false],
    api_deleteFloor: [api_deleteFloor_, 'admin', false],
    api_replacePlan: [api_replacePlan_, 'editor', false],
    api_listRevisions: [api_listRevisions_, 'editor', false],
    api_restoreRevision: [api_restoreRevision_, 'editor', false],
    api_saveCategory: [api_saveCategory_, 'admin', false],
    api_deleteCategory: [api_deleteCategory_, 'admin', false],
    api_saveType: [api_saveType_, 'editor', false],
    api_deleteType: [api_deleteType_, 'admin', false],
    api_addIcon: [api_addIcon_, 'editor', false],
    api_deleteIcon: [api_deleteIcon_, 'admin', false],
    api_replaceIcon: [api_replaceIcon_, 'editor', false],
    api_restoreIcon: [api_restoreIcon_, 'editor', false],
    api_saveConfig: [api_saveConfig_, 'admin', false],
    api_setLoginBg: [api_setLoginBg_, 'admin', false],
    api_clearLoginBg: [api_clearLoginBg_, 'admin', false],
    api_setPref: [api_setPref_, 'viewer', false],
    api_refreshSummary: [api_refreshSummary_, 'editor', false],
    api_saveExport: [api_saveExport_, 'editor', false],
    api_listUsers: [api_listUsers_, 'admin', false],
    api_saveUser: [api_saveUser_, 'admin', false],
    api_deleteUser: [api_deleteUser_, 'admin', false],
    api_listShares: [api_listShares_, 'admin', false],
    api_saveShare: [api_saveShare_, 'admin', false],
    api_deleteShare: [api_deleteShare_, 'admin', false]
  };
}

/** ทางเข้าเดียวของข้อมูล: ตรวจโทเค็น → ตรวจสิทธิ์ → เรียกฟังก์ชันจริง */
function api_call(token, name, args) {
  var ent = apiTable_()[String(name)];
  if (!ent) throw new Error('ไม่พบคำสั่ง');
  var c = authenticate_(token);
  if (c.share && !ent[2]) throw new Error('ลิงก์ผู้ชมใช้งานคำสั่งนี้ไม่ได้');
  if (ROLE_RANK[c.role] < ROLE_RANK[ent[1]]) throw new Error('คุณไม่มีสิทธิ์ทำรายการนี้ (ต้องเป็น ' + ent[1] + ')');
  if (c.mustChange && !API_OPEN_[name]) throw new Error('MUST_CHANGE_PASSWORD');
  CTX_ = c;
  try { return ent[0].apply(null, Array.isArray(args) ? args : []); }
  finally { CTX_ = null; }
}

/* ---------- Self service ---------- */
function api_changePassword_(oldPw, newPw) {
  var c = ctx_();
  if (c.share) throw new Error('ใช้ไม่ได้');
  validPassword_(newPw);
  oldPw = String(oldPw || ''); newPw = String(newPw);
  var ck = 'pw_' + c.id;
  if (num_(cacheGet_(ck)) >= MAX_FAILS) throw new Error('ใส่รหัสผ่านเดิมผิดหลายครั้ง – ลองใหม่อีกครั้งใน ' + LOCK_MIN + ' นาที');
  // งานหนัก (คำนวณแฮช/หน่วงเวลา) ทำก่อนล็อก เพื่อไม่ขวางผู้ใช้คนอื่น
  var u0 = readTable_(SHEET.USERS).filter(function (x) { return x.id === c.id; })[0];
  if (!u0) throw new Error('ไม่พบบัญชี');
  if (!safeEq_(hashPassword_(oldPw, String(u0.salt), num_(u0.iter, PBKDF_ITER)), String(u0.passHash))) {
    cachePut_(ck, num_(cacheGet_(ck)) + 1, LOCK_MIN * 60);
    Utilities.sleep(700);
    throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
  }
  if (oldPw === newPw) throw new Error('รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม');
  var salt = 's' + randHex_(16), hash = hashPassword_(newPw, salt, PBKDF_ITER);
  var lock = lock_();
  try {
    var u = readTable_(SHEET.USERS).filter(function (x) { return x.id === c.id; })[0];
    if (!u) throw new Error('ไม่พบบัญชี');
    if (String(u.passHash) !== String(u0.passHash)) throw new Error('รหัสผ่านถูกเปลี่ยนไปแล้วระหว่างทำรายการ – กรุณาลองใหม่');
    u.salt = salt; u.iter = PBKDF_ITER; u.passHash = hash;
    u.mustChange = false; u.ver = num_(u.ver, 1) + 1; u.fails = 0; u.lockUntil = 0;
    upsertRow_(SHEET.USERS, u);
    log_(c, 'changePassword', '', '');
    cacheDel_(ck);
    var secs = Math.max(1, num_(getConfig_().sessionHours, 12)) * 3600;
    return { token: makeToken_(u, Math.floor(Date.now() / 1000) + secs), ok: true };
  } finally { lock.releaseLock(); }
}

/* ---------- Admin: users ---------- */
function listUsersPublic_() {
  return getUsersRaw_().map(function (u) {
    return {
      id: u.id, hint: u.hint, displayName: u.displayName, role: u.role, active: bool_(u.active), mustChange: bool_(u.mustChange),
      floors: parseIdList_(u.floors), expires: str_(u.expires, 10), lastLogin: u.lastLogin, locked: num_(u.lockUntil) > Date.now(), createdAt: u.createdAt
    };
  });
}
function api_listUsers_() { return listUsersPublic_(); }

function activeAdmins_(rows) { return rows.filter(function (u) { return u.role === 'admin' && bool_(u.active); }); }

/**
 * สร้าง/แก้ไขผู้ใช้
 * u: { id?, username? (ใช้ตอนสร้าง), password? (สร้าง/รีเซ็ต), displayName, role, active, floors[], expires, mustChange }
 */
function api_saveUser_(u) {
  var me = requireRole_('admin');
  var lock = lock_();
  try {
    var rows = getUsersRaw_();
    if (!u.id) {
      createUserRow_(u.username, u.password, ROLE_RANK[u.role] ? u.role : 'viewer', u.displayName,
        { floors: u.floors, expires: u.expires, mustChange: u.mustChange !== false, createdBy: me.email });
      log_(me, 'createUser', '', str_(u.displayName, 40) + ' (' + hintOf_(u.username) + ')');
      return listUsersPublic_();
    }
    var cur = rows.filter(function (x) { return x.id === u.id; })[0];
    if (!cur) throw new Error('ไม่พบผู้ใช้');
    var newRole = ROLE_RANK[u.role] ? u.role : cur.role;
    var newActive = u.active === undefined ? bool_(cur.active) : !!u.active;
    var others = activeAdmins_(rows.filter(function (x) { return x.id !== cur.id; }));
    if ((cur.role === 'admin' && bool_(cur.active)) && (newRole !== 'admin' || !newActive) && !others.length) throw new Error('ต้องมีผู้ดูแล (admin) ที่ใช้งานอยู่อย่างน้อย 1 คน');
    cur.displayName = str_(u.displayName, 80) || cur.displayName;
    cur.role = newRole; cur.active = newActive;
    cur.floors = JSON.stringify(parseIdList_(u.floors));
    cur.expires = str_(u.expires, 10);
    if (u.mustChange !== undefined) cur.mustChange = !!u.mustChange;
    var bump = !newActive;
    if (u.password) {
      validPassword_(u.password);
      cur.salt = 's' + randHex_(16); cur.iter = PBKDF_ITER; cur.passHash = hashPassword_(String(u.password), cur.salt, cur.iter);
      cur.mustChange = u.mustChange === undefined ? true : !!u.mustChange; cur.fails = 0; cur.lockUntil = 0; bump = true;
    }
    if (u.unlock) { cur.fails = 0; cur.lockUntil = 0; }
    if (bump) cur.ver = num_(cur.ver, 1) + 1;   // โทเค็นเดิมใช้ไม่ได้ทันที
    upsertRow_(SHEET.USERS, cur);
    bumpMarkersVer_();
    log_(me, 'saveUser', '', cur.id + ' ' + cur.role + (u.password ? ' +pw' : ''));
    return listUsersPublic_();
  } finally { lock.releaseLock(); }
}

function api_deleteUser_(id) {
  var me = requireRole_('admin');
  var lock = lock_();
  try {
    var rows = getUsersRaw_();
    var cur = rows.filter(function (x) { return x.id === id; })[0];
    if (!cur) return listUsersPublic_();
    if (cur.id === ctx_().id) throw new Error('ลบบัญชีของตัวเองไม่ได้');
    if (cur.role === 'admin' && bool_(cur.active) && activeAdmins_(rows).length <= 1) throw new Error('ต้องมีผู้ดูแล (admin) อย่างน้อย 1 คน');
    rewriteTable_(SHEET.USERS, rows.filter(function (x) { return x.id !== id; }));
    log_(me, 'deleteUser', '', id);
    return listUsersPublic_();
  } finally { lock.releaseLock(); }
}

/* ---------- Share links (โหมดผู้ชม) ---------- */
function getShares_() { return readTable_(SHEET.SHARES); }

function shareToken_(row) { return 'sh.' + row.id + '.' + hmacHex_('s:' + row.id + ':' + row.nonce).substring(0, 32); }

function authShare_(token) {
  var p = token.split('.');
  if (p.length !== 3) throw new Error('SHARE_INVALID');
  var row = getShares_().filter(function (r) { return r.id === p[1]; })[0];
  if (!row || !bool_(row.active) || !safeEq_(shareToken_(row), token)) throw new Error('SHARE_INVALID');
  if (dateExpired_(row.expires)) throw new Error('SHARE_EXPIRED');
  var floors = parseIdList_(row.floors), cats = parseIdList_(row.cats), types = parseIdList_(row.types);
  var perms = { details: bool_(row.details), summary: bool_(row.summary), notes: bool_(row.notes), exportImg: bool_(row.exportImg) };
  return {
    id: 'share:' + row.id, shareId: row.id, email: 'ผู้ชม: ' + (row.name || row.id), name: row.name || 'ผู้ชม', role: 'viewer', share: true,
    perms: perms, mustChange: false, floorList: [],
    scope: { floors: idMap_(floors) || null, cats: idMap_(cats), types: idMap_(types) }
  };
}

/** นับการเข้าชม: เขียนเฉพาะ 2 ช่อง (views/lastViewed) ภายใต้ล็อก – ไม่เขียนทับทั้งแถวเหมือนเดิม จึงไม่ย้อนการแก้/ปิดลิงก์ของผู้ดูแล */
function touchShare_(id) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;   // ไม่ได้ล็อก = ข้ามการนับครั้งนี้ (ดีกว่าขวางผู้ใช้อื่น)
  try {
    var row = findRow_(SHEET.SHARES, id);
    if (row < 0) return;
    var H = HEADERS.ShareLinks, sh = sh_(SHEET.SHARES);
    var vc = H.indexOf('views') + 1, lc = H.indexOf('lastViewed') + 1;
    sh.getRange(row, vc).setValue(num_(sh.getRange(row, vc).getValue()) + 1);
    sh.getRange(row, lc).setValue(now_());
  } finally { lock.releaseLock(); }
}

/**
 * เอารหัสที่ถูกลบ (ชั้น/หมวด/ชนิด) ออกจากขอบเขตของลิงก์ผู้ชม (และบัญชีผู้ใช้ที่จำกัดชั้น)
 * ขอบเขตที่เคยมีค่าแล้วกลายเป็นว่าง = "เห็นทั้งหมด" → ปิดลิงก์/บัญชีนั้นแทน เพื่อไม่ให้สิทธิ์ขยายเองโดยไม่มีใครตั้งใจ
 */
var SCOPE_LABEL_ = { floors: 'ชั้น', cats: 'หมวด', types: 'ชนิด' };
function dropFromScopes_(kind, id) {
  getShares_().forEach(function (r) {
    var list = parseIdList_(r[kind]);
    if (list.indexOf(id) < 0) return;
    var next = list.filter(function (x) { return x !== id; });
    r[kind] = JSON.stringify(next);
    if (!next.length) { r.active = false; r.note = str_((r.note ? r.note + ' · ' : '') + 'ปิดอัตโนมัติ: ' + SCOPE_LABEL_[kind] + 'ที่จำกัดไว้ถูกลบ', 200); }
    upsertRow_(SHEET.SHARES, r);
  });
  if (kind !== 'floors') return;
  getUsersRaw_().forEach(function (u) {
    if (u.role === 'admin') return;
    var list = parseIdList_(u.floors);
    if (list.indexOf(id) < 0) return;
    var next = list.filter(function (x) { return x !== id; });
    u.floors = JSON.stringify(next);
    if (!next.length) { u.active = false; u.ver = num_(u.ver, 1) + 1; }   // บัญชีที่จำกัดชั้นเหลือศูนย์ชั้นจะกลายเป็นเห็นทุกชั้น → ปิดไว้ให้ผู้ดูแลกำหนดใหม่
    upsertRow_(SHEET.USERS, u);
  });
}

/** ตรวจรายการรหัสขอบเขตตอนบันทึกลิงก์: ไม่แก้ขอบเขต = คงเดิม · เลือกไว้แต่ไม่มีรหัสไหนมีอยู่จริง = ปฏิเสธ (ไม่ให้กลายเป็น "ทั้งหมด" เงียบๆ) */
function scopeKeep_(curRaw, wantRaw, valid, label) {
  var want = parseIdList_(wantRaw), cur = parseIdList_(curRaw);
  if (cur.length && want.length === cur.length && want.every(function (x) { return cur.indexOf(x) >= 0; })) return want;
  var keep = want.filter(function (x) { return valid[x]; });
  if (want.length && !keep.length) throw new Error(label + 'ที่เลือกไว้ไม่มีอยู่แล้ว (อาจถูกลบ) – กรุณาเลือกใหม่ หรือไม่เลือกเลยถ้าต้องการให้เห็นทั้งหมด');
  return keep;
}

function listSharesPublic_() {
  var base = String(getConfig_().shareBaseUrl || '');   // ค่าเริ่มต้น: หน้า GitHub Pages ที่ฝังแอป
  if (!base) { try { base = ScriptApp.getService().getUrl(); } catch (e) { } }
  return getShares_().map(function (r) {
    var tok = shareToken_(r);
    return {
      id: r.id, name: r.name, floors: parseIdList_(r.floors), cats: parseIdList_(r.cats), types: parseIdList_(r.types),
      details: bool_(r.details), summary: bool_(r.summary), notes: bool_(r.notes), exportImg: bool_(r.exportImg),
      expires: str_(r.expires, 10), active: bool_(r.active), createdAt: r.createdAt, views: num_(r.views), lastViewed: r.lastViewed, note: str_(r.note, 200),
      token: tok, url: base ? base + (base.indexOf('?') >= 0 ? '&' : '?') + 's=' + tok : '?s=' + tok
    };
  });
}
function api_listShares_() { return listSharesPublic_(); }

function api_saveShare_(s) {
  var me = requireRole_('admin');
  var lock = lock_();
  try {
    var floorIds = {}; getFloors_().forEach(function (f) { floorIds[f.id] = true; });
    var catIds = {}; getCats_().forEach(function (c) { catIds[c.id] = true; });
    var typeIds = {}; getTypes_().forEach(function (t) { typeIds[t.id] = true; });
    var rows = getShares_();
    var cur = s.id ? rows.filter(function (r) { return r.id === s.id; })[0] : null;
    if (s.id && !cur) throw new Error('ไม่พบลิงก์');
    var exp = str_(s.expires, 10);
    if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) throw new Error('รูปแบบวันหมดอายุไม่ถูกต้อง');
    var row = {
      id: cur ? cur.id : 'sl_' + uid_(), name: str_(s.name, 80) || 'ลิงก์ผู้ชม',
      nonce: (cur && !s.regenerate) ? cur.nonce : 'n' + randHex_(8),
      floors: JSON.stringify(scopeKeep_(cur && cur.floors, s.floors, floorIds, 'ชั้น')),
      cats: JSON.stringify(scopeKeep_(cur && cur.cats, s.cats, catIds, 'หมวด')),
      types: JSON.stringify(scopeKeep_(cur && cur.types, s.types, typeIds, 'ชนิด')),
      details: s.details !== false, summary: !!s.summary, notes: !!s.notes, exportImg: !!s.exportImg,
      expires: exp, active: s.active === undefined ? true : !!s.active,
      createdAt: cur ? cur.createdAt : now_(), createdBy: cur ? cur.createdBy : me.email,
      views: cur ? cur.views : 0, lastViewed: cur ? cur.lastViewed : '', note: str_(s.note, 200)
    };
    upsertRow_(SHEET.SHARES, row);
    bumpMarkersVer_();   // ขอบเขตการมองเห็นเปลี่ยน → ให้ผู้ชมโหลดจุดใหม่
    log_(me, cur ? 'saveShare' : 'createShare', '', row.id + ' ' + row.name);
    return listSharesPublic_();
  } finally { lock.releaseLock(); }
}

function api_deleteShare_(id) {
  var me = requireRole_('admin');
  var lock = lock_();
  try {
    rewriteTable_(SHEET.SHARES, getShares_().filter(function (r) { return r.id !== id; }));
    bumpMarkersVer_();
    log_(me, 'deleteShare', '', id);
    return listSharesPublic_();
  } finally { lock.releaseLock(); }
}
