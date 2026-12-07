// Minimal Google Apps Script service mock so Code.gs / Setup.gs can run in Node (vm).
const vm = require('vm');
const fs = require('fs');
const crypto = require('crypto');

function makeEnv(opts = {}) {
  const store = { sheets: new Map(), files: new Map(), folders: new Map(), props: {}, log: [] };
  let idc = 1;
  const nid = (p) => p + (idc++).toString(36) + crypto.randomBytes(4).toString('hex');

  class Range {
    constructor(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
    getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.get(this.r + i, this.c + j)); o.push(row); } return o; }
    getValue() { return this.sh.get(this.r, this.c); }
    setValues(v) {
      if (v.length !== this.nr || (v[0] && v[0].length !== this.nc)) throw new Error(`setValues dimension mismatch: range ${this.nr}x${this.nc} vs data ${v.length}x${v[0] && v[0].length}`);
      for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.set(this.r + i, this.c + j, v[i][j]); return this;
    }
    setFormulas(v) { return this.setValues(v); }
    setValue(x) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.set(this.r + i, this.c + j, x); return this; }
    setFormula(x) { return this.setValue(x); }
    clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.cells.delete((this.r + i) + ',' + (this.c + j)); return this; }
    setNumberFormat() { return this; } setFontWeight() { return this; } setBackground() { return this; } setFontColor() { return this; } setFontSize() { return this; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.cells = new Map(); this.maxRows = 1000; this.maxCols = 26; this.hiddenRows = []; this.hiddenCols = []; }
    setName(n) { this.name = n; return this; }
    get(r, c) { const v = this.cells.get(r + ',' + c); return v === undefined ? '' : v; }
    set(r, c, v) { if (v === '' || v === undefined || v === null) this.cells.delete(r + ',' + c); else this.cells.set(r + ',' + c, v); }
    getLastRow() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, +k.split(',')[0]); return m; }
    getLastColumn() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, +k.split(',')[1]); return m; }
    getMaxRows() { return this.maxRows; } getMaxColumns() { return this.maxCols; }
    insertRowsAfter(n, k) { this.maxRows += k; } insertColumnsAfter(n, k) { this.maxCols += k; }
    getRange(r, c, nr = 1, nc = 1) {
      if (r < 1 || c < 1 || r + nr - 1 > this.maxRows || c + nc - 1 > this.maxCols) throw new Error(`The coordinates of the range are outside the dimensions of the sheet (${this.name}: ${r},${c},${nr},${nc} vs ${this.maxRows}x${this.maxCols})`);
      return new Range(this, r, c, nr, nc);
    }
    deleteRows(r, n) { for (let i = 0; i < n; i++) this.deleteRow(r); }
    deleteRow(r) { const nc = new Map(); for (const [k, v] of this.cells) { let [rr, cc] = k.split(',').map(Number); if (rr === r) continue; if (rr > r) rr--; nc.set(rr + ',' + cc, v); } this.cells = nc; }
    setFrozenRows() { } setColumnWidth() { } hideRows(r) { this.hiddenRows.push(r); } hideColumns(c) { this.hiddenCols.push(c); }
    clear() { this.cells.clear(); return this; }
  }
  class Spreadsheet {
    constructor(name) { this.name = name; this.id = nid('ss'); this.sheetList = [new Sheet('Sheet1')]; }
    getSheetByName(n) { return this.sheetList.find(s => s.name === n) || null; }
    insertSheet(n) { const s = new Sheet(n); this.sheetList.push(s); return s; }
    getSheets() { return this.sheetList; }
    deleteSheet(s) { this.sheetList = this.sheetList.filter(x => x !== s); }
    getId() { return this.id; } getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
  }
  const spreadsheets = new Map();
  let active = null;
  if (opts.bound) { active = new Spreadsheet('Bound'); spreadsheets.set(active.id, active); }

  const SpreadsheetApp = {
    getActiveSpreadsheet: () => active,
    openById: (id) => { const s = spreadsheets.get(id); if (!s) throw new Error('No spreadsheet ' + id); return s; },
    create: (n) => { const s = new Spreadsheet(n); spreadsheets.set(s.id, s); return s; },
    getUi: () => { throw new Error('no ui'); }
  };

  class Blob { constructor(bytes, mime, name) { this.bytes = bytes; this.mime = mime; this.name = name; } getBytes() { return Array.from(this.bytes).map(b => b > 127 ? b - 256 : b); } getContentType() { return this.mime; } getName() { return this.name; } }
  class File { constructor(blob) { this.id = nid('file'); this.blob = blob; this.trashed = false; } getId() { return this.id; } getBlob() { return this.blob; } setTrashed(t) { this.trashed = t; return this; } getUrl() { return 'https://drive.google.com/file/d/' + this.id; } }
  class Folder { constructor(name) { this.id = nid('fld'); this.name = name; } getId() { return this.id; } createFile(blob) { const f = new File(blob); store.files.set(f.id, f); return f; } }
  const DriveApp = {
    createFolder: (n) => { const f = new Folder(n); store.folders.set(f.id, f); return f; },
    getFolderById: (id) => { const f = store.folders.get(id); if (!f) throw new Error('No folder'); return f; },
    getFileById: (id) => { const f = store.files.get(id); if (!f) throw new Error('No file ' + id); return f; }
  };
  const pad = (n) => String(n).padStart(2, '0');
  const Utilities = {
    base64Encode: (bytes) => Buffer.from(bytes).toString('base64'),
    base64Decode: (s) => Array.from(Buffer.from(s, 'base64')),
    newBlob: (bytes, mime, name) => new Blob(Buffer.from(bytes), mime, name),
    getUuid: () => crypto.randomUUID(),
    computeHmacSha256Signature: (value, key) => {
      // เหมือนของจริง: (String,String) หรือ (Byte[],Byte[]) เท่านั้น และ byte ต้องอยู่ในช่วง -128..127
      const isA = Array.isArray(value), isK = Array.isArray(key);
      if (isA !== isK || (!isA && (typeof value !== 'string' || typeof key !== 'string'))) throw new Error('Exception: The parameters (' + (isA ? 'number[]' : typeof value) + ',' + (isK ? 'number[]' : typeof key) + ') don\'t match the method signature for Utilities.computeHmacSha256Signature.');
      if (isA && (value.concat(key)).some(b => !Number.isInteger(b) || b < -128 || b > 127)) throw new Error('Exception: byte out of range for Utilities.computeHmacSha256Signature');
      const buf = (x) => Array.isArray(x) ? Buffer.from(x.map(b => b & 255)) : Buffer.from(String(x), 'utf8');
      return Array.from(crypto.createHmac('sha256', buf(key)).update(buf(value)).digest()).map(b => b > 127 ? b - 256 : b);
    },
    sleep: () => { store.sleeps = (store.sleeps || 0) + 1; },
    formatDate: (d, tz, fmt) => {
      const t = new Date(d.getTime() + 7 * 3600 * 1000);
      const Y = t.getUTCFullYear(), M = pad(t.getUTCMonth() + 1), D = pad(t.getUTCDate()), h = pad(t.getUTCHours()), m = pad(t.getUTCMinutes()), s = pad(t.getUTCSeconds());
      return fmt.replace("yyyy", Y).replace("MM", M).replace("dd", D).replace("'T'", "T").replace("HH", h).replace("mm", m).replace("ss", s);
    }
  };
  const user = { email: opts.email === undefined ? 'owner@example.com' : opts.email, owner: 'owner@example.com' };
  const Session = { getActiveUser: () => ({ getEmail: () => user.email }), getEffectiveUser: () => ({ getEmail: () => user.owner }) };
  let lockHeld = false;
  const LockService = { getScriptLock: () => ({ waitLock() { lockHeld = true; }, tryLock() { lockHeld = true; return true; }, releaseLock() { lockHeld = false; }, hasLock() { return lockHeld; } }) };
  const cacheMap = new Map();
  const CacheService = { getScriptCache: () => ({ get: (k) => cacheMap.has(k) ? cacheMap.get(k) : null, put: (k, v) => { cacheMap.set(k, String(v)); }, remove: (k) => { cacheMap.delete(k); } }) };
  const PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => store.props[k] === undefined ? null : store.props[k], setProperty: (k, v) => { store.props[k] = String(v); } }) };
  const ScriptApp = { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/exec' }) };
  const Logger = { log: (m) => store.log.push(m) };
  const HtmlService = { createTemplateFromFile() { throw new Error('not in test'); }, createHtmlOutputFromFile() { throw new Error('not in test'); } };

  const ctx = vm.createContext({ SpreadsheetApp, DriveApp, Utilities, Session, LockService, PropertiesService, CacheService, ScriptApp, Logger, HtmlService, console, JSON, Math, Date, Object, Array, String, Number, parseFloat, parseInt, isFinite, Error, RegExp, Map, Set });
  const base = require('path').join(__dirname, '..') + '/';
  for (const f of ['Code.gs', 'Auth.gs', 'Setup.gs']) vm.runInContext(fs.readFileSync(base + f, 'utf8'), ctx, { filename: f });

  function direct(fn, ...args) {
    const f = ctx[fn];
    if (typeof f !== 'function') throw new Error('No such function: ' + fn);
    if (fn.endsWith('_')) throw new Error('private function');
    // JSON roundtrip like google.script.run
    const a = JSON.parse(JSON.stringify(args));
    const r = f(...a);
    return r === undefined ? null : JSON.parse(JSON.stringify(r));
  }
  const env = { ctx, store, user, spreadsheets, get active() { return active; }, direct, tok: '', adminPw: '', cacheMap };
  // Convenience: api_* names go through the real dispatcher with the current session token (admin by default)
  env.call = function call(fn, ...args) {
    if (typeof ctx[fn] === 'function' && !fn.endsWith('_')) {
      const r = direct(fn, ...args);
      if (fn === 'setupAll' && r && r.adminPassword) env.adminPw = r.adminPassword;
      return r;
    }
    if (fn.endsWith('_')) throw new Error('private function');
    if (!ctx.apiTable_()[fn]) throw new Error('No such function: ' + fn);
    if (!env.tok) env.bootAdmin();
    return direct('api_call', env.tok, fn, args);
  };
  env.bootAdmin = function () {
    if (!env.adminPw) throw new Error('no admin password known (run setupAll first)');
    const l = direct('api_login', 'admin', env.adminPw, false);
    if (l.user.mustChange) { const r = direct('api_call', l.token, 'api_changePassword', [env.adminPw, 'Adm1nPass9']); env.adminPw = 'Adm1nPass9'; env.tok = r.token; }
    else env.tok = l.token;
    return env.tok;
  };
  env.login = (u, p, remember) => direct('api_login', u, p, !!remember);
  env.as = (token) => (fn, ...args) => direct('api_call', token, fn, args);
  return env;
}
module.exports = { makeEnv };
