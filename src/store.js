import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_STATE = {
  autoPostingEnabled: true,
  dmAutoReplyEnabled: true,
  repliedDmKeys: [],
  repliedCommentKeys: [],
  activeMonth: null,
  daysInMonth: 28,
  cycleNumber: 1,
  cycleTheme: 'Core Small-Business Automation & Demos',
  activeTopics: [],
  previousTitles: [],
  nextTopicIndex: 1,
  lastRunAt: null,
  lastSlot: null,
  totalRuns: 0,
  totalPublished: 0,
  usedAngles: {},
};

let writeChain = Promise.resolve();
let sheetWriteChain = Promise.resolve();
let hydrated = false;

export function getDataDir() {
  return process.env.DATA_DIR?.trim()
    ? path.resolve(process.env.DATA_DIR.trim())
    : path.resolve(process.cwd(), 'data');
}

function getFilePath(filename) {
  return path.join(getDataDir(), filename);
}

function getSheetConfig() {
  const url = process.env.GOOGLE_SCRIPT_URL?.trim() || null;
  const secret = process.env.GOOGLE_SCRIPT_SECRET?.trim() || '';
  return { url, secret };
}

async function ensureDir() {
  await fs.mkdir(getDataDir(), { recursive: true });
}

async function readJson(filename, fallback) {
  await ensureDir();
  const filePath = getFilePath(filename);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    if (!raw.trim()) return structuredClone(fallback);
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') {
      await atomicWriteJson(filename, fallback);
      return structuredClone(fallback);
    }
    throw err;
  }
}

function atomicWriteJson(filename, data) {
  const op = writeChain.then(async () => {
    await ensureDir();
    const filePath = getFilePath(filename);
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    await fs.rename(tmpPath, filePath);
  });
  writeChain = op.catch(() => {});
  return op;
}

async function postToSheet(action, payload) {
  const { url, secret } = getSheetConfig();
  if (!url) return null;

  const op = sheetWriteChain.then(async () => {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret, action, ...payload }),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    const data = JSON.parse(text);
    if (!data?.ok) {
      throw new Error(data?.error || `Google Sheet ${action} failed`);
    }
    return data;
  });

  sheetWriteChain = op.catch(() => {});
  return op;
}

export function isSheetConnected() {
  return Boolean(getSheetConfig().url);
}

/**
 * Pulls persisted state, history, and logs from Google Sheets on server startup.
 */
export async function hydrateFromSheet() {
  if (hydrated) return { hydrated: false, reason: 'already hydrated' };
  hydrated = true;

  const { url, secret } = getSheetConfig();
  if (!url) return { hydrated: false, reason: 'GOOGLE_SCRIPT_URL not set' };

  try {
    const sep = url.includes('?') ? '&' : '?';
    const fetchUrl = secret
      ? `${url}${sep}secret=${encodeURIComponent(secret)}`
      : url;
    const res = await fetch(fetchUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json();
    if (!data?.ok) {
      throw new Error(data?.error || 'Sheet hydration returned non-ok');
    }

    if (data.state && typeof data.state === 'object') {
      await atomicWriteJson('state.json', { ...DEFAULT_STATE, ...data.state });
    }
    if (Array.isArray(data.history) && data.history.length > 0) {
      await atomicWriteJson('history.json', data.history.slice(0, 200));
    }
    if (Array.isArray(data.logs) && data.logs.length > 0) {
      await atomicWriteJson('logs.json', data.logs.slice(0, 250));
    }
    return {
      hydrated: true,
      historyCount: data.history?.length || 0,
      logsCount: data.logs?.length || 0,
    };
  } catch (err) {
    console.error('[SHEET HYDRATE ERROR]', err.message);
    return { hydrated: false, error: err.message };
  }
}

export async function getState() {
  const state = await readJson('state.json', DEFAULT_STATE);
  return { ...DEFAULT_STATE, ...state };
}

export async function saveState(updater) {
  const current = await getState();
  const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
  await atomicWriteJson('state.json', next);
  try {
    await postToSheet('saveState', { state: next });
  } catch (err) {
    console.error('[SHEET saveState ERROR]', err.message);
  }
  return next;
}

export async function getHistory(limit = 50) {
  const list = await readJson('history.json', []);
  const items = Array.isArray(list) ? list : [];
  return limit ? items.slice(0, limit) : items;
}

export async function appendHistory(entry) {
  const list = await getHistory(0);
  list.unshift(entry);
  const trimmed = list.slice(0, 200);
  await atomicWriteJson('history.json', trimmed);
  try {
    await postToSheet('appendHistory', { entry });
  } catch (err) {
    console.error('[SHEET appendHistory ERROR]', err.message);
  }
  return entry;
}

export async function updateHistoryEntry(id, updater) {
  const list = await getHistory(0);
  const idx = list.findIndex((item) => item.id === id);
  if (idx === -1) return null;
  list[idx] = typeof updater === 'function' ? updater(list[idx]) : { ...list[idx], ...updater };
  await atomicWriteJson('history.json', list);
  return list[idx];
}

export async function getLogs(limit = 80) {
  const list = await readJson('logs.json', []);
  const items = Array.isArray(list) ? list : [];
  return limit ? items.slice(0, limit) : items;
}

export async function appendLog(level, message, meta = null) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    message,
    ...(meta ? { meta } : {}),
  };
  const prefix = `[${entry.ts}] [${level.toUpperCase()}]`;
  if (level === 'error') {
    console.error(prefix, message, meta || '');
  } else {
    console.log(prefix, message);
  }
  const list = await getLogs(0);
  list.unshift(entry);
  await atomicWriteJson('logs.json', list.slice(0, 250));

  // Sync logs to Google Sheet asynchronously so API responses stay fast
  postToSheet('appendLog', { entry }).catch(() => {});
  return entry;
}
