import fs from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_STATE = {
  nextTopicIndex: 1,
  cycleNumber: 1,
  lastRunAt: null,
  lastSlot: null,
  totalRuns: 0,
  totalPublished: 0,
  usedAngles: {},
};

let writeChain = Promise.resolve();

export function getDataDir() {
  return process.env.DATA_DIR?.trim()
    ? path.resolve(process.env.DATA_DIR.trim())
    : path.resolve(process.cwd(), 'data');
}

function getFilePath(filename) {
  return path.join(getDataDir(), filename);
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

export async function getState() {
  const state = await readJson('state.json', DEFAULT_STATE);
  return { ...DEFAULT_STATE, ...state };
}

export async function saveState(updater) {
  const current = await getState();
  const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
  await atomicWriteJson('state.json', next);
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
  return entry;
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
  return entry;
}
