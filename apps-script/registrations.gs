/**
 * Code4Good website registrations -> Google Sheet.
 *
 * Setup (once):
 *  1. Create a Google Sheet (e.g. "Code4Good Registrations").
 *  2. Extensions > Apps Script, paste this file, save.
 *  3. Deploy > New deployment > type "Web app":
 *       Execute as: Me        Who has access: Anyone
 *  4. Copy the web-app URL (ends with /exec) into SHEET_ENDPOINT in index.html.
 *
 * Each website form gets its own tab (named by the form's data-form-name).
 * Columns are created automatically from the field names, so adding a
 * question to the website form adds a column here with no script change.
 */

const SKIP_FIELDS = ['access_key', 'botcheck', 'subject', 'from_name', 'form_name'];
const MAX_LEN = 5000; // per cell, guards against junk payloads

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const params = (e && e.parameters) || {};
    if (params.botcheck) return json_({ ok: false, error: 'bot' });
    const fields = Object.keys(params).filter(function (k) { return SKIP_FIELDS.indexOf(k) === -1; });
    if (!fields.length) return json_({ ok: false, error: 'empty' });

    const tabName = sanitizeTab_((params.form_name || ['Registrations'])[0]);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(tabName) || ss.insertSheet(tabName);

    const lastCol = sheet.getLastColumn();
    const headers = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    if (headers.indexOf('timestamp') === -1) headers.unshift('timestamp');

    const row = { timestamp: new Date() };
    fields.forEach(function (key) {
      row[key] = safeCell_(params[key].join(', '));
      if (headers.indexOf(key) === -1) headers.push(key);
    });

    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.appendRow(headers.map(function (h) { return h in row ? row[h] : ''; }));
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

// Stop spreadsheet formula injection (=, +, -, @ at the start) and cap length.
function safeCell_(value) {
  let v = String(value).slice(0, MAX_LEN);
  if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
  return v;
}

function sanitizeTab_(name) {
  const clean = String(name).replace(/[\[\]\*\?\/\\:]/g, '').trim().slice(0, 60);
  return clean || 'Registrations';
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

if (typeof module !== 'undefined') module.exports = { doPost, safeCell_, sanitizeTab_ };
