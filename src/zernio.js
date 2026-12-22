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

function extractUrls(postResponse) {
  const post = postResponse?.post || postResponse?.data || postResponse || {};
  const platforms = Array.isArray(post.platforms) ? post.platforms : [];
  const platformDetails = platforms.map((p) => ({
    platform: String(p.platform || '').toLowerCase(),
    status: String(p.status || post.status || 'unknown').toLowerCase(),
    url:
      p.platformPostUrl ||
      p.url ||
      p.shareUrl ||
      p.postUrl ||
      p.permalink ||
      null,
    error: p.error || p.errorMessage || null,
  }));

  const findUrl = (name) => platformDetails.find((p) => p.platform === name)?.url || null;
  const platformErrors = platformDetails.filter(
    (p) => p.error || p.status === 'failed'
  );

  return {
    zernioPostId: post._id || post.id || null,
    status: String(post.status || 'unknown').toLowerCase(),
    facebookUrl: findUrl('facebook'),
    linkedinUrl: findUrl('linkedin'),
    platformDetails,
    platformErrors,
    platforms,
  };
}

function isPlatformPending(result, name) {
  const entry = result.platformDetails?.find((p) => p.platform === name);
  if (!entry) return false;
  if (entry.url || entry.error || entry.status === 'failed') return false;
  return entry.status === 'publishing' || entry.status === 'pending' || entry.status === 'scheduled';
}

function shouldKeepPolling(result, { fbAccountId, liAccountId }) {
  if (!result?.zernioPostId) return false;
  if (result.status === 'publishing' || result.status === 'pending') return true;
  if (fbAccountId && !result.facebookUrl && isPlatformPending(result, 'facebook')) return true;
  if (liAccountId && !result.linkedinUrl && isPlatformPending(result, 'linkedin')) return true;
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

  // Smart-poll until all targeted platforms finish or return an explicit failure.
  for (const delayMs of [4000, 6000, 8000, 10000]) {
    if (!shouldKeepPolling(result, { fbAccountId, liAccountId })) break;
    await new Promise((r) => setTimeout(r, delayMs));
    try {
      result = await getPost(result.zernioPostId);
    } catch {
      break;
    }
  }

  return result;
}

export async function createCommentAutomation({
  profileId,
  accountId,
  name,
  keywords,
  commentReply,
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
      isActive: true,
    }),
  });
}
