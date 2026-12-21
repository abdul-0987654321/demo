/**
 * Abdul Dev — Google Sheets Persistence Web App (Code.gs)
 *
 * Setup:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Paste this entire file into Code.gs and save.
 * 3. Optional: Change SCRIPT_SECRET below (and set the same value in Render's GOOGLE_SCRIPT_SECRET).
 * 4. Click Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Copy the Web App URL (ending in /exec) into Render's GOOGLE_SCRIPT_URL env var.
 */

const SCRIPT_SECRET = 'abdul-dev-sheet-secret-2026';

const TABS = {
  STATE: 'State',
  HISTORY: 'History',
  LOGS: 'Logs',
};

function jsonOut(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function ensureAllTabs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const stateSheet = getOrCreateSheet(ss, TABS.STATE, ['key', 'json_value', 'updated_at']);
  const historySheet = getOrCreateSheet(ss, TABS.HISTORY, [
    'id',
    'run_at_utc',
    'cycle_number',
    'topic_index',
    'topic_title',
    'media_kind',
    'status',
    'facebook_url',
    'linkedin_url',
    'error',
    'json_payload',
  ]);
  const logsSheet = getOrCreateSheet(ss, TABS.LOGS, ['ts', 'level', 'message', 'meta_json']);
  return { stateSheet, historySheet, logsSheet };
}

function isAuthorized(secret) {
  if (!SCRIPT_SECRET) return true;
  return String(secret || '') === SCRIPT_SECRET;
}

function readAllData() {
  const { stateSheet, historySheet, logsSheet } = ensureAllTabs();

  let state = null;
  if (stateSheet.getLastRow() >= 2) {
    const stateRows = stateSheet.getRange(2, 1, stateSheet.getLastRow() - 1, 2).getValues();
    for (let i = 0; i < stateRows.length; i++) {
      if (stateRows[i][0] === 'app_state' && stateRows[i][1]) {
        try {
          state = JSON.parse(stateRows[i][1]);
        } catch (e) {}
        break;
      }
    }
  }

  const history = [];
  if (historySheet.getLastRow() >= 2) {
    const lastRow = historySheet.getLastRow();
    const startRow = Math.max(2, lastRow - 199);
    const numRows = lastRow - startRow + 1;
    const rows = historySheet.getRange(startRow, 11, numRows, 1).getValues();
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i][0]) {
        try {
          history.push(JSON.parse(rows[i][0]));
        } catch (e) {}
      }
    }
  }

  const logs = [];
  if (logsSheet.getLastRow() >= 2) {
    const lastRow = logsSheet.getLastRow();
    const startRow = Math.max(2, lastRow - 199);
    const numRows = lastRow - startRow + 1;
    const rows = logsSheet.getRange(startRow, 1, numRows, 4).getValues();
    for (let i = rows.length - 1; i >= 0; i--) {
      let meta = null;
      if (rows[i][3]) {
        try {
          meta = JSON.parse(rows[i][3]);
        } catch (e) {}
      }
      logs.push({
        ts: String(rows[i][0] || ''),
        level: String(rows[i][1] || 'info'),
        message: String(rows[i][2] || ''),
        ...(meta ? { meta } : {}),
      });
    }
  }

  return { ok: true, state: state, history: history, logs: logs };
}

function doGet(e) {
  const secret = e && e.parameter ? e.parameter.secret : '';
  if (!isAuthorized(secret)) {
    return jsonOut({ ok: false, error: 'Unauthorized' });
  }
  return jsonOut(readAllData());
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!isAuthorized(body.secret)) {
      return jsonOut({ ok: false, error: 'Unauthorized' });
    }

    const { stateSheet, historySheet, logsSheet } = ensureAllTabs();
    const action = body.action;

    if (action === 'saveState') {
      const now = new Date().toISOString();
      const jsonVal = JSON.stringify(body.state || {});
      if (stateSheet.getLastRow() >= 2) {
        stateSheet.getRange(2, 1, 1, 3).setValues([['app_state', jsonVal, now]]);
      } else {
        stateSheet.appendRow(['app_state', jsonVal, now]);
      }
      return jsonOut({ ok: true });
    }

    if (action === 'appendHistory') {
      const item = body.entry || {};
      historySheet.appendRow([
        item.id || '',
        item.runAtUtc || '',
        item.cycleNumber || '',
        item.topicIndex || '',
        item.topicTitle || '',
        item.mediaKind || item.topicType || '',
        item.status || '',
        item.facebookUrl || '',
        item.linkedinUrl || '',
        item.error || '',
        JSON.stringify(item),
      ]);
      return jsonOut({ ok: true });
    }

    if (action === 'appendLog') {
      const log = body.entry || {};
      logsSheet.appendRow([
        log.ts || new Date().toISOString(),
        log.level || 'info',
        log.message || '',
        log.meta ? JSON.stringify(log.meta) : '',
      ]);
      return jsonOut({ ok: true });
    }

    return jsonOut({ ok: false, error: 'Unknown action: ' + action });
  } finally {
    lock.releaseLock();
  }
}
