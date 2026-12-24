import { existsSync } from 'node:fs';
import path from 'node:path';
import { getTopicByIndex } from './topics.js';
import {
  generateMonthPlan,
  getCurrentUtcYearMonth,
  getDaysInMonth,
  getNextYearMonth,
  syncLockedClipsInTopics,
} from './topicGenerator.js';
import { generatePostCopy } from './copywriter.js';
import { renderCarouselSlides } from './renderer.js';
import {
  addFirstComment,
  publishPost,
  resolveConnectedTargets,
  uploadLocalMediaToZernio,
} from './zernio.js';
import { sendRunReportEmail } from './email.js';
import { appendHistory, appendLog, getState, saveState } from './store.js';

let isRunning = false;

export function getNextScheduledRuns() {
  const slots = [
    { label: 'Slot 1', cron: process.env.CRON_SLOT_1?.trim() || '0 10 * * *' },
    { label: 'Slot 2', cron: process.env.CRON_SLOT_2?.trim() || '0 19 * * *' },
  ];

  const now = new Date();
  return slots.map(({ label, cron }) => {
    const parts = cron.split(/\s+/);
    const min = Number.parseInt(parts[0], 10);
    const hour = Number.parseInt(parts[1], 10);

    if (!Number.isFinite(min) || !Number.isFinite(hour)) {
      return { label, cron, utc: cron, pkt: 'Custom cron' };
    }

    const candidate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, min, 0)
    );
    if (candidate <= now) {
      candidate.setUTCDate(candidate.getUTCDate() + 1);
    }

    const utc = candidate.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const pktDate = new Date(candidate.getTime() + 5 * 60 * 60 * 1000);
    const pkt = pktDate.toISOString().replace('T', ' ').slice(0, 16) + ' PKT';
    return { label, cron, utc, pkt };
  });
}

export function isRunLocked() {
  return isRunning;
}

export function getActiveTopicFromState(state) {
  const list = Array.isArray(state?.activeTopics) && state.activeTopics.length > 0
    ? state.activeTopics
    : null;
  if (!list) return getTopicByIndex(state?.nextTopicIndex || 1);
  const idx = Math.max(0, Math.min(list.length - 1, (state?.nextTopicIndex || 1) - 1));
  return list[idx];
}

export async function ensureActiveMonthTopics({ mock = false } = {}) {
  const state = await getState();
  const targetMonth = state.activeMonth || getCurrentUtcYearMonth();
  const expectedDays = getDaysInMonth(targetMonth);

  if (
    Array.isArray(state.activeTopics) &&
    state.activeTopics.length === expectedDays &&
    state.activeMonth === targetMonth &&
    state.daysInMonth === expectedDays
  ) {
    const synced = syncLockedClipsInTopics(state.activeTopics);
    if (synced.changed) {
      return saveState({ activeTopics: synced.topics });
    }
    return state;
  }

  const plan = await generateMonthPlan({
    yearMonth: targetMonth,
    cycleNumber: state.cycleNumber || 1,
    previousTitles: state.previousTitles || [],
    mock,
    onWarn: (msg) => appendLog('warn', msg).catch(() => {}),
  });

  const safeIndex = Math.max(
    1,
    Math.min(plan.daysInMonth, state.nextTopicIndex || 1)
  );

  const updated = await saveState({
    activeMonth: plan.activeMonth,
    daysInMonth: plan.daysInMonth,
    cycleNumber: plan.cycleNumber,
    cycleTheme: plan.cycleTheme,
    activeTopics: plan.topics,
    nextTopicIndex: safeIndex,
  });

  await appendLog(
    'info',
    `Initialized ${plan.activeMonth} (${plan.daysInMonth - 3} carousels + 3 videos = ${
      plan.daysInMonth
    }) · Cycle ${plan.cycleNumber}: ${plan.cycleTheme}`
  );

  return updated;
}

export async function runAutomationSlot({
  slotLabel = 'Manual',
  dryRunOverride = null,
  mockOpenAI = false,
  advanceState = true,
  isScheduled = false,
} = {}) {
  const preState = await getState();
  if (isScheduled && preState.autoPostingEnabled === false) {
    await appendLog(
      'info',
      `Skipped ${slotLabel} — Auto-Posting is currently STOPPED on dashboard.`
    );
    return {
      skipped: true,
      reason: 'auto_posting_stopped',
      status: 'skipped',
      slotLabel,
      topicIndex: preState.nextTopicIndex,
      cycleNumber: preState.cycleNumber,
    };
  }

  if (isRunning) {
    throw new Error('Another automation run is already in progress. Skipping overlap.');
  }

  isRunning = true;
  const runAtUtc = new Date().toISOString();
  const dryRun =
    dryRunOverride !== null
      ? Boolean(dryRunOverride)
      : String(process.env.DRY_RUN ?? 'true').toLowerCase() !== 'false';

  const state = await ensureActiveMonthTopics({ mock: mockOpenAI });
  const topic = getActiveTopicFromState(state);
  const cycleNumber = state.cycleNumber;
  const runId = `cycle-${cycleNumber}-topic-${topic.index}-${Date.now()}`;

  await appendLog('info', `Starting ${slotLabel} run for Topic #${topic.index} (Cycle ${cycleNumber})`, {
    topicTitle: topic.title,
    dryRun,
    mockOpenAI,
  });

  const report = {
    id: runId,
    runAtUtc,
    slotLabel,
    topicIndex: topic.index,
    topicType: topic.type,
    mediaKind: topic.type,
    topicTitle: topic.title,
    cycleNumber,
    status: dryRun ? 'dry_run' : 'published',
    facebookUrl: null,
    linkedinUrl: null,
    captionPreview: '',
    hashtags: [],
    previewImages: [],
    error: null,
    nextRuns: getNextScheduledRuns(),
  };

  try {
    const previousAngles = state.usedAngles?.[String(topic.index)] || [];
    const copy = await generatePostCopy({
      topic,
      cycleNumber,
      previousAngles,
      mock: mockOpenAI,
    });

    report.captionPreview = copy.fullCaption;
    report.hashtags = copy.hashtags;

    // Determine whether this run posts an MP4 clip or a 5-slide PNG carousel
    let useClipPath = null;
    if (topic.type === 'clip' && topic.clipPath) {
      const resolvedClip = path.resolve(topic.clipPath);
      if (existsSync(resolvedClip)) {
        useClipPath = resolvedClip;
        report.mediaKind = 'clip';
      } else {
        await appendLog(
          'warn',
          `Clip missing at ${topic.clipPath}; falling back cleanly to 5-slide carousel.`
        );
        report.mediaKind = 'carousel_fallback';
      }
    }

    let renderedSlides = [];
    if (!useClipPath) {
      const outputDir = path.resolve('media', runId);
      renderedSlides = await renderCarouselSlides({
        slides: copy.slides,
        outputDir,
        showPricing: Boolean(topic.showPricing),
      });
      report.previewImages = renderedSlides.map(
        (s) => `/media/${runId}/${s.filename}`
      );
      await appendLog('info', `Rendered 5 PNG slides in media/${runId}`);
    }

    if (dryRun) {
      await appendLog(
        'info',
        `DRY RUN — skipped Zernio publish for Topic #${topic.index} (${report.mediaKind})`
      );
    } else {
      const { fbAccountId, liAccountId } = await resolveConnectedTargets({
        forceRefresh: true,
      });

      const activeNames = [
        fbAccountId ? 'Facebook' : null,
        liAccountId ? 'LinkedIn' : null,
      ].filter(Boolean);

      await appendLog(
        'info',
        `Publishing Topic #${topic.index} to: ${activeNames.join(', ') || 'none'}`
      );

      const mediaItems = [];
      if (useClipPath) {
        const videoUrl = await uploadLocalMediaToZernio(useClipPath, 'video/mp4');
        mediaItems.push({ type: 'video', url: videoUrl });
      } else {
        for (const slide of renderedSlides) {
          const imgUrl = await uploadLocalMediaToZernio(slide.filePath, 'image/png');
          mediaItems.push({ type: 'image', url: imgUrl });
        }
      }

      const zernioRes = await publishPost({
        fullCaption: copy.fullCaption,
        mediaItems,
        fbAccountId,
        liAccountId,
      });

      report.facebookUrl = zernioRes.facebookUrl;
      report.linkedinUrl = zernioRes.linkedinUrl;
      report.zernioPostId = zernioRes.zernioPostId;

      const errMessages = (zernioRes.platformErrors || [])
        .filter((e) => !e.url && e.status !== 'published')
        .map((e) => `${e.platform}: ${e.error || e.status}`);
      if (zernioRes.status === 'failed' && !zernioRes.facebookUrl && !zernioRes.linkedinUrl) {
        report.status = 'error';
        report.error = errMessages.join(' | ') || 'Zernio reported post status as failed.';
      } else if (errMessages.length > 0 || zernioRes.status === 'partial') {
        report.status = 'partial';
        report.error = errMessages.join(' | ') || 'One platform did not finish publishing.';
      } else {
        report.status = 'published';
      }

      await appendLog(
        report.status === 'published' ? 'info' : 'warn',
        `Zernio result for Topic #${topic.index}: ${report.status}`,
        {
          zernioPostId: zernioRes.zernioPostId,
          facebookUrl: zernioRes.facebookUrl,
          linkedinUrl: zernioRes.linkedinUrl,
          ...(report.error ? { error: report.error } : {}),
        }
      );

      // Post automatic First Comment with external URL (wrapped safely so a comment error never fails the post)
      const isPricingPost = topic.type !== 'clip' && Boolean(topic.showPricing);
      const firstCommentText = isPricingPost
        ? 'Live demos & open pricing (from $150 setup + $20/mo per platform): https://abduldev.tech'
        : 'Watch live demos & get in touch: https://abduldev.tech';

      const commentTargets = [
        fbAccountId && (zernioRes.facebookUrl || zernioRes.facebookPostId)
          ? {
              label: 'Facebook',
              accountId: fbAccountId,
              postId: zernioRes.facebookPostId || zernioRes.zernioPostId,
            }
          : null,
        liAccountId && (zernioRes.linkedinUrl || zernioRes.linkedinPostId)
          ? {
              label: 'LinkedIn',
              accountId: liAccountId,
              postId: zernioRes.linkedinPostId || zernioRes.zernioPostId,
            }
          : null,
      ].filter((t) => t && t.postId);

      for (const ct of commentTargets) {
        try {
          await addFirstComment({
            postId: ct.postId,
            accountId: ct.accountId,
            message: firstCommentText,
          });
          await appendLog(
            'info',
            `Posted automatic First Comment on ${ct.label} for Topic #${topic.index}.`
          );
        } catch (commentErr) {
          await appendLog(
            'warn',
            `First Comment skipped on ${ct.label} for Topic #${topic.index}: ${commentErr.message}`
          );
        }
      }
    }

    if (advanceState) {
      const totalSlots = state.activeTopics?.length || state.daysInMonth || 28;
      const isLastTopic = topic.index >= totalSlots;

      if (isLastTopic) {
        const nextCycle = cycleNumber + 1;
        const candidateMonth = getNextYearMonth(state.activeMonth || getCurrentUtcYearMonth());
        const currentUtcMonth = getCurrentUtcYearMonth();
        const nextMonth = candidateMonth >= currentUtcMonth ? candidateMonth : currentUtcMonth;

        const mergedTitles = [
          ...(state.previousTitles || []),
          ...(state.activeTopics || []).map((t) => t.title),
        ];
        const uniqueTitles = [...new Set(mergedTitles)].slice(-120);

        const nextPlan = await generateMonthPlan({
          yearMonth: nextMonth,
          cycleNumber: nextCycle,
          previousTitles: uniqueTitles,
          mock: mockOpenAI,
          onWarn: (msg) => appendLog('warn', msg).catch(() => {}),
        });

        await saveState((cur) => ({
          ...cur,
          activeMonth: nextPlan.activeMonth,
          daysInMonth: nextPlan.daysInMonth,
          cycleNumber: nextPlan.cycleNumber,
          cycleTheme: nextPlan.cycleTheme,
          activeTopics: nextPlan.topics,
          previousTitles: uniqueTitles,
          nextTopicIndex: 1,
          lastRunAt: runAtUtc,
          lastSlot: slotLabel,
          totalRuns: (cur.totalRuns || 0) + 1,
          totalPublished:
            dryRun || report.status === 'error'
              ? cur.totalPublished || 0
              : (cur.totalPublished || 0) + 1,
          usedAngles: {},
        }));

        await appendLog(
          'info',
          `Rolled over to ${nextPlan.activeMonth} (${nextPlan.daysInMonth - 3} carousels + 3 videos) · Cycle ${nextPlan.cycleNumber}: ${nextPlan.cycleTheme}`
        );
      } else {
        await saveState((cur) => {
          const prevList = cur.usedAngles?.[String(topic.index)] || [];
          return {
            ...cur,
            nextTopicIndex: topic.index + 1,
            lastRunAt: runAtUtc,
            lastSlot: slotLabel,
            totalRuns: (cur.totalRuns || 0) + 1,
            totalPublished:
              dryRun || report.status === 'error'
                ? cur.totalPublished || 0
                : (cur.totalPublished || 0) + 1,
            usedAngles: {
              ...(cur.usedAngles || {}),
              [String(topic.index)]: [...prevList.slice(-4), copy.angle],
            },
          };
        });
      }
    }

    report.nextRuns = getNextScheduledRuns();
    await appendHistory(report);
  } catch (err) {
    report.status = 'error';
    report.error = err.message || 'Unknown automation error';
    await appendLog('error', `Run failed for Topic #${topic.index}: ${report.error}`);
    await appendHistory(report);
  } finally {
    isRunning = false;
  }

  // Send Resend report email (always on live/error, or on dry-run if SEND_EMAIL_ON_DRY_RUN=true)
  const sendOnDryRun =
    String(process.env.SEND_EMAIL_ON_DRY_RUN ?? 'false').toLowerCase() === 'true';

  if (!dryRun || report.status === 'error' || sendOnDryRun) {
    try {
      const emailRes = await sendRunReportEmail(report);
      if (emailRes.sent) {
        await appendLog('info', 'Resend daily report email sent.', { id: emailRes.id });
      }
    } catch (emailErr) {
      await appendLog('error', `Failed to send Resend email: ${emailErr.message}`);
    }
  }

  return report;
}
