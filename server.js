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
  replyToComment,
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

async function syncPendingHistoryPosts() {
  if (!process.env.ZERNIO_API_KEY?.trim()) {
    return { updatedCount: 0, errors: [] };
  }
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
        error: nextStatus === 'published' ? null : errMsgs.join(' | ') || cur.error || null,
      }));
      updatedCount += 1;
    } catch (err) {
      errors.push({ id: item.id, message: err.message });
    }
  }

  return { updatedCount, errors };
}

app.post('/api/posts/sync', async (_req, res) => {
  const { updatedCount, errors } = await syncPendingHistoryPosts();
  res.json({ ok: true, updatedCount, errors });
});

let dmSweepRunning = false;
let liCommentSweepRunning = false;
let lastCommentFetchWarnAt = 0;
const lastLiCheckedAtByPost = new Map();
const lastLiCommentCountByPost = new Map();

const LINKEDIN_KEYWORD_REGEX = new RegExp(
  `\\b(${COMMENT_TRIGGER_KEYWORDS.map((k) =>
    k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  ).join('|')})\\b`,
  'i'
);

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

async function recordRepliedCommentKey(key) {
  await saveState((cur) => {
    const existing = Array.isArray(cur.repliedCommentKeys) ? cur.repliedCommentKeys : [];
    if (existing.includes(key)) return cur;
    return {
      ...cur,
      repliedCommentKeys: [...existing, key].slice(-300),
    };
  });
}

export async function runLinkedInCommentAutoReplySweep() {
  if (liCommentSweepRunning || !process.env.ZERNIO_API_KEY?.trim()) {
    return { postsChecked: 0, replied: 0 };
  }
  liCommentSweepRunning = true;
  let postsChecked = 0;
  let replied = 0;

  try {
    const [state, posts] = await Promise.all([getState(), listCommentedPosts()]);
    const repliedSet = new Set(state.repliedCommentKeys || []);
    const nowMs = Date.now();
    const recentCutoffMs = nowMs - 48 * 60 * 60 * 1000;
    const olderCutoffMs = nowMs - 7 * 24 * 60 * 60 * 1000;

    const liPosts = (Array.isArray(posts) ? posts : [])
      .filter((p) => String(p?.platform || '').toLowerCase() === 'linkedin' && p.id && p.accountId)
      .sort((a, b) => new Date(b.createdTime || 0).getTime() - new Date(a.createdTime || 0).getTime())
      .filter((p) => {
        const ts = p.createdTime ? new Date(p.createdTime).getTime() : nowMs;
        if (Number.isFinite(ts) && ts < olderCutoffMs) return false;
        if (!Number.isFinite(ts) || ts >= recentCutoffMs) return true;

        const count = Number(p.commentCount || 0);
        if (count <= 0) return false;
        const prevCount = lastLiCommentCountByPost.get(p.id);
        const lastChecked = lastLiCheckedAtByPost.get(p.id) || 0;
        return prevCount !== count || nowMs - lastChecked >= 15 * 60 * 1000;
      })
      .slice(0, 3);

    for (const post of liPosts) {
      postsChecked += 1;
      lastLiCheckedAtByPost.set(post.id, nowMs);
      lastLiCommentCountByPost.set(post.id, Number(post.commentCount || 0));
      let comments = [];
      try {
        comments = await getPostComments({ postId: post.id, accountId: post.accountId });
        lastCommentFetchWarnAt = 0;
      } catch (err) {
        if (nowMs - lastCommentFetchWarnAt >= 15 * 60 * 1000) {
          lastCommentFetchWarnAt = nowMs;
          await appendLog(
            'warn',
            `LinkedIn comments temporarily unavailable (${err.message}); retrying quietly.`
          );
        }
        continue;
      }
      if (!Array.isArray(comments) || comments.length === 0) continue;

      const authorAlreadyReplied = new Set();
      for (const c of comments) {
        const authorId = c.from?.id || null;
        const hasOwnerReply =
          Array.isArray(c.replies) &&
          c.replies.some(
            (rep) =>
              rep.from?.isOwner === true ||
              String(rep.message || rep.text || '').includes('abduldev.tech')
          );
        if (authorId && hasOwnerReply) {
          authorAlreadyReplied.add(authorId);
        }
      }

      // Inspect newest comments first so a user with older unanswered comments receives 1 clean reply on their latest comment.
      const sorted = [...comments].sort((a, b) => {
        const ta = new Date(a.createdTime || 0).getTime();
        const tb = new Date(b.createdTime || 0).getTime();
        return tb - ta;
      });

      for (const c of sorted) {
        if (!c.id || c.from?.isOwner === true) continue;
        const text = String(c.message || c.text || c.content || '');
        if (!LINKEDIN_KEYWORD_REGEX.test(text)) continue;

        const hasOwnerReply =
          Array.isArray(c.replies) &&
          c.replies.some(
            (rep) =>
              rep.from?.isOwner === true ||
              String(rep.message || rep.text || '').includes('abduldev.tech')
          );
        if (hasOwnerReply) {
          await recordRepliedCommentKey(`comment:${c.id}`);
          continue;
        }

        const commentKey = `comment:${c.id}`;
        const authorId = c.from?.id || null;
        const postAuthorKey = authorId ? `postAuthor:${post.id}:${authorId}` : null;

        if (
          repliedSet.has(commentKey) ||
          (authorId && authorAlreadyReplied.has(authorId)) ||
          (postAuthorKey && repliedSet.has(postAuthorKey))
        ) {
          continue;
        }

        try {
          await replyToComment({
            postId: post.id,
            accountId: post.accountId,
            commentId: c.id,
            message: FIXED_REPLY_TEXT,
            mentionAuthor: true,
          });
          await recordRepliedCommentKey(commentKey);
          repliedSet.add(commentKey);
          if (postAuthorKey) {
            await recordRepliedCommentKey(postAuthorKey);
            repliedSet.add(postAuthorKey);
          }
          if (authorId) authorAlreadyReplied.add(authorId);
          replied += 1;
          await appendLog(
            'info',
            `Auto-replied to LinkedIn comment from ${c.from?.name || 'User'} ("${text.slice(0, 60)}")`
          );
        } catch (err) {
          await appendLog(
            'warn',
            `LinkedIn comment reply failed for ${c.id}: ${err.message}`
          );
        }
      }
    }

    return { postsChecked, replied };
  } catch (err) {
    return { postsChecked, replied, error: err.message };
  } finally {
    liCommentSweepRunning = false;
  }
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
        const filtered = (rules || []).filter(
          (r) => !(r.platform === 'linkedin' && r.status !== 'active')
        );
        if (targets.liAccountId) {
          filtered.push({
            id: 'server-linkedin-poller',
            name: 'Abdul Dev LinkedIn Auto-Reply (3-min Smart Poller)',
            platform: 'linkedin',
            accountId: targets.liAccountId,
            trigger: 'comment',
            status: 'active',
            keywords: COMMENT_TRIGGER_KEYWORDS,
            commentReply: FIXED_REPLY_TEXT,
            publicReplyPolicy: 'always',
            hasDm: false,
            stats: null,
          });
        }
        result.rules = filtered;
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
  const [dmRes, liRes] = await Promise.all([
    runDmAutoReplySweep(),
    runLinkedInCommentAutoReplySweep(),
  ]);
  res.json({
    ok: true,
    ...dmRes,
    commentsChecked: liRes.postsChecked,
    commentsReplied: liRes.replied,
    commentsError: liRes.error || null,
  });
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
  const dmIntervalMs = 60 * 1000;
  const liIntervalMs = 3 * 60 * 1000;
  const syncIntervalMs = 10 * 60 * 1000;

  setTimeout(() => {
    runDmAutoReplySweep().catch(() => {});
    runLinkedInCommentAutoReplySweep().catch(() => {});
    syncPendingHistoryPosts().catch(() => {});
  }, 5000).unref();

  setInterval(() => {
    runDmAutoReplySweep().catch(() => {});
  }, dmIntervalMs).unref();

  setInterval(() => {
    runLinkedInCommentAutoReplySweep().catch(() => {});
  }, liIntervalMs).unref();

  setInterval(() => {
    syncPendingHistoryPosts().catch(() => {});
  }, syncIntervalMs).unref();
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
