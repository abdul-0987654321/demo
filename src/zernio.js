import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const ZERNIO_BASE_URL = 'https://zernio.com/api/v1';

let accountsCache = { fetchedAt: 0, accounts: [] };

function getApiKey() {
  const key = process.env.ZERNIO_API_KEY?.trim();
  if (!key) {
    throw new Error('ZERNIO_API_KEY is missing in environment variables.');
  }
  return key;
}

async function zernioFetch(endpoint, options = {}) {
  const apiKey = getApiKey();
  const res = await fetch(`${ZERNIO_BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }

  if (!res.ok) {
    const msg =
      data?.message || data?.error || `Zernio API failed (${res.status})`;
    const err = new Error(msg);
    err.statusCode = res.status;
    err.details = data;
    throw err;
  }
  return data;
}

export async function getAccounts() {
  const data = await zernioFetch('/accounts', { method: 'GET' });
  const list = data?.accounts || data?.data || (Array.isArray(data) ? data : []);
  return list.map((raw) => ({
    accountId: raw._id || raw.id || raw.accountId,
    profileId: raw.profileId?._id || raw.profileId || null,
    platform: String(raw.platform || '').toLowerCase(),
    name: raw.displayName || raw.name || raw.username || 'Account',
    username: raw.username || null,
    status: raw.status || 'connected',
  }));
}

export async function uploadLocalMediaToZernio(filePath, contentType) {
  const buffer = await fs.readFile(filePath);
  const filename = path.basename(filePath);
  const presign = await zernioFetch('/media/presign', {
    method: 'POST',
    body: JSON.stringify({
      filename,
      contentType,
      size: buffer.length,
    }),
  });

  if (!presign?.uploadUrl || !presign?.publicUrl) {
    throw new Error('Zernio /media/presign did not return uploadUrl and publicUrl.');
  }

  const putRes = await fetch(presign.uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(buffer.length),
    },
    body: buffer,
  });

  if (!putRes.ok) {
    throw new Error(`Zernio presigned PUT upload failed (${putRes.status}).`);
  }

  return presign.publicUrl;
}

function extractPostIdFromPlatform(p, url) {
  const direct =
    p.platformPostId || p.externalPostId || p.postId || p.urn || null;
  if (direct) return String(direct);
  if (typeof url === 'string') {
    const liMatch = url.match(/urn:li:(?:ugcPost|share|activity):[A-Za-z0-9_-]+/);
    if (liMatch) return liMatch[0];
    const fbMatch = url.match(/facebook\.com\/(?:[^/]+\/posts\/|reel\/)?([0-9_]+)/);
    if (fbMatch) return fbMatch[1];
  }
  return null;
}

function extractUrls(postResponse) {
  const post = postResponse?.post || postResponse?.data || postResponse || {};
  const platforms = Array.isArray(post.platforms) ? post.platforms : [];
  const platformDetails = platforms.map((p) => {
    const url =
      p.platformPostUrl ||
      p.url ||
      p.shareUrl ||
      p.postUrl ||
      p.permalink ||
      null;
    const status = String(p.status || post.status || 'unknown').toLowerCase();
    return {
      platform: String(p.platform || '').toLowerCase(),
      accountId: p.accountId?._id || p.accountId || null,
      status,
      url,
      platformPostId: extractPostIdFromPlatform(p, url),
      error: p.error || p.errorMessage || null,
    };
  });

  const findEntry = (name) => platformDetails.find((p) => p.platform === name) || null;
  const platformErrors = platformDetails.filter(
    (p) => (p.status === 'failed' || (p.error && !p.url && p.status !== 'published'))
  );

  return {
    zernioPostId: post._id || post.id || null,
    status: String(post.status || 'unknown').toLowerCase(),
    facebookUrl: findEntry('facebook')?.url || null,
    linkedinUrl: findEntry('linkedin')?.url || null,
    facebookPostId: findEntry('facebook')?.platformPostId || null,
    linkedinPostId: findEntry('linkedin')?.platformPostId || null,
    platformDetails,
    platformErrors,
    platforms,
  };
}

const PENDING_STATUSES = new Set([
  'publishing',
  'pending',
  'processing',
  'queued',
  'in_progress',
  'scheduled',
  'unknown',
]);

function isPlatformPending(result, name) {
  const entry = result.platformDetails?.find((p) => p.platform === name);
  if (!entry) return !result.zernioPostId ? false : true;
  if (entry.url || entry.status === 'published') return false;
  if (entry.status === 'failed') return false;
  if (PENDING_STATUSES.has(entry.status)) return true;
  // Some async platform responses omit status before URL is ready.
  return !entry.error;
}

function shouldKeepPolling(result, { fbAccountId, liAccountId }) {
  if (!result?.zernioPostId) return false;
  if (PENDING_STATUSES.has(result.status) && result.status !== 'unknown') return true;
  if (fbAccountId && isPlatformPending(result, 'facebook')) return true;
  if (liAccountId && isPlatformPending(result, 'linkedin')) return true;
  return false;
}

export async function resolveConnectedTargets({ forceRefresh = false } = {}) {
  const envFb = process.env.ZERNIO_FB_ACCOUNT_ID?.trim() || null;
  const envLi = process.env.ZERNIO_LI_ACCOUNT_ID?.trim() || null;
  const envProfile = process.env.ZERNIO_PROFILE_ID?.trim() || null;

  let accounts = [];
  if (process.env.ZERNIO_API_KEY?.trim()) {
    const now = Date.now();
    if (forceRefresh || now - accountsCache.fetchedAt > 60_000) {
      try {
        accounts = await getAccounts();
        accountsCache = { fetchedAt: now, accounts };
      } catch {
        accounts = accountsCache.accounts || [];
      }
    } else {
      accounts = accountsCache.accounts;
    }
  }

  const pickAccount = (platformName) =>
    accounts.find(
      (a) =>
        a.platform === platformName &&
        a.status !== 'disconnected' &&
        a.status !== 'error'
    ) || accounts.find((a) => a.platform === platformName) || null;

  const fbAcc = pickAccount('facebook');
  const liAcc = pickAccount('linkedin');

  return {
    fbAccountId: envFb || fbAcc?.accountId || null,
    liAccountId: envLi || liAcc?.accountId || null,
    profileId: envProfile || fbAcc?.profileId || liAcc?.profileId || null,
    accounts,
  };
}

export async function getPost(zernioPostId) {
  const data = await zernioFetch(`/posts/${encodeURIComponent(zernioPostId)}`, {
    method: 'GET',
  });
  return extractUrls(data);
}

export async function publishPost({
  fullCaption,
  mediaItems,
  fbAccountId,
  liAccountId,
}) {
  const targets = [];
  if (fbAccountId) {
    targets.push({ platform: 'facebook', accountId: fbAccountId });
  }
  if (liAccountId) {
    targets.push({ platform: 'linkedin', accountId: liAccountId });
  }

  if (targets.length === 0) {
    throw new Error(
      'No connected Facebook or LinkedIn accounts found in Zernio.'
    );
  }

  const created = await zernioFetch('/posts', {
    method: 'POST',
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({
      content: fullCaption,
      mediaItems,
      platforms: targets,
      publishNow: true,
    }),
  });

  let result = extractUrls(created);

  // Poll Zernio post status up to 6 times (every 10s, ~60s max) for async platforms like LinkedIn.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (!shouldKeepPolling(result, { fbAccountId, liAccountId })) break;
    await new Promise((r) => setTimeout(r, 10_000));
    try {
      result = await getPost(result.zernioPostId);
    } catch {
      // Keep retrying on transient network hiccups during polling
    }
  }

  return result;
}

export async function addFirstComment({ postId, accountId, message }) {
  if (!postId || !accountId || !message?.trim()) {
    throw new Error('postId, accountId, and message are required for addFirstComment.');
  }
  return zernioFetch(`/inbox/comments/${encodeURIComponent(postId)}`, {
    method: 'POST',
    body: JSON.stringify({
      accountId,
      message: message.trim(),
    }),
  });
}

export const FIXED_REPLY_TEXT =
  'Here you can check the demos and contact me: https://abduldev.tech';

export const COMMENT_TRIGGER_KEYWORDS = [
  'BOT',
  'POST',
  'yes',
  'interested',
  'need',
  'price',
  'demo',
];

export async function createCommentAutomation({
  profileId,
  accountId,
  name,
  keywords,
  commentReply,
  dmMessage = null,
  publicReplyPolicy = null,
}) {
  return zernioFetch('/comment-automations', {
    method: 'POST',
    body: JSON.stringify({
      profileId,
      accountId,
      name,
      trigger: 'comment',
      keywords,
      matchMode: 'word',
      commentReply,
      ...(dmMessage
        ? { dmMessage, publicReplyPolicy: publicReplyPolicy || 'always' }
        : {}),
      isActive: true,
    }),
  });
}

export async function updateCommentAutomation(automationId, patch) {
  return zernioFetch(`/comment-automations/${encodeURIComponent(automationId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function listCommentAutomations(profileId = null) {
  const query = new URLSearchParams({ include: 'graph' });
  if (profileId) query.set('profileId', profileId);
  const data = await zernioFetch(`/comment-automations?${query.toString()}`, {
    method: 'GET',
  });
  const list =
    data?.automations || data?.data || (Array.isArray(data) ? data : []);
  return list.map((r) => ({
    id: r.id || r._id,
    name: r.name || 'Comment Rule',
    platform: String(r.platform || '').toLowerCase(),
    accountId: r.accountId?._id || r.accountId || null,
    trigger: r.trigger || 'comment',
    status: r.status || (r.isActive === false ? 'paused' : 'active'),
    keywords: Array.isArray(r.keywords) ? r.keywords : [],
    commentReply: r.commentReply || '',
    publicReplyPolicy: r.publicReplyPolicy || null,
    hasDm: Boolean(r.dmMessage || (Array.isArray(r.dmMessageVariations) && r.dmMessageVariations.length)),
    stats: r.stats || null,
  }));
}

export async function ensurePublicCommentRules() {
  const { fbAccountId, liAccountId, profileId } = await resolveConnectedTargets({
    forceRefresh: true,
  });

  if (!fbAccountId && !liAccountId) {
    throw new Error(
      'No connected Facebook or LinkedIn accounts found. Check ZERNIO_API_KEY.'
    );
  }
  if (!profileId) {
    throw new Error(
      'ZERNIO_PROFILE_ID could not be resolved from Zernio accounts.'
    );
  }

  let existing = [];
  try {
    existing = await listCommentAutomations(profileId);
  } catch {
    existing = [];
  }

  const results = [];

  // Pause any legacy Zernio LinkedIn comment-automation rule so our 1-min server poller handles LinkedIn without double-replies.
  const existingLiRules = existing.filter((r) => r.platform === 'linkedin');
  for (const liRule of existingLiRules) {
    if (liRule.id && liRule.status === 'active') {
      try {
        await updateCommentAutomation(liRule.id, { isActive: false });
      } catch {
        // Ignore if Zernio rejects pause; server poller still deduplicates via c.replies
      }
    }
  }
  if (liAccountId) {
    results.push({
      platform: 'linkedin',
      action: 'server_poller_active',
      accountId: liAccountId,
    });
  }

  const targets = [
    fbAccountId
      ? {
          platform: 'facebook',
          accountId: fbAccountId,
          name: 'Abdul Dev Facebook Reply',
          // Zernio requires dmMessage on Facebook comment-automations; 'always' ensures public reply posts even if DM is blocked.
          dmMessage: FIXED_REPLY_TEXT,
          publicReplyPolicy: 'always',
        }
      : null,
  ].filter(Boolean);

  for (const target of targets) {
    const expectsDm = Boolean(target.dmMessage);
    const sameAccountRules = existing.filter(
      (r) => r.accountId === target.accountId || r.platform === target.platform
    );
    const exactMatch = sameAccountRules.find(
      (r) =>
        r.status === 'active' &&
        r.hasDm === expectsDm &&
        r.commentReply === FIXED_REPLY_TEXT &&
        (!target.publicReplyPolicy || r.publicReplyPolicy === target.publicReplyPolicy)
    );

    if (exactMatch) {
      results.push({
        platform: target.platform,
        action: 'already_active',
        ruleId: exactMatch.id,
      });
      continue;
    }

    const reusable = sameAccountRules[0];
    if (reusable?.id && reusable.hasDm === expectsDm) {
      try {
        const updated = await updateCommentAutomation(reusable.id, {
          isActive: true,
          keywords: COMMENT_TRIGGER_KEYWORDS,
          commentReply: FIXED_REPLY_TEXT,
          ...(target.dmMessage
            ? {
                dmMessage: target.dmMessage,
                publicReplyPolicy: target.publicReplyPolicy,
              }
            : {}),
        });
        results.push({
          platform: target.platform,
          action: 'updated',
          ruleId: reusable.id,
          rule: updated?.automation || updated?.data || updated,
        });
        continue;
      } catch {
        // Fall through to create a fresh rule if PATCH is rejected
      }
    }

    try {
      const created = await createCommentAutomation({
        profileId,
        accountId: target.accountId,
        name: target.name,
        keywords: COMMENT_TRIGGER_KEYWORDS,
        commentReply: FIXED_REPLY_TEXT,
        dmMessage: target.dmMessage,
        publicReplyPolicy: target.publicReplyPolicy,
      });
      results.push({
        platform: target.platform,
        action: 'created',
        rule: created?.automation || created?.data || created,
      });
    } catch (err) {
      results.push({
        platform: target.platform,
        action: 'error',
        error: err.message,
      });
    }
  }

  const activeRules = await listCommentAutomations(profileId).catch(() => existing);
  const errors = results.filter((r) => r.action === 'error');
  if (errors.length === targets.length) {
    throw new Error(errors.map((e) => `${e.platform}: ${e.error}`).join(' | '));
  }
  return { profileId, results, activeRules };
}

function normalizeMessageDirection(rawDirection, item = {}) {
  const dir = String(rawDirection || '').toLowerCase();
  if (
    dir === 'outbound' ||
    dir === 'outgoing' ||
    dir === 'page' ||
    item.isFromMe ||
    item.isOutbound ||
    item.sender?.isOwner
  ) {
    return 'outbound';
  }
  if (dir === 'inbound' || dir === 'incoming') {
    return 'inbound';
  }
  return null;
}

export async function listInboxConversations({ folder = 'inbox', status = 'active' } = {}) {
  const query = new URLSearchParams({ folder, status });
  const data = await zernioFetch(`/inbox/conversations?${query.toString()}`, {
    method: 'GET',
  });
  const list =
    data?.conversations || data?.data || (Array.isArray(data) ? data : []);
  return list.map((c) => ({
    id: c.id || c._id || c.conversationId,
    platform: String(c.platform || '').toLowerCase(),
    accountId: c.accountId?._id || c.accountId || null,
    participantName:
      c.participant?.name ||
      c.participantName ||
      c.senderName ||
      c.contact?.name ||
      'Visitor',
    participantHandle:
      c.participant?.username || c.participantHandle || c.senderUsername || null,
    lastMessage:
      typeof c.lastMessage === 'string'
        ? c.lastMessage
        : c.lastMessage?.text || c.lastMessage?.message || c.snippet || '',
    lastDirection: normalizeMessageDirection(
      c.lastMessage?.direction || c.lastMessage?.senderType,
      c.lastMessage || {}
    ),
    unreadCount: Number(c.unreadCount || 0),
    updatedAt: c.updatedAt || c.lastMessageAt || c.createdAt || null,
    folder: c.folder || folder,
  }));
}

export async function listAllInboxConversations() {
  const [inboxRes, requestsRes] = await Promise.allSettled([
    listInboxConversations({ folder: 'inbox', status: 'active' }),
    listInboxConversations({ folder: 'requests', status: 'active' }),
  ]);

  const seen = new Set();
  const merged = [];
  for (const res of [inboxRes, requestsRes]) {
    if (res.status !== 'fulfilled') continue;
    for (const conv of res.value) {
      if (!conv.id || seen.has(conv.id)) continue;
      seen.add(conv.id);
      merged.push(conv);
    }
  }
  return merged;
}

export async function getInboxMessages(conversationId) {
  const data = await zernioFetch(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: 'GET' }
  );
  const list = data?.messages || data?.data || (Array.isArray(data) ? data : []);
  return list.map((m) => ({
    id: m.id || m._id || m.messageId,
    text: m.text || m.message || m.content || '',
    direction:
      normalizeMessageDirection(m.direction || m.senderType, m) || 'inbound',
    senderName: m.senderName || m.sender?.name || m.from?.name || null,
    createdAt: m.createdAt || m.sentAt || m.timestamp || null,
  }));
}

export async function sendInboxReply({ conversationId, accountId, message }) {
  return zernioFetch(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ accountId, message }),
    }
  );
}

export async function acceptAndReplyRequest({ conversationId, accountId, message }) {
  return zernioFetch(
    `/inbox/conversations/${encodeURIComponent(conversationId)}/accept`,
    {
      method: 'POST',
      body: JSON.stringify({ accountId, message }),
    }
  );
}

export async function listCommentedPosts() {
  const data = await zernioFetch('/inbox/comments', { method: 'GET' });
  const list = data?.posts || data?.comments || data?.data || (Array.isArray(data) ? data : []);
  return list;
}

export async function getPostComments({ postId, accountId }) {
  const query = new URLSearchParams({ accountId });
  const data = await zernioFetch(
    `/inbox/comments/${encodeURIComponent(postId)}?${query.toString()}`,
    { method: 'GET' }
  );
  return data?.comments || data?.data || (Array.isArray(data) ? data : []);
}

export async function replyToComment({
  postId,
  accountId,
  commentId,
  message,
  mentionAuthor = true,
}) {
  const payload = {
    accountId,
    commentId,
    message,
    ...(mentionAuthor ? { mentionAuthor: true } : {}),
  };

  try {
    return await zernioFetch(`/inbox/comments/${encodeURIComponent(postId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  } catch (err) {
    if (mentionAuthor && /mention|invalid|bad request|unsupported/i.test(err.message)) {
      return zernioFetch(`/inbox/comments/${encodeURIComponent(postId)}`, {
        method: 'POST',
        body: JSON.stringify({ accountId, commentId, message }),
      });
    }
    throw err;
  }
}
