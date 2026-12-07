/**
 * Fire Safety Plan Manager  –  Code.gs  (Backend)
 * ------------------------------------------------------------
 * Google Apps Script Web App สำหรับกำหนดจุดติดตั้ง ประตูหนีไฟ / ตู้ Fire Hose / ถังดับเพลิง
 * บนแปลนแต่ละชั้น  ข้อมูลเก็บใน Google Sheet  ไฟล์แปลน/ไอคอนเก็บใน Google Drive
 *
 * ไฟล์ในโปรเจกต์:  Code.gs · Setup.gs · Index.html · Style.html · Icons.html · Client.html · appsscript.json
 * ขั้นตอน:  รัน setupAll() ใน Setup.gs หนึ่งครั้ง  →  Deploy > New deployment > Web app
 *
 * หมายเหตุ: ฟังก์ชันที่ลงท้ายด้วย _ เป็น private (เรียกจากหน้าเว็บไม่ได้)
 */

var APP_VERSION = '1.0.0';
var FAVICON_URL_ = 'https://mj1678.github.io/FireSafetyPlan/favicon.png';   // โฮสต์บน GitHub Pages (docs/favicon.png)
var TZ = 'Asia/Bangkok';

var SHEET = {
  CONFIG: 'Config', FLOORS: 'Floors', REVS: 'PlanRevisions', CATS: 'Categories',
  TYPES: 'ItemTypes', ICONS: 'Icons', MARKERS: 'Markers', USERS: 'Users',
  LOG: 'Log', SUMMARY: 'Summary', SHARES: 'ShareLinks'
};

/** โครงสร้างคอลัมน์ของแต่ละชีต  (อย่าสลับลำดับคอลัมน์ในชีต) */
var HEADERS = {
  Config: ['key', 'value', 'description'],
  Floors: ['id', 'name', 'group', 'order', 'fileId', 'width', 'height', 'rot', 'fine', 'iconScale', 'mPerUnit', 'visible', 'note', 'updatedAt', 'updatedBy'],
  PlanRevisions: ['id', 'floorId', 'fileId', 'width', 'height', 'note', 'uploadedAt', 'uploadedBy'],
  Categories: ['id', 'name', 'prefix', 'color', 'fields', 'order'],
  ItemTypes: ['id', 'category', 'name', 'iconId', 'size', 'color', 'attrs', 'active', 'order', 'hideLabel', 'hideFrame', 'desc', 'contents', 'labelColor'],
  Icons: ['id', 'name', 'fileId', 'createdAt', 'createdBy'],
  Markers: ['id', 'floorId', 'floorName', 'typeId', 'typeName', 'category', 'x', 'y', 'size', 'angle', 'code', 'label', 'status', 'serial', 'expire', 'note', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'hideLabel', 'contents', 'frame', 'color', 'labelColor', 'attrs'],
  Users: ['id', 'userKey', 'hint', 'displayName', 'role', 'salt', 'passHash', 'iter', 'active', 'mustChange', 'floors', 'expires', 'createdAt', 'createdBy', 'lastLogin', 'fails', 'lockUntil', 'ver'],
  ShareLinks: ['id', 'name', 'nonce', 'floors', 'cats', 'types', 'details', 'summary', 'notes', 'exportImg', 'expires', 'active', 'createdAt', 'createdBy', 'views', 'lastViewed', 'note'],
  Log: ['time', 'user', 'action', 'floorId', 'detail']
};

var DEFAULT_CONFIG = {
  appTitle: 'Fire Safety Plan Manager',
  projectName: '',
  siteName: '',
  footerText: 'Health, Safety & Environmental',   // ข้อความฟุตเตอร์ (เว้นว่าง = ซ่อนฟุตเตอร์)
  shareBaseUrl: 'https://mj1678.github.io/FireSafetyPlan/',   // ลิงก์ผู้ชมใช้ที่อยู่นี้เป็นฐาน (เว้นว่าง = ใช้ลิงก์ Apps Script)
  loginBgFileId: '',   // ไฟล์ภาพพื้นหลังหน้าล็อกอินใน Drive (ว่าง = ใช้พื้นหลังมาตรฐาน)
  loginBgDim: 45,      // ความเข้มของฟิลเตอร์มืดทับภาพ 0–80 (%)
  sessionHours: 12,
  rememberDays: 30,
  defaultIconUnits: 36,
  coverageRadiusM: 20,
  refreshSeconds: 60,
  plansFolderId: '',
  iconsFolderId: '',
  exportsFolderId: ''
};

var ROLE_RANK = { viewer: 1, editor: 2, admin: 3 };
var STATUS_LIST = ['planned', 'installed', 'inspect', 'broken', 'removed'];

/* =====================================================================
 *  Web app entry
 * ===================================================================*/
function doGet(e) {
  var cfg = getConfig_();
  var t = HtmlService.createTemplateFromFile('Index');
  // ลิงก์ผู้ชม: ?s=<token>  (ตรวจสอบสิทธิ์จริงทุกครั้งที่เรียก API ที่ฝั่งเซิร์ฟเวอร์)
  var share = (e && e.parameter && e.parameter.s) ? String(e.parameter.s).substring(0, 120).replace(/[^A-Za-z0-9._-]/g, '') : '';
  t.shareToken = share;
  var appUrl = ''; try { appUrl = ScriptApp.getService().getUrl() || ''; } catch (e2) { }
  t.appUrl = appUrl;
  t.embedded = !!(e && e.parameter && e.parameter.embed === '1');   // เปิดอยู่ในหน้า GitHub Pages (ใช้ตอนออกจากระบบ)
  var th = (e && e.parameter && e.parameter.theme) ? String(e.parameter.theme) : '';
  t.initTheme = (th === 'light' || th === 'dark') ? th : '';   // ธีมที่หน้า GitHub Pages ส่งมา (ใช้เมื่อเครื่องนี้ยังไม่มีค่าที่จำไว้)
  t.appTitle = String(cfg.appTitle || 'Fire Safety Plan Manager');
  t.footerText = String(cfg.footerText === undefined || cfg.footerText === null ? DEFAULT_CONFIG.footerText : cfg.footerText);   // ใช้กับหน้าล็อกอิน (ยังไม่มี bootstrap)
  var out = t.evaluate()
    .setTitle(cfg.appTitle || 'Fire Safety Plan Manager')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  // ไอคอนเว็บ (favicon) — ถ้าตั้งไม่ได้ให้ข้ามไป ไม่ให้หน้าเว็บล่ม
  try { out.setFaviconUrl(FAVICON_URL_); } catch (e3) { }
  return out;
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/* =====================================================================
 *  Low-level helpers
 * ===================================================================*/
/** เปิดสเปรดชีตครั้งเดียวต่อการรันหนึ่งครั้ง (openById ช้า) – setupAll ล้างค่านี้ด้วย resetSheetCache_() */
var SS_ = null, SH_ = {};
function resetSheetCache_() { SS_ = null; SH_ = {}; MIGRATED_ = {}; }
function ss_() {
  if (SS_) return SS_;
  var id = PropertiesService.getScriptProperties().getProperty('SS_ID');
  var ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (err) { ss = null; }
  }
  if (!ss) {
    try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (err2) { ss = null; }
  }
  if (!ss) throw new Error('ยังไม่ได้ตั้งค่า: กรุณารัน setupAll() ใน Setup.gs ก่อน');
  SS_ = ss;
  return ss;
}

var MIGRATED_ = {};
function sh_(name) {
  if (SH_[name]) return SH_[name];
  var s = ss_().getSheetByName(name);
  if (!s) throw new Error('ไม่พบชีต "' + name + '" – กรุณารัน setupAll() ใน Setup.gs');
  if (!MIGRATED_[name]) { migrateSheet_(s, name); MIGRATED_[name] = true; }
  SH_[name] = s;
  return s;
}

/** อัปเกรดชีตเวอร์ชันเก่าอัตโนมัติ: เพิ่มคอลัมน์ใหม่ท้ายตาราง (เช่น hideLabel) โดยไม่แตะข้อมูลเดิม */
function migrateSheet_(sh, name) {
  var H = HEADERS[name];
  if (sh.getMaxColumns() < H.length) sh.insertColumnsAfter(sh.getMaxColumns(), H.length - sh.getMaxColumns());
  var cur = sh.getRange(1, 1, 1, H.length).getValues()[0];
  var same = H.every(function (h, i) { return cur[i] === h; });
  if (same) return;
  var compatible = cur[0] === H[0] && cur.every(function (v, i) { return v === '' || v === H[i]; });
  if (compatible) sh.getRange(1, 1, 1, H.length).setValues([H]);
}

function now_() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss"); }
/** บวก 1 วินาทีให้เวลารูปแบบ yyyy-MM-ddTHH:mm:ss (คำนวณบนค่านาฬิกาตรงๆ ไม่ผ่านเขตเวลา) */
function tsPlus1_(t) {
  var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)$/.exec(String(t));
  if (!m) return String(t);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) + 1000).toISOString().substring(0, 19);
}
function uid_() { return Utilities.getUuid().replace(/-/g, '').substring(0, 10); }

function ensureRows_(sh, lastRowNeeded) {
  var max = sh.getMaxRows();
  if (max < lastRowNeeded) sh.insertRowsAfter(max, lastRowNeeded - max);
}

function normCell_(v, key) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, TZ, key === 'expire' ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ss");
  }
  return v;
}

function readTable_(name) {
  var sh = sh_(name);
  var H = HEADERS[name];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, H.length).getValues();
  var out = [];
  for (var i = 0; i < vals.length; i++) {
    var r = vals[i];
    if (r[0] === '' || r[0] === null || r[0] === undefined) continue;
    var o = {};
    for (var c = 0; c < H.length; c++) o[H[c]] = normCell_(r[c], H[c]);
    out.push(o);
  }
  return out;
}

function rowFromObj_(name, obj) {
  var H = HEADERS[name];
  return H.map(function (h) {
    var v = obj[h];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    return v;
  });
}

function appendRows_(name, objs) {
  if (!objs.length) return;
  var sh = sh_(name);
  var H = HEADERS[name];
  var start = Math.max(sh.getLastRow(), 1) + 1;
  ensureRows_(sh, start + objs.length - 1);
  sh.getRange(start, 1, objs.length, H.length).setValues(objs.map(function (o) { return rowFromObj_(name, o); }));
}

/** เขียนตารางใหม่ทั้งหมด (ใช้ตอนลบ/แก้จำนวนมาก) */
function rewriteTable_(name, objs) {
  var sh = sh_(name);
  var H = HEADERS[name];
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, H.length).clearContent();
  if (objs.length) {
    ensureRows_(sh, objs.length + 1);
    sh.getRange(2, 1, objs.length, H.length).setValues(objs.map(function (o) { return rowFromObj_(name, o); }));
  }
}

/** แถวที่ key (คอลัมน์แรก) ตรงกับ id  → เลขแถว หรือ -1 */
function findRow_(name, id) {
  var sh = sh_(name);
  var last = sh.getLastRow();
  if (last < 2) return -1;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function upsertRow_(name, obj) {
  var key = HEADERS[name][0];
  var row = findRow_(name, obj[key]);
  var H = HEADERS[name];
  if (row < 0) { appendRows_(name, [obj]); return; }
  sh_(name).getRange(row, 1, 1, H.length).setValues([rowFromObj_(name, obj)]);
}

function lock_() {
  var l = LockService.getScriptLock();
  l.waitLock(25000);
  return l;
}

function num_(v, d) {
  var n = parseFloat(v);
  return isFinite(n) ? n : (d === undefined ? 0 : d);
}
/** ซ่อนชื่อรายจุด: '' = ตามชนิด, '1' = ซ่อน, '0' = แสดง */
function hl_(v) { var t = String(v === undefined || v === null ? '' : v).toUpperCase(); return (t === '1' || t === 'TRUE') ? '1' : (t === '0' || t === 'FALSE') ? '0' : ''; }
/** รายการอุปกรณ์ภายใน เช่น ตู้ Fire Hose → ถังดับเพลิง/ขวาน/หัวฉีด: [{name, qty, typeId?, note?}] */
function parseContents_(v) {
  var arr = v;
  if (typeof v === 'string') { try { arr = JSON.parse(v || '[]'); } catch (e) { arr = []; } }
  if (!Array.isArray(arr)) return [];
  var out = [];
  arr.slice(0, 40).forEach(function (c) {
    if (!c || !str_(c.name, 80).trim()) return;
    var q = num_(c.qty, 1);
    out.push({ name: str_(c.name, 80).trim(), qty: Math.max(0, Math.min(9999, Math.round(q * 100) / 100)), typeId: str_(c.typeId, 40), note: str_(c.note, 120) });
  });
  return out;
}
/** ข้อมูลประจำจุด (แทนค่าของชนิดเฉพาะจุดนั้น) เช่น {"มีถังดับเพลิงในตู้":"ไม่มี"} · ว่าง/ไม่มี = ใช้ตามชนิด (คืน null) */
function parseAttrs_(v) {
  var o = v;
  if (typeof v === 'string') { if (!v) return null; try { o = JSON.parse(v); } catch (e) { return null; } }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  var out = {}, n = 0;
  Object.keys(o).forEach(function (k) {
    var key = str_(k, 40).trim(); if (!key || n >= 30) return;
    out[key] = str_(o[k], 120); n++;
  });
  return n ? out : null;
}
function color_(v) { return /^#[0-9a-fA-F]{6}$/.test(String(v || '')) ? String(v).toLowerCase() : ''; }
function bool_(v) { return v === true || String(v).toUpperCase() === 'TRUE' || v === 1 || v === '1'; }
function str_(v, max) { return String(v === undefined || v === null ? '' : v).substring(0, max || 300); }

/* =====================================================================
 *  Config / users / permissions
 * ===================================================================*/
function getConfig_() {
  var cfg = {};
  for (var k in DEFAULT_CONFIG) cfg[k] = DEFAULT_CONFIG[k];
  try {
    var rows = readTable_(SHEET.CONFIG);
    rows.forEach(function (r) { if (String(r.key).indexOf('pref.') !== 0) cfg[r.key] = r.value; });   // pref.* = ค่าส่วนตัวของผู้ใช้ ไม่ใช่ค่าระบบ
  } catch (e) { /* ยังไม่ setup */ }
  return cfg;
}

function setConfigValue_(key, value) {
  var rows = readTable_(SHEET.CONFIG);
  var found = rows.some(function (r) { return r.key === key; });
  if (found) {
    rows.forEach(function (r) { if (r.key === key) r.value = value; });
    rewriteTable_(SHEET.CONFIG, rows);
  } else {
    appendRows_(SHEET.CONFIG, [{ key: key, value: value, description: '' }]);
  }
}

/** ค่าส่วนตัวของผู้ใช้ (ตอนนี้มีเฉพาะธีม) เก็บในชีต Config เป็นแถว pref.<คีย์>.<รหัสผู้ใช้> */
var PREF_KEYS_ = { theme: { light: 1, dark: 1 } };
function getUserPrefs_(c) {
  var out = {};
  if (!c || c.share || !c.id) return out;
  try {
    var rows = readTable_(SHEET.CONFIG);
    Object.keys(PREF_KEYS_).forEach(function (k) {
      var key = 'pref.' + k + '.' + c.id;
      rows.forEach(function (r) { if (r.key === key && PREF_KEYS_[k][String(r.value)]) out[k] = String(r.value); });
    });
  } catch (e) { }
  return out;
}
function api_setPref_(key, value) {
  var c = ctx_();
  if (c.share || !c.id) throw new Error('ใช้ไม่ได้');
  if (!PREF_KEYS_[key] || !PREF_KEYS_[key][String(value)]) throw new Error('ค่าไม่ถูกต้อง');
  var lock = lock_();
  try { setConfigValue_('pref.' + key + '.' + c.id, String(value)); return { ok: true }; }
  finally { lock.releaseLock(); }
}

var LOG_MAX_ = 5000;   // เก็บประวัติล่าสุดไม่เกินจำนวนนี้ (ชีต Log ไม่โตไม่สิ้นสุด)
function log_(user, action, floorId, detail) {
  try {
    appendRows_(SHEET.LOG, [{ time: now_(), user: (user && (user.email || user.role)) || '', action: action, floorId: floorId || '', detail: str_(detail, 500) }]);
    // ตัดแถวเก่าเป็นครั้งคราว และเฉพาะตอนที่รันนี้ถือล็อกอยู่ (กันชนกับการเขียนของคนอื่น)
    if (Math.random() < 0.02 && LockService.getScriptLock().hasLock()) pruneLog_();
  } catch (e) { }
}
function pruneLog_() {
  var sh = sh_(SHEET.LOG), last = sh.getLastRow();
  var drop = (last - 1) - LOG_MAX_;
  if (drop > 500) sh.deleteRows(2, drop);
}

/** เลขเวอร์ชันของข้อมูลจุดติดตั้ง – เปลี่ยนทุกครั้งที่มีการแก้ (หน้าเว็บใช้ถามว่ามีของใหม่ไหมก่อนโหลดทั้งหมด) */
function markersVer_() { return PropertiesService.getScriptProperties().getProperty('MK_VER') || '0'; }
function bumpMarkersVer_() { try { PropertiesService.getScriptProperties().setProperty('MK_VER', Date.now() + '.' + uid_().substring(0, 4)); } catch (e) { } }

/* =====================================================================
 *  Drive helpers
 * ===================================================================*/
function folder_(kind) {
  var key = kind + 'FolderId';
  var cfg = getConfig_();
  var id = cfg[key];
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { }
  }
  var parentName = 'FirePlan - ' + (cfg.projectName || 'Project');
  var parent = DriveApp.createFolder(parentName + ' (' + kind + ')');
  setConfigValue_(key, parent.getId());
  return parent;
}

function parseDataUrl_(data) {
  var m = /^data:([a-zA-Z0-9\/+.\-]+);base64,(.*)$/.exec(String(data || ''));
  if (m) return { mime: m[1], b64: m[2] };
  return { mime: 'image/png', b64: String(data || '') };
}

function extForMime_(mime) {
  if (/jpe?g/.test(mime)) return 'jpg';
  if (/webp/.test(mime)) return 'webp';
  if (/svg/.test(mime)) return 'svg';
  return 'png';
}

function saveImage_(kind, baseName, dataUrl) {
  var p = parseDataUrl_(dataUrl);
  if (!p.b64 || p.b64.length < 100) throw new Error('ข้อมูลรูปภาพว่างหรือไม่ถูกต้อง');
  var okMime = kind === 'icons' ? /^image\/(png|jpe?g|webp|svg\+xml)$/ : /^image\/(png|jpe?g|webp)$/;
  if (!okMime.test(p.mime)) throw new Error('รองรับเฉพาะไฟล์ภาพ ' + (kind === 'icons' ? 'PNG, JPG, WebP หรือ SVG' : 'PNG, JPG หรือ WebP'));
  if (p.b64.length > 14 * 1024 * 1024) throw new Error('ไฟล์ภาพใหญ่เกินไป (>10MB) กรุณาลดความละเอียด');
  var safe = String(baseName).replace(/[\\\/:*?"<>|]/g, '_').substring(0, 80);
  var blob = Utilities.newBlob(Utilities.base64Decode(p.b64), p.mime, safe + '.' + extForMime_(p.mime));
  var file = folder_(kind).createFile(blob);
  return file.getId();
}

function fileToDataUrl_(fileId) {
  var blob = DriveApp.getFileById(fileId).getBlob();
  return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

function trashFile_(fileId) {
  try { if (fileId) DriveApp.getFileById(fileId).setTrashed(true); } catch (e) { }
}

/* =====================================================================
 *  Data getters
 * ===================================================================*/
function getFloors_() {
  return readTable_(SHEET.FLOORS).map(function (f) {
    return {
      id: f.id, name: str_(f.name), group: str_(f.group), order: num_(f.order),
      fileId: f.fileId, width: num_(f.width), height: num_(f.height),
      rot: num_(f.rot), fine: num_(f.fine), iconScale: num_(f.iconScale, 1) || 1,
      mPerUnit: f.mPerUnit === '' ? 0 : num_(f.mPerUnit), visible: f.visible === '' ? true : bool_(f.visible),
      note: str_(f.note, 500), updatedAt: f.updatedAt, updatedBy: f.updatedBy
    };
  }).sort(function (a, b) { return a.order - b.order; });
}

function getCats_() {
  return readTable_(SHEET.CATS).map(function (c) {
    var fields = [];
    try { fields = JSON.parse(c.fields || '[]'); } catch (e) { }
    return { id: c.id, name: c.name, prefix: c.prefix, color: c.color, fields: fields, order: num_(c.order) };
  }).sort(function (a, b) { return a.order - b.order; });
}

function getTypes_() {
  return readTable_(SHEET.TYPES).map(function (t) {
    var attrs = {};
    try { attrs = JSON.parse(t.attrs || '{}'); } catch (e) { }
    return {
      id: t.id, category: t.category, name: t.name, iconId: t.iconId, size: num_(t.size, 36),
      color: t.color, attrs: attrs, active: t.active === '' ? true : bool_(t.active), order: num_(t.order),
      hideLabel: bool_(t.hideLabel), hideFrame: bool_(t.hideFrame), labelColor: color_(t.labelColor), desc: str_(t.desc, 500),
      contents: parseContents_(t.contents)
    };
  }).sort(function (a, b) { return a.order - b.order; });
}

function getMarkers_() {
  return readTable_(SHEET.MARKERS).map(function (m) {
    return {
      id: m.id, floorId: m.floorId, typeId: m.typeId, x: num_(m.x), y: num_(m.y),
      size: m.size === '' ? 0 : num_(m.size), angle: num_(m.angle),
      code: str_(m.code, 60), label: str_(m.label, 120), status: str_(m.status, 20) || 'installed',
      serial: str_(m.serial, 80), expire: str_(m.expire, 20), note: str_(m.note, 500),
      hideLabel: hl_(m.hideLabel), frame: hl_(m.frame), color: color_(m.color), labelColor: color_(m.labelColor),
      contents: m.contents === '' || m.contents === undefined ? null : parseContents_(m.contents),
      attrs: parseAttrs_(m.attrs),
      updatedAt: m.updatedAt
    };
  });
}

/** onlyIds: ถ้าส่งมา อ่านไฟล์จาก Drive เฉพาะไอคอนที่อยู่ในรายการ (อ่านทุกไฟล์ช้า) */
function getCustomIcons_(onlyIds) {
  return readTable_(SHEET.ICONS).filter(function (ic) { return !onlyIds || onlyIds[ic.id]; }).map(function (ic) {
    var url = '';
    try { url = fileToDataUrl_(ic.fileId); } catch (e) { url = ''; }
    return { id: ic.id, name: ic.name, dataUrl: url };
  });
}

/* =====================================================================
 *  API  (เรียกจากหน้าเว็บด้วย google.script.run)
 * ===================================================================*/
function scopedFloors_() {
  var c = ctx_();
  return getFloors_().filter(function (f) {
    if (!floorAllowed_(f.id)) return false;
    if (c.share && !f.visible) return false;
    return true;
  });
}

function scopedCats_() {
  var c = ctx_(), sc = c.scope;
  var cats = getCats_();
  if (!sc || !sc.cats) return cats;
  return cats.filter(function (x) { return sc.cats[x.id] === true; });
}

function typeAllowed_(t) {
  var sc = ctx_().scope;
  if (!sc) return true;
  if (sc.types && sc.types[t.id] !== true) return false;
  if (sc.cats && sc.cats[t.category] !== true) return false;
  return true;
}

function scopedTypes_() {
  var c = ctx_();
  var perms = c.perms;
  return getTypes_().filter(typeAllowed_).map(function (t) {
    if (perms && !perms.details) { t.contents = []; t.desc = ''; t.attrs = {}; }
    return t;
  });
}

function scopedMarkers_(onlyFloorId) {
  var c = ctx_(), perms = c.perms;
  var typeOk = {};
  getTypes_().forEach(function (t) { typeOk[t.id] = typeAllowed_(t); });
  return getMarkers_().filter(function (m) {
    if (onlyFloorId && m.floorId !== onlyFloorId) return false;
    return floorAllowed_(m.floorId) && typeOk[m.typeId] === true;
  }).map(function (m) {
    if (perms && !perms.notes) { m.note = ''; m.serial = ''; m.expire = ''; m.status = 'installed'; }
    if (perms && !perms.details) { m.contents = null; m.attrs = null; }
    return m;
  });
}

function publicConfig_(cfg) {
  var c = ctx_();
  if (c.role === 'admin') return cfg;
  var out = {};
  ['appTitle', 'projectName', 'siteName', 'footerText', 'defaultIconUnits', 'coverageRadiusM', 'refreshSeconds'].forEach(function (k) { out[k] = cfg[k]; });
  return out;
}

function api_bootstrap_() {
  var c = ctx_();
  var mver = markersVer_();   // อ่านก่อนอ่านจุด: ถ้ามีคนบันทึกระหว่างนี้ รอบโพลถัดไปจะเห็นว่าเลขเปลี่ยนแล้วโหลดใหม่
  var types = scopedTypes_();
  var used = {};
  types.forEach(function (t) { used[t.iconId] = true; });
  var icons = getCustomIcons_(c.scope ? used : null);
  if (c.share) { try { touchShare_(c.shareId); } catch (e) { } }
  return {
    version: APP_VERSION,
    user: publicCtx_(c),
    cfg: publicConfig_(getConfig_()),
    prefs: getUserPrefs_(c),
    floors: scopedFloors_(),
    cats: scopedCats_(),
    types: types,
    icons: icons,
    markers: scopedMarkers_(),
    mver: mver,
    webAppUrl: (c.role === 'admin') ? (function () { try { return ScriptApp.getService().getUrl(); } catch (e) { return ''; } })() : ''
  };
}

function api_getMarkers_() {
  return scopedMarkers_();
}

/** โพลแบบประหยัด: ถ้าเลขเวอร์ชันที่หน้าเว็บมีตรงกับปัจจุบัน ไม่ต้องส่งจุดทั้งหมด (ส่ง sinceVer ว่าง = ขอทั้งหมด) */
function api_pollMarkers_(sinceVer) {
  var ver = markersVer_();
  if (sinceVer && String(sinceVer) === ver) return { ver: ver, same: true };
  return { ver: ver, list: scopedMarkers_() };
}

function api_getFloorMarkers_(floorId) {
  if (!floorAllowed_(floorId)) return [];
  return scopedMarkers_(floorId);
}

/** ส่งรูปแปลนเฉพาะไฟล์ที่เป็นแปลนของชั้น/เวอร์ชันแปลนในระบบ และอยู่ในขอบเขตสิทธิ์ผู้ใช้ */
function api_getPlanImage_(fileId) {
  if (!fileId) throw new Error('ไม่มีไฟล์แปลน');
  var fl = readTable_(SHEET.FLOORS).filter(function (f) { return f.fileId === fileId; })[0];
  var floorId = fl ? fl.id : '';
  if (!fl) {
    var rv = readTable_(SHEET.REVS).filter(function (r) { return r.fileId === fileId; })[0];
    if (rv) floorId = rv.floorId;
  }
  if (!floorId) throw new Error('ไม่พบไฟล์แปลน');
  if (!floorAllowed_(floorId)) throw new Error('ไม่มีสิทธิ์ดูแปลนนี้');
  return fileToDataUrl_(fileId);
}

/* ---------- Markers ---------- */
function normMarker_(m, floorMap, typeMap, catMap, user, existing) {
  var type = typeMap[m.typeId];
  if (!type) throw new Error('ไม่พบชนิดอุปกรณ์: ' + m.typeId);
  var floor = floorMap[m.floorId];
  if (!floor) throw new Error('ไม่พบชั้น: ' + m.floorId);
  var ts = now_();
  var x = Math.min(1.5, Math.max(-0.5, num_(m.x)));
  var y = Math.min(1.5, Math.max(-0.5, num_(m.y)));
  return {
    id: str_(m.id, 40),
    floorId: m.floorId, floorName: floor.name,
    typeId: m.typeId, typeName: type.name, category: type.category,
    x: Math.round(x * 100000) / 100000, y: Math.round(y * 100000) / 100000,
    size: m.size ? num_(m.size) : '', angle: Math.round(num_(m.angle) * 10) / 10,
    code: str_(m.code, 60), label: str_(m.label, 120),
    status: STATUS_LIST.indexOf(m.status) >= 0 ? m.status : 'installed',
    serial: str_(m.serial, 80), expire: str_(m.expire, 20), note: str_(m.note, 500),
    hideLabel: hl_(m.hideLabel), frame: hl_(m.frame), color: color_(m.color), labelColor: color_(m.labelColor),
    contents: (m.contents === null || m.contents === undefined || m.contents === '') ? '' : JSON.stringify(parseContents_(m.contents)),
    attrs: (function () { var a = parseAttrs_(m.attrs); return a ? JSON.stringify(a) : ''; })(),
    createdAt: existing ? existing.createdAt : ts, createdBy: existing ? existing.createdBy : (user.email || user.role),
    updatedAt: ts, updatedBy: user.email || user.role
  };
}

/**
 * บันทึกการเปลี่ยนแปลงจุดติดตั้ง
 * @param {string} floorId  ชั้นที่แก้ไข (ใช้บันทึก log)
 * @param {Array}  upserts  รายการ marker ที่เพิ่ม/แก้ไข
 * @param {Array}  deletes  รายการ id ที่ลบ
 */
function api_saveMarkers_(floorId, upserts, deletes) {
  var user = requireRole_('editor');
  upserts = upserts || []; deletes = deletes || [];
  if (upserts.length + deletes.length > 5000) throw new Error('ส่งข้อมูลครั้งละมากเกินไป');
  upserts.forEach(function (m) { if (!floorAllowed_(m.floorId)) throw new Error('ไม่มีสิทธิ์แก้ไขชั้นนี้'); });
  var lock = lock_();
  try {
    var floorMap = {}, typeMap = {}, catMap = {};
    getFloors_().forEach(function (f) { floorMap[f.id] = f; });
    getTypes_().forEach(function (t) { typeMap[t.id] = t; });
    getCats_().forEach(function (c) { catMap[c.id] = c; });

    var sh = sh_(SHEET.MARKERS);
    var H = HEADERS.Markers;
    var last = sh.getLastRow();
    var all = last > 1 ? sh.getRange(2, 1, last - 1, H.length).getValues() : [];
    var index = {};
    all.forEach(function (r, i) { index[String(r[0])] = i; });

    var delSet = {};
    deletes.forEach(function (id) { delSet[String(id)] = true; });
    if (ctx_().scope) {  // ผู้ใช้ที่จำกัดชั้น: ลบ/แก้ได้เฉพาะจุดในชั้นที่มีสิทธิ์
      var fi = H.indexOf('floorId');
      Object.keys(delSet).forEach(function (id) { var i = index[id]; if (i !== undefined && !floorAllowed_(String(all[i][fi]))) delete delSet[id]; });
      upserts.forEach(function (m) { var i = index[String(m.id)]; if (i !== undefined && !floorAllowed_(String(all[i][fi]))) throw new Error('ไม่มีสิทธิ์แก้ไขจุดนี้'); });
    }

    var newRows = [];
    var changedRows = {};   // arrayIndex -> row
    var skipped = [], conflicts = [], stamps = {}, seen = {};
    var atCol = H.indexOf('updatedAt');
    upserts.forEach(function (m) {
      var id = str_(m.id, 40);
      if (!id) { skipped.push({ id: '', reason: 'ไม่มีรหัสจุด' }); return; }
      if (delSet[id] || seen[id]) return;
      seen[id] = true;
      var i = index[id];
      var existing = null;
      var base = str_(m.baseAt, 25);   // เวลาแก้ล่าสุดของจุดนี้ตามที่หน้าเว็บของผู้แก้เห็น (ว่าง = จุดใหม่ที่เพิ่งสร้าง)
      if (i !== undefined) {
        var curAt = String(normCell_(all[i][atCol], 'updatedAt') || '');
        if (base && curAt && base !== curAt) { conflicts.push(id); return; }   // มีคนอื่นแก้ไปก่อน → ไม่เขียนทับ
        existing = { createdAt: all[i][H.indexOf('createdAt')], createdBy: all[i][H.indexOf('createdBy')] };
      } else if (base) { conflicts.push(id); return; }   // จุดนี้ถูกคนอื่นลบไปแล้ว → ไม่ให้กลับมา
      var nm;
      try { nm = normMarker_(m, floorMap, typeMap, catMap, user, existing); }
      catch (e) { skipped.push({ id: id, reason: String(e.message || e) }); return; }   // จุดเดียวเสียต้องไม่ทำให้ทั้งชุดบันทึกไม่ได้
      if (i !== undefined) {   // เวลาแก้ไขต้องเดินหน้าเสมอ (ความละเอียดระดับวินาที: ถ้าแก้ซ้อนในวินาทีเดียวกัน ให้ขยับไป +1 วินาที) ไม่งั้นตรวจชนกันไม่เจอ
        var prevAt = String(normCell_(all[i][atCol], 'updatedAt') || '');
        if (prevAt && nm.updatedAt <= prevAt) nm.updatedAt = tsPlus1_(prevAt);
      }
      var row = rowFromObj_(SHEET.MARKERS, nm);
      stamps[id] = nm.updatedAt;
      if (i !== undefined) { all[i] = row; changedRows[i] = row; } else { newRows.push(row); }
    });

    var delIdx = [];
    all.forEach(function (r, i) { if (delSet[String(r[0])]) delIdx.push(i); });

    var work = Object.keys(changedRows).length + delIdx.length;
    if (work <= 12) {
      // เขียนทีละแถว (เร็วเมื่อแก้น้อย)
      Object.keys(changedRows).forEach(function (k) {
        sh.getRange(Number(k) + 2, 1, 1, H.length).setValues([changedRows[k]]);
      });
      delIdx.sort(function (a, b) { return b - a; }).forEach(function (i) { sh.deleteRow(i + 2); });
      if (newRows.length) {
        var start = Math.max(sh.getLastRow(), 1) + 1;
        ensureRows_(sh, start + newRows.length - 1);
        sh.getRange(start, 1, newRows.length, H.length).setValues(newRows);
      }
    } else {
      // เขียนทับทั้งตาราง
      var keep = all.filter(function (r, i) { return delIdx.indexOf(i) < 0; }).concat(newRows);
      if (last > 1) sh.getRange(2, 1, last - 1, H.length).clearContent();
      if (keep.length) {
        ensureRows_(sh, keep.length + 1);
        sh.getRange(2, 1, keep.length, H.length).setValues(keep);
      }
    }
    if (newRows.length || work) bumpMarkersVer_();
    log_(user, 'markers', floorId, '+' + newRows.length + ' ~' + Object.keys(changedRows).length + ' -' + delIdx.length + (conflicts.length ? ' !' + conflicts.length : '') + (skipped.length ? ' ?' + skipped.length : ''));
    return { ok: true, updatedAt: now_(), added: newRows.length, changed: Object.keys(changedRows).length, deleted: delIdx.length, skipped: skipped, conflicts: conflicts, stamps: stamps };
  } finally { lock.releaseLock(); }
}

/* ---------- Floors ---------- */
function api_addFloor_(p) {
  var user = requireRole_('editor'); requireUnscoped_();
  var id = 'f_' + uid_();
  var name = str_(p.name, 80) || id;
  var fileId = saveImage_('plans', name + '_' + id, p.image);   // อัปโหลดไฟล์ใหญ่ก่อนล็อก ไม่ขวางผู้แก้ไขคนอื่น
  var lock = null;
  try {
    lock = lock_();
    var floors = getFloors_();
    var order = floors.length ? Math.max.apply(null, floors.map(function (f) { return f.order; })) + 1 : 1;
    var f = {
      id: id, name: name, group: str_(p.group, 80), order: order, fileId: fileId,
      width: num_(p.width), height: num_(p.height), rot: ((Math.round(num_(p.rot) / 90) * 90) % 360 + 360) % 360,
      fine: 0, iconScale: 1, mPerUnit: '', visible: true, note: '', updatedAt: now_(), updatedBy: user.email || user.role
    };
    appendRows_(SHEET.FLOORS, [f]);
    appendRows_(SHEET.REVS, [{ id: 'r_' + uid_(), floorId: id, fileId: fileId, width: f.width, height: f.height, note: 'แปลนแรก', uploadedAt: now_(), uploadedBy: user.email || user.role }]);
    log_(user, 'addFloor', id, name);
    return getFloors_().filter(function (x) { return x.id === id; })[0];
  } catch (e) { trashFile_(fileId); throw e; }
  finally { if (lock) lock.releaseLock(); }
}

function api_updateFloor_(id, patch) {
  var user = requireRole_('editor'); requireFloor_(id);
  var lock = lock_();
  try {
    var floors = readTable_(SHEET.FLOORS);
    var f = floors.filter(function (x) { return x.id === id; })[0];
    if (!f) throw new Error('ไม่พบชั้น');
    var oldName = f.name;
    var allowed = ['name', 'group', 'rot', 'fine', 'iconScale', 'mPerUnit', 'visible', 'note'];
    allowed.forEach(function (k) {
      if (patch[k] === undefined) return;
      var v = patch[k];
      if (k === 'name') v = str_(v, 80) || oldName;
      else if (k === 'group') v = str_(v, 80);
      else if (k === 'note') v = str_(v, 500);
      else if (k === 'rot') v = ((Math.round(num_(v) / 90) * 90) % 360 + 360) % 360;
      else if (k === 'fine') v = Math.max(-180, Math.min(180, num_(v)));
      else if (k === 'iconScale') v = Math.max(0.2, Math.min(5, num_(v, 1)));
      else if (k === 'mPerUnit') v = v === '' || v === null ? '' : Math.max(0, num_(v));
      else if (k === 'visible') v = !!v;
      f[k] = v;
    });
    f.updatedAt = now_(); f.updatedBy = user.email || user.role;
    upsertRow_(SHEET.FLOORS, f);
    if (patch.name !== undefined && f.name !== oldName) renameInMarkers_('floorId', id, 'floorName', f.name);
    return getFloors_().filter(function (x) { return x.id === id; })[0];
  } finally { lock.releaseLock(); }
}

function renameInMarkers_(keyCol, keyVal, nameCol, newName) {
  var sh = sh_(SHEET.MARKERS);
  var last = sh.getLastRow();
  if (last < 2) return;
  var H = HEADERS.Markers;
  var kc = H.indexOf(keyCol), nc = H.indexOf(nameCol);
  var data = sh.getRange(2, 1, last - 1, H.length).getValues();
  var changed = false;
  data.forEach(function (r) { if (String(r[kc]) === String(keyVal) && r[nc] !== newName) { r[nc] = newName; changed = true; } });
  if (changed) { sh.getRange(2, 1, last - 1, H.length).setValues(data); bumpMarkersVer_(); }
}

function api_reorderFloors_(ids) {
  var user = requireRole_('editor'); requireUnscoped_();
  var lock = lock_();
  try {
    var floors = readTable_(SHEET.FLOORS);
    var pos = {};
    ids.forEach(function (id, i) { pos[id] = i + 1; });
    floors.forEach(function (f) { if (pos[f.id]) f.order = pos[f.id]; });
    rewriteTable_(SHEET.FLOORS, floors);
    log_(user, 'reorderFloors', '', ids.join(','));
    return getFloors_();
  } finally { lock.releaseLock(); }
}

function api_deleteFloor_(id) {
  var user = requireRole_('admin');
  var lock = lock_();
  try {
    var floors = readTable_(SHEET.FLOORS);
    var f = floors.filter(function (x) { return x.id === id; })[0];
    if (!f) throw new Error('ไม่พบชั้น');
    rewriteTable_(SHEET.MARKERS, readTable_(SHEET.MARKERS).filter(function (m) { return m.floorId !== id; }));
    var revs = readTable_(SHEET.REVS);
    revs.filter(function (r) { return r.floorId === id; }).forEach(function (r) { trashFile_(r.fileId); });
    rewriteTable_(SHEET.REVS, revs.filter(function (r) { return r.floorId !== id; }));
    rewriteTable_(SHEET.FLOORS, floors.filter(function (x) { return x.id !== id; }));
    dropFromScopes_('floors', id);   // ลิงก์ผู้ชม/บัญชีที่จำกัดชั้นนี้: เอาออก และปิดทิ้งถ้าขอบเขตว่าง (ไม่ให้สิทธิ์ขยายเป็นทุกชั้น)
    bumpMarkersVer_();
    log_(user, 'deleteFloor', id, f.name);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** เปลี่ยนไฟล์แปลน (แปลนอัปเดต) – จุดติดตั้งยังอยู่ตามพิกัดสัดส่วนเดิม */
function api_replacePlan_(floorId, p) {
  var user = requireRole_('editor'); requireFloor_(floorId);
  var f0 = readTable_(SHEET.FLOORS).filter(function (x) { return x.id === floorId; })[0];
  if (!f0) throw new Error('ไม่พบชั้น');
  var fileId = saveImage_('plans', f0.name + '_' + uid_(), p.image);   // อัปโหลดก่อนล็อก
  var lock = null;
  try {
    lock = lock_();
    var floors = readTable_(SHEET.FLOORS);
    var f = floors.filter(function (x) { return x.id === floorId; })[0];
    if (!f) throw new Error('ไม่พบชั้น');
    f.fileId = fileId; f.width = num_(p.width); f.height = num_(p.height);
    f.updatedAt = now_(); f.updatedBy = user.email || user.role;
    upsertRow_(SHEET.FLOORS, f);
    appendRows_(SHEET.REVS, [{ id: 'r_' + uid_(), floorId: floorId, fileId: fileId, width: f.width, height: f.height, note: str_(p.note, 200) || 'อัปเดตแปลน', uploadedAt: now_(), uploadedBy: user.email || user.role }]);
    log_(user, 'replacePlan', floorId, p.note || '');
    return getFloors_().filter(function (x) { return x.id === floorId; })[0];
  } catch (e) { trashFile_(fileId); throw e; }
  finally { if (lock) lock.releaseLock(); }
}

function api_listRevisions_(floorId) {
  requireRole_('editor'); requireFloor_(floorId);
  return readTable_(SHEET.REVS).filter(function (r) { return r.floorId === floorId; })
    .map(function (r) { return { id: r.id, fileId: r.fileId, width: num_(r.width), height: num_(r.height), note: r.note, uploadedAt: r.uploadedAt, uploadedBy: r.uploadedBy }; })
    .sort(function (a, b) { return a.uploadedAt < b.uploadedAt ? 1 : -1; });
}

function api_restoreRevision_(floorId, revId) {
  var user = requireRole_('editor'); requireFloor_(floorId);
  var lock = lock_();
  try {
    var rev = readTable_(SHEET.REVS).filter(function (r) { return r.id === revId && r.floorId === floorId; })[0];
    if (!rev) throw new Error('ไม่พบเวอร์ชันแปลน');
    var floors = readTable_(SHEET.FLOORS);
    var f = floors.filter(function (x) { return x.id === floorId; })[0];
    f.fileId = rev.fileId; f.width = rev.width; f.height = rev.height;
    f.updatedAt = now_(); f.updatedBy = user.email || user.role;
    upsertRow_(SHEET.FLOORS, f);
    log_(user, 'restoreRevision', floorId, revId);
    return getFloors_().filter(function (x) { return x.id === floorId; })[0];
  } finally { lock.releaseLock(); }
}

/* ---------- Categories / Types ---------- */
function api_saveCategory_(c) {
  var user = requireRole_('admin');
  var lock = lock_();
  try {
    var cats = readTable_(SHEET.CATS);
    var id = c.id ? String(c.id) : 'c_' + uid_();
    var old = cats.filter(function (x) { return x.id === id; })[0];
    var prefix = str_(c.prefix, 6).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'XX';
    var row = {
      id: id, name: str_(c.name, 60) || id, prefix: prefix, color: /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color : '#2563eb',
      fields: JSON.stringify((c.fields || []).map(function (s) { return str_(s, 40); }).filter(Boolean).slice(0, 12)),
      order: c.order !== undefined ? num_(c.order) : (old ? num_(old.order) : cats.length + 1)
    };
    upsertRow_(SHEET.CATS, row);
    if (old && old.name !== row.name) { /* หมวดไม่มี denorm ชื่อ */ }
    bumpMarkersVer_();
    log_(user, 'saveCategory', '', id);
    return getCats_();
  } finally { lock.releaseLock(); }
}

function api_deleteCategory_(id) {
  var user = requireRole_('admin');
  var lock = lock_();
  try {
    if (getTypes_().some(function (t) { return t.category === id; })) throw new Error('ยังมีชนิดอุปกรณ์ในหมวดนี้ – ลบหรือย้ายชนิดก่อน');
    rewriteTable_(SHEET.CATS, readTable_(SHEET.CATS).filter(function (c) { return c.id !== id; }));
    dropFromScopes_('cats', id);
    bumpMarkersVer_();
    log_(user, 'deleteCategory', '', id);
    return getCats_();
  } finally { lock.releaseLock(); }
}

function api_saveType_(t) {
  var user = requireRole_('editor'); requireUnscoped_();
  var lock = lock_();
  try {
    var types = readTable_(SHEET.TYPES);
    var cats = getCats_();
    if (!cats.some(function (c) { return c.id === t.category; })) throw new Error('หมวดหมู่ไม่ถูกต้อง');
    var id = t.id ? String(t.id) : 't_' + uid_();
    var old = types.filter(function (x) { return x.id === id; })[0];
    var attrs = {};
    Object.keys(t.attrs || {}).forEach(function (k) { attrs[str_(k, 40)] = str_(t.attrs[k], 120); });
    var row = {
      id: id, category: t.category, name: str_(t.name, 100) || 'ไม่มีชื่อ', iconId: str_(t.iconId, 60),
      size: Math.max(6, Math.min(400, num_(t.size, 36))), color: /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : '',
      attrs: JSON.stringify(attrs), active: t.active === undefined ? true : !!t.active, hideLabel: !!t.hideLabel, hideFrame: !!t.hideFrame, labelColor: color_(t.labelColor),
      desc: str_(t.desc, 500), contents: JSON.stringify(parseContents_(t.contents)),
      order: t.order !== undefined ? num_(t.order) : (old ? num_(old.order) : types.length + 1)
    };
    upsertRow_(SHEET.TYPES, row);
    if (old && old.name !== row.name) renameInMarkers_('typeId', id, 'typeName', row.name);
    if (old && old.category !== row.category) renameInMarkers_('typeId', id, 'category', row.category);
    bumpMarkersVer_();
    log_(user, 'saveType', '', id + ' ' + row.name);
    return getTypes_();
  } finally { lock.releaseLock(); }
}

function api_deleteType_(id, replaceWithId) {
  var user = requireRole_('admin');
  var lock = lock_();
  try {
    var types = getTypes_();
    var markers = readTable_(SHEET.MARKERS);
    var used = markers.filter(function (m) { return m.typeId === id; });
    if (used.length) {
      var rep = types.filter(function (x) { return x.id === replaceWithId && x.id !== id; })[0];
      if (!rep) throw new Error('มีจุดติดตั้งใช้ชนิดนี้อยู่ ' + used.length + ' จุด – เลือกชนิดที่จะย้ายไปแทน');
      used.forEach(function (m) { m.typeId = rep.id; m.typeName = rep.name; m.category = rep.category; });
      rewriteTable_(SHEET.MARKERS, markers);
    }
    rewriteTable_(SHEET.TYPES, readTable_(SHEET.TYPES).filter(function (x) { return x.id !== id; }));
    dropFromScopes_('types', id);
    bumpMarkersVer_();
    log_(user, 'deleteType', '', id);
    return getTypes_();
  } finally { lock.releaseLock(); }
}

/* ---------- Icons ---------- */
function api_addIcon_(name, dataUrl) {
  var user = requireRole_('editor'); requireUnscoped_();
  var lock = lock_();
  try {
    var id = 'i_' + uid_();
    var fileId = saveImage_('icons', (name || 'icon') + '_' + id, dataUrl);
    var row = { id: id, name: str_(name, 60) || 'ไอคอนใหม่', fileId: fileId, createdAt: now_(), createdBy: user.email || user.role };
    appendRows_(SHEET.ICONS, [row]);
    log_(user, 'addIcon', '', id);
    return { id: id, name: row.name, dataUrl: fileToDataUrl_(fileId) };
  } finally { lock.releaseLock(); }
}

/** เปลี่ยนภาพของไอคอนเดิม (คงรหัสไอคอนไว้ → ชนิด/จุดที่ใช้ไอคอนนี้เปลี่ยนตามทั้งหมด)
 *  ไอคอนที่ฝังมากับแอป (รหัสขึ้นต้น b_) แก้ได้โดยบันทึกเป็นแถวทับใน Icons – คืนค่าเดิมด้วย api_restoreIcon */
function api_replaceIcon_(id, name, dataUrl) {
  var user = requireRole_('editor'); requireUnscoped_();
  id = str_(id, 80);
  if (!/^[A-Za-z0-9_]+$/.test(id)) throw new Error('รหัสไอคอนไม่ถูกต้อง');
  var lock = lock_();
  try {
    var icons = readTable_(SHEET.ICONS);
    var ic = icons.filter(function (x) { return x.id === id; })[0];
    if (!ic && id.indexOf('b_') !== 0) throw new Error('ไม่พบไอคอน');
    var fileId = saveImage_('icons', (name || (ic && ic.name) || 'icon') + '_' + id, dataUrl);
    var nm = str_(name, 60) || (ic ? ic.name : id);
    if (ic) {
      var old = ic.fileId; ic.fileId = fileId; ic.name = nm;
      rewriteTable_(SHEET.ICONS, icons);
      try { if (old) trashFile_(old); } catch (e) { }
    } else {
      appendRows_(SHEET.ICONS, [{ id: id, name: nm, fileId: fileId, createdAt: now_(), createdBy: user.email || user.role }]);
    }
    log_(user, 'replaceIcon', '', id);
    return { id: id, name: nm, dataUrl: fileToDataUrl_(fileId) };
  } finally { lock.releaseLock(); }
}

/** คืนค่าไอคอนที่ฝังมากับแอปให้เป็นภาพเดิม (ลบแถวที่ทับไว้) */
function api_restoreIcon_(id) {
  var user = requireRole_('editor'); requireUnscoped_();
  id = str_(id, 80);
  if (id.indexOf('b_') !== 0) throw new Error('คืนค่าเดิมได้เฉพาะไอคอนที่ฝังมากับแอป');
  var lock = lock_();
  try {
    var icons = readTable_(SHEET.ICONS);
    var ic = icons.filter(function (x) { return x.id === id; })[0];
    if (ic) { try { trashFile_(ic.fileId); } catch (e) { } rewriteTable_(SHEET.ICONS, icons.filter(function (x) { return x.id !== id; })); }
    log_(user, 'restoreIcon', '', id);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

function api_deleteIcon_(id) {
  var user = requireRole_('admin');
  var lock = lock_();
  try {
    if (getTypes_().some(function (t) { return t.iconId === id; })) throw new Error('มีชนิดอุปกรณ์ใช้ไอคอนนี้อยู่ – ใช้ "เปลี่ยนภาพ" แทนการลบ');
    var icons = readTable_(SHEET.ICONS);
    var ic = icons.filter(function (x) { return x.id === id; })[0];
    if (ic) trashFile_(ic.fileId);
    rewriteTable_(SHEET.ICONS, icons.filter(function (x) { return x.id !== id; }));
    log_(user, 'deleteIcon', '', id);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ---------- Config / users ---------- */
function api_saveConfig_(obj) {
  var user = requireRole_('admin');
  var lock = lock_();
  try {
    var allow = ['appTitle', 'projectName', 'siteName', 'footerText', 'shareBaseUrl', 'loginBgDim', 'defaultIconUnits', 'coverageRadiusM', 'refreshSeconds', 'sessionHours', 'rememberDays'];
    allow.forEach(function (k) {
      if (obj[k] === undefined) return;
      var v = obj[k];
      if (k === 'sessionHours') v = Math.max(1, Math.min(168, num_(v, 12)));
      if (k === 'rememberDays') v = Math.max(1, Math.min(365, num_(v, 30)));
      if (k === 'shareBaseUrl') {
        v = str_(v, 200).replace(/^\s+|\s+$/g, '');
        if (v && !/^https:\/\/[A-Za-z0-9.-]+(:\d+)?(\/[^\s"'<>]*)?$/.test(v)) throw new Error('ที่อยู่ลิงก์ผู้ชมต้องขึ้นต้นด้วย https:// และเป็นที่อยู่เว็บที่ถูกต้อง');
        setConfigValue_(k, v); return;
      }
      if (k === 'loginBgDim') v = Math.max(0, Math.min(80, Math.round(num_(v, 45))));
      setConfigValue_(k, typeof v === 'number' ? v : (k === 'footerText' ? str_(v, 80).replace(/^\s+|\s+$/g, '') : str_(v, 200)));
    });
    log_(user, 'saveConfig', '', Object.keys(obj).join(','));
    return getConfig_();
  } finally { lock.releaseLock(); }
}

/* ---------- ภาพพื้นหลังหน้าล็อกอิน (admin ตั้งค่า, เก็บใน Drive) ---------- */
function api_setLoginBg_(dataUrl) {
  var user = requireRole_('admin');
  var p = parseDataUrl_(dataUrl);
  if (!/^image\/(jpeg|png|webp)$/.test(p.mime)) throw new Error('รองรับเฉพาะไฟล์ภาพ JPG, PNG หรือ WebP');
  if (p.b64.length > 6 * 1024 * 1024) throw new Error('ภาพใหญ่เกินไป กรุณาลดขนาดภาพก่อนอัปโหลด');
  var lock = lock_();
  try {
    var old = getConfig_().loginBgFileId;
    var id = saveImage_('loginbg', 'login-background', dataUrl);
    setConfigValue_('loginBgFileId', id);
    if (old) trashFile_(old);
    log_(user, 'setLoginBg', '', id);
    return { dataUrl: fileToDataUrl_(id), cfg: getConfig_() };
  } finally { lock.releaseLock(); }
}

function api_clearLoginBg_() {
  var user = requireRole_('admin');
  var lock = lock_();
  try {
    var old = getConfig_().loginBgFileId;
    setConfigValue_('loginBgFileId', '');
    if (old) trashFile_(old);
    log_(user, 'clearLoginBg', '', '');
    return getConfig_();
  } finally { lock.releaseLock(); }
}

/* ---------- Summary sheet ---------- */
function api_refreshSummary_() {
  requireRole_('editor'); requireUnscoped_();
  refreshSummarySheet_();
  var url = '';
  try { url = ss_().getUrl(); } catch (e) { }
  return { ok: true, url: url };
}

/** บันทึกไฟล์ส่งออก (PNG/PDF ที่สร้างฝั่งเบราว์เซอร์) ลง Drive */
function api_saveExport_(name, dataUrl) {
  requireRole_('editor'); requireUnscoped_();
  var p = parseDataUrl_(dataUrl);
  if (!/^(image\/(png|jpeg|webp)|application\/pdf|text\/csv)$/.test(p.mime)) throw new Error('ชนิดไฟล์ส่งออกไม่รองรับ');
  if (!p.b64 || p.b64.length > 40 * 1024 * 1024) throw new Error('ไฟล์ส่งออกว่างหรือใหญ่เกินไป');
  var safe = String(name).replace(/[\\\/:*?"<>|]/g, '_').substring(0, 100);
  var blob = Utilities.newBlob(Utilities.base64Decode(p.b64), p.mime, safe);
  var file = folder_('exports').createFile(blob);
  return { id: file.getId(), url: file.getUrl() };
}

function api_ping_() { return { ok: true, time: now_(), version: APP_VERSION }; }
