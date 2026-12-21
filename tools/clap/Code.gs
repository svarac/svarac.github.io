/**
 * SVARAC 拍手ボタンの受け皿（Google Apps Script）。
 * ホームページの拍手ボタンから、押された回数がまとめて届きます。
 * 「日別」シートに日本時間の日付ごとの回数がたまり、右上に合計が出ます。
 * 2027年1月1日 0:00 より前に届いた分は「テスト」シートに入ります（本番の回数には入りません）。
 */
const LAUNCH = new Date('2027-01-01T00:00:00+09:00');
const MAX_PER_REQUEST = 40;   // ホームページは2秒ごとにまとめて送る。人の連打なら2秒で20回ほど
const MAX_PER_MINUTE = 600;   // 1つのブラウザから1分間に数える上限（プログラムでの連打よけ）

function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return reply_({ ok: false }); }
  let n = Math.floor(Number(body.n));
  const cid = String(body.cid || '').slice(0, 64);
  if (!(n >= 1) || !/^[A-Za-z0-9_-]{8,64}$/.test(cid)) return reply_({ ok: false });
  n = Math.min(n, MAX_PER_REQUEST);

  // 1つのブラウザあたり、1分間の上限
  const cache = CacheService.getScriptCache();
  const key = 'm' + Math.floor(Date.now() / 60000) + ':' + cid;
  const used = Number(cache.get(key) || 0);
  const room = Math.max(0, MAX_PER_MINUTE - used);
  n = Math.min(n, room);
  if (n <= 0) return reply_({ ok: true });
  cache.put(key, String(used + n), 120);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const now = new Date();
    const sheet = sheet_(now < LAUNCH ? 'テスト' : '日別');
    const day = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd');
    const last = sheet.getLastRow();
    const lastDay = last >= 2 ? Utilities.formatDate(new Date(sheet.getRange(last, 1).getValue()), 'Asia/Tokyo', 'yyyy-MM-dd') : '';
    if (lastDay === day) {
      const cell = sheet.getRange(last, 2);
      cell.setValue(Number(cell.getValue() || 0) + n);
    } else {
      sheet.appendRow([day, n]);
      sheet.getRange(sheet.getLastRow(), 1).setNumberFormat('yyyy/mm/dd');
    }
  } finally {
    lock.releaseLock();
  }
  return reply_({ ok: true });
}

function doGet() {
  return reply_({ ok: true, service: 'svarac-clap' });
}

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange('A1:B1').setValues([['日付', '回数']]).setFontWeight('bold');
    sh.getRange('D1:E1').setValues([['合計', '=SUM(B2:B)']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 120);
  }
  return sh;
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** 最初に一度だけ、エディタから実行してシートを用意します（実行は任意。届いた時点でも自動で作られます）。 */
function setup() {
  sheet_('日別');
  sheet_('テスト');
}
