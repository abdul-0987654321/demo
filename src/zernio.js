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
  const findUrl = (name) => {
    const match = platforms.find(
      (p) => String(p.platform || '').toLowerCase() === name
    );
    return (
      match?.platformPostUrl ||
      match?.url ||
      match?.shareUrl ||
      match?.postUrl ||
      match?.permalink ||
      null
    );
  };
  return {
    zernioPostId: post._id || post.id || null,
    status: post.status || 'unknown',
    facebookUrl: findUrl('facebook'),
    linkedinUrl: findUrl('linkedin'),
    instagramUrl: findUrl('instagram'),
    platforms,
  };
}

export async function resolveConnectedTargets({ forceRefresh = false } = {}) {
  const envFb = process.env.ZERNIO_FB_ACCOUNT_ID?.trim() || null;
  const envLi = process.env.ZERNIO_LI_ACCOUNT_ID?.trim() || null;
  const envIg = process.env.ZERNIO_IG_ACCOUNT_ID?.trim() || null;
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
  const igAcc = pickAccount('instagram');

  return {
    fbAccountId: envFb || fbAcc?.accountId || null,
    liAccountId: envLi || liAcc?.accountId || null,
    igAccountId: envIg || igAcc?.accountId || null,
    profileId: envProfile || fbAcc?.profileId || liAcc?.profileId || igAcc?.profileId || null,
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
  igAccountId,
}) {
  const targets = [];
  if (fbAccountId) {
    targets.push({ platform: 'facebook', accountId: fbAccountId });
  }
  if (liAccountId) {
    targets.push({ platform: 'linkedin', accountId: liAccountId });
  }
  if (igAccountId) {
    targets.push({ platform: 'instagram', accountId: igAccountId });
  }

  if (targets.length === 0) {
    throw new Error(
      'No connected Facebook, LinkedIn, or Instagram accounts found in Zernio.'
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

  // Briefly poll if Zernio is still finalizing live platform URLs.
  if (result.zernioPostId && result.status === 'publishing') {
    for (const delayMs of [3000, 5000]) {
      await new Promise((r) => setTimeout(r, delayMs));
      try {
        const latest = await getPost(result.zernioPostId);
        result = latest;
        if (latest.status !== 'publishing') break;
      } catch {
        break;
      }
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
