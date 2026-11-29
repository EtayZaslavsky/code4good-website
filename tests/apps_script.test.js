// Tests apps-script/registrations.gs against a mock SpreadsheetApp.
// Replays every payload the browser test captured (tests/out/sheet_payloads.json)
// plus edge cases.  Run: node tests/apps_script.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

// ---- minimal Apps Script mocks ----
function mockSpreadsheet() {
  const sheets = {};
  const mkSheet = (name) => {
    const grid = []; // rows of values
    let frozen = 0;
    const sheet = {
      name, grid,
      getLastColumn: () => grid.reduce((m, r) => Math.max(m, r.length), 0),
      getRange: (r, c, nr, nc) => ({
        getValues: () => [Array.from({ length: nc }, (_, i) => (grid[r - 1] || [])[c - 1 + i] ?? '')],
        setValues: (vals) => { grid[r - 1] = grid[r - 1] || []; vals[0].forEach((v, i) => (grid[r - 1][c - 1 + i] = v)); return { setFontWeight() {} }; },
      }),
      setFrozenRows: (n) => (frozen = n),
      appendRow: (vals) => grid.push([...vals]),
    };
    return sheet;
  };
  return {
    sheets,
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = mkSheet(n)),
  };
}
let ss;
global.SpreadsheetApp = { getActiveSpreadsheet: () => ss };
global.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
global.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; } }) };

const { doPost, safeCell_ } = require(path.join(__dirname, '..', 'apps-script', 'registrations.gs'));
const post = (obj) => {
  const parameters = {};
  for (const [k, v] of Object.entries(obj)) parameters[k] = Array.isArray(v) ? v : [v];
  return JSON.parse(doPost({ parameters }).t);
};
const rowsAsObjects = (sheet) => {
  const [h, ...rows] = sheet.grid;
  return rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
};

let n = 0;
const t = (name, fn) => { ss = mockSpreadsheet(); fn(); n++; };

// 1. replay captured browser payloads
const capFile = path.join(__dirname, 'out', 'sheet_payloads.json');
if (fs.existsSync(capFile)) {
  t('replay captured payloads', () => {
    const payloads = JSON.parse(fs.readFileSync(capFile, 'utf8'));
    assert(payloads.length > 0);
    payloads.forEach((p) => assert.deepStrictEqual(post(p), { ok: true }));
    const sheet = ss.sheets['Student'];
    assert(sheet, 'Student tab created');
    const rows = rowsAsObjects(sheet);
    assert.strictEqual(rows.length, payloads.length, 'one row per submission');
    rows.forEach((row, i) => {
      assert(row.timestamp instanceof Date);
      for (const [k, v] of Object.entries(payloads[i])) {
        if (k === 'form_name') continue;
        assert.strictEqual(row[k], safeCell_(v), `row ${i} field ${k}`);
      }
      // columns from other submissions are blank, not shifted
      for (const k of Object.keys(row)) if (!(k in payloads[i]) && k !== 'timestamp') assert.strictEqual(row[k], '');
    });
    assert(!sheet.grid[0].includes('access_key') && !sheet.grid[0].includes('form_name'));
    console.log(`  replayed ${payloads.length} browser payloads, ${sheet.grid[0].length} columns`);
  });
} else console.log('  (no captured payloads; run the e2e test first)');

// 2. edge cases
t('formula injection neutralised', () => {
  post({ form_name: 'Student', name: '=HYPERLINK("x")', phone: '+972501234567', a: '-1', b: '@SUM(A1)', c: 'ok' });
  const [r] = rowsAsObjects(ss.sheets.Student);
  assert.strictEqual(r.name, `'=HYPERLINK("x")`);
  assert.strictEqual(r.phone, `'+972501234567`); // still shows as the phone number in Sheets
  assert.strictEqual(r.a, `'-1`); assert.strictEqual(r.b, `'@SUM(A1)`); assert.strictEqual(r.c, 'ok');
});
t('long values capped', () => { post({ form_name: 'Student', x: 'y'.repeat(20000) }); assert.strictEqual(rowsAsObjects(ss.sheets.Student)[0].x.length, 5000); });
t('honeypot rejected', () => { assert.deepStrictEqual(post({ form_name: 'Student', botcheck: 'on', name: 'bot' }), { ok: false, error: 'bot' }); assert(!ss.sheets.Student); });
t('each form gets its own tab', () => {
  post({ form_name: 'Student', name: 'a' }); post({ form_name: 'NGO', org_name: 'b' }); post({ form_name: 'Mentor', name: 'c' });
  assert.deepStrictEqual(Object.keys(ss.sheets).sort(), ['Mentor', 'NGO', 'Student']);
});
t('missing/bad tab name', () => { post({ name: 'a' }); post({ form_name: 'a/b[c]:*?', name: 'b' }); assert(ss.sheets.Registrations && ss.sheets.abc); });
t('new question adds a column without breaking old rows', () => {
  post({ form_name: 'Student', name: 'first' });
  post({ form_name: 'Student', name: 'second', new_q: 'answer' });
  const rows = rowsAsObjects(ss.sheets.Student);
  assert.deepStrictEqual([rows[0].name, rows[0].new_q, rows[1].name, rows[1].new_q], ['first', '', 'second', 'answer']);
});
t('Hebrew, emoji, newlines kept', () => {
  const v = 'שלום 🚀\nשורה שנייה "ציטוט"';
  post({ form_name: 'Student', motivation: v });
  assert.strictEqual(rowsAsObjects(ss.sheets.Student)[0].motivation, v);
});
t('repeated keys joined', () => { post({ form_name: 'Student', tags: ['a', 'b'] }); assert.strictEqual(rowsAsObjects(ss.sheets.Student)[0].tags, 'a, b'); });
t('empty POST rejected, nothing written', () => {
  assert.deepStrictEqual(JSON.parse(doPost(undefined).t), { ok: false, error: 'empty' });
  assert.deepStrictEqual(post({ form_name: 'Student', access_key: 'k' }), { ok: false, error: 'empty' });
  assert.deepStrictEqual(Object.keys(ss.sheets), []);
});

console.log(`apps script: ${n} tests passed`);
