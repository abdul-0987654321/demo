import 'dotenv/config';
import express from 'express';
import cron from 'node-cron';
import path from 'node:path';
import {
  appendLog,
  getHistory,
  getLogs,
  getState,
  hydrateFromSheet,
  isSheetConnected,
  saveState,
  updateHistoryEntry,
} from './src/store.js';
import { getPost, resolveConnectedTargets } from './src/zernio.js';
import {
  ensureActiveMonthTopics,
  getActiveTopicFromState,
  getNextScheduledRuns,
  isRunLocked,
  runAutomationSlot,
} from './src/runner.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const CRON_SLOT_1 = process.env.CRON_SLOT_1?.trim() || '0 10 * * *';
const CRON_SLOT_2 = process.env.CRON_SLOT_2?.trim() || '0 19 * * *';

app.use(express.json());
app.use('/media', express.static(path.resolve('media')));
app.use(express.static(path.resolve('public')));

function isDryRun() {
  return String(process.env.DRY_RUN ?? 'true').toLowerCase() !== 'false';
}

async function getPlatformStatus() {
  const resolved = await resolveConnectedTargets();
  return {
    facebook: Boolean(resolved.fbAccountId),
    linkedin: Boolean(resolved.liAccountId),
  };
}

function requireAdminToken(req, res, next) {
  const expected = process.env.ADMIN_TOKEN?.trim();
  if (!expected) return next();

  const provided =
    req.headers['x-admin-token']?.toString().trim() ||
    req.query?.token?.toString().trim() ||
    req.body?.token?.toString().trim();

  if (provided !== expected) {
    return res.status(401).json({ error: 'Invalid or missing ADMIN_TOKEN.' });
  }
  return next();
}

app.get('/favicon.ico', (_req, res) => res.status(204).end());

app.get('/health', async (_req, res) => {
  const [state, platforms] = await Promise.all([
    ensureActiveMonthTopics({ mock: !process.env.OPENAI_API_KEY?.trim() }),
    getPlatformStatus(),
  ]);
  res.json({
    ok: true,
    uptime: Math.round(process.uptime()),
    dryRun: isDryRun(),
    autoPostingEnabled: state.autoPostingEnabled !== false,
    sheetConnected: isSheetConnected(),
    activeMonth: state.activeMonth,
    daysInMonth: state.daysInMonth,
    cycleTheme: state.cycleTheme,
    nextTopicIndex: state.nextTopicIndex,
    cycleNumber: state.cycleNumber,
    platforms,
    schedule: [CRON_SLOT_1, CRON_SLOT_2],
  });
});

app.get('/api/dashboard', async (_req, res) => {
  const [state, history, logs, platforms] = await Promise.all([
    ensureActiveMonthTopics({ mock: !process.env.OPENAI_API_KEY?.trim() }),
    getHistory(30),
    getLogs(40),
    getPlatformStatus(),
  ]);
  const nextTopic = getActiveTopicFromState(state);
  const days = state.daysInMonth || state.activeTopics?.length || 28;
  const videosCount = (state.activeTopics || []).filter((t) => t.type === 'clip').length || 3;
  const carouselsCount = Math.max(0, days - videosCount);

  res.json({
    ok: true,
    uptime: Math.round(process.uptime()),
    dryRun: isDryRun(),
    autoPostingEnabled: state.autoPostingEnabled !== false,
    sheetConnected: isSheetConnected(),
    running: isRunLocked(),
    platforms,
    state,
    monthSummary: {
      activeMonth: state.activeMonth,
      daysInMonth: days,
      carouselsCount,
      videosCount,
      cycleNumber: state.cycleNumber || 1,
      cycleTheme: state.cycleTheme || '',
    },
    nextTopic,
    nextRuns: getNextScheduledRuns(),
    history,
    logs,
  });
});

app.post('/api/automation/toggle', async (req, res) => {
  const current = await getState();
  const nextEnabled =
    typeof req.body?.enabled === 'boolean'
      ? req.body.enabled
      : current.autoPostingEnabled === false;

  const updated = await saveState({ autoPostingEnabled: nextEnabled });
  await appendLog(
    'info',
    `Auto-Posting ${nextEnabled ? 'STARTED' : 'STOPPED'} from dashboard.`
  );
  res.json({ ok: true, autoPostingEnabled: updated.autoPostingEnabled });
});

app.post('/api/run/live-test', async (_req, res) => {
  try {
    const report = await runAutomationSlot({
      slotLabel: 'Live Test Post',
      dryRunOverride: false,
      advanceState: true,
    });
    res.json({ ok: true, report });
  } catch (err) {
    res.status(409).json({ ok: false, error: err.message });
  }
});

app.post('/api/posts/sync', async (_req, res) => {
  const history = await getHistory(20);
  let updatedCount = 0;
  const errors = [];

  for (const item of history) {
    if (!item.zernioPostId) continue;
    const needsSync =
      !item.facebookUrl ||
      !item.linkedinUrl ||
      item.status === 'publishing' ||
      item.status === 'partial';
    if (!needsSync) continue;

    try {
      const latest = await getPost(item.zernioPostId);
      const errMsgs = (latest.platformErrors || []).map(
        (e) => `${e.platform}: ${e.error || e.status}`
      );
      const nextStatus =
        latest.status === 'failed'
          ? 'error'
          : latest.status === 'partial' || errMsgs.length > 0
          ? 'partial'
          : 'published';

      await updateHistoryEntry(item.id, (cur) => ({
        ...cur,
        facebookUrl: latest.facebookUrl || cur.facebookUrl,
        linkedinUrl: latest.linkedinUrl || cur.linkedinUrl,
        status: nextStatus,
        error: errMsgs.join(' | ') || cur.error || null,
      }));
      updatedCount += 1;
    } catch (err) {
      errors.push({ id: item.id, message: err.message });
    }
  }

  res.json({ ok: true, updatedCount, errors });
});

app.post('/api/run/preview', async (req, res) => {
  try {
    const useMock =
      req.query?.mock === '1' ||
      req.body?.mock === true ||
      !process.env.OPENAI_API_KEY?.trim();

    const report = await runAutomationSlot({
      slotLabel: 'Preview (Dry Run)',
      dryRunOverride: true,
      mockOpenAI: useMock,
      advanceState: false,
    });
    res.json({ ok: true, report, usedMock: useMock });
  } catch (err) {
    res.status(409).json({ ok: false, error: err.message });
  }
});

app.post('/api/run/now', requireAdminToken, async (_req, res) => {
  try {
    const report = await runAutomationSlot({
      slotLabel: 'Manual Run',
      dryRunOverride: null,
      advanceState: true,
    });
    res.json({ ok: true, report });
  } catch (err) {
    res.status(409).json({ ok: false, error: err.message });
  }
});

function startCronJobs() {
  const registerSlot = (expr, slotLabel) => {
    if (!cron.validate(expr)) {
      appendLog('error', `Invalid cron expression for ${slotLabel}: ${expr}`).catch(
        () => {}
      );
      return;
    }
    cron.schedule(
      expr,
      () => {
        runAutomationSlot({ slotLabel, advanceState: true, isScheduled: true }).catch((err) => {
          appendLog('error', `${slotLabel} failed: ${err.message}`).catch(() => {});
        });
      },
      { timezone: 'UTC' }
    );
  };

  registerSlot(CRON_SLOT_1, 'Slot 1 (UTC)');
  registerSlot(CRON_SLOT_2, 'Slot 2 (UTC)');
}

function startSelfKeepAlive() {
  const rawBase =
    process.env.APP_BASE_URL?.trim() || process.env.RENDER_EXTERNAL_URL?.trim();
  if (!rawBase) return;

  const healthUrl = `${rawBase.replace(/\/+$/, '')}/health`;
  const intervalMs = Math.round(4.5 * 60 * 1000);

  setInterval(async () => {
    try {
      await fetch(healthUrl, { signal: AbortSignal.timeout(10_000) });
    } catch {
      // Safe no-op on transient network errors
    }
  }, intervalMs).unref();
}

export async function startServer() {
  const sheetRes = await hydrateFromSheet();
  await ensureActiveMonthTopics({ mock: !process.env.OPENAI_API_KEY?.trim() });
  startCronJobs();
  startSelfKeepAlive();

  return app.listen(PORT, () => {
    const dbNote = isSheetConnected()
      ? `Sheet DB synced (${sheetRes.historyCount || 0} history rows)`
      : 'Local JSON storage';
    appendLog(
      'info',
      `Abdul Dev automation server listening on port ${PORT} (DRY_RUN=${isDryRun()}, ${dbNote})`
    ).catch(() => {});
  });
}

const entryArg = process.argv[1] ? process.argv[1].replace(/\\/g, '/') : '';
if (import.meta.url === `file://${entryArg}` || entryArg.endsWith('/server.js')) {
  startServer();
}

export default app;
