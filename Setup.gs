/**
 * Fire Safety Plan Manager  –  Setup.gs
 * ------------------------------------------------------------
 * ใช้ตั้งค่า Google Sheet + โฟลเดอร์ Drive ครั้งแรก (และรันซ้ำได้ปลอดภัย: ไม่ลบข้อมูลเดิม)
 *
 *  1) เปิด Google Sheet ใหม่  →  Extensions > Apps Script  →  วางไฟล์ทั้งหมดของโปรเจกต์
 *  2) เลือกฟังก์ชัน setupAll แล้วกด Run  (กดอนุญาตสิทธิ์ครั้งแรก)
 *  3) Deploy > New deployment > Web app  (Execute as: Me)  แล้วเปิดลิงก์
 *
 *  หากสร้างสคริปต์แบบ Standalone (ไม่ผูกกับ Sheet)  setupAll() จะสร้าง Google Sheet ให้อัตโนมัติ
 */

/* ---------- เมนูใน Google Sheet ---------- */
function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('🔥 Fire Plan')
      .addItem('ตั้งค่า / ซ่อมแซมโครงสร้างชีต (Setup)', 'setupAll')
      .addItem('รีเฟรชชีตสรุป (Summary)', 'refreshSummaryMenu')
      .addItem('แสดงลิงก์เว็บแอป', 'showWebAppUrl')
      .addItem('รีเซ็ตรหัสผ่านผู้ใช้ / ปลดล็อกบัญชี', 'resetAdminPassword')
      .addSeparator()
      .addItem('ตรวจสอบข้อมูล (หา marker ที่ชนิด/ชั้นหาย)', 'auditData')
      .addToUi();
  } catch (e) { /* ไม่ได้ผูกกับ Sheet */ }
}

function ui_(msg, title) {
  try { SpreadsheetApp.getUi().alert(title || 'Fire Plan', msg, SpreadsheetApp.getUi().ButtonSet.OK); }
  catch (e) { Logger.log((title ? title + ': ' : '') + msg); }
}

/* ---------- Setup หลัก ---------- */
function setupAll() {
  ownerOnly_();
  resetSheetCache_();
  var ss = getOrCreateSpreadsheet_();
  PropertiesService.getScriptProperties().setProperty('SS_ID', ss.getId());
  resetSheetCache_();

  migrateLegacyUsers_(ss);
  Object.keys(HEADERS).forEach(function (name) { ensureSheet_(ss, name); });
  secret_();
  formatSheets_(ss);

  seedConfig_();
  seedCategories_();
  seedTypes_();
  var admin = seedAdmin_();

  // สร้างโฟลเดอร์ Drive
  folder_('plans'); folder_('icons'); folder_('exports');

  refreshSummarySheet_();

  // ลบชีตเริ่มต้นว่าง ๆ ("Sheet1" / "ชีต1")
  ['Sheet1', 'ชีต1'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (s && ss.getSheets().length > 1 && s.getLastRow() <= 1 && s.getLastColumn() <= 1) {
      try { ss.deleteSheet(s); } catch (e) { }
    }
  });

  var url = '';
  try { url = ScriptApp.getService().getUrl(); } catch (e) { }
  var msg = 'ตั้งค่าเสร็จแล้ว ✔\n\nGoogle Sheet: ' + ss.getUrl() +
    (admin ? '\n\n🔐 สร้างบัญชีผู้ดูแลแล้ว\n   ชื่อผู้ใช้: ' + admin.username + '\n   รหัสผ่านชั่วคราว: ' + admin.password + '\n   (จดไว้ – ระบบจะบังคับให้เปลี่ยนรหัสผ่านเมื่อเข้าสู่ระบบครั้งแรก และจะไม่แสดงอีก; ลืมรหัสให้รัน resetAdminPassword)' : '') +
    '\n\nขั้นตอนต่อไป:\n1) Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone)\n2) เปิดลิงก์เว็บแอป แล้วเข้าสู่ระบบด้วยบัญชีผู้ดูแลด้านบน' +
    (url ? '\n\nลิงก์เว็บแอปปัจจุบัน: ' + url : '');
  Logger.log(msg);
  ui_(msg, 'Setup เสร็จสมบูรณ์');
  return { url: ss.getUrl(), adminPassword: admin ? admin.password : '' };
}

function getOrCreateSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SS_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) { } }
  var ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e2) { }
  if (!ss) ss = SpreadsheetApp.create('Fire Safety Plan Data');
  return ss;
}

function ensureSheet_(ss, name) {
  var sh = ss.getSheetByName(name);
  var H = HEADERS[name];
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getMaxColumns() < H.length) sh.insertColumnsAfter(sh.getMaxColumns(), H.length - sh.getMaxColumns());
  var cur = sh.getRange(1, 1, 1, H.length).getValues()[0];
  var same = H.every(function (h, i) { return cur[i] === h; });
  var upgrade = !same && cur[0] === H[0] && cur.every(function (v, i) { return v === '' || v === H[i]; });
  if (upgrade) {
    // ชีตเวอร์ชันเก่า: หัวคอลัมน์เดิมตรงทุกช่อง มีเพียงคอลัมน์ใหม่ท้ายตารางที่ยังว่าง → เติมหัวคอลัมน์ใหม่ ไม่แตะข้อมูล
    sh.getRange(1, 1, 1, H.length).setValues([H]);
  } else if (!same) {
    // ถ้ามีข้อมูลอยู่แล้วแต่หัวคอลัมน์ไม่ตรง ให้เตือนแทนการเขียนทับ
    if (sh.getLastRow() > 1 && cur.some(function (v) { return v !== ''; })) {
      throw new Error('ชีต "' + name + '" มีหัวคอลัมน์ไม่ตรงกับที่ระบบกำหนด – อย่าสลับ/ลบคอลัมน์ กรุณาแก้ให้ตรงกับ: ' + H.join(', '));
    }
    sh.getRange(1, 1, 1, H.length).setValues([H]);
  }
  sh.setFrozenRows(1);
  return sh;
}

function formatSheets_(ss) {
  var textCols = {
    Config: ['key', 'value', 'description'],
    Floors: ['id', 'name', 'group', 'fileId', 'note', 'updatedAt', 'updatedBy'],
    PlanRevisions: ['id', 'floorId', 'fileId', 'note', 'uploadedAt', 'uploadedBy'],
    Categories: ['id', 'name', 'prefix', 'color', 'fields'],
    ItemTypes: ['id', 'category', 'name', 'iconId', 'color', 'labelColor', 'attrs', 'desc', 'contents'],
    Icons: ['id', 'name', 'fileId', 'createdAt', 'createdBy'],
    Markers: ['id', 'floorId', 'floorName', 'typeId', 'typeName', 'category', 'code', 'label', 'status', 'serial', 'expire', 'note', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'hideLabel', 'contents', 'frame', 'color', 'labelColor'],
    Users: ['id', 'userKey', 'hint', 'displayName', 'role', 'salt', 'passHash', 'floors', 'expires', 'createdAt', 'createdBy', 'lastLogin'],
    ShareLinks: ['id', 'name', 'nonce', 'floors', 'cats', 'types', 'expires', 'createdAt', 'createdBy', 'lastViewed', 'note'],
    Log: ['time', 'user', 'action', 'floorId', 'detail']
  };
  var widths = { id: 90, name: 180, group: 120, fileId: 140, note: 220, typeName: 220, floorName: 120, detail: 300, value: 240, description: 320, attrs: 260, fields: 240 };
  Object.keys(HEADERS).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    var H = HEADERS[name];
    var rows = Math.max(sh.getMaxRows() - 1, 1);
    (textCols[name] || []).forEach(function (h) {
      sh.getRange(2, H.indexOf(h) + 1, rows, 1).setNumberFormat('@');
    });
    sh.getRange(1, 1, 1, H.length).setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
    H.forEach(function (h, i) { sh.setColumnWidth(i + 1, widths[h] || 100); });
  });
}

/* ---------- Seed data ---------- */
function seedConfig_() {
  var existing = {};
  readTable_(SHEET.CONFIG).forEach(function (r) { existing[r.key] = true; });
  var desc = {
    appTitle: 'ชื่อที่แสดงบนหน้าเว็บ',
    projectName: 'ชื่อโครงการ (แสดงบนรายงาน/ไฟล์ส่งออก)',
    siteName: 'สถานที่/อาคาร (แสดงบนรายงาน)',
    sessionHours: 'อายุการเข้าสู่ระบบ (ชั่วโมง) เมื่อไม่ติ๊ก "จำฉันไว้"',
    rememberDays: 'อายุการเข้าสู่ระบบ (วัน) เมื่อติ๊ก "จำฉันไว้"',
    defaultIconUnits: 'ขนาดไอคอนเริ่มต้น (หน่วย: ด้านยาวของแปลน = 2000 หน่วย)',
    coverageRadiusM: 'รัศมีแสดงพื้นที่ครอบคลุมของถังดับเพลิง (เมตร) – โปรดตรวจสอบกับมาตรฐาน/กฎหมายที่ใช้จริง',
    refreshSeconds: 'ดึงข้อมูลล่าสุดจากชีตอัตโนมัติทุกกี่วินาที (0 = ปิด)',
    plansFolderId: 'โฟลเดอร์ Drive เก็บไฟล์แปลน (ระบบสร้างให้)',
    iconsFolderId: 'โฟลเดอร์ Drive เก็บไอคอนที่เพิ่มเอง',
    exportsFolderId: 'โฟลเดอร์ Drive เก็บไฟล์ส่งออก'
  };
  var add = [];
  Object.keys(DEFAULT_CONFIG).forEach(function (k) {
    if (!existing[k]) add.push({ key: k, value: DEFAULT_CONFIG[k], description: desc[k] || '' });
  });
  appendRows_(SHEET.CONFIG, add);
}

function seedCategories_() {
  if (readTable_(SHEET.CATS).length) return;
  var rows = [
    { id: 'door', name: 'ประตูหนีไฟ', prefix: 'FD', color: '#16a34a', fields: ['อัตราทนไฟ', 'ชนิดบาน', 'ทิศทางเปิด'], order: 1 },
    { id: 'hose', name: 'ตู้ Fire Hose', prefix: 'FH', color: '#dc2626', fields: ['ความยาวสาย (ม.)', 'ขนาดสาย (นิ้ว)', 'มีถังดับเพลิงในตู้'], order: 2 },
    { id: 'ext', name: 'ถังดับเพลิง', prefix: 'FE', color: '#ea580c', fields: ['ขนาด', 'สารดับเพลิง', 'ประเภทไฟที่ดับได้'], order: 3 },
    { id: 'other', name: 'อุปกรณ์อื่น ๆ', prefix: 'OT', color: '#2563eb', fields: [], order: 4 }
  ];
  appendRows_(SHEET.CATS, rows.map(function (r) { r.fields = JSON.stringify(r.fields); return r; }));
}

/** ชีต Users เวอร์ชันเก่า (email/role/name) → เปลี่ยนชื่อเป็น Users_legacy เก็บไว้ แล้วสร้างชีตใหม่ */
function migrateLegacyUsers_(ss) {
  var sh = ss.getSheetByName(SHEET.USERS);
  if (!sh) return;
  var h1 = String(sh.getRange(1, 1).getValue());
  if (h1 === 'email') {
    var n = 'Users_legacy', k = 1;
    while (ss.getSheetByName(n)) { k++; n = 'Users_legacy' + k; }
    sh.setName(n);
  }
}

function randomPassword_() {
  var L = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', D = '23456789', all = L + D, out = '';
  var hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  for (var i = 0; i < 12; i++) out += all.charAt(parseInt(hex.substr(i * 2, 2), 16) % all.length);
  // บังคับให้มีทั้งตัวอักษรและตัวเลข
  return out.substring(0, 10) + L.charAt(parseInt(hex.substr(30, 2), 16) % L.length) + D.charAt(parseInt(hex.substr(32, 2), 16) % D.length);
}

/** ถ้ายังไม่มีผู้ใช้เลย → สร้างบัญชี admin พร้อมรหัสผ่านชั่วคราว (บังคับเปลี่ยนตอนล็อกอินครั้งแรก) */
function seedAdmin_() {
  if (readTable_(SHEET.USERS).length) return null;
  var pw = randomPassword_();
  createUserRow_('admin', pw, 'admin', 'ผู้ดูแลระบบ', { mustChange: true, createdBy: 'setup' });
  return { username: 'admin', password: pw };
}

/**
 * ลืมรหัสผ่าน/บัญชีถูกล็อก: รันจาก Apps Script Editor หรือเมนู "🔥 Fire Plan" (เฉพาะเจ้าของสคริปต์)
 * ระบบสร้างรหัสผ่านชั่วคราวใหม่ให้ แล้วบังคับเปลี่ยนตอนล็อกอิน (ถ้ารันใน Editor ให้แก้ค่า username ด้านล่าง)
 */
function resetAdminPassword() {
  ownerOnly_();
  var username = 'admin';
  try {
    var ui = SpreadsheetApp.getUi();
    var r = ui.prompt('รีเซ็ตรหัสผ่าน', 'ชื่อผู้ใช้ที่ต้องการรีเซ็ต (ปล่อยว่าง = admin):', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    if (r.getResponseText().trim()) username = r.getResponseText().trim();
  } catch (e) { /* รันจาก Editor: ใช้ admin */ }
  var key = userKey_(username);
  var lock = lock_();
  try {
    var rows = getUsersRaw_();
    var u = rows.filter(function (x) { return x.userKey === key; })[0];
    if (!u) { ui_('ไม่พบชื่อผู้ใช้ "' + username + '"', 'รีเซ็ตรหัสผ่าน'); return; }
    var pw = randomPassword_();
    u.salt = 's' + randHex_(16); u.iter = PBKDF_ITER; u.passHash = hashPassword_(pw, u.salt, u.iter);
    u.mustChange = true; u.active = true; u.fails = 0; u.lockUntil = 0; u.ver = num_(u.ver, 1) + 1;
    upsertRow_(SHEET.USERS, u);
    ui_('รหัสผ่านชั่วคราวของ "' + username + '":\n\n' + pw + '\n\n(ต้องเปลี่ยนรหัสผ่านตอนเข้าสู่ระบบครั้งแรก)', 'รีเซ็ตรหัสผ่านแล้ว');
    return pw;
  } finally { lock.releaseLock(); }
}

/** iconId ที่ขึ้นต้นด้วย b_ คือไอคอนที่ฝังอยู่ในแอป (Icons.html) */
function seedTypes_() {
  if (readTable_(SHEET.TYPES).length) return;
  var T = [
    { id: 'door_single', category: 'door', name: 'ประตูหนีไฟ บานเดี่ยว', iconId: 'b_door_single', size: 40, attrs: { 'อัตราทนไฟ': '60 นาที', 'ชนิดบาน': 'บานเดี่ยว' } },
    { id: 'door_double', category: 'door', name: 'ประตูหนีไฟ บานคู่', iconId: 'b_door_double', size: 46, attrs: { 'อัตราทนไฟ': '60 นาที', 'ชนิดบาน': 'บานคู่' } },
    { id: 'hose_fold', category: 'hose', name: 'ตู้ Fire Hose แบบพับสาย (+ถังดับเพลิง)', iconId: 'b_hose_a', size: 54, attrs: { 'ความยาวสาย (ม.)': '30', 'ขนาดสาย (นิ้ว)': '1.5', 'มีถังดับเพลิงในตู้': 'มี' }, desc: 'ตู้เก็บสายฉีดน้ำดับเพลิงแบบพับสาย พร้อมอุปกรณ์ประจำตู้', contents: [{ name: 'สายฉีดน้ำดับเพลิง', qty: 1, note: 'ยาว 30 ม.' }, { name: 'หัวฉีดน้ำดับเพลิง (Nozzle)', qty: 1 }, { name: 'ถังดับเพลิง', qty: 1, typeId: 'ext_abc' }, { name: 'ขวานดับเพลิง', qty: 1 }] },
    { id: 'hose_reel', category: 'hose', name: 'ตู้ Fire Hose แบบม้วน (Reel) (+ถังดับเพลิง)', iconId: 'b_hose_b', size: 54, attrs: { 'ความยาวสาย (ม.)': '30', 'ขนาดสาย (นิ้ว)': '1', 'มีถังดับเพลิงในตู้': 'มี' }, desc: 'ตู้เก็บสายฉีดน้ำดับเพลิงแบบม้วน (Reel) พร้อมอุปกรณ์ประจำตู้', contents: [{ name: 'สายฉีดน้ำดับเพลิง', qty: 1, note: 'ยาว 30 ม. (ม้วน)' }, { name: 'หัวฉีดน้ำดับเพลิง (Nozzle)', qty: 1 }, { name: 'ถังดับเพลิง', qty: 1, typeId: 'ext_abc' }, { name: 'ขวานดับเพลิง', qty: 1 }] },
    { id: 'ext_abc', category: 'ext', name: 'ถังดับเพลิง ผงเคมี/FireAde (สีเขียว) 10 ปอนด์', iconId: 'b_ext_abc', size: 40, attrs: { 'ขนาด': '10 ปอนด์', 'สารดับเพลิง': 'FireAde / ABC', 'ประเภทไฟที่ดับได้': 'A B C (D K)' } },
    { id: 'ext_co2', category: 'ext', name: 'ถังดับเพลิง CO2 (สีแดง) 10 ปอนด์', iconId: 'b_ext_co2', size: 40, attrs: { 'ขนาด': '10 ปอนด์', 'สารดับเพลิง': 'CO2', 'ประเภทไฟที่ดับได้': 'B C' } },
    { id: 'ext_foam', category: 'ext', name: 'ถังดับเพลิงโฟม AR-AFFF (สเตนเลส)', iconId: 'b_ext_foam', size: 40, attrs: { 'ขนาด': '2.5 แกลลอน', 'สารดับเพลิง': 'โฟม AR-AFFF', 'ประเภทไฟที่ดับได้': 'A B' } },
    { id: 'ext_ceiling', category: 'ext', name: 'ถังดับเพลิงอัตโนมัติแขวนเพดาน', iconId: 'b_ext_ceiling', size: 42, attrs: { 'ขนาด': '', 'สารดับเพลิง': '', 'ประเภทไฟที่ดับได้': '' } },
    { id: 'o_exit', category: 'other', name: 'ป้ายทางออกฉุกเฉิน (EXIT)', iconId: 'b_exit_sign', size: 36, attrs: {} },
    { id: 'o_mcp', category: 'other', name: 'ปุ่มแจ้งเหตุเพลิงไหม้ (Manual Call Point)', iconId: 'b_mcp', size: 30, attrs: {} },
    { id: 'o_light', category: 'other', name: 'โคมไฟฉุกเฉิน', iconId: 'b_emerg_light', size: 30, attrs: {} }
  ];
  appendRows_(SHEET.TYPES, T.map(function (t, i) {
    return { id: t.id, category: t.category, name: t.name, iconId: t.iconId, size: t.size, color: '', attrs: JSON.stringify(t.attrs), active: true, order: i + 1, hideLabel: false, hideFrame: false, desc: t.desc || '', contents: JSON.stringify(t.contents || []) };
  }));
}

/* ---------- ชีตสรุป (สูตรอัปเดตสดจาก Markers) ---------- */
function colLetter_(n) {
  var s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

function refreshSummaryMenu() {
  ownerOnly_();
  refreshSummarySheet_();
  ui_('รีเฟรชชีต Summary แล้ว', 'Fire Plan');
}

function refreshSummarySheet_() {
  var ss = ss_();
  var sh = ss.getSheetByName(SHEET.SUMMARY) || ss.insertSheet(SHEET.SUMMARY);
  sh.clear();
  var floors = getFloors_();
  var types = getTypes_().filter(function (t) { return t.active; });
  var cats = getCats_();
  var HM = HEADERS.Markers;
  var colFloor = colLetter_(HM.indexOf('floorId') + 1);
  var colType = colLetter_(HM.indexOf('typeId') + 1);
  var colCat = colLetter_(HM.indexOf('category') + 1);
  var colStatus = colLetter_(HM.indexOf('status') + 1);

  var cfg = getConfig_();
  var title = cfg.projectName ? cfg.projectName + ' – สรุปอุปกรณ์' : 'สรุปอุปกรณ์ดับเพลิง/หนีไฟ';
  var needRows = 8 + floors.length * 2 + cats.length + 20;
  ensureRows_(sh, needRows);
  var needCols = Math.max(types.length + 4, cats.length + 4, STATUS_LIST.length + 4, 8);
  if (sh.getMaxColumns() < needCols) sh.insertColumnsAfter(sh.getMaxColumns(), needCols - sh.getMaxColumns());

  sh.getRange(1, 1).setValue(title).setFontWeight('bold').setFontSize(14);
  sh.getRange(2, 1).setValue('อัปเดตอัตโนมัติจากชีต Markers (นับด้วยสูตร COUNTIFS + อุปกรณ์ภายในตู้ Fire Hose ที่ผูกชนิดไว้) – ถ้าเพิ่ม/ลบชั้นหรือชนิดอุปกรณ์ ให้รัน "รีเฟรชชีตสรุป" อีกครั้ง');

  // อุปกรณ์ภายในตู้ที่ผูกชนิดไว้ (เช่น ถังดับเพลิงในตู้ Fire Hose) – สูตร COUNTIFS นับไม่ได้ จึงบวกเป็นค่าคงที่ตอนรีเฟรช
  var typeMap = {}; getTypes_().forEach(function (t) { typeMap[t.id] = t; });
  var inner = { type: {}, cat: {} };   // floorId -> id -> จำนวน
  getMarkers_().forEach(function (m) {
    var t = typeMap[m.typeId], list = Array.isArray(m.contents) ? m.contents : (t ? t.contents : []);
    (list || []).forEach(function (c) {
      var ct = c.typeId ? typeMap[c.typeId] : null, q = Math.round(Number(c.qty) || 0);
      if (!ct || q <= 0) return;
      (inner.type[m.floorId] = inner.type[m.floorId] || {})[ct.id] = ((inner.type[m.floorId] || {})[ct.id] || 0) + q;
      (inner.cat[m.floorId] = inner.cat[m.floorId] || {})[ct.category] = ((inner.cat[m.floorId] || {})[ct.category] || 0) + q;
    });
  });

  function matrix(startRow, heading, colHeads, colIds, markerCol, innerMap) {
    // startRow: แถวหัวข้อ, +1 = แถว id (ซ่อน), +2 = หัวคอลัมน์
    sh.getRange(startRow, 2).setValue(heading).setFontWeight('bold');
    var idRow = startRow + 1, headRow = startRow + 2;
    var nCols = colHeads.length;
    sh.getRange(idRow, 1).setValue('ID');
    sh.getRange(headRow, 1, 1, 3).setValues([['id ชั้น', 'ชั้น', 'กลุ่ม']]);
    if (nCols) {
      sh.getRange(idRow, 4, 1, nCols).setValues([colIds]);
      sh.getRange(headRow, 4, 1, nCols).setValues([colHeads]);
    }
    sh.getRange(headRow, 4 + nCols).setValue('รวม');
    sh.getRange(headRow, 1, 1, 4 + nCols).setFontWeight('bold').setBackground('#e5e7eb');
    var f = [], vals = [];
    floors.forEach(function (fl, i) {
      var r = headRow + 1 + i;
      var row = [fl.id, fl.name, fl.group];
      for (var c = 0; c < nCols; c++) {
        var L = colLetter_(4 + c);
        var add = innerMap && innerMap[fl.id] && innerMap[fl.id][colIds[c]] ? innerMap[fl.id][colIds[c]] : 0;
        row.push('=COUNTIFS(Markers!$' + colFloor + ':$' + colFloor + ',$A' + r + ',Markers!$' + markerCol + ':$' + markerCol + ',' + L + '$' + idRow + ')' + (add ? '+' + add : ''));
      }
      row.push(nCols ? '=SUM(D' + r + ':' + colLetter_(3 + nCols) + r + ')' : 0);
      vals.push(row);
    });
    if (vals.length) {
      var rng = sh.getRange(headRow + 1, 1, vals.length, 4 + nCols);
      rng.setValues(vals.map(function (row) { return row.map(function (v) { return typeof v === 'string' && v.charAt(0) === '=' ? '' : v; }); }));
      sh.getRange(headRow + 1, 4, vals.length, nCols + 1).setFormulas(vals.map(function (row) { return row.slice(3).map(function (v) { return String(v); }); }));
    }
    var totRow = headRow + 1 + floors.length;
    sh.getRange(totRow, 2).setValue('รวมทุกชั้น').setFontWeight('bold');
    for (var c2 = 0; c2 <= nCols; c2++) {
      var L2 = colLetter_(4 + c2);
      sh.getRange(totRow, 4 + c2).setFormula(floors.length ? '=SUM(' + L2 + (headRow + 1) + ':' + L2 + (totRow - 1) + ')' : '=0').setFontWeight('bold');
    }
    sh.hideRows(idRow);
    return totRow + 2;
  }

  var r = 4;
  r = matrix(r, 'จำนวนตามชนิดอุปกรณ์', types.map(function (t) { return t.name; }), types.map(function (t) { return t.id; }), colType, inner.type);
  r = matrix(r, 'จำนวนตามหมวดหมู่', cats.map(function (c) { return c.name; }), cats.map(function (c) { return c.id; }), colCat, inner.cat);
  r = matrix(r, 'จำนวนตามสถานะ', STATUS_LIST.map(statusLabel_), STATUS_LIST, colStatus);
  sh.hideColumns(1);
  sh.setColumnWidth(2, 150);
  sh.setFrozenRows(0);
}

function statusLabel_(s) {
  return { planned: 'วางแผน', installed: 'ติดตั้งแล้ว', inspect: 'ต้องตรวจสอบ', broken: 'ชำรุด', removed: 'ถอดออก' }[s] || s;
}

/* ---------- เครื่องมือเสริม ---------- */
function showWebAppUrl() {
  ownerOnly_();
  var url = '';
  try { url = ScriptApp.getService().getUrl(); } catch (e) { }
  ui_(url ? 'ลิงก์เว็บแอป:\n' + url : 'ยังไม่ได้ Deploy – ไปที่ Deploy > New deployment > Web app', 'Fire Plan');
}

/** ตรวจหา marker ที่อ้างถึงชั้น/ชนิดที่ไม่มีอยู่ */
function auditData() {
  ownerOnly_();
  var floors = {}, types = {};
  getFloors_().forEach(function (f) { floors[f.id] = true; });
  getTypes_().forEach(function (t) { types[t.id] = true; });
  var bad = readTable_(SHEET.MARKERS).filter(function (m) { return !floors[m.floorId] || !types[m.typeId]; });
  ui_(bad.length ? 'พบ marker ผิดปกติ ' + bad.length + ' รายการ (id เช่น ' + bad.slice(0, 5).map(function (m) { return m.id; }).join(', ') + ')' : 'ข้อมูลปกติ ไม่พบ marker ที่อ้างอิงชั้น/ชนิดที่หายไป', 'ตรวจสอบข้อมูล');
}
