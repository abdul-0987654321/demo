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
import {
  acceptAndReplyRequest,
  COMMENT_TRIGGER_KEYWORDS,
  ensurePublicCommentRules,
  FIXED_REPLY_TEXT,
  getInboxMessages,
  getPost,
  getPostComments,
  listAllInboxConversations,
  listCommentAutomations,
  listCommentedPosts,
  resolveConnectedTargets,
  sendInboxReply,
} from './src/zernio.js';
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

let dmSweepRunning = false;

async function recordRepliedDmKey(key) {
  await saveState((cur) => {
    const existing = Array.isArray(cur.repliedDmKeys) ? cur.repliedDmKeys : [];
    if (existing.includes(key)) return cur;
    return {
      ...cur,
      repliedDmKeys: [...existing, key].slice(-200),
    };
  });
}

export async function runDmAutoReplySweep() {
  if (dmSweepRunning || !process.env.ZERNIO_API_KEY?.trim()) return { checked: 0, replied: 0 };
  const state = await getState();
  if (state.dmAutoReplyEnabled === false) return { checked: 0, replied: 0, paused: true };

  dmSweepRunning = true;
  let replied = 0;
  try {
    const conversations = await listAllInboxConversations();
    const repliedSet = new Set(state.repliedDmKeys || []);

    for (const conv of conversations) {
      if (!conv.id || !conv.accountId) continue;
      if (conv.lastDirection === 'outbound') continue;

      const convKey = `${conv.id}:${conv.updatedAt || conv.lastMessage || ''}`;
      if (repliedSet.has(convKey)) continue;

      try {
        const messages = await getInboxMessages(conv.id);
        const latest = messages[messages.length - 1];
        if (!latest || latest.direction === 'outbound') {
          await recordRepliedDmKey(convKey);
          continue;
        }
        const msgKey = latest.id ? `msg:${latest.id}` : convKey;
        if (repliedSet.has(msgKey) || latest.text === FIXED_REPLY_TEXT) {
          await recordRepliedDmKey(convKey);
          continue;
        }

        if (conv.folder === 'requests') {
          await acceptAndReplyRequest({
            conversationId: conv.id,
            accountId: conv.accountId,
            message: FIXED_REPLY_TEXT,
          });
        } else {
          await sendInboxReply({
            conversationId: conv.id,
            accountId: conv.accountId,
            message: FIXED_REPLY_TEXT,
          });
        }
        await recordRepliedDmKey(convKey);
        if (latest.id) await recordRepliedDmKey(msgKey);
        repliedSet.add(convKey);
        replied += 1;
        await appendLog(
          'info',
          `Auto-replied to incoming ${conv.platform || 'DM'} message from ${conv.participantName}`
        );
      } catch (err) {
        await appendLog('warn', `DM auto-reply failed for ${conv.id}: ${err.message}`);
      }
    }
    return { checked: conversations.length, replied };
  } catch (err) {
    return { checked: 0, replied: 0, error: err.message };
  } finally {
    dmSweepRunning = false;
  }
}

app.get('/api/inbox', async (_req, res) => {
  const [state, targets] = await Promise.all([getState(), resolveConnectedTargets()]);
  const result = {
    ok: true,
    dmAutoReplyEnabled: state.dmAutoReplyEnabled !== false,
    fixedReplyText: FIXED_REPLY_TEXT,
    triggerKeywords: COMMENT_TRIGGER_KEYWORDS,
    platforms: {
      facebook: Boolean(targets.fbAccountId),
      linkedin: Boolean(targets.liAccountId),
    },
    rules: [],
    rulesError: null,
    conversations: [],
    conversationsError: null,
    commentedPosts: [],
    commentsError: null,
  };

  if (!process.env.ZERNIO_API_KEY?.trim()) {
    return res.json(result);
  }

  await Promise.all([
    listCommentAutomations(targets.profileId)
      .then((rules) => {
        result.rules = rules;
      })
      .catch((err) => {
        result.rulesError = err.message;
      }),
    listAllInboxConversations()
      .then((convs) => {
        result.conversations = convs;
      })
      .catch((err) => {
        result.conversationsError = err.message;
      }),
    listCommentedPosts()
      .then((posts) => {
        result.commentedPosts = Array.isArray(posts) ? posts.slice(0, 15) : [];
      })
      .catch((err) => {
        result.commentsError = err.message;
      }),
  ]);

  res.json(result);
});

app.get('/api/inbox/conversations/:id/messages', async (req, res) => {
  try {
    const messages = await getInboxMessages(req.params.id);
    res.json({ ok: true, messages });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

app.get('/api/inbox/comments/:postId', async (req, res) => {
  try {
    const accountId = req.query?.accountId?.toString().trim();
    if (!accountId) {
      return res.status(400).json({ ok: false, error: 'accountId query param is required.' });
    }
    const comments = await getPostComments({ postId: req.params.postId, accountId });
    res.json({ ok: true, comments });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

app.post('/api/inbox/conversations/:id/reply', async (req, res) => {
  try {
    const { accountId, message } = req.body || {};
    if (!accountId || !message?.trim()) {
      return res.status(400).json({ ok: false, error: 'accountId and message are required.' });
    }
    const data = await sendInboxReply({
      conversationId: req.params.id,
      accountId,
      message: message.trim(),
    });
    res.json({ ok: true, data });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

app.post('/api/inbox/auto-reply/toggle', async (req, res) => {
  const cur = await getState();
  const nextVal =
    typeof req.body?.enabled === 'boolean'
      ? req.body.enabled
      : cur.dmAutoReplyEnabled === false;
  const updated = await saveState({ dmAutoReplyEnabled: nextVal });
  await appendLog('info', `DM Auto-Reply ${nextVal ? 'ENABLED' : 'PAUSED'} from dashboard.`);
  res.json({ ok: true, dmAutoReplyEnabled: updated.dmAutoReplyEnabled });
});

app.post('/api/inbox/auto-reply/sweep', async (_req, res) => {
  const result = await runDmAutoReplySweep();
  res.json({ ok: true, ...result });
});

app.post('/api/comments/setup', async (_req, res) => {
  try {
    const data = await ensurePublicCommentRules();
    await appendLog('info', 'Verified/activated FB & LinkedIn public commentReply rules in Zernio.', {
      results: data.results,
    });
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

app.post('/api/webhooks/zernio', (req, res) => {
  res.status(200).json({ ok: true });

  const eventName =
    req.headers['x-zernio-event']?.toString() || req.body?.event || '';
  if (eventName !== 'message.received') return;

  (async () => {
    const state = await getState();
    if (state.dmAutoReplyEnabled === false) return;

    const payload = req.body?.data || req.body || {};
    const conversationId =
      payload.conversationId || payload.conversation?.id || payload.conversation?._id;
    const accountId =
      payload.accountId ||
      payload.account?.accountId ||
      payload.account?.id ||
      payload.conversation?.accountId;
    const messageId = payload.messageId || payload.message?.id || payload.id;
    const rawDir = String(
      payload.direction || payload.message?.direction || ''
    ).toLowerCase();
    const isFromMe = Boolean(
      payload.isFromMe ||
        payload.message?.sender?.isOwner ||
        rawDir === 'outbound' ||
        rawDir === 'outgoing'
    );

    if (!conversationId || !accountId || isFromMe) return;
    const msgKey = messageId ? `msg:${messageId}` : `wh:${conversationId}:${Date.now()}`;
    if ((state.repliedDmKeys || []).includes(msgKey)) return;

    await sendInboxReply({
      conversationId,
      accountId,
      message: FIXED_REPLY_TEXT,
    });
    await recordRepliedDmKey(msgKey);
    await appendLog('info', `Webhook auto-replied to incoming DM (${conversationId}).`);
  })().catch((err) => {
    appendLog('warn', `Webhook DM auto-reply failed: ${err.message}`).catch(() => {});
  });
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

function startDmPollingLoop() {
  const intervalMs = 60 * 1000;
  setTimeout(() => {
    runDmAutoReplySweep().catch(() => {});
  }, 5000).unref();
  setInterval(() => {
    runDmAutoReplySweep().catch(() => {});
  }, intervalMs).unref();
}

export async function startServer() {
  const sheetRes = await hydrateFromSheet();
  await ensureActiveMonthTopics({ mock: !process.env.OPENAI_API_KEY?.trim() });
  startCronJobs();
  startSelfKeepAlive();
  startDmPollingLoop();

  if (process.env.ZERNIO_API_KEY?.trim()) {
    ensurePublicCommentRules()
      .then((res) => {
        appendLog('info', 'Auto-verified FB & LinkedIn comment rules on startup.', {
          results: res.results?.map((r) => ({ platform: r.platform, action: r.action })),
        }).catch(() => {});
      })
      .catch((err) => {
        appendLog('warn', `Startup comment rule check skipped: ${err.message}`).catch(() => {});
      });
  }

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
